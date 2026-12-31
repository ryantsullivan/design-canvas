//! CSV and TSV files. UTF-8, UTF-16 with its mark, and what is neither is taken for Windows-1252.

use std::borrow::Cow;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use canvas_data::infer::Seen;
use canvas_data::memo::Memo;
use canvas_data::{Datum, Inference, Reads};
use canvas_values::files::{DataType, SourceFile, SourceFormat};
use csv::{ByteRecord, ReaderBuilder};
use encoding_rs_io::DecodeReaderBytes;

use memchr::{memchr, memrchr};

use crate::beside::{side_by_side, threads};
use crate::{Cell, Found, Part, Row, Unread, Wanted, places, wanted_of};

type Text = BufReader<Box<dyn Read>>;
type Csv = csv::Reader<Lines<Text>>;

fn bad(path: &str, error: impl std::fmt::Display) -> Unread {
    Unread::new(format!("{path} cannot be read: {error}"))
}

/// From where to where a part of a file goes. The first has the header.
type Bytes = (u64, u64);

/// The rows of a file from one byte to another. They are plain bytes.
fn part_of(file: &Path, source: &SourceFile, (from, to): Bytes) -> Result<Text, Unread> {
    if from == 0 {
        return text(file, source, Some(to));
    }
    let mut raw = File::open(file).map_err(|e| bad(&source.path, e))?;
    raw.seek(SeekFrom::Start(from)).map_err(|e| bad(&source.path, e))?;
    Ok(BufReader::with_capacity(1 << 17, Box::new(raw.take(to - from))))
}

/// The text of a file below the rows to skip, or only up to a byte.
fn text(file: &Path, source: &SourceFile, to: Option<u64>) -> Result<Text, Unread> {
    let raw = File::open(file).map_err(|e| Unread::gone(format!("{} ({e})", source.path)))?;
    let mut raw = BufReader::with_capacity(1 << 17, raw.take(to.unwrap_or(u64::MAX)));
    let start = raw.fill_buf().map_err(|e| bad(&source.path, e))?;
    let marked = start.starts_with(b"\xef\xbb\xbf");
    let wide = start.starts_with(b"\xff\xfe") || start.starts_with(b"\xfe\xff");
    if marked {
        raw.consume(3);
    }
    let bytes: Box<dyn Read> = match wide {
        true => Box::new(DecodeReaderBytes::new(raw)),
        false => Box::new(raw),
    };
    let mut out = BufReader::with_capacity(1 << 17, bytes);
    let mut line = Vec::new();
    for _ in 0..source.skip.unwrap_or(0) {
        line.clear();
        out.read_until(b'\n', &mut line).map_err(|e| bad(&source.path, e))?;
    }
    Ok(out)
}

fn delimiter(source: &SourceFile) -> char {
    source.delimiter.unwrap_or(if source.format == SourceFormat::Tsv { '\t' } else { ',' })
}

/// The longest value in quotes. Past it, the closing quote is missing.
const MOST_QUOTED: usize = 1 << 24;

/// Hands on a file line by line and keeps track of its quotes, which the `csv` crate does not report on:
/// it takes everything after a quote that is never closed as one value.
struct Lines<R> {
    from: R,
    delimiter: u8,
    /// Whether a line with nothing on it is a row, as in a file with one column.
    blank_rows: bool,
    /// Blank rows that count only when another row follows.
    waiting: usize,
    started: bool,
    at: u64,
    /// The line where the quote that is open began, and the bytes since.
    open: Option<(u64, usize)>,
    out: Vec<u8>,
    given: usize,
    failed: Option<std::io::Error>,
}

