//! From a chart as every canvas saves it (`canvas-chart-file`) and what it shows now, to its picture.
//!
//! The canvas has filtered and grouped the data already. What a setting asks for beyond that is worked out here: the
//! order, the first and last alone, a subtotal, where a line stands, which values have a label, and the callouts.
//! A setting that is not drawn yet is said in the notes, and never drawn as something else.

use std::cmp::Ordering;
use std::collections::BTreeMap;

use canvas_chart_callouts::{Category, Data, Say, Shape, Value, callouts, find};
use canvas_chart_file::{
    Axis as MarkAxis, Fields, Kind, Level, Mark, MarkKind, Point, check, get, setting, with_base,
};
use canvas_values::files::{Axes, Axis, AxisSide, ChartKind, Legend, SeriesKind, Way};
use canvas_values::numfmt::{NumberFormat, Unit};
use canvas_values::{CellValue, Color, ErrorCode};
use serde_json::Value as Json;

use crate::callouts::Hidden;
use crate::compares::{Written, compares};
use crate::spec::{Curve, Ends, More, RuleLine, Says};
use crate::{
    ChartData, ChartSpec, Drawing, Frame, Look, SeriesData, SeriesSpec, Short, draw, text,
};

/// What a chart shows now, with what the canvas knows about its numbers.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Facts {
    /// Its shape is worked out from the settings.
    pub data: Data,
    pub series: Vec<About>,
    /// What the numbers of a scatter and of bubbles are called: across, up and the size.
    pub names: [String; 3],
    pub x_format: Option<String>,
    pub size_format: Option<String>,
    /// What the targets are called.
    pub target: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct About {
    /// Its number format, as an Excel code.
    pub format: Option<String>,
    /// Which way is good, if the canvas knows it.
    pub good: Option<Way>,
    /// Along the bottom of a scatter, and the size of each bubble.
    pub x: Vec<Value>,
    pub sizes: Vec<Value>,
    /// Where each bar begins, for one that goes from one number to another.
    pub lows: Vec<Value>,
}

/// Settings that are drawn, for the kinds that have them. `second` is as `value`.
const DRAWN: &[&str] = &[
    "kind",
    "stack",
    "sort",
    "text.size",
    "category.title",
    "category.show",
    "category.only",
    "category.min",
    "category.max",
    "value.min",
    "value.max",
    "value.title",
    "value.show",
    "value.grid",
    "value.format",
    "color",
    "highlight",
    "good",
    "as",
    "axis",
    "line",
    "curve",
    "running",
    "bars.draw",
    "bars.mirror",
    "bars.gap",
    "pie.middle",
    "labels.show",
    "labels.say",
    "labels.of",
    "labels.totals",
    "numbers.decimals",
    "numbers.unit",
    "numbers.format",
    "legend.place",
    "title",
    "subtitle",
    "source",
    "alt",
    "marks",
    "each.scale",
    "each.columns",
];

/// Whether changing a setting of the list changes the picture of a kind, so that a menu can offer it.
pub(crate) fn is_offered(one: &canvas_chart_file::Setting, kind: Kind, divided: bool) -> bool {
    let is_round = matches!(kind, Kind::Pie | Kind::Doughnut);
    let is_dots = matches!(kind, Kind::Scatter | Kind::Bubble);
    if let canvas_chart_file::Takes::Mark(mark) = one.takes {
        return one.fits(kind)
            && match mark {
                MarkKind::Line => !is_dots,
                // A funnel says what is left at each stage by itself.
                MarkKind::Compare => kind != Kind::Funnel,
                MarkKind::Callout | MarkKind::Subtotal | MarkKind::Total => true,
                _ => false,
            };
    }
    let is_here = match one.key {
        "labels.say" => is_round || is_dots,
        "labels.of" => !is_round && kind != Kind::Funnel,
        // A funnel always says its values.
        "labels.show" => kind != Kind::Funnel,
        // Another kind can need other data, so the canvas offers those itself.
        "kind" => false,
        // Those of the small charts, where there are some. What has no axis has no scale.
        "each.scale" => divided && !is_round && kind != Kind::Funnel,
        "each.columns" => divided,
        "stack" | "labels.totals" => kind != Kind::Combo,
        _ => true,
    };
    is_here && one.fits(kind) && DRAWN.contains(&one.key)
}

/// What two settings ask for that is one thing to pick, where a value of it is not drawn.
fn is_drawn(key: &str, first: &str, value: &Json) -> bool {
    // The canvas gives charts with the same name here one scale.
    let is_default = key == "value.same"
        || setting(key).and_then(|one| one.default_value()).as_ref() == Some(value);
    is_default || DRAWN.contains(&key) || DRAWN.contains(&first)
}

struct Chart<'a> {
    kind: Kind,
    all: &'a Fields,
    notes: Vec<String>,
}

