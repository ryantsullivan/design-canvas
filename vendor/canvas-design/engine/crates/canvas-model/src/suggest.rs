//! Suggestions are kept once, in the model, so every canvas that uses it shows the same ones, and a yes in one place
//! settles them everywhere.

use canvas_metrics::{Code, Result};
use serde::{Deserialize, Serialize};

use crate::file::ModelFile;
use crate::line::{Change, Entry, Own, problem};

/// How a change stands against the model as it is now.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Standing {
    /// It can be accepted.
    Open,
    /// The model has it already.
    Done,
    /// Somebody changed that line since, or the change cannot be read. It can only be rejected.
    Stale,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Settle {
    pub suggestion: String,
    pub accept: bool,
    /// By their numbers from 0. All of them when left out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub changes: Option<Vec<usize>>,
}

/// A change that stays, and why, as a sentence for the person.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Refused {
    pub change: usize,
    pub why: String,
}

struct Sides {
    before: Option<Entry>,
    after: Option<Entry>,
}

fn sides(change: &Change) -> Result<Sides> {
    let read = |text: &Option<String>| match text {
        None => Ok(None),
        Some(text) => match Entry::read(text)? {
            entry if entry.can_be_suggested() => Ok(Some(entry)),
            _ => Err(problem(Code::Unsupported, "This line cannot be suggested.")),
        },
    };
    let sides = Sides { before: read(&change.before)?, after: read(&change.after)? };
    if sides.before.is_none() && sides.after.is_none() {
        return Err(problem(Code::Syntax, "This change says nothing."));
    }
    Ok(sides)
}

impl ModelFile {
    pub fn standing(&self, change: &Change) -> Standing {
        let Ok(Sides { before, after }) = sides(change) else { return Standing::Stale };
        // The text, since two ways to write a number are one.
        let is = |entry: &Entry| {
            self.get(&entry.key()).is_some_and(|own| own.to_string() == entry.to_string())
        };
        let gone = |entry: &Entry| !self.has(&entry.key());
        let (open, done) = match (&before, &after) {
            (Some(before), Some(after)) => {
                let renamed = before.key() != after.key();
                (is(before) && (!renamed || gone(after)), is(after) && (!renamed || gone(before)))
            }
            (None, Some(after)) => (gone(after), is(after)),
            (Some(before), None) => (is(before), gone(before)),
            (None, None) => (false, false),
        };
        match (done, open) {
            (true, _) => Standing::Done,
            (_, true) => Standing::Open,
            _ => Standing::Stale,
        }
    }

    /// The model with a suggestion accepted, to ask it the same questions and show what would move.
    pub fn with(&self, suggestion: &str) -> Result<crate::Changed> {
        self.change(&[crate::Edit::Settle(Settle {
            suggestion: suggestion.to_string(),
            accept: true,
            changes: None,
        })])
    }

    pub(crate) fn settle(&mut self, settle: &Settle) -> Result<Vec<Refused>> {
        let at = self.find(&format!("suggestion {}", settle.suggestion))?;
        let crate::file::What::Entry(Entry::Own(Own::Suggestion(own))) = &self.parts[at].what
        else {
            return Err(problem(Code::UnknownName, "This suggestion cannot be read."));
        };
        let mut own = own.clone();
        let picked = |i: usize| settle.changes.as_ref().is_none_or(|picked| picked.contains(&i));
        let mut refused = Vec::new();
        let mut left = Vec::new();
        for (i, change) in own.changes.iter().enumerate() {
            if !picked(i) {
                left.push(change.clone());
                continue;
            }
            if !settle.accept {
                continue;
            }
            match self.standing(change) {
                Standing::Done => {}
                Standing::Open => self.accept(change)?,
                Standing::Stale => {
                    let why = match sides(change) {
                        Ok(_) => "Somebody changed this line since it was suggested.".to_string(),
                        Err(problem) => problem.message,
                    };
                    refused.push(Refused { change: i, why });
                    left.push(change.clone());
                }
            }
        }
        // Accepting moved it.
        let at = self.find(&format!("suggestion {}", settle.suggestion))?;
        if left.is_empty() {
            self.remove(at);
        } else {
            own.changes = left;
            self.put(at, Entry::Own(Own::Suggestion(own)));
        }
        Ok(refused)
    }

    fn accept(&mut self, change: &Change) -> Result<()> {
        match sides(change)? {
            Sides { before: Some(before), after: Some(after) } => {
                let at = self.find(&before.key())?;
                self.set(at, after)
            }
            Sides { before: None, after: Some(after) } => self.add(after),
            Sides { before: Some(before), after: None } => {
                let at = self.find(&before.key())?;
                self.remove(at);
                Ok(())
            }
            Sides { before: None, after: None } => Ok(()),
        }
    }
}
