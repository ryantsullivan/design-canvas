//! What one line of the file says. The lines that numbers come from are those of `canvas-metrics`; here are the
//! others, and one type for both.

use std::fmt::{self, Display, Formatter};

use canvas_metrics::{Code, FieldName, Line, Problem, Result, parse_day, read_field, write_day};
use serde::{Deserialize, Serialize};

use crate::result::ResultFiles;

/// The version of the file that this code reads and writes.
pub const VERSION: u32 = 1;

/// One line, or a line with the block that belongs to it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Entry {
    Metrics(Line),
    Own(Own),
}

/// The lines that no number is worked out from.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Own {
    /// `model 1`: the version, on the first line.
    Model(u32),
    Level(Level),
    Event(Event),
    Events(Events),
    Query(Query),
    Command(Query),
    Verified(Verified),
    Suggestion(Suggestion),
}

/// `level Shops[Region] > Shops[Shop] "Places"`: what a bar opens into.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Level {
    pub fields: Vec<FieldName>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// `event "New window display" 2026-04-10 to 2026-04-20 in "Shop events"`
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub name: String,
    pub from: Date,
    /// The last day, included.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<Date>,
    /// The set it is shown with.
    #[serde(default, rename = "in", skip_serializing_if = "Option::is_none")]
    pub set: Option<String>,
}

/// `events "Shop events" Openings[What] Openings[Day] to Openings[Last day]`: the same, kept in a table.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Events {
    pub name: String,
    pub what: FieldName,
    pub from: FieldName,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<FieldName>,
}

/// `query weekly_orders "Orders by week"`, or `command …`, with its text on the indented lines below.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Query {
    pub name: String,
    /// What it is for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub text: String,
}

/// `verified revenue by "Dana" on 2026-12-30 as 3f9a21c48d1e0b72`
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Verified {
    pub metric: String,
    pub by: String,
    pub on: Date,
    /// Stands for the exact words that were verified. See `ModelFile::seal`.
    #[serde(rename = "as")]
    pub seal: String,
}

/// Changes that wait for a yes.
///
/// ```text
/// suggestion returns by claude at 2026-12-30T09:05:00Z "Returns were counted as sales."
///   - revenue = SUM(Sales[Revenue])
///   + revenue = SUM(Sales[Revenue]) - SUM(Sales[Returns])
/// ```
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub id: String,
    pub author: Author,
    pub created_at: String,
    /// Shared by the suggestions of one request.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub changes: Vec<Change>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Author {
    pub kind: Kind,
    pub name: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Claude,
    Person,
}

/// A line as it was and as it would be. Only `after` for a new one, only `before` for one that goes.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Change {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

/// A day, `2026-06-30` in JSON as well.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Date(pub canvas_metrics::Day);

impl TryFrom<String> for Date {
    type Error = String;
    fn try_from(text: String) -> std::result::Result<Self, String> {
        parse_day(&text).map(Date).ok_or_else(|| format!("“{text}” is not a date."))
    }
}

impl From<Date> for String {
    fn from(date: Date) -> String {
        write_day(date.0)
    }
}

impl Display for Date {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        f.write_str(&write_day(self.0))
    }
}

pub(crate) fn problem(code: Code, message: impl Into<String>) -> Problem {
    Problem::new(code, message)
}

/// Whether a line begins with this word, and is no metric that happens to have it for a name.
pub(crate) fn begins(line: &str, word: &str) -> bool {
    first_word(line).is_some_and(|first| first.eq_ignore_ascii_case(word))
}

/// The word that says what sort of line this is. A metric has none.
pub(crate) fn first_word(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let end = line.find(|c: char| !c.is_alphanumeric() && c != '_').unwrap_or(line.len());
    let rest = line[end..].trim_start();
    (end > 0 && !rest.starts_with(['=', '['])).then_some(&line[..end])
}

/// Lines that go on in the indented ones below them.
pub(crate) fn has_block(line: &str) -> bool {
    ["query", "command", "suggestion"].iter().any(|word| begins(line, word))
}