impl Chart<'_> {
    fn word(&self, key: &str) -> Option<&str> {
        get(self.all, key).and_then(Json::as_str)
    }
    fn number(&self, key: &str) -> Option<f64> {
        get(self.all, key).and_then(Json::as_f64)
    }
    fn is(&self, key: &str) -> Option<bool> {
        get(self.all, key).and_then(Json::as_bool)
    }
    /// What it says for a name, or else for all of them.
    fn of(&self, first: &str, name: &str) -> Option<&str> {
        self.word(&format!("{first}.{name}")).or_else(|| self.word(&format!("{first}.*")))
    }
    fn marks(&self) -> Vec<(String, Mark)> {
        let marks = self.all.get("marks").and_then(Json::as_object).into_iter().flatten();
        marks.filter_map(|(id, line)| Some((id.clone(), line.as_str()?.parse().ok()?))).collect()
    }

    /// What this version does not draw yet.
    fn note_missing(&mut self) {
        let mut labels: Vec<&str> = Vec::new();
        for (first, value) in self.all {
            let parts: Vec<(String, &Json)> = match value.as_object() {
                Some(part) => part.iter().map(|(rest, v)| (format!("{first}.{rest}"), v)).collect(),
                None => vec![(first.clone(), value)],
            };
            for (key, value) in parts {
                let Some(known) =
                    setting(&key).filter(|one| first == "marks" || one.fits(self.kind))
                else {
                    continue;
                };
                let label = match value.as_str().filter(|_| first == "marks") {
                    Some(line) => match line.parse::<Mark>() {
                        Ok(
                            Mark::Callout { .. }
                            | Mark::Line { .. }
                            | Mark::Compare { .. }
                            | Mark::Subtotal { .. }
                            | Mark::Total { .. },
                        )
                        | Err(_) => continue,
                        Ok(mark) => canvas_chart_file::Setting::of_mark(mark.kind()).label,
                    },
                    None if is_drawn(&key.replacen("second.", "value.", 1), first, value)
                        && !(key == "stack" && self.kind == Kind::Combo && value != "none") =>
                    {
                        continue;
                    }
                    None => known.label,
                };
                if !labels.contains(&label) {
                    labels.push(label);
                }
            }
        }
        for label in labels {
            self.notes.push(format!("This version does not draw \u{201c}{label}\u{201d} yet."));
        }
    }
}

/// Everything in one order: the category it was, or none for a sum that is made here.
struct Rows {
    origin: Vec<usize>,
    made: Vec<bool>,
}

impl Rows {
    /// Keeps these categories, in this order.
    fn take(&mut self, facts: &mut Facts, order: &[usize]) {
        fn pick<T: Clone + Default>(all: &mut Vec<T>, order: &[usize]) {
            if !all.is_empty() {
                *all = order.iter().map(|at| all.get(*at).cloned().unwrap_or_default()).collect();
            }
        }
        let data = &mut facts.data;
        pick(&mut data.categories, order);
        pick(&mut data.targets, order);
        for series in &mut data.series {
            pick(&mut series.values, order);
            pick(&mut series.targets, order);
        }
        for about in &mut facts.series {
            pick(&mut about.x, order);
            pick(&mut about.sizes, order);
            pick(&mut about.lows, order);
        }
        data.totals = (0..order.len()).filter(|at| data.totals.contains(&order[*at])).collect();
        pick(&mut self.origin, order);
        pick(&mut self.made, order);
    }
}

/// The value of a category for its order: the whole of its series.
fn whole(data: &Data, at: usize) -> Option<f64> {
    let mut sum = None;
    for series in &data.series {
        match series.values.get(at).copied().unwrap_or_default() {
            Value::Known(n) => sum = Some(sum.unwrap_or(0.0) + n),
            Value::Blank => {}
            Value::Unknown => return None,
        }
    }
    sum
}

fn chart_kind(kind: Kind, stack: Option<&str>) -> Option<ChartKind> {
    Some(match (kind, stack) {
        (Kind::Column, Some("stacked")) => ChartKind::ColumnStacked,
        (Kind::Column, Some("share")) => ChartKind::ColumnStacked100,
        (Kind::Column, _) => ChartKind::Column,
        (Kind::Bar, Some("stacked")) => ChartKind::BarStacked,
        (Kind::Bar, Some("share")) => ChartKind::BarStacked100,
        (Kind::Bar, _) => ChartKind::Bar,
        (Kind::Line, _) => ChartKind::Line,
        (Kind::Area, Some("stacked")) => ChartKind::AreaStacked,
        (Kind::Area, Some("share")) => ChartKind::AreaStacked100,
        (Kind::Area, _) => ChartKind::Area,
        (Kind::Combo, _) => ChartKind::Combo,
        (Kind::Pie, _) => ChartKind::Pie,
        (Kind::Doughnut, _) => ChartKind::Doughnut,
        (Kind::Waterfall, _) => ChartKind::Waterfall,
        (Kind::Funnel, _) => ChartKind::Funnel,
        (Kind::Scatter, _) => ChartKind::Scatter,
        (Kind::Bubble, _) => ChartKind::Bubble,
        _ => return None,
    })
}

/// Settings that make another chart of a kind, which is not drawn yet. Without them it would be a picture of something
/// else, so there is none.
fn is_other(all: &Fields) -> bool {
    get(all, "rank").and_then(Json::as_bool) == Some(true) || get(all, "category.ranges").is_some()
}

/// Whether [`draw_chart`] has a picture for a chart, with its base under it.
pub fn is_drawn_yet(kind: Kind, chart: &Fields) -> bool {
    let stack = get(chart, "stack").and_then(Json::as_str);
    chart_kind(kind, stack).is_some() && !is_other(chart)
}

