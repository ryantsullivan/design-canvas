//! What the model and the tables say together: names, links and ways between tables, and the date that each
//! table goes by.

use std::collections::HashMap;
use std::sync::Arc;

use serde::Serialize;

use crate::calendar::{MONTHS, Unit, WEEKDAYS};
use crate::compile::{Compiler, Row};
use crate::error::{Code, Problem, Result, fail};
use crate::lines::{Link, Metric, Model};
use crate::number::Number;
use crate::ops::{self, Sort};
use crate::question::Value;
use crate::rows::Kept;
use crate::syntax::{Expr, FieldName, Function};
use crate::table::{Codes, Col, Kind, Map, NONE, Table, same_name};

/// The parts of the calendar that a question can name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Part {
    Date,
    Week,
    Month,
    Quarter,
    Year,
    MonthOfYear,
    QuarterOfYear,
    Season,
    Weekday,
}

pub(crate) const PARTS: [(&str, Part); 9] = [
    ("Date", Part::Date),
    ("Week", Part::Week),
    ("Month", Part::Month),
    ("Quarter", Part::Quarter),
    ("Year", Part::Year),
    ("Month of year", Part::MonthOfYear),
    ("Quarter of year", Part::QuarterOfYear),
    ("Season", Part::Season),
    ("Weekday", Part::Weekday),
];

impl Part {
    /// The length of time that this divides the calendar into.
    pub fn unit(self) -> Option<Unit> {
        Some(match self {
            Part::Date => Unit::Day,
            Part::Week => Unit::Week,
            Part::Month | Part::MonthOfYear => Unit::Month,
            Part::Quarter | Part::QuarterOfYear => Unit::Quarter,
            Part::Year => Unit::Year,
            Part::Season | Part::Weekday => return None,
        })
    }

    pub fn of(unit: Unit) -> Part {
        match unit {
            Unit::Day => Part::Date,
            Unit::Week => Part::Week,
            Unit::Month => Part::Month,
            Unit::Quarter => Part::Quarter,
            Unit::Year => Part::Year,
        }
    }

    pub fn name(self) -> &'static str {
        PARTS.iter().find(|(_, part)| *part == self).map_or("", |(name, _)| name)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Field {
    /// Table and column.
    Own(usize, usize),
    Calendar(Part),
}

pub(crate) const CALENDAR: &str = "Calendar";

/// A link between two tables that are there.
pub(crate) struct Way {
    /// Its place among the links of the model.
    pub line: usize,
    pub from: usize,
    pub to: usize,
    /// `usize::MAX` is no column, but a part of the calendar.
    pub from_columns: Vec<usize>,
    pub to_columns: Vec<usize>,
    /// For each row of `from` the row of `to`, or `NONE`. Empty when one can have more than one.
    pub rows: Arc<Vec<u32>>,
    pub several: Option<Several>,
    /// Of a link that goes both ways.
    pub both: bool,
    /// Against the direction in which it is written.
    pub back: bool,
    pub report: LinkReport,
}

impl Way {
    /// As it is written, from many rows to one.
    fn is_down(&self) -> bool {
        !self.back && self.several.is_none()
    }
}

/// The rows of a table by what they are linked by.
pub(crate) struct Several {
    /// For each row of the first table what it is linked by, or `NONE`.
    pub key: Vec<u32>,
    /// Where the rows of each key begin in the list, and where the last ends.
    pub start: Vec<u32>,
    pub rows: Vec<u32>,
}

/// How well a link fits the rows.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LinkReport {
    pub link: String,
    /// The rows of the first table.
    pub rows: usize,
    /// Those with no match in the second. They count under a blank.
    pub unmatched: usize,
    /// Some of the values that have no match.
    pub examples: Vec<String>,
    /// Of a link that goes both ways: how many rows of the first table match more than one of the second.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub several: Option<usize>,
    /// The most rows that one of them matches.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub most: Option<usize>,
    /// The same link from its second table to its first.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub back: Option<Box<LinkReport>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<Problem>,
}

