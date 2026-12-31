//! What a page can offer for a chart: its settings, by the part that they change, and the parts of a mark's line.

use canvas_chart_file::{
    Kind, Mark, MarkKind, Names, Part, Reach, SETTINGS, Setting, Takes, Unset, When,
};
use serde_json::{Map, Value as Json, json};

use crate::file::is_offered;

/// The settings that change something in the picture of a kind, in the order of the list.
pub(crate) fn settings(kind: Kind, divided: bool) -> Json {
    SETTINGS
        .iter()
        .filter(|one| is_offered(one, kind, divided))
        .map(|one| offer(one, kind))
        .collect()
}

fn offer(one: &Setting, kind: Kind) -> Json {
    let mut out = Map::new();
    let mut put = |key: &str, value: Json| out.insert(key.into(), value);
    // Bars that lie have their numbers along the bottom.
    let lies = kind == Kind::Bar;
    let label = match one.key {
        "value.min" if lies => "Left end",
        "value.max" if lies => "Right end",
        _ => one.label,
    };
    put("key", json!(one.key));
    put("label", json!(label));
    put("choice", json!(one.choice));
    let is_line = matches!(one.takes, Takes::Mark(MarkKind::Line));
    // A line at a category is not drawn yet.
    let parts = one.at.iter().filter(|part| !is_line || **part != Part::CategoryAxis);
    put("parts", parts.filter_map(|part| part_word(*part)).collect());
    put("words", json!(one.words.split(", ").collect::<Vec<_>>()));
    if one.reach == Reach::Beside {
        put("beside", json!(true));
    }
    if let Some(each) = one.each {
        put(
            "each",
            json!(match each {
                Names::Series => "series",
                Names::Columns => "columns",
                Names::Points => "points",
                Names::Marks => "marks",
            }),
        );
    }
    let when = match one.when {
        When::Always => None,
        When::OneSeries => Some("one series"),
        When::ManySeries => Some("many series"),
        When::Stacked => Some("stacked"),
        When::Dates => Some("dates"),
        When::OnePicked => Some("one picked"),
        When::TwoPicked => Some("two picked"),
    };
    if let Some(when) = when {
        put("when", json!(when));
    }
    match one.default {
        Unset::Is(_) => put("default", one.default_value().unwrap_or_default()),
        Unset::Rule(rule) => put("rule", json!(rule)),
        Unset::Nothing | Unset::Kit(_) => None,
    };
    let is_line = matches!(kind, Kind::Line | Kind::Area);
    let is_dots = matches!(kind, Kind::Scatter | Kind::Bubble);
    let listed = |words: &[(&str, &str)]| -> Json {
        let is_drawn = |word: &str| match (one.key, word) {
            ("legend.place", "ends") => is_line,
            ("labels.say", "value" | "name") => true,
            ("labels.say", word) => word == "share" && !is_dots,
            // Both are drawn as dashes.
            ("line", word) => word != "dotted",
            _ => true,
        };
        words.iter().filter(|(word, _)| is_drawn(word)).map(|(a, b)| json!([a, b])).collect()
    };
    let far = |n: f64| if n.abs() < 1e300 { json!(n) } else { Json::Null };
    let takes = match one.takes {
        Takes::YesNo => json!({ "is": "yes or no" }),
        Takes::OneOf(words) => json!({ "is": "one of", "of": listed(words) }),
        Takes::SomeOf(words) => json!({ "is": "some of", "of": listed(words) }),
        Takes::Number(least, most) => {
            json!({ "is": "number", "least": far(least), "most": far(most) })
        }
        Takes::Whole(least, most) => json!({ "is": "whole", "least": least, "most": most }),
        Takes::Pair => json!({ "is": "pair" }),
        Takes::Move => json!({ "is": "move" }),
        Takes::Text => json!({ "is": "text" }),
        Takes::Texts => json!({ "is": "names" }),
        Takes::Format => json!({ "is": "format" }),
        Takes::Color => json!({ "is": "color" }),
        Takes::Colors => json!({ "is": "colors" }),
        Takes::Points => json!({ "is": "points" }),
        Takes::Mark(kind) => json!({ "is": "mark", "mark": kind.word() }),
    };
    put("takes", takes);
    Json::Object(out)
}

fn part_word(part: Part) -> Option<&'static str> {
    Some(match part {
        Part::CategoryAxis => "category",
        Part::ValueAxis => "value",
        Part::Shape => "shape",
        Part::Label => "label",
        Part::Legend => "legend",
        Part::Words => "words",
        Part::Empty => "chart",
        Part::Charts => return None,
    })
}

/// `{ "kind": "callout", "about": "highest", "words": "Sale", "line": … }`. Given words take the place of its own, and
/// empty ones take them away, so that it says what it would by itself.
pub(crate) fn mark(line: &str, words: Option<String>) -> Result<Json, String> {
    let mut mark: Mark = line.parse()?;
    if let (Some(words), Some(said)) = (words, said(&mut mark)) {
        *said = Some(words).filter(|words| !words.is_empty());
    }
    let whole = mark.to_string();
    let own = said(&mut mark).and_then(Option::take);
    let (kind, bare) = (mark.kind().word(), mark.to_string());
    let about = bare.strip_prefix(kind).unwrap_or(&bare).trim_start();
    Ok(json!({ "kind": kind, "about": about, "words": own, "line": whole }))
}

/// The words of a mark, for one that can have some.
fn said(mark: &mut Mark) -> Option<&mut Option<String>> {
    match mark {
        Mark::Callout { words, .. }
        | Mark::Line { words, .. }
        | Mark::Band { words, .. }
        | Mark::Subtotal { words, .. }
        | Mark::Compare { words, .. } => Some(words),
        _ => None,
    }
}
