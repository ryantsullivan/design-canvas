//! What stands on top of a chart, each saved as one readable line: `callout highest "{month}: {value}"`.
//!
//! A point is a rule or a name, never a position, so a mark stays right when rows move or a filter changes.

use std::fmt::{self, Display, Formatter};
use std::str::FromStr;

#[derive(Clone, Debug, PartialEq)]
pub enum Mark {
    /// `callout <point> "words"`. Without words it says the point's name and value.
    Callout { at: Point, words: Option<String> },
    /// `line <level> [on <axis>] "words"`
    Line { at: Level, on: Option<Axis>, words: Option<String> },
    /// `band <end> to <end> [on <axis>] "words"`
    Band { from: End, to: End, on: Option<Axis>, words: Option<String> },
    /// `events "table"`: the table of dates and names to show.
    Events { table: String },
    /// `subtotal after <point> "words"`: a bar that is not in the data, on a waterfall.
    Subtotal { after: Point, words: Option<String> },
    /// `total <point>`: a value of the data that is a level and not a step, on a waterfall.
    Total { at: Point },
    /// `compare <point> to <point> [as percent|amount|yearly] "words"`
    Compare { from: Point, to: Point, by: Option<Change>, words: Option<String> },
    /// `trend [of <series>]`
    Trend { of: Option<String> },
    /// `forecast next <n> [of <series>]`
    Forecast { next: u32, of: Option<String> },
}

