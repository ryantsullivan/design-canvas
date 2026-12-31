//! The point that a rule or a name stands for on what the chart shows now.

use canvas_chart_file::{Name, Place, Point, Rule};

use crate::data::{Data, Run, Shape, Value};

/// A point of the chart, with what can be said about it.
#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    pub category: usize,
    /// None for the whole of a stack.
    pub series: Option<usize>,
    /// How many others the rule fits as well. The first is the one found.
    pub more: usize,
    /// The number itself. On a waterfall it is the level that the bar ends at.
    pub value: f64,
    /// The part of the whole, in a pie or a stack.
    pub share: Option<f64>,
    /// The step from the one before. On a chart to 100% it is one of shares.
    pub change: Option<f64>,
    /// That step as a part of what it started from.
    pub growth: Option<f64>,
    pub target: Option<f64>,
}

/// Why a mark has no point on the chart.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Why {
    /// A filter, or the top few, leaves this value out.
    NotShown(String),
    /// The chart is not divided by this field, such as when months became quarters.
    NotDivided(String),
    /// The name fits several points.
    Several(String),
    /// The point is there and has no value.
    Blank,
    /// No point has a value.
    Empty,
    /// A value that the answer depends on is an error.
    Unsure,
    /// The points have no order, or no two of them are neighbours.
    NoSteps,
    NothingRises,
    NothingDrops,
    NoTarget,
    NothingBelow,
    /// Every whole of a chart to 100% is as high as the others.
    AllAlike,
    /// There are more callouts than a chart shows.
    TooMany,
    /// This kind of chart has no points to hold one.
    NotThisChart,
    /// The point is outside of what the axis shows.
    OutOfSight,
}

impl Why {
    /// For the editor, as a sentence.
    pub fn message(&self) -> String {
        match self {
            Self::NotShown(name) => format!("{name} is not on the chart now."),
            Self::NotDivided(field) => format!("The chart is not divided by {field} now."),
            Self::Several(name) => format!("More than one point is called {name}."),
            Self::Blank => "The point has no value now.".into(),
            Self::Empty => "The chart has no values now.".into(),
            Self::Unsure => "A value is an error, so the point cannot be found.".into(),
            Self::NoSteps => "The points have no order in which they rise or drop.".into(),
            Self::NothingRises => "Nothing rises now.".into(),
            Self::NothingDrops => "Nothing drops now.".into(),
            Self::NoTarget => "The chart has no target.".into(),
            Self::NothingBelow => "Nothing is below target now.".into(),
            Self::AllAlike => "Every bar goes to 100%. Pick a series.".into(),
            Self::TooMany => "A chart shows five callouts, and this is one more.".into(),
            Self::NotThisChart => "This kind of chart does not show callouts.".into(),
            Self::OutOfSight => "The point is outside of the axis.".into(),
        }
    }
}

/// Finds the point of a callout, or of any other mark that holds to one.
pub fn find(point: &Point, data: &Data) -> Result<Found, Why> {
    match &point.at {
        Place::Rule(rule) => {
            let series = of(point, data)?;
            let run = data.run(series);
            let (category, more) = by_rule(*rule, data, series, &run)?;
            found(category, series, more, &run)
        }
        Place::Named(names) => {
            let (category, named) = by_name(names, data)?;
            let of = of(point, data)?;
            let series = match (named, &point.of) {
                (Some(named), Some(name)) if Some(named) != of => {
                    return Err(Why::NotShown(name.clone()));
                }
                (Some(named), _) => Some(named),
                (None, _) => of,
            };
            found(category, series, 0, &data.run(series))
        }
    }
}

fn found(at: usize, series: Option<usize>, more: usize, run: &Run) -> Result<Found, Why> {
    let value = match run.values[at] {
        Value::Known(n) => n,
        Value::Blank => return Err(Why::Blank),
        Value::Unknown => return Err(Why::Unsure),
    };
    let (change, from) = (run.changes[at].known(), run.from[at].known());
    // Growth from nothing, or from a loss, says nothing.
    let growth =
        change.zip(from).filter(|(_, from)| *from > 0.0).map(|(change, from)| change / from);
    let target = run.targets[at].known();
    Ok(Found { category: at, series, more, value, share: run.shares[at], change, growth, target })
}

// ---- Names

fn alike(a: &str, b: &str) -> bool {
    a == b || a.to_lowercase() == b.to_lowercase()
}

