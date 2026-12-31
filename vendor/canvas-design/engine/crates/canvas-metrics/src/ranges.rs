//! Numbers in ranges, such as orders of 0 to 50 and of 50 to 100, for a histogram. All ranges of a field are equally
//! wide and begin at a multiple of that width, so they stay where they are whatever is filtered. A number on an edge
//! belongs to the range that begins there. Everything below the first one, or from the last one on, can be one open
//! range, so that a few very large numbers do not press all others together.

use std::collections::HashSet;
use std::sync::Arc;

use serde::ser::{Serialize, SerializeMap, Serializer};

use crate::calendar::Unit;
use crate::error::{Code, Result, fail};
use crate::number::{Number, ten};
use crate::ops;
use crate::question::Value;
use crate::rows::Coded;
use crate::table::{Col, Data, NONE};

/// The ranges of a group. Without a width the engine picks one that suits the whole field, whatever is filtered.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Ranges {
    pub width: Option<Number>,
    /// Everything below is one range.
    pub from: Option<Number>,
    /// Everything from here on is one range.
    pub to: Option<Number>,
}

impl Serialize for Ranges {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        if *self == Ranges::default() {
            return s.serialize_str("auto");
        }
        serialize_some(&[("width", self.width), ("from", self.from), ("to", self.to)], s)
    }
}

/// A map of the numbers that are there.
pub(crate) fn serialize_some<S: Serializer>(
    entries: &[(&str, Option<Number>)],
    s: S,
) -> std::result::Result<S::Ok, S::Error> {
    let mut map = s.serialize_map(None)?;
    for (name, number) in entries {
        if let Some(number) = number {
            map.serialize_entry(name, &Value::Number(*number))?;
        }
    }
    map.end()
}

/// The least number of a range, and the one just above it. The first range can go without the one, the last without
/// the other.
pub(crate) fn is_within(ends: &[Option<Number>; 2], n: Number) -> bool {
    ends[0].is_none_or(|least| !n.compare(least).is_lt())
        && ends[1].is_none_or(|below| n.compare(below).is_lt())
}

/// How the values of a field are put together for a group.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Cut {
    /// Each value for itself.
    None,
    Each(Unit),
    Ranges(Wide),
}

/// Ranges that are settled: how wide they are, as digits and decimals, and the multiples of that where the open ones
/// begin and end. The lowest and the highest of all numbers stand for none.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Wide {
    digits: i64,
    scale: u8,
    from: i64,
    to: i64,
}

impl Wide {
    fn edge(&self, n: i64) -> Number {
        Number::exact(i128::from(n) * i128::from(self.digits), self.scale)
    }

    fn value(&self, n: i64) -> Value {
        let least = (n >= self.from).then(|| self.edge(n));
        let below = (n < self.to).then(|| self.edge(n + 1));
        Value::Range(Arc::new([least, below]))
    }

    /// As the answer names them.
    pub fn shown(&self) -> Ranges {
        Ranges {
            width: Some(self.edge(1)),
            from: (self.from != i64::MIN).then(|| self.edge(self.from)),
            to: (self.to != i64::MAX).then(|| self.edge(self.to)),
        }
    }

    /// The multiple of the width at a number, or the next one below or above.
    fn at(&self, n: Number, above: bool) -> Option<i64> {
        let Number::Exact { digits, scale } = n else { return None };
        let most = scale.max(self.scale);
        let n = digits.checked_mul(ten(most - scale))?;
        let width = i128::from(self.digits).checked_mul(ten(most - self.scale))?;
        let place = if above { -(-n).div_euclid(width) } else { n.div_euclid(width) };
        i64::try_from(place).ok().filter(|n| n.abs() < i64::MAX / 2)
    }
}

/// The most ranges of a field, and of an answer. More say nothing in a chart.
const MOST: i64 = 20_000;
pub(crate) const MOST_SHOWN: usize = 1000;
/// How many values the width is chosen by, and how many ranges most of them may take.
const SOME: usize = 10_000;
const WANTED: f64 = 25.0;

/// The lowest and the highest number that is there.
fn ends<T: Copy + PartialOrd>(column: &Col, v: &[T]) -> Option<(T, T)> {
    let own = v.iter().enumerate().filter(|(i, _)| column.is_there(*i)).map(|(_, x)| *x);
    own.fold(None, |ends, x| {
        let (low, high) = ends.unwrap_or((x, x));
        Some((if x < low { x } else { low }, if x > high { x } else { high }))
    })
}

