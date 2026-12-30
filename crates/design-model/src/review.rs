//! How far the review of a design is, and what was decided: `review.json`. The other canvases keep
//! the same file.

use serde::{Deserialize, Serialize};

use crate::{Extra, ReadError};

/// A design with no `review.json` is a draft that nothing was decided about.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Review {
    #[serde(default)]
    pub state: ReviewState,
    #[serde(default)]
    pub reviewers: Vec<String>,
    /// Oldest first.
    #[serde(default)]
    pub decisions: Vec<Decision>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ReviewState {
    #[default]
    Draft,
    InReview,
    Approved,
    /// A state from a newer version, kept as it is.
    #[serde(untagged)]
    Other(String),
}

/// The state of a design whose `review.json` cannot be read, so nobody takes it for a draft.
const UNREADABLE: &str = "unreadable";

impl ReviewState {
    /// As it stands in a sentence.
    pub fn says(&self) -> &str {
        match self {
            Self::Draft => "a draft",
            Self::InReview => "in review",
            Self::Approved => "approved",
            Self::Other(state) if state == UNREADABLE => "one whose `review.json` cannot be read",
            Self::Other(state) => state,
        }
    }
}

/// An entry of the decision log.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Decision {
    /// RFC 3339, in UTC.
    #[serde(default)]
    pub date: String,
    pub decision: String,
    #[serde(default)]
    pub by: String,
    /// The state the design got with it, when it got another one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<ReviewState>,
    #[serde(flatten)]
    pub extra: Extra,
}

impl Review {
    pub const FILE: &str = "review.json";

    pub fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        let mut review: Self = crate::read_versioned(bytes, 1)?;
        review.decisions.sort_by(|a, b| a.date.cmp(&b.date));
        Ok(review)
    }

    /// What stands in for a file that cannot be read.
    pub fn unreadable() -> Self {
        Self { state: ReviewState::Other(UNREADABLE.into()), ..Self::default() }
    }

    /// The file as it is written.
    pub fn to_file(&self) -> Vec<u8> {
        crate::to_file(self)
    }

    /// Whether it says nothing, so it needs no file.
    pub fn is_blank(&self) -> bool {
        *self == Self::default()
    }
}