#[derive(Default)]
pub(crate) struct Schema {
    pub model: Model,
    pub tables: Vec<Table>,
    pub ways: Vec<Way>,
    /// For each table, the date column it goes by, which can be in a table it is linked to.
    pub dates: Vec<Result<(usize, usize)>>,
    /// Fields that the model works out and that cannot be, and why.
    pub wrong: Vec<(FieldName, Problem)>,
    /// The bands that a field is divided into, in the order in which its formula names them.
    bands: Vec<((usize, usize), Vec<String>)>,
    names: HashMap<String, usize>,
    /// The tables of the model whose rows are not there, in lower case, and with them all links between tables. Nothing
    /// when all are there.
    absent: Vec<String>,
    leads: Vec<(String, String, bool)>,
    /// The inputs that the question of now moved.
    pub moved: Vec<(String, Number)>,
}

/// The fields of one side of a link, with a value for each row.
#[derive(Default)]
struct Side {
    table: usize,
    columns: Vec<usize>,
    values: Vec<Arc<Col>>,
    /// The weekdays or months that short forms stand for.
    names: Vec<Option<&'static [&'static str]>>,
}

impl Side {
    fn shown(&self, row: usize) -> String {
        let one = |values: &Arc<Col>| match values.get(row) {
            Value::Blank => "a blank".to_string(),
            value => key_text(&value)[1..].to_string(),
        };
        self.values.iter().map(one).collect::<Vec<_>>().join(", ")
    }
}

fn report(from: &Side, link: String, matched: &[bool]) -> LinkReport {
    let mut examples: Vec<String> = Vec::new();
    for (row, _) in matched.iter().enumerate().filter(|(_, matched)| !**matched) {
        let text = from.shown(row);
        if !examples.contains(&text) {
            examples.push(text);
            if examples.len() == 5 {
                break;
            }
        }
    }
    LinkReport {
        link,
        rows: matched.len(),
        unmatched: matched.iter().filter(|matched| !**matched).count(),
        examples,
        several: None,
        most: None,
        back: None,
        problem: None,
    }
}

impl Schema {
    /// After a change of the model or of a table.
    pub fn prepare(&mut self) -> Vec<LinkReport> {
        self.names.clear();
        for (i, metric) in self.model.metrics.iter().enumerate() {
            self.names.entry(metric.name.to_lowercase()).or_insert(i);
        }
        self.find_absent();
        self.ways.clear();
        self.bands.clear();
        self.tables.iter_mut().for_each(|table| table.columns.truncate(table.own));
        self.dates = (0..self.tables.len()).map(|t| self.find_date(t, 0)).collect();
        self.wrong = Vec::new();
        let mut waiting = self.fields_to_work_out();

        // A link can need a field that is worked out, a field can need a link, and either can need the date of its
        // table. So whatever can be done is done, until nothing more can.
        let links = std::mem::take(&mut self.model.links);
        let mut broken: Vec<Option<Problem>> = vec![None; links.len()];
        loop {
            let mut more = false;
            for (i, link) in links.iter().enumerate() {
                if self.ways.iter().any(|way| way.line == i) {
                    continue;
                }
                match self.follow(link, i) {
                    Ok(ways) => {
                        self.ways.extend(ways);
                        broken[i] = None;
                        more = true;
                    }
                    Err(problem) => broken[i] = Some(problem),
                }
            }
            ops::put_in_order(&mut self.ways, |a, b| a.line.cmp(&b.line));
            self.dates = (0..self.tables.len()).map(|t| self.find_date(t, 0)).collect();
            waiting.retain(|i| {
                let done = self.try_field(*i);
                more |= done;
                !done
            });
            let whole = waiting.is_empty() && broken.iter().all(Option::is_none);
            // Dates can still need what was worked out just now.
            if !more || (whole && self.model.fields.is_empty()) {
                break;
            }
        }
        self.model.links = links;
        // A field that waited for one further down now says what is wrong with that one.
        for _ in 0..waiting.len() {
            for i in &waiting {
                self.try_field(*i);
            }
        }
        self.look_again(&waiting);

        let report = |(link, problem): (&Link, Problem)| LinkReport {
            link: link.to_string(),
            rows: 0,
            unmatched: 0,
            examples: Vec::new(),
            several: None,
            most: None,
            back: None,
            problem: Some(problem),
        };
        let broken = self.model.links.iter().zip(broken).filter_map(|(l, p)| Some((l, p?)));
        self.ways
            .iter()
            .filter(|way| !way.back)
            .map(|way| way.report.clone())
            .chain(broken.map(report))
            .collect()
    }