pub(crate) fn plain_name(name: &str) -> bool {
    let mut letters = name.chars();
    letters.next().is_some_and(|c| c.is_alphabetic() || c == '_')
        && letters.all(|c| c.is_alphanumeric() || c == '_')
}

fn is_id(id: &str) -> bool {
    id.len() <= 64
        && id.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// Reads the words of one line from left to right.
struct Scan<'a> {
    line: &'a str,
    /// In bytes.
    at: usize,
}

impl<'a> Scan<'a> {
    fn rest(&self) -> &'a str {
        &self.line[self.at..]
    }

    fn space(&mut self) {
        self.at = self.line.len() - self.rest().trim_start().len();
    }

    fn wrong<T>(&mut self, wanted: &str) -> Result<T> {
        self.space();
        let found = self.rest().split_whitespace().next();
        let found = found.map_or("the end".to_string(), |word| format!("“{word}”"));
        let message = format!("Here {wanted} should come, and not {found}.");
        let at = Some(self.line[..self.at].chars().count());
        Err(Problem { at, ..problem(Code::Syntax, message) })
    }

    /// Letters, digits and what else is allowed.
    fn run(&mut self, also: &str) -> &'a str {
        self.space();
        let rest = self.rest();
        let end = rest.find(|c: char| !c.is_alphanumeric() && !also.contains(c));
        let run = &rest[..end.unwrap_or(rest.len())];
        self.at += run.len();
        run
    }

    fn word(&mut self, word: &str) -> bool {
        let start = self.at;
        let yes = self.run("_").eq_ignore_ascii_case(word);
        if !yes {
            self.at = start;
        }
        yes
    }

    fn sign(&mut self, sign: &str) -> bool {
        self.space();
        let yes = self.rest().starts_with(sign);
        if yes {
            self.at += sign.len();
        }
        yes
    }

    /// Up to the closing sign, which is written twice to stand for itself.
    fn until(&mut self, close: char) -> Option<String> {
        let mut out = String::new();
        let rest = self.rest();
        let mut letters = rest.char_indices().skip(1).peekable();
        while let Some((i, c)) = letters.next() {
            if c != close {
                out.push(c);
            } else if letters.next_if(|(_, next)| *next == close).is_some() {
                out.push(close);
            } else {
                self.at += i + close.len_utf8();
                return Some(out);
            }
        }
        None
    }

    fn text(&mut self) -> Result<Option<String>> {
        self.space();
        if !self.rest().starts_with('"') {
            return Ok(None);
        }
        match self.until('"') {
            Some(text) => Ok(Some(text)),
            None => self.wrong("a text that ends with a quote"),
        }
    }

    fn need_text(&mut self, wanted: &str) -> Result<String> {
        match self.text()? {
            Some(text) if !text.trim().is_empty() => Ok(text),
            _ => self.wrong(wanted),
        }
    }

    fn field(&mut self) -> Result<FieldName> {
        const WANTED: &str = "a field such as Shops[Region]";
        self.space();
        let start = self.at;
        if self.rest().starts_with('\'') {
            if self.until('\'').is_none() {
                return self.wrong(WANTED);
            }
        } else {
            self.run("_");
        }
        self.space();
        if !self.rest().starts_with('[') || self.until(']').is_none() {
            self.at = start;
            return self.wrong(WANTED);
        }
        read_field(&self.line[start..self.at])
    }

    fn date(&mut self) -> Result<Date> {
        self.space();
        let start = self.at;
        match parse_day(self.run("-")) {
            Some(day) => Ok(Date(day)),
            None => {
                self.at = start;
                self.wrong("a date such as 2026-04-10")
            }
        }
    }

    fn name(&mut self, wanted: &str) -> Result<String> {
        self.space();
        let start = self.at;
        let name = self.run("_");
        if plain_name(name) {
            return Ok(name.to_string());
        }
        self.at = start;
        self.wrong(wanted)
    }

    fn end(&mut self) -> Result<()> {
        self.space();
        if self.rest().is_empty() { Ok(()) } else { self.wrong("nothing more") }
    }
}