/// 1, 2 or 5 times a power of ten: the first that is not less.
fn round_width(least: f64, whole: bool) -> Number {
    let powers = if whole { 0 } else { -9 }..=30i32;
    let all = powers.flat_map(|power| [1, 2, 5].map(|n| (n, power)));
    let mut all = all.map(|(n, power)| {
        if power < 0 { Number::exact(n, -power as u8) } else { Number::whole(n * ten(power as u8)) }
    });
    all.find(|width| width.to_f64() >= least).unwrap_or(Number::whole(ten(30)))
}

/// The ranges for a question. What it leaves open comes from the whole field: a width that cuts all but the lowest and
/// highest hundredth into 10 to 25 ranges, and open ends where other values lie far outside of those.
pub(crate) fn settle(asked: Ranges, column: &Col) -> Result<Wide> {
    let Ranges { width: Some(width), from, to } = (match asked.width {
        Some(_) => asked,
        None => pick(asked, column),
    }) else {
        return wrong_width();
    };
    let Number::Exact { digits, scale } = width else { return wrong_width() };
    let Ok(digits @ 1..) = i64::try_from(digits) else { return wrong_width() };
    let mut wide = Wide { digits, scale, from: i64::MIN, to: i64::MAX };
    let ends = (from.map(|n| wide.at(n, false)), to.map(|n| wide.at(n, true)));
    if let (Some(None), _) | (_, Some(None)) = ends {
        return too_narrow();
    }
    wide.from = ends.0.flatten().unwrap_or(i64::MIN);
    wide.to = ends.1.flatten().unwrap_or(i64::MAX);
    if wide.from >= wide.to {
        return fail(Code::Unsupported, "The ranges have to end above where they begin.");
    }
    Ok(wide)
}

fn wrong_width<T>() -> Result<T> {
    fail(Code::Unsupported, "The width of the ranges is a number above 0, such as 50.")
}

fn too_narrow<T>() -> Result<T> {
    fail(
        Code::Unsupported,
        "These ranges are too narrow for this field. Make them wider, or let the last one be open.",
    )
}

fn pick(asked: Ranges, column: &Col) -> Ranges {
    let there: Vec<usize> = (0..column.len()).filter(|i| column.is_there(*i)).collect();
    let number = |i: usize| match column.get(i) {
        Value::Number(n) => n.to_f64(),
        _ => 0.0,
    };
    let step = there.len().div_ceil(SOME).max(1);
    let mut some: Vec<f64> = there.iter().step_by(step).map(|i| number(*i)).collect();
    ops::put_in_order(&mut some, f64::total_cmp);
    let (least, most) = match &column.data {
        Data::Exact(v, scale) => {
            let unit = ten(*scale) as f64;
            ends(column, v).map(|(a, b)| (a as f64 / unit, b as f64 / unit))
        }
        Data::Float(v) => ends(column, v),
        _ => None,
    }
    .unwrap_or_default();
    let at = |part: usize| some.get(some.len() * part / 100).copied().unwrap_or_default();
    // In a small table one value far off is more than a hundredth, so what is far from the middle half counts out too.
    let far = (at(75) - at(25)) * 10.0;
    let near = |x: &&f64| far == 0.0 || (**x >= at(25) - far && **x <= at(75) + far);
    let mut low = some.iter().find(near).map_or(least, |x| x.max(at(1)));
    let mut high = some.iter().rev().find(near).map_or(most, |x| x.min(at(99)));
    if low == high {
        (low, high) = (least, most);
    }
    let low = asked.from.map_or(low, |n| n.to_f64());
    let high = asked.to.map_or(high, |n| n.to_f64());
    let wanted = (high - low) / WANTED;
    let whole = matches!(column.data, Data::Exact(_, 0));
    let width = if wanted > 0.0 { round_width(wanted, whole) } else { Number::whole(1) };
    // A few more ranges are better than an open one.
    let room = (high - low) / 5.0;
    let from = (least < low - room).then(|| Number::from_f64(low));
    // What lies on an edge belongs to the range above it, so that one still has both ends.
    let above = ((high / width.to_f64()).floor() + 1.0) * width.to_f64();
    let to = (most > high + room && most >= above).then(|| Number::from_f64(above));
    Ranges { width: Some(width), from: asked.from.or(from), to: asked.to.or(to) }
}

