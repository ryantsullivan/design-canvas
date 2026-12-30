//! Suggestions: Claude's changes that wait for the person. A write tool works on the design as it
//! would be with Claude's open suggestions in it, and what it changed there becomes the suggestion,
//! made anew for the design as it is now. An artboard has one open suggestion of Claude's at a time.

use std::collections::{BTreeMap, BTreeSet};

use app_code::shown;
use canvas_engine::docs::{LiveDoc, write_atomic};
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{ToolError, ToolSpec};
use design_model::{
    Artboard, Author, EditMode, Extra, Flow, SUGGESTIONS_VERSION, Side, Step, Suggestion, With,
    empty_source, is_plain_id, now_after,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::code;
use crate::live::Design;
use crate::module::DesignModule;
use crate::text;
use crate::tools::{err, path_schema};

/// What a write tool changes.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Changes<'a> {
    /// New artboards.
    Adds,
    /// The name, place and such of an artboard.
    Fields(&'a str),
    /// Part of an artboard's code, or the artboard as a whole when it goes.
    Code(&'a str),
    /// All of an artboard's code, based on this version.
    Rewrite(&'a str, Option<&'a str>),
}

/// How many changes a suggestion holds apart. Before that many, the two oldest become one.
const MOST_STEPS: usize = 20;

/// Why a suggestion cannot be accepted any more, as a sentence for the person.
pub(crate) type Stale = String;

/// The arguments of every write tool that say how its change lands.
pub(crate) fn landing(mut schema: Value) -> Value {
    let fields = schema["properties"].as_object_mut().expect("a tool takes an object");
    fields.insert("mode".into(), json!({ "enum": ["suggest", "direct"], "description": "Whether the change waits for the person as a suggestion or is made at once. Leave it out to go by the design's own mode, where a change to an artboard that has content is a suggestion. `direct` only when the person asked for this change to be made, or while you first build what they asked for." }));
    fields.insert("reason".into(), json!({ "type": "string", "description": "For a suggestion: why, in one sentence for the person that names what changes. An edit with another reason is a change of its own, which they accept or reject by itself." }));
    fields.insert("batch".into(), json!({ "type": "string", "description": "For a suggestion: the same short name on those that belong together." }));
    schema
}

pub fn specs() -> Vec<ToolSpec> {
    vec![ToolSpec::new(
        "resolve_suggestion",
        "Take back a suggestion of yours, or accept or reject one for the person. Accept only when the person asks you to: they do it in the canvas.",
        json!({
            "type": "object",
            "properties": {
                "path": path_schema(),
                "suggestion": { "type": "string", "description": "The suggestion's id, from read_design or read_board." },
                "accept": { "type": "boolean" },
                "change": { "type": "integer", "minimum": 1, "description": "Settle only this one of its `changes`, counted from 1. The others stay open." }
            },
            "required": ["path", "suggestion", "accept"]
        }),
    )]
}

/// Both changed the same words, or the same value.
const MET: &str = "The same part of the artboard changed since this suggestion.";

/// What a suggestion makes of its artboard as it is now: the artboard to be, or none when it goes.
/// What the person changed since it was made is kept.
pub(crate) fn merged(suggestion: &Suggestion, now: Option<&Side>) -> Result<Option<Side>, Stale> {
    match merged_most(suggestion, now)? {
        (side, 0) => Ok(side),
        _ => Err(MET.into()),
    }
}

/// As [`merged`], but what both changed stays as it is now. Says how many of the changes are left out for
/// that. When that is all of them, the suggestion is stale.
fn merged_most(
    suggestion: &Suggestion,
    now: Option<&Side>,
) -> Result<(Option<Side>, usize), Stale> {
    let Suggestion { artboard: id, before, after, .. } = suggestion;
    if !is_plain_id(id) {
        return Err(format!("`{id}` is not an artboard id."));
    }
    let own = |side: &Side| {
        let board = Artboard { id: id.clone(), ..side.board.clone() };
        Some(Side { board, source: side.source.clone() })
    };
    match (before, after, now) {
        (None, None, _) => Err("The suggestion is empty.".into()),
        (None, Some(after), None) => Ok((own(after), 0)),
        (None, Some(after), Some(now)) if own(after).as_ref() == Some(now) => Ok((own(after), 0)),
        (None, _, Some(_)) => Err(format!("There is an artboard `{id}` by now.")),
        (Some(_), None, None) => Ok((None, 0)),
        (Some(before), None, Some(now))
            if with_ids_of(id, &now.source, &before.source).0 == now.source =>
        {
            Ok((None, 0))
        }
        (Some(_), None, _) => {
            Err("The artboard changed since this suggestion to remove it.".into())
        }
        (Some(_), Some(_), None) => Err("The artboard is not on the canvas any more.".into()),
        (Some(before), Some(after), Some(now)) => {
            let (source, code) = merge_most(id, &before.source, &now.source, &after.source);
            let (board, fields) = merge_most_fields(&before.board, &now.board, &after.board);
            let (board, left) = (Artboard { id: id.clone(), ..board }, code + fields);
            let side = Side { board, source };
            if left > 0 && side == *now {
                return Err(MET.into());
            }
            Ok((Some(side), left))
        }
    }
}

/// The artboard after each change of a suggestion, as it is now first: what the person changed since
/// is in all of them, and what both changed is left out. Only a suggestion that changes an artboard has
/// more than one.
fn stages(suggestion: &Suggestion, now: Option<&Side>) -> Result<Vec<Side>, Stale> {
    let (last, _) = merged_most(suggestion, now)?;
    let (Some(now), Some(last)) = (now, last) else {
        return Err("Only a change of an artboard is settled in parts.".into());
    };
    let mut out = vec![now.clone()];
    for step in &suggestion.steps {
        let so_far = Suggestion { after: Some(step.after.clone()), ..suggestion.clone() };
        // One that is left out altogether changes nothing.
        out.push(merged_most(&so_far, Some(now)).ok().and_then(|(s, _)| s).unwrap_or(now.clone()));
    }
    out.push(last);
    Ok(out)
}

/// `side` with the change that leads from `from` to `to`, or none when they are in each other's way.
fn with_change(from: &Side, to: &Side, side: &Side) -> Option<Side> {
    let id = &side.board.id;
    let source = text::merge_near(&from.source, &side.source, &to.source)?;
    let whole = source == side.source || code::parses(id, &source);
    let board = merge_board(&from.board, &side.board, &to.board)?;
    whole.then_some(Side { board, source })
}

/// Settle one change of a suggestion, counted from 0: the artboard as it is then, and the suggestion
/// with the changes that are left, or none when that was the last.
fn settled(
    suggestion: &Suggestion,
    now: Option<&Side>,
    change: usize,
    accept: bool,
) -> Result<(Side, Option<Suggestion>), Stale> {
    let stages = stages(suggestion, now)?;
    if change + 1 >= stages.len() {
        return Err("That change is not open any more.".into());
    }
    if accept && stages[change] == stages[change + 1] {
        return Err(MET.into());
    }
    let (now_then, mut left) = settle_among(suggestion, stages, change, accept)?;
    let mut before = now_then.clone();
    if merged_most(suggestion, now)?.1 > 0 {
        // What the person changed too stays open, for the artboard that it was suggested for.
        let (was, is) = (&suggestion.before, &suggestion.after);
        let steps = suggestion.steps.iter().map(|step| &step.after);
        let made = was.iter().chain(steps).chain(is).cloned().collect();
        // Where that cannot be, since a change builds on it, the ones that fit stay open.
        if let Ok(rest) = settle_among(suggestion, made, change, accept) {
            (before, left) = rest;
        }
    }
    let rest = left.pop().map(|last| Suggestion {
        before: Some(before),
        after: Some(last.after),
        reason: last.reason,
        steps: left,
        ..suggestion.clone()
    });
    Ok((now_then, rest))
}

/// The same for the artboard after each change, as it is without any of them first: the first one as it is
/// then, and the changes that are left.
fn settle_among(
    suggestion: &Suggestion,
    mut stages: Vec<Side>,
    change: usize,
    accept: bool,
) -> Result<(Side, Vec<Step>), Stale> {
    let (from, to) = (stages[change].clone(), stages[change + 1].clone());
    if accept {
        for side in &mut stages[..=change] {
            *side = with_change(&from, &to, side)
                .ok_or("It builds on a change before it. Accept that one first.")?;
        }
    } else {
        for side in &mut stages[change + 1..] {
            *side = with_change(&to, &from, side)
                .ok_or("A later change builds on it. Reject that one first.")?;
        }
    }
    // The same as the one before it now.
    stages.remove(change + 1);
    let mut reasons: Vec<&str> = suggestion.reasons().collect();
    reasons.remove(change);
    let first = stages.remove(0);
    let mut left: Vec<Step> = Vec::new();
    for (reason, after) in reasons.into_iter().zip(stages) {
        // What another change did as well is done.
        if after != *left.last().map_or(&first, |s| &s.after) {
            left.push(Step { reason: reason.into(), after });
        }
    }
    Ok((first, left))
}

/// Why each change of a suggestion is made and which elements it touches, as they are called in the
/// artboard as suggested. Empty when there is only one.
fn changes_of(suggestion: &Suggestion, now: Option<&Side>, last: &str) -> Vec<Value> {
    if suggestion.steps.is_empty() {
        return Vec::new();
    }
    let Ok(stages) = stages(suggestion, now) else { return Vec::new() };
    let id = &suggestion.artboard;
    // The artboard after each change as it was suggested.
    let steps = suggestion.steps.iter().map(|step| &step.after);
    let made: Vec<&Side> =
        suggestion.before.iter().chain(steps).chain(suggestion.after.iter()).collect();
    let all_in = merged(suggestion, now).is_ok();
    let describe = |(at, reason): (usize, &str)| {
        let whole = text::same_changes(
            (&made[at].source, &made[at + 1].source),
            (&stages[at].source, &stages[at + 1].source),
        ) && (made[at].board == made[at + 1].board
            || stages[at].board != stages[at + 1].board);
        let left_out = !all_in && !whole;
        let (from, to) = (&stages[at].source, &stages[at + 1].source);
        let called = code::follow(id, to, last);
        let touches: Vec<_> =
            code::touched(id, from, to).iter().filter_map(|e| called.get(e).cloned()).collect();
        let why = |accept| settled(suggestion, now, at, accept).err();
        json!({ "reason": reason, "touches": touches, "accept": why(true), "reject": why(false),
            "left_out": left_out })
    };
    suggestion.reasons().enumerate().map(describe).collect()
}

/// `to` with the ids that are written down in `from` and not in `to`, and those ids.
pub(crate) fn with_ids_of(id: &str, from: &str, to: &str) -> (String, BTreeSet<String>) {
    if from == to {
        return (to.into(), BTreeSet::new());
    }
    let had = code::pinned(id, to);
    let new: BTreeSet<_> =
        code::pinned(id, from).into_iter().filter(|i| !had.contains(i)).collect();
    (code::keep_ids(id, from, to, &new).0, new)
}

/// Merge two changes of an artboard's code, or say that both changed the same words or value, or that
/// they do not go together. An id that was only written down since `before`, as for a comment on an
/// element, is no change of what it is on.
pub(crate) fn merge_source(id: &str, before: &str, now: &str, after: &str) -> Option<String> {
    let (all, left) = merge_most(id, before, now, after);
    (left == 0).then_some(all)
}

/// As [`merge_source`], but what both changed stays as it is `now`. Says how many changes are left out.
fn merge_most(id: &str, before: &str, now: &str, after: &str) -> (String, usize) {
    let merge = |before: &str, after: &str| {
        let (all, left) = text::merge_most(before, now, after);
        if all == now || all == after || code::parses(id, &all) {
            (all, left)
        } else {
            (now.to_string(), left.max(1))
        }
    };
    let first = merge(before, after);
    if first.1 == 0 {
        return first;
    }
    let (level, new) = with_ids_of(id, now, before);
    if new.is_empty() {
        return first;
    }
    merge(&level, &code::keep_ids(id, &level, after, &new).0)
}

/// `now` with the fields that differ between `before` and `after`, or none when both changed one.
fn merge_board(before: &Artboard, now: &Artboard, after: &Artboard) -> Option<Artboard> {
    merge_fields(before, now, after)
}

/// As [`merge_board`], for anything with fields.
pub(crate) fn merge_fields<T: Serialize + DeserializeOwned>(
    before: &T,
    now: &T,
    after: &T,
) -> Option<T> {
    let (all, left) = merge_most_fields(before, now, after);
    (left == 0).then_some(all)
}

/// As [`merge_fields`], but a field that both changed stays as it is `now`. Says how many those are.
fn merge_most_fields<T: Serialize + DeserializeOwned>(
    before: &T,
    now: &T,
    after: &T,
) -> (T, usize) {
    let mut left = 0;
    let fields = |one: &T| match json!(one) {
        Value::Object(fields) => fields,
        _ => unreachable!("this has fields"),
    };
    let (before, mut now, after) = (fields(before), fields(now), fields(after));
    for key in before.keys().chain(after.keys()).collect::<BTreeSet<_>>() {
        let (was, to) = (before.get(key), after.get(key));
        if was == to || now.get(key) == to {
            continue;
        }
        if now.get(key) != was {
            left += 1;
            continue;
        }
        match to {
            Some(to) => drop(now.insert(key.clone(), to.clone())),
            None => drop(now.shift_remove(key)),
        }
    }
    let all = serde_json::from_value(Value::Object(now));
    (all.expect("fields of the same kind of thing go together"), left)
}

/// Take an artboard away with the flows and tweak values that point at it, and say how many flows
/// went.
pub(crate) fn take_away(design: &mut Design, id: &str) -> usize {
    let manifest = &mut design.manifest;
    manifest.artboards.retain(|a| a.id != id);
    let flows = manifest.flows.len();
    manifest.flows.retain(|f| f.from.artboard != id && f.to != id);
    manifest.tweaks.remove(id);
    for a in manifest.artboards.iter_mut().filter(|a| a.of.as_deref() == Some(id)) {
        a.of = None;
    }
    design.sources.remove(id);
    flows - manifest.flows.len()
}

/// Make an artboard what a suggestion makes of it.
fn put(design: &mut Design, id: &str, side: Option<Side>) {
    let Some(Side { board, source }) = side else {
        take_away(design, id);
        return;
    };
    match design.manifest.artboards.iter_mut().find(|a| a.id == id) {
        Some(at) => *at = board,
        None => design.manifest.artboards.push(board),
    }
    design.sources.insert(id.into(), source);
}

/// Put in what goes with an artboard that is brought back, once it is there. Since it was written down,
/// others may have gone, or have got a link of their own. As `putWith` does on the page.
fn put_with(design: &mut Design, id: &str, with: With) {
    let manifest = &mut design.manifest;
    if with.tweaks.is_empty() {
        manifest.tweaks.remove(id);
    } else {
        manifest.tweaks.insert(id.into(), with.tweaks);
    }
    manifest.flows.retain(|f| f.from.artboard != id);
    for mut link in with.links {
        let there = |id: &str| manifest.artboard(id).is_some();
        let same = |f: &Flow| {
            (&f.from.artboard, &f.from.element, &f.trigger)
                == (&link.from.artboard, &link.from.element, &link.trigger)
        };
        if !there(&link.from.artboard) || !there(&link.to) || manifest.flows.iter().any(same) {
            continue;
        }
        let taken = |id: &str| manifest.flows.iter().any(|f| f.id == id);
        if taken(&link.id) {
            let ids = (2..).map(|n| format!("{}-{n}", link.id));
            link.id = ids.into_iter().find(|id| !taken(id)).expect("one is free");
        }
        manifest.flows.push(link);
    }
    for state in with.states.unwrap_or_default() {
        let board = manifest.artboards.iter_mut().find(|a| a.id == state && a.of.is_none());
        if let Some(board) = board {
            board.of = Some(id.into());
        }
    }
    let at = manifest.artboards.iter().position(|a| a.id == id);
    if let (Some(earlier), Some(at)) = (with.earlier, at) {
        let board = manifest.artboards.remove(at);
        let place = |id: &String| manifest.artboards.iter().position(|a| a.id == *id);
        let before = earlier.iter().rev().find_map(place);
        manifest.artboards.insert(before.map_or(0, |at| at + 1), board);
    }
}

/// An accepted artboard as it can stand on the canvas: what it belongs to has to be there first.
fn placed(design: &Design, mut side: Side) -> Result<Side, Stale> {
    if let Some(of) = side.board.of.as_ref().filter(|of| design.manifest.artboard(of).is_none()) {
        let open = design.suggestions.values().find(|s| s.artboard == *of && s.before.is_none());
        if let Some(after) = open.and_then(|s| s.after.as_ref()) {
            return Err(format!(
                "It belongs to `{}`, which is a suggestion too. Accept that one first.",
                after.board.name
            ));
        }
        side.board.of = None;
    }
    Ok(side)
}

/// Claude's open suggestion for an artboard.
pub(crate) fn own<'a>(design: &'a Design, artboard: &str) -> Option<(&'a String, &'a Suggestion)> {
    let own = |s: &Suggestion| s.author.is_claude() && s.artboard == artboard;
    design.suggestions.iter().find(|(_, s)| own(s))
}

/// The design with Claude's open suggestions in it, and by artboard why one could not be. What
/// belongs to an artboard that would go still names it, since that change is not its own.
pub(crate) fn with_own(design: &Design) -> (Design, BTreeMap<String, Stale>) {
    let (mut shown, mut stale) = (design.clone(), BTreeMap::new());
    // In the order they were made, which is the order they are shown and accepted in.
    let mut own: Vec<_> = design.suggestions.iter().filter(|(_, s)| s.author.is_claude()).collect();
    own.sort_by_key(|(id, s)| (&s.created_at, *id));
    for (_, suggestion) in own {
        let id = &suggestion.artboard;
        // An undo or a git merge can bring back a second one for an artboard, so they add up.
        match merged(suggestion, shown.side(id).as_ref()) {
            Ok(Some(side)) => put(&mut shown, id, Some(side)),
            Ok(None) => {
                shown.manifest.artboards.retain(|a| a.id != *id);
                shown.sources.remove(id);
            }
            Err(why) => drop(stale.insert(id.clone(), why)),
        }
    }
    // What is suggested has no place in the list yet, so it goes as it stands on the canvas. That
    // also keeps the numbers of new variants the same while Claude works on them one by one.
    let there = |a: &Artboard| design.manifest.artboard(&a.id).is_some();
    shown.manifest.artboards.sort_by(|a, b| match (there(a), there(b)) {
        (false, false) => a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)),
        (a, b) => b.cmp(&a),
    });
    (shown, stale)
}

