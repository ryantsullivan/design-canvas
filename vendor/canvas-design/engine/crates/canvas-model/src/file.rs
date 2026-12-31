//! The file as a whole. Every line keeps its own text, spaces and all, until that line is changed, so a change in one
//! place is a change of one place in Git, and comments stay.

use std::collections::{HashMap, HashSet};

use canvas_metrics::{Code, FieldName, Input, Line, Model, Moved, Problem, Result, Scenario};

use crate::line::{
    Entry, Level, Own, Query, Suggestion, VERSION, begins, first_word, has_block, problem,
};
use crate::names::{self, Named};

/// A model, read from its text. What cannot be read stays in it and is reported.
#[derive(Clone, Debug, Default)]
pub struct ModelFile {
    pub(crate) parts: Vec<Part>,
}

#[derive(Clone, Debug)]
pub(crate) struct Part {
    /// As it stands in the file, line ends included.
    pub raw: String,
    pub what: What,
}

#[derive(Clone, Debug)]
pub(crate) enum What {
    /// Empty lines and comments.
    Aside,
    Entry(Entry),
    Broken(Problem),
}

/// A line and where it is.
#[derive(Clone, Copy, Debug)]
pub struct Placed<'a> {
    /// From 1.
    pub line: usize,
    pub entry: &'a Entry,
}

/// Lines of text, each with the block below it.
fn cut(text: &str) -> Vec<String> {
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let blank = |line: &str| line.trim().is_empty();
    let mut out: Vec<String> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let start = i;
        i += 1;
        if has_block(lines[start]) {
            let mut end = i;
            while let Some(line) = lines.get(end) {
                if blank(line) {
                    end += 1;
                } else if line.starts_with([' ', '\t']) {
                    end += 1;
                    i = end;
                } else {
                    break;
                }
            }
        }
        out.push(lines[start..i].concat());
    }
    out
}

/// The lines that say something, without their ends.
pub(crate) fn pieces(text: &str) -> Vec<String> {
    let says = |piece: &String| !piece.trim().is_empty() && !piece.trim_start().starts_with('#');
    cut(text).into_iter().filter(says).map(|piece| piece.trim_end().to_string()).collect()
}

/// What Git writes around two versions of the same lines.
fn is_conflict(line: &str) -> bool {
    ["<<<<<<<", "=======", ">>>>>>>", "|||||||"].iter().any(|mark| line.starts_with(mark))
}

impl ModelFile {
    /// A model with nothing in it yet.
    pub fn new() -> ModelFile {
        ModelFile::read(&format!("model {VERSION}\n"))
    }

    pub fn read(text: &str) -> ModelFile {
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        let read = |raw: String| {
            let line = raw.trim();
            let what = if line.is_empty() || line.starts_with('#') {
                What::Aside
            } else if is_conflict(&raw) {
                let message = "Git left two versions here. Keep the lines that are right and delete the marks.";
                What::Broken(problem(Code::Syntax, message))
            } else {
                match Entry::read(raw.trim_end()) {
                    Ok(entry) => What::Entry(entry),
                    Err(problem) => What::Broken(problem),
                }
            };
            Part { raw, what }
        };
        ModelFile { parts: cut(text).into_iter().map(read).collect() }
    }

    /// The text of the file. Lines that nobody changed are as they were, to the last space.
    pub fn text(&self) -> String {
        self.parts.iter().map(|part| part.raw.as_str()).collect()
    }

    /// Every part with the number of its first line.
    pub(crate) fn placed(&self) -> impl Iterator<Item = (usize, &Part)> {
        self.parts.iter().scan(1, |line, part| {
            let own = *line;
            *line += part.raw.matches('\n').count();
            Some((own, part))
        })
    }