/// `Month` of `Calendar[Month]`.
pub(crate) fn plain(field: &str) -> &str {
    let inner = field.strip_suffix(']').and_then(|field| field.split_once('['));
    inner.map_or(field, |(_, inner)| inner)
}

/// Whether two names stand for the same field. One of them can leave out its table.
pub(crate) fn same_field(a: &str, b: &str) -> bool {
    alike(a, b) || ((plain(a) == a || plain(b) == b) && alike(plain(a), plain(b)))
}

/// The one with this name, or else the only one that is written so. `Q4` fits two when the chart has two years.
fn one_of<'a>(
    name: &str,
    all: impl Iterator<Item = (&'a str, &'a str)> + Clone,
) -> Result<usize, Why> {
    type Test<'t> = &'t dyn Fn(&str, &str) -> bool;
    let is_own = |own: &str, _: &str| own == name;
    let is_text = |_: &str, text: &str| text == name;
    let is_like = |own: &str, text: &str| alike(own, name) || alike(text, name);
    let tests: [Test; 3] = [&is_own, &is_text, &is_like];
    for test in tests {
        let mut fits = all.clone().enumerate().filter(|(_, (own, text))| test(own, text));
        match (fits.next(), fits.next()) {
            (Some((at, _)), None) => return Ok(at),
            (Some(_), Some(_)) => return Err(Why::Several(name.into())),
            _ => {}
        }
    }
    Err(Why::NotShown(name.into()))
}

fn category(name: &str, data: &Data) -> Result<usize, Why> {
    one_of(name, data.categories.iter().map(|one| (&one.name[..], &one.text[..])))
}

fn series(name: &str, data: &Data) -> Result<usize, Why> {
    one_of(name, data.series.iter().map(|one| (&one.name[..], &one.text[..])))
}

/// The series of a point: the one it says, the whole of a stack, or the first.
fn of(point: &Point, data: &Data) -> Result<Option<usize>, Why> {
    match &point.of {
        Some(name) => series(name, data).map(Some),
        None if matches!(data.shape, Shape::Stacked | Shape::Share) => Ok(None),
        None if data.series.is_empty() => Err(Why::Empty),
        None => Ok(Some(0)),
    }
}

fn by_name(names: &[Name], data: &Data) -> Result<(usize, Option<usize>), Why> {
    let (mut at, mut of) = (None, None);
    let is =
        |own: &Option<String>, field: &str| own.as_ref().is_some_and(|own| same_field(own, field));
    for Name { field, value } in names {
        match field {
            Some(field) if is(&data.category_field, field) => at = Some(category(value, data)?),
            Some(field) if is(&data.series_field, field) => of = Some(series(value, data)?),
            Some(field) => {
                let only = data.only.iter().find(|(own, _)| same_field(own, field));
                match only {
                    Some((_, only)) if alike(only, value) => {}
                    Some(_) => return Err(Why::NotShown(value.clone())),
                    None => return Err(Why::NotDivided(field.clone())),
                }
            }
            None => match category(value, data) {
                Ok(found) if at.is_none() => at = Some(found),
                Err(Why::Several(name)) => return Err(Why::Several(name)),
                _ => of = Some(series(value, data)?),
            },
        }
    }
    match at {
        Some(at) => Ok((at, of)),
        None if data.categories.is_empty() => Err(Why::Empty),
        None if data.categories.len() == 1 => Ok((0, of)),
        // It names a shop, and the shop has a point for each month.
        None => Err(Why::Several(names.last().map(|name| name.value.clone()).unwrap_or_default())),
    }
}

/// The name of a point, for a note on it, for a rule that is to stay where it is, and for a highlight that was saved by
/// its position.
pub fn pin(data: &Data, category: usize, series: Option<usize>) -> Option<Point> {
    let name = |field: &Option<String>, value: &str| Name {
        field: field.as_deref().map(|field| plain(field).to_string()),
        value: value.to_string(),
    };
    let mut names = vec![name(&data.category_field, &data.categories.get(category)?.name)];
    let mut of = None;
    let is_split = data.series.len() > 1 || matches!(data.shape, Shape::Stacked | Shape::Share);
    if let Some(series) = series.filter(|_| is_split) {
        let series = &data.series.get(series)?.name;
        // Without the name of a field, `of` says the series.
        match data.series_field {
            Some(_) => names.push(name(&data.series_field, series)),
            None => of = Some(series.clone()),
        }
    }
    Some(Point { at: Place::Named(names), of })
}

