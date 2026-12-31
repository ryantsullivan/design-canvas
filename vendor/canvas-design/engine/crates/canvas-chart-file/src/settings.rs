//! Every setting of a chart, once.

use serde_json::Value;

use crate::charts::Kind::{self, *};
use crate::mark::{MarkKind, Point};

/// One setting: what it is called in the file and on the screen, where a person finds it, and what it is until
/// somebody changes it.
#[derive(Clone, Copy, Debug)]
pub struct Setting {
    /// Its name in the file, such as `value.max`. The settings of `value` are those of `second` too.
    pub key: &'static str,
    /// A setting with a value for each name, such as `color.Revenue`. `*` stands for all that have none.
    pub each: Option<Names>,
    pub label: &'static str,
    /// Settings with the same choice stand together and count as one, such as the two ends of an axis.
    pub choice: &'static str,
    /// The parts of the chart it belongs to.
    pub at: &'static [Part],
    pub reach: Reach,
    pub when: When,
    pub takes: Takes,
    /// What it is until somebody changes it.
    pub default: Unset,
    /// The kinds that use it. The others keep it, so that changing back loses nothing.
    pub on: &'static [Kind],
    /// Everyday words that find it, and the names other tools have for it.
    pub words: &'static str,
    pub office: Office,
}

/// What the names of a setting are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Names {
    /// Series, or the parts of a pie and the like.
    Series,
    /// Columns of a table.
    Columns,
    /// Points, as a mark names them: `at Month = 2026-04`.
    Points,
    /// Marks, by an id that never changes.
    Marks,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    CategoryAxis,
    ValueAxis,
    /// A bar, a line, a slice, a dot or a cell.
    Shape,
    Label,
    Legend,
    /// The title and the lines of words around the chart.
    Words,
    /// The empty part of the chart, for what is about all of it.
    Empty,
    /// Several charts, selected together.
    Charts,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reach {
    /// Beside the part that was clicked. At most five choices stand there.
    Beside,
    /// By dragging the part, or typing over it.
    Drag,
    /// By dropping a field, or by picking a small picture. The search finds it too.
    Pick,
    Search,
    /// Worked out by a rule. The search finds it, for whoever wants something else.
    Automatic,
}

/// When a setting that stands beside its part makes sense.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum When {
    Always,
    OneSeries,
    ManySeries,
    /// Several series stand on each other.
    Stacked,
    /// The categories are dates.
    Dates,
    /// One bar or point is selected.
    OnePicked,
    TwoPicked,
}