impl Entry {
    /// One line, with its block when it has one. The problem says where in it something is wrong.
    pub fn read(text: &str) -> Result<Entry> {
        let (line, block) = text.split_once('\n').unwrap_or((text, ""));
        let line = line.trim_end();
        let word = first_word(line).unwrap_or_default().to_ascii_lowercase();
        let mut scan = Scan { line, at: 0 };
        scan.run("_");
        let own = match word.as_str() {
            "model" => {
                scan.space();
                let start = scan.at;
                match scan.run("").parse() {
                    Ok(version) if version > 0 => Own::Model(version),
                    _ => {
                        scan.at = start;
                        return scan.wrong("the version of the file, as in model 1");
                    }
                }
            }
            "level" => {
                let mut fields = vec![scan.field()?];
                while scan.sign(">") {
                    fields.push(scan.field()?);
                }
                if fields.len() < 2 {
                    return scan.wrong("“>” and the field that this one opens into");
                }
                Own::Level(Level { fields, label: scan.text()? })
            }
            "event" => {
                let name = scan.need_text("the event's name in quotes")?;
                let from = scan.date()?;
                let to = if scan.word("to") { Some(scan.date()?) } else { None };
                if to.is_some_and(|to| to < from) {
                    let message = format!("{name} ends before it begins.");
                    return Err(problem(Code::Syntax, message));
                }
                let set = match scan.word("in") {
                    true => Some(scan.need_text("the name of a set in quotes")?),
                    false => None,
                };
                Own::Event(Event { name, from, to, set })
            }
            "events" => {
                let name = scan.need_text("the name of the set in quotes")?;
                let (what, from) = (scan.field()?, scan.field()?);
                let to = if scan.word("to") { Some(scan.field()?) } else { None };
                Own::Events(Events { name, what, from, to })
            }
            "query" | "command" => {
                let name = scan.name("a name with letters, digits and _")?;
                let query = Query { name, note: scan.text()?, text: outdented(block) };
                scan.end()?;
                if query.text.trim().is_empty() {
                    let message = format!("Write the {word} on the lines below, with two spaces.");
                    return Err(problem(Code::Syntax, message));
                }
                if word == "query" { Own::Query(query) } else { Own::Command(query) }
            }
            "verified" => {
                let metric = scan.name("the name of a metric")?;
                if !scan.word("by") {
                    return scan.wrong("“by” and who verified it");
                }
                let by = scan.need_text("a name in quotes")?;
                if !scan.word("on") {
                    return scan.wrong("“on” and the day");
                }
                let on = scan.date()?;
                if !scan.word("as") {
                    return scan.wrong("“as” and the seal");
                }
                Own::Verified(Verified { metric, by, on, seal: scan.run("").to_string() })
            }
            "suggestion" => Own::Suggestion(suggestion(&mut scan, block)?),
            _ => return Line::read(line).map(Entry::Metrics),
        };
        scan.end()?;
        Ok(Entry::Own(own))
    }

    /// What a line is called by: the same for two lines that cannot both stand.
    pub fn key(&self) -> String {
        let key = match self {
            Entry::Metrics(line) => match line {
                Line::Table(t) => format!("table {}", t.name),
                Line::Link(_) => line.to_string(),
                Line::Metric(m) => format!("metric {}", m.name),
                Line::Input(i) => format!("input {}", i.name),
                Line::Scenario(s) => format!("scenario {}", s.name),
                Line::Field(f) => format!("field {}", f.name),
                Line::Column(c) => format!("column {}", c.field),
                Line::Check(c) => match &c.filter {
                    Some(filter) => format!("check {} WHERE {filter}", c.is),
                    None => format!("check {}", c.is),
                },
                Line::Calendar(_) => "calendar".to_string(),
                Line::Stages(s) => format!("stages {}", s.field),
                Line::Currency(_) => "currency".to_string(),
                Line::Season(s) => format!("season {} {}", s.name, write_day(s.from)),
            },
            Entry::Own(own) => match own {
                Own::Model(_) => "model".to_string(),
                Own::Level(l) => format!("level {}", l.fields[0]),
                Own::Event(e) => format!("event {} {}", e.name, e.from),
                Own::Events(e) => format!("events {}", e.name),
                Own::Query(q) => format!("query {}", q.name),
                Own::Command(q) => format!("command {}", q.name),
                Own::Verified(v) => format!("verified {}", v.metric),
                Own::Suggestion(s) => format!("suggestion {}", s.id),
            },
        };
        key.to_lowercase()
    }

