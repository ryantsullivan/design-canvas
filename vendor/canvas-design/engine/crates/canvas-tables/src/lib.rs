//! Data files as tables for the metrics engine. [`read`] takes a file and what its columns hold, as
//! [`canvas_source::discover`] found it or a person settled it, and gives a [`TableData`].
//!
//! - A number is first rounded to 15 digits, as a sheet shows it. The engine then keeps a column of decimals
//!   exactly, so money adds up to the cent.
//! - A value that does not fit its column is an error in its place, so what is added up from it is an error too.
//!   The notes say which value it was.
//! - A column of dates in which one has a time becomes a column of times.
//!
//! It is a crate of its own so that a canvas can read files without the metrics engine.

use std::path::Path;
use std::sync::{Arc, Mutex};

use canvas_data::memo::Texts;
use canvas_data::{Datum, Reads};
use canvas_metrics::{
    ColumnData, ColumnLine, First, Holds, Kind, Raw, RawValues, TableData, Values,
};
use canvas_source::beside;
use canvas_source::{Cell, Found, Unread, discover_and_scan, scan_parts};
use canvas_values::files::{DataColumn, DataType, DateOrder, SourceFile};
use canvas_values::{Date, ErrorCode};

/// A file as a table, and what a person should know about it.
#[derive(Clone, Debug)]
pub struct Loaded {
    pub table: TableData,
    pub notes: Vec<String>,
}

/// How to read a file after what somebody said about its columns.
#[derive(Clone, Debug)]
pub struct Settled {
    pub reads: Reads,
    /// What nobody has settled yet, by the names of the columns. They are text until somebody does.
    pub doubts: Vec<(String, String)>,
    /// Lines of the model that are about no column of the file.
    pub notes: Vec<String>,
}

/// Puts the `column` lines of a model in the place of what the file seemed to hold. `table` is the name that the model
/// gives to the file.
pub fn settle(found: &Found, table: &str, lines: &[ColumnLine]) -> Settled {
    let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
    let mut reads = found.reads(&[]);
    let mut settled = Vec::new();
    let mut notes = Vec::new();
    for line in lines.iter().filter(|line| same(&line.field.table, table)) {
        let own = reads.columns.iter_mut().find(|c| same(&c.name, &line.field.field));
        let Some(column) = own else {
            notes.push(format!(
                "The model says what {} holds, and there is no such column.",
                line.field
            ));
            continue;
        };
        column.kind = match line.is {
            Holds::Number => DataType::Number,
            Holds::Text => DataType::Text,
            Holds::Date => DataType::Date,
            Holds::Bool => DataType::Boolean,
        };
        // Without a word about it, the order that the file showed by itself still counts.
        column.order = match line.first {
            Some(First::Day) => Some(DateOrder::Dmy),
            Some(First::Month) => Some(DateOrder::Mdy),
            None => column.order,
        };
        column.decimal = line.comma.then_some(',');
        column.empty.clone_from(&line.empty);
        settled.push(column.name.clone());
    }
    let open = found.columns.iter().filter(|(name, _)| !settled.contains(name));
    let doubts = open.filter_map(|(name, column)| Some((name.clone(), column.doubt.clone()?)));
    Settled { doubts: doubts.collect(), reads, notes }
}

/// Reads all the columns that `from` names. To read fewer, leave them out there.
pub fn read(root: &Path, from: &Reads, name: &str) -> Result<Loaded, Unread> {
    let wanted: Vec<String> = from.columns.iter().map(|c| c.name.clone()).collect();
    let (parts, notes) =
        scan_parts(root, from, &wanted, || Building::new(name, &from.columns), Building::take)?;
    Ok(Loaded { table: joined(name, parts), notes })
}

/// A table that was read before it was certain what its columns hold.
pub struct Ahead {
    reads: Reads,
    loaded: Loaded,
}

impl Ahead {
    /// The table, when `from` is what it was read by.
    pub fn when(self, from: &Reads) -> Option<Loaded> {
        (self.reads == *from).then_some(self.loaded)
    }
}

