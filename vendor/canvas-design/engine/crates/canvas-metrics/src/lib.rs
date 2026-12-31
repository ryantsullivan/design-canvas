//! Metrics for the canvases that need them.
//!
//! A metric is one line in a small language that reads like a spreadsheet's formulas, `gap = revenue - target`.
//! An [`Engine`] holds a [`Model`] of such lines and the tables they are about, and answers [`Question`]s: which
//! metrics, by which fields, for which rows. The same code runs in the engine of a canvas and, through [`wire`],
//! as WebAssembly in its page and in an exported file, so a number is the same everywhere.
//!
//! The words of the language are in `docs/METRICS.md`.
//!
//! ```
//! use canvas_metrics::{Engine, Model, Question};
//!
//! let mut engine = Engine::new();
//! engine.set_model(Model::read("revenue = SUM(Sales[Revenue])\npart = revenue SHARE OF ALL Sales[Shop]")?)?;
//! engine.set_table(serde_json::from_str(r#"{ "name": "Sales", "columns": [
//!     { "name": "Shop", "kind": "text", "values": ["Old Mill", "Harbor", "Harbor"] },
//!     { "name": "Revenue", "kind": "decimal", "values": [10.10, 20.20, 10.10] }
//! ] }"#).unwrap())?;
//!
//! let question: Question =
//!     serde_json::from_str(r#"{ "metrics": ["revenue", "part"], "by": ["Sales[Shop]"] }"#).unwrap();
//! let answer = serde_json::to_value(engine.ask(&question)?).unwrap();
//! assert_eq!(answer["rows"], serde_json::json!([["Harbor", 30.3, 0.75], ["Old Mill", 10.1, 0.25]]));
//! # Ok::<(), canvas_metrics::Problem>(())
//! ```

mod adding;
mod calendar;
mod clock;
mod compile;
mod each;
mod engine;
mod error;
mod json;
mod lines;
mod many;
mod number;
mod ops;
mod parse;
mod question;
mod ranges;
mod rows;
mod scenarios;
mod schema;
mod seek;
mod syntax;
mod table;
mod times;
pub mod wire;

pub use calendar::{Calendar, Day, Pattern, Season, Unit, parse_day, write_day};
pub use compile::Blank;
pub use engine::{Behind, Described, Engine, Rows};
pub use error::{Code, Problem, Result};
pub use json::from_json;
pub use lines::{
    Check, ColumnLine, FieldLine, First, Format, Good, Holds, Input, Line, Link, Metric, Model,
    Moved, Scenario, Shown, Stages, TableLine,
};
pub use number::Number;
pub use parse::{expr as read_formula, field as read_field};
pub use question::*;
pub use ranges::Ranges;
pub use scenarios::{BASE, INPUTS, SCENARIO, YOURS, by_scenario};
pub use schema::LinkReport;
pub use seek::{Seek, Sought};
pub use syntax::{Aggregate, Earlier, Expr, FieldName, Function, Op, Scope, Whole, Window};
pub use table::{ColumnData, Kind, Raw, RawValues, TableData, Values};
