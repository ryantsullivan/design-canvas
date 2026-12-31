//! The data files a workbook links to. A file is read from start to end, one row at a time, and only
//! the columns that are asked for, so its size does not matter.
//!
//! A value that does not fit its column's type is an error in its place, and a file that cannot be
//! read as it was described gives no rows at all. Nothing is skipped without a word.

pub mod beside;
mod delimited;
mod excel;
mod json;
mod parquet_file;
mod parquet_words;

use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use canvas_data::grid::distinct;
use canvas_data::infer::Kept;
use canvas_data::memo::Memo;
use canvas_data::pivot::Unsummed;
use canvas_data::{Answer, Column, Datum, Got, Grid, Query, Reading, Reads, Tally};
use canvas_values::files::{DataColumn, DataType, SourceFile, SourceFormat};
use canvas_values::{CellValue, Date, ErrorCode};
pub use parquet_file::LOOKED_AT;

/// Why a file gives no rows, as a sentence without its first word: what follows "because".
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Unread {
    pub why: String,
    /// Whether the file is not there or cannot be opened, rather than not being what was described.
    pub gone: bool,
}

impl Unread {
    fn new(why: impl Into<String>) -> Self {
        Self { why: why.into(), gone: false }
    }

    fn gone(why: impl Into<String>) -> Self {
        Self { why: why.into(), gone: true }
    }
}

type Row<'a> = &'a mut dyn FnMut(&[Datum]) -> bool;

/// Tells one state of a file from another without reading it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stamp {
    len: u64,
    changed: Option<SystemTime>,
    /// When its name or its permissions last changed, or what it holds. On Windows, when it was made.
    touched: (i64, i64),
}

impl Stamp {
    /// None when the file is not there.
    pub fn of(root: &Path, source: &SourceFile) -> Option<Self> {
        let meta = std::fs::metadata(locate(root, &source.path).ok()?).ok()?;
        #[cfg(unix)]
        let touched = {
            use std::os::unix::fs::MetadataExt;
            (meta.ctime(), meta.ctime_nsec())
        };
        #[cfg(windows)]
        let touched = {
            use std::os::windows::fs::MetadataExt;
            (meta.creation_time().cast_signed(), 0)
        };
        Some(Self { len: meta.len(), changed: meta.modified().ok(), touched })
    }
}

/// The file a path names, which has to be inside the project, links included: a workbook that came
/// with a repository must not read the rest of the computer.
pub fn locate(root: &Path, path: &str) -> Result<PathBuf, Unread> {
    let inside = Path::new(path)
        .components()
        .all(|part| matches!(part, Component::Normal(_) | Component::CurDir));
    if path.is_empty() || !inside {
        return Err(Unread::new(format!("`{path}` is not a path inside the project")));
    }
    let gone = |e: std::io::Error| match e.kind() {
        std::io::ErrorKind::NotFound => Unread::gone(format!("there is no file at {path}")),
        _ => Unread::gone(format!("{path} cannot be opened ({e})")),
    };
    let file = root.join(path).canonicalize().map_err(gone)?;
    if !file.starts_with(root.canonicalize().map_err(gone)?) {
        return Err(Unread::new(format!("{path} is a link to a file outside the project")));
    }
    if !file.is_file() {
        return Err(Unread::new(format!("{path} is not a file")));
    }
    Ok(file)
}

/// The format a file's name says it has.
pub fn format_of(path: &str) -> Option<SourceFormat> {
    let extension = Path::new(path).extension()?.to_str()?.to_ascii_lowercase();
    Some(match extension.as_str() {
        "csv" | "txt" => SourceFormat::Csv,
        "tsv" | "tab" => SourceFormat::Tsv,
        "parquet" | "pq" => SourceFormat::Parquet,
        "xlsx" | "xlsm" => SourceFormat::Xlsx,
        "json" | "jsonl" | "ndjson" => SourceFormat::Json,
        _ => return None,
    })
}

/// What a file turns out to hold.
#[derive(Clone, Debug)]
pub struct Found {
    /// The description it was read by, with what was found out, such as the delimiter.
    pub source: SourceFile,
    pub columns: Vec<(String, Column)>,
    pub rows: u64,
    pub notes: Vec<String>,
}

