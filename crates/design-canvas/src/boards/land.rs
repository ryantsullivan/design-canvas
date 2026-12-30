//! How Claude's changes to a board land: at once, or as suggestions that wait for the person, one for
//! each item. As for a design, a tool works on the board as it would be with Claude's open
//! suggestions in it.

use std::collections::{BTreeMap, BTreeSet};

use board_layout::{PAD, place_at};
use canvas_engine::ToolError;
use canvas_engine::tools::arg_opt_str;
use design_model::{
    Author, Board, EditMode, Extra, Home, Item, ItemKind, ItemSuggestion, Rect,
    SUGGESTIONS_VERSION, now_after,
};
use serde_json::{Value, json};

use super::Whiteboard;
use super::live::overlay;
use crate::suggest::{Stale, merge_fields};
use crate::tools::err;

/// What a change may touch, when it answers a comment on part of the board.
#[derive(Clone, Default)]
pub(crate) struct Scope(pub(crate) Option<BTreeSet<String>>);

impl Scope {
    pub(crate) fn has(&self, id: &str) -> bool {
        self.0.as_ref().is_none_or(|ids| ids.contains(id))
    }
}

/// How a tool asks for its change to land.
pub(crate) struct Landing<'a> {
    pub(crate) args: &'a Value,
    /// Why, for items that have a reason of their own.
    pub(crate) reasons: BTreeMap<String, String>,
    pub(crate) scope: Scope,
    /// The items the tool was asked to change.
    pub(crate) named: Vec<String>,
    /// Whether the change only tidies: it rewrites no words, and takes away nothing but what it
    /// leaves empty.
    pub(crate) tidies: bool,
}

/// What a suggestion makes of its item on the board as it is now, or none when the item goes.
pub(crate) fn merged(suggestion: &ItemSuggestion, board: &Board) -> Result<Option<Item>, Stale> {
    let ItemSuggestion { item: id, before, after, .. } = suggestion;
    if board.items.get(id).is_some_and(|now| now.locked) {
        return Err(format!("`{id}` is locked. Ask the person to unlock it."));
    }
    let item = match (before, after, board.items.get(id)) {
        (None, None, _) => return Err("The suggestion is empty.".into()),
        (None, Some(after), None) => after.clone(),
        (None, Some(after), Some(now)) if after == now => after.clone(),
        (None, _, Some(_)) => return Err(format!("There is an item `{id}` by now.")),
        (Some(_), None, None) => return Ok(None),
        (Some(before), None, Some(now)) if said(before) == said(now) => return Ok(None),
        (Some(_), None, _) => {
            return Err("The item changed since this suggestion to remove it.".into());
        }
        (Some(_), Some(_), None) => return Err("The item is not on the board any more.".into()),
        (Some(before), Some(after), Some(now)) => {
            let mut after = after.clone();
            // Moved since, it stays where it is, and does not go halfway.
            if (before.x, before.y) != (now.x, now.y) {
                (after.x, after.y) = (before.x, before.y);
            }
            if (before.width, before.height) != (now.width, now.height) {
                (after.width, after.height) = (before.width, before.height);
            }
            merge_fields(before, now, &after)
                .ok_or("The same part of the item changed since this suggestion.")?
        }
    };
    let gone = item.bound().find(|on| !board.items.contains_key(*on)).cloned();
    match gone {
        Some(on) => Err(format!("The arrow links to `{on}`, which is not on the board.")),
        None => Ok(Some(item)),
    }
}

/// What an item says and shows, wherever it is.
fn said(item: &Item) -> Item {
    Item { x: None, y: None, width: None, height: None, z: None, ..item.clone() }
}

/// Make an item what a suggestion makes of it. The section it goes in grows for it.
fn put(board: &mut Board, suggestion: &ItemSuggestion, item: Option<Item>) {
    let id = &suggestion.item;
    match item {
        Some(item) => drop(board.items.insert(id.clone(), item)),
        None => drop(board.remove(std::slice::from_ref(id))),
    }
    if let Some(section) = &suggestion.section {
        section.open(board, id);
    }
}