/// Draws a chart from its settings. `base` lies under those of the file, where a sentence names the chart. None for a
/// chart that has no picture yet.
pub fn draw_chart(
    kind: Kind,
    chart: &Fields,
    base: &Fields,
    facts: &Facts,
    look: &Look,
    frame: Frame,
) -> Option<Drawing> {
    let all = with_base(chart, base);
    let mut chart = Chart { kind, all: &all, notes: Vec::new() };
    if !is_drawn_yet(kind, &all) {
        return None;
    }
    let drawn_as = chart_kind(kind, chart.word("stack"))?;
    chart.note_missing();
    chart.notes.extend(check(kind, &all).into_iter().map(|problem| problem.message));

    let mut facts = facts.clone();
    facts.data.shape = Shape::of(kind, &all);
    facts.series.resize_with(facts.data.series.len(), About::default);
    if matches!(kind, Kind::Pie | Kind::Doughnut | Kind::Waterfall | Kind::Funnel) {
        facts.data.series.truncate(1);
    }
    let count = facts.data.categories.len();
    let mut rows = Rows { origin: (0..count).collect(), made: vec![false; count] };
    arrange(&chart, &mut facts, &mut rows);
    if kind == Kind::Waterfall {
        subtotals(&mut chart, &mut facts, &mut rows);
    }

    let mut look = look.clone();
    if let Some(times) = chart.number("text.size") {
        look.size *= times;
        look.title.1 *= times;
    }
    if let Some(gap) = chart.number("bars.gap") {
        look.gap = gap / 100.0;
    }
    let is_slope = chart.word("category.only") == Some("ends") && kind == Kind::Line;
    match chart.is("value.grid") {
        None if is_slope => look.gridlines = None,
        Some(false) => look.gridlines = None,
        Some(true) if look.gridlines.is_none() => look.gridlines = Some(look.muted),
        // Lines without a scale beside them say nothing.
        None if chart.is("value.show") == Some(false) => look.gridlines = None,
        _ => {}
    }

    let data = &facts.data;
    let numbers = Numbers::new(&chart, &facts);
    let sides = sides(&chart, &facts);
    let series = series_specs(&chart, &facts, &sides);
    let lines = lines(&mut chart, data, &numbers);
    let highlights = highlights(&chart, data);
    let mut series = series;
    for (s, one) in series.iter_mut().enumerate() {
        one.highlight = highlights.get(&s).cloned().unwrap_or_default();
    }

    let found = callouts(kind, &all, data, &|say, series, n| numbers.say(say, series, n));
    let mut alt = chart.word("alt").or_else(|| chart.word("title")).unwrap_or("Chart").to_string();
    if chart.word("alt").is_none() {
        for one in &found.shown {
            alt = format!("{}. {}", alt.trim_end_matches('.'), one.text);
        }
    }
    let says = Written {
        number: &|say, series, n| numbers.say(say, series, n),
        is_percent: &|series| {
            let unit = numbers.units.get(series.unwrap_or(0)).and_then(Option::as_ref);
            unit.is_some_and(|unit| unit.places == 2)
        },
    };
    let is_compared = !matches!(kind, Kind::Funnel)
        && canvas_chart_file::Setting::of_mark(MarkKind::Compare).fits(kind);
    let marks = if is_compared { chart.marks() } else { Vec::new() };
    let (compares, lost) = compares(&marks, data, &says);
    if chart.word("alt").is_none() {
        for one in &compares {
            alt = format!("{}. {}", alt.trim_end_matches('.'), one.text);
        }
    }
    let hidden: Vec<Hidden> = found
        .hidden
        .iter()
        .map(|one| Hidden { id: one.id.clone(), why: one.why.message() })
        .chain(lost)
        .collect();

    let (legend, ends) = names_place(&chart, &facts, &look, frame);
    let (mut drawn_as, mut sides, mut numbers) = (drawn_as, sides, numbers);
    let has_running = running(&mut chart, &mut facts, &mut series);
    if has_running {
        drawn_as = ChartKind::Combo;
        sides.push(1);
        numbers.add_share();
    }
    let data = &facts.data;
    let is_plain_bar = matches!(drawn_as, ChartKind::Column | ChartKind::Bar);
    let mirror = drawn_as == ChartKind::Bar && chart.is("bars.mirror") == Some(true);
    if mirror && data.series.len() != 2 {
        chart.notes.push("Bars go back to back when there are two to compare.".into());
    }
    let mirror = mirror && data.series.len() == 2;
    let mut lines = lines;
    if mirror && !lines.is_empty() {
        lines.clear();
        chart.notes.push("A line at a value is not drawn across bars that go both ways.".into());
    }
    let is_round = matches!(kind, Kind::Pie | Kind::Doughnut);
    let is_dots = matches!(kind, Kind::Scatter | Kind::Bubble);
    let says =
        chart.all.get("labels").and_then(|labels| labels.get("say")).and_then(Json::as_array);
    let says: Vec<Says> = says
        .into_iter()
        .flatten()
        .filter_map(|word| match word.as_str()? {
            "value" => Some(Says::Value),
            "share" => Some(Says::Share),
            "name" => Some(Says::Name),
            _ => None,
        })
        .collect();
    let second = usize::from(is_dots);
    let shape = data.shape;
    let more = More {
        spans: frame.spans,
        scale: frame.scale,
        ends,
        lines,
        callouts: found.shown,
        compares,
        totals: chart.is("labels.totals") == Some(true),
        rest: (0..data.categories.len()).filter(|at| data.categories[*at].is_rest).collect(),
        center: chart.word("pie.middle") == Some("total"),
        says: if is_round || is_dots { says } else { Vec::new() },
        short: [
            numbers.axis(sides.iter().position(|side| *side == 0).unwrap_or(0), shape),
            match second {
                1 => unit_of(facts.x_format.as_deref()).map(|unit| short_of(&unit, None)),
                _ => sides.iter().position(|side| *side == 1).and_then(|s| numbers.axis(s, shape)),
            },
        ],
        names: is_dots.then(|| facts.names.clone()),
        is_plain: true,
        dots: is_plain_bar && !mirror && chart.word("bars.draw") == Some("dots"),
        mirror,
        target: if facts.target.is_empty() { "Target".into() } else { facts.target.clone() },
    };
    let axis = |first: &str, format: bool| {
        let own = |key: &str| format!("{first}.{key}");
        // A share is a part of one in the file too.
        Axis {
            title: chart.word(&own("title")).map(str::to_string),
            format: format.then(|| first.to_string()),
            min: chart.number(&own("min")),
            max: chart.number(&own("max")),
            hidden: chart.is(&own("show")) == Some(false),
            other: Default::default(),
        }
    };
    let mut formats = BTreeMap::new();
    for first in ["value", "second"] {
        if let Some(code) = chart.word(&format!("{first}.format")) {
            formats.insert(first.to_string(), code_of(code));
        }
    }
    let mut more = more;
    for (side, first) in ["value", "second"].into_iter().enumerate() {
        if formats.contains_key(first) {
            more.short[side] = None;
        }
    }
    let mut value = axis("value", formats.contains_key("value"));
    // Before and after says its values at both ends.
    value.hidden |= ends == Ends::Both && chart.is("value.show").is_none();
    let mut second_axis = axis("second", formats.contains_key("second"));
    if has_running {
        second_axis.min = second_axis.min.or(Some(0.0));
        second_axis.max = second_axis.max.or(Some(1.0));
    }
    let spec = ChartSpec {
        kind: drawn_as,
        title: chart.word("title").map(str::to_string),
        subtitle: chart.word("subtitle").map(str::to_string),
        series,
        axes: Some(Axes {
            category: Some(axis("category", false)),
            value: Some(value),
            secondary: Some(second_axis),
            other: Default::default(),
        }),
        legend,
        source: chart.word("source").map(str::to_string),
        alt: Some(alt),
        more,
    };
    let chart_data = chart_data(&facts, &numbers, formats);
    let mut drawing = draw(&spec, &chart_data, &look, frame);
    for spot in &mut drawing.spots {
        spot.made = rows.made.get(spot.index).copied().unwrap_or_default();
        spot.index = rows.origin.get(spot.index).copied().unwrap_or(spot.index);
    }
    for one in &mut drawing.callouts {
        one.index = rows.origin.get(one.index).copied().unwrap_or(one.index);
    }
    drawing.hidden.extend(hidden);
    drawing.notes.extend(chart.notes);
    Some(drawing)
}