/// The open suggestions, for the outline.
pub(crate) fn outline(design: &Design) -> Vec<Value> {
    let describe = |(id, s): (&String, &Suggestion)| {
        let mut out = json!({ "id": id, "artboard": s.artboard, "kind": s.kind(),
            "author": s.author.name, "reason": s.reason });
        if !s.steps.is_empty() {
            out["changes"] = json!(s.reasons().collect::<Vec<_>>());
        }
        if let Some(batch) = &s.batch {
            out["batch"] = json!(batch);
        }
        if let Err(why) = merged(s, design.side(&s.artboard).as_ref()) {
            out["stale"] = json!(why);
        }
        out
    };
    design.suggestions.iter().map(describe).collect()
}

/// Whether an artboard has something in it that the person would miss.
fn has_content(design: &Design, id: &str) -> bool {
    let source = design.sources.get(id).map(String::as_str).unwrap_or_default();
    !is_blank(id, source) && code::parses(id, source)
}

pub(crate) fn is_blank(id: &str, source: &str) -> bool {
    source.trim().is_empty() || source == empty_source(id)
}

/// Whether a change is a suggestion, by the design's mode and the one asked for.
fn suggests(design: &Design, changes: Changes, asked: Option<&str>) -> Result<bool, ToolError> {
    let asked = match asked {
        None => None,
        Some("suggest") => Some(true),
        Some("direct") => Some(false),
        Some(_) => return err("`mode` is `suggest` or `direct`."),
    };
    // An artboard that is only suggested can only be changed there.
    let only_suggested = match changes {
        Changes::Fields(id) | Changes::Code(id) | Changes::Rewrite(id, _) => {
            design.manifest.artboard(id).is_none() && own(design, id).is_some()
        }
        Changes::Adds => false,
    };
    if only_suggested {
        return match asked {
            Some(false) => err(
                "This artboard is itself a suggestion that waits for the person, so it cannot be changed directly.",
            ),
            _ => Ok(true),
        };
    }
    match design.manifest.mode {
        EditMode::Direct => Ok(asked.unwrap_or(false)),
        // What people are looking at, or agreed on, does not change under them.
        EditMode::Auto if design.only_suggests() => match asked {
            Some(false) => err(format!(
                "This design is {}, so every change is a suggestion. Leave `mode` out.",
                design.review.state.says()
            )),
            _ => Ok(true),
        },
        EditMode::Auto => Ok(asked.unwrap_or_else(|| match changes {
            Changes::Adds | Changes::Fields(_) => false,
            Changes::Code(id) | Changes::Rewrite(id, _) => has_content(design, id),
        })),
        EditMode::Suggest | EditMode::Other(_) if asked == Some(false) => err(
            "The person set this design to take every change as a suggestion. Leave `mode` out.",
        ),
        EditMode::Suggest | EditMode::Other(_) => Ok(true),
    }
}