/// A mark without what it says, as the list of settings has it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MarkKind {
    Callout,
    Line,
    Band,
    Events,
    Subtotal,
    Total,
    Compare,
    Trend,
    Forecast,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Point {
    pub at: Place,
    /// The series. Without one, the first, or the whole of a stack.
    pub of: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Place {
    Rule(Rule),
    /// `at Month = 2026-04, Shop = "Old Mill"`
    Named(Vec<Name>),
}

/// The value that names a point, with its field where the canvas has one.
#[derive(Clone, Debug, PartialEq)]
pub struct Name {
    pub field: Option<String>,
    pub value: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rule {
    Highest,
    Lowest,
    First,
    Last,
    FirstBelowTarget,
    BiggestRise,
    BiggestDrop,
}

/// Where a line stands.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Level {
    Value(f64),
    Target,
    Average,
    WeightedAverage,
    Median,
}

/// Where a band ends: a number on the axis of values, or a name on that of categories.
#[derive(Clone, Debug, PartialEq)]
pub enum End {
    Value(f64),
    Name(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Axis {
    Category,
    Value,
    Second,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Change {
    Percent,
    Amount,
    /// The rate for each year between the two.
    Yearly,
}

const RULES: [(&str, Rule); 7] = [
    ("highest", Rule::Highest),
    ("lowest", Rule::Lowest),
    // Before `first`, which it starts with.
    ("first below target", Rule::FirstBelowTarget),
    ("first", Rule::First),
    ("last", Rule::Last),
    ("biggest rise", Rule::BiggestRise),
    ("biggest drop", Rule::BiggestDrop),
];
const LEVELS: [(&str, Level); 4] = [
    ("target", Level::Target),
    ("weighted average", Level::WeightedAverage),
    ("average", Level::Average),
    ("median", Level::Median),
];
const AXES: [(&str, Axis); 3] =
    [("category", Axis::Category), ("value", Axis::Value), ("second", Axis::Second)];
const CHANGES: [(&str, Change); 3] =
    [("percent", Change::Percent), ("amount", Change::Amount), ("yearly", Change::Yearly)];
pub(crate) const KINDS: [(&str, MarkKind); 9] = [
    ("callout", MarkKind::Callout),
    ("line", MarkKind::Line),
    ("band", MarkKind::Band),
    ("events", MarkKind::Events),
    ("subtotal", MarkKind::Subtotal),
    ("total", MarkKind::Total),
    ("compare", MarkKind::Compare),
    ("trend", MarkKind::Trend),
    ("forecast", MarkKind::Forecast),
];
/// Words that end a name which stands without quotes.
const JOINS: [&str; 4] = ["to", "of", "on", "as"];
/// Words that a rule starts with, so a name that is one of them is quoted.
const STARTS: [&str; 5] = ["highest", "lowest", "first", "last", "biggest"];

fn word_of<T: PartialEq + Copy>(words: &[(&'static str, T)], one: T) -> &'static str {
    words.iter().find(|(_, other)| *other == one).map_or("", |(word, _)| word)
}

impl Mark {
    pub fn kind(&self) -> MarkKind {
        match self {
            Self::Callout { .. } => MarkKind::Callout,
            Self::Line { .. } => MarkKind::Line,
            Self::Band { .. } => MarkKind::Band,
            Self::Events { .. } => MarkKind::Events,
            Self::Subtotal { .. } => MarkKind::Subtotal,
            Self::Total { .. } => MarkKind::Total,
            Self::Compare { .. } => MarkKind::Compare,
            Self::Trend { .. } => MarkKind::Trend,
            Self::Forecast { .. } => MarkKind::Forecast,
        }
    }
}

impl MarkKind {
    /// The first word of its line.
    pub fn word(self) -> &'static str {
        word_of(&KINDS, self)
    }
}

// ---- Writing

/// Names stand bare when they are one plain word, and in quotes otherwise.
fn name(text: &str) -> String {
    let is_plain = !text.is_empty()
        && !JOINS.contains(&text)
        && !STARTS.contains(&text)
        && text.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '/'));
    if is_plain { text.to_string() } else { quoted(text) }
}

fn quoted(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            // A mark is one line.
            '\n' => out.push_str("\\n"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

impl Display for Mark {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        f.write_str(self.kind().word())?;
        let (on, said) = match self {
            Self::Callout { at, words } => {
                write!(f, " {at}")?;
                (None, words)
            }
            Self::Line { at, on, words } => {
                match at {
                    Level::Value(n) => write!(f, " {n}")?,
                    at => write!(f, " {}", word_of(&LEVELS, *at))?,
                }
                (*on, words)
            }
            Self::Band { from, to, on, words } => {
                write!(f, " {from} to {to}")?;
                (*on, words)
            }
            Self::Events { table } => return write!(f, " {}", quoted(table)),
            Self::Subtotal { after, words } => {
                write!(f, " after {}", after.bare())?;
                (None, words)
            }
            Self::Total { at } => return write!(f, " {at}"),
            Self::Compare { from, to, by, words } => {
                write!(f, " {from} to {to}")?;
                if let Some(by) = by {
                    write!(f, " as {}", word_of(&CHANGES, *by))?;
                }
                (None, words)
            }
            Self::Trend { of } => return write_of(f, of),
            Self::Forecast { next, of } => {
                write!(f, " next {next}")?;
                return write_of(f, of);
            }
        };
        if let Some(on) = on {
            write!(f, " on {}", word_of(&AXES, on))?;
        }
        match said {
            Some(words) => write!(f, " {}", quoted(words)),
            None => Ok(()),
        }
    }
}

fn write_of(f: &mut Formatter<'_>, of: &Option<String>) -> fmt::Result {
    of.as_ref().map_or(Ok(()), |of| write!(f, " of {}", name(of)))
}

impl Point {
    /// Without the `at` of a name, for `after`.
    fn bare(&self) -> String {
        let text = self.to_string();
        text.strip_prefix("at ").map_or(text.clone(), str::to_string)
    }
}

impl Display for Point {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match &self.at {
            Place::Rule(rule) => f.write_str(word_of(&RULES, *rule))?,
            Place::Named(names) => {
                for (i, Name { field, value }) in names.iter().enumerate() {
                    f.write_str(if i == 0 { "at " } else { ", " })?;
                    if let Some(field) = field {
                        write!(f, "{} = ", name(field))?;
                    }
                    f.write_str(&name(value))?;
                }
            }
        }
        write_of(f, &self.of)
    }
}

impl Display for End {
    fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
        match self {
            Self::Value(n) => write!(f, "{n}"),
            // A year that names a category must not read as a value.
            Self::Name(text) if number(text).is_some() => f.write_str(&quoted(text)),
            Self::Name(text) => f.write_str(&name(text)),
        }
    }
}

// ---- Reading

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Word(String),
    Quoted(String),
    Equals,
    Comma,
}

fn number(text: &str) -> Option<f64> {
    let digits = text.strip_prefix('-').unwrap_or(text);
    let n: f64 = digits.starts_with(|c: char| c.is_ascii_digit()).then(|| text.parse().ok())??;
    n.is_finite().then_some(n)
}

fn tokens(line: &str) -> Result<Vec<Token>, String> {
    let mut out = Vec::new();
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            c if c.is_whitespace() => {}
            '=' => out.push(Token::Equals),
            ',' => out.push(Token::Comma),
            '"' => {
                let mut text = String::new();
                loop {
                    match chars.next() {
                        None => return Err("a quote is not closed".into()),
                        Some('"') => break,
                        Some('\\') => match chars.next() {
                            Some('n') => text.push('\n'),
                            Some(c) => text.push(c),
                            None => return Err("a quote is not closed".into()),
                        },
                        Some(c) => text.push(c),
                    }
                }
                out.push(Token::Quoted(text));
            }
            c => {
                let mut text = String::from(c);
                while let Some(c) =
                    chars.next_if(|c| !c.is_whitespace() && !matches!(c, '=' | ',' | '"'))
                {
                    text.push(c);
                }
                out.push(Token::Word(text));
            }
        }
    }
    Ok(out)
}