    pub fn entries(&self) -> impl Iterator<Item = Placed<'_>> {
        self.placed().filter_map(|(line, part)| match &part.what {
            What::Entry(entry) => Some(Placed { line, entry }),
            _ => None,
        })
    }

    pub(crate) fn metric_lines(&self) -> impl Iterator<Item = &canvas_metrics::Metric> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Metrics(Line::Metric(metric)) => Some(metric),
            _ => None,
        })
    }

    pub fn inputs(&self) -> impl Iterator<Item = &Input> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Metrics(Line::Input(input)) => Some(input),
            _ => None,
        })
    }

    pub(crate) fn input(&self, name: &str) -> Option<&Input> {
        self.inputs().find(|input| input.name.to_lowercase() == name.to_lowercase())
    }

    pub fn scenarios(&self) -> impl Iterator<Item = &Scenario> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Metrics(Line::Scenario(scenario)) => Some(scenario),
            _ => None,
        })
    }

    /// Whether every input of a scenario is there and can be what it says.
    fn can_follow(&self, scenario: &Scenario) -> bool {
        scenario.set.iter().all(|own| self.input(&own.input).is_some_and(|i| i.has(own.to)))
    }

    pub fn levels(&self) -> impl Iterator<Item = &Level> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Own(Own::Level(level)) => Some(level),
            _ => None,
        })
    }

    pub fn queries(&self) -> impl Iterator<Item = &Query> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Own(Own::Query(query)) => Some(query),
            _ => None,
        })
    }

    pub fn commands(&self) -> impl Iterator<Item = &Query> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Own(Own::Command(query)) => Some(query),
            _ => None,
        })
    }

    pub fn suggestions(&self) -> impl Iterator<Item = &Suggestion> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Own(Own::Suggestion(suggestion)) => Some(suggestion),
            _ => None,
        })
    }

    /// Why this version cannot work with the file at all.
    pub(crate) fn newer(&self) -> Option<Problem> {
        let newer = self.entries().find(
            |placed| matches!(placed.entry, Entry::Own(Own::Model(version)) if *version > VERSION),
        )?;
        let message = "This model was made by a newer version. Update the plugin to use it.";
        Some(Problem { line: Some(newer.line), ..problem(Code::Unsupported, message) })
    }

    /// The model for the engine that answers questions.
    ///
    /// A metric or a check that cannot be read, or that stands here twice, is left out, and whoever asks for it hears that
    /// it is not there. When a line is wrong that could change every number, such as a link or the calendar, there is no
    /// model at all: a wrong number would be worse.
    pub fn metrics(&self) -> Result<Model> {
        let mut model = Model::default();
        self.numbers()?.into_iter().for_each(|line| model.add(line.clone()));
        Ok(model)
    }

    /// The lines that `metrics` goes by.
    pub(crate) fn numbers(&self) -> Result<Vec<&Line>> {
        if let Some(problem) = self.newer() {
            return Err(problem);
        }
        let mut lines = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        let twice = self.twice();
        let metrics: HashSet<String> =
            self.metric_lines().map(|metric| metric.name.to_lowercase()).collect();
        for (line, part) in self.placed() {
            let stop = |problem: &Problem| Err(Problem { line: Some(line), ..problem.clone() });
            match &part.what {
                What::Broken(problem) => {
                    let word = |word| begins(&part.raw, word);
                    if is_conflict(&part.raw)
                        || [
                            "table", "column", "link", "calendar", "season", "stages", "currency",
                            "model",
                        ]
                        .into_iter()
                        .any(word)
                    {
                        return stop(problem);
                    }
                }
                What::Entry(entry @ Entry::Metrics(own)) => {
                    let key = entry.key();
                    match own {
                        Line::Metric(_)
                        | Line::Check(_)
                        | Line::Field(_)
                        | Line::Input(_)
                        | Line::Scenario(_)
                            if twice.contains_key(&key) =>
                        {
                            continue;
                        }
                        // One name for both: whoever uses it hears that it is not there.
                        // One that cannot be followed is not there, so that nobody sees half of it.
                        Line::Scenario(own) if !self.can_follow(own) => continue,
                        Line::Metric(metric) if self.input(&metric.name).is_some() => continue,
                        Line::Input(input) if metrics.contains(&input.name.to_lowercase()) => {
                            continue;
                        }
                        // A link that is there twice says the same twice.
                        Line::Link(_) if !seen.insert(key.clone()) => continue,
                        Line::Table(_)
                        | Line::Column(_)
                        | Line::Calendar(_)
                        | Line::Season(_)
                        | Line::Stages(_)
                        | Line::Currency(_)
                            if twice.contains_key(&key) =>
                        {
                            return stop(&says_twice(&key));
                        }
                        _ => lines.push(own),
                    }
                }
                _ => {}
            }
        }
        Ok(lines)
    }

    /// Which metrics each metric is made of, all in small letters.
    fn made_from(&self) -> HashMap<String, Vec<String>> {
        let metrics = self.metric_lines();
        metrics.map(|metric| (metric.name.to_lowercase(), names::uses(&metric.is))).collect()
    }

    /// The metrics that are made of themselves, or of one that is.
    pub(crate) fn circular(&self) -> HashSet<String> {
        let metrics = self.made_from();
        let round: HashSet<&String> =
            metrics.keys().filter(|name| is_circular(name, &metrics)).collect();
        let uses_one = |name: &&String| {
            round.contains(name) || used(name, &metrics).iter().any(|n| round.contains(n))
        };
        metrics.keys().filter(uses_one).cloned().collect()
    }

    /// What stands here more than once, and on which lines.
    fn twice(&self) -> HashMap<String, Vec<usize>> {
        let mut lines: HashMap<String, Vec<usize>> = HashMap::new();
        for placed in self.entries() {
            lines.entry(placed.entry.key()).or_default().push(placed.line);
        }
        lines.retain(|_, lines| lines.len() > 1);
        lines
    }

    /// Everything that is wrong with the file, as far as that can be told without its tables.
    pub fn problems(&self) -> Vec<Problem> {
        let mut out: Vec<Problem> = self.newer().into_iter().collect();
        for (line, part) in self.placed() {
            if let What::Broken(problem) = &part.what {
                let inner = problem.line.map_or(0, |line| line - 1);
                out.push(Problem { line: Some(line + inner), ..problem.clone() });
            }
        }
        for (key, lines) in self.twice() {
            // The same link twice does no harm, and levels are looked at below.
            if !key.starts_with("link ") && !key.starts_with("level ") {
                out.push(Problem { line: lines.last().copied(), ..says_twice(&key) });
            }
        }
        let metrics = self.made_from();
        let mut opens: HashMap<String, String> = HashMap::new();
        for Placed { line, entry } in self.entries() {
            let mut wrong = |code, message: String| {
                out.push(Problem { line: Some(line), ..problem(code, message) });
            };
            match entry {
                Entry::Metrics(own @ (Line::Metric(_) | Line::Check(_))) => {
                    let mut own = own.clone();
                    let mut missing = Vec::new();
                    names::each(&mut own, &mut |name| {
                        if let Named::Metric(name) = name
                            && !metrics.contains_key(&name.to_lowercase())
                            && self.input(name).is_none()
                        {
                            missing.push(name.clone());
                        }
                    });
                    missing.dedup();
                    for name in missing {
                        wrong(Code::UnknownName, format!("There is no metric named {name}."));
                    }
                    if let Line::Metric(metric) = &own
                        && is_circular(&metric.name.to_lowercase(), &metrics)
                    {
                        let message = format!("{} is made of itself.", metric.name);
                        wrong(Code::Circular, message);
                    }
                }
                Entry::Metrics(Line::Input(input))
                    if metrics.contains_key(&input.name.to_lowercase()) =>
                {
                    wrong(Code::TwiceNamed, both(&input.name));
                }
                Entry::Metrics(Line::Scenario(scenario)) => {
                    for Moved { input, to } in &scenario.set {
                        let message = match self.input(input) {
                            None => format!("There is no input named {input}."),
                            Some(own) if !own.has(*to) => {
                                format!("{input} goes from {} to {}.", own.lowest, own.highest)
                            }
                            Some(_) => continue,
                        };
                        wrong(Code::UnknownName, format!("{}: {message}", scenario.name));
                    }
                }
                Entry::Metrics(Line::Table(table)) => {
                    use crate::line::Source::{Command, Flow, Query};
                    let (word, name) = match table.from.as_deref().map(crate::Source::read) {
                        Some(Query(name)) => ("query", name),
                        Some(Command(name)) => ("command", name),
                        Some(Flow { path, step: None }) => {
                            let message = format!(
                                "Say which step of the flow {} comes from, as in {path}!clean_orders.",
                                table.name
                            );
                            wrong(Code::Syntax, message);
                            continue;
                        }
                        _ => continue,
                    };
                    let key = format!("{word} {}", name.to_lowercase());
                    if !self.entries().any(|placed| placed.entry.key() == key) {
                        wrong(Code::UnknownName, format!("There is no {word} named {name}."));
                    }
                }
                Entry::Own(Own::Level(level)) => {
                    for two in level.fields.windows(2) {
                        let (from, to) = (two[0].to_string(), two[1].to_string());
                        let to_key = to.to_lowercase();
                        match opens.insert(from.to_lowercase(), to_key.clone()) {
                            Some(other) if other != to_key => {
                                let message = format!("{from} opens into two different fields.");
                                wrong(Code::TwoWays, message);
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }
        for level in self.levels() {
            let start = level.fields[0].to_string();
            let mut next = opens.get(&start.to_lowercase());
            for _ in 0..=opens.len() {
                match next {
                    Some(field) if *field == start.to_lowercase() => {
                        let message = format!("{start} opens into itself.");
                        out.push(problem(Code::Circular, message));
                        break;
                    }
                    Some(field) => next = opens.get(field),
                    None => break,
                }
            }
        }
        out.sort_by_key(|problem| problem.line);
        out
    }

    /// What a bar of this field opens into. The first level line that has the field says it. Dates have levels of their
    /// own, which need no line.
    pub fn opens_into(&self, field: &FieldName) -> Option<&FieldName> {
        let same = |f: &FieldName| f.to_string().to_lowercase() == field.to_string().to_lowercase();
        self.levels()
            .find_map(|level| level.fields.windows(2).find(|two| same(&two[0])).map(|two| &two[1]))
    }

    /// The end that lines have in this file.
    pub(crate) fn line_end(&self) -> &'static str {
        if self.parts.iter().any(|part| part.raw.ends_with("\r\n")) { "\r\n" } else { "\n" }
    }

    /// The place of a line by its key, or by its number as `line 12`.
    pub(crate) fn find(&self, key: &str) -> Result<usize> {
        let key = key.trim().to_lowercase();
        if let Some(number) = key.strip_prefix("line ").and_then(|n| n.parse::<usize>().ok()) {
            let found = self
                .placed()
                .position(|(line, part)| line == number && !matches!(part.what, What::Aside));
            return found
                .ok_or_else(|| problem(Code::UnknownName, format!("Line {number} says nothing.")));
        }
        let mut found = self
            .parts
            .iter()
            .enumerate()
            .filter(|(_, part)| matches!(&part.what, What::Entry(entry) if entry.key() == key));
        match (found.next(), found.next()) {
            (Some((at, _)), None) => Ok(at),
            (Some(_), Some(_)) => Err(says_twice(&key)),
            _ => Err(problem(Code::UnknownName, format!("The model has no {key}."))),
        }
    }

    pub(crate) fn has(&self, key: &str) -> bool {
        self.entries().any(|placed| placed.entry.key() == key)
    }

    pub fn get(&self, key: &str) -> Option<&Entry> {
        self.entries().map(|placed| placed.entry).find(|entry| entry.key() == key)
    }

    pub(crate) fn put(&mut self, at: usize, entry: Entry) {
        let end = self.line_end();
        let part = &mut self.parts[at];
        if matches!(&part.what, What::Entry(own) if *own == entry) {
            return;
        }
        let last = if part.raw.ends_with('\n') { end } else { "" };
        part.raw = entry.to_string().replace('\n', end) + last;
        part.what = What::Entry(entry);
    }

    /// A new line, below the last one of its sort.
    pub(crate) fn insert(&mut self, entry: Entry) {
        let end = self.line_end();
        let rank = entry.rank();
        let ranks = |part: &Part| match &part.what {
            What::Entry(entry) => Some(entry.rank()),
            _ => None,
        };
        let same = self.parts.iter().rposition(|part| ranks(part) == Some(rank));
        let before = || self.parts.iter().rposition(|part| ranks(part).is_some_and(|r| r < rank));
        let at = same.or_else(before).map_or(0, |at| at + 1);
        let aside = |raw: &str| Part { raw: raw.to_string(), what: What::Aside };
        let empty = |part: Option<&Part>| part.is_none_or(|part| part.raw.trim().is_empty());
        // A sort of its own gets space around it, and so does a line with a block.
        let block = matches!(rank, 1 | 13);
        let mut new = Vec::new();
        if (same.is_none() || block) && at > 0 && !empty(self.parts.get(at - 1)) {
            new.push(aside(end));
        }
        let raw = entry.to_string().replace('\n', end) + end;
        new.push(Part { raw, what: What::Entry(entry) });
        if (same.is_none() || block) && !empty(self.parts.get(at)) {
            new.push(aside(end));
        }
        if at > 0 && !self.parts[at - 1].raw.ends_with('\n') {
            self.parts[at - 1].raw += end;
        }
        self.parts.splice(at..at, new);
    }

    pub(crate) fn remove(&mut self, at: usize) {
        self.parts.remove(at);
        // Two empty lines that now meet become one.
        let empty = |at: usize| self.parts.get(at).is_some_and(|part| part.raw.trim().is_empty());
        if at > 0 && empty(at - 1) && (empty(at) || at == self.parts.len()) {
            self.parts.remove(at - 1);
        }
    }
}

/// An input and a metric cannot share a name, since a formula says only the name.
pub(crate) fn both(name: &str) -> String {
    format!("{name} is an input and a metric. Give one of them another name.")
}

pub(crate) fn says_twice(key: &str) -> Problem {
    problem(Code::TwiceNamed, format!("The model has “{key}” more than once. Keep one of them."))
}

/// Every metric that this one is made of, near and far.
fn used(name: &str, metrics: &HashMap<String, Vec<String>>) -> HashSet<String> {
    let mut seen = HashSet::new();
    let mut next: Vec<&String> = metrics.get(name).into_iter().flatten().collect();
    while let Some(used) = next.pop() {
        if seen.insert(used.clone()) {
            next.extend(metrics.get(used).into_iter().flatten());
        }
    }
    seen
}

fn is_circular(name: &str, metrics: &HashMap<String, Vec<String>>) -> bool {
    used(name, metrics).contains(name)
}

/// The first word of a line that cannot be read, for whoever shows it.
pub(crate) fn sort_of_broken(raw: &str) -> &str {
    first_word(raw).unwrap_or("metric")
}