impl Found {
    /// How to read the file with every column as it was found, those with a doubt as text.
    pub fn reads(&self, empty: &[String]) -> Reads {
        let column = |(name, column): &(String, Column)| DataColumn {
            name: name.clone(),
            from: None,
            kind: column.kind,
            order: column.order,
            decimal: None,
            empty: Vec::new(),
            format: column.format.map(str::to_string),
            other: Default::default(),
        };
        Reads {
            source: self.source.clone(),
            columns: self.columns.iter().map(column).collect(),
            empty: empty.to_vec(),
        }
    }
}

/// Reads a file whose columns are not known yet.
pub fn discover(root: &Path, source: &SourceFile, empty: &[String]) -> Result<Found, Unread> {
    let file = locate(root, &source.path)?;
    let mut found = match source.format {
        SourceFormat::Csv | SourceFormat::Tsv => {
            delimited::discover(&file, source, empty, beside::LEAST)
        }
        SourceFormat::Parquet => parquet_file::discover(&file, source, empty),
        SourceFormat::Xlsx => excel::discover(&file, source, empty),
        SourceFormat::Json => json::discover(&file, source, empty),
    }?;
    name_apart(&mut found);
    if found.columns.is_empty() {
        return Err(Unread::new(format!("{} has no columns", source.path)));
    }
    Ok(found)
}

fn name_apart(found: &mut Found) {
    let (names, columns): (Vec<_>, Vec<_>) = std::mem::take(&mut found.columns).into_iter().unzip();
    found.columns = distinct(names).into_iter().zip(columns).collect();
}

/// What [`discover`] and [`scan_parts`] give, of one go through the file.
pub struct AtOnce<T> {
    pub found: Found,
    /// By what the file was read. That comes from a look at some of its rows, and when `found` says something else, the file
    /// has to be read again.
    pub reads: Reads,
    pub parts: Parts<T>,
}

/// [`discover`] and [`scan_parts`] in one go, for a large CSV or TSV file. `settle` says how to read all the columns of what
/// was found, and the rest is as for `scan_parts`. Nothing for any other file, or for one that has to be read from start to
/// end.
pub fn discover_and_scan<T: Send>(
    root: &Path,
    source: &SourceFile,
    empty: &[String],
    settle: impl Fn(&Found) -> Reads,
    start: impl Fn(&Reads) -> T + Sync,
    cell: impl Fn(&mut T, usize, Cell) -> u32 + Sync,
) -> Option<AtOnce<T>> {
    at_once(root, source, empty, beside::LEAST, &settle, &start, &cell)
}

fn at_once<T: Send>(
    root: &Path,
    source: &SourceFile,
    empty: &[String],
    least: u64,
    settle: &impl Fn(&Found) -> Reads,
    start: &(impl Fn(&Reads) -> T + Sync),
    cell: &(impl Fn(&mut T, usize, Cell) -> u32 + Sync),
) -> Option<AtOnce<T>> {
    if !matches!(source.format, SourceFormat::Csv | SourceFormat::Tsv) {
        return None;
    }
    let file = locate(root, &source.path).ok()?;
    let settle = |mut found| {
        name_apart(&mut found);
        settle(&found)
    };
    let made = delimited::discover_and_scan(&file, source, empty, least, &settle, start, cell)?;
    let (mut found, reads, parts) = made;
    name_apart(&mut found);
    let names: Vec<String> = reads.columns.iter().map(|column| column.name.clone()).collect();
    let parts = in_order(parts, wanted_of(&reads, &names).ok()?);
    Some(AtOnce { found, reads, parts })
}

/// The sheet of an Excel file that is read when none is named.
pub fn first_sheet(root: &Path, path: &str) -> Result<String, Unread> {
    excel::first_sheet(&locate(root, path)?, path)
}

/// Hands every row to `row` until it says no: the values of the columns named in `wanted`, in order.
/// Gives what a person should know about the file.
pub fn scan(root: &Path, from: &Reads, wanted: &[String], row: Row) -> Result<Vec<String>, Unread> {
    Ok(notes_of(go_through(root, from, wanted, row)?))
}

/// What came of the values of a file, in parts that stand one after the other, and what a person should know about it.
pub type Parts<T> = (Vec<T>, Vec<String>);

/// One value of a column, as [`scan_parts`] hands it on.
#[derive(Clone, Copy, Debug)]
pub enum Cell<'a> {
    Value(Datum<'a>),
    /// The same text as one before it in this column and this part, by what `cell` gave for that.
    Again(u32),
}

