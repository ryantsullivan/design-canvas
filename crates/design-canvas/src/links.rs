//! Links between artboards, for a clickable prototype. They are the `flows` of `canvas.json`.

use std::collections::{BTreeMap, BTreeSet};

use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::arg_opt_str;
use canvas_engine::{ToolError, ToolSpec};
use canvas_tsx::Edit;
use design_model::{
    Extra, Flow, FlowFrom, Manifest, Side, Status, Suggestion, Transition, Trigger, artboard_file,
    free_name,
};
use serde_json::{Value, json};

use crate::code;
use crate::live::Design;
use crate::module::DesignModule;
use crate::suggest;
use crate::tools::{err, no_artboard, path_schema};

/// The longest a link may wait, in milliseconds.
const MAX_DELAY: f64 = 60_000.0;

pub fn specs() -> Vec<ToolSpec> {
    vec![ToolSpec::new(
        "link",
        "Link artboards into a clickable flow, which the person can play on the canvas. Each link goes from an artboard, or an element on it such as a button, to the artboard it opens. Make all the links of a flow in one call, the ways back included. Naming a hotspot that has a link already changes that link.",
        json!({
            "type": "object",
            "properties": {
                "path": path_schema(),
                "links": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": { "type": "string", "description": "To change or remove a link: its id, from the `flows` of read_design." },
                            "from": { "type": "string", "description": "The id of the artboard it starts on." },
                            "element": { "type": "string", "description": "The element to click, by its id from read_design with `elements` or from get_selection. The whole artboard when missing." },
                            "to": { "type": "string", "description": "The id of the artboard it opens." },
                            "trigger": { "enum": ["click", "hover", "delay"], "description": "`click` when missing. `delay` moves on by itself, for a splash or loading screen." },
                            "delay": { "type": "number", "minimum": 0, "maximum": MAX_DELAY, "description": "For the `delay` trigger: how long to wait, in milliseconds." },
                            "transition": { "enum": ["instant", "slide", "fade", "push"], "description": "`instant` when missing. `push` suits a step deeper into the product and `slide` a sheet that opens over it." },
                            "remove": { "type": "boolean", "description": "Take the link with this `id` away." }
                        }
                    }
                }
            },
            "required": ["path", "links"]
        }),
    )]
}

/// The value of one of a few plain names.
fn named<T: Clone>(args: &Value, key: &str, all: &[(&str, T)]) -> Result<Option<T>, ToolError> {
    let Some(value) = args.get(key).filter(|v| !v.is_null()) else { return Ok(None) };
    match all.iter().find(|(name, _)| value == name) {
        Some((_, known)) => Ok(Some(known.clone())),
        None => {
            let names: Vec<String> = all.iter().map(|(name, _)| format!("`{name}`")).collect();
            err(format!("`{key}` is one of {}.", names.join(", ")))
        }
    }
}

fn need_artboard(design: &Design, id: &str) -> Result<(), ToolError> {
    if design.manifest.artboard(id).is_some() {
        return Ok(());
    }
    if suggest::own(design, id).is_some() {
        return err(format!(
            "`{id}` is a suggestion that waits for the person, so nothing can link it yet. Link it once they accept it."
        ));
    }
    Err(no_artboard(&design.manifest, id))
}

/// What the elements of each artboard came to be called, by the ids Claude knows them by. Writing one
/// id into the code can change the ids around it, and later links in the call still use the old ones.
pub(crate) type Renamed = BTreeMap<String, BTreeMap<String, String>>;