    fn find_absent(&mut self) {
        let here = |name: &str| self.tables.iter().any(|t| same_name(&t.name, name));
        let lines = self.model.tables.iter().filter(|line| !here(&line.name));
        self.absent = lines.map(|line| line.name.to_lowercase()).collect();
        self.leads.clear();
        for link in self.model.links.iter().filter(|_| !self.absent.is_empty()) {
            let ends = (link.from_table().to_lowercase(), link.to_table().to_lowercase());
            if link.both {
                self.leads.push((ends.1.clone(), ends.0.clone(), true));
            }
            self.leads.push((ends.0, ends.1, link.both));
        }
    }

    /// Says that rows are not there yet, when the links of a table lead to a table without them, and from there on to `to`
    /// where it is given. With those rows there could be a way, or a second one, so an answer without them would be a guess.
    /// Looking for a date ends at a table that has one. A `plain` way takes no link that goes both ways.
    fn waits(&self, from: usize, to: Option<usize>, plain: bool) -> Option<Problem> {
        if self.absent.is_empty() || to == Some(from) {
            return None;
        }
        let around = |start: &str| {
            let mut all = vec![start.to_string()];
            let mut at = 0;
            while let Some(own) = all.get(at).cloned() {
                at += 1;
                let has_date = |t: &Table| {
                    let line = self.model.tables.iter().find(|line| same_name(&line.name, &t.name));
                    line.is_some_and(|line| line.date.is_some())
                        || t.columns.iter().any(|c| matches!(c.1, Kind::Date | Kind::DateTime))
                };
                let own_table = self.tables.iter().find(|t| same_name(&t.name, &own));
                if to.is_none() && at > 1 && own_table.is_some_and(has_date) {
                    continue;
                }
                let next = |lead: &&(String, String, bool)| lead.0 == own && !(plain && lead.2);
                for (_, next, _) in self.leads.iter().filter(next) {
                    if !all.contains(next) {
                        all.push(next.clone());
                    }
                }
            }
            all
        };
        let to = to.map(|to| self.tables[to].name.to_lowercase());
        let is_between = |name: &&String| {
            self.absent.contains(name) && to.as_ref().is_none_or(|to| around(name).contains(to))
        };
        let own = around(&self.tables[from].name.to_lowercase());
        own.iter().find(is_between).and_then(|name| self.table(name).err())
    }

    /// Those that have a name of their own in a table that is there. Until it is worked out, a field is wrong.
    fn fields_to_work_out(&mut self) -> Vec<usize> {
        let mut out = Vec::new();
        for (i, line) in self.model.fields.iter().enumerate() {
            let name = &line.name;
            let problem = match self.table(&name.table) {
                Err(problem) => problem,
                Ok(t) if self.tables[t].column(&name.field).is_some() => {
                    let message = format!(
                        "{} has a field {} already, so the one in the model cannot be worked out. Give it another name.",
                        name.table, name.field
                    );
                    Problem::new(Code::TwiceNamed, message)
                }
                Ok(_) => {
                    out.push(i);
                    let message = format!("{name} is made of itself, so it cannot be worked out.");
                    Problem::new(Code::Circular, message)
                }
            };
            self.wrong.push((name.clone(), problem.field(name)));
        }
        out
    }

    /// Works out a field of the model for every row of its table, if all that it needs is there.
    fn try_field(&mut self, i: usize) -> bool {
        let line = &self.model.fields[i];
        let name = line.name.clone();
        let found = self.table(&name.table).and_then(|table| {
            let (row, sort) = self.read_field(table, &line.is)?;
            let kind = match sort {
                Some(Sort::Text) => Kind::Text,
                Some(Sort::Bool) => Kind::Bool,
                Some(Sort::Date) => Kind::Date,
                Some(Sort::Time) => Kind::DateTime,
                Some(Sort::Number) | None => Kind::Number,
            };
            Ok((table, kind, Kept::default().column(self, table, &row)?))
        });
        match found {
            Ok((table, kind, column)) => {
                let bands = bands(&line.is);
                let columns = &mut self.tables[table].columns;
                if bands.len() > 1 {
                    self.bands.push(((table, columns.len()), bands));
                }
                columns.push((name.field.clone(), kind, column));
                self.wrong.retain(|(other, _)| !same_field(other, &name));
                true
            }
            Err(problem) => {
                let own = self.wrong.iter_mut().find(|(other, _)| same_field(other, &name));
                if let Some((_, wrong)) = own {
                    *wrong = not_worked_out(&name, problem);
                }
                false
            }
        }
    }

