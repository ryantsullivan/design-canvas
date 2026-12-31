//! Changes to the file, the same for a menu, for Claude and for a suggestion that somebody accepts.

use canvas_metrics::{Code, FieldName, Line, Problem, Result, read_field};
use serde::{Deserialize, Serialize};

use crate::file::{ModelFile, What, both, says_twice};
use crate::line::{Author, Change, Date, Entry, Own, Suggestion, Verified, plain_name, problem};
use crate::names::{self, Named};
use crate::suggest::{Refused, Settle};

/// One step of a change. `key` is what a line is called by, as [`crate::View`] has it: `metric revenue`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Edit {
    /// A new line. It is refused when there is one of its name.
    Add {
        line: Written,
    },
    /// Another line in the place of one that is there.
    Set {
        key: String,
        line: Written,
    },
    Remove {
        key: String,
    },
    /// Another name for a metric, a table or a field, wherever the model has it.
    Rename {
        what: Kind,
        name: String,
        to: String,
    },
    /// Somebody looked at the metric and says that it is right. Only a person can.
    Verify {
        metric: String,
        by: String,
        on: Date,
    },
    Unverify {
        metric: String,
    },
    /// Keep these edits as a suggestion instead of making them.
    Suggest(Box<Suggest>),
    /// Accept or reject changes of a suggestion.
    Settle(Settle),
}

/// A line as text, or in parts from a menu.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Written {
    Text(String),
    Parts(Entry),
}

/// What gets another name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// Or an input, since a formula names both alike.
    Metric,
    Table,
    /// `Sales[Revenue]`, to a name without its table: `Net revenue`.
    Field,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggest {
    pub id: String,
    pub author: Author,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub edits: Vec<Edit>,
}

/// The file after a change, and what to tell about it.
#[derive(Clone, Debug, Serialize)]
pub struct Changed {
    #[serde(skip)]
    pub file: ModelFile,
    /// Metrics whose numbers can be different now.
    pub moved: Vec<String>,
    /// What is wrong now and was not before, such as a metric that uses one that went.
    pub problems: Vec<Problem>,
    /// Suggested changes that stay, and why.
    pub refused: Vec<Refused>,
}

impl Written {
    pub(crate) fn entry(&self) -> Result<Entry> {
        let text = match self {
            Written::Text(text) => text.clone(),
            Written::Parts(parts) => parts.to_string(),
        };
        // Parts are read back too, so that nothing gets into the file that cannot be read from it.
        let mut pieces = crate::file::pieces(&text);
        match pieces.len() {
            1 => Entry::read(&pieces.remove(0)),
            0 => Err(problem(Code::Syntax, "There is nothing on this line.")),
            _ => Err(problem(Code::Syntax, "This is more than one line.")),
        }
    }
}

impl ModelFile {
    /// Makes all of the edits, or none when one of them cannot be made.
    pub fn change(&self, edits: &[Edit]) -> Result<Changed> {
        if let Some(problem) = self.newer() {
            return Err(problem);
        }
        let mut file = self.clone();
        let mut moved: Vec<String> = Vec::new();
        let mut refused = Vec::new();
        for edit in edits {
            let before = file.clone();
            refused.extend(file.make(edit)?);
            // Another name for the same thing moves no number.
            let only_name = matches!(edit, Edit::Rename { what: Kind::Metric | Kind::Table, .. });
            if !only_name {
                for name in before.moved(&file) {
                    if !moved.contains(&name) {
                        moved.push(name);
                    }
                }
            }
            file.drop_marks();
        }
        let key = |p: &Problem| (p.code, p.message.clone());
        let old: Vec<_> = self.problems().iter().map(key).collect();
        let problems = file.problems().into_iter().filter(|p| !old.contains(&key(p))).collect();
        Ok(Changed { file, moved, problems, refused })
    }

    fn make(&mut self, edit: &Edit) -> Result<Vec<Refused>> {
        match edit {
            Edit::Add { line } => self.add(allowed(line.entry()?)?)?,
            Edit::Set { key, line } => {
                let at = self.find(key)?;
                self.set(at, allowed(line.entry()?)?)?;
            }
            Edit::Remove { key } => {
                let at = self.find(key)?;
                self.remove(at);
            }
            Edit::Rename { what, name, to } => self.rename(*what, name, to)?,
            Edit::Verify { metric, by, on } => {
                let key = format!("metric {metric}").to_lowercase();
                let Some(Entry::Metrics(Line::Metric(own))) = self.get(&key) else {
                    return Err(no_metric(metric));
                };
                let metric = own.name.clone();
                let Some(seal) = self.seal(&metric) else { return Err(says_twice(&key)) };
                if by.trim().is_empty() {
                    return Err(problem(Code::Syntax, "Say who verified it."));
                }
                self.unverify(&metric);
                self.insert(Entry::Own(Own::Verified(Verified {
                    metric,
                    by: by.clone(),
                    on: *on,
                    seal,
                })));
            }
            Edit::Unverify { metric } => {
                if !self.unverify(metric) {
                    return Err(no_metric(metric));
                }
            }
            Edit::Suggest(suggest) => self.suggest(suggest)?,
            Edit::Settle(settle) => return self.settle(settle),
        }
        Ok(Vec::new())
    }

