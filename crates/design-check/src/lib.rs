//! Holds a design to its kit. Pure functions over what the caller read: the manifest, the artboards'
//! code, the kit's rules, catalog and tokens, and what a page measured once it drew an artboard.
//!
//! - [`Board::check`] looks at one artboard: raw colours, sizes off the kit's scales, looks the kit
//!   bans, components it does not have, contrast and tap targets.
//! - [`check_canvas`] looks at the design as a whole: states a screen is missing, and flows that lead
//!   nowhere.
//! - [`leaks`] looks for what should not leave the project in an export.
//!
//! What only shows once code runs, such as a colour a function works out, is not guessed at. Contrast
//! and tap targets are certain only in [`Drawn`], and code says what it can until then.

mod canvas;
mod code;
mod color;
mod css;
mod drawn;
mod kit;
mod leaks;
mod rules;

use serde::{Deserialize, Serialize};

pub use canvas::check_canvas;
pub use code::Board;
pub use color::{Color, contrast};
pub use css::set_in as variables_in;
pub use drawn::{Control, Drawn, Words};
pub use kit::{Catalog, Component, Kit, Prop, Tokens};
pub use leaks::{Leak, leaks};
pub use rules::{Banned, Contrast, Limit, Prefer, Rules, Scale, States, TapTarget};

/// One thing that does not follow the kit, or that would not work.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// A short name for the kind of finding, such as `raw-color`, or the id of a look the kit bans.
    pub rule: String,
    pub severity: Severity,
    /// What is wrong and what to do about it.
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artboard: Option<String>,
    /// The element's id in the source that was checked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flow: Option<String>,
    /// For a screen without all its states: the ones to add.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing: Vec<String>,
    /// The place in the artboard's source, from line 1 and column 1.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub column: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Severity {
    /// It breaks the kit, or does not work.
    Error,
    /// It is probably not meant, and there can be a reason for it.
    Warning,
}

impl Finding {
    pub fn new(rule: &str, severity: Severity, message: impl Into<String>) -> Self {
        Self {
            rule: rule.into(),
            severity,
            message: message.into(),
            artboard: None,
            element: None,
            flow: None,
            missing: vec![],
            line: None,
            column: None,
        }
    }

    pub fn on(mut self, artboard: &str) -> Self {
        self.artboard = Some(artboard.into());
        self
    }
}

/// `a`, `b` or `c`.
fn either<S: AsRef<str>>(items: &[S]) -> String {
    let quoted: Vec<String> = items.iter().map(|s| format!("`{}`", s.as_ref())).collect();
    match quoted.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} or {last}", rest.join(", ")),
        _ => quoted.concat(),
    }
}
