//! What a formula is made of, and how it is written. Menus read and change these parts, and the text is
//! written from them, so both always say the same.

use std::fmt::{self, Display, Formatter};

use serde::{Deserialize, Serialize};

use crate::calendar::{self, Day, Unit};
use crate::number::Number;

/// A column of a table, `Sales[Revenue]`, or a part of the calendar, `Calendar[Month]`.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct FieldName {
    pub table: String,
    pub field: String,
}

impl TryFrom<String> for FieldName {
    type Error = String;
    fn try_from(text: String) -> Result<Self, String> {
        crate::parse::field(&text).map_err(|p| p.message)
    }
}

impl From<FieldName> for String {
    fn from(name: FieldName) -> String {
        name.to_string()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Aggregate {
    Sum,
    Average,
    Min,
    Max,
    Count,
    CountUnique,
    Median,
    Percentile,
    Stdev,
    /// The sum on the last day of the period.
    Last,
    /// The sum on its first day.
    First,
}

impl Aggregate {
    pub const ALL: [(&'static str, Aggregate); 11] = [
        ("SUM", Aggregate::Sum),
        ("AVERAGE", Aggregate::Average),
        ("MIN", Aggregate::Min),
        ("MAX", Aggregate::Max),
        ("COUNT", Aggregate::Count),
        ("COUNTUNIQUE", Aggregate::CountUnique),
        ("MEDIAN", Aggregate::Median),
        ("PERCENTILE", Aggregate::Percentile),
        ("STDEV", Aggregate::Stdev),
        ("LAST", Aggregate::Last),
        ("FIRST", Aggregate::First),
    ];

    pub fn word(self) -> &'static str {
        Self::ALL.iter().find(|(_, a)| *a == self).map_or("", |(word, _)| word)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Function {
    /// `IF(a > 0, b, c)`
    If,
    /// `ROUND(a, 2)`
    Round,
    Abs,
    /// `IFBLANK(a, 0)`: something else where there is nothing.
    IfBlank,
    /// `HOUR(a)`: the hour of a time.
    Hour,
    /// `SECONDS(a)` since midnight, or `SECONDS(a, b)` from one to the other.
    Seconds,
    /// `DAY(a)`: the day of a date with a time.
    Day,
}

impl Function {
    pub const ALL: [(&'static str, Function); 7] = [
        ("IF", Function::If),
        ("ROUND", Function::Round),
        ("ABS", Function::Abs),
        ("IFBLANK", Function::IfBlank),
        ("HOUR", Function::Hour),
        ("SECONDS", Function::Seconds),
        ("DAY", Function::Day),
    ];

    pub fn word(self) -> &'static str {
        Self::ALL.iter().find(|(_, a)| *a == self).map_or("", |(word, _)| word)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Op {
    #[serde(rename = "+")]
    Add,
    #[serde(rename = "-")]
    Sub,
    #[serde(rename = "*")]
    Mul,
    #[serde(rename = "/")]
    Div,
    #[serde(rename = "=")]
    Eq,
    #[serde(rename = "<>")]
    Ne,
    #[serde(rename = "<")]
    Lt,
    #[serde(rename = "<=")]
    Le,
    #[serde(rename = ">")]
    Gt,
    #[serde(rename = ">=")]
    Ge,
    #[serde(rename = "and")]
    And,
    #[serde(rename = "or")]
    Or,
}

impl Op {
    pub fn word(self) -> &'static str {
        match self {
            Op::Add => "+",
            Op::Sub => "-",
            Op::Mul => "*",
            Op::Div => "/",
            Op::Eq => "=",
            Op::Ne => "<>",
            Op::Lt => "<",
            Op::Le => "<=",
            Op::Gt => ">",
            Op::Ge => ">=",
            Op::And => "AND",
            Op::Or => "OR",
        }
    }

    pub(crate) fn compares(self) -> bool {
        matches!(self, Op::Eq | Op::Ne | Op::Lt | Op::Le | Op::Gt | Op::Ge)
    }

    fn strength(self) -> u8 {
        match self {
            Op::Or => 1,
            Op::And => 2,
            Op::Add | Op::Sub => 5,
            Op::Mul | Op::Div => 6,
            _ => 4,
        }
    }
}

/// Which earlier time a number is taken from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Earlier {
    /// `LAST YEAR`, `3 MONTHS AGO`
    Ago { n: i32, unit: Unit },
    /// `PREVIOUS PERIOD`: the month before a month, the 10 days before 10 days.
    Previous,
}

/// The days up to the end of a period that a number runs over.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Window {
    /// `LAST 28 DAYS`
    Last { n: i32, unit: Unit },
    /// `YEAR TO DATE`
    ToDate { unit: Unit },
    /// `ALL TO DATE`
    AllToDate,
}

/// What a share is a share of.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Whole {
    /// `ALL Shops[Shop]`: whatever the page picked of these fields, or of a whole table, is left aside.
    All(Vec<Scope>),
    /// `TOTAL`: everything that the question lets through.
    Total,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Scope {
    Field(FieldName),
    Table(String),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Expr {
    #[serde(with = "number_text")]
    Number(Number),
    Text(String),
    Bool(bool),
    #[serde(with = "day_text")]
    Date(Day),
    /// `2026-06`, a month as the calendar on the wall has it. Held as its first day.
    #[serde(with = "day_text")]
    Month(Day),
    Field(FieldName),
    /// Another metric, or in `COUNT(Orders)` a table.
    Name(String),
    Aggregate {
        what: Aggregate,
        of: Box<Expr>,
        /// The percentile, from 0 to 1.
        #[serde(default, with = "number_option", skip_serializing_if = "Option::is_none")]
        part: Option<Number>,
        /// `LAST` and `FIRST`: each of these has a last day of its own. For any other, `of` is a metric, which is
        /// worked out for each of these first.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        by: Vec<FieldName>,
        #[serde(default, rename = "where", skip_serializing_if = "Option::is_none")]
        filter: Option<Box<Expr>>,
    },
    Minus(Box<Expr>),
    Not(Box<Expr>),
    Two(Op, Box<Expr>, Box<Expr>),
    In(Box<Expr>, Vec<Expr>),
    Between(Box<Expr>, Box<Expr>, Box<Expr>),
    IsBlank(Box<Expr>),
    /// Upper and lower case are the same.
    Contains(Box<Expr>, Box<Expr>),
    StartsWith(Box<Expr>, Box<Expr>),
    Call(Function, Vec<Expr>),
    At(Box<Expr>, Earlier),
    Over(Box<Expr>, Window),
    /// `target UP TO Sales`: only up to the last day that this table has.
    UpTo(Box<Expr>, String),
    /// `COUNT(People) REACHING People[Reached]`: each stage with everyone who got at least that far.
    Reaching(Box<Expr>, FieldName),
    /// `COUNT(Tickets) OPEN UNTIL Tickets[Closed]`: what has begun and not ended when the period ends.
    OpenUntil(Box<Expr>, FieldName),
    /// The number for the whole.
    Of(Box<Expr>, Whole),
    /// The number as a part of the whole.
    ShareOf(Box<Expr>, Whole),
    Where(Box<Expr>, Box<Expr>),
    /// `orders > 1 BY Orders[Customer]`, as a filter: the rows of those for whom it holds.
    By(Box<Expr>, FieldName),
}

pub(crate) mod number_text {
    use super::Number;
    use serde::{Deserialize, Deserializer, Serializer, de::Error};
    pub fn serialize<S: Serializer>(n: &Number, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(n)
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Number, D::Error> {
        let text = String::deserialize(d)?;
        Number::parse(&text).ok_or_else(|| D::Error::custom("This is not a number."))
    }
}

mod number_option {
    use super::Number;
    use serde::{Deserialize, Deserializer, Serializer, de::Error};
    pub fn serialize<S: Serializer>(n: &Option<Number>, s: S) -> Result<S::Ok, S::Error> {
        match n {
            Some(n) => s.collect_str(n),
            None => s.serialize_none(),
        }
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Number>, D::Error> {
        let Some(text) = Option::<String>::deserialize(d)? else { return Ok(None) };
        Number::parse(&text).map(Some).ok_or_else(|| D::Error::custom("This is not a number."))
    }
}

pub(crate) mod day_text {
    use super::calendar::{Day, parse_day, write_day};
    use serde::{Deserialize, Deserializer, Serializer, de::Error};
    pub fn serialize<S: Serializer>(day: &Day, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&write_day(*day))
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Day, D::Error> {
        let text = String::deserialize(d)?;
        parse_day(&text).ok_or_else(|| D::Error::custom("This is not a date."))
    }
}

/// Words that cannot name a metric.
pub(crate) const WORDS: [&str; 28] = [
    "AND", "OR", "NOT", "IN", "BETWEEN", "IS", "BLANK", "CONTAINS", "STARTS", "WITH", "WHERE",
    "AT", "OVER", "OF", "SHARE", "ALL", "TOTAL", "TRUE", "FALSE", "BY", "AGO", "TO", "TABLE",
    "LINK", "CHECK", "CALENDAR", "SEASON", "UP",
];

pub(crate) fn plain_name(name: &str) -> bool {
    let mut letters = name.chars();
    letters.next().is_some_and(|c| c.is_alphabetic() || c == '_')
        && letters.all(|c| c.is_alphanumeric() || c == '_')
}

pub(crate) fn table_name(name: &str) -> String {
    if plain_name(name) { name.to_string() } else { format!("'{}'", name.replace('\'', "''")) }
}

/// A name that stands alone, where a word of the language would mean something else.
pub(crate) fn lone_name(name: &str) -> String {
    let word = WORDS.iter().any(|w| w.eq_ignore_ascii_case(name));
    if word { format!("'{name}'") } else { table_name(name) }
}

pub(crate) fn quoted(text: &str) -> String {
    format!("\"{}\"", text.replace('"', "\"\""))
}

impl Display for FieldName {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        write!(f, "{}[{}]", table_name(&self.table), self.field.replace(']', "]]"))
    }
}

impl Unit {
    pub(crate) const ALL: [(&'static str, Unit); 5] = [
        ("DAY", Unit::Day),
        ("WEEK", Unit::Week),
        ("MONTH", Unit::Month),
        ("QUARTER", Unit::Quarter),
        ("YEAR", Unit::Year),
    ];

    pub(crate) fn word(self) -> &'static str {
        Self::ALL[self as usize].0
    }
}

impl Display for Earlier {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        match self {
            Earlier::Ago { n: 1, unit } => write!(f, "LAST {}", unit.word()),
            Earlier::Ago { n, unit } => write!(f, "{n} {}S AGO", unit.word()),
            Earlier::Previous => f.write_str("PREVIOUS PERIOD"),
        }
    }
}

impl Display for Window {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        match self {
            Window::Last { n: 1, unit } => write!(f, "LAST 1 {}", unit.word()),
            Window::Last { n, unit } => write!(f, "LAST {n} {}S", unit.word()),
            Window::ToDate { unit } => write!(f, "{} TO DATE", unit.word()),
            Window::AllToDate => f.write_str("ALL TO DATE"),
        }
    }
}

impl Display for Whole {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        match self {
            Whole::Total => f.write_str("TOTAL"),
            Whole::All(scopes) => {
                // Without brackets, a comma in a function's list would read as part of this one.
                f.write_str(if scopes.len() == 1 { "ALL " } else { "ALL (" })?;
                list(f, scopes)?;
                f.write_str(if scopes.len() == 1 { "" } else { ")" })
            }
        }
    }
}

impl Display for Scope {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        match self {
            Scope::Field(field) => field.fmt(f),
            Scope::Table(table) => f.write_str(&lone_name(table)),
        }
    }
}

fn list(f: &mut Formatter, items: &[impl Display]) -> fmt::Result {
    for (i, item) in items.iter().enumerate() {
        if i > 0 {
            f.write_str(", ")?;
        }
        item.fmt(f)?;
    }
    Ok(())
}

/// How tightly a part holds together. A weaker one inside a stronger one gets brackets.
const POSTFIX: u8 = 8;

impl Expr {
    fn strength(&self) -> u8 {
        match self {
            Expr::Where(..) | Expr::By(..) => 0,
            Expr::Two(op, ..) => op.strength(),
            Expr::Not(_) => 3,
            Expr::In(..)
            | Expr::Between(..)
            | Expr::IsBlank(_)
            | Expr::Contains(..)
            | Expr::StartsWith(..) => 4,
            Expr::Minus(_) => 7,
            Expr::At(..)
            | Expr::Over(..)
            | Expr::UpTo(..)
            | Expr::Reaching(..)
            | Expr::OpenUntil(..)
            | Expr::Of(..)
            | Expr::ShareOf(..) => POSTFIX,
            _ => 9,
        }
    }