    fn read_field(&self, table: usize, is: &Expr) -> Result<(Row, Option<Sort>)> {
        let mut compiler = Compiler::new(self, &[], &[]);
        compiler.settled = true;
        let (row, sort) = compiler.row(is)?;
        let mut fields = Vec::new();
        row.fields(&mut fields);
        for field in fields {
            match field {
                Field::Own(to, _) => drop(self.single(table, to)?),
                Field::Calendar(_) => drop(self.dates[table].clone()?),
            }
        }
        Ok((row.careful(), sort))
    }

    /// A link that came later can make two ways of the one that a field took.
    fn look_again(&mut self, waiting: &[usize]) {
        loop {
            let bad = self.model.fields.iter().enumerate().find_map(|(i, line)| {
                if waiting.contains(&i) || self.wrong.iter().any(|(n, _)| same_field(n, &line.name))
                {
                    return None;
                }
                let table = self.table(&line.name.table).ok()?;
                let problem = self.read_field(table, &line.is).err()?;
                Some((line.name.clone(), not_worked_out(&line.name, problem)))
            });
            let Some(bad) = bad else { break };
            self.wrong.push(bad);
        }
    }

    fn follow(&self, link: &Link, line: usize) -> Result<Vec<Way>> {
        let from = self.table(link.from_table())?;
        let to = self.table(link.to_table())?;
        if from == to {
            return fail(Code::Unsupported, "A table cannot be linked to itself.");
        }
        let side = |table: usize, fields: &[FieldName]| -> Result<Side> {
            let mut side = Side { table, ..Side::default() };
            for name in fields {
                let field = self.field(name)?;
                side.columns.push(match field {
                    Field::Own(_, column) => column,
                    Field::Calendar(_) => usize::MAX,
                });
                side.names.push(match field {
                    Field::Calendar(Part::Weekday) => Some(&WEEKDAYS[..]),
                    Field::Calendar(Part::MonthOfYear) => Some(&MONTHS[..]),
                    _ => None,
                });
                side.values.push(Kept::default().column(self, table, &Row::Field(field))?);
            }
            Ok(side)
        };
        if link.from.len() != link.to.len() {
            return fail(Code::Syntax, "A link has as many fields of one table as of the other.");
        }
        let (from, to) = (side(from, &link.from)?, side(to, &link.to)?);
        let mut keys = self.keys(&from, &to);
        if !link.both {
            return Ok(vec![self.match_rows(from, to, &keys, line, link.to_string())]);
        }
        let there = self.match_many(&from, &to, &keys, line, link.to_string());
        keys = (keys.1, keys.0);
        let mut back = self.match_many(&to, &from, &keys, line, link.to_string());
        back.back = true;
        let mut there = there;
        there.report.back = Some(Box::new(back.report.clone()));
        Ok(vec![there, back])
    }

