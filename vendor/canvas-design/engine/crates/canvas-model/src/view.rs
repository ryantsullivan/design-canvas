//! The file as JSON, for a page and for Claude's tools.

use canvas_metrics::{FieldName, Line, Problem};
use serde::Serialize;

use crate::file::{ModelFile, What, sort_of_broken};
use crate::line::{Author, Change, Date, Entry, Own};
use crate::suggest::Standing;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct View {
    /// Every line but the comments, in the order of the file. Suggestions and marks are below.
    pub lines: Vec<ViewLine>,
    pub suggestions: Vec<ViewSuggestion>,
    /// What bars open into, from broad to fine. For a field that is in several, the first counts.
    pub levels: Vec<Vec<FieldName>>,
    /// Which fields mean the same in two tables, from the many rows to the one.
    pub links: Vec<ViewLink>,
    /// The date that a table goes by, where its line names one. The engine knows the others: `Engine::dates`.
    pub dates: Vec<FieldName>,
    pub problems: Vec<Problem>,
    /// The lines that numbers come from, as the engine in a page takes them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metrics: Option<String>,
    /// Why there are no numbers at all, when there are none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stopped: Option<Problem>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ViewLine {
    /// What it is called by in an edit.
    pub key: String,
    /// `metric`, `table`, `level` and so on.
    pub sort: String,
    /// From 1.
    pub line: usize,
    pub text: String,
    /// For menus. They go back into an edit as they are, or changed. Not there when the line cannot be read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parts: Option<Entry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verified: Option<ViewMark>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ViewMark {
    pub by: String,
    pub on: Date,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ViewLink {
    pub from: Vec<FieldName>,
    pub to: Vec<FieldName>,
    /// Many to many, so the two sides do not mean the same.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub both: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewSuggestion {
    pub id: String,
    pub author: Author,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub changes: Vec<ViewChange>,
    /// The metrics whose numbers it can move.
    pub moves: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ViewChange {
    #[serde(flatten)]
    pub change: Change,
    pub standing: Standing,
}

fn sort(entry: &Entry) -> &'static str {
    match entry {
        Entry::Metrics(line) => match line {
            Line::Table(_) => "table",
            Line::Link(_) => "link",
            Line::Metric(_) => "metric",
            Line::Input(_) => "input",
            Line::Scenario(_) => "scenario",
            Line::Field(_) => "field",
            Line::Column(_) => "column",
            Line::Check(_) => "check",
            Line::Calendar(_) => "calendar",
            Line::Season(_) => "season",
            Line::Stages(_) => "stages",
            Line::Currency(_) => "currency",
        },
        Entry::Own(own) => match own {
            Own::Model(_) => "model",
            Own::Level(_) => "level",
            Own::Event(_) => "event",
            Own::Events(_) => "events",
            Own::Query(_) => "query",
            Own::Command(_) => "command",
            Own::Verified(_) => "verified",
            Own::Suggestion(_) => "suggestion",
        },
    }
}

impl ModelFile {
    pub fn view(&self) -> View {
        let mut lines = Vec::new();
        let (mut links, mut dates) = (Vec::new(), Vec::new());
        for (line, part) in self.placed() {
            let text = part.raw.trim_end().replace("\r\n", "\n");
            let own = match &part.what {
                What::Aside => continue,
                What::Broken(_) => ViewLine {
                    key: format!("line {line}"),
                    sort: sort_of_broken(&part.raw).to_lowercase(),
                    line,
                    text,
                    parts: None,
                    verified: None,
                },
                What::Entry(entry) if !entry.can_be_suggested() => continue,
                What::Entry(entry) => {
                    let mut verified = None;
                    match entry {
                        Entry::Metrics(Line::Metric(metric)) => {
                            let mark = self.verified(&metric.name);
                            verified = mark.map(|m| ViewMark { by: m.by.clone(), on: m.on });
                        }
                        Entry::Metrics(Line::Link(link)) => {
                            links.push(ViewLink {
                                from: link.from.clone(),
                                to: link.to.clone(),
                                both: link.both,
                            });
                        }
                        Entry::Metrics(Line::Table(table)) => {
                            dates.extend(table.date.as_ref().map(|date| FieldName {
                                table: table.name.clone(),
                                field: date.clone(),
                            }));
                        }
                        _ => {}
                    }
                    let (key, sort) = (entry.key(), sort(entry).to_string());
                    ViewLine { key, sort, line, text, parts: Some(entry.clone()), verified }
                }
            };
            lines.push(own);
        }
        let suggestion = |own: &crate::Suggestion| ViewSuggestion {
            id: own.id.clone(),
            author: own.author.clone(),
            created_at: own.created_at.clone(),
            batch: own.batch.clone(),
            reason: own.reason.clone(),
            changes: own
                .changes
                .iter()
                .map(|c| ViewChange { change: c.clone(), standing: self.standing(c) })
                .collect(),
            moves: self.with(&own.id).map(|changed| changed.moved).unwrap_or_default(),
        };
        let (metrics, stopped) = match self.numbers() {
            Ok(lines) => (Some(lines.iter().map(|line| format!("{line}\n")).collect()), None),
            Err(problem) => (None, Some(problem)),
        };
        View {
            lines,
            suggestions: self.suggestions().map(suggestion).collect(),
            levels: self.levels().map(|level| level.fields.clone()).collect(),
            links,
            dates,
            problems: self.problems(),
            metrics,
            stopped,
        }
    }
}