/// The same as `discover` of `canvas-source`. A large CSV or TSV file is read as a table in the same go, by what `settle`
/// makes of the first rows of its parts.
pub fn discover(
    root: &Path,
    source: &SourceFile,
    name: &str,
    settle: impl Fn(&Found) -> Settled,
) -> Result<(Found, Option<Ahead>), Unread> {
    let start = |from: &Reads| Building::new(name, &from.columns);
    let settle = |found: &Found| settle(found).reads;
    let Some(all) = discover_and_scan(root, source, &[], settle, start, Building::take) else {
        return Ok((canvas_source::discover(root, source, &[])?, None));
    };
    let (parts, notes) = all.parts;
    let loaded = Loaded { table: joined(name, parts), notes };
    Ok((all.found, Some(Ahead { reads: all.reads, loaded })))
}

/// A table that grows row by row, for whoever has the rows from somewhere else, such as a sheet.
pub struct Building {
    name: String,
    columns: Vec<Growing>,
}

struct Growing {
    name: String,
    cells: Cells,
    blank: Vec<bool>,
    /// The rows with an error, in order.
    bad: Vec<(usize, ErrorCode)>,
}

enum Cells {
    Numbers(Vec<f64>),
    Texts {
        codes: Vec<u32>,
        words: Vec<Arc<str>>,
        known: Texts<Arc<str>, u32>,
    },
    Bools(Vec<bool>),
    /// Days since 1970, and once one has a time the seconds of each after midnight.
    Dates {
        days: Vec<i32>,
        seconds: Vec<u32>,
    },
}

impl Building {
    pub fn new(name: &str, columns: &[DataColumn]) -> Self {
        let growing = |column: &DataColumn| Growing {
            name: column.name.clone(),
            cells: match column.kind {
                DataType::Number => Cells::Numbers(Vec::new()),
                DataType::Text => {
                    Cells::Texts { codes: Vec::new(), words: Vec::new(), known: Texts::default() }
                }
                DataType::Boolean => Cells::Bools(Vec::new()),
                DataType::Date => Cells::Dates { days: Vec::new(), seconds: Vec::new() },
            },
            blank: Vec::new(),
            bad: Vec::new(),
        };
        Self { name: name.to_string(), columns: columns.iter().map(growing).collect() }
    }

    /// Takes the values of a row, in the order of the columns.
    pub fn row(&mut self, values: &[Datum]) {
        assert_eq!(values.len(), self.columns.len(), "a row has a value for each column");
        for (column, value) in self.columns.iter_mut().zip(values) {
            column.push(value);
        }
    }

    fn take(&mut self, column: usize, value: Cell) -> u32 {
        match value {
            Cell::Value(value) => self.columns[column].give(&value),
            Cell::Again(text) => self.columns[column].again(text),
        }
    }

    pub fn finish(self) -> TableData {
        let columns = self.columns.into_iter().map(Growing::finish).collect();
        TableData { name: self.name, columns }
    }
}

/// The table whose rows are in these parts, one after the other.
fn joined(name: &str, parts: Vec<Building>) -> TableData {
    let mut parts: Vec<_> = parts.into_iter().map(|part| part.columns.into_iter()).collect();
    let columns = std::iter::from_fn(|| parts.iter_mut().map(Iterator::next).collect());
    let columns: Vec<_> = columns.map(Mutex::new).collect();
    let join = |parts: &Mutex<Vec<Growing>>| {
        let parts = std::mem::take(&mut *parts.lock().ok()?);
        Growing::joined(parts).map(Growing::finish)
    };
    let columns = beside::side_by_side(&columns, join).unwrap_or_default();
    TableData { name: name.to_string(), columns }
}

impl Growing {
    fn joined(parts: Vec<Growing>) -> Option<Growing> {
        let rows: usize = parts.iter().map(|part| part.blank.len()).sum();
        let mut parts = parts.into_iter();
        let mut all = parts.next()?;
        all.make_room(rows);
        parts.for_each(|part| all.follow(part));
        Some(all)
    }

    fn make_room(&mut self, rows: usize) {
        let more = rows - self.blank.len();
        self.blank.reserve_exact(more);
        match &mut self.cells {
            Cells::Numbers(all) => all.reserve_exact(more),
            Cells::Texts { codes, .. } => codes.reserve_exact(more),
            Cells::Bools(all) => all.reserve_exact(more),
            Cells::Dates { days, .. } => days.reserve_exact(more),
        }
    }

