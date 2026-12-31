//! Callouts that follow the data. A callout belongs to a rule, such as the biggest drop, or to a point by its name, and
//! never to a position. So it is found anew each time the numbers change. `docs/CHARTS.md` has the rules in words.
//!
//! Nothing is drawn here. The code that draws calls it twice:
//!
//! 1. [`callouts`] takes the chart's settings and [`Data`], what the chart shows now. It gives the point and the words of
//!    each callout, and says why the others are hidden.
//! 2. [`place()`] takes where those points are in the picture. It gives each callout a place, shorter words where there is
//!    little room, or a dot.
//!
//! [`find`] finds the point of any mark, so a subtotal, an arrow and a highlight can follow the data the same way.
//!
//! A number that is not known is never guessed. If one value is an error, nobody can say which is the highest, and the
//! callout hides.

mod data;
mod find;
mod place;
mod words;

use canvas_chart_file::{Fields, Kind, MOST_CALLOUTS, Mark, MarkKind, Place, Point, Rule, Setting};

pub use data::{Category, Data, Series, Shape, Value};
pub use find::{Found, Why, find, pin};
pub use place::{Area, Form, Placed, Scene, place};
pub use words::{Say, has_live_values};

/// A callout that has a point on the chart.
#[derive(Clone, Debug, PartialEq)]
pub struct Callout {
    /// Its id under `marks`.
    pub id: String,
    pub found: Found,
    /// All it says, for the callout itself, for what opens from a dot, and for a screen reader.
    pub text: String,
    /// The number alone, for where there is little room.
    pub short: String,
    /// The lower, the more important. What matters less makes room first.
    pub rank: u8,
    /// Whether it sits better under its point than above it.
    pub is_low: bool,
    /// Other callouts that say the same about the same point. They are not drawn again.
    pub also: Vec<String>,
    /// Words in braces that stand for nothing on this chart. They are shown as they were written.
    pub unknown: Vec<String>,
}

/// A callout that is not on the chart now. It is kept in the file, and comes back when its point does.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hidden {
    pub id: String,
    pub why: Why,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Callouts {
    /// In the order of the file.
    pub shown: Vec<Callout>,
    pub hidden: Vec<Hidden>,
}

/// Finds the point and the words of each callout of a chart.
///
/// `chart` is the chart as it is drawn, with its base under it. `number` writes a number as the chart does; it gets what
/// kind of number it is and the series it belongs to, and never one below zero for a change, whose sign is added here.
pub fn callouts(
    kind: Kind,
    chart: &Fields,
    data: &Data,
    number: &dyn Fn(Say, Option<usize>, f64) -> String,
) -> Callouts {
    let mut out = Callouts::default();
    let marks = chart.get("marks").and_then(|marks| marks.as_object()).into_iter().flatten();
    // A line that cannot be read is reported by `canvas_chart_file::check`.
    let lines = marks.filter_map(|(id, line)| Some((id, line.as_str()?.parse::<Mark>().ok()?)));
    let mut count = 0;
    for (id, mark) in lines {
        let Mark::Callout { at, words } = mark else { continue };
        count += 1;
        let found = if count > MOST_CALLOUTS {
            Err(Why::TooMany)
        } else if !Setting::of_mark(MarkKind::Callout).fits(kind) {
            Err(Why::NotThisChart)
        } else {
            find(&at, data)
        };
        let found = match found {
            Ok(found) => found,
            Err(why) => {
                out.hidden.push(Hidden { id: id.clone(), why });
                continue;
            }
        };
        let said = words::fill(&at, words.as_deref(), &found, data, number);
        let is_same = |other: &&mut Callout| {
            (other.found.category, other.found.series) == (found.category, found.series)
                && other.text == said.text
        };
        if let Some(same) = out.shown.iter_mut().find(is_same) {
            same.also.push(id.clone());
            same.rank = same.rank.min(rank(&at));
            continue;
        }
        out.shown.push(Callout {
            id: id.clone(),
            found,
            text: said.text,
            short: said.short,
            rank: rank(&at),
            is_low: matches!(
                at.at,
                Place::Rule(Rule::Lowest | Rule::BiggestDrop | Rule::FirstBelowTarget)
            ),
            also: Vec::new(),
            unknown: said.unknown,
        });
    }
    out
}

/// What somebody wrote about one point comes first, then what is most worth knowing.
fn rank(at: &Point) -> u8 {
    match at.at {
        Place::Named(_) => 0,
        Place::Rule(Rule::BiggestDrop | Rule::BiggestRise) => 1,
        Place::Rule(Rule::FirstBelowTarget) => 2,
        Place::Rule(Rule::Highest) => 3,
        Place::Rule(Rule::Lowest) => 4,
        Place::Rule(Rule::Last) => 5,
        Place::Rule(Rule::First) => 6,
    }
}

/// Every rule with what it says on this chart now, for the menu that previews them.
pub fn previews(
    data: &Data,
    of: Option<&str>,
    number: &dyn Fn(Say, Option<usize>, f64) -> String,
) -> Vec<(Rule, Result<String, Why>)> {
    let rules = [
        Rule::Highest,
        Rule::Lowest,
        Rule::BiggestRise,
        Rule::BiggestDrop,
        Rule::First,
        Rule::Last,
        Rule::FirstBelowTarget,
    ];
    let preview = |rule| {
        let at = Point { at: Place::Rule(rule), of: of.map(str::to_string) };
        find(&at, data).map(|found| words::fill(&at, None, &found, data, number).text)
    };
    rules.into_iter().map(|rule| (rule, preview(rule))).collect()
}
