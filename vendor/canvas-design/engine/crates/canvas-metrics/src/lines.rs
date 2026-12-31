//! The lines of a model: one for each table, link, metric, check and season, and one for the calendar. The
//! file they stand in is somebody else's; here is only what a line says.

use std::fmt::{self, Display, Formatter};

use serde::{Deserialize, Serialize};

use crate::calendar::{Calendar, Day, MONTHS, Pattern, Season, WEEKDAYS, write_day};
use crate::error::{Code, Problem, Result, fail};
use crate::number::Number;
use crate::parse::{Token, Tokens};
use crate::scenarios::{BASE, YOURS};
use crate::schema::CALENDAR;
use crate::syntax::{Expr, FieldName, number_text, plain_name, quoted, table_name};
use crate::table::same_name;

/// `table Sales from shops-2026.sheet!Sales date:Date`
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct TableLine {
    pub name: String,
    /// Where its rows come from, in the words of whoever reads them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
    /// The date that the calendar goes by. Not needed when the table has only one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
}

/// `link Sales[Shop] -> Shops[Shop]`: each row of the first table belongs to one row of the second. With `<->` a row of
/// either table can belong to many of the other.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Link {
    pub from: Vec<FieldName>,
    pub to: Vec<FieldName>,
    /// Many to many.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub both: bool,
}

/// How a number is shown.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Format {
    pub kind: Shown,
    /// Decimals. The kind has its own when none are given.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub places: Option<u8>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shown {
    #[default]
    Number,
    Currency,
    Percent,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Good {
    Up,
    Down,
}

/// `gap = revenue - target "Against target" currency good:up`
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Metric {
    pub name: String,
    pub is: Expr,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<Format>,
    /// Whether more of it is better.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub good: Option<Good>,
    /// What it means, in a sentence.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// `check revenue = 1082292 WHERE Calendar[Year] = 2026`: a number that somebody knows.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Check {
    pub is: Expr,
    /// The number as it is written. The answer is compared to as many decimals as this has.
    pub known: String,
    #[serde(default, rename = "where", skip_serializing_if = "Option::is_none")]
    pub filter: Option<Expr>,
}

/// `stages People[Reached] "Applied" > "Interview" > "Hired"`: the values of a field in their own order.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stages {
    pub field: FieldName,
    pub values: Vec<String>,
}

/// `Tickets[Days open] = Tickets[Closed] - Tickets[Opened]`: a field that is worked out for each row.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FieldLine {
    pub name: FieldName,
    pub is: Expr,
    /// What it means, in a sentence.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Holds {
    Number,
    Text,
    Date,
    Bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum First {
    Day,
    Month,
}

/// `column Orders[Placed] is date, day first`: what somebody said that a column of a file holds, where its texts
/// can mean two things. It is for whoever reads the file. The engine takes a table as it comes.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ColumnLine {
    pub field: FieldName,
    pub is: Holds,
    /// What comes first in a date such as 03/04/2027.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first: Option<First>,
    /// Its numbers have a comma before the decimals: `1.250,75`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub comma: bool,
    /// Texts that stand for nothing, such as `n/a`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub empty: Vec<String>,
}

/// `input price_rise = 0 from -0.2 to 0.3 step 0.01 "Price rise" percent`: a number that a reader can move, for
/// metrics to count with.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Input {
    pub name: String,
    /// What it is until somebody moves it.
    #[serde(with = "number_text")]
    pub start: Number,
    #[serde(with = "number_text")]
    pub lowest: Number,
    #[serde(with = "number_text")]
    pub highest: Number,
    #[serde(with = "number_text")]
    pub step: Number,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<Format>,
    /// What it means, in a sentence.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// `scenario "Careful" price_rise 0.02, shops 11`: values for some of the inputs, kept under a name.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Scenario {
    pub name: String,
    pub set: Vec<Moved>,
}