    /// Takes in the rows after these. The texts get their numbers in the order in which they come, as if read in one go.
    fn follow(&mut self, next: Growing) {
        let rows = self.blank.len();
        self.blank.extend(next.blank);
        self.bad.extend(next.bad.into_iter().map(|(row, error)| (rows + row, error)));
        match (&mut self.cells, next.cells) {
            (Cells::Numbers(all), Cells::Numbers(next)) => all.extend(next),
            (Cells::Bools(all), Cells::Bools(next)) => all.extend(next),
            (Cells::Dates { days, seconds }, Cells::Dates { days: next, seconds: times }) => {
                if !seconds.is_empty() || !times.is_empty() {
                    seconds.resize(days.len(), 0);
                    seconds.extend(times);
                    seconds.resize(days.len() + next.len(), 0);
                }
                days.extend(next);
            }
            (
                Cells::Texts { codes, words, known },
                Cells::Texts { codes: next, words: own, .. },
            ) => {
                let new: Vec<u32> =
                    own.into_iter().map(|word| code_of(words, known, word)).collect();
                codes.extend(
                    next.iter().map(|code| new.get(*code as usize).copied().unwrap_or(*code)),
                );
            }
            _ => unreachable!("the parts of a file have the same columns"),
        }
    }

    /// Takes a text that came before, by its number.
    fn again(&mut self, code: u32) -> u32 {
        if let Cells::Texts { codes, .. } = &mut self.cells {
            codes.push(code);
            self.blank.push(false);
        }
        code
    }

    /// Takes a value, and gives the number of a text.
    fn give(&mut self, value: &Datum) -> u32 {
        self.push(value);
        match &self.cells {
            Cells::Texts { codes, .. } => codes.last().copied().unwrap_or(u32::MAX),
            _ => u32::MAX,
        }
    }

    fn push(&mut self, value: &Datum) {
        let mut wrong = match value {
            Datum::Error(error) => Some(*error),
            _ => None,
        };
        match &mut self.cells {
            Cells::Numbers(numbers) => numbers.push(match value {
                Datum::Number(n) if n.is_finite() => fifteen(*n),
                Datum::Blank | Datum::Error(_) => 0.0,
                _ => {
                    wrong = Some(ErrorCode::Value);
                    0.0
                }
            }),
            Cells::Texts { codes, words, known } => codes.push(match value {
                Datum::Text(text) => match known.get(*text) {
                    Some(code) => *code,
                    None => code_of(words, known, Arc::from(*text)),
                },
                Datum::Blank | Datum::Error(_) => u32::MAX,
                _ => {
                    wrong = Some(ErrorCode::Value);
                    u32::MAX
                }
            }),
            Cells::Bools(bools) => bools.push(match value {
                Datum::Bool(b) => *b,
                Datum::Blank | Datum::Error(_) => false,
                _ => {
                    wrong = Some(ErrorCode::Value);
                    false
                }
            }),
            Cells::Dates { days, seconds } => {
                let mut time = None;
                days.push(match value {
                    Datum::Number(n) => match day_of(*n) {
                        Some(day) => day,
                        None => match Date::from_serial(*n) {
                            Some(date) => {
                                let serial = date.serial();
                                let own = ((serial - serial.floor()) * 86_400.0).round();
                                time = date.has_time().then_some(own as u32);
                                (serial.floor() - EPOCH) as i32
                            }
                            None => {
                                wrong = Some(ErrorCode::Num);
                                0
                            }
                        },
                    },
                    Datum::Blank | Datum::Error(_) => 0,
                    _ => {
                        wrong = Some(ErrorCode::Value);
                        0
                    }
                });
                if time.is_some() || !seconds.is_empty() {
                    seconds.resize(days.len() - 1, 0);
                    seconds.push(time.unwrap_or(0));
                }
            }
        }
        if let Some(error) = wrong {
            self.bad.push((self.blank.len(), error));
        }
        self.blank.push(matches!(value, Datum::Blank));
    }