/// The first and last alone, and the order.
fn arrange(chart: &Chart, facts: &mut Facts, rows: &mut Rows) {
    let data = &facts.data;
    let count = data.categories.len();
    if chart.kind == Kind::Line && chart.word("category.only") == Some("ends") && count > 2 {
        let mut all: Vec<usize> = (0..count).filter(|at| !data.categories[*at].is_rest).collect();
        all.sort_by_key(|at| data.categories[*at].order);
        let has = |at: &&usize| {
            data.series.iter().any(|one| matches!(one.values.get(**at), Some(Value::Known(_))))
        };
        let ends = [all.iter().find(has), all.iter().rev().find(has)];
        let ends: Vec<usize> = ends.into_iter().flatten().copied().collect();
        rows.take(facts, &ends);
        return;
    }
    let Some(sort) = chart.word("sort").filter(|sort| *sort != "data") else { return };
    if chart.kind == Kind::Waterfall || chart.kind == Kind::Line || chart.kind == Kind::Area {
        return;
    }
    let mut wholes: Vec<Option<f64>> = (0..count).map(|at| whole(data, at)).collect();
    // Groups stay together. The largest group comes first, and in each its bars stay in the same order.
    let group = |at: usize| data.categories[at].parts.as_ref().map(|(group, _)| group);
    if data.categories.iter().any(|one| one.parts.is_some()) {
        let sums = (0..count).map(|at| {
            let own = (0..count).filter(|other| group(*other) == group(at));
            own.filter_map(|other| wholes[other]).reduce(|a, b| a + b)
        });
        wholes = sums.collect();
    }
    let mut order: Vec<usize> = (0..count).collect();
    order.sort_by(|a, b| {
        let (one, other) = (&data.categories[*a], &data.categories[*b]);
        // The rest comes last, whatever it comes to.
        one.is_rest.cmp(&other.is_rest).then_with(|| match sort {
            "name" => {
                let name =
                    |at: usize| group(at).unwrap_or(&data.categories[at].text).to_lowercase();
                name(*a).cmp(&name(*b))
            }
            _ => match (wholes[*a], wholes[*b]) {
                (Some(a), Some(b)) if sort == "up" => a.total_cmp(&b),
                (Some(a), Some(b)) => b.total_cmp(&a),
                (a, b) => b.is_some().cmp(&a.is_some()),
            },
        })
    });
    if order.iter().enumerate().any(|(at, was)| at != *was) {
        rows.take(facts, &order);
    }
}

