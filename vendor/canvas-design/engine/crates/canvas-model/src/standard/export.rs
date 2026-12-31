//! A model as a file of the open standard.

use std::collections::{BTreeMap, HashMap, HashSet};

use canvas_metrics::{FieldName, Good, Kind, Line, Link, Metric, Model, Result};
use serde_json::{Value as Json, json};

use super::write::{Kinds, Writer, key};
use super::{Note, VENDOR, VERSION, ident};
use crate::file::ModelFile;
use crate::line::{Entry, Own, Source, problem};
use crate::names::{self, Named};

/// The fields of a table, from whoever has its rows. Without them the file only has the fields that the model names.
#[derive(Clone, Debug, PartialEq)]
pub struct TableFields {
    pub table: String,
    pub fields: Vec<(String, Kind)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Exported {
    /// To be written as JSON, which every reader of YAML can read.
    pub document: Json,
    /// What other tools cannot use, and why.
    pub notes: Vec<Note>,
}

fn kind_name(kind: Kind) -> Option<&'static str> {
    Some(match kind {
        // It can be a whole number or not.
        Kind::Number => return None,
        Kind::Decimal => "Decimal",
        Kind::Text => "String",
        Kind::Bool => "Boolean",
        Kind::Date => "Date",
        Kind::DateTime => "DateTime",
    })
}

/// A table in the making.
struct Dataset {
    name: String,
    source: String,
    /// By their names in small letters, so that each is there once.
    fields: BTreeMap<String, (String, Option<Kind>)>,
    key: Option<Vec<String>>,
}

impl ModelFile {
    /// The model as a file of Apache Ossie. Metrics that the standard has no words for are in it in our own, where other
    /// tools pass over them, and so is everything else that it has no place for. Suggestions, marks and comments stay here.
    pub fn export(&self, name: &str, tables: &[TableFields]) -> Result<Exported> {
        let model = self.metrics()?;
        let mut notes = Vec::new();
        let mut datasets = self.datasets(&model, tables);
        if datasets.is_empty() {
            return Err(problem(
                canvas_metrics::Code::NoData,
                "There is no table in this model, so there is nothing to export.",
            ));
        }
        let worked_out: HashSet<(String, String)> =
            model.fields.iter().map(|line| key(&line.name)).collect();
        // Other tools have neither our calendar nor the fields that the model works out.
        let (own_links, links): (Vec<&Link>, Vec<&Link>) =
            model.links.iter().partition(|link| self.is_own(link));
        for link in own_links {
            let why = if link.both {
                "the standard has no link from many to many"
            } else {
                "only a canvas knows all of its fields"
            };
            notes.push(Note {
                about: None,
                message: format!("Other tools cannot use “{link}”: {why}."),
                left_out: false,
            });
        }
        for link in &links {
            let to = link.to[0].table.to_lowercase();
            if let Some(set) = datasets.iter_mut().find(|set| set.name.to_lowercase() == to) {
                set.key.get_or_insert_with(|| link.to.iter().map(|f| f.field.clone()).collect());
            }
        }

        let kinds: Kinds = datasets
            .iter()
            .flat_map(|set| {
                let table = set.name.to_lowercase();
                let kind = move |(key, (_, kind)): (&String, &(String, Option<Kind>))| {
                    Some(((table.clone(), key.clone()), (*kind)?))
                };
                set.fields.iter().filter_map(kind)
            })
            .collect();
        let own: HashMap<String, &Metric> =
            model.metrics.iter().map(|m| (m.name.to_lowercase(), m)).collect();
        let circular: HashSet<String> = self.circular();
        let sound = own.iter().filter(|(name, _)| !circular.contains(*name));
        let sound: HashMap<String, &Metric> = sound.map(|(k, m)| (k.clone(), *m)).collect();
        let taken = datasets.iter().flat_map(|set| {
            set.fields.keys().map(|field| format!("{}.{field}", set.name.to_lowercase()))
        });
        let stages = model.stages.iter().map(|own| key(&own.field)).collect();
        let mut writer = Writer {
            metrics: &sound,
            inputs: model.inputs.iter().map(|input| input.name.to_lowercase()).collect(),
            kinds: &kinds,
            stages,
            worked_out,
            both: false,
            counts: Vec::new(),
            taken: taken.collect(),
        };
        let mut metrics = Vec::new();
        for metric in &model.metrics {
            let sql = if circular.contains(&metric.name.to_lowercase()) {
                Err("it is made of itself".to_string())
            } else {
                writer.metric(&metric.is)
            };
            if let Err(why) = &sql {
                notes.push(Note {
                    about: Some(metric.name.clone()),
                    message: format!("Other tools cannot use {}: {why}.", metric.name),
                    left_out: false,
                });
            }
            metrics.push(written(metric, sql.ok()));
        }

        let sets: Vec<Json> = datasets.iter().map(|set| set.json(&writer.counts)).collect();
        let mut document = json!({ "version": VERSION, "name": ident(name), "datasets": sets });
        if !links.is_empty() {
            document["relationships"] = links.into_iter().map(relationship).collect();
        }
        if !metrics.is_empty() {
            document["metrics"] = Json::Array(metrics);
        }
        document["nonportable_extensions"] =
            json!([{ "vendor_name": VENDOR, "data": { "model": self.own_words() } }]);
        self.note_the_rest(&mut notes);
        Ok(Exported { document, notes })
    }

