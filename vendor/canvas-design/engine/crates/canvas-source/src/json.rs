//! JSON files: a list of objects, an object on each line, or an object that has such a list inside.
//! Each object is a row. An object inside it gives columns such as `shop.city`. A list inside it is no
//! value, so its column is left out, and a file says so.

use std::collections::HashMap;
use std::fmt;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

use canvas_data::infer::{Kept, Typed, too_long};
use canvas_data::{Column, Datum, Reads};
use canvas_values::ErrorCode;
use canvas_values::files::{DataType, SourceFile};
use serde::de::{DeserializeSeed, Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde_json::value::RawValue;

use crate::{Found, Row, Unread, Wanted, places};

/// Objects further inside each other than this are left out, as lists are.
const DEEPEST: usize = 8;
/// More columns than this mean that the names are data, such as an object for each customer.
const MOST_COLUMNS: usize = 2000;
/// Whole numbers from here on may lose digits as a number. Their text is kept as well.
const LONG: f64 = 1e15;
/// Whole numbers beyond this are not all kept exactly.
const EXACT: f64 = 9_007_199_254_740_992.0;

fn bad(path: &str, error: impl fmt::Display) -> Unread {
    Unread::new(format!("{path} cannot be read as JSON: {error}"))
}

type Json = serde_json::Deserializer<serde_json::de::IoRead<BufReader<File>>>;

fn open(file: &Path, path: &str) -> Result<(BufReader<File>, Option<u8>), Unread> {
    let raw = File::open(file).map_err(|e| Unread::gone(format!("{path} ({e})")))?;
    let mut raw = BufReader::with_capacity(1 << 17, raw);
    if raw.fill_buf().map_err(|e| bad(path, e))?.starts_with(b"\xef\xbb\xbf") {
        raw.consume(3);
    }
    let first = raw.fill_buf().map_err(|e| bad(path, e))?;
    let first = first.iter().copied().find(|b| !b.is_ascii_whitespace());
    Ok((raw, first))
}

/// Where the rows of a file are.
enum Layout {
    /// The file is one list.
    List,
    /// One object after the other.
    Lines,
    /// In the list at this path.
    Inside(String),
}

fn layout(file: &Path, source: &SourceFile) -> Result<Layout, Unread> {
    let path = &source.path;
    let (raw, first) = open(file, path)?;
    match first {
        Some(b'[') => return Ok(Layout::List),
        Some(b'{') => {}
        None => return Err(Unread::new(format!("{path} is empty"))),
        _ => return Err(Unread::new(format!("{path} holds no list of objects"))),
    }
    let mut lists = Lists::default();
    let mut json = Json::from_reader(raw);
    Outline { at: "", lists: &mut lists }.deserialize(&mut json).map_err(|e| bad(path, e))?;
    if let Some(asked) = &source.sheet {
        if lists.filled.iter().chain(&lists.empty).any(|list| list == asked) {
            return Ok(Layout::Inside(asked.clone()));
        }
        let all = lists.filled.join(", ");
        return Err(Unread::new(format!(
            "{path} has no list of objects `{asked}`; its lists are {all}"
        )));
    }
    if json.end().is_err() {
        return Ok(Layout::Lines);
    }
    let mut lists = if lists.filled.is_empty() { lists.empty } else { lists.filled };
    match lists.len() {
        0 => Ok(Layout::Lines),
        1 => Ok(Layout::Inside(lists.remove(0))),
        _ => Err(Unread::new(format!(
            "{path} has several lists: {}; set `sheet` to the one to read",
            lists.join(", ")
        ))),
    }
}

/// The lists of objects inside an object, by their paths.
#[derive(Default)]
struct Lists {
    filled: Vec<String>,
    /// Lists with nothing in them, which could be of anything.
    empty: Vec<String>,
}

struct Outline<'a> {
    at: &'a str,
    lists: &'a mut Lists,
}

/// Takes a value that is of no interest here.
macro_rules! nothing {
    ($($visit:ident: $type:ty),*) => {
        $(fn $visit<E>(self, _: $type) -> Result<Self::Value, E> { Ok(Self::Value::default()) })*
    };
}

