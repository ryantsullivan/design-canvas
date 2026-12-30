//! A kit's `rules.json`: what a design drawn with it is held to.

use std::collections::BTreeMap;

use regex::Regex;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};

use crate::Severity;

/// The version of `rules.json` this code reads.
pub const VERSION: u64 = 1;

/// A read `rules.json`. A part a kit leaves out is not checked, but for contrast and tap targets, which
/// have a floor of their own, and the palette, which is locked until a kit opens it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Rules {
    pub palette: Palette,
    /// The sizes and faces to choose from, by the name of the scale.
    pub scales: BTreeMap<String, Scale>,
    pub contrast: Contrast,
    pub tap_target: TapTarget,
    pub states: States,
    /// Looks the kit does not have.
    pub banned: Vec<Banned>,
    pub components: Components,
    pub charts: Charts,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Palette {
    /// Whether every colour has to be one of the kit's.
    pub locked: bool,
    /// Colours that may be written as they are, such as `transparent`.
    pub allow: Vec<String>,
}

impl Default for Palette {
    fn default() -> Self {
        let allow = ["transparent", "currentColor", "inherit", "none"].map(String::from).into();
        Self { locked: true, allow }
    }
}

/// CSS properties that take their value from one group of tokens.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scale {
    /// The group's name: `space` for `var(--space-4)`.
    pub tokens: String,
    /// `padding` stands for `padding-top` and the rest as well.
    pub properties: Vec<String>,
    /// Values that may be written as they are.
    #[serde(default)]
    pub allow: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Contrast {
    pub text: f64,
    /// From 24px, or from 18.66px in bold.
    pub large_text: f64,
    pub non_text: f64,
    /// Pairs of the kit's own colours, for checking the kit itself.
    pub pairs: Vec<(String, String, f64)>,
}

impl Default for Contrast {
    fn default() -> Self {
        Self { text: 4.5, large_text: 3.0, non_text: 3.0, pairs: vec![] }
    }
}

/// The least width and height of what is pressed, in CSS pixels.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct TapTarget {
    pub minimum: f64,
    /// On a screen narrower than `touch_below_width`, which is used with a finger.
    pub touch: f64,
    pub touch_below_width: f64,
}

impl Default for TapTarget {
    fn default() -> Self {
        Self { minimum: 24.0, touch: 44.0, touch_below_width: 600.0 }
    }
}

/// The states a screen is not done without, each on an artboard of its own.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct States {
    pub screen: Vec<String>,
    /// Worth having, and never reported as missing.
    pub optional: Vec<String>,
}

impl Default for States {
    fn default() -> Self {
        let screen = ["empty", "loading", "error"].map(String::from).into();
        Self { screen, optional: vec!["overflow".into()] }
    }
}

/// A look the kit does not have: a pattern found in the value of one of these properties.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Banned {
    pub id: String,
    pub properties: Vec<String>,
    #[serde(serialize_with = "write_pattern", deserialize_with = "read_pattern")]
    pub pattern: Regex,
    #[serde(default = "warning")]
    pub severity: Severity,
    pub message: String,
}

impl PartialEq for Banned {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
            && self.properties == other.properties
            && self.pattern.as_str() == other.pattern.as_str()
            && self.severity == other.severity
            && self.message == other.message
    }
}

fn write_pattern<S: serde::Serializer>(pattern: &Regex, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(pattern.as_str())
}

fn read_pattern<'de, D: Deserializer<'de>>(d: D) -> Result<Regex, D::Error> {
    let text = String::deserialize(d)?;
    Regex::new(&text).map_err(|_| {
        serde::de::Error::custom(format!("the pattern `{text}` is not a regular expression"))
    })
}

fn warning() -> Severity {
    Severity::Warning
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Components {
    pub prefer: Vec<Prefer>,
    pub limits: Vec<Limit>,
}

/// A plain HTML element that the kit has components for.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefer {
    pub element: String,
    #[serde(rename = "use")]
    pub instead: Vec<String>,
}

/// How often a component may be on one screen.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    pub component: String,
    /// Only those with these props.
    #[serde(default)]
    pub when: Map<String, Value>,
    pub per_screen: usize,
    #[serde(default = "warning")]
    pub severity: Severity,
    pub message: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Charts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_series: Option<usize>,
}

/// The parts of a `rules.json`, each read by itself so that every mistake is named at once.
const PARTS: [&str; 8] =
    ["palette", "scales", "contrast", "tapTarget", "states", "banned", "components", "charts"];

impl Rules {
    /// Read a `rules.json`, or say what is wrong with it as plain sentences. Fields this version does
    /// not know are passed over.
    pub fn read(json: &Value) -> Result<Self, Vec<String>> {
        let Some(object) = json.as_object() else {
            return Err(vec!["The rules must be a JSON object.".into()]);
        };
        let mut wrong = Vec::new();
        match object.get("version").map(Value::as_u64) {
            Some(Some(VERSION)) => {}
            Some(Some(newer)) if newer > VERSION => {
                return Err(vec![format!(
                    "The rules have version {newer}, and this design-canvas reads version {VERSION}. Update the plugin to use them."
                )]);
            }
            _ => wrong.push(format!("`version` must be {VERSION}.")),
        }
        for part in PARTS {
            let Some(value) = object.get(part) else { continue };
            let only = Value::Object(Map::from_iter([(part.to_string(), value.clone())]));
            if let Err(e) = serde_json::from_value::<Self>(only) {
                wrong.push(format!("`{part}` cannot be read: {e}."));
            }
        }
        if !wrong.is_empty() {
            return Err(wrong);
        }
        let rules: Self = serde_json::from_value(json.clone())
            .map_err(|e| vec![format!("The rules cannot be read: {e}.")])?;
        let (contrast, tap) = (&rules.contrast, &rules.tap_target);
        let ratios = [contrast.text, contrast.large_text, contrast.non_text];
        if !ratios
            .iter()
            .chain(contrast.pairs.iter().map(|p| &p.2))
            .all(|r| (1.0..=21.0).contains(r))
        {
            wrong.push("A contrast ratio must be between 1 and 21.".into());
        }
        if [tap.minimum, tap.touch, tap.touch_below_width].iter().any(|n| *n < 0.0) {
            wrong.push("The sizes in `tapTarget` cannot be negative.".into());
        }
        if wrong.is_empty() { Ok(rules) } else { Err(wrong) }
    }
}