/// The range of each row. All ranges from the lowest to the highest are there, also those that no row is in.
pub(crate) fn codes(column: &Col, wide: Wide) -> Result<Coded> {
    let (from, to) = (wide.from.saturating_sub(1), wide.to);
    // The number of the first range, and the range of each row counted from there.
    let (first, last, mut codes): (i64, i64, Vec<u32>) = match &column.data {
        Data::Exact(v, own) => {
            let most = wide.scale.max(*own);
            let Some((low, high)) = ends(column, v) else { return Ok(nothing(column)) };
            // Both on one scale.
            let up = i64::try_from(ten(most - own));
            let width = i64::try_from(i128::from(wide.digits) * ten(most - wide.scale));
            let (Ok(up), Ok(width)) = (up, width) else { return too_narrow() };
            if low.checked_mul(up).is_none() || high.checked_mul(up).is_none() {
                return too_narrow();
            }
            let place = |x: &i64| x.wrapping_mul(up).div_euclid(width).clamp(from, to);
            let (first, last) = (place(&low), place(&high));
            if last.saturating_sub(first) >= MOST {
                return too_narrow();
            }
            (first, last, v.iter().map(|x| place(x).wrapping_sub(first) as u32).collect())
        }
        Data::Float(v) => {
            let Some((low, high)) = ends(column, v) else { return Ok(nothing(column)) };
            let edge = |n: i64| wide.edge(n).to_f64();
            let width = edge(1);
            let begin = if wide.from == i64::MIN { f64::NEG_INFINITY } else { edge(wide.from) };
            let end = if to == i64::MAX { f64::INFINITY } else { edge(to) };
            let (least, most) = (low.max(begin).min(end), high.min(end).max(begin));
            if !((most - least) / width < MOST as f64 && least.abs().max(most.abs()) / width < 9e15)
            {
                return too_narrow();
            }
            // The division may end up a hair beside an edge, so the edges themselves decide.
            let place = |x: f64| {
                if x >= end {
                    return to;
                } else if x < begin {
                    return from;
                }
                let near = (x / width).floor() as i64;
                if x < edge(near) {
                    near - 1
                } else if x >= edge(near + 1) {
                    near + 1
                } else {
                    near
                }
            };
            let first = place(low);
            let one = |(i, x): (usize, &f64)| {
                if column.is_there(i) { (place(*x) - first) as u32 } else { NONE }
            };
            (first, place(high), v.iter().enumerate().map(one).collect())
        }
        _ => return fail(Code::WrongType, "Only numbers can stand in ranges."),
    };
    let mut values: Vec<Value> = (first..=last).map(|n| wide.value(n)).collect();
    others(column, &mut codes, &mut values);
    Ok(Coded { codes, values: Arc::new(values) })
}

/// Rows without a number are in no range. A value that is an error stays one.
fn others(column: &Col, codes: &mut [u32], values: &mut Vec<Value>) {
    for (code, blank) in codes.iter_mut().zip(&column.blank) {
        if *blank {
            *code = NONE;
        }
    }
    for (row, why) in &column.bad {
        let why = Value::Error(*why);
        let at = values.iter().rposition(|value| *value == why).unwrap_or_else(|| {
            values.push(why);
            values.len() - 1
        });
        codes[*row as usize] = at as u32;
    }
}

fn nothing(column: &Col) -> Coded {
    let (mut codes, mut values) = (vec![NONE; column.len()], Vec::new());
    others(column, &mut codes, &mut values);
    Coded { codes, values: Arc::new(values) }
}

/// Which rows have one of some numbers, are in one of some ranges, or are blank, all at once. `None` when it has to go row by row.
pub(crate) fn within(column: &Col, items: &[Value]) -> Option<Vec<bool>> {
    let Data::Exact(v, own) = &column.data else { return None };
    let on_scale = |n: Number| match n {
        Number::Exact { digits, scale } if scale <= *own => {
            i64::try_from(digits.checked_mul(ten(own - scale))?).ok()
        }
        _ => None,
    };
    let (mut ranges, mut ones, mut blank) = (Vec::new(), HashSet::new(), false);
    for item in items {
        match item {
            Value::Blank => blank = true,
            Value::Range(ends) => ranges.push((
                ends[0].map_or(Some(i64::MIN), on_scale)?,
                match ends[1] {
                    Some(below) => on_scale(below)?.checked_sub(1)?,
                    None => i64::MAX,
                },
            )),
            Value::Number(n) => {
                ones.insert(on_scale(*n)?);
            }
            _ => return None,
        }
    }
    let one = |x: &i64| {
        ranges.iter().any(|(least, most)| least <= x && x <= most)
            || !ones.is_empty() && ones.contains(x)
    };
    let mut out: Vec<bool> = v.iter().map(one).collect();
    for (out, is_blank) in out.iter_mut().zip(&column.blank) {
        if *is_blank {
            *out = blank;
        }
    }
    Some(out)
}
