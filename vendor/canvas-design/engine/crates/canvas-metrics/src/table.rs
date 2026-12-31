//! Tables in memory, one column after the other.

use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hash, Hasher};
use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::calendar::{Day, parse_day};
use crate::error::{Code, Result, fail};
use crate::number::{Number, ten};
use crate::question::{Unworkable, Value};

/// Stands for no code, no row and no cell.
pub(crate) const NONE: u32 = u32::MAX;
/// Stands for no day.
pub(crate) const NO_DAY: Day = Day::MIN;

/// A quick hash for whole numbers. Nobody outside picks the keys of these maps to slow them down.
#[derive(Default)]
pub(crate) struct Quick(u64);

impl Hasher for Quick {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 29)
    }
    fn write(&mut self, bytes: &[u8]) {
        for part in bytes.chunks(8) {
            let mut word = [0; 8];
            word[..part.len()].copy_from_slice(part);
            self.write_u64(u64::from_le_bytes(word));
        }
    }
    fn write_u8(&mut self, n: u8) {
        self.write_u64(n.into());
    }
    fn write_u32(&mut self, n: u32) {
        self.write_u64(n.into());
    }
    fn write_u64(&mut self, n: u64) {
        self.0 = (self.0.rotate_left(5) ^ n).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
}

pub(crate) type Map<K, V> = HashMap<K, V, BuildHasherDefault<Quick>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// A number of any sort. It is kept as decimals when all of its values are.
    Number,
    /// Decimals to a fixed number of places, such as money.
    Decimal,
    Text,
    Bool,
    Date,
    #[serde(rename = "datetime", alias = "date_time")]
    DateTime,
}

/// A table as it comes in.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TableData {
    pub name: String,
    pub columns: Vec<ColumnData>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ColumnData {
    pub name: String,
    pub kind: Kind,
    /// For decimals: how many places.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub places: Option<u8>,
    pub values: Values,
}