    pub(crate) fn add(&mut self, entry: Entry) -> Result<()> {
        let key = entry.key();
        if self.has(&key) {
            let message = format!("The model has “{key}” already.");
            return Err(problem(Code::TwiceNamed, message));
        }
        self.one_name(&entry)?;
        self.insert(entry);
        Ok(())
    }

    pub(crate) fn set(&mut self, at: usize, entry: Entry) -> Result<()> {
        let key = entry.key();
        let taken = self.parts.iter().enumerate().any(|(i, part)| {
            i != at && matches!(&part.what, What::Entry(other) if other.key() == key)
        });
        if taken {
            let message = format!("The model has “{key}” already.");
            return Err(problem(Code::TwiceNamed, message));
        }
        if !matches!(&self.parts[at].what, What::Entry(old) if old.key() == key) {
            self.one_name(&entry)?;
        }
        self.put(at, entry);
        Ok(())
    }

    /// Whether a formula already means something by this name.
    fn is_named(&self, name: &str) -> bool {
        self.input(name).is_some() || self.has(&format!("metric {name}").to_lowercase())
    }

    /// An input and a metric cannot share a name.
    fn one_name(&self, entry: &Entry) -> Result<()> {
        let taken = match entry {
            Entry::Metrics(Line::Metric(m)) if self.input(&m.name).is_some() => &m.name,
            Entry::Metrics(Line::Input(i)) if self.is_named(&i.name) => &i.name,
            _ => return Ok(()),
        };
        Err(problem(Code::TwiceNamed, both(taken)))
    }

    fn unverify(&mut self, metric: &str) -> bool {
        let key = format!("verified {metric}").to_lowercase();
        let of = |part: &crate::file::Part| matches!(&part.what, What::Entry(e) if e.key() == key);
        let mut any = false;
        while let Some(at) = self.parts.iter().position(of) {
            self.remove(at);
            any = true;
        }
        any
    }

    /// A mark goes with the words that it stood for.
    fn drop_marks(&mut self) {
        let gone: Vec<String> =
            self.marks().filter(|mark| !self.holds(mark)).map(|mark| mark.metric.clone()).collect();
        for metric in gone {
            self.unverify(&metric);
        }
    }