    /// What each row of both tables is linked by, as numbers that both share.
    fn keys(&self, from: &Side, to: &Side) -> (Vec<u32>, Vec<u32>) {
        // Each different value gets one number that both tables share.
        let mut shared: HashMap<String, u32> = HashMap::new();
        let mut from_keys = Vec::new();
        let mut to_keys = Vec::new();
        for (i, (a, b)) in from.values.iter().zip(&to.values).enumerate() {
            let (a, b) = (a.codes(), b.codes());
            // One file has `Mon` and the other `Monday`.
            let names = from.names[i].or_else(|| {
                let short = |names: &&[&'static str]| {
                    [&a, &b].iter().all(|codes| {
                        let mut all = codes.values.iter();
                        !codes.values.is_empty() && all.all(|v| full_name(names, v).is_some())
                    })
                };
                [&WEEKDAYS[..], &MONTHS[..]].into_iter().find(short)
            });
            let mut keys = |codes: Codes| -> Vec<u32> {
                let new: Vec<u32> = codes
                    .values
                    .iter()
                    .map(|value| {
                        let next = shared.len() as u32;
                        let name = names.and_then(|names| full_name(names, value));
                        let text = name.map_or_else(|| key_text(value), |name| format!("t{name}"));
                        *shared.entry(text).or_insert(next)
                    })
                    .collect();
                let of = |code: &u32| new.get(*code as usize).copied().unwrap_or(NONE);
                codes.codes.iter().map(of).collect()
            };
            from_keys.push(keys(a));
            to_keys.push(keys(b));
        }
        // More than one field together get one number again.
        let mut joined: Map<Vec<u32>, u32> = Map::default();
        let mut join = |mut keys: Vec<Vec<u32>>, table: usize| -> Vec<u32> {
            if keys.len() == 1 {
                return keys.swap_remove(0);
            }
            let one = |row: usize| {
                let own: Vec<u32> = keys.iter().map(|k| k[row]).collect();
                let next = joined.len() as u32;
                if own.contains(&NONE) { NONE } else { *joined.entry(own).or_insert(next) }
            };
            (0..self.tables[table].rows).map(one).collect()
        };
        (join(from_keys, from.table), join(to_keys, to.table))
    }

    /// Which rows of the second table each row of the first belongs to, where that can be many.
    fn match_many(
        &self,
        from: &Side,
        to: &Side,
        (key, to_keys): &(Vec<u32>, Vec<u32>),
        line: usize,
        link: String,
    ) -> Way {
        let last = key.iter().chain(to_keys).filter(|k| **k != NONE).max();
        let mut start = vec![0u32; last.map_or(0, |k| *k as usize + 1) + 1];
        for k in to_keys.iter().filter(|k| **k != NONE) {
            start[*k as usize + 1] += 1;
        }
        for i in 1..start.len() {
            start[i] += start[i - 1];
        }
        let mut next = start.clone();
        let mut rows = vec![0; start[start.len() - 1] as usize];
        for (row, k) in (0..).zip(to_keys).filter(|(_, k)| **k != NONE) {
            rows[next[*k as usize] as usize] = row;
            next[*k as usize] += 1;
        }
        let count = |k: &u32| match *k {
            NONE => 0,
            k => (start[k as usize + 1] - start[k as usize]) as usize,
        };
        let several = key.iter().filter(|k| count(k) > 1).count();
        let most = key.iter().map(count).max().unwrap_or(0);
        let mut ones = Vec::new();
        if several == 0 {
            let one =
                |k: &u32| if count(k) == 0 { NONE } else { rows[start[*k as usize] as usize] };
            ones = key.iter().map(one).collect();
        }
        let matched: Vec<bool> = key.iter().map(|k| count(k) > 0).collect();
        Way {
            line,
            from: from.table,
            to: to.table,
            from_columns: from.columns.clone(),
            rows: Arc::new(ones),
            several: (several > 0).then(|| Several { key: key.clone(), start, rows }),
            both: true,
            back: false,
            report: LinkReport {
                several: Some(several),
                most: Some(most),
                ..report(from, link, &matched)
            },
            to_columns: to.columns.clone(),
        }
    }

    fn match_rows(
        &self,
        from: Side,
        to: Side,
        (from_keys, to_keys): &(Vec<u32>, Vec<u32>),
        line: usize,
        link: String,
    ) -> Way {
        let mut problem = None;
        let last = to_keys.iter().filter(|k| **k != NONE).max();
        let mut one = vec![NONE; last.map_or(0, |k| *k as usize + 1)];
        for (row, k) in to_keys.iter().enumerate().filter(|(_, k)| **k != NONE) {
            let slot = &mut one[*k as usize];
            if *slot != NONE && problem.is_none() {
                let message = format!(
                    "{} has “{}” more than once, so {} cannot tell which of them it belongs to. If a row can belong to all of them, write the link with “<->”.",
                    self.tables[to.table].name,
                    to.shown(row),
                    self.tables[from.table].name,
                );
                problem = Some(Problem::new(Code::RepeatedKey, message));
            }
            *slot = row as u32;
        }
        let rows: Vec<u32> =
            from_keys.iter().map(|k| one.get(*k as usize).copied().unwrap_or(NONE)).collect();
        let matched: Vec<bool> = rows.iter().map(|to| *to != NONE).collect();
        let report = LinkReport { problem, ..report(&from, link, &matched) };
        Way {
            line,
            from: from.table,
            to: to.table,
            from_columns: from.columns,
            to_columns: to.columns,
            rows: Arc::new(rows),
            several: None,
            both: false,
            back: false,
            report,
        }
    }