/// The section that an item goes in, when it has to grow to hold it. Only one that is on the board and
/// stays where it is: another has a suggestion of its own. An item that was put across its edge stays so.
fn home(now: &Board, after: &Board, sections: &BTreeMap<&str, &str>, id: &str) -> Option<Home> {
    let section = *sections.get(id)?;
    let (was, to) = (now.items.get(section)?.rect()?, after.items.get(section)?.rect()?);
    let item = after.items.get(id)?.rect()?;
    let same = (was.x, was.y) == (to.x, to.y);
    // It grows to the right and down only, so that it stays where it is, and leaves the space inside its
    // edge where the layout does.
    let needs = |from: f64, end: f64, size: f64, most: f64| (end + PAD - from).min(most).max(size);
    let rect = Rect {
        width: needs(was.x, item.right(), was.width, to.width),
        height: needs(was.y, item.bottom(), was.height, to.height),
        ..was
    };
    (same && !was.holds(&item) && to.holds(&item)).then(|| Home { id: section.into(), rect })
}

/// The board with Claude's open suggestions in it, and the items whose suggestion does not fit any
/// more and is left out.
pub(crate) fn with_own(whole: &Whiteboard) -> (Board, BTreeSet<String>) {
    let (mut board, mut stale) = (whole.board.clone(), BTreeSet::new());
    let own = || whole.suggestions.values().filter(|s| s.author.is_claude());
    // What arrows link to comes before them.
    let is_arrow = |s: &&ItemSuggestion| s.after.as_ref().is_some_and(Item::is_arrow);
    let items = own().filter(|s| !is_arrow(s));
    for suggestion in items.chain(own().filter(is_arrow)) {
        match merged(suggestion, &board) {
            // One that may go is there until the person agrees, and takes up its place.
            Ok(None) => {}
            Ok(item) => put(&mut board, suggestion, item),
            Err(_) => drop(stale.insert(suggestion.item.clone())),
        }
    }
    (board, stale)
}

/// Why a suggestion cannot be accepted now.
pub(crate) fn stale(whole: &Whiteboard, suggestion: &ItemSuggestion) -> Option<Stale> {
    let why = merged(suggestion, &whole.board).err()?;
    let waits = |on: &String| {
        !whole.board.items.contains_key(on)
            && whole.suggestions.values().any(|s| s.item == *on && s.before.is_none())
    };
    let first = suggestion.after.as_ref().and_then(|after| after.bound().find(|on| waits(on)));
    Some(match first {
        Some(on) => {
            format!("It links to `{on}`, which is a suggestion too. Accept that one first.")
        }
        None => why,
    })
}

/// Whether `to` takes away something that `from` says.
fn rewrites(from: &Item, to: &Item) -> bool {
    let words = |a: &str, b: &str| !a.trim().is_empty() && a != b;
    let field = |a: &Option<String>, b: &Option<String>| a.is_some() && a != b;
    words(&from.text, &to.text)
        || field(&from.src, &to.src)
        || field(&from.alt, &to.alt)
        || field(&from.owner, &to.owner)
        || field(&from.date, &to.date)
        || field(&from.until, &to.until)
        || field(&from.sticker, &to.sticker)
        || !from.bound().eq(to.bound())
}

/// Whether nobody would miss it.
fn is_blank(item: &Item) -> bool {
    let plain = !item.is_arrow() && !matches!(item.kind, ItemKind::Other(_));
    plain && !rewrites(item, &Item::new(&item.id, item.kind.clone())) && item.points.is_empty()
}

impl Landing<'_> {
    /// Whether everything it does waits for the person, whatever it is. Such a change makes no room for
    /// itself by moving other things, since each of those would have to be agreed to as well.
    pub(crate) fn all_wait(&self, mode: &EditMode) -> Result<bool, ToolError> {
        Ok(!self.tidies && self.waits(mode, None, None)?)
    }

    /// Whether a change to an item on the board waits for the person, by the board's mode and the one
    /// asked for.
    pub(crate) fn waits(
        &self,
        mode: &EditMode,
        from: Option<&Item>,
        to: Option<&Item>,
    ) -> Result<bool, ToolError> {
        let asked = match arg_opt_str(self.args, "mode") {
            None => None,
            Some("suggest") => Some(true),
            Some("direct") => Some(false),
            Some(_) => return err("`mode` is `suggest` or `direct`."),
        };
        let by_what_it_does = || match (from, to) {
            (Some(from), _) if self.tidies || from.by.as_deref() == Some("claude") => false,
            (Some(from), Some(to)) => rewrites(from, to),
            (Some(from), None) => !is_blank(from),
            (None, _) => false,
        };
        match mode {
            EditMode::Direct => Ok(asked.unwrap_or(false)),
            EditMode::Auto => Ok(asked.unwrap_or_else(by_what_it_does)),
            EditMode::Suggest | EditMode::Other(_) if asked == Some(false) => err(
                "The person set this board to take every change as a suggestion. Leave `mode` out.",
            ),
            EditMode::Suggest | EditMode::Other(_) => Ok(true),
        }
    }
}

