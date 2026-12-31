//! What a metric is made of, down to its tables, as text. It says which metrics a change moves, and it is what a
//! verified mark stands for.

use std::collections::{BTreeSet, HashSet};

use canvas_metrics::{Expr, FieldName, Line, Link, Metric, Shown};
use sha2::{Digest, Sha256};

use crate::file::ModelFile;
use crate::line::{Entry, Own, Source, Verified};
use crate::names::{self, Named};

fn own_name(field: &FieldName) -> String {
    field.to_string().to_lowercase()
}

/// The date that a table goes by can be named with its table or without.
fn date_of(table: &str, date: &str) -> String {
    let own = || FieldName { table: table.to_string(), field: date.to_string() };
    own_name(&canvas_metrics::read_field(date).unwrap_or_else(|_| own()))
}

fn add_fields(x: &Expr, fields: &mut HashSet<String>) {
    names::within(&mut x.clone(), &mut |name| {
        if let Named::Field(field) = name {
            fields.insert(own_name(field));
        }
    });
}

impl ModelFile {
    fn metric(&self, name: &str) -> Option<&Metric> {
        let mut own = self.metric_lines().filter(|m| m.name.to_lowercase() == name);
        // Of two that have one name, neither counts.
        own.next().filter(|_| own.next().is_none())
    }

    /// Everything that the number of a metric depends on, each on a line, in an order of its own.
    pub(crate) fn made_of(&self, name: &str) -> Option<String> {
        let metric = self.metric(&name.to_lowercase())?;
        let mut lines: BTreeSet<String> = BTreeSet::new();
        let mut tables: BTreeSet<String> = BTreeSet::new();
        let mut fields: HashSet<String> = HashSet::new();
        let in_money = metric.format.is_some_and(|format| format.kind == Shown::Currency);
        let mut seen: HashSet<String> = HashSet::new();
        let mut next = vec![metric.name.to_lowercase()];
        while let Some(name) = next.pop() {
            if !seen.insert(name.clone()) {
                continue;
            }
            match self.metric(&name) {
                Some(metric) => {
                    lines.insert(format!("{} = {}", metric.name, metric.is));
                    tables.extend(names::tables(&metric.is));
                    add_fields(&metric.is, &mut fields);
                    next.extend(names::uses(&metric.is));
                }
                None => match self.input(&name) {
                    // Until somebody moves it, only its start counts.
                    Some(input) => {
                        lines.insert(format!("input {} = {}", input.name, input.start));
                    }
                    None => {
                        lines.insert(format!("{name} is not there"));
                    }
                },
            }
        }
        // A field that is worked out reads others, and so does a link, until nothing new comes up.
        loop {
            let before = (fields.len(), tables.len());
            for placed in self.entries() {
                match placed.entry {
                    Entry::Metrics(Line::Table(table))
                        if tables.contains(&table.name.to_lowercase()) =>
                    {
                        fields.extend(table.date.iter().map(|date| date_of(&table.name, date)));
                    }
                    Entry::Metrics(Line::Field(field))
                        if fields.contains(&own_name(&field.name)) =>
                    {
                        lines.insert(format!("{} = {}", field.name, field.is));
                        tables.extend(names::tables(&field.is));
                        add_fields(&field.is, &mut fields);
                    }
                    _ => {}
                }
            }
            self.add_links(&mut tables, &mut fields, &mut lines);
            if before == (fields.len(), tables.len()) {
                break;
            }
        }
        for placed in self.entries() {
            match placed.entry {
                Entry::Metrics(Line::Table(table))
                    if tables.contains(&table.name.to_lowercase()) =>
                {
                    lines.insert(placed.entry.to_string());
                    let source = match table.from.as_deref().map(Source::read) {
                        Some(Source::Query(name)) => {
                            self.get(&format!("query {name}").to_lowercase())
                        }
                        Some(Source::Command(name)) => {
                            self.get(&format!("command {name}").to_lowercase())
                        }
                        _ => None,
                    };
                    if let Some(Entry::Own(Own::Query(query) | Own::Command(query))) = source {
                        lines.insert(format!("{}: {}", query.name, query.text));
                    }
                }
                Entry::Metrics(Line::Calendar(_) | Line::Season(_))
                    if tables.contains("calendar") =>
                {
                    lines.insert(placed.entry.to_string());
                }
                Entry::Metrics(Line::Stages(stages))
                    if fields.contains(&own_name(&stages.field)) =>
                {
                    lines.insert(placed.entry.to_string());
                }
                Entry::Metrics(Line::Column(column))
                    if fields.contains(&own_name(&column.field)) =>
                {
                    lines.insert(placed.entry.to_string());
                }
                Entry::Metrics(Line::Currency(_)) if in_money => {
                    lines.insert(placed.entry.to_string());
                }
                _ => {}
            }
        }
        Some(lines.into_iter().collect::<Vec<_>>().join("\n"))
    }