/// The values of a column. Whoever has them in memory hands them over as they are.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Values {
    /// Numbers, texts, `true` and `false`, `null` for a blank, dates as `"2026-06-30"`, times as
    /// `"2026-06-30T14:05:00"`. `{ "error": … }` is a value that is an error in its source.
    Json(Vec<serde_json::Value>),
    #[serde(skip)]
    Raw(Raw),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Raw {
    pub values: RawValues,
    /// True where there is nothing. Empty when every row is filled.
    pub blank: Vec<bool>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum RawValues {
    F64(Vec<f64>),
    /// Whole numbers, decimals without their point, days since 1970, or seconds since then.
    I64(Vec<i64>),
    I32(Vec<i32>),
    Bool(Vec<bool>),
    /// A number for each row, and the text that each number stands for.
    Text(Vec<u32>, Vec<Arc<str>>),
}

/// The values of one column.
#[derive(Clone, Debug)]
pub(crate) enum Data {
    /// Exact numbers on one scale.
    Exact(Vec<i64>, u8),
    Float(Vec<f64>),
    /// Codes into a list where each text stands once. A blank is `NONE`.
    Text(Vec<u32>, Vec<Arc<str>>),
    Bool(Vec<bool>),
    Day(Vec<Day>),
    Time(Vec<i64>),
}

#[derive(Clone, Debug)]
pub(crate) struct Col {
    pub data: Data,
    /// Empty when nothing is blank.
    pub blank: Vec<bool>,
    /// Rows whose value could not be worked out. Mostly empty.
    pub bad: Vec<(u32, Unworkable)>,
}

impl Col {
    pub fn len(&self) -> usize {
        match &self.data {
            Data::Exact(v, _) => v.len(),
            Data::Float(v) => v.len(),
            Data::Text(v, _) => v.len(),
            Data::Bool(v) => v.len(),
            Data::Day(v) => v.len(),
            Data::Time(v) => v.len(),
        }
    }

    pub fn is_blank(&self, i: usize) -> bool {
        self.blank.get(i).copied().unwrap_or(false)
    }

    /// Whether a row has a value, and one that is no error.
    pub fn is_there(&self, i: usize) -> bool {
        !self.is_blank(i)
            && (self.bad.is_empty()
                || self.bad.binary_search_by_key(&(i as u32), |(row, _)| *row).is_err())
    }

    pub fn get(&self, i: usize) -> Value {
        if !self.bad.is_empty()
            && let Ok(at) = self.bad.binary_search_by_key(&(i as u32), |(row, _)| *row)
        {
            return Value::Error(self.bad[at].1);
        }
        if self.is_blank(i) {
            return Value::Blank;
        }
        match &self.data {
            Data::Exact(v, scale) => Value::Number(Number::exact(v[i].into(), *scale)),
            Data::Float(v) => Value::Number(Number::Float(v[i])),
            Data::Text(v, words) => {
                words.get(v[i] as usize).cloned().map_or(Value::Blank, Value::Text)
            }
            Data::Bool(v) => Value::Bool(v[i]),
            Data::Day(v) => Value::Date(v[i]),
            Data::Time(v) => Value::Time(v[i]),
        }
    }

    /// The rows that `map` names. `NONE` gives a blank.
    pub fn gather(&self, map: &[u32]) -> Col {
        fn pick<T: Copy + Default>(v: &[T], map: &[u32]) -> Vec<T> {
            map.iter().map(|&i| v.get(i as usize).copied().unwrap_or_default()).collect()
        }
        let data = match &self.data {
            Data::Exact(v, scale) => Data::Exact(pick(v, map), *scale),
            Data::Float(v) => Data::Float(pick(v, map)),
            Data::Text(v, words) => Data::Text(
                map.iter().map(|&i| v.get(i as usize).copied().unwrap_or(NONE)).collect(),
                words.clone(),
            ),
            Data::Bool(v) => Data::Bool(pick(v, map)),
            Data::Day(v) => Data::Day(pick(v, map)),
            Data::Time(v) => Data::Time(pick(v, map)),
        };
        let blank = map.iter().map(|&i| i == NONE || self.is_blank(i as usize)).collect();
        let mut bad = Vec::new();
        if !self.bad.is_empty() {
            let which: Map<u32, Unworkable> = self.bad.iter().copied().collect();
            bad = (0..).zip(map).filter_map(|(row, i)| Some((row, *which.get(i)?))).collect();
        }
        Col { data, blank: tidy(blank), bad }
    }

    /// From values worked out one by one.
    pub fn from_values(values: Vec<Value>) -> Result<Col> {
        let mut bad = Vec::new();
        let mut blank = vec![false; values.len()];
        for (i, value) in values.iter().enumerate() {
            match value {
                Value::Error(why) => bad.push((i as u32, *why)),
                Value::Blank => blank[i] = true,
                _ => {}
            }
        }
        let first = values.iter().find(|v| !matches!(v, Value::Blank | Value::Error(_)));
        macro_rules! each {
            ($kind:ident, $none:expr) => {
                values
                    .iter()
                    .map(|v| match v {
                        Value::$kind(x) => *x,
                        _ => $none,
                    })
                    .collect()
            };
        }
        let data = match first {
            None | Some(Value::Number(_)) => {
                let numbers: Vec<Number> = each!(Number, Number::ZERO);
                numbers_to_data(&numbers)
            }
            Some(Value::Text(_)) => {
                let mut words = Words::default();
                let codes = values
                    .iter()
                    .map(|v| if let Value::Text(t) = v { words.code(t) } else { NONE })
                    .collect();
                Data::Text(codes, words.list)
            }
            Some(Value::Bool(_)) => Data::Bool(each!(Bool, false)),
            Some(Value::Date(_)) => Data::Day(each!(Date, 0)),
            Some(Value::Time(_)) => Data::Time(each!(Time, 0)),
            Some(_) => return fail(Code::WrongType, "This cannot be a value of a row."),
        };
        Ok(Col { data, blank: tidy(blank), bad })
    }

    pub fn days(&self) -> Option<Vec<Day>> {
        let blank = |i: usize, day: Day| if self.is_blank(i) { NO_DAY } else { day };
        match &self.data {
            Data::Day(v) => Some(v.iter().enumerate().map(|(i, d)| blank(i, *d)).collect()),
            Data::Time(v) => {
                let day = |t: &i64| t.div_euclid(86_400) as Day;
                Some(v.iter().enumerate().map(|(i, t)| blank(i, day(t))).collect())
            }
            _ => None,
        }
    }

    /// A number for each different value, and the values. A blank is `NONE`.
    pub fn codes(&self) -> Codes {
        fn number<T: Copy, K: Hash + Eq>(
            col: &Col,
            v: &[T],
            key: impl Fn(T) -> K,
            value: impl Fn(T) -> Value,
        ) -> Codes {
            let mut seen: Map<K, u32> = Map::default();
            let mut values = Vec::new();
            let codes = v
                .iter()
                .enumerate()
                .map(|(i, x)| {
                    if col.is_blank(i) {
                        return NONE;
                    }
                    *seen.entry(key(*x)).or_insert_with(|| {
                        values.push(value(*x));
                        values.len() as u32 - 1
                    })
                })
                .collect();
            Codes { codes, values }
        }
        match &self.data {
            Data::Text(v, words) => {
                Codes { codes: v.clone(), values: words.iter().cloned().map(Value::Text).collect() }
            }
            Data::Exact(v, scale) => {
                number(self, v, |x| x, |x| Value::Number(Number::exact(x.into(), *scale)))
            }
            Data::Float(v) => {
                number(self, v, |x| (x + 0.0).to_bits(), |x| Value::Number(Number::Float(x)))
            }
            Data::Bool(v) => number(self, v, |x| x, Value::Bool),
            Data::Day(v) => number(self, v, |x| x as u32, Value::Date),
            Data::Time(v) => number(self, v, |x| x as u64, Value::Time),
        }
    }
}

pub(crate) struct Codes {
    pub codes: Vec<u32>,
    pub values: Vec<Value>,
}

fn tidy(blank: Vec<bool>) -> Vec<bool> {
    if blank.contains(&true) { blank } else { Vec::new() }
}

#[derive(Default)]
struct Words {
    codes: HashMap<Arc<str>, u32>,
    list: Vec<Arc<str>>,
}

impl Words {
    fn code(&mut self, text: &Arc<str>) -> u32 {
        if let Some(code) = self.codes.get(text) {
            return *code;
        }
        let code = self.list.len() as u32;
        self.codes.insert(text.clone(), code);
        self.list.push(text.clone());
        code
    }
}

/// Exact on one scale if all of them are and fit, and binary fractions otherwise.
fn numbers_to_data(numbers: &[Number]) -> Data {
    let scale = numbers.iter().try_fold(0, |most: u8, n| match n {
        Number::Exact { scale, .. } => Some(most.max(*scale)),
        Number::Float(_) => None,
    });
    let exact = scale.and_then(|scale| {
        let on_scale = |n: &Number| match n {
            Number::Exact { digits, scale: own } => {
                i64::try_from(digits.checked_mul(ten(scale - own))?).ok()
            }
            Number::Float(_) => None,
        };
        Some(Data::Exact(numbers.iter().map(on_scale).collect::<Option<_>>()?, scale))
    });
    exact.unwrap_or_else(|| Data::Float(numbers.iter().map(|n| n.to_f64()).collect()))
}

/// The same as `round`, which WebAssembly has no instruction for. It differs only just below 0.5, and whoever calls this
/// looks at a half in another way.
fn whole(x: f64) -> f64 {
    if x.abs() < 1e15 { (x + 0.5f64.copysign(x)).trunc() } else { x.round() }
}

/// Binary fractions as the decimals that were meant. As a spreadsheet does, only 15 digits count, so
/// 0.1 + 0.2 is 0.3. `None` if they are no decimals, such as thirds.
fn decimals(v: &[f64], places: Option<u8>) -> Option<Data> {
    if let Some(places) = places {
        let unit = ten(places) as f64;
        return v
            .iter()
            .map(|x| {
                let scaled = x * unit;
                if scaled.is_nan() || scaled.abs() >= 9e15 {
                    return None;
                }
                let near = whole(scaled);
                // Just at a half, the fraction may lie a hair to the wrong side.
                if ((scaled - scaled.trunc()).abs() - 0.5).abs() > 1e-6 {
                    return Some(near as i64);
                }
                match Number::from_f64(*x).round(places) {
                    Number::Exact { digits, scale } => {
                        i64::try_from(digits * ten(places - scale)).ok()
                    }
                    Number::Float(_) => Some(near as i64),
                }
            })
            .collect::<Option<Vec<_>>>()
            .map(|v| Data::Exact(v, places));
    }
    // The fewest places that all values have.
    'more: for places in 0..=9u8 {
        let unit = ten(places) as f64;
        let mut out = Vec::with_capacity(v.len());
        for x in v {
            let scaled = x * unit;
            if scaled.is_nan() || scaled.abs() >= 9e15 {
                return None;
            }
            let near = whole(scaled);
            if (scaled - near).abs() > near.abs() * 5e-15 {
                continue 'more;
            }
            out.push(near as i64);
        }
        return Some(Data::Exact(out, places));
    }
    None
}