/// Hands every value to `cell` with the place of its column in `wanted`. Those of a column come in the order of their rows. A
/// large file is read in parts side by side: each has something of its own from `start`, and they come back in the order of
/// the file. What `cell` gives for a text stands for it in [`Cell::Again`].
pub fn scan_parts<T: Send>(
    root: &Path,
    from: &Reads,
    wanted: &[String],
    start: impl Fn() -> T + Sync,
    cell: impl Fn(&mut T, usize, Cell) -> u32 + Sync,
) -> Result<Parts<T>, Unread> {
    parts_of(root, from, wanted, beside::LEAST, &start, &cell)
}

fn parts_of<T: Send>(
    root: &Path,
    from: &Reads,
    wanted: &[String],
    least: u64,
    start: &(impl Fn() -> T + Sync),
    cell: &(impl Fn(&mut T, usize, Cell) -> u32 + Sync),
) -> Result<Parts<T>, Unread> {
    let file = locate(root, &from.source.path)?;
    let columns = wanted_of(from, wanted)?;
    let parts = match from.source.format {
        SourceFormat::Csv | SourceFormat::Tsv => {
            delimited::scan_parts(&file, from, &columns, least, start, cell)
        }
        SourceFormat::Parquet => {
            parquet_file::scan_parts(&file, from, &columns, least, start, cell)
        }
        SourceFormat::Xlsx | SourceFormat::Json => None,
    };
    let Some(parts) = parts else {
        let mut made = start();
        let notes = scan(root, from, wanted, &mut |values| {
            values.iter().enumerate().for_each(|(i, value)| {
                cell(&mut made, i, Cell::Value(*value));
            });
            true
        })?;
        return Ok((vec![made], notes));
    };
    Ok(in_order(parts, columns))
}

fn in_order<T>(parts: Vec<Part<T>>, mut columns: Vec<Wanted>) -> Parts<T> {
    let mut rows = 0;
    let mut out = Vec::with_capacity(parts.len());
    for part in parts {
        columns.iter_mut().zip(part.columns).for_each(|(own, next)| own.follow(next, rows));
        rows += part.rows;
        out.push(part.made);
    }
    (out, notes_of(columns))
}

/// A part of a file that was read beside the others.
struct Part<T> {
    made: T,
    /// The columns with what was noted about them.
    columns: Vec<Wanted>,
    rows: u64,
}

fn notes_of(columns: Vec<Wanted>) -> Vec<String> {
    columns.into_iter().flat_map(|c| c.note().into_iter().chain(c.remark)).collect()
}

/// What does not fit its column's type, for each of the columns that has such values: the column's name
/// and a sentence.
pub fn misfits(
    root: &Path,
    from: &Reads,
    columns: &[String],
) -> Result<Vec<(String, String)>, Unread> {
    let columns = go_through(root, from, columns, &mut |_| true)?;
    Ok(columns.into_iter().filter_map(|c| c.note().map(|note| (c.name, note))).collect())
}

fn wanted_of(from: &Reads, wanted: &[String]) -> Result<Vec<Wanted>, Unread> {
    if wanted.is_empty() {
        return Err(Unread::new("it names no columns to read"));
    }
    let mut columns = Vec::new();
    for name in wanted {
        let column = from.columns.iter().find(|c| c.name == *name);
        let column = column.ok_or_else(|| Unread::new(format!("it has no column `{name}`")))?;
        let decimal = column.decimal.or(from.source.decimal).unwrap_or('.');
        let reading = Reading { kind: column.kind, order: column.order, decimal };
        let header = column.from.clone().unwrap_or_else(|| column.name.clone());
        let empty = column.empty.clone();
        columns.push(Wanted {
            header,
            name: name.clone(),
            reading,
            empty,
            dates: Memo::default(),
            misfit: None,
            remark: None,
        });
    }
    Ok(columns)
}