    fn finish(self) -> ColumnData {
        let Self { name, cells, blank, bad } = self;
        let (kind, values) = match cells {
            Cells::Numbers(mut numbers) => {
                // How the engine is told of an error among numbers.
                bad.iter().for_each(|(row, _)| numbers[*row] = f64::NAN);
                let values = Values::Raw(Raw { values: RawValues::F64(numbers), blank });
                return ColumnData { name, kind: Kind::Number, places: None, values };
            }
            Cells::Texts { codes, words, .. } => (Kind::Text, RawValues::Text(codes, words)),
            Cells::Bools(bools) => (Kind::Bool, RawValues::Bool(bools)),
            Cells::Dates { days, seconds } if !seconds.is_empty() => {
                let each = days.iter().zip(&seconds);
                let since = each.map(|(day, own)| i64::from(*day) * 86_400 + i64::from(*own));
                (Kind::DateTime, RawValues::I64(since.collect()))
            }
            Cells::Dates { days, .. } => (Kind::Date, RawValues::I32(days)),
        };
        if bad.is_empty() {
            let values = Values::Raw(Raw { values, blank });
            return ColumnData { name, kind, places: None, values };
        }
        // Only the other way to hand over a column has errors for these.
        let mut json = json(&values, &blank);
        for (row, error) in bad {
            json[row] = serde_json::json!({ "error": error.as_str() });
        }
        ColumnData { name, kind, places: None, values: Values::Json(json) }
    }
}

/// The number of a text, a new one when it has none.
fn code_of(words: &mut Vec<Arc<str>>, known: &mut Texts<Arc<str>, u32>, word: Arc<str>) -> u32 {
    *known.entry(word).or_insert_with_key(|word| {
        words.push(word.clone());
        words.len() as u32 - 1
    })
}

/// The day that the engine counts from, 1970-01-01, as a sheet counts days.
const EPOCH: f64 = 25_569.0;

/// The day since 1970 of a date without a time, as nearly all are. Nothing for any other number.
fn day_of(serial: f64) -> Option<i32> {
    let day = serial as i32;
    // From 1900-03-01 to 9999-12-31, as `Date` has them.
    ((61..=2_958_465).contains(&day) && f64::from(day) == serial).then(|| day - EPOCH as i32)
}

/// A number as a sheet shows it, with 15 digits at most, so that 0.1 + 0.2 is 0.3.
fn fifteen(n: f64) -> f64 {
    // Most numbers have few decimals. When whole digits divided by ten to a power give the very same number,
    // it is what those digits stand for already.
    for unit in [1.0, 100.0, 10_000.0] {
        let digits = n * unit;
        // The nearest whole number, or one beside it at a half. Then the two differ and it goes on.
        let digits = (digits + 0.5_f64.copysign(digits)) as i64 as f64;
        if digits.abs() < 1e15 && digits / unit == n {
            return n;
        }
    }
    format!("{n:.14e}").parse().unwrap_or(n)
}

/// Values as the engine takes them in JSON.
fn json(values: &RawValues, blank: &[bool]) -> Vec<serde_json::Value> {
    let written = |days: f64| Date::from_serial(days + EPOCH).map(|date| date.to_string());
    let one = |row: usize| match values {
        RawValues::Text(codes, words) => words.get(codes[row] as usize).map(|t| t.as_ref()).into(),
        RawValues::Bool(bools) => bools[row].into(),
        RawValues::I32(days) => written(days[row].into()).into(),
        RawValues::I64(seconds) => written(seconds[row] as f64 / 86_400.0).into(),
        RawValues::F64(numbers) => numbers[row].into(),
    };
    let each = blank.iter().enumerate();
    each.map(|(row, blank)| if *blank { serde_json::Value::Null } else { one(row) }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_have_fifteen_digits() {
        assert_eq!(fifteen(0.1 + 0.2), 0.3);
        assert_eq!(fifteen(-1.1 * 1.1), -1.21);
        assert_eq!(fifteen(1.0 / 3.0), 0.333_333_333_333_333);
        assert_eq!(fifteen(123_456_789_012_345_678.0), 123_456_789_012_346_000.0);
        for same in [0.0, 19.99, -7.0, 1e-9, 0.125, 1e300, 999_999_999_999_999.0] {
            assert_eq!(fifteen(same), same);
        }
    }
}