impl<R: BufRead> Lines<R> {
    /// Puts the next line into `out`. Nothing there means that the file has ended.
    fn next(&mut self) -> std::io::Result<()> {
        self.out.clear();
        self.given = 0;
        let mut line = std::mem::take(&mut self.out);
        while self.from.read_until(b'\n', &mut line)? > 0 {
            self.at += 1;
            let blank = self.open.is_none() && matches!(&line[..], b"\n" | b"\r\n" | b"\r");
            if blank && self.blank_rows && self.started {
                self.waiting += 1;
                line.clear();
                continue;
            }
            self.started |= !blank;
            if self.open.is_some() || line.contains(&b'"') {
                self.quotes(&line);
            }
            if self.open.is_some_and(|(_, held)| held > MOST_QUOTED) {
                return Err(self.unclosed());
            }
            if self.waiting > 0 {
                let mut rows = b"\"\"\n".repeat(std::mem::take(&mut self.waiting));
                rows.append(&mut line);
                line = rows;
            }
            self.out = line;
            return Ok(());
        }
        if self.open.is_some() { Err(self.unclosed()) } else { Ok(()) }
    }

    fn quotes(&mut self, line: &[u8]) {
        let mut start = self.open.is_none();
        let mut i = 0;
        while i < line.len() {
            let b = line[i];
            if self.open.is_some() {
                if b == b'"' && line.get(i + 1) == Some(&b'"') {
                    i += 1;
                } else if b == b'"' {
                    self.open = None;
                }
            } else if b == b'"' && start {
                self.open = Some((self.at, 0));
            }
            start = self.open.is_none() && (b == self.delimiter || b == b'\r');
            i += 1;
        }
        if let Some((_, held)) = &mut self.open {
            *held += line.len();
        }
    }

    fn unclosed(&self) -> std::io::Error {
        let line = self.open.map_or(0, |(line, _)| line);
        std::io::Error::other(format!("the quote that opens in line {line} is never closed"))
    }
}

impl<R: BufRead> Read for Lines<R> {
    fn read(&mut self, into: &mut [u8]) -> std::io::Result<usize> {
        // As many lines as fit, since the reader asks for a block at a time.
        let mut done = 0;
        while done < into.len() {
            if self.given == self.out.len() {
                // What came before a problem is handed on first, so the header can still be read.
                match self.failed.take().map_or_else(|| self.next(), Err) {
                    Err(e) if done > 0 => {
                        self.failed = Some(e);
                        break;
                    }
                    result => result?,
                }
                if self.out.is_empty() {
                    break;
                }
            }
            let some = (self.out.len() - self.given).min(into.len() - done);
            into[done..done + some].copy_from_slice(&self.out[self.given..self.given + some]);
            self.given += some;
            done += some;
        }
        Ok(done)
    }
}

/// Opens a file and reads its header.
fn begin(file: &Path, source: &SourceFile) -> Result<(Csv, Vec<String>), Unread> {
    let mut csv = open(text(file, source, None)?, source, false)?;
    let mut names = header(&mut csv, &source.path)?;
    if names.len() == 1 {
        csv = open(text(file, source, None)?, source, true)?;
        names = header(&mut csv, &source.path)?;
    }
    Ok((csv, names))
}

fn open(text: Text, source: &SourceFile, blank_rows: bool) -> Result<Csv, Unread> {
    let delimiter = u8::try_from(delimiter(source)).ok().filter(u8::is_ascii);
    let delimiter = delimiter.ok_or_else(|| {
        Unread::new(
            "the delimiter has to be a plain character, such as a comma, a semicolon or a tab",
        )
    })?;
    let text = Lines {
        from: text,
        delimiter,
        blank_rows,
        waiting: 0,
        started: false,
        at: u64::from(source.skip.unwrap_or(0)),
        open: None,
        out: Vec::new(),
        given: 0,
        failed: None,
    };
    Ok(ReaderBuilder::new()
        .delimiter(delimiter)
        .has_headers(false)
        .flexible(true)
        .from_reader(text))
}