/// What a setting can be.
#[derive(Clone, Copy, Debug)]
pub enum Takes {
    YesNo,
    /// One of these words, each with what a menu calls it.
    OneOf(&'static [(&'static str, &'static str)]),
    /// A list of these words, in the order they are shown.
    SomeOf(&'static [(&'static str, &'static str)]),
    /// A number from the one to the other, both included.
    Number(f64, f64),
    Whole(u32, u32),
    /// Two numbers, the smaller one first.
    Pair,
    /// How far a label was moved, right and down, as shares of the chart's width and height.
    Move,
    Text,
    /// A list of names, such as fields.
    Texts,
    /// The name of a number format, or its code.
    Format,
    /// A color by its name in the kit, or as `#rrggbb`.
    Color,
    Colors,
    /// A list of points, each a rule or a name.
    Points,
    /// The line of a mark.
    Mark(MarkKind),
}

/// What a setting is while nobody has changed it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Unset {
    /// Nothing, as for a title.
    Nothing,
    /// This, as JSON has it.
    Is(&'static str),
    /// What a rule finds, in a few words.
    Rule(&'static str),
    /// What the brand kit says about charts, by the name that sheets have for it today.
    Kit(&'static str),
}

/// What becomes of it in an Office file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Office {
    /// The chart there has the same setting, so it can still be changed.
    Same,
    /// It is worked out in the rows, the labels or the colors of the chart.
    WorkedOut,
    /// It is drawn on top and grouped with the chart.
    Drawn,
    /// The whole chart is drawn as shapes, or is a table, and this is in it.
    InPicture,
    Nothing,
}

const COLUMNS: &[Kind] = &[Column, Bar, Combo];
const BARS: &[Kind] = &[Column, Bar, Combo, Waterfall, Mekko];
const LINES: &[Kind] = &[Line, Area, Combo];
const STACKS: &[Kind] = &[Column, Bar, Area, Combo, Mekko];
const TWO_SCALES: &[Kind] = &[Column, Line, Area, Combo];
/// Kinds with an axis of values.
const VALUED: &[Kind] =
    &[Column, Bar, Line, Area, Combo, Waterfall, Scatter, Bubble, Mekko, BoxPlot];
/// Kinds with an axis of categories, or with one of values lying in its place.
const ACROSS: &[Kind] =
    &[Column, Bar, Line, Area, Combo, Waterfall, Scatter, Bubble, Mekko, BoxPlot, Timeline];
const NAMED: &[Kind] = &[Column, Bar, Line, Area, Combo, Waterfall, Mekko, BoxPlot];
const POINTS: &[Kind] = &[Scatter, Bubble];
const ROUND: &[Kind] = &[Pie, Doughnut];
const TABLES: &[Kind] = &[Table, CrossTab, HeatTable];
const MAPS: &[Kind] = &[ShadedMap, DotMap];
const SORTED: &[Kind] =
    &[Column, Bar, Combo, Pie, Doughnut, Funnel, Table, CrossTab, HeatTable, Mekko, BoxPlot];
const CUT: &[Kind] = &[Column, Bar, Line, Area, Combo, Pie, Doughnut, Table, Mekko, Treemap, Flow];
const COLORED: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Funnel, Scatter, Bubble, Timeline, Mekko,
    Treemap, DotMap, BoxPlot, Breakdown, Flow,
];
const LABELED: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Waterfall, Funnel, Scatter, Bubble, Timeline,
    Mekko, Treemap, ShadedMap, DotMap, BoxPlot, Breakdown, Flow,
];
const NUMBERED: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Waterfall, Funnel, Scatter, Bubble, BigNumber,
    Mekko, Treemap, ShadedMap, DotMap, BoxPlot, Breakdown, Flow,
];
const LEGENDS: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Waterfall, Scatter, Bubble, Timeline, Mekko,
    ShadedMap, DotMap,
];
const SHADED: &[Kind] = &[Column, Bar, Table, CrossTab, HeatTable, Treemap, ShadedMap, DotMap];
const GOOD: &[Kind] = &[Column, Bar, Combo, Waterfall, BigNumber];
const NOTED: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Waterfall, Funnel, Scatter, Bubble, Timeline,
    Mekko, ShadedMap, DotMap, BoxPlot,
];
const COMPARED: &[Kind] = &[Column, Bar, Line, Area, Combo, Waterfall, Funnel, Mekko];

const YES: Unset = Unset::Is("true");
const NO: Unset = Unset::Is("false");
const FAR: f64 = 1e300;

const fn at(
    key: &'static str,
    label: &'static str,
    at: &'static [Part],
    reach: Reach,
    takes: Takes,
    default: Unset,
) -> Setting {
    Setting {
        key,
        each: None,
        label,
        choice: label,
        at,
        reach,
        when: When::Always,
        takes,
        default,
        on: Kind::ALL,
        words: "",
        office: Office::Same,
    }
}

impl Setting {
    const fn each(mut self, names: Names) -> Self {
        self.each = Some(names);
        self
    }

    const fn choice(mut self, choice: &'static str) -> Self {
        self.choice = choice;
        self
    }

    const fn when(mut self, when: When) -> Self {
        self.when = when;
        self
    }

    const fn on(mut self, kinds: &'static [Kind]) -> Self {
        self.on = kinds;
        self
    }

    const fn words(mut self, words: &'static str) -> Self {
        self.words = words;
        self
    }

    const fn office(mut self, office: Office) -> Self {
        self.office = office;
        self
    }

    /// Its name on its own: the key, or the first word of a mark's line.
    pub fn name(&self) -> String {
        match self.takes {
            Takes::Mark(kind) => format!("{} {}", self.key, kind.word()),
            _ => self.key.to_string(),
        }
    }

    pub fn fits(&self, kind: Kind) -> bool {
        self.on.contains(&kind)
    }

    /// The default as a value, when it is a fixed one.
    pub fn default_value(&self) -> Option<Value> {
        match self.default {
            Unset::Is(json) => serde_json::from_str(json).ok(),
            _ => None,
        }
    }

    /// What is wrong with a value, as the end of a sentence.
    pub fn refuses(&self, value: &Value) -> Option<String> {
        self.takes.refuses(value)
    }
}

