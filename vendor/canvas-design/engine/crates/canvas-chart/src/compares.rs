//! Arrows from one point to another: which points they are about, and what they say. `plot/arrows.rs` draws them.

use canvas_chart_callouts::{Data, Found, Say, Value, find};
use canvas_chart_file::{Change, Mark, Place, Point, Rule};

use crate::callouts::Hidden;

/// The places of its two points in the data that is drawn, with their series.
#[derive(Clone, Debug, PartialEq)]
pub struct Compare {
    pub id: String,
    pub from: (usize, Option<usize>),
    pub to: (usize, Option<usize>),
    /// `Growth +12% a year`
    pub text: String,
}

/// How the numbers of a series are written, and whether they are percentages.
pub(crate) struct Written<'a> {
    pub number: &'a dyn Fn(Say, Option<usize>, f64) -> String,
    pub is_percent: &'a dyn Fn(Option<usize>) -> bool,
}

pub(crate) fn compares(
    marks: &[(String, Mark)],
    data: &Data,
    says: &Written,
) -> (Vec<Compare>, Vec<Hidden>) {
    let (mut shown, mut hidden) = (Vec::new(), Vec::new());
    for (id, mark) in marks {
        let Mark::Compare { from, to, by, words } = mark else { continue };
        match one(from, to, *by, words.as_deref(), data, says) {
            Ok((from, to, text)) => shown.push(Compare {
                id: id.clone(),
                from: (from.category, from.series),
                to: (to.category, to.series),
                text,
            }),
            Err(why) => hidden.push(Hidden { id: id.clone(), why }),
        }
    }
    (shown, hidden)
}

/// The point of one end. The last month is the last whole one: half a month would look like a fall.
fn end(point: &Point, data: &Data) -> Result<Found, String> {
    let is_over = |at: usize| !data.categories[at].is_partial;
    if point.at == Place::Rule(Rule::Last) && !data.categories.iter().all(|one| !one.is_partial) {
        let mut whole = data.clone();
        for series in &mut whole.series {
            for (at, value) in series.values.iter_mut().enumerate() {
                if at < data.categories.len() && !is_over(at) {
                    *value = Value::Blank;
                }
            }
        }
        if let Ok(found) = find(point, &whole) {
            return Ok(found);
        }
    }
    find(point, data).map_err(|why| why.message())
}

fn one(
    from: &Point,
    to: &Point,
    by: Option<Change>,
    words: Option<&str>,
    data: &Data,
    says: &Written,
) -> Result<(Found, Found, String), String> {
    let (from, to) = (end(from, data)?, end(to, data)?);
    if (from.category, from.series) == (to.category, to.series) {
        return Err("Both ends of the arrow are the same point now.".into());
    }
    let is_share = data.shape == canvas_chart_callouts::Shape::Share && from.series.is_some();
    let is_percent = is_share || (says.is_percent)(from.series) || (says.is_percent)(to.series);
    let height = |one: &Found| if is_share { one.share.unwrap_or_default() } else { one.value };
    let (was, is) = (height(&from), height(&to));
    // From nothing or from a loss there is no growth. Of a rate, the points say more than a percentage of it.
    let by = by.unwrap_or(match is_percent || was <= 0.0 {
        true => Change::Amount,
        false => Change::Percent,
    });
    let signed = |say: Say, n: f64| {
        let text = (says.number)(say, from.series, n.abs());
        match text == (says.number)(say, from.series, 0.0) {
            true => text,
            false => format!("{}{text}", if n < 0.0 { "\u{2212}" } else { "+" }),
        }
    };
    let mut said = match by {
        Change::Amount => signed(if is_percent { Say::Points } else { Say::Value }, is - was),
        Change::Percent if was <= 0.0 => {
            return Err("A percentage needs a number above zero to begin with.".into());
        }
        Change::Percent => signed(Say::Share, is / was - 1.0),
        Change::Yearly => {
            let day = |one: &Found| data.categories[one.category].day;
            let years = day(&from).zip(day(&to)).map(|(from, to)| years(from, to));
            let years = years.ok_or("Growth for each year needs points in time.")?;
            // The growth of a month, taken for a whole year, is a number that nobody has seen.
            if years.abs() < 1.0 {
                return Err("Growth for each year needs a year or more between the points.".into());
            }
            if was <= 0.0 || is <= 0.0 {
                return Err("Growth for each year needs numbers above zero.".into());
            }
            format!("{} a year", signed(Say::Share, (is / was).powf(1.0 / years) - 1.0))
        }
    };
    if [&from, &to].iter().any(|one| data.categories[one.category].is_partial) {
        said.push_str(" so far");
    }
    let words = words.map(str::trim).filter(|words| !words.is_empty());
    let text = match words {
        None => said,
        Some(words) if words.contains("{change}") => words.replace("{change}", &said),
        Some(words) => format!("{words} {said}"),
    };
    Ok((from, to, text))
}

/// How many years lie between two days. From April to April it is a whole number.
fn years(from: [i32; 3], to: [i32; 3]) -> f64 {
    let at = |[year, month, day]: [i32; 3]| {
        f64::from(year) + f64::from(month - 1) / 12.0 + f64::from(day - 1) / 372.0
    };
    at(to) - at(from)
}