fn go_through(
    root: &Path,
    from: &Reads,
    wanted: &[String],
    row: Row,
) -> Result<Vec<Wanted>, Unread> {
    let file = locate(root, &from.source.path)?;
    let mut columns = wanted_of(from, wanted)?;
    let mut seen = 0u64;
    let mut stop = |values: &[Datum]| {
        seen += 1;
        row(values)
    };
    match from.source.format {
        SourceFormat::Csv | SourceFormat::Tsv => {
            delimited::scan(&file, from, &mut columns, &mut stop)
        }
        SourceFormat::Parquet => parquet_file::scan(&file, from, &mut columns, &mut stop),
        SourceFormat::Xlsx => excel::scan(&file, from, &mut columns, &mut stop),
        SourceFormat::Json => json::scan(&file, from, &mut columns, &mut stop),
    }?;
    Ok(columns)
}

/// What a Parquet file says under `key` in its metadata, where whoever wrote it can add words of its own.
pub fn parquet_says(root: &Path, path: &str, key: &str) -> Result<Option<String>, Unread> {
    parquet_file::says(&locate(root, path)?, path, key)
}

/// How many rows a file has.
pub fn count(root: &Path, from: &Reads) -> Result<u64, Unread> {
    let file = locate(root, &from.source.path)?;
    let mut count = 0;
    let mut one = |_: &[Datum]| {
        count += 1;
        true
    };
    match from.source.format {
        SourceFormat::Csv | SourceFormat::Tsv => {
            delimited::scan(&file, from, &mut [], &mut one)?;
        }
        SourceFormat::Xlsx => excel::scan(&file, from, &mut [], &mut one)?,
        SourceFormat::Json => json::scan(&file, from, &mut [], &mut one)?,
        SourceFormat::Parquet => return parquet_file::count(&file, &from.source.path),
    }
    Ok(count)
}

/// A column that is being read.
#[derive(Clone)]
struct Wanted {
    /// Its name in the file.
    header: String,
    name: String,
    reading: Reading,
    /// Texts that stand for nothing here.
    empty: Vec<String>,
    /// The dates that its texts stand for.
    dates: Memo<f64>,
    /// The first value that did not fit, with its row, and how many there were.
    misfit: Option<(u64, String, u64)>,
    /// Something else to know about its values.
    remark: Option<String>,
}

impl Wanted {
    /// Takes in what was noted in the part of the file after `rows` rows.
    fn follow(&mut self, next: Self, rows: u64) {
        if let Some((row, text, count)) = next.misfit {
            self.misfit.get_or_insert((rows + row, text, 0)).2 += count;
        }
        self.remark = self.remark.take().or(next.remark);
    }

    fn note(&self) -> Option<String> {
        let (row, text, count) = self.misfit.as_ref()?;
        let kind = match self.reading.kind {
            DataType::Number => "a number",
            DataType::Text => "text",
            DataType::Boolean => "true or false",
            DataType::Date => "a date",
        };
        let more = match count - 1 {
            0 => String::new(),
            1 => ", and 1 more".into(),
            n => format!(", and {n} more"),
        };
        Some(format!("{}: `{text}` in row {row} is not {kind}{more}", self.name))
    }

    /// The value, noting it when it does not fit. `row` counts from 1 below the header.
    fn text<'a>(&mut self, row: u64, text: &'a str, empty: &[String]) -> Datum<'a> {
        if !self.empty.is_empty() && canvas_data::text::is_empty(text, &self.empty) {
            return Datum::Blank;
        }
        let is_date = self.reading.kind == DataType::Date;
        if is_date && let Some(date) = self.dates.get(text) {
            return Datum::Number(date);
        }
        let value = self.reading.read(text, empty);
        if is_date && let Datum::Number(date) = value {
            self.dates.put(text, date);
        }
        if matches!(value, Datum::Error(_)) {
            self.misses(row, text);
        }
        value
    }

    fn remark(&mut self, says: impl FnOnce() -> String) {
        let name = &self.name;
        self.remark.get_or_insert_with(|| format!("{name}: {}", says()));
    }

    fn misses(&mut self, row: u64, text: &str) {
        let first = || (row, text.chars().take(60).collect(), 0);
        self.misfit.get_or_insert_with(first).2 += 1;
    }

    /// The same for a value that has a type in its file. `spare` holds a text made for it.
    fn typed<'a>(
        &mut self,
        row: u64,
        value: Kept<'a>,
        empty: &[String],
        spare: &'a mut String,
    ) -> Datum<'a> {
        let kind = self.reading.kind;
        let shown = |spare: &'a mut String, text: String| {
            *spare = text;
            &*spare
        };
        match (value, kind) {
            (Kept::Blank, _) => Datum::Blank,
            (Kept::Error(error), _) => Datum::Error(error),
            (Kept::Text(text), _) => self.text(row, text, empty),
            (Kept::Number(n), DataType::Number) | (Kept::Date(n), DataType::Date) => {
                Datum::Number(n)
            }
            (Kept::Bool(b), DataType::Boolean) => Datum::Bool(b),
            (Kept::Number(n), DataType::Text) => Datum::Text(shown(spare, n.to_string())),
            (Kept::Date(n), DataType::Text) => match Date::from_serial(n) {
                Some(date) => Datum::Text(shown(spare, date.to_string())),
                None => Datum::Error(ErrorCode::Num),
            },
            (Kept::Bool(b), DataType::Text) => Datum::Text(if b { "TRUE" } else { "FALSE" }),
            (Kept::Number(n), _) | (Kept::Date(n), _) => {
                self.misses(row, &n.to_string());
                Datum::Error(ErrorCode::Value)
            }
            (Kept::Bool(b), _) => {
                self.misses(row, &b.to_string());
                Datum::Error(ErrorCode::Value)
            }
        }
    }
}