    /// Where lines of its sort stand among the others.
    pub(crate) fn rank(&self) -> u8 {
        match self {
            Entry::Own(Own::Model(_)) => 0,
            Entry::Own(Own::Query(_) | Own::Command(_)) => 1,
            Entry::Metrics(Line::Table(_) | Line::Column(_)) => 2,
            Entry::Metrics(Line::Link(_)) => 3,
            Entry::Metrics(Line::Calendar(_) | Line::Currency(_)) => 4,
            Entry::Metrics(Line::Season(_)) => 5,
            Entry::Metrics(Line::Stages(_) | Line::Field(_)) | Entry::Own(Own::Level(_)) => 6,
            Entry::Own(Own::Events(_) | Own::Event(_)) => 7,
            Entry::Metrics(Line::Input(_)) => 8,
            Entry::Metrics(Line::Scenario(_)) => 9,
            Entry::Metrics(Line::Metric(_)) => 10,
            Entry::Metrics(Line::Check(_)) => 11,
            Entry::Own(Own::Verified(_)) => 12,
            Entry::Own(Own::Suggestion(_)) => 13,
        }
    }

    /// Whether a person or Claude can suggest a change to it. The others say who did what.
    pub(crate) fn can_be_suggested(&self) -> bool {
        !matches!(self, Entry::Own(Own::Model(_) | Own::Verified(_) | Own::Suggestion(_)))
    }
}

/// A block without the spaces that all its lines begin with.
fn outdented(block: &str) -> String {
    let lines: Vec<&str> = block.lines().collect();
    let full = |line: &&&str| !line.trim().is_empty();
    let indent = |line: &&str| line.len() - line.trim_start_matches([' ', '\t']).len();
    let least = lines.iter().filter(full).map(indent).min().unwrap_or(0);
    let cut =
        |line: &&str| line.get(least..).unwrap_or_default().trim_end_matches('\r').to_string();
    let lines: Vec<String> = lines.iter().map(cut).collect();
    lines.join("\n").trim_end_matches([' ', '\n']).to_string()
}

fn suggestion(scan: &mut Scan, block: &str) -> Result<Suggestion> {
    scan.space();
    let start = scan.at;
    let id = scan.run("-").to_string();
    if !is_id(&id) {
        scan.at = start;
        return scan.wrong("an id of small letters, digits and hyphens");
    }
    if !scan.word("by") {
        return scan.wrong("“by” and who suggests it");
    }
    let author = if scan.word("claude") {
        Author { kind: Kind::Claude, name: "Claude".to_string() }
    } else {
        Author { kind: Kind::Person, name: scan.need_text("claude, or a name in quotes")? }
    };
    if !scan.word("at") {
        return scan.wrong("“at” and the time");
    }
    let created_at = scan.run("-:.+").to_string();
    if created_at.get(..10).and_then(parse_day).is_none() {
        return scan.wrong("a time such as 2026-12-30T09:05:00Z");
    }
    let mut batch = None;
    if scan.sign("batch:") {
        let id = scan.run("-");
        if !is_id(id) {
            return scan.wrong("an id after batch:");
        }
        batch = Some(id.to_string());
    }
    let reason = scan.text()?;
    Ok(Suggestion { id, author, created_at, batch, reason, changes: changes(block)? })
}