/// Put back what a change moved outside its scope. Where the change counted on the room that made,
/// what it changed goes below what is there.
pub(crate) fn keep_out(shown: &Board, after: &mut Board, scope: &Scope) {
    if scope.0.is_none() {
        return;
    }
    let mut moved = false;
    for (id, item) in shown.items.iter().filter(|(id, _)| !scope.has(id)) {
        // An arrow goes with what it links, wherever it is.
        let loose = item.is_arrow() && item.bound().any(|on| !after.items.contains_key(on));
        if !loose && after.items.get(id) != Some(item) {
            after.items.insert(id.clone(), item.clone());
            moved |= !item.is_arrow();
        }
    }
    if !moved {
        return;
    }
    let sections = after.sections();
    let changed = |id: &str| shown.items.get(id) != after.items.get(id);
    let own = |id: &&String| {
        let mut up = std::iter::successors(Some(id.as_str()), |id| sections.get(id).copied());
        (scope.has(id) || !shown.items.contains_key(*id)) && up.any(changed)
    };
    let block: Vec<String> = after.items.keys().filter(own).cloned().collect();
    let rects = block.iter().filter_map(|id| after.items[id].rect());
    if let Some(Rect { x, y, .. }) = Rect::around(rects) {
        place_at(after, &block, x, y);
    }
}

/// Put back what a person locked, and name it. An arrow still goes with what it links.
pub(crate) fn keep_locked(shown: &Board, after: &mut Board) -> Vec<String> {
    let mut kept = Vec::new();
    for (id, item) in shown.items.iter().filter(|(_, item)| item.locked) {
        let loose = item.is_arrow() && item.bound().any(|on| !after.items.contains_key(on));
        if !loose && after.items.get(id) != Some(item) {
            after.items.insert(id.clone(), item.clone());
            kept.push(id.clone());
        }
    }
    kept
}

