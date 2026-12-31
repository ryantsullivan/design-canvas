//! Import and export of the open standard for semantic models, Apache Ossie, version 0.3 as it was in December 2026
//! (`core-spec/spec.md` and `core-spec/expression_language.md` there). `docs/MODEL.md` says what goes along and
//! what does not.
//!
//! What the standard has no words for is never left out in silence: it goes along in the places that the standard keeps for
//! others, and the notes say so.

mod export;
mod import;
mod sql;
mod write;

use serde::Serialize;

pub use export::{Exported, TableFields};
pub use import::{Imported, import};

const VERSION: &str = "0.3.0.dev0";
/// Under this name a file has our own words.
const VENDOR: &str = "CANVAS_MODEL";

/// What to tell a person about an import or an export.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Note {
    /// The metric, table or link it is about.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub about: Option<String>,
    pub message: String,
    /// It did not come along.
    pub left_out: bool,
}

/// Words that need quotes to be a name in SQL.
const RESERVED: [&str; 89] = [
    "ALL",
    "AND",
    "ANY",
    "AS",
    "ASC",
    "AT",
    "BETWEEN",
    "BY",
    "CASE",
    "CAST",
    "CHECK",
    "COLUMN",
    "COUNT",
    "CREATE",
    "CROSS",
    "CURRENT",
    "DATE",
    "DAY",
    "DEFAULT",
    "DELETE",
    "DESC",
    "DISTINCT",
    "DROP",
    "ELSE",
    "END",
    "ESCAPE",
    "EXCEPT",
    "EXISTS",
    "EXTRACT",
    "FALSE",
    "FILTER",
    "FOR",
    "FROM",
    "FULL",
    "GROUP",
    "HAVING",
    "HOUR",
    "ILIKE",
    "IN",
    "INNER",
    "INSERT",
    "INTERSECT",
    "INTERVAL",
    "INTO",
    "IS",
    "JOIN",
    "KEY",
    "LEFT",
    "LIKE",
    "LIMIT",
    "MINUTE",
    "MONTH",
    "NOT",
    "NULL",
    "OF",
    "OFFSET",
    "ON",
    "OR",
    "ORDER",
    "OUTER",
    "OVER",
    "PARTITION",
    "PRIMARY",
    "QUARTER",
    "RANGE",
    "RIGHT",
    "ROW",
    "ROWS",
    "SECOND",
    "SELECT",
    "SET",
    "SOURCE",
    "SUM",
    "TABLE",
    "THEN",
    "TIME",
    "TIMESTAMP",
    "TO",
    "TRUE",
    "UNION",
    "UNIQUE",
    "UPDATE",
    "USER",
    "USING",
    "VALUES",
    "WEEK",
    "WHEN",
    "WHERE",
    "YEAR",
];

/// A name as SQL writes it.
fn ident(name: &str) -> String {
    let mut letters = name.bytes();
    let plain = letters.next().is_some_and(|b| b.is_ascii_alphabetic() || b == b'_')
        && letters.all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !RESERVED.contains(&name.to_ascii_uppercase().as_str());
    if plain { name.to_string() } else { format!("\"{}\"", name.replace('"', "\"\"")) }
}

/// The name that SQL means.
fn unquoted(name: &str) -> String {
    match name.strip_prefix('"').and_then(|name| name.strip_suffix('"')) {
        Some(name) => name.replace("\"\"", "\""),
        None => name.to_string(),
    }
}