/// An input and where a scenario moves it. The others stay at their start.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Moved {
    pub input: String,
    #[serde(with = "number_text")]
    pub to: Number,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Line {
    Table(TableLine),
    Link(Link),
    Metric(Metric),
    Input(Input),
    Scenario(Scenario),
    Field(FieldLine),
    Column(ColumnLine),
    Check(Check),
    /// Its seasons stand on lines of their own.
    Calendar(Calendar),
    Season(Season),
    Stages(Stages),
    /// `currency EUR`: what amounts of money are in, as three letters.
    Currency(String),
}

/// Everything that a model says, but for what other code keeps in it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Model {
    pub tables: Vec<TableLine>,
    pub links: Vec<Link>,
    pub metrics: Vec<Metric>,
    pub checks: Vec<Check>,
    pub calendar: Calendar,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub inputs: Vec<Input>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub scenarios: Vec<Scenario>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<FieldLine>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub columns: Vec<ColumnLine>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stages: Vec<Stages>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub currency: Option<String>,
}

impl Line {
    pub fn read(text: &str) -> Result<Line> {
        // Where a table comes from is no formula, so it is cut out first.
        let trimmed = text.trim();
        if trimmed.get(..6).is_some_and(|w| w.eq_ignore_ascii_case("table ")) {
            return table(trimmed[6..].trim()).map(Line::Table);
        }
        let mut t = Tokens::read(text)?;
        if t.at_field() {
            return field(&mut t).map(Line::Field);
        }
        if t.begins("COLUMN") {
            return column(&mut t).map(Line::Column);
        }
        if t.word("LINK") {
            return link(&mut t).map(Line::Link);
        }
        if t.word("CHECK") {
            return check(&mut t).map(Line::Check);
        }
        if t.word("CALENDAR") {
            return calendar(&mut t).map(Line::Calendar);
        }
        if t.word("SEASON") {
            let Token::Text(name) = t.take() else {
                return fail(
                    Code::Syntax,
                    "A season has its name in quotes, then its first and last day.",
                );
            };
            let from = date(&mut t)?;
            t.need_word("TO")?;
            let to = date(&mut t)?;
            t.end()?;
            if to < from {
                return fail(Code::Syntax, format!("{name} ends before it begins."));
            }
            return Ok(Line::Season(Season { name, from, to }));
        }
        if t.begins("STAGES") {
            return stages(&mut t).map(Line::Stages);
        }
        if t.begins("INPUT") {
            return input(&mut t).map(Line::Input);
        }
        if t.begins("SCENARIO") {
            return scenario(&mut t).map(Line::Scenario);
        }
        if t.begins("CURRENCY") {
            return match t.take() {
                Token::Word(code, false) if is_currency(&code) => {
                    t.end()?;
                    Ok(Line::Currency(code.to_ascii_uppercase()))
                }
                _ => fail(Code::Syntax, "A currency has three letters, as in currency EUR."),
            };
        }
        metric(&mut t).map(Line::Metric)
    }
}

pub(crate) fn is_currency(code: &str) -> bool {
    code.len() == 3 && code.bytes().all(|b| b.is_ascii_alphabetic())
}

fn field(t: &mut Tokens) -> Result<FieldLine> {
    let name = t.field()?;
    if same_name(&name.table, CALENDAR) {
        return fail(Code::Syntax, "The calendar has its own fields. Give the new one to a table.");
    }
    t.need_sign("=")?;
    let is = t.expr()?;
    let mut note = None;
    options(t, |option, t| match (option, t.take()) {
        ("note", Token::Text(text)) => {
            note = Some(text);
            Ok(())
        }
        _ => fail(Code::Syntax, "A field ends with its formula, or with note:\"…\"."),
    })?;
    Ok(FieldLine { name, is, note })
}