/// Totals that marks name, and the bars that stand for a sum so far.
fn subtotals(chart: &mut Chart, facts: &mut Facts, rows: &mut Rows) {
    for (_, mark) in chart.marks() {
        if let Mark::Total { at } = mark
            && let Ok(found) = find(&at, &facts.data)
            && !facts.data.totals.contains(&found.category)
        {
            facts.data.totals.push(found.category);
        }
    }
    let mut made: Vec<(usize, f64, String)> = Vec::new();
    for (_, mark) in chart.marks() {
        let Mark::Subtotal { after, words } = mark else { continue };
        let words = words.unwrap_or_else(|| "Subtotal".into());
        match find(&after, &facts.data) {
            Ok(found) => made.push((found.category, found.value, words)),
            Err(why) => chart.notes.push(format!("{words} is not drawn. {}", why.message())),
        }
    }
    made.sort_by_key(|one| std::cmp::Reverse(one.0));
    for (after, level, words) in made {
        let at = after + 1;
        let data = &mut facts.data;
        let Some(series) = data.series.first_mut() else { return };
        // No rule picks it, since the bar before it ends at the same level.
        let own =
            Category { name: words.clone(), text: words, is_rest: true, ..Category::default() };
        data.categories.insert(at, own);
        series.values.resize(data.categories.len() - 1, Value::Blank);
        series.values.insert(at, Value::Known(level));
        for total in data.totals.iter_mut().filter(|total| **total >= at) {
            *total += 1;
        }
        data.totals.push(at);
        rows.origin.insert(at, after);
        rows.made.insert(at, true);
    }
    facts.data.totals.sort_unstable();
}

/// Which axis each series is measured on.
fn sides(chart: &Chart, facts: &Facts) -> Vec<usize> {
    let data = &facts.data;
    let count = data.series.len();
    let kind = |s: usize| series_kind(chart, &data.series[s].name, s, count);
    let first_column = (0..count).find(|s| kind(*s) == SeriesKind::Column);
    let largest = |s: usize| {
        let known = data.series[s].values.iter().filter_map(|value| value.known());
        known.map(f64::abs).fold(0.0, f64::max)
    };
    let is_percent = |s: usize| {
        let format = facts.series[s].format.as_deref();
        format.and_then(|code| NumberFormat::parse(code).ok()).is_some_and(|f| f.is_percent())
    };
    (0..count)
        .map(|s| {
            let is_free =
                matches!(chart.kind, Kind::Column | Kind::Line | Kind::Area | Kind::Combo)
                    && matches!(chart.word("stack"), None | Some("none"));
            match chart.of("axis", &data.series[s].name) {
                _ if !is_free => 0,
                Some(word) => usize::from(word == "second"),
                None if chart.kind == Kind::Combo && kind(s) == SeriesKind::Line => {
                    let Some(column) = first_column else { return 0 };
                    let (own, other) = (largest(s), largest(column));
                    let is_far = own * 5.0 < other || other * 5.0 < own;
                    usize::from(is_far || is_percent(s) != is_percent(column))
                }
                None => 0,
            }
        })
        .collect()
}

fn series_kind(chart: &Chart, name: &str, at: usize, count: usize) -> SeriesKind {
    match chart.of("as", name) {
        Some("line") => SeriesKind::Line,
        Some("area") => SeriesKind::Area,
        Some(_) => SeriesKind::Column,
        None if at > 0 && at + 1 == count => SeriesKind::Line,
        None => SeriesKind::Column,
    }
}

fn color(word: &str) -> Option<Color> {
    match word.starts_with('#') {
        true => word.parse().ok().map(Color::Fixed),
        false => Some(Color::token(word)),
    }
}

fn series_specs(chart: &Chart, facts: &Facts, sides: &[usize]) -> Vec<SeriesSpec> {
    let data = &facts.data;
    let count = data.series.len();
    let is_round = matches!(chart.kind, Kind::Pie | Kind::Doughnut);
    let only = chart.all.get("labels").and_then(|labels| labels.get("of")).and_then(Json::as_array);
    let one = |(s, series): (usize, &canvas_chart_callouts::Series)| {
        let show = chart.word("labels.show").unwrap_or("none");
        let is_named = only.is_none_or(|only| only.iter().any(|one| *one == series.name));
        // Before and after says its values beside the names.
        let is_slope = chart.word("category.only") == Some("ends") && show == "ends";
        let slices = data.categories.iter().enumerate().filter(|_| is_round && s == 0);
        let slices = slices.filter_map(|(at, category)| {
            Some((at as u32 + 1, color(chart.word(&format!("color.{}", category.name))?)?))
        });
        let good = match chart.of("good", &series.name) {
            Some("up") => Some(Way::Up),
            Some("down") => Some(Way::Down),
            _ if chart.kind == Kind::Waterfall => facts.series[s].good,
            _ => None,
        };
        SeriesSpec {
            drawn_as: (chart.kind == Kind::Combo)
                .then(|| series_kind(chart, &series.name, s, count)),
            axis: (sides[s] == 1).then_some(AxisSide::Secondary),
            color: chart.of("color", &series.name).filter(|_| !is_round).and_then(color),
            labels: show != "none" && is_named && !is_slope,
            highlight: Vec::new(),
            slices: slices.collect(),
            good,
            labels_at: match show {
                "none" | "all" => None,
                show => Some(points_of(&series.values, show)),
            },
            dashed: matches!(chart.of("line", &series.name), Some("dashed" | "dotted")),
            curve: match chart.of("curve", &series.name) {
                Some("smooth") => Curve::Smooth,
                Some("steps") => Curve::Steps,
                _ => Curve::Straight,
            },
        }
    };
    data.series.iter().enumerate().map(one).collect()
}

