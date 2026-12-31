//! What a callout says. The numbers in braces are filled in here, so nobody types one that is wrong tomorrow.

use canvas_chart_file::{Place, Point, Rule};

use crate::data::{Data, Shape};
use crate::find::{Found, plain, same_field};

/// How to write a number.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Say {
    /// As the values of the series: `$1.2M`.
    Value,
    /// A part of one as a percentage: `12%`.
    Share,
    /// The distance between two shares, given as a part of one: `3 points`.
    Points,
}

/// What stands where there is no number.
const NOTHING: &str = "–";
/// Words for a period. After months became quarters, `{month}` still says which one it is.
const PERIODS: [&str; 7] = ["date", "day", "week", "month", "quarter", "year", "period"];

pub(crate) struct Said {
    pub text: String,
    pub short: String,
    pub unknown: Vec<String>,
}

type Numbers<'a> = &'a dyn Fn(Say, Option<usize>, f64) -> String;

enum Part<'a> {
    Text(&'a str),
    Live(&'a str),
}

/// Text and names in braces. A brace that is not closed is text.
fn parts(words: &str) -> Vec<Part<'_>> {
    let mut out = Vec::new();
    let mut rest = words;
    while let Some(open) = rest.find('{') {
        let Some(length) = rest[open + 1..].find('}') else { break };
        // Of two that open, the inner one has the name.
        let open = open + rest[open..=open + length].rfind('{').unwrap_or(0);
        let close = open + rest[open..].find('}').unwrap_or(0);
        out.push(Part::Text(&rest[..open]));
        out.push(Part::Live(&rest[open + 1..close]));
        rest = &rest[close + 1..];
    }
    out.push(Part::Text(rest));
    out
}

/// Whether words hold a live value. Words without one that somebody types on a rule are often meant for the point it is
/// on now, so the editor asks whether they stay there or follow the rule.
pub fn has_live_values(words: &str) -> bool {
    parts(words).iter().any(|part| matches!(part, Part::Live(_)))
}

struct Filler<'a> {
    found: &'a Found,
    data: &'a Data,
    number: Numbers<'a>,
}

impl Filler<'_> {
    fn is_share(&self) -> bool {
        self.data.shape == Shape::Share && self.found.series.is_some()
    }

    fn signed(&self, say: Say, n: f64) -> String {
        let text = (self.number)(say, self.found.series, n.abs());
        // What is written as zero has no sign.
        if text == (self.number)(say, self.found.series, 0.0) {
            return text;
        }
        format!("{}{text}", if n < 0.0 { "−" } else { "+" })
    }

    /// One of the numbers, or nothing if there is no such word. The inner one is missing where the point has none.
    fn figure(&self, name: &str) -> Option<Option<String>> {
        let Found { value, share, change, growth, target, series, .. } = *self.found;
        let (level, step) =
            if self.is_share() { (Say::Share, Say::Points) } else { (Say::Value, Say::Value) };
        let height = if self.is_share() { share } else { Some(value) };
        Some(match name {
            "value" => Some((self.number)(Say::Value, series, value)),
            "share" => share.map(|n| (self.number)(Say::Share, series, n)),
            "change" => change.map(|n| self.signed(step, n)),
            "growth" => growth.map(|n| self.signed(Say::Share, n)),
            "target" => target.map(|n| (self.number)(level, series, n)),
            "gap" => height.zip(target).map(|(height, target)| self.signed(step, height - target)),
            _ => return None,
        })
    }

    fn series(&self) -> Option<&str> {
        self.found.series.map(|at| &self.data.series[at].text[..])
    }

    fn name(&self, name: &str) -> Option<String> {
        let category = &self.data.categories[self.found.category];
        let is = |field: &Option<String>| field.as_ref().is_some_and(|own| same_field(own, name));
        let lower = name.to_lowercase();
        if lower == "name" || is(&self.data.category_field) {
            return Some(category.text.clone());
        }
        if lower == "series" || is(&self.data.series_field) {
            return Some(self.series().unwrap_or(NOTHING).to_string());
        }
        if let Some((_, only)) = self.data.only.iter().find(|(own, _)| same_field(own, name)) {
            return Some(only.clone());
        }
        let is_period = PERIODS.contains(&plain(&lower)) && category.order.is_some();
        is_period.then(|| category.text.clone())
    }
}

pub(crate) fn fill(
    at: &Point,
    words: Option<&str>,
    found: &Found,
    data: &Data,
    number: Numbers,
) -> Said {
    let filler = Filler { found, data, number };
    let is_step = matches!(at.at, Place::Rule(Rule::BiggestRise | Rule::BiggestDrop))
        || (matches!(at.at, Place::Named(_)) && data.shape == Shape::Waterfall);
    let main = match is_step {
        true if found.change.is_some() => "change",
        _ if filler.is_share() => "share",
        _ => "value",
    };
    let own = match data.series.len() > 1 && found.series.is_some() {
        true => format!("{{name}}, {{series}}: {{{main}}}"),
        false => format!("{{name}}: {{{main}}}"),
    };
    let words = words.filter(|words| !words.trim().is_empty()).unwrap_or(&own);
    let (mut text, mut short, mut unknown) = (String::new(), None, Vec::new());
    for part in parts(words) {
        let name = match part {
            Part::Text(part) => {
                text.push_str(part);
                continue;
            }
            Part::Live(name) => name,
        };
        // A number first, so that a field called Value does not take its place.
        if let Some(figure) = filler.figure(&name.trim().to_lowercase()) {
            text.push_str(figure.as_deref().unwrap_or(NOTHING));
            short = short.or(figure);
        } else if let Some(value) = filler.name(name.trim()) {
            text.push_str(&value);
        } else {
            text.push_str(&format!("{{{name}}}"));
            unknown.push(name.to_string());
        }
    }
    if found.more > 0 {
        text.push_str(&format!(" and {} more", found.more));
    }
    let short = short.or_else(|| filler.figure(main).flatten()).unwrap_or_default();
    Said { text, short, unknown }
}