/// The delimiter that a file which does not say seems to use: the one that gives its first rows as many
/// values as its header, and then the one that gives the most.
fn sniff(file: &Path, source: &SourceFile) -> Result<char, Unread> {
    let usual = delimiter(source);
    let mut best = (usual, (false, 1, false));
    for mark in [',', ';', '\t', '|'] {
        let source = SourceFile { delimiter: Some(mark), ..source.clone() };
        let mut csv = open(text(file, &source, None)?, &source, false)?;
        let mut record = ByteRecord::new();
        let mut next = || csv.read_byte_record(&mut record).map(|more| more.then(|| record.len()));
        // Read by the wrong delimiter, a good file can seem broken.
        let Ok(Some(wide)) = next() else { continue };
        let mut even = true;
        for _ in 0..20 {
            match next() {
                Ok(Some(found)) => even &= found == wide,
                Ok(None) => break,
                Err(_) => {
                    even = false;
                    break;
                }
            }
        }
        let score = (even, wide, mark == usual);
        if wide > 1 && score > best.1 {
            best = (mark, score);
        }
    }
    Ok(best.0)
}

fn field(bytes: &[u8]) -> Cow<'_, str> {
    match std::str::from_utf8(bytes) {
        Ok(text) => Cow::Borrowed(text),
        Err(_) => encoding_rs::WINDOWS_1252.decode_without_bom_handling(bytes).0,
    }
}

fn header(csv: &mut Csv, path: &str) -> Result<Vec<String>, Unread> {
    let mut record = ByteRecord::new();
    if !csv.read_byte_record(&mut record).map_err(|e| bad(path, e))? {
        return Err(Unread::new(format!("{path} is empty")));
    }
    Ok(record.iter().map(|name| field(name).trim().to_string()).collect())
}

/// Some rows that stand below each other, as texts. Going through one column after the other is faster than row by row.
struct Rows<'a> {
    /// The number of the first, from 1 below the header.
    first: u64,
    texts: Texts<'a>,
}

enum Texts<'a> {
    /// A single row.
    Record(&'a ByteRecord),
    /// Where each begins and ends in some text, `wide` of them in a row.
    Plain { text: &'a str, places: &'a [(u32, u32)], wide: usize },
}

impl Rows<'_> {
    /// Hands on the texts of a column, each with the number of its row and whether it was no UTF-8.
    #[inline]
    fn column(&self, i: usize, mut each: impl FnMut(u64, &str, bool)) {
        match self.texts {
            Texts::Record(record) => {
                let text = field(&record[i]);
                each(self.first, &text, matches!(text, Cow::Owned(_)));
            }
            Texts::Plain { text, places, wide } => {
                for (at, row) in (self.first..).zip(places.chunks_exact(wide)) {
                    let (from, to) = row[i];
                    each(at, &text[from as usize..to as usize], false);
                }
            }
        }
    }
}

/// Reads the rows below the header. A row with a value too many or too few would put its values
/// under the wrong header, so it is not read past.
fn rows(
    csv: &mut Csv,
    source: &SourceFile,
    wide: usize,
    mut row: impl FnMut(u64, &ByteRecord) -> bool,
) -> Result<u64, Unread> {
    let mut record = ByteRecord::new();
    let mut count = 0;
    while csv.read_byte_record(&mut record).map_err(|e| bad(&source.path, e))? {
        count += 1;
        let extra = record.len() > wide && record.iter().skip(wide).any(|f| !f.is_empty());
        if record.len() < wide || extra {
            let line =
                record.position().map_or(0, |p| p.line()) + u64::from(source.skip.unwrap_or(0));
            return Err(Unread::new(format!(
                "line {line} of {} has {} values and the header has {wide}; put the file right, or set \
                 `skip` to the lines above the header",
                source.path,
                record.len()
            )));
        }
        if !row(count, &record) {
            break;
        }
    }
    Ok(count)
}

/// The same with the delimiter that the file uses.
fn marked(file: &Path, source: &SourceFile) -> Result<SourceFile, Unread> {
    let mut source = source.clone();
    if source.delimiter.is_none() {
        let found = sniff(file, &source)?;
        source.delimiter = (found != delimiter(&source)).then_some(found);
    }
    Ok(source)
}

pub fn discover(
    file: &Path,
    source: &SourceFile,
    empty: &[String],
    least: u64,
) -> Result<Found, Unread> {
    let source = marked(file, source)?;
    let (mut csv, headers) = begin(file, &source)?;
    let look = |from: From| look(from, &source, headers.len(), empty);
    let parts = in_parts(file, &source, headers.len(), least, |from| look(from).ok());
    let looked = joined(parts.unwrap_or_default()).map_or_else(|| look(From::Csv(&mut csv)), Ok)?;
    Ok(found(&source, &headers, looked))
}

