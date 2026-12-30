//! Comment threads: one file each, `comments/<id>.json`, on an artboard, elements of it or the whole
//! design. A comment sent to Claude is a request, which Claude answers in its thread.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::{Extra, ReadError, Rect, date_of, day_of, is_plain_id};

/// The newest version of a comment file this code reads and writes.
pub const COMMENTS_VERSION: u32 = 1;

/// What Claude is called wherever a person reads it, in the files too. Files from before that say
/// "Claude", so go by `kind` and never by the name.
pub const AI: &str = "AI";

/// A thread. Its id is the name of its file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub version: u32,
    #[serde(default)]
    pub anchor: Anchor,
    #[serde(default)]
    pub status: Status,
    /// Oldest first.
    #[serde(default)]
    pub comments: Vec<Comment>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// What a thread is about: the whole design when it names no artboard.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artboard: Option<String>,
    /// All of them when it is about several artboards. `artboard` is the first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub artboards: Vec<String>,
    /// The `data-dc-id` of each element it is on. None for the artboard as a whole. On a board, the
    /// ids of the items.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub elements: Vec<String>,
    /// The words it is on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quote: Option<String>,
    /// For elements that a loop draws several times: which of them it is on.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub copies: Vec<OneOf>,
    /// Where its pin is on the artboard, or on the canvas when it names no artboard.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<Point>,
    /// Where in the first element its pin is, from the top left corner. Without it the pin is at the top right
    /// corner of what it is on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub within: Option<Point>,
    /// On a board: the area it is about.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<Rect>,
    #[serde(flatten)]
    pub extra: Extra,
}

/// One of the copies of an element that a loop draws.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct OneOf {
    pub element: String,
    /// Which one it is, from 1, and how many there are.
    pub n: u32,
    pub of: u32,
    /// The words in it, and in the row that it is in when that has more.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub words: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub row: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point {
    #[serde(serialize_with = "crate::short")]
    pub x: f64,
    #[serde(serialize_with = "crate::short")]
    pub y: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    #[default]
    Open,
    Resolved,
    /// A status from a newer version, kept as it is.
    #[serde(untagged)]
    Other(String),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    /// `Thread::settle` gives one to a comment that was written without.
    #[serde(default)]
    pub id: String,
    pub author: Author,
    pub body: String,
    /// RFC 3339, in UTC.
    pub created_at: String,
    /// Sent to Claude, so it waits on Claude whatever it says.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub to_claude: bool,
    /// How it got here when it was not written in the project: `copy` for one that a reviewer wrote
    /// in an exported copy. Such a comment is not addressed to Claude, whatever it says.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub via: Option<String>,
    /// When it was last worded differently, RFC 3339 in UTC.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edited_at: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub kind: AuthorKind,
    pub name: String,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthorKind {
    Person,
    Claude,
    #[serde(untagged)]
    Other(String),
}

impl Author {
    pub fn claude() -> Self {
        Self { kind: AuthorKind::Claude, name: AI.into(), extra: Extra::new() }
    }

    pub fn is_claude(&self) -> bool {
        self.kind == AuthorKind::Claude
    }
}

impl Thread {
    /// Read `comments/<id>.json`.
    pub fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        let mut thread: Self = crate::read_versioned(bytes, COMMENTS_VERSION)?;
        thread.settle();
        Ok(thread)
    }

    /// The file as it is written.
    pub fn to_file(&self) -> Vec<u8> {
        crate::to_file(self)
    }

    /// Put the comments in order, and give one that cannot be stored by its id, because it repeats
    /// or has other characters, an id of its own: the same one on every read.
    pub fn settle(&mut self) {
        self.comments.sort_by_cached_key(|c| (c.millis(), c.id.clone()));
        let given: BTreeSet<String> = self.comments.iter().map(|c| c.id.clone()).collect();
        let mut seen = BTreeSet::new();
        for comment in &mut self.comments {
            if !is_plain_id(&comment.id) || seen.contains(&comment.id) {
                let free = |id: &String| !given.contains(id) && !seen.contains(id);
                let id = (1..).map(|n| format!("c-{n}")).find(free);
                comment.id = id.expect("some number is free");
            }
            seen.insert(comment.id.clone());
        }
    }

    /// Whether the thread waits on Claude: it is open, its last word is a person's, and it was
    /// addressed to Claude (sent to Claude, or `@ai`) or Claude already took part in it. What
    /// came back from a copy neither asks for anything nor takes back what somebody here asked.
    pub fn needs_claude(&self) -> bool {
        let to_claude = |c: &Comment| c.via.is_none() && (c.to_claude || mentions_claude(&c.body));
        self.status == Status::Open
            && self.last_here().is_some_and(|last| {
                !last.author.is_claude()
                    && (to_claude(last)
                        || self.comments.first().is_some_and(to_claude)
                        || self.comments.iter().any(|c| c.author.is_claude()))
            })
    }

    /// The last comment that says something and was written in the project, not in a copy.
    pub fn last_here(&self) -> Option<&Comment> {
        self.comments.iter().rev().find(|c| c.via.is_none() && !c.body.trim().is_empty())
    }

    /// The last comment that says something. One that is still empty is not a word yet.
    pub fn last(&self) -> Option<&Comment> {
        self.comments.iter().rev().find(|c| !c.body.trim().is_empty())
    }
}