// ---- Rules

/// The numbers that a rule compares, by their category. An error among them is kept, since it could be the answer.
fn known(all: impl Iterator<Item = (usize, Value)>) -> Result<Vec<(usize, f64)>, Why> {
    let mut out = Vec::new();
    for (at, value) in all {
        match value {
            Value::Known(n) => out.push((at, n)),
            Value::Blank => {}
            Value::Unknown => return Err(Why::Unsure),
        }
    }
    Ok(out)
}

/// The greatest, and how many are as great. `size` is that of the numbers it came from: sums and steps of decimals are a
/// hair apart when they should be the same.
fn greatest(all: &[(usize, f64)], size: f64) -> Option<(usize, usize)> {
    let most = all.iter().map(|(_, n)| *n).reduce(f64::max)?;
    let mut fits = all.iter().filter(|(_, n)| most - n <= size * 1e-13);
    let (first, _) = fits.next()?;
    Some((*first, fits.count()))
}

fn by_rule(
    rule: Rule,
    data: &Data,
    series: Option<usize>,
    run: &Run,
) -> Result<(usize, usize), Why> {
    let is_waterfall = data.shape == Shape::Waterfall;
    let points: Vec<usize> =
        data.sequence().into_iter().filter(|at| !data.categories[*at].is_rest).collect();
    let is_over = |at: &usize| !data.categories[*at].is_partial;
    let size = run.heights.iter().filter_map(|n| n.known()).map(f64::abs).fold(0.0, f64::max);
    let is_level = matches!(rule, Rule::Highest | Rule::Lowest);
    if is_level && data.shape == Shape::Share && series.is_none() {
        return Err(Why::AllAlike);
    }
    let sign = if matches!(rule, Rule::Lowest | Rule::BiggestDrop) { -1.0 } else { 1.0 };
    match rule {
        Rule::First | Rule::Last => {
            let mut ends: Box<dyn Iterator<Item = &usize>> = match rule {
                Rule::First => Box::new(points.iter()),
                _ => Box::new(points.iter().rev()),
            };
            let end = ends.find(|at| run.values[**at] != Value::Blank).ok_or(Why::Empty)?;
            Ok((*end, 0))
        }
        Rule::Highest | Rule::Lowest => {
            let mut points = points;
            if rule == Rule::Lowest {
                points.retain(is_over);
            }
            // A total on a waterfall says again what the step before it came to.
            let mut levels = known(points.into_iter().map(|at| (at, run.heights[at])))?;
            if is_waterfall {
                let mut before: Option<f64> = None;
                levels.retain(|(at, level)| {
                    let is_same = before.is_some_and(|n| (n - level).abs() <= size * 1e-6);
                    before = Some(*level);
                    !(is_same && data.totals.contains(at))
                });
            }
            levels.iter_mut().for_each(|(_, n)| *n *= sign);
            greatest(&levels, size).ok_or(Why::Empty)
        }
        Rule::BiggestRise | Rule::BiggestDrop => {
            let steps = points.into_iter().filter(|at| {
                // From half a month to a whole one is no rise either.
                let starts_whole = run.before[*at].is_none_or(|before| is_over(&before));
                starts_whole && (rule == Rule::BiggestRise || is_over(at))
            });
            let mut steps = known(steps.map(|at| (at, run.changes[at])))?;
            if steps.is_empty() {
                return Err(Why::NoSteps);
            }
            steps.iter_mut().for_each(|(_, n)| *n *= sign);
            steps.retain(|(_, n)| *n > size * 1e-13);
            let none =
                if rule == Rule::BiggestRise { Why::NothingRises } else { Why::NothingDrops };
            greatest(&steps, size).ok_or(none)
        }
        Rule::FirstBelowTarget => {
            if run.targets.iter().all(|target| *target == Value::Blank) {
                return Err(Why::NoTarget);
            }
            for at in points.into_iter().filter(is_over) {
                match run.heights[at].with(run.targets[at], |height, target| height - target) {
                    Value::Known(gap) if gap < -size * 1e-13 => return Ok((at, 0)),
                    Value::Unknown => return Err(Why::Unsure),
                    _ => {}
                }
            }
            Err(Why::NothingBelow)
        }
    }
}
