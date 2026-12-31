//! Parquet files. Only the columns that are asked for are read, a few thousand values at a time.

use std::fs::File;
use std::ops::Range;
use std::path::Path;

use canvas_data::infer::{Kept, Typed};
use canvas_data::{Column, Datum, Reads};
use canvas_values::files::{DataType, SourceFile};
use canvas_values::{Date, ErrorCode};
use parquet::basic::{ConvertedType, LogicalType, TimeUnit, Type as Physical};
use parquet::column::page::PageReader;
use parquet::column::reader::{ColumnReader, ColumnReaderImpl, get_column_reader};
use parquet::data_type::{ByteArray, DataType as Stored};
use parquet::errors::ParquetError;
use parquet::file::reader::{FileReader, SerializedFileReader};
use parquet::file::statistics::Statistics;
use parquet::schema::types::{ColumnDescPtr, ColumnDescriptor};

use crate::beside::{side_by_side, threads};
use crate::parquet_words::words;
use crate::{Cell, Found, Part, Row, Unread, Wanted, places};

/// The values read from a column at a time.
const BATCH: usize = 8192;
/// The rows whose texts are looked at to find dates among them. The other types are the file's own.
pub const LOOKED_AT: u64 = 100_000;
/// The day Parquet counts from, 1970-01-01, as Excel counts days.
const EPOCH: f64 = 25_569.0;
/// Whole numbers beyond this are not all kept exactly.
const EXACT: f64 = 9_007_199_254_740_992.0;

fn bad(path: &str, error: impl std::fmt::Display) -> Unread {
    Unread::new(format!("{path} cannot be read as Parquet: {error}"))
}

/// How a column's stored values become ours.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Meaning {
    Number,
    Bool,
    Text,
    /// Days since 1970.
    Day,
    /// So many of these since 1970 make a day.
    Instant(f64),
    /// So many of these since midnight make a day.
    Time(f64),
    /// A whole number of parts, ten to the power of this to one.
    Decimal(i32),
    Uuid,
    /// Bytes that say nothing about themselves.
    Unknown,
}

fn meaning(column: &ColumnDescriptor) -> Meaning {
    let scale = column.type_scale().max(0);
    let per_day = |unit: &TimeUnit| match unit {
        TimeUnit::MILLIS => 86_400e3,
        TimeUnit::MICROS => 86_400e6,
        TimeUnit::NANOS => 86_400e9,
    };
    match column.logical_type_ref() {
        Some(LogicalType::Decimal(decimal)) => return Meaning::Decimal(decimal.scale),
        Some(LogicalType::Date) => return Meaning::Day,
        Some(LogicalType::Timestamp(at)) => return Meaning::Instant(per_day(&at.unit)),
        Some(LogicalType::Time(at)) => return Meaning::Time(per_day(&at.unit)),
        Some(LogicalType::Uuid) => return Meaning::Uuid,
        Some(LogicalType::String | LogicalType::Enum | LogicalType::Json) => return Meaning::Text,
        _ => {}
    }
    match (column.converted_type(), column.physical_type()) {
        (ConvertedType::DECIMAL, _) => Meaning::Decimal(scale),
        (ConvertedType::DATE, _) => Meaning::Day,
        (ConvertedType::TIMESTAMP_MILLIS, _) => Meaning::Instant(86_400e3),
        (ConvertedType::TIMESTAMP_MICROS, _) => Meaning::Instant(86_400e6),
        (ConvertedType::TIME_MILLIS, _) => Meaning::Time(86_400e3),
        (ConvertedType::TIME_MICROS, _) => Meaning::Time(86_400e6),
        (ConvertedType::UTF8 | ConvertedType::ENUM | ConvertedType::JSON, _) => Meaning::Text,
        (_, Physical::BOOLEAN) => Meaning::Bool,
        (_, Physical::INT96) => Meaning::Instant(86_400e3),
        (_, Physical::INT32 | Physical::INT64 | Physical::FLOAT | Physical::DOUBLE) => {
            Meaning::Number
        }
        // Older writers leave out that their bytes are text.
        (_, Physical::BYTE_ARRAY) => Meaning::Text,
        (_, Physical::FIXED_LEN_BYTE_ARRAY) => Meaning::Unknown,
    }
}

/// A value held until its row is put together.
enum Held {
    Blank,
    Number(f64),
    /// A whole number that a number cannot hold exactly.
    Long(String),
    Date(f64),
    Bool(bool),
    Text(ByteArray),
    Made(String),
    Bad,
}

