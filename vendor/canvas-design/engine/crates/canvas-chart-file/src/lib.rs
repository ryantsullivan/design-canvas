//! How a chart is saved, in sheets, slides, documents and dashboards alike. `docs/CHARTS.md` is the contract, with
//! the whole list.
//!
//! A first draft: names and types, with no drawing. It reads no data and does not say where a chart's numbers come
//! from, since each canvas has its own way: cells, rows on a slide, or the sentence of a widget.
//!
//! - [`CHARTS`] has every chart a person can pick, and [`Kind`] the ways to draw that they come down to.
//! - [`SETTINGS`] has every setting: its name in the file, the part of the chart it belongs to, the everyday words
//!   that find it, and its default. Menus, the search and Claude's tools read this list and keep none of their own.
//! - [`Mark`] is a callout, a line or an arrow, saved as one readable line.
//! - [`set`], [`get`] and [`check`] change, read and look over the settings of one chart.
//!
//! ```
//! use canvas_chart_file::{Fields, get, set};
//! use serde_json::json;
//!
//! let (mut chart, base) = (Fields::new(), Fields::new());
//! set(&mut chart, &base, "value.max", json!(500))?;
//! set(&mut chart, &base, "marks.best", json!("callout highest \"{month}: {value}\""))?;
//! set(&mut chart, &base, "sort", json!("data"))?; // The default, so nothing is saved.
//! assert_eq!(chart.len(), 2);
//! assert_eq!(get(&chart, "value.max"), Some(&json!(500)));
//! # Ok::<(), String>(())
//! ```

mod charts;
mod file;
mod mark;
mod old;
mod settings;

pub use charts::{CHARTS, Chart, Field, Kind, Misleads, Stage, which};
pub use file::{Fields, MOST_CALLOUTS, Problem, check, get, reset, set, with_base};
pub use mark::{Axis, Change, End, Level, Mark, MarkKind, Name, Place, Point, Rule};
pub use old::{Canvas, OLD_KINDS, from_old_kind};
pub use settings::{Names, Office, Part, Reach, SETTINGS, Setting, Takes, Unset, When, setting};