    fn rename(&mut self, what: Kind, name: &str, to: &str) -> Result<()> {
        let to = to.trim();
        let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
        let field = match what {
            Kind::Field => Some(read_field(name)?),
            _ => None,
        };
        let bad = match what {
            // Read as a line, so that a word of the language is refused as well.
            Kind::Metric => !plain_name(to) || Line::read(&format!("{to} = 1")).is_err(),
            Kind::Table => to.is_empty() || to.contains(['\n', '\r']) || same(to, "Calendar"),
            Kind::Field => to.is_empty() || to.contains(['\n', '\r']),
        };
        if bad {
            return Err(problem(Code::Syntax, format!("“{to}” cannot be a name here.")));
        }
        let is_input = what == Kind::Metric && self.input(name).is_some();
        if what == Kind::Metric && !is_input && !self.has(&format!("metric {name}").to_lowercase())
        {
            return Err(no_metric(name));
        }
        let taken = match what {
            Kind::Metric => format!("metric {to}"),
            Kind::Table => format!("table {to}"),
            Kind::Field => field.as_ref().map_or(String::new(), |own| {
                format!("field {}", FieldName { table: own.table.clone(), field: to.to_string() })
            }),
        };
        if !same(name, to) && self.has(&taken.to_lowercase()) {
            return Err(problem(Code::TwiceNamed, format!("The model has “{taken}” already.")));
        }
        if what == Kind::Metric && !same(name, to) && self.is_named(to) {
            return Err(problem(Code::TwiceNamed, format!("The model has “{to}” already.")));
        }
        let marks: Vec<Verified> = self.marks().filter(|mark| self.holds(mark)).cloned().collect();

        let own_field = |f: &mut FieldName| match &field {
            Some(own) if same(&own.table, &f.table) && same(&own.field, &f.field) => {
                f.field = to.to_string();
            }
            None if what == Kind::Table && same(&f.table, name) => f.table = to.to_string(),
            _ => {}
        };
        for at in 0..self.parts.len() {
            let What::Entry(entry) = &self.parts[at].what else { continue };
            let mut entry = entry.clone();
            match &mut entry {
                Entry::Metrics(line) => {
                    match line {
                        Line::Metric(m) if what == Kind::Metric && same(&m.name, name) => {
                            m.name = to.to_string();
                        }
                        Line::Input(i) if what == Kind::Metric && same(&i.name, name) => {
                            i.name = to.to_string();
                        }
                        Line::Table(t) if what == Kind::Table && same(&t.name, name) => {
                            t.name = to.to_string();
                        }
                        Line::Table(t) => {
                            if let (Some(own), Some(date)) = (&field, &mut t.date)
                                && same(&own.table, &t.name)
                                && same(&own.field, date)
                            {
                                *date = to.to_string();
                            }
                        }
                        Line::Field(own) => own_field(&mut own.name),
                        _ => {}
                    }
                    names::each(line, &mut |named| match named {
                        Named::Metric(own) if what == Kind::Metric && same(own, name) => {
                            *own = to.to_string();
                        }
                        Named::Table(own) if what == Kind::Table && same(own, name) => {
                            *own = to.to_string();
                        }
                        Named::Field(own) => own_field(own),
                        _ => {}
                    });
                }
                Entry::Own(Own::Level(level)) => level.fields.iter_mut().for_each(own_field),
                Entry::Own(Own::Events(events)) => {
                    [&mut events.what, &mut events.from].into_iter().for_each(own_field);
                    events.to.iter_mut().for_each(own_field);
                }
                Entry::Own(_) => {}
            }
            self.put(at, entry);
        }
        // Under another name of a table, or of a metric they use, the others are still what was verified. The metric
        // that got the new name says something else now, and a field can be another column.
        if what != Kind::Field {
            for mut mark in marks {
                if what == Kind::Metric && same(&mark.metric, name) {
                    continue;
                }
                let Some(seal) = self.seal(&mark.metric) else { continue };
                let at = self.find(&format!("verified {}", mark.metric))?;
                mark.seal = seal;
                self.put(at, Entry::Own(Own::Verified(mark)));
            }
        }
        Ok(())
    }

    fn suggest(&mut self, suggest: &Suggest) -> Result<()> {
        let mut after = self.clone();
        for edit in &suggest.edits {
            if matches!(
                edit,
                Edit::Verify { .. } | Edit::Unverify { .. } | Edit::Suggest(_) | Edit::Settle(_)
            ) {
                let message = "A suggestion can only change the lines of the model.";
                return Err(problem(Code::Unsupported, message));
            }
            after.make(edit)?;
        }
        let changes = self.differences(&after);
        if changes.is_empty() {
            return Err(problem(Code::Unsupported, "This would change nothing."));
        }
        let suggestion = Entry::Own(Own::Suggestion(Suggestion {
            id: suggest.id.clone(),
            author: suggest.author.clone(),
            created_at: suggest.created_at.clone(),
            batch: suggest.batch.clone(),
            reason: suggest.reason.clone(),
            changes,
        }));
        // Read back, so that an id or a time that no file can hold is refused here.
        self.add(Entry::read(&suggestion.to_string())?)
    }

    /// The lines that differ, in the order of the file after it.
    pub(crate) fn differences(&self, after: &ModelFile) -> Vec<Change> {
        let lines = |file: &ModelFile| -> Vec<(String, String)> {
            let entries = file.entries().map(|placed| placed.entry);
            entries.filter(|e| e.can_be_suggested()).map(|e| (e.key(), e.to_string())).collect()
        };
        let (old, new) = (lines(self), lines(after));
        let of = |lines: &[(String, String)], key: &str| {
            lines.iter().find(|(own, _)| own == key).map(|(_, text)| text.clone())
        };
        let mut out: Vec<Change> = new
            .iter()
            .map(|(key, text)| Change { before: of(&old, key), after: Some(text.clone()) })
            .filter(|change| change.before != change.after)
            .collect();
        let gone = old.iter().filter(|(key, _)| of(&new, key).is_none());
        out.extend(gone.map(|(_, text)| Change { before: Some(text.clone()), after: None }));
        out
    }
}

/// Marks and suggestions have edits of their own, so that nothing says it was verified when it was not.
fn allowed(entry: Entry) -> Result<Entry> {
    if entry.can_be_suggested() {
        return Ok(entry);
    }
    Err(problem(Code::Unsupported, "This line is not written by hand."))
}

fn no_metric(name: &str) -> Problem {
    problem(Code::UnknownName, format!("There is no metric named {name}."))
}