fn column(t: &mut Tokens) -> Result<ColumnLine> {
    const KINDS: &str = "number, text, date or yes or no";
    let field = t.field()?;
    t.need_word("IS")?;
    let is = if t.word("NUMBER") {
        Holds::Number
    } else if t.word("TEXT") {
        Holds::Text
    } else if t.word("DATE") {
        Holds::Date
    } else if t.word("YES") {
        t.need_word("OR")?;
        t.need_word("NO")?;
        Holds::Bool
    } else {
        return t.wrong(KINDS);
    };
    let mut line = ColumnLine { field, is, first: None, comma: false, empty: Vec::new() };
    while t.sign(",") {
        if is == Holds::Date && t.word("DAY") {
            t.need_word("FIRST")?;
            line.first = Some(First::Day);
        } else if is == Holds::Date && t.word("MONTH") {
            t.need_word("FIRST")?;
            line.first = Some(First::Month);
        } else if is == Holds::Number && t.word("DECIMAL") {
            t.need_word("COMMA")?;
            line.comma = true;
        } else if t.word("EMPTY") {
            while let Token::Text(text) = t.peek().clone() {
                t.take();
                line.empty.push(text);
            }
            if line.empty.is_empty() {
                return t.wrong("a text in quotes that stands for nothing");
            }
        } else {
            return t.wrong(match is {
                Holds::Date => "“day first”, “month first” or “empty”",
                Holds::Number => "“decimal comma” or “empty”",
                _ => "“empty”",
            });
        }
    }
    t.end()?;
    Ok(line)
}

fn stages(t: &mut Tokens) -> Result<Stages> {
    let field = t.field()?;
    let mut values: Vec<String> = Vec::new();
    loop {
        let Token::Text(value) = t.peek().clone() else {
            return t.wrong("a stage in quotes");
        };
        if values.contains(&value) {
            return fail(Code::Syntax, format!("“{value}” is there twice."));
        }
        t.take();
        values.push(value);
        if !t.sign(">") {
            break;
        }
    }
    if values.len() < 2 {
        return t.wrong("“>” and the next stage");
    }
    t.end()?;
    Ok(Stages { field, values })
}

fn date(t: &mut Tokens) -> Result<Day> {
    match *t.peek() {
        Token::Date(day) => {
            t.take();
            Ok(day)
        }
        _ => t.wrong("a date such as 2026-11-20"),
    }
}

fn table(text: &str) -> Result<TableLine> {
    let (name, rest) = match text.strip_prefix('\'') {
        Some(rest) => {
            // Two quotes stand for one.
            let mut end = None;
            let bytes = rest.as_bytes();
            let mut i = 0;
            while i < bytes.len() {
                if bytes[i] == b'\'' {
                    if bytes.get(i + 1) == Some(&b'\'') {
                        i += 1;
                    } else {
                        end = Some(i);
                        break;
                    }
                }
                i += 1;
            }
            let Some(end) = end else { return fail(Code::Syntax, "This name has no end.") };
            (rest[..end].replace("''", "'"), rest[end + 1..].trim())
        }
        None => {
            let end = text.find(char::is_whitespace).unwrap_or(text.len());
            let name = &text[..end];
            if !plain_name(name) {
                let message = format!("Write the table's name in quotes, as in '{name}'.");
                return fail(Code::Syntax, message);
            }
            (name.to_string(), text[end..].trim())
        }
    };
    if name.is_empty() {
        return fail(Code::Syntax, "A table needs a name.");
    }
    let (rest, date) = match rest.rfind("date:") {
        Some(i) if i == 0 || rest[..i].ends_with(char::is_whitespace) => {
            let date = rest[i + 5..].trim();
            let date = date.strip_prefix('"').and_then(|d| d.strip_suffix('"')).unwrap_or(date);
            (rest[..i].trim(), Some(date.to_string()))
        }
        _ => (rest, None),
    };
    let from = match rest.split_once(char::is_whitespace) {
        Some((word, from)) if word.eq_ignore_ascii_case("from") => Some(from.trim().to_string()),
        _ if rest.is_empty() => None,
        _ => {
            return fail(
                Code::Syntax,
                "After the table's name comes “from” and where its rows are.",
            );
        }
    };
    // A word that means nothing here would otherwise pass for a part of the name of the file or the field.
    for part in [&from, &date].into_iter().flatten() {
        if let Some(word) = part.split_whitespace().skip(1).find_map(option) {
            let message = format!(
                "A table has no “{word}:”. After its name come “from”, where its rows are, and “date:” with the field that it goes by."
            );
            return fail(Code::Syntax, message);
        }
    }
    Ok(TableLine { name, from, date })
}