/// What some rows show of the columns, whether they have texts that are not UTF-8, and how many rows there are.
type Looked = (Vec<Inference>, bool, u64);

fn look(from: From, source: &SourceFile, wide: usize, empty: &[String]) -> Result<Looked, Unread> {
    let mut columns = vec![Inference::new(source.decimal); wide];
    let mut foreign = false;
    let count = from.rows(source, wide, |rows| {
        for (i, column) in columns.iter_mut().enumerate() {
            rows.column(i, |_, text, is_foreign| {
                foreign |= is_foreign;
                column.see(text, empty);
            });
        }
    })?;
    Ok((columns, foreign, count))
}

fn joined(parts: Vec<Looked>) -> Option<Looked> {
    parts.into_iter().reduce(|mut all, next| {
        all.0.iter_mut().zip(next.0).for_each(|(own, next)| own.follow(next));
        (all.0, all.1 | next.1, all.2 + next.2)
    })
}

fn found(source: &SourceFile, headers: &[String], (mut columns, foreign, rows): Looked) -> Found {
    Inference::settle_marks(&mut columns);
    let columns = columns.into_iter().map(Inference::finish);
    let mut notes = Vec::new();
    if foreign {
        notes.push(
            "The file is not UTF-8, so it was read as Windows-1252. Check its accents.".into(),
        );
    }
    let columns = headers.iter().cloned().zip(columns).collect();
    Found { source: source.clone(), columns, rows, notes }
}

/// How many bytes of each part are looked at before all of them are read.
const GLANCE: u64 = 1 << 16;

/// What a text came to when it was read for the first time.
#[derive(Clone, Copy)]
enum Once {
    /// Its place in a list, which keeps what is known of a text small.
    Value(u32),
    Again(u32),
}

/// `discover` and `scan_parts` in one go, the second by what a glance at each part shows of the columns. Whoever calls it
/// has to see whether that was right. Nothing when the file has to be read from start to end.
pub fn discover_and_scan<T: Send>(
    file: &Path,
    source: &SourceFile,
    empty: &[String],
    least: u64,
    settle: &impl Fn(Found) -> Reads,
    start: &(impl Fn(&Reads) -> T + Sync),
    cell: &(impl Fn(&mut T, usize, Cell) -> u32 + Sync),
) -> Option<(Found, Reads, Vec<Part<T>>)> {
    let source = marked(file, source).ok()?;
    let (_, headers) = begin(file, &source).ok()?;
    let wide = headers.len();
    let glances = parts(file, &source, least).ok().flatten()?;
    let glances = glances
        .into_iter()
        .skip(1)
        .map(|part| look(From::Plain(file, glance(file, part)?), &source, wide, empty).ok());
    let from = settle(found(&source, &headers, joined(glances.collect::<Option<_>>()?)?));
    let names: Vec<String> = from.columns.iter().map(|column| column.name.clone()).collect();
    let wanted = wanted_of(&from, &names).ok()?;
    let places = places(&source.path, headers.clone(), &wanted).ok()?;
    // All columns, each at its own place.
    if places.iter().copied().ne(0..wide) {
        return None;
    }
    let parts = in_parts(file, &source, wide, least, |part| {
        let (mut made, mut columns) = (start(&from), wanted.clone());
        let mut looks = vec![Inference::new(source.decimal); wide];
        let mut values: Vec<Datum<'static>> = Vec::new();
        let mut known: Vec<Memo<(Seen, Once)>> = vec![Memo::default(); wide];
        let mut foreign = false;
        // Whether a plain number stands for just that.
        let is_plain = |column: &Wanted| {
            column.reading.kind == DataType::Number
                && column.reading.decimal == '.'
                && source.decimal.is_none_or(|mark| mark == '.')
                && [empty, &from.empty, &column.empty].iter().all(|list| list.is_empty())
        };
        let plain: Vec<bool> = columns.iter().map(is_plain).collect();
        let rows = part.rows(&source, wide, |rows| {
            for (i, column) in columns.iter_mut().enumerate() {
                rows.column(i, |at, text, is_foreign| {
                    foreign |= is_foreign;
                    if plain[i]
                        && let Some(number) = canvas_data::text::plain(text)
                    {
                        looks[i].see_plain(text, &number);
                        cell(&mut made, i, Cell::Value(Datum::Number(number.value)));
                        return;
                    }
                    if let Some((seen, once)) = known[i].get(text) {
                        looks[i].see_again(seen);
                        cell(
                            &mut made,
                            i,
                            match once {
                                Once::Value(place) => Cell::Value(values[place as usize]),
                                Once::Again(text) => Cell::Again(text),
                            },
                        );
                        return;
                    }
                    let seen = looks[i].see_first(text, empty);
                    let value = column.text(at, text, &from.empty);
                    let given = cell(&mut made, i, Cell::Value(value));
                    let value = match value {
                        Datum::Text(_) => {
                            known[i].put(text, (seen, Once::Again(given)));
                            return;
                        }
                        Datum::Number(n) => Datum::Number(n),
                        Datum::Bool(b) => Datum::Bool(b),
                        Datum::Blank => Datum::Blank,
                        // Each of these is counted.
                        Datum::Error(_) => return,
                    };
                    if known[i].put(text, (seen, Once::Value(values.len() as u32))) {
                        values.push(value);
                    }
                });
            }
        });
        let rows = rows.ok()?;
        Some(((looks, foreign, rows), Part { made, columns, rows }))
    })?;
    let (looked, parts): (Vec<_>, Vec<_>) = parts.into_iter().unzip();
    Some((found(&source, &headers, joined(looked)?), from, parts))
}

