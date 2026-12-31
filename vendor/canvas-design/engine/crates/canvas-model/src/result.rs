//! The note beside a result: what a flow or a query made, when, from what and how. Whoever runs it writes the note;
//! everybody who reads the rows reads the note first. Nothing here runs anything. `docs/MODEL.md` has the format.

use canvas_metrics::{Code, Problem, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::line::problem;

const FORMAT: &str = "table-result.v1";
/// The key in the metadata of the Parquet file under which the rows carry the `id` of their note.
pub const ROWS_ID: &str = "result";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ResultNote {
    pub format: String,
    /// Another one for each result. The rows carry the same, so that a new file is never read with an old note.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub columns: Vec<ResultColumn>,
    pub rows: u64,
    /// The moment, as `2026-12-30T09:05:00Z`.
    pub made: String,
    /// What it was made from.
    pub from: Vec<ResultInput>,
    /// The exact texts that made it, in the order in which they ran.
    pub by: Vec<ResultStep>,
    /// Whether its checks passed. Left out when it has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checks: Option<Checks>,
    /// What this code does not know, so that it is still there when the note is written again.
    #[serde(flatten)]
    pub other: Map<String, Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ResultColumn {
    pub name: String,
    pub kind: ResultKind,
    #[serde(flatten)]
    pub other: Map<String, Value>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum ResultKind {
    /// Whole numbers.
    Whole,
    /// Decimals, which add up to the cent.
    Decimal,
    /// Any other number.
    Number,
    Text,
    Bool,
    Date,
    DateTime,
    /// `other`, or a kind that this code does not know, as it was written. A page shows its values as text.
    Other(String),
}

impl From<String> for ResultKind {
    fn from(word: String) -> ResultKind {
        match word.as_str() {
            "whole" => ResultKind::Whole,
            "decimal" => ResultKind::Decimal,
            "number" => ResultKind::Number,
            "text" => ResultKind::Text,
            "bool" => ResultKind::Bool,
            "date" => ResultKind::Date,
            "datetime" => ResultKind::DateTime,
            _ => ResultKind::Other(word),
        }
    }
}

impl From<ResultKind> for String {
    fn from(kind: ResultKind) -> String {
        match kind {
            ResultKind::Whole => "whole",
            ResultKind::Decimal => "decimal",
            ResultKind::Number => "number",
            ResultKind::Text => "text",
            ResultKind::Bool => "bool",
            ResultKind::Date => "date",
            ResultKind::DateTime => "datetime",
            ResultKind::Other(word) => return word,
        }
        .to_string()
    }
}

/// A file, a table or another result, by the name that the flow has for it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ResultInput {
    pub name: String,
    /// Stands for what the input held. Another one means that this input has changed. The same one does not mean that the
    /// result is up to date: a step or a setting may be another one. Only whoever wrote it knows how it is worked out, so
    /// nobody else does more than compare it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fingerprint: Option<String>,
    #[serde(flatten)]
    pub other: Map<String, Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ResultStep {
    /// A query alone needs none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub text: String,
    #[serde(flatten)]
    pub other: Map<String, Value>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Checks {
    Passed,
    Failed,
}

impl ResultNote {
    pub fn read(text: &str) -> Result<ResultNote> {
        let broken = |_| problem(Code::Syntax, "The note beside this result cannot be read.");
        let json: Value = serde_json::from_str(text).map_err(broken)?;
        if json["format"].as_str().is_some_and(|format| format != FORMAT) {
            let message = "This result was made by a newer version. Update the plugin to read it.";
            return Err(Problem::new(Code::Unsupported, message));
        }
        serde_json::from_value(json).map_err(broken)
    }

    /// A note with nothing in it but its format.
    pub fn new(made: impl Into<String>) -> ResultNote {
        ResultNote {
            format: FORMAT.to_string(),
            id: None,
            columns: Vec::new(),
            rows: 0,
            made: made.into(),
            from: Vec::new(),
            by: Vec::new(),
            checks: None,
            other: Map::new(),
        }
    }

    /// Whether this is the note of the rows that carry `id`, the value of [`ROWS_ID`] in their file. For a moment new rows
    /// stand beside the old note. Then both have to be read again.
    pub fn is_of(&self, id: Option<&str>) -> bool {
        self.id.as_deref() == id
    }

    pub fn text(&self) -> String {
        serde_json::to_string_pretty(self).expect("a note is plain JSON") + "\n"
    }
}

/// Where a result is, from the folder of the project.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResultFiles {
    /// The Parquet file with its rows.
    pub rows: String,
    pub note: String,
}