/// Change the board with `work`, and say in its answer which changes became suggestions.
pub(crate) fn land(
    whole: &mut Whiteboard,
    landing: &Landing,
    work: impl FnOnce(&mut Board) -> Result<Value, ToolError>,
) -> Result<Value, ToolError> {
    // A change that is made at once takes the place of what was suggested for the same item.
    let mut replaced = Vec::new();
    if arg_opt_str(landing.args, "mode") == Some("direct") {
        whole.suggestions.retain(|id, s| {
            let named =
                s.author.is_claude() && s.before.is_some() && landing.named.contains(&s.item);
            if named {
                replaced.push(id.clone());
            }
            !named
        });
    }
    let (shown, stale) = with_own(whole);
    let mut after = shown.clone();
    let mut answer = work(&mut after)?;

    let ids: BTreeSet<&String> = shown.items.keys().chain(after.items.keys()).collect();
    let is_there = |id: &str| whole.board.items.contains_key(id);
    let mode = whole.board.head.mode.clone();
    // A section that only grows for what goes in it does so when that is accepted.
    let all_wait = landing.all_wait(&mode)?;
    let grows = |id: &String| {
        let (Some(from), Some(to)) = (shown.items.get(id), after.items.get(id)) else {
            return false;
        };
        let size = Item { width: from.width, height: from.height, ..to.clone() };
        all_wait && to.is_section() && is_there(id) && size == *from && !landing.named.contains(id)
    };
    let touched: Vec<&String> = ids
        .into_iter()
        .filter(|id| shown.items.get(*id) != after.items.get(*id) && !grows(id))
        .collect();
    let mut waiting: BTreeSet<&String> = BTreeSet::new();
    for id in &touched {
        let (from, to) = (shown.items.get(*id), after.items.get(*id));
        // One that is only a suggestion can only change there.
        if landing.waits(&mode, from, to)? || (!is_there(id) && from.is_some()) {
            waiting.insert(*id);
        }
    }
    let sections = after.sections();
    let (mut implied, mut linked) = (BTreeSet::new(), BTreeMap::new());
    for section_first in [true, false] {
        for id in &touched {
            let (from, to) = (shown.items.get(*id), after.items.get(*id));
            if to.or(from).is_some_and(Item::is_section) != section_first {
                continue;
            }
            // The arrows of an item go when the item does.
            let host = from.filter(|i| i.is_arrow() && to.is_none());
            let host = host.and_then(|i| i.bound().find(|on| !after.items.contains_key(*on)));
            match host {
                Some(host) if waiting.contains(host) && is_there(id) => {
                    waiting.remove(*id);
                    implied.insert(*id);
                }
                Some(host) if !waiting.contains(host) => drop(waiting.remove(*id)),
                _ => {}
            }
            // What is linked to an item that waits, or goes in a section that does, waits with it.
            let up = std::iter::successors(sections.get(id.as_str()), |id| sections.get(*id));
            let on = to.into_iter().flat_map(Item::bound).map(String::as_str);
            let on = on.chain(up.copied().filter(|_| to.is_some())).find(|on| {
                !is_there(on) && (shown.items.contains_key(*on) || waiting.iter().any(|w| *w == on))
            });
            if let Some(on) = on {
                waiting.insert(*id);
                linked.insert(*id, on.to_string());
            }
        }
    }

    // At once, on the board as the person has it.
    for id in touched.iter().copied().filter(|id| !waiting.contains(id) && !implied.contains(id)) {
        let own = |s: &ItemSuggestion| s.author.is_claude() && s.item == *id;
        let Some(to) = after.items.get(id) else {
            whole.board.remove(std::slice::from_ref(id));
            whole.suggestions.retain(|_, s| !own(s));
            continue;
        };
        let real = match (shown.items.get(id), whole.board.items.get(id)) {
            (Some(from), Some(now)) => overlay(from, now, to).unwrap_or_else(|| to.clone()),
            _ => to.clone(),
        };
        // What is still suggested for it starts from here. One that did not fit stays as it was.
        if !stale.contains(id) {
            whole.suggestions.retain(|_, s| !(own(s) && s.after.is_some() && real == *to));
            for suggestion in whole.suggestions.values_mut().filter(|s| own(s)) {
                suggestion.before = Some(real.clone());
                suggestion.after = suggestion.after.is_some().then(|| to.clone());
            }
        }
        whole.board.items.insert(id.clone(), real);
    }
    // Where an item goes does not wait for its words, since what is in it or beside it goes at once.
    if mode == EditMode::Auto && arg_opt_str(landing.args, "mode").is_none() {
        for id in waiting.iter().filter(|id| !linked.contains_key(**id)) {
            let to = after.items.get(*id).map(|to| (to.x, to.y));
            if let (Some(to), Some(now)) = (to, whole.board.items.get_mut(*id)) {
                (now.x, now.y) = to;
            }
        }
    }

    // Each after what it is linked to or in, whose reason it can have.
    let mut order: Vec<&String> = waiting.iter().copied().collect();
    order.sort_by_key(|id| match after.items.get(*id) {
        Some(item) if item.is_section() => {
            (0, std::iter::successors(sections.get(id.as_str()), |id| sections.get(*id)).count())
        }
        Some(item) if item.is_arrow() => (2, 0),
        _ => (1, 0),
    });
    let mut made = Vec::new();
    for id in order {
        // Making room for something does not take back that an item should go.
        let goes = own(whole, id).is_some_and(|(_, s)| s.after.is_none());
        if goes && after.items.contains_key(id) {
            continue;
        }
        let host = linked.get(id).and_then(|on| own(whole, on)).map(|(_, s)| s.reason.clone());
        let home = home(&whole.board, &after, &sections, id);
        if let Some(suggestion) = suggest(whole, id, after.items.get(id), landing, host, home)? {
            made.push(json!({ "item": id, "suggestion": suggestion }));
        }
    }
    if !replaced.is_empty() {
        answer["replaced_suggestions"] = json!(replaced);
    }
    if !waiting.is_empty() {
        answer["suggested"] = json!(made);
        answer["note_on_suggestions"] = json!(match made.is_empty() {
            true => "This is what the board has already, so nothing is suggested.",
            false => "These wait for the person, who accepts or rejects each in the canvas.",
        });
    }
    Ok(answer)
}