fn parse_time(text: &str) -> Option<i64> {
    let day = i64::from(parse_day(text.get(..10)?)?) * 86_400;
    let rest = &text[10..];
    if rest.is_empty() {
        return Some(day);
    }
    let rest = rest.strip_prefix(['T', ' '])?;
    let mut parts = rest.split(':');
    let mut part = |most: i64| -> Option<i64> {
        let part = parts.next()?;
        let n = part.split('.').next()?;
        n.bytes().all(|b| b.is_ascii_digit()).then(|| n.parse().ok().filter(|n| *n < most))?
    };
    let (h, m) = (part(24)?, part(60)?);
    let s = part(60).unwrap_or(0);
    Some(day + h * 3600 + m * 60 + s)
}

pub(crate) struct Table {
    pub name: String,
    pub rows: usize,
    pub columns: Vec<(String, Kind, Arc<Col>)>,
    /// How many of them came with it. The rest is worked out from these.
    pub own: usize,
}

impl Table {
    pub fn new(data: TableData) -> Result<Table> {
        let rows = data.columns.first().map_or(0, |c| match &c.values {
            Values::Json(v) => v.len(),
            Values::Raw(raw) => raw.values.len(),
        });
        if rows >= NONE as usize {
            return fail(Code::NoData, format!("{} has too many rows.", data.name));
        }
        let mut columns: Vec<(String, Kind, Arc<Col>)> = Vec::with_capacity(data.columns.len());
        for column in data.columns {
            let what = format!("{}[{}]", data.name, column.name);
            if columns.iter().any(|(name, ..)| same_name(name, &column.name)) {
                return fail(
                    Code::TwiceNamed,
                    format!("{} has two fields named {}.", data.name, column.name),
                );
            }
            let places = match column.kind {
                Kind::Decimal => Some(column.places.unwrap_or(2)),
                _ => None,
            };
            if places.is_some_and(|p| p > 9) {
                return fail(Code::WrongType, format!("{what} has more than 9 decimals."));
            }
            let col = match column.values {
                Values::Json(values) => from_json(&values, column.kind, places),
                Values::Raw(raw) => from_raw(raw, column.kind, places),
            };
            let Some(col) = col else {
                let message = format!("{what} has values that are no {}.", kind_words(column.kind));
                return fail(Code::WrongType, message);
            };
            if col.len() != rows || (!col.blank.is_empty() && col.blank.len() != rows) {
                return fail(
                    Code::NoData,
                    format!("{what} has more or fewer rows than the others."),
                );
            }
            columns.push((column.name, column.kind, Arc::new(col)));
        }
        Ok(Table { name: data.name, rows, own: columns.len(), columns })
    }