    pub fn table(&self, name: &str) -> Result<usize> {
        self.tables.iter().position(|t| same_name(&t.name, name)).ok_or_else(|| {
            let known = self.model.tables.iter().find(|t| same_name(&t.name, name));
            if let Some(line) = known {
                // A page looks for this sentence, to say more about that table.
                Problem::new(Code::NoData, format!("The rows of {} are not there yet.", line.name))
            } else {
                Problem::new(Code::UnknownName, format!("There is no table {name}."))
            }
        })
    }

    pub fn field(&self, name: &FieldName) -> Result<Field> {
        let unknown = || {
            let message = format!("{} has no field {}.", name.table, name.field);
            Err(Problem::new(Code::UnknownName, message).field(name))
        };
        if same_name(&name.table, CALENDAR) {
            let part = PARTS.iter().find(|(own, _)| same_name(own, &name.field));
            return part.map_or_else(unknown, |(_, part)| Ok(Field::Calendar(*part)));
        }
        let table = self.table(&name.table).map_err(|p| p.field(name))?;
        if let Some((_, problem)) = self.wrong.iter().find(|(wrong, _)| same_field(wrong, name)) {
            return Err(problem.clone());
        }
        let column = self.tables[table].column(&name.field);
        column.map_or_else(unknown, |column| Ok(Field::Own(table, column)))
    }

    pub fn name(&self, field: Field) -> FieldName {
        let (table, field) = match field {
            Field::Own(t, c) => (self.tables[t].name.clone(), self.tables[t].columns[c].0.clone()),
            Field::Calendar(part) => (CALENDAR.to_string(), part.name().to_string()),
        };
        FieldName { table, field }
    }

    pub fn sort(&self, field: Field) -> Sort {
        match field {
            Field::Own(t, c) => match self.tables[t].columns[c].1 {
                Kind::Number | Kind::Decimal => Sort::Number,
                Kind::Text => Sort::Text,
                Kind::Bool => Sort::Bool,
                Kind::Date => Sort::Date,
                Kind::DateTime => Sort::Time,
            },
            Field::Calendar(Part::Year) => Sort::Number,
            Field::Calendar(Part::Date | Part::Week | Part::Month | Part::Quarter) => Sort::Date,
            Field::Calendar(_) => Sort::Text,
        }
    }

    /// The order that the model gives to the values of a field.
    pub fn stages(&self, field: Field) -> Option<&[String]> {
        let one = self.canonical(field, &[]);
        let own = |f: &FieldName| self.field(f).is_ok_and(|f| self.canonical(f, &[]) == one);
        self.model.stages.iter().find(|s| own(&s.field)).map(|s| &s.values[..])
    }

    /// The order in which an answer shows the values of a field that has one: its stages, or its bands.
    pub fn order(&self, field: Field) -> Option<&[String]> {
        let bands = || self.bands.iter().find(|(own, _)| Field::Own(own.0, own.1) == field);
        self.stages(field).or_else(|| bands().map(|(_, bands)| &bands[..]))
    }

    /// An input under its one name, and what it is now.
    pub fn input(&self, name: &str) -> Option<(&str, Number)> {
        let own = self.model.inputs.iter().find(|input| same_name(&input.name, name))?;
        let moved = self.moved.iter().find(|(name, _)| *name == own.name);
        Some((&own.name, moved.map_or(own.start, |(_, value)| *value)))
    }