/// `skip:3`, but not `https://…` or `C:\\…`.
fn option(part: &str) -> Option<&str> {
    let (word, value) = part.split_once(':')?;
    let named = word.len() > 1 && word.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    (named && !value.starts_with(['/', '\\'])).then_some(word)
}

fn link(t: &mut Tokens) -> Result<Link> {
    let mut sides = [Vec::new(), Vec::new()];
    let mut both = false;
    for (i, side) in sides.iter_mut().enumerate() {
        side.push(t.field()?);
        while t.sign(",") {
            side.push(t.field()?);
        }
        if i == 0 {
            both = t.sign("<->");
            if !both {
                t.need_sign("->")?;
            }
        }
    }
    t.end()?;
    let [from, to] = sides;
    let link = Link { from, to, both };
    let one = |side: &[FieldName], table: &str| {
        side.iter().all(|f| same_name(&f.table, table) || is_calendar(f))
    };
    if both && link.from.iter().any(is_calendar) {
        return fail(Code::Syntax, "A part of the calendar has no place in a link with “<->”.");
    }
    if link.to.iter().any(is_calendar) {
        return fail(Code::Syntax, "The calendar can only stand before the arrow.");
    }
    if link.from.iter().all(is_calendar) {
        return fail(
            Code::Syntax,
            "Say whose calendar it is with a field of that table, such as Visits[Weekday] = Calendar[Weekday], and link that field.",
        );
    }
    if link.from.len() != link.to.len()
        || !one(&link.from, link.from_table())
        || !one(&link.to, link.to_table())
    {
        return fail(Code::Syntax, "A link has as many fields of one table as of the other.");
    }
    Ok(link)
}

fn is_calendar(field: &FieldName) -> bool {
    same_name(&field.table, CALENDAR)
}

impl Link {
    /// The table of its first side, where parts of the calendar can stand as well.
    pub fn from_table(&self) -> &str {
        let own = self.from.iter().find(|f| !is_calendar(f));
        own.or(self.from.first()).map_or("", |f| &f.table)
    }

    pub fn to_table(&self) -> &str {
        self.to.first().map_or("", |f| &f.table)
    }
}

fn known(t: &mut Tokens) -> Result<String> {
    let minus = t.sign("-");
    if !matches!(t.peek(), Token::Number(_)) {
        return t.wrong("the number that you know");
    }
    let written = t.written();
    t.take();
    Ok(if minus { format!("-{written}") } else { written })
}

fn check(t: &mut Tokens) -> Result<Check> {
    // The sign belongs to the check, so what stands before it is no comparison.
    let is = t.sum_only()?;
    t.need_sign("=")?;
    let known = known(t)?;
    let filter = if t.word("WHERE") { Some(t.expr()?) } else { None };
    t.end()?;
    Ok(Check { is, known, filter })
}

/// `year:` and what follows, for every option of a line.
fn options(t: &mut Tokens, mut each: impl FnMut(&str, &mut Tokens) -> Result<()>) -> Result<()> {
    while *t.peek() != Token::End {
        let Token::Word(word, false) = t.take() else {
            return t.wrong("an option such as good:up");
        };
        t.need_sign(":")?;
        each(&word.to_ascii_lowercase(), t)?;
    }
    Ok(())
}

fn position(names: &[&str], word: &str) -> Option<usize> {
    let word = word.to_lowercase();
    // `Feb` and `February`, `Mon` and `Monday`.
    names.iter().position(|n| word.len() >= 3 && word[..].get(..3) == n.to_lowercase().get(..3))
}