/// `@ai` as a word of its own, in any case, or `@claude`, as files from before it was called AI have it.
fn mentions_claude(body: &str) -> bool {
    let lower = body.to_ascii_lowercase();
    let word = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == '_');
    ["@ai", "@claude"].iter().flat_map(|name| lower.match_indices(name)).any(|(at, found)| {
        let mut after = lower[at + found.len()..].chars();
        let next = after.next();
        // A package such as `@ai-kit/react` is none.
        let goes_on = matches!(next, Some('-' | '/' | '.')) && word(after.next());
        !word(lower[..at].chars().next_back()) && !word(next) && !goes_on
    })
}

impl Comment {
    /// When it was made, in milliseconds since 1970, and 0 when that cannot be read.
    pub fn millis(&self) -> u64 {
        millis(&self.created_at).unwrap_or_default()
    }
}

/// The time now, and always after `last`, also when that one comes from a clock that is ahead. To
/// the millisecond, so what is made within one second still sorts as it was made.
pub fn now_after(last: Option<&Comment>) -> String {
    now_past(last.map(|last| last.created_at.as_str()))
}

/// As [`now_after`], for a time as it is written. One that cannot be read is no time to be after.
pub fn now_past(last: Option<&str>) -> String {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    let now = since.unwrap_or_default().as_millis() as u64;
    time_of(now.max(last.and_then(millis).map_or(0, |last| last + 1)))
}

/// Milliseconds since 1970 in RFC 3339, in UTC.
pub fn time_of(millis: u64) -> String {
    format!("{}.{:03}Z", rfc3339(millis / 1000).trim_end_matches('Z'), millis % 1000)
}

/// Read an RFC 3339 time, with any precision and offset, as milliseconds since 1970.
pub fn millis(time: &str) -> Option<u64> {
    let number = |from: usize, to: usize| -> Option<i64> {
        let digits = time.get(from..to)?;
        digits.bytes().all(|b| b.is_ascii_digit()).then(|| digits.parse().ok())?
    };
    let (y, m, d) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
    let seconds = number(11, 13)? * 3600 + number(14, 16)? * 60 + number(17, 19)?;
    let rest = time.get(19..)?;
    let end = rest.find(['Z', 'z', '+', '-'])?;
    let (fraction, offset) = rest.split_at(end);
    let fraction = fraction.trim_start_matches('.').get(..3.min(fraction.len().max(1) - 1))?;
    let fraction: i64 = format!("{fraction:0<3}").parse().ok()?;
    let offset = match offset.split_at(1) {
        ("+" | "-", at) => {
            let (hours, minutes) = at.split_once(':')?;
            let at = hours.parse::<i64>().ok()? * 3600 + minutes.parse::<i64>().ok()? * 60;
            if offset.starts_with('-') { -at } else { at }
        }
        _ => 0,
    };
    let days = day_of(y, m, d);
    u64::try_from((days * 86_400 + seconds - offset) * 1000 + fraction).ok()
}

/// Seconds since 1970 as `YYYY-MM-DDTHH:MM:SSZ`.
fn rfc3339(secs: u64) -> String {
    let (y, m, d) = date_of((secs / 86_400) as i64);
    let rem = secs % 86_400;
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}