impl<'de> DeserializeSeed<'de> for Outline<'_> {
    type Value = ();

    fn deserialize<D: Deserializer<'de>>(self, from: D) -> Result<(), D::Error> {
        from.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for Outline<'_> {
    type Value = ();

    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a value")
    }

    nothing!(visit_bool: bool, visit_i64: i64, visit_u64: u64, visit_f64: f64, visit_str: &str);

    fn visit_unit<E>(self) -> Result<(), E> {
        Ok(())
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
        while let Some(key) = map.next_key::<String>()? {
            let at = inside(self.at, &key);
            map.next_value_seed(Outline { at: &at, lists: self.lists })?;
        }
        Ok(())
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut list: A) -> Result<(), A::Error> {
        match list.next_element_seed(IsObject)? {
            None => self.lists.empty.push(self.at.to_string()),
            Some(true) => self.lists.filled.push(self.at.to_string()),
            Some(false) => {}
        }
        while list.next_element::<IgnoredAny>()?.is_some() {}
        Ok(())
    }
}

struct IsObject;

impl<'de> DeserializeSeed<'de> for IsObject {
    type Value = bool;

    fn deserialize<D: Deserializer<'de>>(self, from: D) -> Result<bool, D::Error> {
        from.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for IsObject {
    type Value = bool;

    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a value")
    }

    nothing!(visit_bool: bool, visit_i64: i64, visit_u64: u64, visit_f64: f64, visit_str: &str);

    fn visit_unit<E>(self) -> Result<bool, E> {
        Ok(false)
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<bool, A::Error> {
        while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(true)
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut list: A) -> Result<bool, A::Error> {
        while list.next_element::<IgnoredAny>()?.is_some() {}
        Ok(false)
    }
}

fn inside(at: &str, key: &str) -> String {
    if at.is_empty() { key.to_string() } else { format!("{at}.{key}") }
}

/// Hands on each element of the list at a path. An empty path is the value itself.
struct Walk<'a> {
    path: &'a str,
    each: &'a mut dyn FnMut(&RawValue) -> bool,
}

/// What a walk ends with when `each` has had enough.
const ENOUGH: &str = "enough";

impl<'de> DeserializeSeed<'de> for Walk<'_> {
    type Value = ();

    fn deserialize<D: Deserializer<'de>>(self, from: D) -> Result<(), D::Error> {
        if self.path.is_empty() { from.deserialize_seq(self) } else { from.deserialize_map(self) }
    }
}

impl<'de> Visitor<'de> for Walk<'_> {
    type Value = ();

    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a list of objects")
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut list: A) -> Result<(), A::Error> {
        while let Some(element) = list.next_element::<Box<RawValue>>()? {
            if !(self.each)(&element) {
                return Err(serde::de::Error::custom(ENOUGH));
            }
        }
        Ok(())
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
        while let Some(key) = map.next_key::<String>()? {
            let rest = self.path.strip_prefix(key.as_str());
            let rest = rest.and_then(|r| if r.is_empty() { Some(r) } else { r.strip_prefix('.') });
            match rest {
                Some(path) => map.next_value_seed(Walk { path, each: self.each })?,
                None => drop(map.next_value::<IgnoredAny>()?),
            }
        }
        Ok(())
    }
}

/// Goes through the rows until `row` says no. The first is row 1.
fn rows(
    file: &Path,
    path: &str,
    layout: &Layout,
    mut row: impl FnMut(u64, &[(String, Held)]) -> bool,
) -> Result<u64, Unread> {
    let (raw, _) = open(file, path)?;
    let mut count = 0;
    let mut wrong = None;
    let mut stopped = false;
    let mut fields = Vec::new();
    let mut each = |element: &RawValue| {
        count += 1;
        fields.clear();
        let read = match element.get().starts_with('{') {
            true => read(element, "", 1, &mut fields).map_err(|e| e.to_string()).and_then(|()| {
                match twice(&fields) {
                    Some(name) => Err(format!("it has `{name}` twice")),
                    None => Ok(()),
                }
            }),
            false => Err("it is not an object with named fields".into()),
        };
        if let Err(why) = read {
            wrong = Some(Unread::new(format!("row {count} of {path} cannot be read: {why}")));
        }
        stopped = wrong.is_some() || !row(count, &fields);
        !stopped
    };
    let mut json = Json::from_reader(raw);
    let result = match layout {
        Layout::Lines => {
            let mut lines = json.into_iter::<Box<RawValue>>();
            loop {
                match lines.next() {
                    None => break Ok(()),
                    Some(Err(e)) => break Err(e),
                    Some(Ok(element)) if !each(&element) => break Ok(()),
                    Some(Ok(_)) => {}
                }
            }
        }
        Layout::List => {
            Walk { path: "", each: &mut each }.deserialize(&mut json).and_then(|()| json.end())
        }
        Layout::Inside(list) => {
            Walk { path: list, each: &mut each }.deserialize(&mut json).and_then(|()| json.end())
        }
    };
    if let Some(wrong) = wrong {
        return Err(wrong);
    }
    if !stopped {
        result.map_err(|e| bad(path, e))?;
    }
    Ok(count)
}

