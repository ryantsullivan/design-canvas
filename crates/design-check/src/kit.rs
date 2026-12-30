//! What a checker needs to know of a kit: its rules, its components and its tokens.

use std::collections::{BTreeMap, BTreeSet};

use serde::Deserialize;
use serde_json::Value;

use crate::Rules;
use crate::color::Color;

#[derive(Clone, Debug, Default)]
pub struct Kit {
    pub label: String,
    pub rules: Rules,
    pub catalog: Catalog,
    pub tokens: Tokens,
    /// The variables that its styles set besides, without their dashes. Empty when they are not known.
    pub variables: BTreeSet<String>,
}

impl Kit {
    /// The component the kit has for a plain element, such as `img`.
    pub fn instead_of(&self, element: &str) -> Option<String> {
        let prefer = self.rules.components.prefer.iter().find(|p| p.element == element)?;
        prefer.instead.iter().find(|name| self.catalog.component(name).is_some()).cloned()
    }
}

/// A kit's `catalog.json`: every component with its props.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Catalog {
    pub components: Vec<Component>,
    pub icons: BTreeSet<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Component {
    pub name: String,
    /// False for one that draws nothing itself, such as the holder of a dialog's parts.
    pub element: Option<bool>,
    pub props: BTreeMap<String, Prop>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Prop {
    #[serde(rename = "type")]
    pub kind: String,
    pub options: Vec<Value>,
    pub default: Option<Value>,
    /// The group of tokens its options are the names of.
    pub token: Option<String>,
}

impl Catalog {
    pub fn read(json: &Value) -> Result<Self, String> {
        serde_json::from_value(json.clone())
            .map_err(|e| format!("The kit's catalog cannot be read: {e}."))
    }

    pub fn component(&self, name: &str) -> Option<&Component> {
        self.components.iter().find(|c| c.name == name)
    }

    /// The component most likely meant by a name the kit does not have.
    pub fn like(&self, name: &str) -> Option<&str> {
        let names = self.components.iter().map(|c| c.name.as_str());
        closest(name, names)
    }
}

/// Every token by its name in CSS, without the dashes: `space-4`, `color-accent`.
#[derive(Clone, Debug, Default)]
pub struct Tokens {
    pub light: BTreeMap<String, String>,
    pub dark: BTreeMap<String, String>,
}

impl Tokens {
    /// From the kit's three token files, already laid over the shared neutral ones.
    pub fn read(light: &Value, dark: &Value, base: &Value) -> Self {
        let theme = |own: &Value| {
            let mut raw = BTreeMap::new();
            flatten(base, "", &mut raw);
            flatten(own, "", &mut raw);
            raw.iter()
                .map(|(name, value)| (name.replace('.', "-"), resolve(value, &raw, 8)))
                .collect()
        };
        Self { light: theme(light), dark: theme(dark) }
    }

    pub fn has(&self, name: &str) -> bool {
        self.light.contains_key(name) || self.dark.contains_key(name)
    }

    /// The tokens of one group, as their short names and values: `4` and `1rem` in `space`.
    pub fn group<'a>(&'a self, group: &str) -> impl Iterator<Item = (&'a str, &'a str)> {
        let prefix = format!("{group}-");
        self.light
            .iter()
            .filter_map(move |(name, value)| Some((name.strip_prefix(&prefix)?, value.as_str())))
    }

    /// A length token in CSS pixels.
    pub fn pixels(&self, name: &str) -> Option<f64> {
        crate::css::pixels(self.light.get(name)?)
    }

    /// A colour as it is written, or the one its `var(…)` names, in one theme.
    pub fn color(&self, value: &str, dark: bool) -> Option<Color> {
        let theme = if dark { &self.dark } else { &self.light };
        let value = value.trim();
        match value.strip_prefix("var(--").and_then(|v| v.strip_suffix(')')) {
            Some(name) => Color::parse(theme.get(name.trim())?),
            None => Color::parse(value),
        }
    }
}

fn flatten(json: &Value, path: &str, out: &mut BTreeMap<String, Value>) {
    let Some(object) = json.as_object() else { return };
    if let Some(value) = object.get("$value") {
        out.insert(path.into(), value.clone());
        return;
    }
    for (key, value) in object.iter().filter(|(key, _)| !key.starts_with('$')) {
        let path = if path.is_empty() { key.clone() } else { format!("{path}.{key}") };
        flatten(value, &path, out);
    }
}

/// A token's value as CSS writes it, following one that names another (`{color.accent}`).
fn resolve(value: &Value, all: &BTreeMap<String, Value>, depth: usize) -> String {
    match value {
        Value::String(text) => {
            let named = text.strip_prefix('{').and_then(|t| t.strip_suffix('}'));
            match named.and_then(|name| all.get(name)).filter(|_| depth > 0) {
                Some(next) => resolve(next, all, depth - 1),
                None => text.clone(),
            }
        }
        Value::Array(items) => {
            items.iter().map(|v| resolve(v, all, depth)).collect::<Vec<_>>().join(", ")
        }
        other => other.to_string(),
    }
}

/// The name closest to `name`, when one is close enough to have been meant.
pub fn closest<'a>(name: &str, among: impl Iterator<Item = &'a str>) -> Option<&'a str> {
    let wanted = name.to_lowercase();
    among
        .map(|other| (edits(&wanted, &other.to_lowercase()), other))
        .min_by_key(|(distance, _)| *distance)
        .filter(|(distance, _)| *distance <= wanted.chars().count() / 3)
        .map(|(_, other)| other)
}

/// How many letters to add, drop or change to turn one word into the other.
fn edits(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.chars().enumerate() {
        let mut corner = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let change = corner + usize::from(x != *y);
            corner = row[j + 1];
            row[j + 1] = change.min(corner + 1).min(row[j] + 1);
        }
    }
    row[b.len()]
}