impl Held {
    fn kept(&self) -> Kept<'_> {
        match self {
            Self::Blank => Kept::Blank,
            Self::Number(n) => Kept::Number(*n),
            Self::Date(n) => Kept::Date(*n),
            Self::Bool(b) => Kept::Bool(*b),
            Self::Text(bytes) => {
                std::str::from_utf8(bytes.data()).map_or(Kept::Error(ErrorCode::Value), Kept::Text)
            }
            Self::Long(text) | Self::Made(text) => Kept::Text(text),
            Self::Bad => Kept::Error(ErrorCode::Num),
        }
    }
}

fn whole(n: i64, unsigned: bool) -> Held {
    let shown = if unsigned { (n as u64).to_string() } else { n.to_string() };
    let value = if unsigned { n as u64 as f64 } else { n as f64 };
    if value.abs() >= EXACT { Held::Long(shown) } else { Held::Number(value) }
}

/// A date or an instant to the nearest second below, which is what a cell shows.
fn instant(days: f64) -> Held {
    let seconds = (days * 86_400.0 + 1e-6).floor();
    let (day, rest) = (seconds.div_euclid(86_400.0), seconds.rem_euclid(86_400.0));
    let date = Date::from_serial(day + EPOCH);
    let date = date.and_then(|d| if rest == 0.0 { Some(d) } else { d.at(rest as u32) });
    date.map_or(Held::Bad, |d| Held::Date(d.serial()))
}

fn from_whole(n: i64, meaning: Meaning, unsigned: bool) -> Held {
    match meaning {
        // Most days are from 1970 on, and before the year 10000.
        Meaning::Day if (0..2_932_896).contains(&n) => Held::Date(n as f64 + EPOCH),
        Meaning::Day => instant(n as f64),
        // Whole seconds first, so a nanosecond count does not lose its seconds.
        Meaning::Instant(per_day) => {
            let per_second = (per_day / 86_400.0) as i64;
            instant(n.div_euclid(per_second) as f64 / 86_400.0)
        }
        Meaning::Time(per_day) => Held::Number(n as f64 / per_day),
        Meaning::Decimal(scale) => decimal(i128::from(n), scale),
        _ => whole(n, unsigned),
    }
}

/// The number nearest to a decimal: read from its digits, so 0.1 is what typing 0.1 gives. A whole
/// number too long for that keeps its digits, since it may be an id.
fn decimal(n: i128, scale: i32) -> Held {
    let one = u32::try_from(scale).ok().and_then(|scale| 10i128.checked_pow(scale));
    if let Some(whole) = one.filter(|one| n % one == 0).map(|one| n / one)
        && whole.unsigned_abs() as f64 >= EXACT
    {
        return Held::Long(whole.to_string());
    }
    format!("{n}e-{scale}").parse().map_or(Held::Bad, Held::Number)
}

/// A whole number stored as its bytes, the highest first.
fn big_endian(bytes: &[u8]) -> Option<i128> {
    if bytes.is_empty() || bytes.len() > 16 {
        return None;
    }
    let start = if bytes[0] & 0x80 == 0 { 0 } else { -1 };
    Some(bytes.iter().fold(start, |n: i128, b| (n << 8) | i128::from(*b)))
}

fn from_bytes(bytes: ByteArray, meaning: Meaning) -> Held {
    match meaning {
        Meaning::Text => Held::Text(bytes),
        Meaning::Decimal(scale) => {
            big_endian(bytes.data()).map_or(Held::Bad, |n| decimal(n, scale))
        }
        Meaning::Uuid if bytes.data().len() == 16 => {
            let hex: String = bytes.data().iter().map(|b| format!("{b:02x}")).collect();
            let parts = [&hex[..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..]];
            Held::Made(parts.join("-"))
        }
        _ => Held::Bad,
    }
}

/// One column of one row group.
struct Reading {
    reader: ColumnReader,
    meaning: Meaning,
    unsigned: bool,
    most: i16,
    levels: Vec<i16>,
}

/// Hands on the next values, at most as many as a batch holds, and says how many there were.
fn pull<T: Stored>(
    reader: &mut ColumnReaderImpl<T>,
    most: i16,
    levels: &mut Vec<i16>,
    take: &mut impl FnMut(Held),
    each: impl Fn(T::T) -> Held,
) -> Result<usize, ParquetError> {
    let mut count = 0;
    let mut values: Vec<T::T> = Vec::with_capacity(BATCH);
    while count < BATCH {
        levels.clear();
        values.clear();
        let (records, ..) = reader.read_records(
            BATCH - count,
            (most > 0).then_some(&mut *levels),
            None,
            &mut values,
        )?;
        if records == 0 {
            break;
        }
        let mut found = values.drain(..).map(&each);
        if most == 0 {
            count += found.len();
            found.for_each(&mut *take);
        } else {
            count += levels.len();
            for level in &*levels {
                take(if *level == most { found.next().unwrap_or(Held::Bad) } else { Held::Blank });
            }
        }
    }
    Ok(count)
}