/// The value of one field.
enum Held {
    Blank,
    Number(f64),
    /// A whole number that may have more digits than a number keeps, and its text.
    Long(f64, String),
    Bool(bool),
    Text(String),
    /// An object, whose fields come after it.
    Object,
    /// A list, or an object too far inside.
    List,
    Bad,
}

impl Held {
    fn kept(&self) -> Kept<'_> {
        match self {
            Self::Blank => Kept::Blank,
            Self::Number(n) | Self::Long(n, _) => Kept::Number(*n),
            Self::Bool(b) => Kept::Bool(*b),
            Self::Text(text) => Kept::Text(text),
            Self::Object | Self::List => Kept::Error(ErrorCode::Value),
            Self::Bad => Kept::Error(ErrorCode::Num),
        }
    }
}

/// The fields of an object in their order, and those of the objects inside it.
fn read(
    object: &RawValue,
    at: &str,
    depth: usize,
    out: &mut Vec<(String, Held)>,
) -> serde_json::Result<()> {
    let Fields(fields) = serde_json::from_str(object.get())?;
    for (key, value) in fields {
        let name = inside(at, &key);
        let text = value.get();
        let held = match text.as_bytes().first() {
            Some(b'n') => Held::Blank,
            Some(b't') => Held::Bool(true),
            Some(b'f') => Held::Bool(false),
            Some(b'"') => Held::Text(serde_json::from_str(text)?),
            Some(b'{') if depth < DEEPEST => {
                out.push((name.clone(), Held::Object));
                read(value, &name, depth + 1, out)?;
                continue;
            }
            Some(b'{' | b'[') => Held::List,
            _ => match text.parse::<f64>() {
                Ok(n) if n.is_finite() && n.fract() == 0.0 && n.abs() >= LONG => {
                    Held::Long(n, text.to_string())
                }
                Ok(n) if n.is_finite() => Held::Number(n),
                _ => Held::Bad,
            },
        };
        out.push((name, held));
    }
    Ok(())
}

/// The fields of an object, with those that it has twice.
struct Fields<'a>(Vec<(String, &'a RawValue)>);

impl<'de: 'a, 'a> serde::Deserialize<'de> for Fields<'a> {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        struct All;
        impl<'de> Visitor<'de> for All {
            type Value = Fields<'de>;

            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("an object")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut fields = Vec::new();
                while let Some(field) = map.next_entry()? {
                    fields.push(field);
                }
                Ok(Fields(fields))
            }
        }
        from.deserialize_map(All)
    }
}

fn twice(fields: &[(String, Held)]) -> Option<&str> {
    // Few fields are quicker to compare than to hash.
    if fields.len() <= 32 {
        let mut each = fields.iter().enumerate();
        let same = each.find(|(i, (name, _))| fields[..*i].iter().any(|(other, _)| other == name));
        return same.map(|(_, (name, _))| name.as_str());
    }
    let mut seen = std::collections::HashSet::new();
    fields.iter().map(|(name, _)| name.as_str()).find(|name| !seen.insert(*name))
}

/// What is known of a column after going through the file.
#[derive(Default)]
struct Seen {
    name: String,
    values: Typed,
    /// The rows that have a value for it, or `null`.
    rows: u64,
    lists: u64,
    objects: u64,
    /// The first long number as a number shows it, and as the file has it.
    long: Option<(String, String)>,
}

struct Survey {
    columns: Vec<(String, Column)>,
    rows: u64,
    /// The columns that are left out because they hold lists.
    nested: Vec<String>,
}