/// Lines with `-` go and lines with `+` come. An empty line ends a change, and so does a `-` after a `+`.
fn changes(block: &str) -> Result<Vec<Change>> {
    let mut out = Vec::new();
    let (mut before, mut after) = (String::new(), String::new());
    let mut finish = |before: &mut String, after: &mut String| {
        pair(&crate::file::pieces(before), &crate::file::pieces(after), &mut out);
        before.clear();
        after.clear();
    };
    for line in block.lines() {
        let line = line.trim_start();
        let words = |sign: char| {
            let rest = line.strip_prefix(sign)?;
            Some(rest.strip_prefix(' ').unwrap_or(rest).trim_end_matches('\r').to_string() + "\n")
        };
        if let Some(words) = words('-') {
            if !after.is_empty() {
                finish(&mut before, &mut after);
            }
            before += &words;
        } else if let Some(words) = words('+') {
            after += &words;
        } else if line.trim().is_empty() {
            finish(&mut before, &mut after);
        } else {
            let message =
                "In a suggestion, a line that goes begins with - and one that comes with +.";
            return Err(problem(Code::Syntax, message));
        }
    }
    finish(&mut before, &mut after);
    if out.is_empty() {
        return Err(problem(Code::Syntax, "This suggestion changes nothing."));
    }
    Ok(out)
}

/// One line and one line are a change, whatever they are called. Of several, those of one name are.
fn pair(before: &[String], after: &[String], out: &mut Vec<Change>) {
    if let ([before], [after]) = (before, after) {
        out.push(Change { before: Some(before.clone()), after: Some(after.clone()) });
        return;
    }
    let key = |text: &String| Entry::read(text).ok().map(|entry| entry.key());
    let mut left: Vec<&String> = after.iter().collect();
    for before in before {
        let own = key(before);
        let same = left.iter().position(|after| own.is_some() && key(after) == own);
        let after = same.map(|i| left.remove(i).clone());
        out.push(Change { before: Some(before.clone()), after });
    }
    out.extend(left.into_iter().map(|after| Change { before: None, after: Some(after.clone()) }));
}

pub(crate) fn quoted(text: &str) -> String {
    // A line is one line.
    format!("\"{}\"", text.replace(['\r', '\n'], " ").replace('"', "\"\""))
}

fn indented(f: &mut Formatter, before: &str, text: &str) -> fmt::Result {
    for line in text.lines() {
        write!(f, "\n{}", format!("{before}{line}").trim_end())?;
    }
    Ok(())
}

impl Display for Entry {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        match self {
            Entry::Metrics(line) => line.fmt(f),
            Entry::Own(own) => own.fmt(f),
        }
    }
}

impl Display for Own {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        let optional = |f: &mut Formatter, text: &Option<String>| match text {
            Some(text) => write!(f, " {}", quoted(text)),
            None => Ok(()),
        };
        match self {
            Own::Model(version) => write!(f, "model {version}"),
            Own::Level(level) => {
                let fields: Vec<String> = level.fields.iter().map(ToString::to_string).collect();
                write!(f, "level {}", fields.join(" > "))?;
                optional(f, &level.label)
            }
            Own::Event(event) => {
                write!(f, "event {} {}", quoted(&event.name), event.from)?;
                if let Some(to) = event.to {
                    write!(f, " to {to}")?;
                }
                event.set.as_ref().map_or(Ok(()), |set| write!(f, " in {}", quoted(set)))
            }
            Own::Events(events) => {
                write!(f, "events {} {} {}", quoted(&events.name), events.what, events.from)?;
                events.to.as_ref().map_or(Ok(()), |to| write!(f, " to {to}"))
            }
            Own::Query(query) | Own::Command(query) => {
                let word = if matches!(self, Own::Query(_)) { "query" } else { "command" };
                write!(f, "{word} {}", query.name)?;
                optional(f, &query.note)?;
                indented(f, "  ", &query.text)
            }
            Own::Verified(v) => {
                write!(f, "verified {} by {} on {} as {}", v.metric, quoted(&v.by), v.on, v.seal)
            }
            Own::Suggestion(s) => {
                write!(f, "suggestion {} by ", s.id)?;
                match s.author.kind {
                    Kind::Claude => f.write_str("claude")?,
                    Kind::Person => f.write_str(&quoted(&s.author.name))?,
                }
                write!(f, " at {}", s.created_at)?;
                if let Some(batch) = &s.batch {
                    write!(f, " batch:{batch}")?;
                }
                optional(f, &s.reason)?;
                for (i, change) in s.changes.iter().enumerate() {
                    if i > 0 {
                        f.write_str("\n")?;
                    }
                    indented(f, "  - ", change.before.as_deref().unwrap_or_default())?;
                    indented(f, "  + ", change.after.as_deref().unwrap_or_default())?;
                }
                Ok(())
            }
        }
    }
}