fn calendar(t: &mut Tokens) -> Result<Calendar> {
    let mut c = Calendar::default();
    options(t, |option, t| {
        if option == "weeks" {
            let mut parts = Vec::new();
            while let Token::Number(n) = t.peek().clone() {
                parts.push(n.to_string());
                t.take();
                if !t.sign("-") {
                    break;
                }
            }
            c.pattern = Some(match parts.join("-").as_str() {
                "4-4-5" => Pattern::P445,
                "4-5-4" => Pattern::P454,
                "5-4-4" => Pattern::P544,
                _ => return fail(Code::Syntax, "The weeks are 4-4-5, 4-5-4 or 5-4-4."),
            });
            return Ok(());
        }
        let Token::Word(word, _) = t.take() else { return t.wrong("a word") };
        match option {
            "year" => match position(&MONTHS, &word) {
                Some(i) => c.first_month = i as u32 + 1,
                None => return fail(Code::Syntax, "The year begins with a month, as in year:Feb."),
            },
            "week" => match position(&WEEKDAYS, &word) {
                Some(i) => c.week_start = i as i32,
                None => {
                    return fail(Code::Syntax, "The week begins with a day, as in week:Sunday.");
                }
            },
            "start" => match word.to_ascii_lowercase().as_str() {
                "nearest" => c.on_or_before = false,
                "before" => c.on_or_before = true,
                _ => return fail(Code::Syntax, "The start is start:nearest or start:before."),
            },
            "named" => match word.to_ascii_lowercase().as_str() {
                "start" => c.named_by_start = true,
                "end" => c.named_by_start = false,
                _ => return fail(Code::Syntax, "A year is named:start or named:end."),
            },
            _ => {
                let message = format!(
                    "A calendar has no option “{option}”. It has year, week, weeks, start and named."
                );
                return fail(Code::Syntax, message);
            }
        }
        Ok(())
    })?;
    Ok(c)
}

/// A number with its sign.
fn number(t: &mut Tokens) -> Result<Number> {
    let minus = t.sign("-");
    match *t.peek() {
        Token::Number(n) => {
            t.take();
            Ok(if minus { n.neg() } else { n })
        }
        _ => t.wrong("a number"),
    }
}

/// `"Price rise" percent`, the words that a number is shown with.
fn shown(t: &mut Tokens) -> (Option<String>, Option<Format>) {
    let (mut label, mut format) = (None, None);
    if let Token::Text(text) = t.peek().clone() {
        t.take();
        label = Some(text);
    }
    if let Token::Word(word, false) = t.peek().clone()
        && let Some(own) = Format::read(&word)
    {
        t.take();
        format = Some(own);
    }
    (label, format)
}

fn input(t: &mut Tokens) -> Result<Input> {
    let name = t.name("the input's name")?;
    if !plain_name(&name) {
        return fail(Code::Syntax, "An input's name has letters, digits and _, as in price_rise.");
    }
    t.need_sign("=")?;
    let start = number(t)?;
    t.need_word("FROM")?;
    let lowest = number(t)?;
    t.need_word("TO")?;
    let highest = number(t)?;
    t.need_word("STEP")?;
    let step = number(t)?;
    let (label, format) = shown(t);
    let mut note = None;
    options(t, |option, t| match (option, t.take()) {
        ("note", Token::Text(text)) => {
            note = Some(text);
            Ok(())
        }
        _ => fail(Code::Syntax, "An input ends with note:\"…\"."),
    })?;
    let input = Input { name, start, lowest, highest, step, label, format, note };
    input.check().map(|()| input)
}

fn scenario(t: &mut Tokens) -> Result<Scenario> {
    let name = match t.peek().clone() {
        Token::Text(name) if !name.trim().is_empty() => name,
        _ => return t.wrong("the scenario's name in quotes"),
    };
    t.take();
    if [BASE, YOURS].iter().any(|own| same_name(own, &name)) {
        let message = format!("{name} is what the canvas calls one of its own. Take another name.");
        return fail(Code::TwiceNamed, message);
    }
    let mut set: Vec<Moved> = Vec::new();
    loop {
        let input = t.name("an input and its value, as in price_rise 0.05,")?;
        if set.iter().any(|own| same_name(&own.input, &input)) {
            return fail(Code::Syntax, format!("{name} has {input} twice."));
        }
        set.push(Moved { input, to: number(t)? });
        if !t.sign(",") {
            break;
        }
    }
    t.end()?;
    Ok(Scenario { name, set })
}

impl Input {
    /// Whether it can be this.
    pub fn has(&self, n: Number) -> bool {
        n.compare(self.lowest).is_ge() && n.compare(self.highest).is_le()
    }