/// Adds a line with the part of the whole that all bars so far come to, when the chart asks for one that is true.
fn running(chart: &mut Chart, facts: &mut Facts, series: &mut Vec<SeriesSpec>) -> bool {
    if chart.kind != Kind::Column || chart.word("running") != Some("share") {
        return false;
    }
    let is_stacked = matches!(chart.word("stack"), Some("stacked" | "share"));
    let why = match facts.data.series.as_slice() {
        [one] if !is_stacked => {
            let is_part = |value: &Value| match value {
                Value::Known(n) => *n >= 0.0,
                Value::Blank => true,
                Value::Unknown => false,
            };
            let whole: f64 = one.values.iter().filter_map(|value| value.known()).sum();
            if one.values.iter().all(is_part) && whole > 0.0 {
                let mut sum = 0.0;
                let share = |value: &Value| {
                    sum += value.known().unwrap_or(0.0);
                    Value::Known(sum / whole)
                };
                let values = one.values.iter().map(share).collect();
                let text = "Running share".to_string();
                facts.data.series.push(canvas_chart_callouts::Series {
                    name: text.clone(),
                    text,
                    values,
                    targets: Vec::new(),
                });
                facts.series.push(About { format: Some("0%".into()), ..About::default() });
                series[0].drawn_as = Some(SeriesKind::Column);
                series.push(SeriesSpec {
                    drawn_as: Some(SeriesKind::Line),
                    axis: Some(AxisSide::Secondary),
                    ..SeriesSpec::default()
                });
                return true;
            }
            "The running share is left out, because a value is below zero or not a number."
        }
        _ => "A running share goes with one row of bars.",
    };
    chart.notes.push(why.into());
    false
}

/// The highest and the lowest, the first and the last, or the last alone.
fn points_of(values: &[Value], show: &str) -> Vec<usize> {
    let known: Vec<(usize, f64)> =
        values.iter().enumerate().filter_map(|(at, value)| Some((at, value.known()?))).collect();
    // Nobody knows the highest when one of them is not known.
    let is_sure = !values.contains(&Value::Unknown);
    let best = |order: Ordering| {
        let found = known
            .iter()
            .copied()
            .reduce(|a, b| if b.1.partial_cmp(&a.1) == Some(order) { b } else { a });
        found.filter(|_| is_sure).map(|one| one.0)
    };
    let ends = (known.first().map(|one| one.0), known.last().map(|one| one.0));
    let out = match show {
        "extremes" => [best(Ordering::Greater), best(Ordering::Less)],
        "ends" => [ends.0, ends.1],
        _ => [None, ends.1],
    };
    out.into_iter().flatten().collect()
}

fn highlights(chart: &Chart, data: &Data) -> BTreeMap<usize, Vec<u32>> {
    let mut out: BTreeMap<usize, Vec<u32>> = BTreeMap::new();
    let points = chart.all.get("highlight").and_then(Json::as_array).into_iter().flatten();
    for point in points.filter_map(|point| point.as_str()?.parse::<Point>().ok()) {
        let Ok(found) = find(&point, data) else { continue };
        let series = match found.series {
            Some(one) => one..one + 1,
            None => 0..data.series.len(),
        };
        for s in series {
            out.entry(s).or_default().push(found.category as u32 + 1);
        }
    }
    out
}

fn lines(chart: &mut Chart, data: &Data, numbers: &Numbers) -> Vec<RuleLine> {
    let mut out = Vec::new();
    let is_across = !matches!(
        chart.kind,
        Kind::Column | Kind::Bar | Kind::Line | Kind::Area | Kind::Combo | Kind::Waterfall
    );
    for (_, mark) in chart.marks() {
        let Mark::Line { at, on, words } = mark else { continue };
        if is_across || on == Some(MarkAxis::Category) {
            chart.notes.push("This version does not draw a line there yet.".into());
            continue;
        }
        let side = usize::from(on == Some(MarkAxis::Second));
        let (level, called) = match at {
            Level::Value(n) => (Ok(n), ""),
            Level::Target => (target(data), "Target"),
            Level::Average => (middle(data, false), "Average"),
            Level::Median => (middle(data, true), "Median"),
            Level::WeightedAverage => {
                (Err("The weights are not known, so there is no weighted average."), "")
            }
        };
        match level {
            Err(why) => chart.notes.push(why.into()),
            Ok(at) => {
                let number = numbers.on_axis(at, data.shape);
                let words = words.unwrap_or_else(|| called.to_string());
                let text = if words.contains("{value}") {
                    words.replace("{value}", &number)
                } else if words.is_empty() {
                    number.clone()
                } else {
                    format!("{words} {number}")
                };
                out.push(RuleLine { at, side, text, short: number });
            }
        }
    }
    out
}

/// The one target that all share.
fn target(data: &Data) -> Result<f64, &'static str> {
    let own = data.series.iter().flat_map(|series| &series.targets).chain(&data.targets);
    let mut known = own.filter_map(|value| value.known());
    let first = known.next().ok_or("The chart has no target, so there is no line for it.")?;
    match known.all(|n| n == first) {
        true => Ok(first),
        false => Err("The targets differ, so one line cannot show them."),
    }
}

/// The average or the median of what is seen: of the wholes of stacks, and of all values otherwise.
fn middle(data: &Data, is_median: bool) -> Result<f64, &'static str> {
    let is_over = |at: usize| !data.categories.get(at).is_some_and(|one| one.is_rest);
    if data.shape == Shape::Share || data.shape == Shape::Waterfall {
        return Err("An average says nothing here, so there is no line for it.");
    }
    let count = data.categories.len();
    let values: Vec<Value> = match data.shape {
        Shape::Stacked => (0..count)
            .filter(|at| is_over(*at))
            .map(|at| whole(data, at).map_or(Value::Unknown, Value::Known))
            .collect(),
        _ => {
            let all = data.series.iter().flat_map(|series| series.values.iter().enumerate());
            all.filter(|(at, _)| is_over(*at)).map(|(_, value)| *value).collect()
        }
    };
    if values.contains(&Value::Unknown) {
        return Err("A value is an error, so the average is not known.");
    }
    let mut known: Vec<f64> = values.iter().filter_map(|value| value.known()).collect();
    if known.is_empty() {
        return Err("There are no values, so there is no line for their average.");
    }
    if !is_median {
        return Ok(known.iter().sum::<f64>() / known.len() as f64);
    }
    known.sort_by(f64::total_cmp);
    let half = known.len() / 2;
    let is_odd = known.len() % 2 == 1;
    Ok(if is_odd { known[half] } else { (known[half - 1] + known[half]) / 2.0 })
}