/// The first whole rows of a part.
fn glance(file: &Path, (from, to): Bytes) -> Option<Bytes> {
    if to - from <= GLANCE {
        return Some((from, to));
    }
    let mut start = vec![0; GLANCE as usize];
    let mut raw = File::open(file).ok()?;
    raw.seek(SeekFrom::Start(from)).ok()?;
    raw.read_exact(&mut start).ok()?;
    Some((from, from + memrchr(b'\n', &start)? as u64 + 1))
}

pub fn scan(file: &Path, from: &Reads, columns: &mut [Wanted], row: Row) -> Result<(), Unread> {
    let (mut csv, headers) = begin(file, &from.source)?;
    let wide = headers.len();
    let places = places(&from.source.path, headers, columns)?;
    rows(&mut csv, &from.source, wide, |at, record| {
        let texts: Vec<Cow<str>> = places.iter().map(|place| field(&record[*place])).collect();
        let values = columns.iter_mut().zip(&texts);
        let values: Vec<Datum> = values.map(|(c, text)| c.text(at, text, &from.empty)).collect();
        row(&values)
    })?;
    Ok(())
}

/// The same value by value and in parts side by side. Nothing when the file has to be read from start to end, also to say
/// what is wrong with it.
pub fn scan_parts<T: Send>(
    file: &Path,
    from: &Reads,
    columns: &[Wanted],
    least: u64,
    start: &(impl Fn() -> T + Sync),
    cell: &(impl Fn(&mut T, usize, Cell) -> u32 + Sync),
) -> Option<Vec<Part<T>>> {
    let (_, headers) = begin(file, &from.source).ok()?;
    let wide = headers.len();
    let places = places(&from.source.path, headers, columns).ok()?;
    in_parts(file, &from.source, wide, least, |part| {
        let (mut made, mut columns) = (start(), columns.to_vec());
        let rows = part.rows(&from.source, wide, |rows| {
            for (i, (column, place)) in columns.iter_mut().zip(&places).enumerate() {
                rows.column(*place, |at, text, _| {
                    cell(&mut made, i, Cell::Value(column.text(at, text, &from.empty)));
                });
            }
        });
        Some(Part { made, columns, rows: rows.ok()? })
    })
}

