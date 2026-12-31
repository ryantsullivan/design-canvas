//! The model: one file, `shop.model`, that sheets, dashboards and workflows all read, change and calculate from in the
//! same way. It has the tables, the links between them, the metrics, the calendar, the levels, the events, the
//! queries and the checks, and also what was verified and what somebody suggested.
//!
//! The format is in `docs/MODEL.md`, and the language of its metrics in `docs/METRICS.md`. This crate turns text into
//! text and knows no files, but for `disk`.
//!
//! ```
//! use canvas_model::{Edit, ModelFile};
//!
//! let file = ModelFile::read("model 1\n\n# From the till.\nrevenue = SUM(Sales[Revenue])\ndouble = revenue * 2\n");
//! let edit: Edit = serde_json::from_str(
//!     r#"{ "op": "set", "key": "metric revenue", "line": "revenue = SUM(Sales[Net])" }"#,
//! ).unwrap();
//! let changed = file.change(&[edit])?;
//! assert_eq!(changed.moved, ["revenue", "double"]);
//! assert!(changed.file.text().contains("# From the till.\nrevenue = SUM(Sales[Net])\n"));
//! let model = changed.file.metrics()?; // For canvas_metrics::Engine.
//! assert_eq!(model.metrics.len(), 2);
//! # Ok::<(), canvas_metrics::Problem>(())
//! ```

#[cfg(feature = "disk")]
pub mod disk;
mod edit;
mod file;
mod line;
mod names;
mod result;
mod seal;
pub mod standard;
mod suggest;
mod view;

pub use canvas_metrics;
pub use edit::{Changed, Edit, Kind as Renamed, Suggest, Written};
pub use file::{ModelFile, Placed};
pub use line::*;
pub use result::*;
pub use suggest::{Refused, Settle, Standing};
pub use view::*;