/// Write the lasting id of an element into its artboard's code, and give that id.
pub(crate) fn pin(
    design: &mut Design,
    renamed: &mut Renamed,
    artboard: &str,
    given: &str,
) -> Result<String, ToolError> {
    let names = renamed.entry(artboard.into()).or_default();
    let element = names.get(given).map_or(given, String::as_str).to_string();
    let Some(source) = design.sources.get(artboard) else {
        return err(format!("`{}` is missing.", artboard_file(artboard)));
    };
    let anchored = anchored(design, artboard);
    // An id that something points at already is written down as it is.
    let name = anchored.contains(&element).then(|| element.clone());
    let edits = [Edit::Pin { id: element.clone(), name }];
    let edited = code::edit(artboard, source, &edits).map_err(|why| {
        let message = why["message"].as_str().unwrap_or_default();
        ToolError::new(format!(
            "The element `{given}` of `{artboard}` cannot be linked. {message} read_design with `elements` lists the ones there are."
        ))
    })?;
    if edited.source == *source {
        return Ok(element);
    }
    // The id would go on a line that the suggestion may change too, and it may have been read from
    // the code as suggested, where it can be another element.
    let changes_code = |s: &&Suggestion| {
        let code = |side: &Option<Side>| side.as_ref().map(|s| s.source.clone());
        s.artboard == artboard && code(&s.before) != code(&s.after)
    };
    if design.suggestions.values().any(|s| changes_code(&s)) {
        return err(format!(
            "`{artboard}` has a suggestion that waits for the person, so its element `{given}` cannot be given a lasting id now. Try again once they have accepted or rejected the suggestion."
        ));
    }
    let (next, kept, _) = code::keep_ids(artboard, source, &edited.source, &anchored);
    let now = |old: &String| match edited.ids.get(old) {
        Some(now) if !kept.contains(old) => now.clone(),
        _ => old.clone(),
    };
    for name in names.values_mut() {
        *name = now(name);
    }
    for old in edited.ids.keys() {
        names.entry(old.clone()).or_insert_with(|| now(old));
    }
    design.sources.insert(artboard.into(), next);
    Ok(now(&element))
}

/// The ids of an artboard's elements that links and open comments point at.
fn anchored(design: &Design, artboard: &str) -> BTreeSet<String> {
    let open = design.threads.values().filter(|t| t.status == Status::Open).map(|t| &t.anchor);
    let commented = open.filter(|a| a.artboard.as_deref() == Some(artboard));
    let flows = design.manifest.flows.iter().filter(|f| f.from.artboard == artboard);
    let linked = flows.filter_map(|f| f.from.element.as_ref());
    commented.flat_map(|a| &a.elements).chain(linked).cloned().collect()
}

fn position(manifest: &Manifest, id: &str) -> Result<usize, ToolError> {
    manifest.flows.iter().position(|f| f.id == id).ok_or_else(|| {
        ToolError::new(format!(
            "There is no link `{id}` in this design. read_design lists them under `flows`."
        ))
    })
}

const TRIGGERS: [(&str, Trigger); 3] =
    [("click", Trigger::Click), ("hover", Trigger::Hover), ("delay", Trigger::Delay)];
const TRANSITIONS: [(&str, Transition); 4] = [
    ("instant", Transition::Instant),
    ("slide", Transition::Slide),
    ("fade", Transition::Fade),
    ("push", Transition::Push),
];