/// Where rows come from.
enum From<'a> {
    Csv(&'a mut Csv),
    /// A part of the file, when no value has a quote in it. That goes many times faster.
    Plain(&'a Path, Bytes),
}

impl From<'_> {
    fn rows(
        self,
        source: &SourceFile,
        wide: usize,
        mut some: impl FnMut(&Rows),
    ) -> Result<u64, Unread> {
        match self {
            Self::Csv(csv) => rows(csv, source, wide, |at, record| {
                some(&Rows { first: at, texts: Texts::Record(record) });
                true
            }),
            Self::Plain(file, part) => plain_rows(file, part, delimiter(source), wide, some)
                .ok_or_else(|| Unread::new("it is not plain")),
        }
    }
}

/// Where any of three signs stand in some bytes. They stand close together, so eight bytes are looked at in one go and no
/// more.
struct Marks<'a> {
    signs: [u64; 3],
    bytes: &'a [u8],
    /// Where the eight bytes begin, and the highest bit of each byte there that is a sign.
    at: usize,
    found: u64,
}

impl<'a> Marks<'a> {
    fn of(bytes: &'a [u8], signs: [u8; 3]) -> Self {
        let mut all =
            Self { signs: signs.map(|sign| u64::from_le_bytes([sign; 8])), bytes, at: 0, found: 0 };
        all.look();
        all
    }

    fn look(&mut self) {
        const LOW: u64 = u64::from_le_bytes([0x7f; 8]);
        let rest = self.bytes.get(self.at..).unwrap_or_default();
        let (eight, own) = match rest.first_chunk::<8>() {
            Some(eight) => (*eight, u64::MAX),
            None => {
                let mut eight = [0; 8];
                eight[..rest.len()].copy_from_slice(rest);
                (eight, (1 << (8 * rest.len())) - 1)
            }
        };
        let eight = u64::from_le_bytes(eight);
        // A byte that is the sign becomes 0, and only then its highest bit stays clear.
        let other = |sign| {
            let off = eight ^ sign;
            ((off & LOW) + LOW) | off | LOW
        };
        let [a, b, c] = self.signs.map(other);
        self.found = !(a & b & c) & own;
    }
}

impl Iterator for Marks<'_> {
    type Item = usize;

    #[inline]
    fn next(&mut self) -> Option<usize> {
        while self.found == 0 {
            self.at += 8;
            if self.at >= self.bytes.len() {
                return None;
            }
            self.look();
        }
        let at = self.at + self.found.trailing_zeros() as usize / 8;
        self.found &= self.found - 1;
        Some(at)
    }
}

/// How much of a file is looked at in one go.
const BLOCK: usize = 1 << 18;

