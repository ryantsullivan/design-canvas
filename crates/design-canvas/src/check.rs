//! Holding a design to its kit: what `design-check` finds in the live design, with what the open
//! pages measured of the artboards they drew.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::Mutex;

use canvas_tsx::Reading;
use design_check::{Board, Drawn, Finding, Kit, Severity, check_canvas};
use design_model::{Artboard, Fidelity, artboard_file, is_empty_source};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::code;
use crate::kit::Kits;
use crate::live::Design;
use crate::specimen;

/// What pages measured of each artboard, by design and artboard. The last one counts.
#[derive(Default)]
pub struct Drawings(Mutex<HashMap<(String, String), Drawing>>);

struct Drawing {
    look: Look,
    drawn: Vec<Drawn>,
}

/// All that decides how an artboard looks.
#[derive(Debug, Deserialize)]
pub struct Look {
    source: String,
    width: f64,
    height: f64,
    #[serde(default)]
    fidelity: Fidelity,
    #[serde(default)]
    tweaks: BTreeMap<String, Value>,
    kit: String,
    /// What the kit was when it was drawn: see [`Kits::look`].
    kit_look: String,
}

impl Look {
    /// Whether the artboard `id` looks like this now.
    fn is_now(&self, design: &Design, id: &str) -> bool {
        let Design { manifest, sources, .. } = design;
        let Some(artboard) = manifest.artboard(id) else { return false };
        // `4` and `4.0` are the same number, whichever way it came here.
        let same = |a: &Value, b: &Value| match (a.as_f64(), b.as_f64()) {
            (Some(a), Some(b)) => a == b,
            _ => a == b,
        };
        let none = BTreeMap::new();
        let tweaks = manifest.tweaks.get(id).unwrap_or(&none);
        sources.get(id) == Some(&self.source)
            && (artboard.width, artboard.height) == (self.width, self.height)
            && artboard.fidelity == self.fidelity
            && manifest.kit == self.kit
            && tweaks.len() == self.tweaks.len()
            && tweaks.iter().all(|(k, v)| self.tweaks.get(k).is_some_and(|own| same(own, v)))
    }
}

impl Drawings {
    /// Keep what a page measured, unless the design has moved on from what it drew.
    pub fn keep(
        &self,
        path: &str,
        kits: &Kits,
        design: &Design,
        artboard: &str,
        look: Look,
        drawn: Vec<Drawn>,
    ) {
        if look.is_now(design, artboard) && look.kit_look == kits.look(&look.kit) {
            let key = (path.to_string(), artboard.to_string());
            self.0.lock().unwrap().insert(key, Drawing { look, drawn });
        }
    }

    /// The drawings of an artboard, when it still looks as it did in them.
    fn of(&self, path: &str, kit_look: &str, design: &Design, artboard: &str) -> Vec<Drawn> {
        let all = self.0.lock().unwrap();
        let kept = all.get(&(path.to_string(), artboard.to_string()));
        let now = |d: &&Drawing| d.look.is_now(design, artboard) && d.look.kit_look == kit_look;
        kept.filter(now).map(|d| d.drawn.clone()).unwrap_or_default()
    }
}

/// A checked design.
#[derive(Debug, Serialize)]
pub struct Report {
    pub findings: Vec<Finding>,
    /// The artboards no page has drawn in both themes as they are now. Their contrast and tap targets are judged
    /// from the code, as far as it says.
    pub unmeasured: Vec<String>,
    /// What is wrong with the kit or its rules, when something else had to stand in.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

/// Check one artboard's source against its kit. Code that cannot be read has no findings, since
/// [`code::check`] says what is wrong with it. This needs no running engine.
pub fn artboard(kit: &Kit, artboard: &Artboard, source: &str) -> Vec<Finding> {
    let reading = code::read(&artboard.id, source);
    let check = |reading| Board { artboard, reading: &reading, drawn: &[] }.check(kit);
    reading.map(check).unwrap_or_default()
}

/// Check a whole design, or `only` one artboard of it with the states and flows that are its own.
pub fn design(
    root: &Path,
    path: &str,
    kits: &Kits,
    design: &Design,
    drawings: &Drawings,
    only: Option<&str>,
) -> Report {
    let Design { manifest, sources, .. } = design;
    let (kit, problem) = kits.rules(&manifest.kit);
    let kit_look = kits.look(&manifest.kit);
    let folder = root.join(path);
    let wanted = |id: &str| only.is_none_or(|only| only == id);
    let mut readings: BTreeMap<String, Reading> = BTreeMap::new();
    let (mut findings, mut unmeasured) = (vec![], vec![]);
    for artboard in &manifest.artboards {
        let id = &artboard.id;
        let Some(source) = sources.get(id) else {
            if wanted(id) {
                let message = format!("`{}` is missing.", artboard_file(id));
                findings.push(Finding::new("broken-code", Severity::Error, message).on(id));
            }
            continue;
        };
        if let Some(reading) = code::read(id, source) {
            readings.insert(id.clone(), reading);
        }
        if !wanted(id) {
            continue;
        }
        for problem in code::check(root, &folder, id, source).errors {
            let mut finding = Finding::new("broken-code", Severity::Error, problem.message).on(id);
            (finding.line, finding.column) = (Some(problem.line), Some(problem.column));
            findings.push(finding);
        }
        let drawn = drawings.of(path, &kit_look, design, id);
        let both = [false, true].iter().all(|dark| drawn.iter().any(|d| d.dark == *dark));
        if !both && !is_empty_source(source) {
            unmeasured.push(id.clone());
        }
        if let Some(reading) = readings.get(id) {
            findings.extend(Board { artboard, reading, drawn: &drawn }.check(&kit));
        }
    }
    // What a specimen writes out is the kit itself, and `kit_check` judges that.
    let mark = manifest.extra.get(specimen::MARK).map_or(&Value::Null, |mark| &mark["artboards"]);
    let made = |id: &str| mark.get(id).is_some();
    unmeasured.retain(|id: &String| !made(id));
    let canvas = check_canvas(&kit, manifest, sources, &readings);
    findings.extend(canvas.into_iter().filter(|f| only.is_none() || f.artboard.as_deref() == only));
    findings.retain(|f| f.rule == "broken-code" || !f.artboard.as_deref().is_some_and(made));
    Report { findings, unmeasured, problem }
}