    /// The links on the ways between these tables, and the tables on them. A link to a table that the metric does not
    /// need is none of its business.
    fn add_links(
        &self,
        tables: &mut BTreeSet<String>,
        fields: &mut HashSet<String>,
        lines: &mut BTreeSet<String>,
    ) {
        type Way<'a> = (String, String, &'a Link);
        let (both, plain): (Vec<Way>, Vec<Way>) = self
            .entries()
            .filter_map(|placed| match placed.entry {
                Entry::Metrics(Line::Link(link)) => {
                    Some((link.from_table().to_lowercase(), link.to_table().to_lowercase(), link))
                }
                _ => None,
            })
            .partition(|(_, _, link)| link.both);
        let reach = |start: &BTreeSet<String>, forward: bool| {
            let mut all = start.clone();
            loop {
                let before = all.len();
                for (from, to, _) in &plain {
                    let (from, to) = if forward { (from, to) } else { (to, from) };
                    if all.contains(from) {
                        all.insert(to.clone());
                    }
                }
                if all.len() == before {
                    return all;
                }
            }
        };
        let (from_here, to_here) = (reach(tables, true), reach(tables, false));
        let on_the_way = |(from, to, _): &&Way| from_here.contains(from) && to_here.contains(to);
        let mut found: Vec<&Link> = plain.iter().filter(on_the_way).map(|way| way.2).collect();
        // A link from many to many counts only between tables that no other link brings together, and a way over it
        // never comes back to where it was.
        if !both.is_empty() {
            let back = both.iter().map(|(from, to, link)| (to.clone(), from.clone(), *link));
            let all: Vec<Way> = plain.iter().chain(&both).cloned().chain(back).collect();
            for from in tables.iter() {
                let near = reach(&BTreeSet::from([from.clone()]), true);
                for to in tables.iter().filter(|to| !near.contains(*to)) {
                    between(from, to, &all, &mut vec![from.clone()], &mut Vec::new(), &mut found);
                }
            }
        }
        for link in found {
            lines.insert(link.to_string());
            for field in link.from.iter().chain(&link.to) {
                // A part of the calendar can be among them.
                tables.insert(field.table.to_lowercase());
                fields.insert(own_name(field));
            }
        }
    }

    /// Stands for the exact words of a metric: its own line, and everything it is made of. Any change to them gives
    /// another one.
    pub fn seal(&self, metric: &str) -> Option<String> {
        let line = Line::Metric(self.metric(&metric.to_lowercase())?.clone());
        let words = format!("{line}\n{}", self.made_of(metric)?);
        let hash = Sha256::digest(words.as_bytes());
        Some(hash[..8].iter().map(|byte| format!("{byte:02x}")).collect())
    }

    /// Whether the mark still stands for what the metric says.
    pub fn holds(&self, mark: &Verified) -> bool {
        self.seal(&mark.metric).is_some_and(|seal| seal == mark.seal)
    }

    /// The mark of a metric, while it holds.
    pub fn verified(&self, metric: &str) -> Option<&Verified> {
        self.marks().find(|v| v.metric.eq_ignore_ascii_case(metric) && self.holds(v))
    }

    pub(crate) fn marks(&self) -> impl Iterator<Item = &Verified> {
        self.entries().filter_map(|placed| match placed.entry {
            Entry::Own(Own::Verified(mark)) => Some(mark),
            _ => None,
        })
    }

    /// The metrics whose numbers can be different in `after`, by what they are made of. New ones and gone ones count.
    pub fn moved(&self, after: &ModelFile) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for metric in after.metric_lines().chain(self.metric_lines()) {
            if !out.iter().any(|name| name.eq_ignore_ascii_case(&metric.name))
                && self.made_of(&metric.name) != after.made_of(&metric.name)
            {
                out.push(metric.name.clone());
            }
        }
        out
    }
}

/// Adds the links of every way from one table to another that goes through no table twice.
fn between<'a>(
    at: &str,
    to: &str,
    all: &[(String, String, &'a Link)],
    seen: &mut Vec<String>,
    path: &mut Vec<&'a Link>,
    found: &mut Vec<&'a Link>,
) {
    if at == to {
        found.extend(path.iter());
        return;
    }
    for (_, next, link) in all.iter().filter(|(from, _, _)| from == at) {
        if !seen.contains(next) {
            seen.push(next.clone());
            path.push(link);
            between(next, to, all, seen, path, found);
            path.pop();
            seen.pop();
        }
    }
}