    pub fn column(&self, name: &str) -> Option<usize> {
        self.columns.iter().position(|(own, ..)| same_name(own, name))
    }
}

/// Names are the same in upper and lower case.
pub(crate) fn same_name(a: &str, b: &str) -> bool {
    a == b
        || (a.len() == b.len() && a.eq_ignore_ascii_case(b))
        || a.to_lowercase() == b.to_lowercase()
}

pub(crate) fn kind_words(kind: Kind) -> &'static str {
    match kind {
        Kind::Number | Kind::Decimal => "numbers",
        Kind::Text => "text",
        Kind::Bool => "yes or no",
        Kind::Date => "dates",
        Kind::DateTime => "dates with a time",
    }
}

impl RawValues {
    fn len(&self) -> usize {
        match self {
            RawValues::F64(v) => v.len(),
            RawValues::I64(v) => v.len(),
            RawValues::I32(v) => v.len(),
            RawValues::Bool(v) => v.len(),
            RawValues::Text(v, _) => v.len(),
        }
    }
}

/// The years from 1 to 9999, as a date is written.
const FIRST_DAY: Day = -719_162;
const LAST_DAY: Day = 2_932_896;

/// `None` when a value lies outside. What stands in the place of a blank does not matter.
fn within<T: PartialOrd + Default + Copy>(
    mut v: Vec<T>,
    blank: &[bool],
    all: std::ops::RangeInclusive<T>,
) -> Option<Vec<T>> {
    for (x, _) in v.iter_mut().zip(blank).filter(|(_, blank)| **blank) {
        *x = T::default();
    }
    v.iter().all(|x| all.contains(x)).then_some(v)
}