    /// Moves the inputs to what a question says, and all others back to their start.
    pub fn move_inputs(&mut self, to: &serde_json::Map<String, serde_json::Value>) -> Result<()> {
        self.moved.clear();
        for (name, value) in to {
            let Some(own) = self.model.inputs.iter().find(|input| same_name(&input.name, name))
            else {
                return fail(Code::UnknownName, format!("There is no input {name}."));
            };
            let value = value.as_f64().map(Number::from_f64).filter(|value| own.has(*value));
            let Some(value) = value else {
                let message =
                    format!("{} takes a number from {} to {}.", own.name, own.lowest, own.highest);
                return fail(Code::WrongType, message);
            };
            self.moved.push((own.name.clone(), value));
        }
        Ok(())
    }

    pub fn metric(&self, name: &str) -> Option<&Metric> {
        self.names.get(&name.to_lowercase()).map(|i| &self.model.metrics[*i])
    }

    /// The links that lead from one table to another, where each row belongs to one row.
    pub fn single(&self, from: usize, to: usize) -> Result<Vec<usize>> {
        let path = self.path(from, to)?;
        if path.iter().any(|way| self.ways[*way].several.is_some()) {
            let (a, b) = (&self.tables[from].name, &self.tables[to].name);
            let message = format!(
                "A row of {a} can belong to more than one of {b}. So a field of {b} can divide and filter {a}, but it has no single value for a row."
            );
            return fail(Code::Several, message);
        }
        Ok(path)
    }

    /// The links that lead from one table to another. Those that lead to one row go first: a link that goes both ways
    /// never changes a number that was there without it.
    pub fn path(&self, from: usize, to: usize) -> Result<Vec<usize>> {
        fn go(
            s: &Schema,
            at: usize,
            to: usize,
            plain: bool,
            path: &mut Vec<usize>,
            all: &mut Vec<Vec<usize>>,
        ) {
            if at == to {
                all.push(path.clone());
                return;
            }
            for (i, way) in s.ways.iter().enumerate() {
                let seen = path.iter().any(|w| s.ways[*w].from == way.to);
                if way.from == at && !seen && !(plain && way.both) && all.len() < 2 {
                    path.push(i);
                    go(s, way.to, to, plain, path, all);
                    path.pop();
                }
            }
        }
        let mut all = Vec::new();
        go(self, from, to, true, &mut Vec::new(), &mut all);
        let plain = !all.is_empty();
        if !plain {
            if let Some(problem) = self.waits(from, Some(to), true) {
                return Err(problem);
            }
            go(self, from, to, false, &mut Vec::new(), &mut all);
        }
        let (a, b) = (&self.tables[from].name, &self.tables[to].name);
        if all.len() > 1 {
            return fail(
                Code::TwoWays,
                format!(
                    "Two ways lead from {a} to {b}, and they can give different answers. Take one of the links out."
                ),
            );
        }
        if let Some(problem) = self.waits(from, Some(to), plain) {
            return Err(problem);
        }
        let Some(path) = all.pop() else {
            return fail(Code::NoLink, format!("{a} has no link to {b}."));
        };
        for way in &path {
            if let Some(problem) = &self.ways[*way].report.problem {
                return Err(problem.clone());
            }
        }
        Ok(path)
    }

    fn find_date(&self, table: usize, depth: usize) -> Result<(usize, usize)> {
        let own = &self.tables[table];
        let line = self.model.tables.iter().find(|t| same_name(&t.name, &own.name));
        let is_date =
            |t: usize, c: usize| matches!(self.tables[t].columns[c].1, Kind::Date | Kind::DateTime);
        if let Some(date) = line.and_then(|line| line.date.as_ref()) {
            let found = match crate::parse::field(date) {
                Ok(field) => self.field(&field)?,
                Err(_) => match own.column(date) {
                    Some(column) => Field::Own(table, column),
                    None => {
                        let message = format!("{} has no field {date}.", own.name);
                        return fail(Code::UnknownName, message);
                    }
                },
            };
            return match found {
                Field::Own(t, c) if is_date(t, c) => {
                    self.single(table, t)?;
                    Ok((t, c))
                }
                _ => fail(Code::WrongType, format!("{date} is no date.")),
            };
        }
        let mut dates = (0..own.own).filter(|c| is_date(table, *c));
        match (dates.next(), dates.next()) {
            (Some(one), None) => return Ok((table, one)),
            (Some(a), Some(b)) => {
                let message = format!(
                    "{} has more than one date, such as {} and {}. Say which one it goes by.",
                    own.name, own.columns[a].0, own.columns[b].0
                );
                return fail(Code::NoDate, message);
            }
            _ => {}
        }
        if let Some(problem) = self.waits(table, None, true) {
            return Err(problem);
        }
        // The lines of an order go by the date of the order.
        let mut found = Vec::new();
        for way in self.ways.iter().filter(|w| w.from == table && w.is_down() && depth < 8) {
            if let Ok(date) = self.find_date(way.to, depth + 1) {
                found.push(date);
            }
        }
        match found[..] {
            [date] => {
                self.single(table, date.0)?;
                Ok(date)
            }
            [] => fail(Code::NoDate, format!("{} has no date.", own.name)),
            _ => {
                let message = format!(
                    "{} has no date of its own, and more than one of its links leads to one. Say which one it goes by.",
                    own.name
                );
                fail(Code::NoDate, message)
            }
        }
    }