struct Reader {
    tokens: Vec<Token>,
    at: usize,
}

impl Reader {
    fn new(line: &str) -> Result<Self, String> {
        Ok(Self { tokens: tokens(line)?, at: 0 })
    }

    /// Steps over these words if they come next.
    fn takes(&mut self, words: &str) -> bool {
        let mut at = self.at;
        for word in words.split(' ') {
            if !matches!(self.tokens.get(at), Some(Token::Word(next)) if next == word) {
                return false;
            }
            at += 1;
        }
        self.at = at;
        true
    }

    fn one_of<T: Copy>(&mut self, words: &[(&str, T)]) -> Option<T> {
        words.iter().find(|(word, _)| self.takes(word)).map(|(_, one)| *one)
    }

    fn needs(&mut self, word: &str) -> Result<(), String> {
        self.takes(word).then_some(()).ok_or_else(|| format!("it needs the word `{word}`"))
    }

    fn after<T: Copy>(&mut self, word: &str, words: &[(&str, T)]) -> Result<Option<T>, String> {
        if !self.takes(word) {
            return Ok(None);
        }
        let list: Vec<&str> = words.iter().map(|(word, _)| *word).collect();
        let found = self.one_of(words);
        found.map(Some).ok_or_else(|| format!("after `{word}` comes one of {}", list.join(", ")))
    }

    /// A name in quotes, or the words up to the next one that joins.
    fn name(&mut self) -> Result<String, String> {
        if let Some(Token::Quoted(text)) = self.tokens.get(self.at) {
            self.at += 1;
            return Ok(text.clone());
        }
        let mut words = Vec::new();
        while let Some(Token::Word(word)) = self.tokens.get(self.at) {
            if JOINS.contains(&word.as_str()) {
                break;
            }
            words.push(word.clone());
            self.at += 1;
        }
        if words.is_empty() { Err("a name is missing".into()) } else { Ok(words.join(" ")) }
    }

    fn of(&mut self) -> Result<Option<String>, String> {
        if self.takes("of") { self.name().map(Some) } else { Ok(None) }
    }

    fn point(&mut self, has_at: bool) -> Result<Point, String> {
        let at = match self.one_of(&RULES) {
            Some(rule) => Place::Rule(rule),
            None => {
                if has_at && !self.takes("at") {
                    let rules: Vec<&str> = RULES.iter().map(|(word, _)| *word).collect();
                    let rules = rules.join(", ");
                    return Err(format!("a point is `at` a name, or one of {rules}"));
                }
                Place::Named(self.names()?)
            }
        };
        Ok(Point { at, of: self.of()? })
    }

    fn names(&mut self) -> Result<Vec<Name>, String> {
        let mut names = Vec::new();
        loop {
            let first = self.name()?;
            names.push(match self.tokens.get(self.at) {
                Some(Token::Equals) => {
                    self.at += 1;
                    Name { field: Some(first), value: self.name()? }
                }
                _ => Name { field: None, value: first },
            });
            if self.tokens.get(self.at) != Some(&Token::Comma) {
                return Ok(names);
            }
            self.at += 1;
        }
    }

    fn end(&mut self) -> Result<End, String> {
        let is_quoted = matches!(self.tokens.get(self.at), Some(Token::Quoted(_)));
        let text = self.name()?;
        Ok(number(&text).filter(|_| !is_quoted).map_or(End::Name(text), End::Value))
    }

    fn words(&mut self) -> Option<String> {
        let Some(Token::Quoted(text)) = self.tokens.get(self.at) else { return None };
        self.at += 1;
        Some(text.clone())
    }

    fn done<T>(&self, read: T) -> Result<T, String> {
        match self.tokens.get(self.at) {
            None => Ok(read),
            Some(Token::Word(word) | Token::Quoted(word)) => {
                Err(format!("`{word}` is not expected there"))
            }
            Some(Token::Equals) => Err("`=` is not expected there".into()),
            Some(Token::Comma) => Err("`,` is not expected there".into()),
        }
    }
}

impl FromStr for Point {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, String> {
        let mut from = Reader::new(text)?;
        let point = from.point(true)?;
        from.done(point)
    }
}

impl FromStr for Mark {
    type Err = String;