impl DesignModule {
    /// Make a change with `work`, in the design or as suggestions. `work` is told whether it is
    /// for real, and its answer gains what became of it.
    pub(crate) fn land(
        &self,
        live: &LiveDoc,
        args: &Value,
        changes: Changes,
        work: impl FnOnce(&mut Design, bool) -> Result<Value, ToolError>,
    ) -> Result<Value, ToolError> {
        self.change(live, |design| {
            if !suggests(design, changes, arg_opt_str(args, "mode"))? {
                return work(design, true);
            }
            let (mut shown, stale) = with_own(design);
            let mut replaces = false;
            if let Changes::Fields(id) | Changes::Code(id) | Changes::Rewrite(id, _) = changes
                && let Some((open, suggestion)) = own(design, id)
            {
                let source = design.sources.get(id);
                let rewrites = matches!(changes, Changes::Rewrite(_, Some(based_on))
                    if source.is_some_and(|s| text::version(s) == based_on));
                if rewrites {
                    // Written from what is on the canvas, so not on top of the suggestion.
                    replaces = true;
                    put(&mut shown, id, design.side(id));
                } else if let Some(why) = stale.get(id) {
                    return err(format!(
                        "Your open suggestion `{open}` for `{id}` cannot be built on. {why} Read the artboard with read_design and write it again with write_artboard, which replaces the suggestion."
                    ));
                } else if suggestion.after.is_none() {
                    return err(format!(
                        "Your open suggestion `{open}` removes `{id}`. Take it back with resolve_suggestion first."
                    ));
                }
            }
            let before: Vec<String> = ids(&shown);
            let mut answer = work(&mut shown, false)?;
            let touched = match changes {
                Changes::Adds => ids(&shown).into_iter().filter(|id| !before.contains(id)).collect(),
                Changes::Fields(id) | Changes::Code(id) | Changes::Rewrite(id, _) => {
                    vec![id.to_string()]
                }
            };
            let mut waits = false;
            for id in touched {
                let suggestion = suggest(design, &id, shown.side(&id), args, replaces)?;
                waits |= suggestion.is_some();
                let said = match answer["added"].as_array_mut() {
                    Some(added) => added.iter_mut().find(|a| a["id"] == json!(id)),
                    None => Some(&mut answer),
                };
                if let Some(said) = said {
                    said["suggestion"] = json!(suggestion);
                }
            }
            answer["note_on_suggestion"] = json!(match replaces {
                _ if !waits => "This is what the canvas has already, so nothing is suggested.",
                true => "This waits for the person, who accepts or rejects it in the canvas. It replaces your earlier suggestion for this artboard.",
                false => "This waits for the person, who accepts or rejects it in the canvas.",
            });
            Ok(answer)
        })
    }