    /// Whether a link goes from many to many, or has a part of the calendar or a field that the model works out. The
    /// standard has none of these.
    pub(super) fn is_own(&self, link: &Link) -> bool {
        let own = |f: &FieldName| {
            f.table.eq_ignore_ascii_case("Calendar")
                || self.has(&format!("field {f}").to_lowercase())
        };
        link.both || link.from.iter().chain(&link.to).any(own)
    }

    /// The lines that another canvas needs to have the same model.
    fn own_words(&self) -> String {
        let entries = self.entries().map(|placed| placed.entry);
        let lines = entries.filter(|e| e.can_be_suggested()).map(|e| e.to_string() + "\n");
        format!("model {}\n{}", crate::VERSION, lines.collect::<String>())
    }

    fn note_the_rest(&self, notes: &mut Vec<Note>) {
        type Is = fn(&Entry) -> bool;
        let sorts: [(&str, Is); 9] = [
            ("the calendar and its seasons", |e| {
                matches!(e, Entry::Metrics(Line::Calendar(_) | Line::Season(_)))
            }),
            ("fields that the model works out", |e| matches!(e, Entry::Metrics(Line::Field(_)))),
            ("what a column holds", |e| matches!(e, Entry::Metrics(Line::Column(_)))),
            ("the order of stages", |e| matches!(e, Entry::Metrics(Line::Stages(_)))),
            ("the currency", |e| matches!(e, Entry::Metrics(Line::Currency(_)))),
            ("inputs and scenarios", |e| {
                matches!(e, Entry::Metrics(Line::Input(_) | Line::Scenario(_)))
            }),
            ("levels", |e| matches!(e, Entry::Own(Own::Level(_)))),
            ("events", |e| matches!(e, Entry::Own(Own::Event(_) | Own::Events(_)))),
            ("checks", |e| matches!(e, Entry::Metrics(Line::Check(_)))),
        ];
        let there = |(_, is): &&(&str, Is)| self.entries().any(|p| is(p.entry));
        let names: Vec<&str> = sorts.iter().filter(there).map(|(name, _)| *name).collect();
        if !names.is_empty() {
            let message = format!(
                "The standard has no place for {}. They are in the file, and only a canvas reads them.",
                names.join(", ")
            );
            notes.push(Note { about: None, message, left_out: false });
        }
    }

