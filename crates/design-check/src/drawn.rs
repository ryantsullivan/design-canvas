//! Contrast and tap targets, from what a page measured when it drew an artboard.

use std::collections::BTreeMap;

use canvas_tsx::Reading;
use design_model::Artboard;
use serde::{Deserialize, Serialize};

use crate::color::{Color, contrast};
use crate::{Finding, Kit, Severity};

/// One drawing of an artboard, in one theme.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Drawn {
    #[serde(default)]
    pub dark: bool,
    #[serde(default)]
    pub texts: Vec<Words>,
    #[serde(default)]
    pub controls: Vec<Control>,
    /// How many pixels of what it holds are past its lower edge.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub below: Option<f64>,
}

/// Words on the artboard. Elements are named by the closest `data-dc-id`; `~2` after it says which
/// copy of a repeated one.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Words {
    pub element: String,
    pub color: String,
    /// What is behind them, with everything see-through worked in. None over a picture.
    pub background: Option<String>,
    /// In CSS pixels.
    pub size: f64,
    pub weight: f64,
}

/// Something to press, in the artboard's own pixels.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Control {
    pub element: String,
    pub width: f64,
    pub height: f64,
}

/// The id in the source of an element on the page.
fn source_id(element: &str) -> &str {
    match element.rsplit_once('~') {
        Some((id, copy)) if copy.bytes().all(|b| b.is_ascii_digit()) => id,
        _ => element,
    }
}

/// The least side of what is pressed on this artboard.
pub(crate) fn tap_size(kit: &Kit, artboard: &Artboard) -> f64 {
    let rule = &kit.rules.tap_target;
    let touch = artboard.width < rule.touch_below_width;
    if touch { rule.touch.max(rule.minimum) } else { rule.minimum }
}

pub(crate) fn tap_finding(
    kit: &Kit,
    artboard: &Artboard,
    width: f64,
    height: f64,
) -> Option<Finding> {
    // Half a pixel is lost to rounding, not to a choice.
    let least = tap_size(kit, artboard);
    let side = width.min(height);
    if side + 0.5 >= least {
        return None;
    }
    let finger = least > kit.rules.tap_target.minimum;
    let severity = match side + 0.5 < kit.rules.tap_target.minimum {
        true => Severity::Error,
        false => Severity::Warning,
    };
    let why = if finger { "a finger needs" } else { "it needs" };
    let size = match width.is_finite() {
        true => format!("{} by {} px", width.round(), height.round()),
        false => format!("{} px high", height.round()),
    };
    let message = format!("This is {size} to press, and {why} at least {least} px each way.");
    Some(Finding::new("tap-target", severity, message))
}

pub(crate) fn check(
    kit: &Kit,
    artboard: &Artboard,
    reading: &Reading,
    drawn: &[Drawn],
    out: &mut Vec<Finding>,
) {
    let below = drawn.iter().filter_map(|d| d.below).fold(0.0, f64::max);
    if below >= 1.0 {
        out.push(below_finding(artboard, below));
    }
    let mut place = |id: &str, mut finding: Finding| {
        if let Some(element) = reading.elements.iter().find(|e| e.id == id) {
            (finding.line, finding.column) = (Some(element.line), Some(element.column));
        }
        finding.element = Some(id.into());
        out.push(finding);
    };
    // One finding for an element however many copies, lines and themes it fails in: the worst.
    let mut worst: BTreeMap<&str, (f64, f64, bool)> = BTreeMap::new();
    for (dark, words) in drawn.iter().flat_map(|d| d.texts.iter().map(|w| (d.dark, w))) {
        let Some(back) = words.background.as_deref().and_then(Color::parse) else { continue };
        let Some(front) = Color::parse(&words.color) else { continue };
        let large = words.size >= 24.0 || (words.size >= 18.66 && words.weight >= 700.0);
        let rule = &kit.rules.contrast;
        let least = if large { rule.large_text } else { rule.text };
        let ratio = contrast(front, back);
        if ratio + 0.005 >= least {
            continue;
        }
        let at = worst.entry(source_id(&words.element)).or_insert((ratio, least, dark));
        if ratio / least < at.0 / at.1 {
            *at = (ratio, least, dark);
        }
    }
    for (id, (ratio, least, dark)) in worst {
        place(id, contrast_finding(ratio, least, dark));
    }
    let mut smallest: BTreeMap<&str, &Control> = BTreeMap::new();
    // One that is folded away has no size, and says nothing about the others.
    let shows = |c: &&Control| c.width > 0.0 && c.height > 0.0;
    for control in drawn.iter().flat_map(|d| &d.controls).filter(shows) {
        let at = smallest.entry(source_id(&control.element)).or_insert(control);
        if control.width.min(control.height) < at.width.min(at.height) {
            *at = control;
        }
    }
    for (id, control) in smallest {
        if let Some(finding) = tap_finding(kit, artboard, control.width, control.height) {
            place(id, finding);
        }
    }
}

fn below_finding(artboard: &Artboard, below: f64) -> Finding {
    let message = format!(
        "{} px of what it holds are below its edge. Playing scrolls to them, but pictures and exports leave them out. A height of {} px shows all of it.",
        below.round(),
        (artboard.height + below).round()
    );
    Finding::new("below-edge", Severity::Warning, message)
}

pub(crate) fn contrast_finding(ratio: f64, least: f64, dark: bool) -> Finding {
    let theme = if dark { "dark" } else { "light" };
    // Rounded down, so that 4.49 never reads as the 4.5 it misses.
    let ratio = (ratio * 10.0).floor() / 10.0;
    let message = format!(
        "This text is hard to read in the {theme} theme: its contrast is {ratio}:1, and it needs {least}:1. Use a stronger text color or another background from the kit."
    );
    Finding::new("contrast", Severity::Error, message)
}
