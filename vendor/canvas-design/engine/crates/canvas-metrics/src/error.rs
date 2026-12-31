//! What can go wrong, in words for the person and a code for the page.

use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    /// The words cannot be read.
    Syntax,
    /// There is no metric, table or field of that name.
    UnknownName,
    /// A name stands for two things.
    TwiceNamed,
    /// A metric is made of itself.
    Circular,
    /// Text where a number belongs, and the like.
    WrongType,
    /// A field that the table of a metric has no link to, so it can neither slice nor filter it. The page can
    /// leave the metric's widget alone and say that it does not follow.
    NoLink,
    /// Two ways lead from one table to another.
    TwoWays,
    /// A link's far side has the same key twice.
    RepeatedKey,
    /// A row belongs to many rows of a table, so a field of that table has no single value for it.
    Several,
    /// A table has no date, or several and none was chosen.
    NoDate,
    /// The rows of a table are not there, or do not fit together.
    NoData,
    /// The question asks for something that there is no way to answer.
    Unsupported,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Problem {
    pub code: Code,
    /// A sentence for the person.
    pub message: String,
    /// The metric it is about.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metric: Option<String>,
    /// The field that is missing or cannot be reached, as the language writes it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    /// Where in the text, in characters from 0.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<usize>,
    /// The line of the text, from 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
}

impl Problem {
    pub fn new(code: Code, message: impl Into<String>) -> Problem {
        Problem { code, message: message.into(), metric: None, field: None, at: None, line: None }
    }

    pub(crate) fn on(mut self, metric: &str) -> Problem {
        self.metric.get_or_insert_with(|| metric.to_string());
        self
    }

    pub(crate) fn field(mut self, field: impl fmt::Display) -> Problem {
        self.field = Some(field.to_string());
        self
    }
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Problem {}

pub type Result<T> = std::result::Result<T, Problem>;

pub(crate) fn fail<T>(code: Code, message: impl Into<String>) -> Result<T> {
    Err(Problem::new(code, message))
}