impl Reading {
    fn new(column: &ColumnDescPtr, pages: Box<dyn PageReader>) -> Self {
        let unsigned = matches!(
            column.logical_type_ref(),
            Some(LogicalType::Integer(integer)) if !integer.is_signed
        ) || matches!(
            column.converted_type(),
            ConvertedType::UINT_8
                | ConvertedType::UINT_16
                | ConvertedType::UINT_32
                | ConvertedType::UINT_64
        );
        Self {
            meaning: meaning(column),
            unsigned,
            most: column.max_def_level(),
            levels: Vec::new(),
            reader: get_column_reader(column.clone(), pages),
        }
    }

    /// Reads the next values, as many as a batch holds.
    fn next(&mut self, take: &mut impl FnMut(Held)) -> Result<usize, ParquetError> {
        let Self { reader, meaning, unsigned, most, levels } = self;
        let (meaning, unsigned, most) = (*meaning, *unsigned, *most);
        let float = |n: f64| if n.is_finite() { Held::Number(n) } else { Held::Bad };
        match reader {
            ColumnReader::BoolColumnReader(r) => pull(r, most, levels, take, Held::Bool),
            ColumnReader::Int32ColumnReader(r) => pull(r, most, levels, take, |n| {
                let n = if unsigned { i64::from(n as u32) } else { i64::from(n) };
                from_whole(n, meaning, false)
            }),
            ColumnReader::Int64ColumnReader(r) => {
                pull(r, most, levels, take, |n| from_whole(n, meaning, unsigned))
            }
            ColumnReader::Int96ColumnReader(r) => {
                pull(r, most, levels, take, |n| from_whole(n.to_millis(), meaning, false))
            }
            // By its shortest digits, so 0.1 does not become 0.10000000149.
            ColumnReader::FloatColumnReader(r) => {
                pull(r, most, levels, take, |n| float(n.to_string().parse().unwrap_or(f64::NAN)))
            }
            ColumnReader::DoubleColumnReader(r) => pull(r, most, levels, take, float),
            ColumnReader::ByteArrayColumnReader(r) => {
                pull(r, most, levels, take, |b| from_bytes(b, meaning))
            }
            ColumnReader::FixedLenByteArrayColumnReader(r) => {
                pull(r, most, levels, take, |b| from_bytes(b.into(), meaning))
            }
        }
    }
}

fn open(file: &Path, path: &str) -> Result<SerializedFileReader<File>, Unread> {
    let raw = File::open(file).map_err(|e| Unread::gone(format!("{path} ({e})")))?;
    SerializedFileReader::new(raw).map_err(|e| bad(path, e))
}

/// The columns that hold one value a row, by their place in the file. Lists and records do not fit in
/// a cell.
fn flat(reader: &SerializedFileReader<File>) -> (Vec<(usize, String)>, Vec<String>) {
    let schema = reader.metadata().file_metadata().schema_descr();
    let mut nested = Vec::new();
    let mut out = Vec::new();
    for (i, column) in schema.columns().iter().enumerate() {
        let single = column.max_rep_level() == 0 && column.path().parts().len() == 1;
        let name = column.path().parts()[0].clone();
        if single && meaning(column) != Meaning::Unknown {
            out.push((i, name));
        } else if !nested.contains(&name) {
            nested.push(name);
        }
    }
    (out, nested)
}

/// A column has to have as many values as the file says.
fn whole_batch(count: usize, wanted: usize) -> Result<(), ParquetError> {
    let message = "a column has fewer values than the file says it has";
    if count == wanted { Ok(()) } else { Err(ParquetError::General(message.into())) }
}

