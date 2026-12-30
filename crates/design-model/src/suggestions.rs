//! Suggestions: changes to one artboard that wait for the person, one file each,
//! `suggestions/<id>.json`.

use serde::{Deserialize, Serialize};

use crate::{Artboard, Author, Extra, ReadError};

/// The newest version of a suggestion file this code reads and writes.
pub const SUGGESTIONS_VERSION: u32 = 1;

/// A suggestion. Its id is the name of its file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub version: u32,
    pub author: Author,
    /// RFC 3339, in UTC.
    pub created_at: String,
    /// Why, in a sentence for the person.
    pub reason: String,
    /// The same for suggestions that belong together.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch: Option<String>,
    /// The id of the artboard it changes, adds or removes.
    pub artboard: String,
    /// The artboard it was made for. None when it adds one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<Side>,
    /// The artboard as suggested. None when it removes it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<Side>,
    /// The changes before the last one, oldest first, when it holds several that the person can take
    /// one by one. `reason` is that of the last, which leads to `after`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<Step>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// One side of a suggestion: a whole artboard.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Side {
    pub board: Artboard,
    pub source: String,
}

/// One of several changes in a suggestion.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Step {
    /// Why, in a sentence for the person.
    pub reason: String,
    /// The artboard with this change and those before it.
    pub after: Side,
}

impl Suggestion {
    /// Read `suggestions/<id>.json`.
    pub fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        crate::read_versioned(bytes, SUGGESTIONS_VERSION)
    }

    /// The file as it is written.
    pub fn to_file(&self) -> Vec<u8> {
        crate::to_file(self)
    }

    /// Why each of its changes is made, in the order they were made.
    pub fn reasons(&self) -> impl Iterator<Item = &str> {
        self.steps.iter().map(|s| s.reason.as_str()).chain([self.reason.as_str()])
    }

    /// What it does to its artboard: `add`, `remove` or `change`.
    pub fn kind(&self) -> &'static str {
        match (&self.before, &self.after) {
            (None, _) => "add",
            (_, None) => "remove",
            _ => "change",
        }
    }
}