    /// Whether a field is the date that a table goes by. One that the table has no way to counts too when it is
    /// the date of the table it is in: targets can be asked for by the date of the sales.
    fn is_date_of(&self, field: (usize, usize), table: usize) -> bool {
        self.dates[table] == Ok(field)
            || (self.dates[field.0] == Ok(field)
                && self.path(table, field.0).is_err_and(|p| p.code == Code::NoLink))
    }

    /// The same field under its one name: a key counts as the field that it leads to, and a date as the
    /// calendar's when all of these tables go by it. The day a shop opened is a date of its own for its sales.
    pub fn canonical(&self, field: Field, tables: &[usize]) -> Field {
        let Field::Own(mut table, mut column) = field else { return field };
        if self.dates[table] == Ok((table, column))
            && tables.iter().all(|t| self.is_date_of((table, column), *t))
        {
            return Field::Calendar(Part::Date);
        }
        for _ in 0..self.ways.len() {
            let next = self
                .ways
                .iter()
                .find(|w| w.from == table && !w.both && w.from_columns[..] == [column]);
            let Some(way) = next else { break };
            (table, column) = (way.to, way.to_columns[0]);
        }
        Field::Own(table, column)
    }
}

pub(crate) fn same_field(a: &FieldName, b: &FieldName) -> bool {
    same_name(&a.table, &b.table) && same_name(&a.field, &b.field)
}

/// What is wrong with a field, or with the one that it needs.
fn not_worked_out(name: &FieldName, problem: Problem) -> Problem {
    const SAYS: &str = "cannot be worked out";
    if problem.message.contains(SAYS) {
        return problem.field(name);
    }
    Problem { message: format!("{name} {SAYS}. {}", problem.message), ..problem }.field(name)
}

/// `Monday` for `Mon`, `mon.` or `Monday`.
fn full_name(names: &[&'static str], value: &Value) -> Option<&'static str> {
    let Value::Text(text) = value else { return None };
    let text = text.trim().trim_end_matches('.').to_lowercase();
    let own = |name: &&&str| text.len() > 2 && name.to_lowercase().starts_with(&text);
    names.iter().find(own).copied()
}

/// `"Small"`, `"Large"` in `IF(Orders[Units] < 10, "Small", "Large")`.
fn bands(is: &Expr) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut rest = Some(is);
    while let Some(x) = rest {
        let (band, next) = match x {
            Expr::Call(Function::If, args) => (args.get(1), args.get(2)),
            last => (Some(last), None),
        };
        match band {
            Some(Expr::Text(text)) if out.contains(text) => {}
            Some(Expr::Text(text)) => out.push(text.clone()),
            _ => return Vec::new(),
        }
        rest = next;
    }
    out
}

/// One text for each value, the same in every table.
fn key_text(value: &Value) -> String {
    match value {
        Value::Number(n) => format!("n{n}"),
        Value::Text(text) => format!("t{text}"),
        Value::Bool(yes) => format!("b{yes}"),
        Value::Date(day) => format!("d{}", crate::calendar::write_day(*day)),
        Value::Time(t) => format!("d{}", crate::question::write_time(*t)),
        _ => "x".to_string(),
    }
}