/// Goes through the rows of some columns until `row` says no.
fn rows(
    reader: &SerializedFileReader<File>,
    columns: &[usize],
    mut row: impl FnMut(u64, &[Vec<Held>], usize) -> bool,
) -> Result<(), ParquetError> {
    let schema = reader.metadata().file_metadata().schema_descr();
    let mut at = 0;
    for group in 0..reader.num_row_groups() {
        let group = reader.get_row_group(group)?;
        let mut left = group.metadata().num_rows().max(0) as usize;
        let open =
            |i: &usize| Ok(Reading::new(&schema.column(*i), group.get_column_page_reader(*i)?));
        let mut readings =
            columns.iter().map(open).collect::<Result<Vec<Reading>, ParquetError>>()?;
        let mut held: Vec<Vec<Held>> = columns.iter().map(|_| Vec::new()).collect();
        while left > 0 {
            let batch = left.min(BATCH);
            for (reading, held) in readings.iter_mut().zip(&mut held) {
                held.clear();
                whole_batch(reading.next(&mut |value| held.push(value))?, batch)?;
            }
            for i in 0..batch {
                at += 1;
                if !row(at, &held, i) {
                    return Ok(());
                }
            }
            left -= batch;
        }
    }
    Ok(())
}

pub fn discover(file: &Path, source: &SourceFile, empty: &[String]) -> Result<Found, Unread> {
    let reader = open(file, &source.path)?;
    let (columns, nested) = flat(&reader);
    let meta = reader.metadata();
    let schema = meta.file_metadata().schema_descr();
    let places: Vec<usize> = columns.iter().map(|(i, _)| *i).collect();
    let mut seen = vec![Typed::default(); places.len()];
    rows(&reader, &places, |at, held, i| {
        for (column, held) in seen.iter_mut().zip(held) {
            column.see(held[i].kept(), empty);
        }
        at < LOOKED_AT
    })
    .map_err(|e| bad(&source.path, e))?;
    let count = meta.file_metadata().num_rows().max(0) as u64;
    let found = columns.into_iter().zip(seen).map(|((i, name), seen)| {
        let mut column: Column = seen.finish();
        // The file knows its types, also where the rows that were looked at are all empty.
        let kind = match meaning(&schema.column(i)) {
            Meaning::Number | Meaning::Decimal(_) | Meaning::Time(_) => Some(DataType::Number),
            Meaning::Bool => Some(DataType::Boolean),
            Meaning::Day | Meaning::Instant(_) => Some(DataType::Date),
            _ => None,
        };
        if let Some(kind) = kind.filter(|_| column.values == 0 || column.doubt.is_none()) {
            column.kind = kind;
        }
        if column.kind == DataType::Number
            && meaning(&schema.column(i)) == Meaning::Number
            && let Some(long) = longest(&reader, i)
        {
            column.kind = DataType::Text;
            column.doubt = Some(canvas_data::infer::too_long(&long));
        }
        (name, column)
    });
    let mut notes = Vec::new();
    if !nested.is_empty() {
        notes.push(format!(
            "Left out, because a cell cannot hold what is in them: {}.",
            nested.join(", ")
        ));
    }
    Ok(Found { source: source.clone(), columns: found.collect(), rows: count, notes })
}

/// What the file says under `key` in the words that its writer added to it.
pub fn says(file: &Path, path: &str, key: &str) -> Result<Option<String>, Unread> {
    let reader = open(file, path)?;
    let words = reader.metadata().file_metadata().key_value_metadata();
    let own = words.into_iter().flatten().find(|one| one.key == key);
    Ok(own.and_then(|one| one.value.clone()))
}

/// How many rows the file says it has, once its parts agree.
pub fn count(file: &Path, path: &str) -> Result<u64, Unread> {
    let reader = open(file, path)?;
    let meta = reader.metadata();
    let groups = meta.row_groups().iter().try_fold(0i64, |sum, g| sum.checked_add(g.num_rows()));
    let count = meta.file_metadata().num_rows();
    let count = Some(count).filter(|count| groups == Some(*count));
    let count = count.and_then(|count| u64::try_from(count).ok());
    count.ok_or_else(|| bad(path, "its numbers of rows do not add up"))
}

/// The largest whole number a column holds, when it is too long to be kept exactly. The rows that were
/// looked at can all come before it.
fn longest(reader: &SerializedFileReader<File>, column: usize) -> Option<String> {
    let groups = reader.metadata().row_groups().iter();
    let ends = groups.filter_map(|group| match group.column(column).statistics()? {
        Statistics::Int64(found) => Some([*found.min_opt()?, *found.max_opt()?]),
        _ => None,
    });
    let long = ends.flatten().find(|n| n.unsigned_abs() as f64 >= EXACT)?;
    Some(long.to_string())
}