impl Takes {
    fn refuses(self, value: &Value) -> Option<String> {
        let text = value.as_str();
        let number = value.as_f64().filter(|n| n.abs() <= FAR);
        let all =
            |is: &dyn Fn(&Value) -> bool| value.as_array().is_some_and(|all| all.iter().all(is));
        let listed = |words: &[(&str, &str)]| {
            words.iter().map(|(word, _)| *word).collect::<Vec<_>>().join(", ")
        };
        let numbers = || -> Option<(f64, f64)> {
            match value.as_array()?.as_slice() {
                [a, b] => Some((a.as_f64()?, b.as_f64()?)),
                _ => None,
            }
        };
        let (is_right, wants) = match self {
            Self::YesNo => (value.is_boolean(), "is true or false".to_string()),
            Self::OneOf(words) => (
                text.is_some_and(|text| words.iter().any(|(word, _)| *word == text)),
                format!("is one of {}", listed(words)),
            ),
            Self::SomeOf(words) => {
                let is_word = |one: &Value| words.iter().any(|(word, _)| one == word);
                let wants = format!("is a list of some of {}", listed(words));
                (value != &Value::Array(Vec::new()) && all(&is_word), wants)
            }
            Self::Number(least, most) => (
                number.is_some_and(|n| (least..=most).contains(&n)),
                if most >= FAR {
                    "is a number".into()
                } else {
                    format!("is a number from {least} to {most}")
                },
            ),
            Self::Whole(least, most) => (
                number.is_some_and(|n| {
                    n.fract() == 0.0 && (f64::from(least)..=f64::from(most)).contains(&n)
                }),
                format!("is a whole number from {least} to {most}"),
            ),
            Self::Pair => (
                numbers().is_some_and(|(a, b)| a < b),
                "is two numbers, the smaller one first".into(),
            ),
            Self::Move => (
                numbers().is_some_and(|(x, y)| x.abs() <= 1.0 && y.abs() <= 1.0),
                "is two numbers from -1 to 1".into(),
            ),
            Self::Text => (text.is_some(), "is text".into()),
            Self::Texts => (all(&Value::is_string), "is a list of names".into()),
            Self::Format => (
                text.is_some_and(|text| !text.is_empty()),
                "is the name of a number format, or its code".into(),
            ),
            Self::Color => {
                (is_color(value), "is a color's name in the kit, or one such as #1a2b3c".into())
            }
            Self::Colors => (
                value.as_array().is_some_and(|all| (2..=3).contains(&all.len())) && all(&is_color),
                "is a list of two or three colors".into(),
            ),
            Self::Points => {
                let bad = |one: &Value| match one.as_str() {
                    Some(text) => text.parse::<Point>().err(),
                    None => Some("a point is text".into()),
                };
                match value.as_array() {
                    None => (false, "is a list of points".into()),
                    Some(all) => match all.iter().find_map(bad) {
                        None => (true, String::new()),
                        Some(why) => (false, format!("has a point that cannot be read: {why}")),
                    },
                }
            }
            Self::Mark(_) => match text.map(str::parse::<crate::Mark>) {
                None => (false, "is a line of text".into()),
                Some(Ok(_)) => (true, String::new()),
                Some(Err(why)) => (false, format!("cannot be read: {why}")),
            },
        };
        (!is_right).then_some(wants)
    }
}

fn is_color(value: &Value) -> bool {
    value.as_str().is_some_and(|text| match text.strip_prefix('#') {
        Some(hex) => hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()),
        None => {
            !text.is_empty()
                && text.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        }
    })
}

/// The setting that a key of a file belongs to: `value.max`, `second.max`, `color.Revenue`. For `marks.<id>` it is
/// the first kind of mark, as only the line says which it is.
pub fn setting(key: &str) -> Option<&'static Setting> {
    let (first, rest) =
        key.split_once('.').map_or((key, None), |(first, rest)| (first, Some(rest)));
    let as_value = rest.filter(|_| first == "second").map(|rest| format!("value.{rest}"));
    let key = as_value.as_deref().unwrap_or(key);
    SETTINGS.iter().find(|one| match one.each {
        Some(_) => one.key == first && rest.is_some_and(|name| !name.is_empty()),
        None => one.key == key,
    })
}

use Names::{Columns, Marks, Points, Series};
use Part::*;
use Reach::*;
use Unset::{Is, Kit, Nothing, Rule};
use When::*;

