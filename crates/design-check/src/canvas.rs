//! What only the whole design can tell: missing states, and flows that lead nowhere.

use std::collections::BTreeMap;

use canvas_tsx::Reading;
use design_model::{
    Artboard, ArtboardKind, Flow, Manifest, Trigger, artboard_file, is_empty_source,
};

use crate::{Finding, Kit, Severity, either};

/// Check the design as a whole. `sources` has the artboards' code by id, and `readings` what of it
/// could be read.
pub fn check_canvas(
    kit: &Kit,
    design: &Manifest,
    sources: &BTreeMap<String, String>,
    readings: &BTreeMap<String, Reading>,
) -> Vec<Finding> {
    let mut out = Vec::new();
    // An artboard nobody has filled is a place for a screen, not the screen.
    let drawn = |a: &Artboard| sources.get(&a.id).is_some_and(|source| !is_empty_source(source));
    for artboard in &design.artboards {
        match artboard.kind {
            ArtboardKind::Screen if drawn(artboard) && !only_presents(artboard) => {
                out.extend(missing_states(kit, design, artboard, sources, drawn));
            }
            ArtboardKind::State => out.extend(loose_state(design, artboard)),
            _ => {}
        }
    }
    for flow in &design.flows {
        let mut found = broken_flow(design, flow, sources, readings);
        for finding in &mut found {
            finding.flow = Some(flow.id.clone());
            finding.artboard =
                design.artboard(&flow.from.artboard).map(|_| flow.from.artboard.clone());
        }
        out.append(&mut found);
    }
    out
}

/// Whether a screen only presents, as its name says. Such a page always looks the same, so it has no
/// data that could be missing, late or wrong.
fn only_presents(screen: &Artboard) -> bool {
    let name = screen.name.to_lowercase();
    ["landing page", "marketing page", "pricing page", "home page", "homepage"]
        .iter()
        .any(|page| name.contains(page))
}

fn missing_states(
    kit: &Kit,
    design: &Manifest,
    screen: &Artboard,
    sources: &BTreeMap<String, String>,
    drawn: impl Fn(&Artboard) -> bool,
) -> Option<Finding> {
    // One that is still a copy of its screen shows nothing of the state yet.
    let source = |id: &str| sources.get(id).map(|s| without_ids(s));
    let tweaks = |id: &str| design.tweaks.get(id).filter(|set| !set.is_empty());
    let copies =
        |a: &Artboard| source(&a.id) == source(&screen.id) && tweaks(&a.id) == tweaks(&screen.id);
    let has = |state: &str| {
        design.artboards.iter().any(|a| {
            a.kind == ArtboardKind::State
                && a.of.as_deref() == Some(&screen.id)
                && a.state.as_deref().is_some_and(|s| s.eq_ignore_ascii_case(state))
                && drawn(a)
                && !copies(a)
        })
    };
    let missing: Vec<String> =
        kit.rules.states.screen.iter().filter(|state| !has(state)).cloned().collect();
    if missing.is_empty() {
        return None;
    }
    let message = format!(
        "The screen \"{}\" has no artboard yet for when it is {}. Add each as a `state` of `{}`.",
        screen.name,
        said(&missing),
        screen.id
    );
    let mut finding = Finding::new("missing-state", Severity::Warning, message).on(&screen.id);
    finding.missing = missing;
    Some(finding)
}

/// Code without the ids that links and comments write into it, which change nothing that shows.
fn without_ids(source: &str) -> String {
    const ID: &str = "data-dc-id=\"";
    let mut parts = source.trim().split(ID);
    let mut out = parts.next().unwrap_or_default().trim_end().to_string();
    for part in parts {
        out.push_str(part.split_once('"').map_or("", |(_, rest)| rest).trim_end());
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// States as they read in a sentence: "empty, loading or showing an error".
fn said(states: &[String]) -> String {
    let word = |state: &String| match state.as_str() {
        "error" => "showing an error".to_string(),
        "overflow" => "with too much content".to_string(),
        other => other.to_string(),
    };
    let words: Vec<String> = states.iter().map(word).collect();
    match words.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} or {last}", rest.join(", ")),
        _ => words.concat(),
    }
}

fn loose_state(design: &Manifest, state: &Artboard) -> Option<Finding> {
    let message = match (&state.of, &state.state) {
        (None, _) => format!(
            "The state \"{}\" does not say which screen it belongs to. Set its `of`.",
            state.name
        ),
        (Some(of), _) if design.artboard(of).is_none() || *of == state.id => format!(
            "The state \"{}\" belongs to `{of}`, which is not another artboard here. Set its `of`.",
            state.name
        ),
        (_, None) => format!(
            "The state \"{}\" does not say which state it shows, such as `empty`. Set its `state`.",
            state.name
        ),
        _ => return None,
    };
    Some(Finding::new("loose-state", Severity::Error, message).on(&state.id))
}

fn broken_flow(
    design: &Manifest,
    flow: &Flow,
    sources: &BTreeMap<String, String>,
    readings: &BTreeMap<String, Reading>,
) -> Vec<Finding> {
    let mut out = Vec::new();
    let mut add = |severity, message| out.push(Finding::new("broken-flow", severity, message));
    let (from, to) = (&flow.from.artboard, &flow.to);
    let ids: Vec<&str> = design.artboards.iter().map(|a| a.id.as_str()).collect();
    for (id, way) in [(from, "starts on"), (to, "leads to")] {
        if design.artboard(id).is_none() {
            let there = match ids.is_empty() {
                true => String::new(),
                false => format!(" There is {}.", either(&ids)),
            };
            add(
                Severity::Error,
                format!("This flow {way} `{id}`, which is not on the canvas.{there}"),
            );
        } else if !sources.contains_key(id) {
            add(
                Severity::Error,
                format!("This flow {way} `{id}`, whose file `{}` is missing.", artboard_file(id)),
            );
        }
    }
    if let (Some(element), Some(reading)) = (&flow.from.element, readings.get(from))
        && !reading.elements.iter().any(|e| e.id == *element)
    {
        add(
            Severity::Error,
            format!(
                "This flow starts on the element `{element}`, which is not in `{from}` any more. Link it from another element."
            ),
        );
    }
    if from == to && design.artboard(to).is_some() {
        add(Severity::Warning, format!("This flow leads from `{from}` back to itself."));
    }
    if flow.trigger == Trigger::Delay && flow.delay.is_none() {
        add(Severity::Warning, "This flow waits before it moves on, but has no `delay`.".into());
    }
    out
}