pub fn scan(file: &Path, from: &Reads, columns: &mut [Wanted], row: Row) -> Result<(), Unread> {
    let path = &from.source.path;
    let reader = open(file, path)?;
    let (all, _) = flat(&reader);
    let headers = all.iter().map(|(_, name)| name.clone()).collect();
    let places: Vec<usize> =
        places(path, headers, columns)?.into_iter().map(|place| all[place].0).collect();
    let mut spare = vec![String::new(); columns.len()];
    rows(&reader, &places, |at, held, i| {
        let each = columns.iter_mut().zip(held).zip(&mut spare);
        let values: Vec<Datum> =
            each.map(|((column, held), spare)| value(column, at, &held[i], from, spare)).collect();
        row(&values)
    })
    .map_err(|e| bad(path, e))
}

fn value<'a>(
    column: &mut Wanted,
    at: u64,
    held: &'a Held,
    from: &Reads,
    spare: &'a mut String,
) -> Datum<'a> {
    match (held, column.reading.kind) {
        // A sum may take in a long number to the nearest one.
        (Held::Long(text), DataType::Number) => {
            column.remark(|| {
                format!("`{text}` is too long to be kept exactly; choose text if it is a code")
            });
            text.parse().map_or(Datum::Error(ErrorCode::Num), Datum::Number)
        }
        (held, _) => column.typed(at, held.kept(), &from.empty, spare),
    }
}

/// The same in parts side by side, see `scan_parts` in `delimited.rs`.
pub fn scan_parts<T: Send>(
    file: &Path,
    from: &Reads,
    columns: &[Wanted],
    least: u64,
    start: &(impl Fn() -> T + Sync),
    cell: &(impl Fn(&mut T, usize, Cell) -> u32 + Sync),
) -> Option<Vec<Part<T>>> {
    let path = &from.source.path;
    let reader = open(file, path).ok()?;
    let (all, _) = flat(&reader);
    let headers = all.iter().map(|(_, name)| name.clone()).collect();
    let places = places(path, headers, columns).ok()?;
    let places: Vec<usize> = places.into_iter().map(|place| all[place].0).collect();
    let sizes = reader.metadata().row_groups().iter().map(|group| group.total_byte_size().max(0));
    let sizes: Vec<u64> = sizes.map(i64::unsigned_abs).collect();
    let step = (sizes.iter().sum::<u64>() / (4 * threads() as u64)).max(least);
    let mut parts: Vec<Range<usize>> = Vec::new();
    let mut size = 0;
    for (group, own) in sizes.iter().enumerate() {
        match parts.last_mut().filter(|_| size < step) {
            Some(part) => part.end = group + 1,
            None => {
                parts.push(group..group + 1);
                size = 0;
            }
        }
        size += own;
    }
    if parts.len() < 2 {
        return None;
    }
    side_by_side(&parts, |groups| {
        // Each has the file open for itself, since a file has one place where it is read.
        let reader = open(file, path).ok()?;
        let schema = reader.metadata().file_metadata().schema_descr();
        let (mut made, mut columns) = (start(), columns.to_vec());
        let (mut spare, mut rows) = (String::new(), 0);
        for group in groups.clone() {
            let group = reader.get_row_group(group).ok()?;
            let count = group.metadata().num_rows().max(0) as u64;
            // One column after the other, which goes faster than row by row.
            for (i, (place, column)) in places.iter().zip(&mut columns).enumerate() {
                let about = schema.column(*place);
                let mut pages = group.get_column_page_reader(*place).ok()?;
                let mut at = rows;
                // Gives the number of a text, and with that number it can come again.
                let mut take = |held: Result<Held, u32>| {
                    at += 1;
                    let held = match held {
                        Ok(held) => held,
                        Err(again) => return Some(cell(&mut made, i, Cell::Again(again))),
                    };
                    let value = value(column, at, &held, from, &mut spare);
                    let is_text = matches!(value, Datum::Text(_));
                    let given = cell(&mut made, i, Cell::Value(value));
                    is_text.then_some(given)
                };
                if about.physical_type() == Physical::BYTE_ARRAY && meaning(&about) == Meaning::Text
                {
                    // What was given for each text of the list.
                    let mut given: Vec<Option<u32>> = Vec::new();
                    let rest = words(pages, about.max_def_level() > 0, |list, word| {
                        let Some(word) = word else {
                            take(Ok(Held::Blank));
                            return;
                        };
                        given.resize(list.len(), None);
                        let one =
                            given[word].map_or_else(|| Ok(Held::Text(list[word].clone())), Err);
                        given[word] = take(one);
                    })?;
                    pages = Box::new(rest);
                }
                let mut reading = Reading::new(&about, pages);
                while reading.next(&mut |held| _ = take(Ok(held))).ok()? > 0 {}
                if at != rows + count {
                    return None;
                }
            }
            rows += count;
        }
        Some(Part { made, columns, rows })
    })
}