/// The rows of a part in which every text is UTF-8 and none has a quote in it. Nothing when that is not so, or when a row
/// has a value too few or too many.
fn plain_rows(
    file: &Path,
    (from, to): Bytes,
    delimiter: char,
    wide: usize,
    mut some: impl FnMut(&Rows),
) -> Option<u64> {
    let delimiter = u8::try_from(delimiter).ok()?;
    let mut raw = File::open(file).ok()?;
    raw.seek(SeekFrom::Start(from)).ok()?;
    let mut raw = raw.take(to - from);
    let mut block = Vec::with_capacity(2 * BLOCK);
    // Where the values are, those of a whole row up to `done`.
    let mut places: Vec<(u32, u32)> = Vec::new();
    let mut count = 0;
    loop {
        let more = raw.by_ref().take(BLOCK as u64).read_to_end(&mut block).ok()?;
        if more == 0 {
            if block.is_empty() {
                return Some(count);
            }
            // The last row of a file can end without a mark.
            block.push(b'\n');
        }
        // Up to the last end of a line, so that no letter is cut in two.
        let whole = memrchr(b'\n', &block)? + 1;
        let rows = &block[..whole];
        let returns = memchr(b'\r', rows).is_some();
        let text = std::str::from_utf8(rows).ok()?;
        let (mut first, mut start, mut done) = (0, 0, 0);
        // Whether the value began with a quote, and where that closed.
        let (mut quoted, mut closed) = (false, None);
        for at in Marks::of(rows, [delimiter, b'\n', b'"']) {
            if rows[at] == b'"' {
                if quoted && closed.is_none() {
                    closed = Some(at);
                } else if quoted {
                    return None;
                } else {
                    quoted = at == start;
                }
                continue;
            }
            if quoted && closed.is_none() {
                continue;
            }
            let ends = rows[at] == b'\n';
            let mut end = at;
            if returns {
                if ends && end > start && rows[end - 1] == b'\r' {
                    end -= 1;
                }
                // Alone, it ends a row too.
                if !quoted && memchr(b'\r', &rows[start..end]).is_some() {
                    return None;
                }
            }
            match closed.take() {
                Some(quote) if quote + 1 == end => {
                    places.push((start as u32 + 1, quote as u32));
                }
                Some(_) => return None,
                None => places.push((start as u32, end as u32)),
            }
            start = at + 1;
            if ends {
                let row = &places[done..];
                // A line with nothing on it is no row.
                if row.len() > 1 || quoted || row[0].0 < row[0].1 {
                    let extra = row.get(wide..).unwrap_or_default().iter().any(|(a, b)| a < b);
                    if row.len() < wide || extra {
                        return None;
                    }
                    done += wide;
                }
                places.truncate(done);
                first = start;
            }
            quoted = false;
        }
        // A row that goes on in the next block is read again with it. Within quotes that never close, there is none.
        places.truncate(done);
        if done > 0 {
            let texts = Texts::Plain { text, places: &places, wide };
            some(&Rows { first: count + 1, texts });
            count += (done / wide) as u64;
            places.clear();
        }
        if first == 0 && (more == 0 || block.len() > MOST_QUOTED) {
            return None;
        }
        if first < whole && more == 0 {
            return None;
        }
        block.drain(..first);
    }
}

/// Goes through the rows below the header in parts, side by side.
fn in_parts<T: Send>(
    file: &Path,
    source: &SourceFile,
    wide: usize,
    least: u64,
    each: impl Fn(From) -> Option<T> + Sync,
) -> Option<Vec<T>> {
    // Whether a line with nothing on it is a row depends on what follows it.
    if wide < 2 {
        return None;
    }
    let parts = parts(file, source, least).ok().flatten()?;
    side_by_side(&parts, |part| {
        if part.0 > 0
            && let Some(made) = each(From::Plain(file, *part))
        {
            return Some(made);
        }
        let mut csv = open(part_of(file, source, *part).ok()?, source, false).ok()?;
        if part.0 == 0 {
            header(&mut csv, &source.path).ok()?;
        }
        each(From::Csv(&mut csv))
    })
}

/// Cuts a file into parts of whole rows, the header first. Nothing when it is too small for that, or no plain text.
///
/// A part ends at the end of a line, and that can lie within quotes. Its reader then ends within them, which is no part
/// either. When none does, all of them end where they should, since the first begins outside.
fn parts(file: &Path, source: &SourceFile, least: u64) -> std::io::Result<Option<Vec<Bytes>>> {
    let mut raw = File::open(file)?;
    let size = raw.metadata()?.len();
    let step = size.div_ceil(4 * threads() as u64).max(least);
    if size <= step {
        return Ok(None);
    }
    let mut start = Vec::new();
    raw.by_ref().take(3).read_to_end(&mut start)?;
    if start.starts_with(b"\xff\xfe") || start.starts_with(b"\xfe\xff") {
        return Ok(None);
    }
    let mut raw = BufReader::new(raw);
    let mut line = Vec::new();
    let mut end = |from: u64, lines: u32| -> std::io::Result<u64> {
        let mut to = raw.seek(SeekFrom::Start(from))?;
        for _ in 0..lines {
            line.clear();
            to += raw.by_ref().take(MOST_QUOTED as u64).read_until(b'\n', &mut line)? as u64;
        }
        Ok(to)
    };
    let mut from = end(0, source.skip.unwrap_or(0).saturating_add(1))?;
    let mut parts = vec![(0, from)];
    while from < size {
        let to = if size - from <= step { size } else { end(from + step, 1)? };
        parts.push((from, to));
        from = to;
    }
    Ok(Some(parts))
}