    fn from_str(line: &str) -> Result<Self, String> {
        let mut from = Reader::new(line)?;
        let Some(kind) = from.one_of(&KINDS) else {
            let words: Vec<&str> = KINDS.iter().map(|(word, _)| *word).collect();
            return Err(format!("a mark starts with one of {}", words.join(", ")));
        };
        let mark = match kind {
            MarkKind::Callout => Self::Callout { at: from.point(true)?, words: from.words() },
            MarkKind::Line => {
                let at = match from.one_of(&LEVELS) {
                    Some(level) => level,
                    None => match from.end() {
                        Ok(End::Value(n)) => Level::Value(n),
                        _ => {
                            return Err("a line stands at a number, or at the target, average, \
                                        weighted average or median"
                                .into());
                        }
                    },
                };
                Self::Line { at, on: from.after("on", &AXES)?, words: from.words() }
            }
            MarkKind::Band => {
                let start = from.end()?;
                from.needs("to")?;
                let to = from.end()?;
                Self::Band { from: start, to, on: from.after("on", &AXES)?, words: from.words() }
            }
            MarkKind::Events => Self::Events { table: from.name()? },
            MarkKind::Subtotal => {
                from.needs("after")?;
                Self::Subtotal { after: from.point(false)?, words: from.words() }
            }
            MarkKind::Total => Self::Total { at: from.point(true)? },
            MarkKind::Compare => {
                let start = from.point(true)?;
                from.needs("to")?;
                let to = from.point(true)?;
                Self::Compare {
                    from: start,
                    to,
                    by: from.after("as", &CHANGES)?,
                    words: from.words(),
                }
            }
            MarkKind::Trend => Self::Trend { of: from.of()? },
            MarkKind::Forecast => {
                from.needs("next")?;
                let count = from.name()?.parse().ok().filter(|n| *n > 0);
                let next = count.ok_or("after `next` comes how many, such as 3")?;
                Self::Forecast { next, of: from.of()? }
            }
        };
        from.done(mark)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mark_is_written_as_it_was_read() {
        for line in [
            r#"callout highest "{month}: {value}""#,
            r#"callout at Month = 2026-04 "New window display""#,
            r#"callout biggest drop "Biggest drop""#,
            "callout first below target",
            r#"callout lowest of "Old Mill""#,
            r#"callout at Month = 2026-04, Shop = "Old Mill" of Revenue "A \"quoted\" word""#,
            r#"callout at Q4 "Best""#,
            r#"callout at Rank = "to""#,
            r#"subtotal after Month = 2026-06 "Mid-year""#,
            "subtotal after Q2",
            "total at Month = Total",
            "line target",
            "line average on second",
            "line weighted average",
            r#"line -1200.5 "Limit""#,
            r#"band Nov to Dec "Holiday season""#,
            r#"band 100 to 250 on second "Normal""#,
            r#"band "2025" to "2026""#,
            r#"events "Shop events""#,
            r#"compare first to last as yearly "Growth""#,
            "compare at Q1 of Plan to at Q4 of Actual as amount",
            "trend",
            "trend of Revenue",
            "forecast next 3 of Revenue",
        ] {
            let mark: Mark = line.parse().unwrap_or_else(|e| panic!("{line}: {e}"));
            assert_eq!(mark.to_string(), line);
        }
    }

    #[test]
    fn every_name_comes_back() {
        for text in [
            "to", "of", "at", "first", "biggest", "a, b", "x = 1", "Old Mill", "", "\\", "\"",
            "12", "a\nb", "Köln",
        ] {
            let at = Place::Named(vec![Name { field: Some(text.into()), value: text.into() }]);
            let point = Point { at, of: Some(text.into()) };
            let marks = [
                Mark::Callout { at: point.clone(), words: Some(text.into()) },
                Mark::Subtotal { after: point, words: None },
                Mark::Band {
                    from: End::Name(text.into()),
                    to: End::Name(text.into()),
                    on: None,
                    words: Some(text.into()),
                },
                Mark::Events { table: text.into() },
            ];
            for mark in marks {
                let line = mark.to_string();
                assert!(!line.contains('\n'));
                assert_eq!(line.parse::<Mark>().as_ref(), Ok(&mark), "{line}");
            }
        }
    }

    #[test]
    fn a_line_typed_by_hand_needs_no_quotes() {
        let mark: Mark = "callout  at Shop name = Old Mill of Net sales \"Best\"".parse().unwrap();
        let tidy = r#"callout at "Shop name" = "Old Mill" of "Net sales" "Best""#;
        assert_eq!(mark.to_string(), tidy);
    }

    #[test]
    fn what_cannot_be_read_says_why() {
        for (line, why) in [
            ("sparkle highest", "a mark starts with"),
            ("callout 3", "a point is `at` a name"),
            ("callout highest \"open", "not closed"),
            ("callout highest \"a\" \"b\"", "`b` is not expected"),
            ("line Revenue", "a line stands at"),
            ("line NaN", "a line stands at"),
            ("line 5 on top", "after `on` comes one of"),
            ("band Nov", "needs the word `to`"),
            ("compare first to last as fast", "after `as` comes one of"),
            ("forecast next few", "how many"),
        ] {
            let error = line.parse::<Mark>().unwrap_err();
            assert!(error.contains(why), "{line}: {error}");
        }
    }
}