    pub(crate) fn resolve_suggestion(
        &self,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let id = arg_str(args, "suggestion")?;
        let Some(accept) = args.get("accept").and_then(Value::as_bool) else {
            return err("`accept` is true or false.");
        };
        let change = match args.get("change") {
            None | Some(Value::Null) => None,
            Some(n) => match n.as_u64() {
                Some(n) if n > 0 => Some(n as usize - 1),
                _ => return err("`change` is a number from 1."),
            },
        };
        self.change(live, |design| {
            let Some(suggestion) = design.suggestions.remove(id) else {
                return err(format!(
                    "There is no open suggestion `{id}`. read_design lists the ones there are."
                ));
            };
            let board = &suggestion.artboard;
            let mut answer = json!({ "resolved": id, "accepted": accept });
            let now = design.side(board);
            // The only change of a suggestion is all of it.
            let change = change.filter(|at| *at > 0 || !suggestion.steps.is_empty());
            let side = if let Some(at) = change {
                let (side, rest) =
                    settled(&suggestion, now.as_ref(), at, accept).map_err(ToolError::new)?;
                answer["changes_left"] =
                    json!(rest.iter().flat_map(Suggestion::reasons).collect::<Vec<_>>());
                design.suggestions.extend(rest.map(|rest| (id.to_string(), rest)));
                Some(side)
            } else if accept {
                merged(&suggestion, now.as_ref()).map_err(|why| {
                    ToolError::new(format!(
                        "{why} It cannot be accepted. Suggest the change again."
                    ))
                })?
            } else {
                None
            };
            if !accept {
                return Ok(answer);
            }
            let mut side =
                side.map(|side| placed(design, side)).transpose().map_err(ToolError::new)?;
            if let (Some(now), Some(side)) = (&now, &mut side) {
                side.source = self.keep_ids(live, design, board, &now.source, &side.source).0;
            }
            match (&side, &now) {
                (Some(side), _) => {
                    answer["artboard"] = json!(board);
                    answer["version"] = json!(text::version(&side.source));
                }
                (None, Some(now)) => answer["copy"] = json!(self.keep_copy(board, &now.source)?),
                _ => {}
            }
            put(design, board, side);
            if let Some(with) = suggestion.with.clone().filter(|_| change.is_none()) {
                put_with(design, board, with);
            }
            Ok(answer)
        })
    }