    fn write(&self, f: &mut Formatter, least: u8) -> fmt::Result {
        if self.strength() < least {
            f.write_str("(")?;
            self.write(f, 0)?;
            return f.write_str(")");
        }
        match self {
            Expr::Number(n) => n.fmt(f),
            Expr::Text(text) => f.write_str(&quoted(text)),
            Expr::Bool(yes) => f.write_str(if *yes { "TRUE" } else { "FALSE" }),
            Expr::Date(day) => f.write_str(&calendar::write_day(*day)),
            Expr::Month(day) => f.write_str(&calendar::write_day(*day)[..7]),
            Expr::Field(field) => field.fmt(f),
            Expr::Name(name) => f.write_str(&lone_name(name)),
            Expr::Aggregate { what, of, part, by, filter } => {
                write!(f, "{}(", what.word())?;
                of.write(f, 1)?;
                if let Some(part) = part {
                    write!(f, ", {part}")?;
                }
                if !by.is_empty() {
                    f.write_str(" BY ")?;
                    list(f, by)?;
                }
                if let Some(filter) = filter {
                    f.write_str(" WHERE ")?;
                    filter.write(f, 1)?;
                }
                f.write_str(")")
            }
            Expr::Minus(x) => {
                f.write_str("-")?;
                x.write(f, POSTFIX)
            }
            Expr::Not(x) => {
                f.write_str("NOT ")?;
                x.write(f, 3)
            }
            Expr::Two(op, a, b) => {
                let own = op.strength();
                // `a < b < c` is no sentence, so both sides of a comparison bind tighter.
                a.write(f, if op.compares() { own + 1 } else { own })?;
                write!(f, " {} ", op.word())?;
                b.write(f, own + 1)
            }
            Expr::In(x, items) => {
                x.write(f, 5)?;
                f.write_str(" IN (")?;
                list(f, items)?;
                f.write_str(")")
            }
            Expr::Between(x, a, b) => {
                x.write(f, 5)?;
                f.write_str(" BETWEEN ")?;
                a.write(f, 5)?;
                f.write_str(" AND ")?;
                b.write(f, 5)
            }
            Expr::IsBlank(x) => {
                x.write(f, 5)?;
                f.write_str(" IS BLANK")
            }
            Expr::Contains(x, text) => {
                x.write(f, 5)?;
                f.write_str(" CONTAINS ")?;
                text.write(f, 5)
            }
            Expr::StartsWith(x, text) => {
                x.write(f, 5)?;
                f.write_str(" STARTS WITH ")?;
                text.write(f, 5)
            }
            Expr::Call(function, args) => {
                write!(f, "{}(", function.word())?;
                list(f, args)?;
                f.write_str(")")
            }
            Expr::At(x, when) => {
                x.write(f, POSTFIX)?;
                write!(f, " AT {when}")
            }
            Expr::Over(x, window) => {
                x.write(f, POSTFIX)?;
                write!(f, " OVER {window}")
            }
            Expr::UpTo(x, table) => {
                x.write(f, POSTFIX)?;
                write!(f, " UP TO {}", lone_name(table))
            }
            Expr::Reaching(x, field) => {
                x.write(f, POSTFIX)?;
                write!(f, " REACHING {field}")
            }
            Expr::OpenUntil(x, field) => {
                x.write(f, POSTFIX)?;
                write!(f, " OPEN UNTIL {field}")
            }
            Expr::Of(x, whole) => {
                x.write(f, POSTFIX)?;
                write!(f, " OF {whole}")
            }
            Expr::ShareOf(x, whole) => {
                x.write(f, POSTFIX)?;
                write!(f, " SHARE OF {whole}")
            }
            Expr::Where(x, condition) => {
                x.write(f, POSTFIX)?;
                f.write_str(" WHERE ")?;
                condition.write(f, 1)
            }
            Expr::By(x, field) => {
                x.write(f, 1)?;
                write!(f, " BY {field}")
            }
        }
    }
}

impl Display for Expr {
    fn fmt(&self, f: &mut Formatter) -> fmt::Result {
        self.write(f, 0)
    }
}