/// Goes through the whole file, since a field can come up for the first time in the last row.
fn survey(file: &Path, path: &str, layout: &Layout, empty: &[String]) -> Result<Survey, Unread> {
    let mut columns: Vec<Seen> = Vec::new();
    let mut places: HashMap<String, usize> = HashMap::new();
    let count = rows(file, path, layout, |_, fields| {
        for (i, (name, held)) in fields.iter().enumerate() {
            // Most rows have the same fields in the same order.
            let place = match columns.get(i) {
                Some(column) if column.name == *name => i,
                _ => *places.entry(name.clone()).or_insert_with(|| {
                    columns.push(Seen { name: name.clone(), ..Seen::default() });
                    columns.len() - 1
                }),
            };
            let column = &mut columns[place];
            column.rows += 1;
            match held {
                Held::Object => column.objects += 1,
                Held::List => column.lists += 1,
                Held::Long(n, text) if column.long.is_none() => {
                    column.long = Some((n.to_string(), text.clone()));
                }
                _ => {}
            }
            column.values.see(held.kept(), empty);
        }
        columns.len() <= MOST_COLUMNS
    })?;
    if columns.len() > MOST_COLUMNS {
        return Err(Unread::new(format!(
            "{path} has more than {MOST_COLUMNS} different fields, so its names seem to be data"
        )));
    }
    let mut nested = Vec::new();
    let mut found = Vec::new();
    for column in columns {
        let mut own = column.values.finish();
        if own.values == 0 && column.lists + column.objects > 0 {
            if column.lists > 0 {
                nested.push(column.name);
            }
            continue;
        }
        own.blanks += count - column.rows;
        if let Some((shown, text)) = column.long {
            if own.doubt == Some(too_long(&shown)) {
                own.doubt = Some(too_long(&text));
            }
            own.examples.iter_mut().filter(|e| **e == shown).for_each(|e| e.clone_from(&text));
        }
        if column.lists + column.objects > 0 {
            let what = if column.lists > 0 { "lists" } else { "objects" };
            own.doubt.get_or_insert_with(|| {
                format!("some of its values are {what}, which a cell cannot hold")
            });
        }
        found.push((column.name, own));
    }
    Ok(Survey { columns: found, rows: count, nested })
}

pub fn discover(file: &Path, source: &SourceFile, empty: &[String]) -> Result<Found, Unread> {
    let layout = layout(file, source)?;
    let mut source = source.clone();
    source.sheet = match &layout {
        Layout::Inside(list) => Some(list.clone()),
        _ => None,
    };
    let Survey { columns, rows, nested } = survey(file, &source.path, &layout, empty)?;
    let mut notes = Vec::new();
    if !nested.is_empty() {
        notes.push(format!(
            "Left out, because a cell cannot hold what is in them: {}.",
            nested.join(", ")
        ));
    }
    Ok(Found { source, columns, rows, notes })
}

/// The names in the file of the wanted columns.
fn names(
    file: &Path,
    path: &str,
    layout: &Layout,
    wanted: &[Wanted],
) -> Result<Vec<String>, Unread> {
    let mut all_there = false;
    rows(file, path, layout, |_, fields| {
        let there = |header: &String| {
            let held = fields.iter().find(|(name, _)| name == header).map(|(_, held)| held);
            held.is_some_and(|held| !matches!(held, Held::Object | Held::List))
        };
        all_there = wanted.iter().all(|column| there(&column.header));
        false
    })?;
    if all_there {
        return Ok(wanted.iter().map(|column| column.header.clone()).collect());
    }
    // A field that no row has any more must not come out as a column of blanks.
    let all = survey(file, path, layout, &[])?.columns;
    let all: Vec<String> = all.into_iter().map(|(name, _)| name).collect();
    let places = places(path, all.clone(), wanted)?;
    Ok(places.into_iter().map(|place| all[place].clone()).collect())
}

pub fn scan(file: &Path, from: &Reads, columns: &mut [Wanted], row: Row) -> Result<(), Unread> {
    let path = &from.source.path;
    let layout = layout(file, &from.source)?;
    let names = if columns.is_empty() { vec![] } else { names(file, path, &layout, columns)? };
    // Where each column was in the row before.
    let mut before = vec![0; names.len()];
    let mut spare = vec![String::new(); names.len()];
    rows(file, path, &layout, |at, fields| {
        for (name, place) in names.iter().zip(&mut before) {
            if fields.get(*place).is_none_or(|(own, _)| own != name) {
                *place = fields.iter().position(|(own, _)| own == name).unwrap_or(usize::MAX);
            }
        }
        let each = columns.iter_mut().zip(&before).zip(&mut spare);
        let values: Vec<Datum> = each
            .map(|((column, place), spare)| {
                let Some((_, held)) = fields.get(*place) else { return Datum::Blank };
                match (held, column.reading.kind) {
                    (Held::Long(_, text), DataType::Text) => Datum::Text(text),
                    (Held::Long(n, text), DataType::Number) if n.abs() >= EXACT => {
                        column.remark(|| {
                            format!(
                                "`{text}` is too long to be kept exactly; choose text if it is a code"
                            )
                        });
                        Datum::Number(*n)
                    }
                    (Held::Object | Held::List, _) => {
                        column.misses(at, if matches!(held, Held::List) { "[…]" } else { "{…}" });
                        Datum::Error(ErrorCode::Value)
                    }
                    _ => column.typed(at, held.kept(), &from.empty, spare),
                }
            })
            .collect();
        row(&values)
    })?;
    Ok(())
}
