//! The settings of one chart: read, changed and looked over.

use std::fmt::{self, Display, Formatter};

use serde_json::{Map, Value};

use crate::charts::Kind;
use crate::mark::{Mark, MarkKind};
use crate::settings::{Names, Setting, setting};

/// The settings of a chart as its file has them, two steps deep: `{ "sort": "down", "value": { "max": 500 } }`.
pub type Fields = Map<String, Value>;

/// More than this many callouts are hard to place well.
pub const MOST_CALLOUTS: usize = 5;

/// Something in a file that is not drawn as it stands. It is kept there, and never drawn as something else.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Problem {
    pub key: String,
    /// A whole sentence.
    pub message: String,
}

impl Display for Problem {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

/// What a file says for a key such as `sort` or `value.max`. `None` stands for the default.
pub fn get<'a>(chart: &'a Fields, key: &str) -> Option<&'a Value> {
    match key.split_once('.') {
        None => chart.get(key),
        Some((first, rest)) => chart.get(first)?.get(rest),
    }
}

/// Changes a setting. Only what differs is saved, so what would be there anyway is taken out of the file. The error is a
/// sentence for the person, and the chart is then as it was.
///
/// `base` is what is said somewhere else already, and lies under the file: [`Chart::base`](crate::Chart::base) of the
/// chart that a widget's sentence names. Where the file itself says the kind, it is empty.
pub fn set(chart: &mut Fields, base: &Fields, key: &str, value: Value) -> Result<(), String> {
    let Some(known) = setting(key) else {
        return Err(format!("There is no setting called {key}."));
    };
    if let Some(wants) = known.refuses(&value) {
        return Err(sentence(key, &wants));
    }
    let (first, rest) = key.split_once('.').map_or((key, None), |(a, b)| (a, Some(b)));
    // What the setting is once this key is gone: what all names say, then the base, then the default.
    let all = format!("{first}.*");
    let for_all = known.each.is_some() && rest != Some("*");
    let anyway = (for_all.then(|| get(chart, &all)).flatten())
        .or_else(|| get(base, key))
        .or_else(|| for_all.then(|| get(base, &all)).flatten())
        .cloned()
        .or_else(|| known.default_value());
    if anyway.as_ref() == Some(&value) {
        reset(chart, key);
        return Ok(());
    }
    let Some(rest) = rest else {
        chart.insert(key.into(), value);
        return Ok(());
    };
    let part = chart.entry(first).or_insert_with(|| Value::Object(Map::new()));
    let Some(part) = part.as_object_mut() else {
        return Err(format!("{first} in the file is not a group of settings."));
    };
    part.insert(rest.into(), value);
    Ok(())
}

/// A chart with its base under it, as it is drawn.
pub fn with_base(chart: &Fields, base: &Fields) -> Fields {
    let mut out = base.clone();
    for (first, value) in chart {
        match (out.get_mut(first).and_then(Value::as_object_mut), value.as_object()) {
            (Some(under), Some(over)) => under.extend(over.clone()),
            _ => {
                out.insert(first.clone(), value.clone());
            }
        }
    }
    out
}

/// Puts one setting back to its default. To put back all of them, clear the chart.
pub fn reset(chart: &mut Fields, key: &str) {
    let Some((first, rest)) = key.split_once('.') else {
        chart.remove(key);
        return;
    };
    let is_empty = chart.get_mut(first).and_then(Value::as_object_mut).is_some_and(|part| {
        part.remove(rest);
        part.is_empty()
    });
    if is_empty {
        chart.remove(first);
    }
}

fn sentence(key: &str, wants: &str) -> String {
    let wants = wants.trim_end_matches('.');
    let verb = if wants.starts_with("is ") { "is not used: it " } else { "" };
    format!("The setting {key} {verb}{wants}.")
}

/// What in a chart cannot be used, and why. Settings that this kind does not use are fine: they wait until the chart is
/// changed back.
pub fn check(kind: Kind, chart: &Fields) -> Vec<Problem> {
    let mut problems = Vec::new();
    let mut callouts = 0;
    for (key, value) in entries(chart) {
        let Some(known) = setting(&key) else {
            let message = format!("This version does not know the setting {key}. It is kept.");
            problems.push(Problem { key, message });
            continue;
        };
        if let Some(wants) = known.refuses(value) {
            problems.push(Problem { message: sentence(&key, &wants), key });
            continue;
        }
        if known.each == Some(Names::Marks) {
            let Some(mark) = value.as_str().and_then(|line| line.parse::<Mark>().ok()) else {
                continue;
            };
            callouts += usize::from(mark.kind() == MarkKind::Callout);
            if callouts > MOST_CALLOUTS && mark.kind() == MarkKind::Callout {
                let message =
                    format!("A chart shows {MOST_CALLOUTS} callouts, and {key} is one more.");
                problems.push(Problem { key, message });
            } else if !Setting::of_mark(mark.kind()).fits(kind) {
                let (mark, kind) = (mark.kind().word(), kind.word());
                let message =
                    format!("A {kind} chart does not show the mark {mark} of {key}. It is kept.");
                problems.push(Problem { key, message });
            }
        }
    }
    problems
}

/// Every setting with its key, one or two steps deep.
fn entries(chart: &Fields) -> Vec<(String, &Value)> {
    let mut out = Vec::new();
    for (first, value) in chart {
        match value.as_object() {
            Some(part) => out.extend(part.iter().map(|(rest, v)| (format!("{first}.{rest}"), v))),
            None => out.push((first.clone(), value)),
        }
    }
    out
}

impl Setting {
    /// The setting of a mark.
    pub fn of_mark(kind: MarkKind) -> &'static Setting {
        crate::SETTINGS
            .iter()
            .find(|one| matches!(one.takes, crate::Takes::Mark(of) if of == kind))
            .expect("every kind of mark is in the list")
    }
}