/// The ending of a flow, which is a folder.
const FLOW: &str = ".flow";
/// Where the results of queries are, in the engine's own folder, which stays out of Git.
const RESULTS: &str = ".canvas-engine/results";

/// Where the rows of a table come from: what stands after `from`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Source {
    /// A path from the folder of the model, with `/` on every system, and the sheet, table or range in it.
    File { path: String, part: Option<String> },
    /// `flows/weekly.flow!clean_orders`: what this step gave last, by its name in the flow, not its title. A line without
    /// its step is reported.
    Flow { path: String, step: Option<String> },
    /// `query weekly_orders`: what that query of the model gave last.
    Query(String),
    /// `command latest_orders`
    Command(String),
}

impl Source {
    pub fn read(from: &str) -> Source {
        if let Some((word, name)) = from.split_once(char::is_whitespace)
            && plain_name(name.trim())
        {
            let name = name.trim().to_string();
            match word.to_ascii_lowercase().as_str() {
                "query" => return Source::Query(name),
                "command" => return Source::Command(name),
                _ => {}
            }
        }
        let (path, part) = match from.split_once('!') {
            Some((path, part)) => (path, Some(part.to_string())),
            None => (from, None),
        };
        let path = path.to_string();
        if path.to_ascii_lowercase().ends_with(FLOW) {
            let step = part.map(|step| step.trim().to_string()).filter(|step| !step.is_empty());
            return Source::Flow { path, step };
        }
        Source::File { path, part }
    }