    /// What accepting a suggestion makes of the artboard the page shows, and what its elements are
    /// called then. With `one`, only that change of it is accepted or not, and `rest` is the
    /// suggestion as it stays open.
    pub(crate) fn accepted(
        &self,
        live: &LiveDoc,
        id: &str,
        now: Option<Side>,
        one: Option<(usize, bool)>,
    ) -> Result<Option<Result<Value, Stale>>, ToolError> {
        let design = self.design(live)?;
        let Some(suggestion) = design.suggestions.get(id) else { return Ok(None) };
        let board = &suggestion.artboard;
        let mut left = 0;
        let sides = match one {
            None => merged_most(suggestion, now.as_ref()).map(|(side, out)| {
                left = out;
                (side, None)
            }),
            Some((at, accept)) => {
                settled(suggestion, now.as_ref(), at, accept).map(|(side, rest)| (Some(side), rest))
            }
        };
        let sides = sides.and_then(|(side, rest)| {
            Ok((side.map(|side| placed(&design, side)).transpose()?, rest))
        });
        Ok(Some(sides.map(|(mut side, rest)| {
            let mut ids = BTreeMap::new();
            if let (Some(now), Some(side)) = (&now, &mut side) {
                side.source =
                    self.would_keep_ids(live, &design, board, &now.source, &side.source).0;
                ids = code::follow(board, &now.source, &side.source);
            }
            if one.is_some() {
                let mut rest = json!(rest);
                if let Some(rest) = rest.as_object_mut() {
                    rest.shift_remove("version");
                }
                return json!({ "result": side, "ids": ids, "rest": rest });
            }
            let last = side.as_ref().map_or("", |s| &s.source);
            let changes = changes_of(suggestion, now.as_ref(), last);
            json!({ "result": side, "ids": ids, "changes": changes, "left_out": left })
        })))
    }