/// Every setting, by the part of the chart it belongs to.
#[rustfmt::skip]
pub const SETTINGS: &[Setting] = &[
    // ---- What the chart is
    at("kind", "Kind of chart", &[Empty], Pick, Takes::OneOf(Kind::WORDS), Nothing)
        .words("chart type, visual, mark type, show me, change chart"),
    at("stack", "Stacking", &[Empty], Beside, Takes::OneOf(&[
        ("none", "Side by side"), ("stacked", "Stacked"), ("share", "To 100%"),
    ]), Rule("a mekko to 100%, all others side by side")).when(ManySeries).on(STACKS)
        .words("stacked, clustered, grouped, 100%, percent, share, side by side"),
    at("sort", "Order", &[Empty], Beside, Takes::OneOf(&[
        ("data", "As in the data"), ("down", "Largest first"), ("up", "Smallest first"), ("name", "By name"),
    ]), Is("\"data\"")).on(SORTED).office(Office::WorkedOut)
        .words("sort, rank, ascending, descending, largest, smallest, a to z"),
    at("top.count", "Top", &[Empty], Beside, Takes::Whole(1, 100), Nothing).on(CUT).office(Office::WorkedOut)
        .words("top n, top 5, top 10, only the largest, limit, filter"),
    at("top.rest", "The rest as one", &[Empty], Beside, Takes::YesNo, YES).choice("Top").on(CUT).office(Office::WorkedOut)
        .words("other, others, remainder, group small parts"),
    at("top.name", "Name of the rest", &[Empty], Search, Takes::Text, Is("\"Other\"")).on(CUT).office(Office::WorkedOut)
        .words("other, others, remainder"),
    at("top.least", "Smallest part shown", &[Empty], Search, Takes::Number(0.0, 1.0), Nothing).on(CUT).office(Office::WorkedOut)
        .words("small parts, small slices, other, threshold, minimum share"),
    at("each.scale", "Scale of the small charts", &[Empty], Search, Takes::OneOf(&[
        ("same", "The same for all"), ("own", "Its own for each"),
    ]), Is("\"same\"")).office(Office::WorkedOut)
        .words("small multiples, trellis, facet, panel, independent axis"),
    at("each.columns", "Small charts in a row", &[Empty], Search, Takes::Whole(1, 12), Rule("what fits"))
        .office(Office::Nothing).words("small multiples, trellis, facet, grid, panel"),
    at("missing", "Missing values", &[Empty], Search, Takes::OneOf(&[
        ("gap", "A gap"), ("line", "A line across"), ("zero", "As zero"),
    ]), Is("\"gap\"")).on(LINES).words("empty cells, null, blanks, gaps, connect, interpolate"),
    at("running", "Running total", &[Empty], Pick, Takes::OneOf(&[
        ("none", "None"), ("share", "A line to 100%"),
    ]), Is("\"none\"")).on(&[Column]).office(Office::WorkedOut)
        .words("pareto, cumulative, 80/20, running share"),
    at("text.size", "Size of the words", &[Empty], Search, Takes::Number(0.5, 2.0), Kit("size"))
        .words("font size, bigger text, smaller text, larger"),

    // ---- The axis of categories, or the one that lies across
    at("category.title", "Axis title", &[CategoryAxis], Beside, Takes::Text, Nothing).choice("Title").on(ACROSS)
        .words("x axis title, name of the axis, caption"),
    at("category.show", "Show the axis", &[CategoryAxis], Beside, Takes::YesNo, YES).choice("Show").on(ACROSS)
        .words("hide axis, x axis, remove axis"),
    at("category.group", "Group dates by", &[CategoryAxis], Beside, Takes::OneOf(&[
        ("day", "Day"), ("week", "Week"), ("month", "Month"), ("quarter", "Quarter"), ("year", "Year"),
    ]), Rule("as the data has them")).when(Dates).on(NAMED).office(Office::WorkedOut)
        .words("date level, date part, by month, by quarter, by year, by week, time grain"),
    at("category.only", "Points shown", &[CategoryAxis], Pick, Takes::OneOf(&[
        ("all", "All"), ("ends", "First and last"),
    ]), Is("\"all\"")).on(&[Line]).office(Office::WorkedOut)
        .words("slope, before and after, first and last, slopegraph"),
    at("category.ranges", "Width of the ranges", &[Shape], Drag, Takes::Number(0.0, FAR), Nothing).on(&[Column])
        .office(Office::WorkedOut).words("histogram, bins, bin size, buckets, distribution, ranges"),
    at("category.min", "Left end", &[CategoryAxis], Beside, Takes::Number(-FAR, FAR), Rule("round numbers around the data"))
        .choice("Ends").on(POINTS).words("x axis minimum, range, start, scale"),
    at("category.max", "Right end", &[CategoryAxis], Beside, Takes::Number(-FAR, FAR), Rule("round numbers around the data"))
        .choice("Ends").on(POINTS).words("x axis maximum, range, end, scale"),
    at("category.scale", "Scale", &[CategoryAxis], Search, Takes::OneOf(&[("linear", "Even steps"), ("log", "Log")]), Is("\"linear\""))
        .on(POINTS).words("log, logarithmic, x axis"),
    at("category.spacing", "Distance between dates", &[CategoryAxis], Automatic, Takes::OneOf(&[
        ("dates", "As far apart as the dates"), ("even", "Even"),
    ]), Rule("as far apart as the dates, on lines and areas")).on(LINES)
        .words("continuous, discrete, date axis, text axis, time scale"),
    at("category.reverse", "Reversed", &[CategoryAxis], Search, Takes::YesNo, NO).on(ACROSS)
        .words("flip, reverse, right to left, bottom to top, order"),
    at("category.grid", "Gridlines", &[CategoryAxis], Search, Takes::YesNo, NO).on(ACROSS)
        .words("grid lines, vertical lines"),
    at("category.format", "Number format of the axis", &[CategoryAxis], Search, Takes::Format, Rule("as the data has it")).on(ACROSS)
        .words("date format, x axis labels, decimals"),

    // ---- The axis of values, and the second one
    at("value.min", "Bottom end", &[ValueAxis], Beside, Takes::Number(-FAR, FAR), Rule("zero for bars and areas, a round number for lines and dots"))
        .choice("Ends").on(VALUED).words("y axis minimum, range, start at zero, baseline, scale"),
    at("value.max", "Top end", &[ValueAxis], Beside, Takes::Number(-FAR, FAR), Rule("a round number above the data"))
        .choice("Ends").on(VALUED).words("y axis maximum, range, scale, limit"),
    at("value.break", "Break", &[ValueAxis], Beside, Takes::Pair, Nothing).on(COLUMNS).office(Office::Drawn)
        .words("axis break, cut, skip, scale break, gap in the axis"),
    at("value.title", "Axis title", &[ValueAxis], Beside, Takes::Text, Nothing).choice("Title").on(VALUED)
        .words("y axis title, name of the axis, caption"),
    at("value.show", "Show the axis", &[ValueAxis], Beside, Takes::YesNo, YES).choice("Show").on(VALUED)
        .words("hide axis, y axis, remove axis"),
    at("value.scale", "Scale", &[ValueAxis], Search, Takes::OneOf(&[("linear", "Even steps"), ("log", "Log")]), Is("\"linear\"")).on(VALUED)
        .words("log, logarithmic, orders of magnitude"),
    at("value.reverse", "Reversed", &[ValueAxis], Search, Takes::YesNo, NO).on(VALUED)
        .words("flip, reverse, upside down, inverted"),
    at("value.step", "Step between numbers", &[ValueAxis], Search, Takes::Number(0.0, FAR), Rule("what fits, in round numbers")).on(VALUED)
        .words("tick marks, interval, major unit, ticks"),
    at("value.grid", "Gridlines", &[ValueAxis], Search, Takes::YesNo, Kit("gridlines")).on(VALUED)
        .words("grid lines, horizontal lines"),
    at("value.format", "Number format of the axis", &[ValueAxis], Search, Takes::Format, Rule("as the data has it")).on(VALUED)
        .words("currency, percent, decimals, y axis labels"),
    at("value.same", "Same scale", &[Charts], Beside, Takes::Text, Nothing).on(VALUED).office(Office::WorkedOut)
        .words("synchronize axes, same axis, compare charts, align scales"),

    // ---- A bar, a line, a slice or a dot
    at("color", "Color", &[Shape], Beside, Takes::Color, Kit("palette")).each(Series).on(COLORED)
        .words("fill, series color, recolor, colour"),
    at("highlight", "Pick out", &[Shape], Beside, Takes::Points, Is("[]")).on(COLORED_AND_STEPS).office(Office::WorkedOut)
        .words("highlight, emphasize, focus, gray out the rest, stand out"),
    at("good", "Good and bad colors", &[Shape], Beside, Takes::OneOf(&[
        ("up", "Up is good"), ("down", "Down is good"),
    ]), Rule("up for a waterfall, one color for the others")).each(Series).when(OneSeries).on(GOOD).office(Office::WorkedOut)
        .words("green, red, positive, negative, increase, decrease, above and below"),
    at("as", "Drawn as", &[Shape], Beside, Takes::OneOf(&[
        ("column", "Columns"), ("line", "A line"), ("area", "An area"),
    ]), Rule("the last series as a line, the others as columns")).each(Series).on(&[Combo])
        .words("combo, bars and line, series type, line on columns, dual"),
    at("axis", "Its own scale", &[Shape], Beside, Takes::OneOf(&[
        ("value", "The same as the others"), ("second", "Its own"),
    ]), Rule("its own for a line of a combo that is far from the columns in size")).each(Series).when(ManySeries).on(TWO_SCALES)
        .words("second axis, secondary axis, dual axis, right axis"),
    at("curve", "Shape of the line", &[Shape], Search, Takes::OneOf(&[
        ("straight", "Straight"), ("smooth", "Smooth"), ("steps", "Steps"),
    ]), Is("\"straight\"")).each(Series).on(LINES)
        .words("smooth line, curved, spline, step line, stepped, steps"),
    at("line", "Line pattern", &[Shape], Search, Takes::OneOf(&[
        ("solid", "Solid"), ("dashed", "Dashed"), ("dotted", "Dotted"),
    ]), Is("\"solid\"")).each(Series).on(LINES).words("dash, dotted, line style, stroke"),
    at("markers", "Markers", &[Shape], Search, Takes::YesNo, Rule("where there are few points")).each(Series).on(LINES)
        .words("dots on lines, points, symbols"),
    at("rank", "Rank over time", &[Empty], Pick, Takes::YesNo, NO).on(&[Line]).office(Office::WorkedOut)
        .words("bump chart, ribbon, position, who led"),
    at("bars.draw", "Bars or dots", &[Empty], Pick, Takes::OneOf(&[("bars", "Bars"), ("dots", "Dots")]), Is("\"bars\"")).on(&[Column, Bar])
        .words("dot plot, lollipop, dumbbell, connected dots"),
    at("bars.mirror", "Back to back", &[Empty], Pick, Takes::YesNo, NO).on(&[Bar]).office(Office::WorkedOut)
        .words("tornado, butterfly, population pyramid, mirror, diverging"),
    at("bars.gap", "Gap between bars", &[Shape], Drag, Takes::Whole(0, 500), Kit("gap")).on(BARS)
        .words("bar width, gap width, thicker, thinner, spacing"),
    at("bars.outline", "Outline", &[Shape], Search, Takes::YesNo, NO).on(BARS)
        .words("border, edge of the bars"),
    at("bars.connect", "Connecting lines", &[Empty], Search, Takes::YesNo, Rule("on for a waterfall, off for stacks"))
        .on(&[Column, Bar, Waterfall]).words("series lines, connector, link the bars"),
    at("shade.by", "Color by", &[Shape], Search, Takes::OneOf(&[
        ("series", "Series"), ("value", "Value"), ("rules", "Rules"),
    ]), Rule("value for heat tables and shaded maps, series for the others")).on(SHADED).office(Office::WorkedOut)
        .words("conditional formatting, color scale, gradient, rules, heat"),
    at("shade.colors", "Colors of the scale", &[Shape], Search, Takes::Colors, Kit("no name yet")).on(SHADED).office(Office::WorkedOut)
        .words("gradient, low and high color, diverging, sequential"),
    at("shade.middle", "Middle of the scale", &[Shape], Search, Takes::Number(-FAR, FAR), Nothing).on(SHADED).office(Office::WorkedOut)
        .words("midpoint, center, diverging, zero"),
    at("shade.rules", "Color rules", &[Shape], Search, Takes::Texts, Is("[]")).on(SHADED).office(Office::WorkedOut)
        .words("conditional formatting, if above, if below, threshold, alert"),
    at("errors", "Error bars", &[Shape], Search, Takes::OneOf(&[
        ("none", "None"), ("deviation", "Standard deviation"), ("error", "Standard error"), ("range", "Lowest to highest"),
    ]), Is("\"none\"")).on(&[Column, Bar, Line, Combo, Scatter]).words("uncertainty, confidence, whiskers, deviation"),

    // ---- Labels, the legend and words
    at("labels.show", "Show the values", &[Empty, Label], Beside, Takes::OneOf(&[
        ("none", "None"), ("all", "All"), ("extremes", "Highest and lowest"), ("ends", "First and last"), ("last", "Last"),
    ]), Is("\"none\"")).choice("Values").on(LABELED)
        .words("data labels, numbers on bars, which labels, min and max, value labels"),
    at("labels.say", "What a label says", &[Label], Beside, Takes::SomeOf(&[
        ("value", "Value"), ("share", "Share"), ("name", "Name"), ("series", "Series"), ("change", "Change"),
    ]), Is("[\"value\"]")).choice("Says").on(LABELED)
        .words("percentage, category name, label contents, share of total"),
    at("labels.of", "Series with labels", &[Label], Search, Takes::Texts, Rule("all")).on(LABELED)
        .words("only one series, label one line"),
    at("moved", "Moved labels", &[Label], Drag, Takes::Move, Nothing).each(Points).on(LABELED)
        .words("move label, label position, nudge"),
    at("labels.totals", "Totals", &[Empty], Beside, Takes::YesNo, NO).when(Stacked).on(STACKS).office(Office::WorkedOut)
        .words("total labels, stack total, sum on top"),
    at("numbers.decimals", "Decimals", &[Label], Beside, Takes::Whole(0, 10), Rule("as many as tell the values apart")).on(NUMBERED)
        .words("round, digits, precision, decimal places"),
    at("numbers.unit", "Thousands or millions", &[Label], Beside, Takes::OneOf(&[
        ("ones", "As they are"), ("thousands", "Thousands"), ("millions", "Millions"), ("billions", "Billions"),
    ]), Rule("as the data has it")).choice("Unit").on(NUMBERED)
        .words("k, m, bn, display units, abbreviate, short numbers"),
    at("numbers.format", "Number format", &[Label], Search, Takes::Format, Rule("as the data has it")).on(NUMBERED)
        .words("currency, percent, format code, dollar, separators"),
    at("legend.place", "Legend", &[Legend], Drag, Takes::OneOf(&[
        ("none", "No legend"), ("top", "Above"), ("right", "On the right"), ("bottom", "Below"), ("ends", "At the line ends"),
    ]), Rule("names at the line ends, otherwise where the kit puts it, and none for one series")).on(LEGENDS)
        .words("key, move the legend, hide legend, series names, direct labels"),
    at("title", "Title", &[Words], Drag, Takes::Text, Rule("from what the chart shows"))
        .words("heading, headline, name of the chart"),
    at("subtitle", "Subtitle", &[Words], Drag, Takes::Text, Nothing).office(Office::Drawn)
        .words("second line, description, caption"),
    at("source", "Source", &[Words], Drag, Takes::Text, Nothing).office(Office::Drawn)
        .words("footnote, credit, note below"),
    at("alt", "Words for a screen reader", &[Words], Search, Takes::Text, Rule("the title and what stands out"))
        .words("alt text, accessibility, description"),

    // ---- Marks
    at("marks", "Callout", &[Shape], Beside, Takes::Mark(MarkKind::Callout), Nothing).each(Marks).when(OnePicked).on(NOTED).office(Office::Drawn)
        .words("annotation, note, comment on a point, label the highest"),
    at("marks", "Compare", &[Shape], Beside, Takes::Mark(MarkKind::Compare), Nothing).each(Marks).when(TwoPicked).on(COMPARED).office(Office::Drawn)
        .words("difference arrow, growth arrow, cagr, yearly growth, change between"),
    at("marks", "Subtotal here", &[Shape], Beside, Takes::Mark(MarkKind::Subtotal), Nothing).each(Marks).when(OnePicked).on(&[Waterfall]).office(Office::WorkedOut)
        .words("subtotal, sum so far, intermediate total"),
    at("marks", "Is a total", &[Shape], Beside, Takes::Mark(MarkKind::Total), Nothing).each(Marks).when(OnePicked).on(&[Waterfall])
        .words("total, set as total, end bar, level"),
    at("marks", "Line", &[ValueAxis, CategoryAxis], Drag, Takes::Mark(MarkKind::Line), Nothing).each(Marks).on(VALUED).office(Office::Drawn)
        .words("reference line, target line, average, median, goal, constant line, limit"),
    at("marks", "Band", &[ValueAxis, CategoryAxis], Drag, Takes::Mark(MarkKind::Band), Nothing).each(Marks).on(ACROSS).office(Office::Drawn)
        .words("reference band, shaded area, range, zone, highlight a period"),
    at("marks", "Events", &[CategoryAxis], Search, Takes::Mark(MarkKind::Events), Nothing).each(Marks).on(&[Column, Line, Area, Combo]).office(Office::Drawn)
        .words("dates, milestones, holidays, launches"),
    at("marks", "Trend line", &[Shape], Search, Takes::Mark(MarkKind::Trend), Nothing).each(Marks).on(&[Column, Line, Scatter, Bubble])
        .words("trend, regression, best fit, direction"),
    at("marks", "Forecast", &[Shape], Search, Takes::Mark(MarkKind::Forecast), Nothing).each(Marks).on(&[Line, Area]).office(Office::WorkedOut)
        .words("predict, projection, future, next months"),

    // ---- Belonging to one kind
    at("pie.start", "Start angle", &[Shape], Search, Takes::Whole(0, 359), Is("0")).on(ROUND)
        .words("rotate, angle, first slice"),
    at("pie.hole", "Size of the hole", &[Shape], Drag, Takes::Whole(10, 90), Rule("room for the number in the middle")).on(&[Doughnut])
        .words("donut hole, ring, thickness, inner radius"),
    at("pie.middle", "In the middle", &[Empty], Beside, Takes::OneOf(&[("none", "Nothing"), ("total", "The total")]), Is("\"none\"")).on(&[Doughnut]).office(Office::Drawn)
        .words("center label, total in the middle, number in the hole"),
    at("bubble.by", "Size means", &[Shape], Search, Takes::OneOf(&[("area", "Area"), ("width", "Width")]), Is("\"area\"")).on(&[Bubble, DotMap])
        .words("bubble size, area or diameter, scale"),
    at("bubble.size", "Size of the largest", &[Shape], Drag, Takes::Number(0.1, 3.0), Is("1")).on(&[Bubble, DotMap])
        .words("bigger bubbles, smaller dots, bubble scale"),
    at("bubble.key", "Key for the sizes", &[Legend], Beside, Takes::YesNo, NO).on(&[Bubble, DotMap]).office(Office::Drawn)
        .words("size legend, bubble legend"),
    at("table.under", "Table under the chart", &[Empty], Search, Takes::YesNo, NO).on(NAMED)
        .words("data table, show the numbers below"),
    at("table.totals", "Totals", &[Empty], Beside, Takes::OneOf(&[
        ("none", "None"), ("rows", "Below"), ("columns", "On the right"), ("both", "Both"),
    ]), Is("\"none\"")).on(&[Table, CrossTab]).office(Office::WorkedOut).words("grand total, sum row, subtotals"),
    at("table.layout", "Layout", &[Empty], Pick, Takes::OneOf(&[("rows", "Rows"), ("weeks", "Weeks, as a calendar")]), Is("\"rows\"")).on(&[HeatTable]).office(Office::InPicture)
        .words("calendar, year of days, by week, calendar heat map"),
    at("cells", "In the cells", &[Shape], Beside, Takes::OneOf(&[
        ("number", "The number"), ("bar", "A bar"), ("color", "A color"), ("icon", "An icon"), ("trend", "A trend"),
    ]), Is("\"number\"")).each(Columns).on(TABLES).office(Office::InPicture)
        .words("sparkline, data bars, icons, traffic lights, arrows, check marks, heat map"),
    at("timeline.unit", "Days to years", &[CategoryAxis], Beside, Takes::OneOf(&[
        ("day", "Days"), ("week", "Weeks"), ("month", "Months"), ("quarter", "Quarters"), ("year", "Years"),
    ]), Rule("what fits")).choice("Unit").on(&[Timeline]).office(Office::InPicture).words("gantt, scale, calendar, zoom"),
    at("timeline.weekends", "Shade weekends", &[CategoryAxis], Beside, Takes::YesNo, NO).on(&[Timeline]).office(Office::InPicture)
        .words("gantt, saturday, sunday, days off, working days"),
    at("timeline.columns", "Columns beside it", &[Empty], Beside, Takes::Texts, Is("[]")).on(&[Timeline]).office(Office::InPicture)
        .words("gantt, owner, notes, status, responsible"),
    at("box.whiskers", "Whiskers reach", &[Empty], Beside, Takes::OneOf(&[
        ("usual", "1.5 times the box"), ("all", "Lowest to highest"),
    ]), Is("\"usual\"")).on(&[BoxPlot]).office(Office::WorkedOut).words("quartiles, interquartile range, outliers, iqr"),
    at("box.points", "Points", &[Empty], Beside, Takes::OneOf(&[
        ("none", "None"), ("outside", "Past the whiskers"), ("all", "All"),
    ]), Is("\"outside\"")).on(&[BoxPlot]).office(Office::Drawn).words("outliers, dots, hide points"),
    at("map.region", "Places shown", &[Empty], Beside, Takes::Text, Rule("those in the data")).on(MAPS).office(Office::InPicture)
        .words("country, states, zoom, world, area"),
    at("breakdown.next", "Fields to open", &[Shape], Beside, Takes::Texts, Rule("the one that explains most")).on(&[Breakdown]).office(Office::InPicture)
        .words("decomposition, drill, next level, split by, tree"),
    at("breakdown.sort", "Order of the branches", &[Empty], Beside, Takes::OneOf(&[("down", "Largest first"), ("up", "Smallest first")]), Is("\"down\"")).choice("Order").on(&[Breakdown]).office(Office::InPicture)
        .words("sort, largest, smallest, decomposition"),
];

const COLORED_AND_STEPS: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Waterfall, Funnel, Scatter, Bubble, Timeline,
    Mekko, Treemap, ShadedMap, DotMap, BoxPlot, Flow,
];