    /// The files of the result of a flow's step or of a query, for a model at `model`. They are there once it has run.
    /// `None` for any other source, and for one that is not inside the project.
    pub fn result_in(&self, model: &str) -> Option<ResultFiles> {
        let (folder, name) = match self {
            Source::Flow { step: Some(step), .. } => {
                (format!("{}/results", self.path_in(model)?), step)
            }
            Source::Query(name) => {
                let inside = |part: &str| !matches!(part, "" | "." | "..");
                if model.contains(['\\', ':']) || !model.split('/').all(inside) {
                    return None;
                }
                (format!("{RESULTS}/{model}"), name)
            }
            _ => return None,
        };
        // As the ranges of a workbook: `clean_orders` is in `clean-orders`.
        let words = name.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty());
        let name = words.map(str::to_lowercase).collect::<Vec<_>>().join("-");
        let start = format!("{folder}/{name}");
        let files = ResultFiles { rows: format!("{start}.parquet"), note: format!("{start}.json") };
        (!name.is_empty()).then_some(files)
    }

    /// The path of the file from the project's folder, for a model at `model`. `None` when it would lead out of the
    /// project, since a model can come from somebody else.
    pub fn path_in(&self, model: &str) -> Option<String> {
        let (Source::File { path, .. } | Source::Flow { path, .. }) = self else { return None };
        let drive = path.as_bytes().get(1) == Some(&b':');
        if path.starts_with(['/', '\\']) || path.contains('\\') || drive {
            return None;
        }
        let mut parts: Vec<&str> = model.split('/').collect();
        parts.pop();
        for part in path.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    parts.pop()?;
                }
                part => parts.push(part),
            }
        }
        (!parts.is_empty()).then(|| parts.join("/"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_read_back() {
        for text in [
            "model 1",
            "level Shops[Region] > Shops[City] > Shops[Shop] \"Places\"",
            "level 'Our shops'[Region] > 'Our shops'[Shop]",
            "event \"New \"\"window\"\"\" 2026-04-10",
            "event \"Fair\" 2026-04-10 to 2026-04-12 in \"Shop events\"",
            "events \"Shop events\" Openings[What] Openings[Day] to Openings[Last day]",
            "query weekly \"Orders by week\"\n  SELECT week,\n    SUM(x)\n\n  FROM orders",
            "command latest\n  ./fetch orders --days 7",
            "verified revenue by \"Dana\" on 2026-12-30 as 3f9a21c48d1e0b72",
            "suggestion a-1 by claude at 2026-12-30T09:05:00Z batch:b2 \"Why\"\n  - a = 1\n  + a = 2\n\n  + b = 3\n\n  - c = 4",
            "suggestion q by \"Dana\" at 2026-12-30T09:05:00Z\n  + query w\n  +   SELECT 1\n  +\n  +   FROM x",
            "level = SUM(Sales[Level])",
            "query = 5",
            "scenario \"A \"\"bold\"\" one\" price_rise 0.1, cost_cut -0.05",
            "input price_rise = 0 from -0.2 to 0.3 step 0.01 \"Price rise\" percent",
        ] {
            let entry = Entry::read(text).unwrap_or_else(|p| panic!("{text}: {p}"));
            assert_eq!(entry.to_string(), text);
            let json = serde_json::to_string(&entry).unwrap();
            assert_eq!(serde_json::from_str::<Entry>(&json).unwrap(), entry, "{json}");
        }
    }

    #[test]
    fn says_what_is_wrong_and_where() {
        for (text, at, words) in [
            ("level Shops[Region]", 19, "opens into"),
            ("level Region > Shops[Shop]", 6, "Shops[Region]"),
            ("event Fair 2026-04-10", 6, "quotes"),
            ("event \"Fair\" April", 13, "date"),
            ("verified revenue", 16, "by"),
            ("model one", 6, "version"),
            ("scenario Bold a 1", 9, "quotes"),
            ("scenario \"Bold\"", 15, "input"),
            ("scenario \"Bold\" a much", 18, "number"),
        ] {
            let problem = Entry::read(text).unwrap_err();
            assert!(problem.message.contains(words), "{text}: {problem}");
            assert_eq!(problem.at, Some(at), "{text}: {problem}");
        }
        assert!(Entry::read("query a").is_err());
        assert!(Entry::read("suggestion a by claude at 2026-12-30T09:05:00Z").is_err());
    }

    #[test]
    fn a_source_stays_in_the_project() {
        let path = |from: &str| Source::read(from).path_in("shop/shop.model");
        assert_eq!(path("shops.sheet!Sales").as_deref(), Some("shop/shops.sheet"));
        assert_eq!(path("../data/a.csv").as_deref(), Some("data/a.csv"));
        for out in ["../../a.csv", "/etc/passwd", "C:/a.csv", "..\\..\\a.csv", ".."] {
            assert_eq!(path(out), None, "{out}");
        }
        let flow = Source::read("../flows/weekly.flow!clean_orders");
        assert_eq!(flow.path_in("shop/shop.model").as_deref(), Some("flows/weekly.flow"));
        let files = flow.result_in("shop/shop.model").unwrap();
        assert_eq!(files.rows, "flows/weekly.flow/results/clean-orders.parquet");
        assert_eq!(files.note, "flows/weekly.flow/results/clean-orders.json");
        for none in
            ["weekly.flow", "weekly.flow!", "weekly.flow!/..", "../../weekly.flow!a", "a.csv!a"]
        {
            assert_eq!(Source::read(none).result_in("shop/shop.model"), None, "{none}");
        }
        assert_eq!(Source::read("query weekly"), Source::Query("weekly".into()));
        let query = Source::read("query weekly_orders");
        let files = query.result_in("shop/shop.model").unwrap();
        let start = ".canvas-engine/results/shop/shop.model/weekly-orders";
        assert_eq!((files.rows, files.note), (format!("{start}.parquet"), format!("{start}.json")));
        for out in ["../shop.model", "/shop.model", "C:/shop.model", "a\\shop.model", ""] {
            assert_eq!(query.result_in(out), None, "{out}");
        }
        assert_eq!(Source::read("command weekly").result_in("shop.model"), None);
        assert_eq!(
            Source::read("my orders.csv"),
            Source::File { path: "my orders.csv".into(), part: None }
        );
    }
}