fn floats(mut v: Vec<f64>, blank: Vec<bool>, places: Option<u8>) -> Col {
    let mut bad = Vec::new();
    for (i, x) in v.iter_mut().enumerate() {
        if blank.get(i).copied().unwrap_or(false) {
            *x = 0.0;
        } else if !x.is_finite() {
            bad.push((i as u32, Unworkable::BadValue));
            *x = 0.0;
        }
    }
    let data = decimals(&v, places).unwrap_or(Data::Float(v));
    Col { data, blank: tidy(blank), bad }
}

fn from_raw(raw: Raw, kind: Kind, places: Option<u8>) -> Option<Col> {
    let Raw { values, blank } = raw;
    let data = match (kind, values) {
        (Kind::Number | Kind::Decimal, RawValues::F64(v)) => return Some(floats(v, blank, places)),
        (Kind::Number, RawValues::I64(v)) => Data::Exact(v, 0),
        (Kind::Number, RawValues::I32(v)) => Data::Exact(v.into_iter().map(i64::from).collect(), 0),
        (Kind::Decimal, RawValues::I64(v)) => Data::Exact(v, places.filter(|p| *p <= 9)?),
        (Kind::Text, RawValues::Text(codes, words)) => {
            // Each text stands once, whatever the list that came in.
            let mut own = Words::default();
            let new: Vec<u32> = words.iter().map(|word| own.code(word)).collect();
            // Most lists have each text once, and then the numbers stay as they are.
            if !blank.contains(&true)
                && new.iter().enumerate().all(|(at, code)| at == *code as usize)
            {
                codes.iter().all(|code| (*code as usize) < new.len()).then_some(())?;
                return Some(Col {
                    data: Data::Text(codes, own.list),
                    blank: Vec::new(),
                    bad: Vec::new(),
                });
            }
            let mut out = Vec::with_capacity(codes.len());
            for (i, code) in codes.iter().enumerate() {
                let empty = blank.get(i).copied().unwrap_or(false);
                out.push(if empty { NONE } else { *new.get(*code as usize)? });
            }
            Data::Text(out, own.list)
        }
        (Kind::Bool, RawValues::Bool(v)) => Data::Bool(v),
        (Kind::Date, RawValues::I32(v)) => Data::Day(within(v, &blank, FIRST_DAY..=LAST_DAY)?),
        (Kind::DateTime, RawValues::I64(v)) => {
            let seconds = i64::from(FIRST_DAY) * 86_400..=i64::from(LAST_DAY) * 86_400 + 86_399;
            Data::Time(within(v, &blank, seconds)?)
        }
        _ => return None,
    };
    Some(Col { data, blank: tidy(blank), bad: Vec::new() })
}