    /// Keep a copy of code that goes off the canvas, since it may never have been committed.
    pub(crate) fn keep_copy(&self, id: &str, source: &str) -> Result<String, ToolError> {
        let copy = self.state_dir.join(format!("removed/{id}-{}.tsx", text::version(source)));
        write_atomic(&copy, source.as_bytes()).map_err(|e| {
            ToolError::new(format!("Nothing was removed, because no copy could be kept: {e}"))
        })?;
        Ok(shown(&self.root, &copy))
    }
}

fn ids(design: &Design) -> Vec<String> {
    design.manifest.artboards.iter().map(|a| a.id.clone()).collect()
}

/// Hold `after` as Claude's suggestion for an artboard, in place of the one it had. A new reason makes
/// it one more change of that one, unless it `replaces` it. Gives its id, or none when nothing is left
/// to suggest.
fn suggest(
    design: &mut Design,
    artboard: &str,
    after: Option<Side>,
    args: &Value,
    replaces: bool,
) -> Result<Option<String>, ToolError> {
    let earlier = own(design, artboard).map(|(id, s)| (id.clone(), s.clone()));
    // All there are, since `after` has what each of them changes.
    design.suggestions.retain(|_, s| !(s.author.is_claude() && s.artboard == artboard));
    let before = design.side(artboard);
    if before == after {
        return Ok(None);
    }
    let given =
        |key: &str| arg_opt_str(args, key).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let Some(mut reason) = given("reason").or_else(|| Some(earlier.as_ref()?.1.reason.clone()))
    else {
        return err(
            "This change waits for the person as a suggestion, so it needs a `reason`: why, in one sentence for them.",
        );
    };
    let steps = match &earlier {
        Some((_, earlier)) if !replaces => steps_before(earlier, &before, &after, &mut reason),
        _ => Vec::new(),
    };
    let made = now_after(None);
    let id = match &earlier {
        Some((id, _)) => id.clone(),
        None => {
            // By artboard, and by time so that one never takes the name of one that was rejected.
            let digits: String = made.chars().filter(char::is_ascii_digit).collect();
            let board = artboard.get(..40).unwrap_or(artboard);
            let ids = (1..).map(|n| match n {
                1 => format!("{board}-{digits}"),
                n => format!("{board}-{digits}-{n}"),
            });
            ids.into_iter().find(|id| !design.suggestions.contains_key(id)).expect("one is free")
        }
    };
    let batch = given("batch").or_else(|| earlier.as_ref()?.1.batch.clone());
    design.suggestions.insert(
        id.clone(),
        Suggestion {
            version: SUGGESTIONS_VERSION,
            author: Author::claude(),
            created_at: made,
            reason,
            batch,
            artboard: artboard.into(),
            before,
            after,
            steps,
            with: None,
            extra: earlier.map_or_else(Extra::new, |(_, s)| s.extra),
        },
    );
    Ok(Some(id))
}