    fn datasets(&self, model: &Model, known: &[TableFields]) -> Vec<Dataset> {
        let mut sets: Vec<Dataset> = Vec::new();
        for line in &model.tables {
            let source = match line.from.as_deref().map(Source::read) {
                Some(Source::Query(name)) => {
                    self.queries().find(|q| q.name.eq_ignore_ascii_case(&name))
                }
                _ => None,
            };
            let source = source.map(|query| query.text.clone()).or_else(|| line.from.clone());
            sets.push(Dataset {
                name: line.name.clone(),
                source: source.unwrap_or_else(|| line.name.clone()),
                fields: BTreeMap::new(),
                key: None,
            });
        }
        let worked_out = |table: &str, field: &str| {
            model.fields.iter().any(|line| {
                line.name.table.eq_ignore_ascii_case(table)
                    && line.name.field.eq_ignore_ascii_case(field)
            })
        };
        let mut place = |table: &str, field: Option<(&str, Option<Kind>)>| {
            if table.eq_ignore_ascii_case("Calendar") {
                return;
            }
            let field = field.filter(|(field, _)| !worked_out(table, field));
            let own = table.to_lowercase();
            let at =
                sets.iter().position(|set| set.name.to_lowercase() == own).unwrap_or_else(|| {
                    let (name, source) = (table.to_string(), table.to_string());
                    sets.push(Dataset { name, source, fields: BTreeMap::new(), key: None });
                    sets.len() - 1
                });
            if let Some((field, kind)) = field {
                let own = sets[at].fields.entry(field.to_lowercase());
                own.or_insert_with(|| (field.to_string(), kind));
            }
        };
        // Those that are known come first, as they are spelled in the table.
        for table in known {
            for (field, kind) in &table.fields {
                place(&table.table, Some((field, Some(*kind))));
            }
        }
        for line in &model.tables {
            if let Some(date) = &line.date {
                place(&line.name, Some((date, Some(Kind::Date))));
            }
        }
        for placed in self.entries() {
            match placed.entry {
                Entry::Own(Own::Level(level)) => {
                    level.fields.iter().for_each(|f| place(&f.table, Some((&f.field, None))));
                }
                Entry::Own(Own::Events(events)) => {
                    let fields = [&events.what, &events.from].into_iter().chain(&events.to);
                    fields.for_each(|f| place(&f.table, Some((&f.field, None))));
                }
                Entry::Metrics(line) => names::each(&mut line.clone(), &mut |named| match named {
                    Named::Field(f) => place(&f.table, Some((&f.field, None))),
                    Named::Table(table) => place(table, None),
                    Named::Metric(_) => {}
                }),
                Entry::Own(_) => {}
            }
        }
        sets
    }
}

impl Dataset {
    fn json(&self, counts: &[(String, String, String)]) -> Json {
        let field = |(name, kind): &(String, Option<Kind>)| {
            let name = ident(name);
            let mut field = json!({ "name": name, "expression": { "sql": name } });
            if let Some(kind) = kind.and_then(kind_name) {
                field["datatype"] = json!(kind);
            }
            field
        };
        let mut set = json!({ "name": ident(&self.name), "source": self.source });
        if let Some(key) = &self.key {
            set["primary_key"] = key.iter().map(|field| ident(field)).collect();
        }
        if !self.fields.is_empty() {
            set["fields"] = self.fields.values().map(field).collect();
        }
        let own = |(table, name, sql): &(String, String, String)| {
            table.eq_ignore_ascii_case(&self.name).then(|| {
                json!({
                    "name": name, "expression": { "sql": sql }, "datatype": "Integer",
                    "extended_metadata": { "hidden": true }
                })
            })
        };
        let counts: Vec<Json> = counts.iter().filter_map(own).collect();
        if !counts.is_empty() {
            set["metrics"] = Json::Array(counts);
        }
        set
    }
}

pub(super) fn relationship(link: &Link) -> Json {
    let (from, to) = (&link.from[0].table, &link.to[0].table);
    let names = |side: &[FieldName]| -> Vec<String> {
        side.iter().map(|field| ident(&field.field)).collect()
    };
    let by: Vec<&str> = link.from.iter().map(|field| field.field.as_str()).collect();
    json!({
        "name": ident(&format!("{from} to {to} by {}", by.join(", "))),
        "from": ident(from), "to": ident(to),
        "from_columns": names(&link.from), "to_columns": names(&link.to),
        "cardinality": "ManyToOne"
    })
}

fn written(metric: &Metric, sql: Option<String>) -> Json {
    let own = json!([{ "dialect": VENDOR, "expression": metric.is.to_string() }]);
    let mut out =
        json!({ "name": ident(&metric.name), "expression": { "nonportable_dialects": own } });
    if let Some(sql) = sql {
        out["expression"]["sql"] = json!(sql);
    }
    if let Some(label) = &metric.label {
        out["display_name"] = json!(label);
    }
    if let Some(note) = &metric.note {
        out["description"] = json!(note);
    }
    if let Some(good) = metric.good {
        let direction = if good == Good::Up { "higher_is_better" } else { "lower_is_better" };
        out["extended_metadata"] = json!({ "desired_direction": direction });
    }
    out
}