fn from_json(values: &[serde_json::Value], kind: Kind, places: Option<u8>) -> Option<Col> {
    use serde_json::Value as Json;
    let mut bad = Vec::new();
    let mut blank = vec![false; values.len()];
    let mut rest = Vec::with_capacity(values.len());
    for (i, value) in values.iter().enumerate() {
        match value {
            Json::Null => blank[i] = true,
            Json::Object(o) if o.contains_key("error") => {
                bad.push((i as u32, Unworkable::BadValue));
            }
            _ => {}
        }
        rest.push(value);
    }
    let empty = |v: &Json| matches!(v, Json::Null | Json::Object(_));
    let mut col = match kind {
        Kind::Number | Kind::Decimal => {
            let v: Option<Vec<f64>> =
                rest.iter().map(|v| if empty(v) { Some(0.0) } else { v.as_f64() }).collect();
            floats(v?, blank, places)
        }
        Kind::Text => {
            let mut words = Words::default();
            let codes: Option<Vec<u32>> =
                rest.iter()
                    .map(|v| {
                        if empty(v) {
                            Some(NONE)
                        } else {
                            v.as_str().map(|t| words.code(&t.into()))
                        }
                    })
                    .collect();
            Col { data: Data::Text(codes?, words.list), blank: tidy(blank), bad: Vec::new() }
        }
        Kind::Bool => {
            let v: Option<Vec<bool>> =
                rest.iter().map(|v| if empty(v) { Some(false) } else { v.as_bool() }).collect();
            Col { data: Data::Bool(v?), blank: tidy(blank), bad: Vec::new() }
        }
        Kind::Date => {
            let day = |v: &&Json| if empty(v) { Some(0) } else { parse_day(v.as_str()?) };
            let v: Option<Vec<Day>> = rest.iter().map(day).collect();
            Col { data: Data::Day(v?), blank: tidy(blank), bad: Vec::new() }
        }
        Kind::DateTime => {
            let time = |v: &&Json| if empty(v) { Some(0) } else { parse_time(v.as_str()?) };
            let v: Option<Vec<i64>> = rest.iter().map(time).collect();
            Col { data: Data::Time(v?), blank: tidy(blank), bad: Vec::new() }
        }
    };
    col.bad.append(&mut bad);
    Some(col)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn numbers(values: &[f64], places: Option<u8>) -> Data {
        floats(values.to_vec(), Vec::new(), places).data
    }

    #[test]
    fn fractions_become_the_decimals_that_were_meant() {
        let Data::Exact(v, scale) = numbers(&[19.99, 0.1 + 0.2, 5.0], None) else { panic!() };
        assert_eq!((v, scale), (vec![1999, 30, 500], 2));
        assert!(matches!(numbers(&[1.0 / 3.0], None), Data::Float(_)));
        let Data::Exact(v, 2) = numbers(&[1.005, 1.0 / 3.0, -1.005, 2.675], Some(2)) else {
            panic!()
        };
        assert_eq!(v, [101, 33, -101, 268]);
    }

    #[test]
    fn times() {
        assert_eq!(parse_time("1970-01-02T01:02:03"), Some(86_400 + 3723));
        assert_eq!(parse_time("1970-01-01 01:02"), Some(3720));
        assert_eq!(parse_time("1970-01-01T25:00"), None);
    }
}