/// The changes that came before the one with this `reason`, which makes the artboard `after`: those of
/// Claude's suggestion so far, as they are for the artboard as it is now.
fn steps_before(
    earlier: &Suggestion,
    before: &Option<Side>,
    after: &Option<Side>,
    reason: &mut String,
) -> Vec<Step> {
    // An artboard that is new or goes is one change.
    let (Some(now), Some(after), Some(_)) = (before, after, &earlier.before) else {
        return Vec::new();
    };
    let Ok(stages) = stages(earlier, Some(now)) else { return Vec::new() };
    let mut steps: Vec<Step> = Vec::new();
    for (reason, after) in earlier.reasons().zip(stages.into_iter().skip(1)) {
        if after != *steps.last().map_or(now, |s| &s.after) {
            steps.push(Step { reason: reason.into(), after });
        }
    }
    // More of the same change.
    while steps.last().is_some_and(|s| s.reason == *reason) {
        steps.pop();
    }
    // What came after this one was taken back, so its own reason holds again.
    if let Some(last) = steps.pop_if(|s| s.after == *after) {
        *reason = last.reason;
    }
    if steps.len() >= MOST_STEPS {
        let first = steps.remove(0).reason;
        steps[0].reason = format!("{first} {}", steps[0].reason);
    }
    steps
}