/// Where the names of the series stand. At the ends of lines they need no key, if they have the room.
fn names_place(chart: &Chart, facts: &Facts, look: &Look, frame: Frame) -> (Option<Legend>, Ends) {
    let series = &facts.data.series;
    let widest = series.iter().map(|one| text::width(&one.text, look.size, false));
    let widest = widest.fold(0.0, f64::max);
    let is_line = matches!(chart.kind, Kind::Line | Kind::Area);
    let has_room = widest <= frame.width * 0.3
        && series.len() as f64 * look.size * 1.25 <= (frame.height - look.size * 4.0) * 0.85;
    let is_slope = is_line && chart.word("category.only") == Some("ends") && has_room;
    if is_slope && chart.word("labels.show") == Some("ends") {
        return (chart.word("legend.place").and_then(legend), Ends::Both);
    }
    match chart.word("legend.place") {
        Some("ends") if is_line && has_room => (None, Ends::Right),
        Some(word) => (legend(word).or(Some(Legend::Bottom)), Ends::None),
        None if is_line && series.len() > 1 && has_room => (None, Ends::Right),
        // A round chart leaves room on a side, and not below.
        None if matches!(chart.kind, Kind::Pie | Kind::Doughnut) => {
            let (width, height) = frame.room.unwrap_or((frame.width, frame.height));
            let is_wide = width > height * 1.25;
            (Some(if is_wide { Legend::Right } else { Legend::Bottom }), Ends::None)
        }
        None => (None, Ends::None),
    }
}

fn legend(word: &str) -> Option<Legend> {
    Some(match word {
        "none" => Legend::None,
        "top" => Legend::Top,
        "right" => Legend::Right,
        "bottom" => Legend::Bottom,
        _ => return None,
    })
}

fn cell(value: &Value) -> CellValue {
    match value {
        Value::Known(n) => CellValue::number(*n),
        Value::Blank => CellValue::Blank,
        Value::Unknown => CellValue::error(ErrorCode::Value),
    }
}

fn chart_data(facts: &Facts, numbers: &Numbers, formats: BTreeMap<String, String>) -> ChartData {
    let cells = |values: &Vec<Value>| values.iter().map(cell).collect::<Vec<_>>();
    let data = &facts.data;
    ChartData {
        categories: data
            .categories
            .iter()
            .map(|one| crate::Category {
                text: one.text.clone(),
                parts: one.parts.clone(),
                edges: one.edges.clone(),
                ..Default::default()
            })
            .collect(),
        series: (data.series.iter().zip(&facts.series).enumerate())
            .map(|(s, (series, about))| SeriesData {
                name: series.text.clone(),
                values: cells(&series.values),
                x: cells(&about.x),
                format: numbers.full[s].clone(),
                x_format: facts.x_format.clone(),
                totals: data.totals.clone(),
                targets: cells(match series.targets.is_empty() && data.series.len() == 1 {
                    true => &data.targets,
                    false => &series.targets,
                }),
                sizes: cells(&about.sizes),
                lows: cells(&about.lows),
                size_format: facts.size_format.clone(),
                short: numbers.short[s].clone(),
            })
            .collect(),
        formats,
    }
}

// ---- Numbers

/// The words of `numbers.unit`, largest first, with how a format's code divides by them and what they are called.
const UNITS: [(&str, f64, &str, &str); 4] = [
    ("billions", 1e9, ",,,", "B"),
    ("millions", 1e6, ",,", "M"),
    ("thousands", 1e3, ",", "K"),
    ("ones", 1.0, "", ""),
];
const ONES: usize = 3;

/// How the numbers of each series are written: in full under the pointer, and in few letters on the picture.
struct Numbers {
    full: Vec<Option<String>>,
    /// Where the person has not said how, and the numbers are large.
    short: Vec<Option<Short>>,
    units: Vec<Option<Unit>>,
    /// The unit that the person chose, which holds for the axes too.
    unit: Option<usize>,
}

/// A number format by its name, or by its code.
fn code_of(word: &str) -> String {
    let named = canvas_values::BUILTIN_FORMATS.iter().find(|(name, _)| *name == word);
    named.map_or(word, |(_, code)| code).to_string()
}

fn unit_of(code: Option<&str>) -> Option<Unit> {
    match code {
        None => Some(Unit::default()),
        Some(code) => NumberFormat::parse(code).ok()?.unit(),
    }
}

/// A code for a number with what stands before and after it.
fn code(unit: &Unit, scale: usize, decimals: usize) -> String {
    let quote = |text: String| match text.is_empty() {
        true => text,
        false => format!("\"{}\"", text.replace('"', "")),
    };
    let point = if decimals > 0 { format!(".{}", "0".repeat(decimals)) } else { String::new() };
    let (_, _, commas, letter) = UNITS[scale];
    let after = quote(format!("{letter}{}", unit.after.replace('%', "")));
    let percent = if unit.places == 2 { "%" } else { "" };
    format!("{}#,##0{point}{commas}{after}{percent}", quote(unit.before.clone()))
}