/// Claude's open suggestion for an item.
pub(crate) fn own<'a>(whole: &'a Whiteboard, id: &str) -> Option<(&'a String, &'a ItemSuggestion)> {
    whole.suggestions.iter().find(|(_, s)| s.author.is_claude() && s.item == id)
}

/// Hold `after` as Claude's suggestion for an item, in place of the one it had. Gives its id, or none
/// when nothing is left to suggest.
fn suggest(
    whole: &mut Whiteboard,
    item: &str,
    after: Option<&Item>,
    landing: &Landing,
    host: Option<String>,
    section: Option<Home>,
) -> Result<Option<String>, ToolError> {
    let earlier = own(whole, item).map(|(id, s)| (id.clone(), s.clone()));
    whole.suggestions.retain(|_, s| !(s.author.is_claude() && s.item == item));
    let before = whole.board.items.get(item);
    if before == after {
        return Ok(None);
    }
    let given = |key: &str| {
        let text = arg_opt_str(landing.args, key).map(|s| s.trim().to_string());
        text.filter(|s| !s.is_empty())
    };
    let reason = landing.reasons.get(item).cloned().or_else(|| given("reason"));
    let reason = reason.or_else(|| Some(earlier.as_ref()?.1.reason.clone())).or(host);
    let Some(reason) = reason else {
        return err(format!(
            "The change to `{item}` waits for the person as a suggestion, so it needs a `reason`: why, in one sentence for them."
        ));
    };
    let made = now_after(None);
    let id = match &earlier {
        Some((id, _)) => id.clone(),
        None => {
            // By time too, so that one never takes the name of one that was rejected.
            let digits: String = made.chars().filter(char::is_ascii_digit).collect();
            let name = format!("{}-{digits}", item.get(..40).unwrap_or(item));
            let mut names =
                std::iter::once(name.clone()).chain((2..).map(|n| format!("{name}-{n}")));
            names.find(|id| !whole.suggestions.contains_key(id)).expect("one is free")
        }
    };
    let suggestion = ItemSuggestion {
        version: SUGGESTIONS_VERSION,
        author: Author::claude(),
        created_at: made,
        reason,
        batch: given("batch").or_else(|| earlier.as_ref()?.1.batch.clone()),
        item: item.into(),
        before: before.cloned(),
        after: after.cloned(),
        section,
        extra: earlier.map_or_else(Extra::new, |(_, s)| s.extra),
    };
    whole.suggestions.insert(id.clone(), suggestion);
    Ok(Some(id))
}

/// Accept or reject a suggestion.
pub(crate) fn resolve(whole: &mut Whiteboard, id: &str, accept: bool) -> Result<Value, ToolError> {
    let Some(suggestion) = whole.suggestions.get(id).cloned() else {
        return err(format!(
            "There is no open suggestion `{id}`. read_board lists the ones there are."
        ));
    };
    if accept {
        if let Some(why) = stale(whole, &suggestion) {
            return err(format!("{why} It cannot be accepted."));
        }
        let item = merged(&suggestion, &whole.board).map_err(ToolError::new)?;
        put(&mut whole.board, &suggestion, item);
    }
    whole.suggestions.remove(id);
    if !accept && suggestion.before.is_none() {
        // The arrows that were suggested with it have nothing to link to.
        whole.suggestions.retain(|_, s| {
            let arrow = s.after.as_ref().filter(|_| s.author.is_claude() && s.before.is_none());
            !arrow.is_some_and(|a| a.bound().any(|on| *on == suggestion.item))
        });
    }
    Ok(json!({ "resolved": id, "accepted": accept, "item": suggestion.item }))
}
