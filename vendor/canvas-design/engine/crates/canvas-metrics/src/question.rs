//! What can be asked, and what comes back. A widget's sentence is one [`Question`], and so is a metric in a
//! cell of a sheet.
//!
//! ```
//! use canvas_metrics::Question;
//!
//! // “Show revenue and the gap by region and month, for the shops in the north, as a top five.”
//! let question: Question = serde_json::from_str(r#"{
//!     "metrics": ["revenue", { "name": "margin", "is": "revenue - cost" }],
//!     "by": ["Shops[Shop]", "Calendar[Month]"],
//!     "where": ["Shops[Region] = \"North\"", { "field": "Calendar[Year]", "is": [2026] }],
//!     "top": { "field": "Shops[Shop]", "count": 5, "by": "revenue", "rest": true }
//! }"#).unwrap();
//! assert_eq!(question.by.len(), 2);
//! ```

use serde::{Deserialize, Serialize, Serializer, ser::SerializeMap};

use crate::calendar::{Day, Unit, write_day};
use crate::error::Problem;
use crate::lines::{Format, Good};
use crate::number::Number;
use crate::ranges::{Ranges, serialize_some};
use crate::syntax::{Expr, FieldName};
use std::sync::Arc;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Question {
    /// At least one.
    pub metrics: Vec<Asked>,
    /// One row for each of these together. With none, one row for everything.
    pub by: Vec<Group>,
    /// All of them have to hold.
    #[serde(rename = "where")]
    pub filters: Vec<Filter>,
    /// By the groups when left out, from first to last.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub order: Vec<Order>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top: Option<Top>,
    /// The most rows. What is left out is counted in [`Answer::more`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<usize>,
    /// Also the numbers for everything together. They are worked out, never added up from the rows.
    pub total: bool,
    /// Also the periods that have no rows, so that a line shows a gap where there is one.
    pub every_period: bool,
    /// The day that the data goes up to, included. Without it, the last day that every table of a metric has.
    #[serde(with = "day", skip_serializing_if = "Option::is_none")]
    pub as_of: Option<Day>,
    /// The inputs of the model that somebody moved, by name: `{ "price_rise": 0.05 }`. The others are at their start.
    #[serde(skip_serializing_if = "serde_json::Map::is_empty")]
    pub inputs: serde_json::Map<String, serde_json::Value>,
}

/// A metric of the model by name, or one that is only for this question.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Asked {
    Named(String),
    Own(Own),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Own {
    pub name: String,
    pub is: String,
}

/// A field to group by, as it is or put together.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Group {
    Field(FieldName),
    With(GroupWith),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GroupWith {
    pub field: FieldName,
    /// For a date of a table: its week, month, quarter or year.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub each: Option<Unit>,
    /// For a number: how wide each range is, `"auto"`, or `{ "width": 50, "to": 500 }` with an open last one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ranges: Option<Ranges>,
}

impl Group {
    pub fn field(&self) -> &FieldName {
        match self {
            Group::Field(field) | Group::With(GroupWith { field, .. }) => field,
        }
    }

    pub(crate) fn each(&self) -> Option<Unit> {
        match self {
            Group::Field(_) => None,
            Group::With(with) => with.each,
        }
    }

    pub(crate) fn ranges(&self) -> Option<Ranges> {
        match self {
            Group::Field(_) => None,
            Group::With(with) => with.ranges,
        }
    }
}

/// A condition in the words of the language, its parts, or values that somebody picked.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Filter {
    Text(String),
    Picked(Picked),
    Parts(Expr),
}

/// The values as an answer gives them, so a press on a bar needs no text.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Picked {
    pub field: FieldName,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub each: Option<Unit>,
    pub is: Vec<serde_json::Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Order {
    /// A metric or a field of the question.
    pub by: String,
    #[serde(default)]
    pub down: bool,
}

/// Only the first values of one field.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Top {
    pub field: FieldName,
    pub count: usize,
    /// The metric that puts them in order.
    pub by: String,
    /// The lowest instead of the highest.
    #[serde(default)]
    pub lowest: bool,
    /// All others together as one more value, worked out from their rows.
    #[serde(default)]
    pub rest: bool,
}

/// One value of an answer.
///
/// In JSON a number, a text, a yes or no and a blank are what they are, and a date is `"2026-06-30"`. A period is
/// `{ "from": "2026-06-01", "to": "2026-06-30", "name": "Jun 2026" }`. A month of the year, a weekday or a season is
/// `{ "n": 6, "name": "Jun" }`. A range of numbers is `{ "least": 50, "below": 100 }`, and 100 is in the next. The rest of a top five is `{ "rest": 12 }`, with how many values it
/// stands for. What cannot be worked out is `{ "error": "divided_by_zero" }`.
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    /// There is nothing: no rows, or nothing filled in.
    Blank,
    Number(Number),
    Text(Arc<str>),
    Bool(bool),
    Date(Day),
    /// Seconds since 1970, on the clock of whoever wrote the data.
    Time(i64),
    Period {
        from: Day,
        to: Day,
        name: Arc<str>,
    },
    Step {
        n: i32,
        name: Arc<str>,
    },
    /// The least number of a range, and the one that is just above it. An open one has one of them.
    Range(Arc<[Option<Number>; 2]>),
    Rest(usize),
    Error(Unworkable),
}