/// Make or change one link. Gives its id, and that of one it takes the place of.
fn put(
    design: &mut Design,
    renamed: &mut Renamed,
    args: &Value,
) -> Result<(String, Option<String>), ToolError> {
    let id = arg_opt_str(args, "id").filter(|id| !id.is_empty());
    let mut at = id.map(|id| position(&design.manifest, id)).transpose()?;
    let old = at.map(|at| design.manifest.flows[at].clone());
    let given = |key: &str, now: Option<&String>| {
        arg_opt_str(args, key).or(now.map(String::as_str)).map(String::from)
    };
    let from = given("from", old.as_ref().map(|f| &f.from.artboard));
    let to = given("to", old.as_ref().map(|f| &f.to));
    let (Some(from), Some(to)) = (from, to) else {
        return err(
            "A new link needs `from` and `to`, the ids of two artboards. To change one, give its `id`.",
        );
    };
    need_artboard(design, &from)?;
    need_artboard(design, &to)?;
    if from == to {
        return err(format!(
            "A link leads to another artboard, and this one leads from `{to}` back to itself. For what changes within a screen, use state in its code."
        ));
    }

    // What the person does to follow it.
    let delay = match args.get("delay").filter(|v| !v.is_null()).map(Value::as_f64) {
        None => None,
        Some(Some(ms)) if (0.0..=MAX_DELAY).contains(&ms) => Some(ms),
        Some(_) => return err("`delay` is a number of milliseconds, 60,000 at most."),
    };
    let trigger = match (named(args, "trigger", &TRIGGERS)?, delay, &old) {
        (None | Some(Trigger::Delay), Some(_), _) => Trigger::Delay,
        (Some(_), Some(_), _) => return err("`delay` goes with the `delay` trigger only."),
        (Some(trigger), None, _) => trigger,
        (None, None, Some(old)) => old.trigger.clone(),
        (None, None, None) => Trigger::Click,
    };
    let waits = trigger == Trigger::Delay;
    let element = match arg_opt_str(args, "element") {
        Some(element) if waits && !element.is_empty() => {
            return err(
                "A link that waits is about the whole artboard. Leave `element` out, or use the `click` trigger.",
            );
        }
        _ if waits => None,
        Some("") => None,
        Some(element) => Some(pin(design, renamed, &from, element)?),
        // An element is on one artboard, so it does not come along to another.
        None => old.filter(|old| old.from.artboard == from).and_then(|old| old.from.element),
    };

    // One hotspot leads to one place: a link it has already is changed, or gives way.
    let flows = &mut design.manifest.flows;
    let twin = flows.iter().enumerate().position(|(n, f)| {
        Some(n) != at
            && f.from.artboard == from
            && f.from.element == element
            && f.trigger == trigger
    });
    let mut replaced = None;
    if let Some(twin) = twin {
        match &mut at {
            Some(at) => {
                replaced = Some(flows.remove(twin).id);
                *at -= usize::from(twin < *at);
            }
            None => at = Some(twin),
        }
    }
    let at = at.unwrap_or_else(|| {
        let name = format!("{from} to {to}");
        let id = free_name(&name, "link", |id| flows.iter().all(|f| f.id != id));
        let hotspot = FlowFrom { artboard: from.clone(), element: None, extra: Extra::new() };
        flows.push(Flow {
            id,
            from: hotspot,
            to: to.clone(),
            trigger: trigger.clone(),
            delay: None,
            transition: Transition::Instant,
            extra: Extra::new(),
        });
        flows.len() - 1
    });
    let flow = &mut flows[at];
    (flow.from.artboard, flow.from.element, flow.to, flow.trigger) = (from, element, to, trigger);
    flow.delay = if waits { delay.or(flow.delay) } else { None };
    if waits && flow.delay.is_none() {
        return err("A link with the `delay` trigger needs a `delay`, in milliseconds.");
    }
    if let Some(transition) = named(args, "transition", &TRANSITIONS)? {
        flow.transition = transition;
    }
    Ok((flow.id.clone(), replaced))
}

impl DesignModule {
    pub(crate) fn link(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let Some(list) = args.get("links").and_then(Value::as_array).filter(|l| !l.is_empty())
        else {
            return err("`links` is a list of links, each with `from` and `to`.");
        };
        self.change(live, |design| {
            if design.only_suggests() {
                return err(
                    "This design takes every change as a suggestion, by its mode or because it is in review or approved, and a link cannot be one. Tell them which links you would make, or ask them to let you change the design.",
                );
            }
            let before = design.sources.clone();
            let (mut made, mut removed) = (Vec::new(), Vec::new());
            let mut renamed = Renamed::new();
            for args in list {
                if args.get("remove").and_then(Value::as_bool) == Some(true) {
                    let Some(id) = arg_opt_str(args, "id") else {
                        return err("To remove a link, give its `id`.");
                    };
                    let at = position(&design.manifest, id)?;
                    removed.push(design.manifest.flows.remove(at).id);
                } else {
                    let (id, replaced) = put(design, &mut renamed, args)?;
                    removed.extend(replaced);
                    if !made.contains(&id) {
                        made.push(id);
                    }
                }
            }
            let links: Vec<&Flow> =
                design.manifest.flows.iter().filter(|f| made.contains(&f.id)).collect();
            let mut out = json!({ "links": links });
            if !removed.is_empty() {
                out["removed"] = json!(removed);
            }
            // An id written into the code makes a new version of it.
            let code: Vec<Value> = design
                .sources
                .iter()
                .filter_map(|(id, now)| Some((id, before.get(id)?, now)))
                .filter(|(_, was, now)| was != now)
                .map(|(id, was, now)| self.changed(id, was, now))
                .collect();
            if !code.is_empty() {
                out["ids_written"] = json!(code);
            }
            Ok(out)
        })
    }
}