    pub(crate) fn check(&self) -> Result<()> {
        let name = &self.name;
        let message = if self.lowest.compare(self.highest).is_ge() {
            format!("The highest value of {name} has to be above its lowest.")
        } else if !self.has(self.start) {
            format!("{name} starts outside its lowest and highest value.")
        } else if self.step.compare(Number::ZERO).is_le()
            || self.step.compare(self.highest.sub(self.lowest)).is_gt()
        {
            format!("The step of {name} has to be above 0, and no more than its range.")
        } else {
            return Ok(());
        };
        fail(Code::Syntax, message)
    }
}

fn metric(t: &mut Tokens) -> Result<Metric> {
    let name = t.name("the metric's name")?;
    if !plain_name(&name) {
        return fail(Code::Syntax, "A metric's name has letters, digits and _, as in avg_order.");
    }
    t.need_sign("=")?;
    let is = t.expr()?;
    let (label, format) = shown(t);
    let mut m = Metric { name, is, label, format, good: None, note: None };
    options(t, |option, t| {
        match (option, t.take()) {
            ("good", Token::Word(word, _)) if word.eq_ignore_ascii_case("up") => {
                m.good = Some(Good::Up)
            }
            ("good", Token::Word(word, _)) if word.eq_ignore_ascii_case("down") => {
                m.good = Some(Good::Down);
            }
            ("note", Token::Text(note)) => m.note = Some(note),
            _ => return fail(Code::Syntax, "A metric ends with good:up, good:down or note:\"…\"."),
        }
        Ok(())
    })?;
    Ok(m)
}

impl Format {
    /// `currency`, `currency2`, `percent1`
    pub fn read(word: &str) -> Option<Format> {
        let kind = word.trim_end_matches(|c: char| c.is_ascii_digit());
        let places = &word[kind.len()..];
        let kind = match kind.to_ascii_lowercase().as_str() {
            "number" => Shown::Number,
            "currency" => Shown::Currency,
            "percent" => Shown::Percent,
            _ => return None,
        };
        let places =
            if places.is_empty() { None } else { Some(places.parse().ok().filter(|p| *p <= 9)?) };
        Some(Format { kind, places })
    }
}

impl Display for Format {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        f.write_str(match self.kind {
            Shown::Number => "number",
            Shown::Currency => "currency",
            Shown::Percent => "percent",
        })?;
        self.places.map_or(Ok(()), |places| write!(f, "{places}"))
    }
}

impl Display for Metric {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        write!(f, "{} = {}", self.name, self.is)?;
        if let Some(label) = &self.label {
            write!(f, " {}", quoted(label))?;
        }
        if let Some(format) = &self.format {
            write!(f, " {format}")?;
        }
        match self.good {
            Some(Good::Up) => f.write_str(" good:up")?,
            Some(Good::Down) => f.write_str(" good:down")?,
            None => {}
        }
        self.note.as_ref().map_or(Ok(()), |note| write!(f, " note:{}", quoted(note)))
    }
}

impl Display for Link {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        let side = |side: &[FieldName]| {
            side.iter().map(ToString::to_string).collect::<Vec<_>>().join(", ")
        };
        let sign = if self.both { "<->" } else { "->" };
        write!(f, "link {} {sign} {}", side(&self.from), side(&self.to))
    }
}

impl Display for Check {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        let is = self.is.to_string();
        let sum = Tokens::read(&is).and_then(|mut t| t.sum_only().and_then(|_| t.end()));
        // A condition would run into the sign.
        if sum.is_ok() { write!(f, "check {is}") } else { write!(f, "check ({is})") }?;
        write!(f, " = {}", self.known)?;
        self.filter.as_ref().map_or(Ok(()), |filter| write!(f, " WHERE {filter}"))
    }
}