/// Why there is no number.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Unworkable {
    DividedByZero,
    /// An earlier time was asked for, but nothing says earlier than what.
    NeedsPeriod,
    /// A value of the table is an error itself.
    BadValue,
}

impl Serialize for Value {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self {
            Value::Blank => s.serialize_none(),
            Value::Number(Number::Exact { digits, scale: 0 })
                if digits.unsigned_abs() < 1 << 53 =>
            {
                s.serialize_i64(*digits as i64)
            }
            Value::Number(n) => s.serialize_f64(n.to_f64()),
            Value::Text(text) => s.serialize_str(text),
            Value::Bool(yes) => s.serialize_bool(*yes),
            Value::Date(day) => s.serialize_str(&write_day(*day)),
            Value::Time(seconds) => s.serialize_str(&write_time(*seconds)),
            Value::Period { from, to, name } => {
                let mut map = s.serialize_map(Some(3))?;
                map.serialize_entry("from", &write_day(*from))?;
                map.serialize_entry("to", &write_day(*to))?;
                map.serialize_entry("name", &**name)?;
                map.end()
            }
            Value::Step { n, name } => {
                let mut map = s.serialize_map(Some(2))?;
                map.serialize_entry("n", n)?;
                map.serialize_entry("name", &**name)?;
                map.end()
            }
            Value::Range(ends) => serialize_some(&[("least", ends[0]), ("below", ends[1])], s),
            Value::Rest(count) => {
                let mut map = s.serialize_map(Some(1))?;
                map.serialize_entry("rest", count)?;
                map.end()
            }
            Value::Error(why) => {
                let mut map = s.serialize_map(Some(1))?;
                map.serialize_entry("error", why)?;
                map.end()
            }
        }
    }
}

/// `2026-06-30T14:05:00`
pub(crate) fn write_time(seconds: i64) -> String {
    let (day, rest) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    format!("{}T{:02}:{:02}:{:02}", write_day(day as Day), rest / 3600, rest / 60 % 60, rest % 60)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Answer {
    /// The groups in the order of the question, then the metrics.
    pub columns: Vec<Column>,
    pub rows: Vec<Vec<Value>>,
    /// The metrics for everything together, when the question asks for them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<Vec<Value>>,
    /// How many rows were left out by the limit.
    pub more: usize,
    /// What somebody should know before trusting the numbers.
    pub notes: Vec<Note>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Column {
    Field {
        /// As the language writes it.
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        each: Option<Unit>,
        /// The width, and the ends if the last ranges are open, also when the engine chose them.
        #[serde(skip_serializing_if = "Option::is_none")]
        ranges: Option<Ranges>,
    },
    Metric {
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        label: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        format: Option<Format>,
        /// For amounts of money, the currency that the model names: `EUR`.
        #[serde(skip_serializing_if = "Option::is_none")]
        currency: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        good: Option<Good>,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Note {
    pub code: NoteCode,
    pub metric: String,
    pub message: String,
    /// The last day that is counted, or that every table has.
    #[serde(with = "day", skip_serializing_if = "Option::is_none")]
    pub until: Option<Day>,
    /// With `uneven_end`: how much shorter the one table is.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lacks: Option<Lacks>,
    /// With `overlap`: the field whose values share rows.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
}

/// How many days one table is without, of those that another one counts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Lacks {
    pub days: Day,
    pub of: Day,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NoteCode {
    /// The last period is not over, so it is compared with as many days of the earlier one.
    PartPeriod,
    /// A table stops within a period that another one covers in full, such as sales beside a target for the month.
    UnevenEnd,
    /// A table starts within a period that another one counts from an earlier day, such as sales of three years beside
    /// the targets of the last.
    UnevenStart,
    /// Some windows would begin before the data does, so they stay blank.
    ShortWindow,
    /// A field has values that are not among its stages, so nobody knows how far these got.
    OutsideStages,
    /// Some of what is open ends long after the last of it began, so these ends may only be planned.
    LaterEnds,
    /// Some rows count under more than one value of a field, so the parts do not add up to the whole.
    Overlap,
}

/// What a check found.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Checked {
    /// The check as it is written.
    pub check: String,
    pub holds: bool,
    pub found: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<Problem>,
}

mod day {
    use super::{Day, write_day};
    use crate::calendar::parse_day;
    use serde::{Deserialize, Deserializer, Serializer, de::Error};
    pub fn serialize<S: Serializer>(day: &Option<Day>, s: S) -> Result<S::Ok, S::Error> {
        match day {
            Some(day) => s.serialize_str(&write_day(*day)),
            None => s.serialize_none(),
        }
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Day>, D::Error> {
        let Some(text) = Option::<String>::deserialize(d)? else { return Ok(None) };
        parse_day(&text).map(Some).ok_or_else(|| D::Error::custom("This is not a date."))
    }
}