impl Numbers {
    fn new(chart: &Chart, facts: &Facts) -> Self {
        let chosen = chart.word("numbers.unit");
        let chosen = chosen.and_then(|word| UNITS.iter().position(|unit| unit.0 == word));
        let decimals = chart.number("numbers.decimals").map(|n| n as usize);
        let own = chart.word("numbers.format");
        let is_said = chosen.is_some() || decimals.is_some() || own.is_some();
        let mut out = Self { full: Vec::new(), short: Vec::new(), units: Vec::new(), unit: chosen };
        for (series, about) in facts.data.series.iter().zip(&facts.series) {
            let given = own.map(code_of).or_else(|| about.format.clone());
            let largest = series.values.iter().filter_map(|value| value.known());
            let largest = largest.map(f64::abs).fold(0.0, f64::max);
            let unit = unit_of(given.as_deref());
            // A percentage has no thousands.
            let is_plain = unit.as_ref().is_some_and(|unit| unit.places == 0);
            let scale = chosen.filter(|_| is_plain);
            let full = match &unit {
                Some(unit) if scale.is_some() || decimals.is_some() => {
                    let few = if scale.is_some_and(|at| at < ONES) { 1 } else { unit.decimals };
                    Some(code(unit, scale.unwrap_or(ONES), decimals.unwrap_or(few)))
                }
                // A date, a fraction or the like is as it is.
                _ => given,
            };
            let short = unit.as_ref().filter(|_| is_plain && !is_said && largest >= 1e5);
            out.short.push(short.map(|unit| short_of(unit, None)));
            out.full.push(full);
            out.units.push(unit);
        }
        out
    }

    /// For a series of shares, after those that were there.
    fn add_share(&mut self) {
        let format = Some("0%".to_string());
        self.units.push(unit_of(format.as_deref()));
        self.full.push(format);
        self.short.push(None);
    }

    /// A number within a callout.
    fn say(&self, say: Say, series: Option<usize>, n: f64) -> String {
        let at = series.unwrap_or(0);
        match say {
            Say::Value => match self.short.get(at) {
                Some(Some(short)) => short.alone(n),
                _ => {
                    let code = self.full.get(at).and_then(|code| code.as_deref());
                    let format = code.and_then(|code| NumberFormat::parse(code).ok());
                    crate::show(format.as_ref(), &CellValue::number(n))
                }
            },
            Say::Share => format!("{}%", (n * 100.0).round() + 0.0),
            Say::Points => match (n * 100.0).round() + 0.0 {
                1.0 => "1 point".into(),
                n => format!("{n} points"),
            },
        }
    }

    /// The number of a line across the plot.
    fn on_axis(&self, n: f64, shape: Shape) -> String {
        let say = if shape == Shape::Share { Say::Share } else { Say::Value };
        self.say(say, Some(0), n)
    }

    /// How an axis writes its numbers, unless it has a format of its own.
    fn axis(&self, series: usize, shape: Shape) -> Option<Short> {
        let unit = self.units.get(series)?.as_ref()?;
        (shape != Shape::Share).then(|| short_of(unit, self.unit))
    }
}

fn short_of(unit: &Unit, chosen: Option<usize>) -> Short {
    let (before, mut after) = (unit.before.clone(), unit.after.clone());
    if unit.places == 2 && !after.contains('%') {
        after.insert(0, '%');
    }
    let unit = match unit.places {
        2 => Some(0.01),
        _ => chosen.map(|at| UNITS[at].1),
    };
    Short { before, after, unit }
}

/// What each line across the plot would say now, or why there is none.
pub(crate) fn levels(kind: Kind, all: &Fields, mut facts: Facts) -> Json {
    facts.data.shape = Shape::of(kind, all);
    facts.series.resize_with(facts.data.series.len(), About::default);
    let chart = Chart { kind, all, notes: Vec::new() };
    let numbers = Numbers::new(&chart, &facts);
    let data = &facts.data;
    let all = [
        ("average", middle(data, false)),
        ("median", middle(data, true)),
        ("target", target(data)),
    ];
    let one = |(rule, found): (&str, Result<f64, &str>)| match found {
        Ok(n) => serde_json::json!({ "rule": rule, "says": numbers.on_axis(n, data.shape) }),
        Err(why) => serde_json::json!({ "rule": rule, "why": why }),
    };
    all.into_iter().map(one).collect()
}

/// What each rule for a callout says now, or why it says nothing, for the menu that offers them.
pub(crate) fn rules(kind: Kind, all: &Fields, mut facts: Facts) -> Json {
    facts.data.shape = Shape::of(kind, all);
    facts.series.resize_with(facts.data.series.len(), About::default);
    let chart = Chart { kind, all, notes: Vec::new() };
    let numbers = Numbers::new(&chart, &facts);
    let say = |say, series, n| numbers.say(say, series, n);
    let rules = canvas_chart_callouts::previews(&facts.data, None, &say);
    let one =
        |(rule, says): (canvas_chart_file::Rule, Result<String, canvas_chart_callouts::Why>)| {
            let rule = Point { at: canvas_chart_file::Place::Rule(rule), of: None }.to_string();
            match says {
                Ok(says) => serde_json::json!({ "rule": rule, "says": says }),
                Err(why) => serde_json::json!({ "rule": rule, "why": why.message() }),
            }
        };
    rules.into_iter().map(one).collect()
}