impl Display for Line {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        match self {
            Line::Table(t) => {
                write!(f, "table {}", table_name(&t.name))?;
                if let Some(from) = &t.from {
                    write!(f, " from {from}")?;
                }
                t.date.as_ref().map_or(Ok(()), |date| write!(f, " date:{date}"))
            }
            Line::Link(link) => link.fmt(f),
            Line::Metric(metric) => metric.fmt(f),
            Line::Input(i) => {
                write!(f, "input {} = {} from {}", i.name, i.start, i.lowest)?;
                write!(f, " to {} step {}", i.highest, i.step)?;
                if let Some(label) = &i.label {
                    write!(f, " {}", quoted(label))?;
                }
                if let Some(format) = &i.format {
                    write!(f, " {format}")?;
                }
                i.note.as_ref().map_or(Ok(()), |note| write!(f, " note:{}", quoted(note)))
            }
            Line::Scenario(scenario) => {
                write!(f, "scenario {}", quoted(&scenario.name))?;
                for (i, own) in scenario.set.iter().enumerate() {
                    write!(f, "{} {} {}", if i > 0 { "," } else { "" }, own.input, own.to)?;
                }
                Ok(())
            }
            Line::Field(field) => {
                write!(f, "{} = {}", field.name, field.is)?;
                field.note.as_ref().map_or(Ok(()), |note| write!(f, " note:{}", quoted(note)))
            }
            Line::Column(column) => {
                write!(f, "column {} is ", column.field)?;
                f.write_str(match column.is {
                    Holds::Number => "number",
                    Holds::Text => "text",
                    Holds::Date => "date",
                    Holds::Bool => "yes or no",
                })?;
                match column.first {
                    Some(First::Day) => f.write_str(", day first")?,
                    Some(First::Month) => f.write_str(", month first")?,
                    None => {}
                }
                if column.comma {
                    f.write_str(", decimal comma")?;
                }
                if !column.empty.is_empty() {
                    f.write_str(", empty")?;
                }
                column.empty.iter().try_for_each(|text| write!(f, " {}", quoted(text)))
            }
            Line::Check(check) => check.fmt(f),
            Line::Season(s) => {
                write!(f, "season {} {} to {}", quoted(&s.name), write_day(s.from), write_day(s.to))
            }
            Line::Stages(stages) => {
                let values: Vec<String> = stages.values.iter().map(|v| quoted(v)).collect();
                write!(f, "stages {} {}", stages.field, values.join(" > "))
            }
            Line::Currency(code) => write!(f, "currency {code}"),
            Line::Calendar(c) => {
                let month = MONTHS[(c.first_month.clamp(1, 12) - 1) as usize];
                let week = WEEKDAYS[c.week_start.rem_euclid(7) as usize];
                write!(f, "calendar year:{month} week:{week}")?;
                match c.pattern {
                    Some(Pattern::P445) => f.write_str(" weeks:4-4-5")?,
                    Some(Pattern::P454) => f.write_str(" weeks:4-5-4")?,
                    Some(Pattern::P544) => f.write_str(" weeks:5-4-4")?,
                    None => {}
                }
                if c.on_or_before {
                    f.write_str(" start:before")?;
                }
                if c.named_by_start { f.write_str(" named:start") } else { Ok(()) }
            }
        }
    }
}

impl Model {
    pub fn add(&mut self, line: Line) {
        match line {
            Line::Table(table) => self.tables.push(table),
            Line::Link(link) => self.links.push(link),
            Line::Metric(metric) => self.metrics.push(metric),
            Line::Input(input) => self.inputs.push(input),
            Line::Scenario(scenario) => self.scenarios.push(scenario),
            Line::Field(field) => self.fields.push(field),
            Line::Column(column) => self.columns.push(column),
            Line::Check(check) => self.checks.push(check),
            Line::Stages(stages) => self.stages.push(stages),
            Line::Currency(code) => self.currency = Some(code),
            Line::Season(season) => self.calendar.seasons.push(season),
            Line::Calendar(calendar) => {
                let seasons = std::mem::take(&mut self.calendar.seasons);
                self.calendar = Calendar { seasons, ..calendar };
            }
        }
    }