/// The place in the file of each wanted column, by its header.
fn places(path: &str, headers: Vec<String>, wanted: &[Wanted]) -> Result<Vec<usize>, Unread> {
    let headers = distinct(headers);
    let find = |name: &str| {
        let same = headers.iter().position(|h| h == name);
        same.or_else(|| headers.iter().position(|h| h.to_lowercase() == name.to_lowercase()))
    };
    let place = |column: &Wanted| {
        find(&column.header).ok_or_else(|| {
            let shown = headers.iter().take(12).cloned().collect::<Vec<_>>().join(", ");
            let more = if headers.len() > 12 { " and others" } else { "" };
            Unread::new(format!(
                "{path} has no column `{}` any more; its columns are {shown}{more}",
                column.header
            ))
        })
    };
    wanted.iter().map(place).collect()
}

/// Works out a query. There is always an answer: what went wrong is one too.
pub fn answer(root: &Path, query: &Query) -> Answer {
    let from = query.reads();
    let result = match query {
        Query::Rows { most, .. } => first_rows(root, from, *most as usize),
        Query::Pivot { plan, .. } => {
            let mut tally = Tally::new(plan.clone());
            let read = match plan.reads.is_empty() {
                true => count(root, from).map(|rows| {
                    tally.count(rows);
                    Vec::new()
                }),
                false => scan(root, from, &plan.reads, &mut |row| tally.row(row)),
            };
            read.map(|notes| {
                let grid = match tally.finish() {
                    Ok(grid) => Got::Grid(grid),
                    Err(Unsummed(why)) => Got::Problem { error: ErrorCode::Calc, why },
                };
                (grid, notes)
            })
        }
    };
    let (got, notes) = result.unwrap_or_else(|unread| {
        let error = if unread.gone { ErrorCode::Connect } else { ErrorCode::Ref };
        (Got::Problem { error, why: unread.why }, Vec::new())
    });
    Answer { asked: query.clone(), got, notes }
}

fn first_rows(root: &Path, from: &Reads, most: usize) -> Result<(Got, Vec<String>), Unread> {
    let names: Vec<String> = from.columns.iter().map(|c| c.name.clone()).collect();
    let mut rows = Vec::new();
    let mut count = 0u64;
    let notes = scan(root, from, &names, &mut |row| {
        count += 1;
        if rows.len() < most {
            rows.push(row.iter().map(owned).collect::<Vec<_>>());
        }
        true
    })?;
    let format = |column: &canvas_values::files::DataColumn| {
        column.format.clone().or((column.kind == DataType::Date).then(|| "date".into()))
    };
    let grid = Grid {
        formats: from.columns.iter().map(format).collect(),
        columns: names,
        labels: 0,
        cut_from: (count > rows.len() as u64).then_some(count),
        rows,
        totals: false,
    };
    Ok((Got::Grid(grid), notes))
}

fn owned(value: &Datum) -> CellValue {
    match value {
        Datum::Blank => CellValue::Blank,
        Datum::Number(n) => CellValue::number(*n),
        Datum::Bool(b) => CellValue::Bool(*b),
        Datum::Text(text) => CellValue::Text(text.to_string()),
        Datum::Error(error) => CellValue::error(*error),
    }
}

#[cfg(test)]
mod parts_tests;