    /// Lines of text. Empty ones and those that begin with `#` say nothing.
    pub fn read(text: &str) -> Result<Model> {
        let mut model = Model::default();
        for (i, line) in text.lines().enumerate() {
            let line = line.trim();
            if !line.is_empty() && !line.starts_with('#') {
                model.add(Line::read(line).map_err(|p| Problem { line: Some(i + 1), ..p })?);
            }
        }
        Ok(model)
    }
}

impl Metric {
    /// The number of decimals that a person sees, for a tool that writes words.
    pub fn places(&self) -> Option<u8> {
        let format = self.format?;
        Some(format.places.unwrap_or(match format.kind {
            Shown::Percent => 1,
            _ => 0,
        }))
    }
}

impl Check {
    pub(crate) fn number(&self) -> Result<(Number, u8)> {
        let places = self.known.split_once('.').map_or(0, |(_, part)| part.len());
        match (Number::parse(&self.known), u8::try_from(places)) {
            (Some(n), Ok(places)) if places <= 15 => Ok((n, places)),
            _ => fail(Code::Syntax, format!("“{}” is not a number.", self.known)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_read_back() {
        for text in [
            "table Sales from shops-2026.sheet!Sales date:Date",
            "table 'Shop''s things' from data/my orders.parquet date:Sold on",
            "table Shops",
            "link Sales[Shop] -> Shops[Shop]",
            "link Lines[Order], Lines[Shop] -> Orders[Order], Orders[Shop]",
            "gap = revenue - target \"Against target\" currency good:up",
            "avg_order = revenue / COUNT(Orders) \"Average order\" currency2 note:\"Without returns\"",
            "check revenue = 1082292",
            "check revenue - target = -12.5 WHERE Calendar[Year] = 2026",
            "check (revenue WHERE Shops[Shop] = \"A\") = 5",
            "calendar year:Feb week:Sunday weeks:4-5-4 start:before named:start",
            "season \"Holiday\" 2026-11-20 to 2026-12-31",
            "stages People[Reached] \"Applied\" > \"Phone \"\"call\"\"\" > \"Hired\"",
            "currency EUR",
            "stages = SUM(Sales[Stages])",
            "currency = 5",
        ] {
            let line = Line::read(text).unwrap_or_else(|p| panic!("{text}: {p}"));
            assert_eq!(line.to_string(), text);
            let json = serde_json::to_string(&line).unwrap();
            assert_eq!(serde_json::from_str::<Line>(&json).unwrap(), line);
        }
    }

    #[test]
    fn stages_and_a_currency_say_what_is_wrong() {
        for (text, words) in [
            ("currency euro", "three letters"),
            ("currency €", ""),
            ("stages T[x] \"a\"", "next stage"),
            ("stages T[x] \"a\" > \"a\"", "twice"),
            ("stages T[x] \"a\" > b", "in quotes"),
        ] {
            let problem = Line::read(text).unwrap_err();
            assert!(problem.message.contains(words), "{text}: {problem}");
        }
        assert_eq!(Line::read("currency eur").unwrap().to_string(), "currency EUR");
    }

    #[test]
    fn a_check_keeps_its_decimals() {
        let Line::Check(check) = Line::read("check a = 12.50").unwrap() else { panic!() };
        assert_eq!(check.known, "12.50");
    }

    #[test]
    fn a_model_says_which_line_is_wrong() {
        let problem = Model::read("# shops\n\na = 1\nb = a +\n").unwrap_err();
        assert_eq!((problem.line, problem.at), (Some(4), Some(7)));
    }

    #[test]
    fn a_table_line_takes_no_other_words() {
        for (line, word) in [
            ("table T from t.csv date:Day banana:3", "banana:"),
            ("table T from t.csv skip:3", "skip:"),
            ("table T from t.csv skip:3 date:Day", "skip:"),
        ] {
            let problem = Line::read(line).unwrap_err();
            assert!(problem.message.contains(word), "{line}: {}", problem.message);
        }
        for line in [
            "table T from https://data.example/a b.csv date:Sold on",
            r"table T from C:\my files\d:\x.csv",
            "table T from query weekly date:Shops[Opened on]",
        ] {
            assert_eq!(Line::read(line).unwrap().to_string(), line);
        }
    }
}
