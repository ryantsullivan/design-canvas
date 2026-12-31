//! A file of the open standard as a model.

use std::collections::{HashMap, HashSet};

use canvas_metrics::{
    Aggregate, Code, Expr, FieldName, Function, Good, Kind, Line, Link, Metric, Number, Op, Result,
    TableLine,
};
use serde_json::Value as Json;

use super::sql::{Call, Sql, read};
use super::{Note, TableFields, VENDOR, unquoted};
use crate::file::ModelFile;
use crate::line::{Entry, Own, Query, first_word, plain_name, problem};
use crate::{Edit, Written};

/// What a file of the standard says, as a model of its own. To bring it into another model, make [`Imported::edits`], best
/// as a suggestion, so that somebody reads the notes first.
#[derive(Clone, Debug)]
pub struct Imported {
    pub file: ModelFile,
    pub notes: Vec<Note>,
}

type Try<T> = std::result::Result<T, String>;

impl Imported {
    /// The lines that `into` has not, or has otherwise.
    pub fn edits(&self, into: &ModelFile) -> Vec<Edit> {
        let entries = self.file.entries().map(|placed| placed.entry);
        entries
            .filter(|entry| entry.can_be_suggested())
            .filter(|entry| into.get(&entry.key()).is_none_or(|own| own != *entry))
            .map(|entry| {
                let (key, line) = (entry.key(), Written::Text(entry.to_string()));
                if into.has(&key) { Edit::Set { key, line } } else { Edit::Add { line } }
            })
            .collect()
    }
}

/// Reads a file of Apache Ossie, as YAML or as JSON.
pub fn import(text: &str) -> Result<Imported> {
    // The size is that of a large model many times over. It keeps a mistaken file from taking all memory.
    if text.len() > 20_000_000 {
        return Err(problem(Code::Unsupported, "This file is too large for a model."));
    }
    let document: Json = serde_saphyr::from_str(text).map_err(|error| {
        let first = error.to_string().lines().next().unwrap_or_default().to_string();
        problem(Code::Syntax, format!("This file cannot be read: {first}."))
    })?;
    // Before version 0.3 the model stood one step deeper.
    let model = match &document["semantic_model"] {
        Json::Array(models) if models.len() == 1 => &models[0],
        Json::Array(_) => {
            return Err(problem(Code::Unsupported, "This file has several models. Import one."));
        }
        _ => &document,
    };
    if !model["datasets"].is_array() {
        let message = "This is no file of the open standard. It has no datasets.";
        return Err(problem(Code::Unsupported, message));
    }
    let mut own = Importer::default();
    own.model(model);
    Ok(Imported { file: own.file, notes: own.notes })
}

/// A field of a dataset: its formula over the columns of the source, or why there is none.
type Fields = HashMap<String, Try<Expr>>;

#[derive(Default)]
struct Importer {
    file: ModelFile,
    notes: Vec<Note>,
    /// By dataset and field in small letters.
    fields: HashMap<String, (String, Fields)>,
    /// Table and field of ours that are times and not days, in small letters.
    times: HashSet<(String, String)>,
    /// Tables of which nobody knows here where their rows are.
    unknown: Vec<String>,
    /// The metrics of datasets, by both names in small letters, and what they are called here.
    inner: HashMap<(String, String), String>,
}

/// Where the names in a formula are looked up.
#[derive(Clone, Copy)]
enum Scope<'a> {
    /// In the columns of this table.
    Source(&'a str),
    /// In the fields of this dataset, in small letters.
    Dataset(&'a str),
    Model,
}

fn str_of<'a>(json: &'a Json, key: &str) -> Option<&'a str> {
    json[key].as_str().filter(|text| !text.trim().is_empty())
}

fn list<'a>(json: &'a Json, key: &str) -> impl Iterator<Item = &'a Json> {
    json[key].as_array().into_iter().flatten()
}

/// Text for one line.
fn line_of(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

impl Importer {
    fn note(&mut self, about: &str, message: String, left_out: bool) {
        self.notes.push(Note { about: Some(about.to_string()), message, left_out });
    }

    fn add(&mut self, entry: Entry) -> Result<()> {
        // Read back, as every line that is written.
        let entry = Entry::read(&entry.to_string())?;
        self.file.add(entry)
    }

    fn model(&mut self, model: &Json) {
        self.file = ModelFile::new();
        let own = own_words(model);
        if let Some(own) = &own {
            for placed in own.file.entries() {
                let kept = match placed.entry {
                    Entry::Metrics(Line::Link(link)) => own.file.is_own(link),
                    entry => !matches!(entry, Entry::Metrics(Line::Table(_) | Line::Metric(_))),
                };
                if kept && placed.entry.can_be_suggested() {
                    let _ = self.add(placed.entry.clone());
                }
            }
        }
        let own = own.as_ref();
        for set in list(model, "datasets") {
            self.dataset(set, own);
        }
        if !self.unknown.is_empty() {
            let message = format!(
                "Say where the rows of these tables are, since the file only has their names: {}.",
                self.unknown.join(", ")
            );
            self.notes.push(Note { about: None, message, left_out: false });
        }
        for relationship in list(model, "relationships") {
            self.relationship(relationship);
        }
        self.metrics(model, own);
        self.note_dropped(model);
    }

    fn dataset(&mut self, set: &Json, own: Option<&OwnWords>) {
        let Some(name) = str_of(set, "name").map(unquoted) else { return };
        let key = name.to_lowercase();
        let source = match &set["source"] {
            Json::String(text) => text.trim().to_string(),
            table => {
                let parts: Vec<&str> = list(table, "identifier").filter_map(Json::as_str).collect();
                parts.join(".")
            }
        };
        let mut dates = Vec::new();
        let mut fields = Fields::new();
        let mut computed = 0;
        for field in list(set, "fields") {
            let Some(own) = str_of(field, "name").map(unquoted) else { continue };
            let formula = match str_of(&field["expression"], "sql") {
                Some(sql) => read(sql).and_then(|sql| self.value(&sql, Scope::Source(&name), true)),
                None => Err("it is written for one database only".to_string()),
            };
            if let Ok(Expr::Field(column)) = &formula {
                if matches!(field["datatype"].as_str(), Some("DateTime" | "DateTimeTz")) {
                    self.times.insert((key.clone(), column.field.to_lowercase()));
                }
                let is_time = field["dimension"]["is_time"].as_bool();
                let sort = field["datatype"].as_str();
                if matches!(sort, Some("Date" | "DateTime" | "DateTimeTz"))
                    && is_time != Some(false)
                {
                    dates.push(column.field.clone());
                }
            } else {
                computed += 1;
            }
            fields.insert(own.to_lowercase(), formula);
        }
        self.fields.insert(key.clone(), (name.clone(), fields));

        let known = own.and_then(|own| own.table(&name, &source));
        if known.is_none() && own.is_some() && source == name {
            // A canvas wrote it without a line of its own.
            return;
        }
        let from = match first_word(&source) {
            _ if source.is_empty() || known.is_some() => None,
            Some(word) if ["select", "with"].contains(&word.to_ascii_lowercase().as_str()) => {
                let query = name_like(&name);
                let entry = Own::Query(Query { name: query.clone(), note: None, text: source });
                // It is there already when the file came from a canvas.
                let _ = self.add(Entry::Own(entry));
                Some(format!("query {query}"))
            }
            _ => Some(line_of(&source)),
        };
        let date = if dates.len() == 1 { dates.pop() } else { None };
        let line = known.cloned().unwrap_or(TableLine { name: name.clone(), from, date });
        let is_query = line.from.as_deref().is_some_and(|from| from.starts_with("query "));
        let is_known = known.is_some();
        let has_date = line.date.is_some();
        if let Err(problem) = self.add(Entry::Metrics(Line::Table(line))) {
            self.note(&name, format!("{name} was left out: {problem}"), true);
            return;
        }
        if !is_known {
            if !is_query {
                self.unknown.push(name.clone());
            }
            if !has_date && dates.len() > 1 {
                let message = format!("{name} has several dates. Choose the one it goes by.");
                self.note(&name, message, false);
            }
        }
        if computed > 0 {
            let fields = if computed == 1 { "a field that is" } else { "fields that are" };
            let message = format!(
                "{name} has {fields} worked out from others. A metric that uses one has its formula inside."
            );
            self.note(&name, message, false);
        }
    }

    fn column(&self, set: &str, field: &str) -> Try<Expr> {
        let Some((_, fields)) = self.fields.get(&set.to_lowercase()) else {
            return Err(format!("there is no dataset named {set}"));
        };
        match fields.get(&field.to_lowercase()) {
            Some(formula) => {
                formula.clone().map_err(|why| format!("{field} cannot be used: {why}"))
            }
            None => Err(format!("{set} has no field named {field}")),
        }
    }

    fn relationship(&mut self, own: &Json) {
        let (Some(from), Some(to)) = (str_of(own, "from"), str_of(own, "to")) else { return };
        let (from, to) = (unquoted(from), unquoted(to));
        let about = format!("{from} to {to}");
        let side = |table: &str, key: &str| -> Try<Vec<FieldName>> {
            let one =
                |name: &Json| match self.column(table, &unquoted(name.as_str().unwrap_or("")))? {
                    Expr::Field(field) => Ok(field),
                    _ => Err("it goes by a field that is worked out".to_string()),
                };
            list(own, key).map(one).collect()
        };
        let link = side(&from, "from_columns").and_then(|a| Ok((a, side(&to, "to_columns")?)));
        let done = link.and_then(|(from, to)| {
            // Ours always go from the many to the one.
            let turned = own["cardinality"] == "OneToMany";
            let link = if turned { (to, from) } else { (from, to) };
            let link = Link { from: link.0, to: link.1, both: false };
            if link.from.is_empty() || link.to.is_empty() {
                return Err("it names no fields".to_string());
            }
            let entry = Entry::Metrics(Line::Link(link));
            if self.file.has(&entry.key()) {
                return Ok(());
            }
            self.add(entry).map_err(|problem| problem.message)
        });
        if let Err(why) = done {
            self.note(&about, format!("The link from {from} to {to} was left out: {why}."), true);
        }
    }

    fn metrics(&mut self, model: &Json, own: Option<&OwnWords>) {
        // All names first, since a metric of the model can use one of a dataset.
        let mut taken: HashSet<String> = HashSet::new();
        let mut name = |wanted: &str, set: Option<&str>| {
            let mut out = name_like(wanted);
            if let Some(set) = set.filter(|_| taken.contains(&out.to_lowercase())) {
                out = name_like(&format!("{set}_{wanted}"));
            }
            let first = out.clone();
            let mut n = 1;
            while !taken.insert(out.to_lowercase()) {
                n += 1;
                out = format!("{first}_{n}");
            }
            out
        };
        let mut all: Vec<(String, &Json, Option<String>)> = Vec::new();
        for metric in list(model, "metrics") {
            let Some(wanted) = str_of(metric, "name").map(unquoted) else { continue };
            all.push((name(&wanted, None), metric, None));
        }
        let mut inner = Vec::new();
        for set in list(model, "datasets") {
            let Some(table) = str_of(set, "name").map(unquoted) else { continue };
            for metric in list(set, "metrics") {
                let Some(wanted) = str_of(metric, "name").map(unquoted) else { continue };
                let own_name = name(&wanted, Some(&table));
                let table = table.to_lowercase();
                self.inner.insert((table.clone(), wanted.to_lowercase()), own_name.clone());
                inner.push((own_name, metric, Some(table)));
            }
        }
        // Metrics that others use stand before them.
        inner.append(&mut all);
        let kept: HashSet<String> = own.map(|own| own.untouched(model)).unwrap_or_default();
        let needs_counts = inner.iter().any(|(name, json, table)| {
            table.is_none()
                && !kept.contains(&name.to_lowercase())
                && json["expression"]["sql"].as_str().is_some_and(|sql| sql.contains("AGG("))
        });
        let mut failed: HashSet<String> = HashSet::new();
        for (name, json, table) in inner {
            // Written by an export of ours, and only for metrics that have it in our words.
            let helper = own.is_some()
                && table.is_some()
                && name.to_lowercase().starts_with("row_count")
                && json["extended_metadata"]["hidden"] == true;
            if helper && !needs_counts {
                continue;
            }
            let own_metric = own
                .filter(|_| table.is_none() && kept.contains(&name.to_lowercase()))
                .and_then(|own| own.metrics.get(&name.to_lowercase()));
            if let Some(metric) = own_metric {
                let _ = self.add(Entry::Metrics(Line::Metric(metric.clone())));
                continue;
            }
            if let Err(why) = self.metric(&name, json, table.as_deref(), &failed) {
                failed.insert(name.to_lowercase());
                let sql = str_of(&json["expression"], "sql").map(line_of);
                let sql = sql.map_or(String::new(), |sql| format!(" It says: {sql}"));
                self.note(&name, format!("{name} was left out: {why}.{sql}"), true);
            }
        }
    }

    fn metric(
        &mut self,
        name: &str,
        json: &Json,
        table: Option<&str>,
        failed: &HashSet<String>,
    ) -> Try<()> {
        let Some(sql) = str_of(&json["expression"], "sql") else {
            return Err("it is written for one tool only".to_string());
        };
        let sql = read(sql)?;
        let scope = table.map_or(Scope::Model, Scope::Dataset);
        let is = self.value(&sql, scope, false)?;
        for used in crate::names::uses(&is) {
            if failed.contains(&used) {
                return Err(format!("it uses {used}, which was left out"));
            }
        }
        let good = match json["extended_metadata"]["desired_direction"].as_str() {
            Some("higher_is_better") => Some(Good::Up),
            Some("lower_is_better") => Some(Good::Down),
            _ => None,
        };
        let metric = Metric {
            name: name.to_string(),
            is,
            label: str_of(json, "display_name").map(line_of),
            format: None,
            good,
            note: str_of(json, "description").map(line_of),
        };
        self.add(Entry::Metrics(Line::Metric(metric))).map_err(|problem| problem.message)?;
        if self.blank_matters(&sql, scope) {
            let message = format!(
                "In {name}, a plus or minus with nothing on one side gave nothing before. Here the other side counts."
            );
            self.note(name, message, false);
        }
        Ok(())
    }

    /// Whether the formula adds something that can be blank to something else.
    fn blank_matters(&self, sql: &Sql, scope: Scope) -> bool {
        let of = |x: &Sql| self.blank_matters(x, scope);
        match sql {
            Sql::Two(sign, a, b) => {
                let adds = sign == "+" || sign == "-";
                (adds && (can_be_null(a) || can_be_null(b))) || of(a) || of(b)
            }
            Sql::Name(parts) => {
                let (Scope::Model, [set, field]) = (scope, &parts[..]) else {
                    let (Scope::Dataset(set), [field]) = (scope, &parts[..]) else { return false };
                    return self.column(set, field).is_ok_and(|x| adds(&x));
                };
                self.column(set, field).is_ok_and(|x| adds(&x))
            }
            Sql::Minus(x) | Sql::Not(x) | Sql::IsNull(x) => of(x),
            Sql::And(a, b)
            | Sql::Or(a, b)
            | Sql::Compare(_, a, b)
            | Sql::Differs(a, b)
            | Sql::Like(a, b, _) => of(a) || of(b),
            Sql::In(x, items) => of(x) || items.iter().any(of),
            Sql::Between(x, a, b) => of(x) || of(a) || of(b),
            Sql::Case(whens, or_else) => {
                whens.iter().any(|(when, then)| of(when) || of(then)) || of(or_else)
            }
            Sql::Call(call) => {
                let more = call.filter.iter().chain(&call.within).map(|x| &**x);
                call.args.iter().chain(more).any(of)
            }
            _ => false,
        }
    }

    /// A value. `row` when it is about one row, inside of an aggregate or a field.
    fn value(&self, sql: &Sql, scope: Scope, row: bool) -> Try<Expr> {
        let value = |sql: &Sql| self.value(sql, scope, row);
        let boxed = |sql: &Sql| value(sql).map(Box::new);
        Ok(match sql {
            Sql::Number(n) => Expr::Number(*n),
            Sql::Text(text) => Expr::Text(text.clone()),
            Sql::Bool(yes) => Expr::Bool(*yes),
            Sql::Date(day) => Expr::Date(*day),
            Sql::Null => return Err("it has a NULL where nothing can stand here".to_string()),
            Sql::Name(parts) => {
                if !row {
                    return Err("a field stands outside an aggregate in it".to_string());
                }
                return self.field(parts, scope);
            }
            Sql::Minus(x) => match value(x)? {
                Expr::Number(n) => Expr::Number(n.neg()),
                x => Expr::Minus(Box::new(x)),
            },
            Sql::Two(sign, a, b) => {
                let op = match sign.as_str() {
                    "+" => Op::Add,
                    "-" => Op::Sub,
                    "*" => Op::Mul,
                    "/" => Op::Div,
                    _ => return Err(format!("there is no “{sign}” here")),
                };
                Expr::Two(op, boxed(a)?, boxed(b)?)
            }
            Sql::Case(whens, or_else) => {
                let mut out = match &**or_else {
                    Sql::Null => None,
                    x => Some(value(x)?),
                };
                for (when, then) in whens.iter().rev() {
                    out = match (then, out) {
                        (Sql::Null, None) => None,
                        // Nothing when it is true, so the other way round.
                        (Sql::Null, Some(other)) => {
                            let when = Expr::Not(Box::new(self.truth(when, true, scope, row)?));
                            Some(Expr::Call(Function::If, vec![when, other]))
                        }
                        (then, other) => {
                            let mut args = vec![self.truth(when, true, scope, row)?, value(then)?];
                            args.extend(other);
                            Some(Expr::Call(Function::If, args))
                        }
                    };
                }
                out.ok_or("it is always NULL")?
            }
            Sql::Call(call) => return self.call(call, scope, row),
            _ => return Err("it has a condition where a number belongs".to_string()),
        })
    }

    fn field(&self, parts: &[String], scope: Scope) -> Try<Expr> {
        let column = |table: &str, field: &str| {
            Expr::Field(FieldName { table: table.to_string(), field: field.to_string() })
        };
        match (scope, parts) {
            (Scope::Source(table), [field]) => Ok(column(table, field)),
            (Scope::Dataset(set), [field]) => self.column(set, field),
            (Scope::Dataset(set), [source, field]) if source.eq_ignore_ascii_case("source") => {
                let table = self.fields.get(set).map_or(set, |(name, _)| name);
                Ok(column(table, field))
            }
            (Scope::Model, [set, field]) => self.column(set, field),
            _ => Err(format!("{} cannot be found", parts.join("."))),
        }
    }

    fn call(&self, call: &Call, scope: Scope, row: bool) -> Try<Expr> {
        let args = &call.args;
        let value = |i: usize| match args.get(i) {
            Some(arg) => self.value(arg, scope, row),
            None => Err(format!("{} needs more than it has", call.name)),
        };
        let if_ = |args: Vec<Expr>| Ok(Expr::Call(Function::If, args));
        let differs = |sign: &str, a: Expr, b: Expr| {
            let op = if sign == "<>" { Op::Ne } else { Op::Eq };
            Expr::Two(op, Box::new(a), Box::new(b))
        };
        match call.name.as_str() {
            "ABS" => Ok(Expr::Call(Function::Abs, vec![value(0)?])),
            "ROUND" => {
                let mut own = vec![value(0)?];
                if args.len() > 1 {
                    own.push(value(1)?);
                }
                Ok(Expr::Call(Function::Round, own))
            }
            "COALESCE" | "IFNULL" | "NVL" => {
                let mut out = value(args.len().max(1) - 1)?;
                for i in (0..args.len().saturating_sub(1)).rev() {
                    out = Expr::Call(Function::IfBlank, vec![value(i)?, out]);
                }
                Ok(out)
            }
            "ZEROIFNULL" => {
                Ok(Expr::Call(Function::IfBlank, vec![value(0)?, Expr::Number(Number::ZERO)]))
            }
            "NULLIF" => if_(vec![differs("<>", value(0)?, value(1)?), value(0)?]),
            "NULLIFZERO" => {
                if_(vec![differs("<>", value(0)?, Expr::Number(Number::ZERO)), value(0)?])
            }
            "NVL2" => if_(vec![Expr::IsBlank(Box::new(value(0)?)), value(2)?, value(1)?]),
            "IF" | "IFF" if args.len() == 3 => {
                let whens = vec![(args[0].clone(), args[1].clone())];
                self.value(&Sql::Case(whens, Box::new(args[2].clone())), scope, row)
            }
            "TO_DAY" => Err("it takes the day of a time outside of a comparison".to_string()),
            "AGG" => match (&args[..], scope) {
                ([Sql::Name(parts)], Scope::Model) if parts.len() == 2 => {
                    let key = (parts[0].to_lowercase(), parts[1].to_lowercase());
                    let name = self.inner.get(&key).cloned();
                    name.map(Expr::Name)
                        .ok_or_else(|| format!("there is no metric {}", parts.join(".")))
                }
                _ => Err("it takes a measure of its source".to_string()),
            },
            _ if row => Err(format!("there is no {} for a row here", call.name)),
            _ => self.aggregate(call, scope),
        }
    }

    fn aggregate(&self, call: &Call, scope: Scope) -> Try<Expr> {
        let what = match (call.name.as_str(), call.distinct) {
            ("COUNT", true) | ("APPROX_COUNT_DISTINCT", false) => Aggregate::CountUnique,
            ("MIN", _) => Aggregate::Min,
            ("MAX", _) => Aggregate::Max,
            (name, true) => return Err(format!("there is no {name}(DISTINCT …) here")),
            ("SUM", _) => Aggregate::Sum,
            ("AVG", _) => Aggregate::Average,
            ("COUNT", _) => Aggregate::Count,
            ("MEDIAN", _) => Aggregate::Median,
            ("STDDEV" | "STDDEV_SAMP", _) => Aggregate::Stdev,
            ("PERCENTILE_CONT" | "APPROX_PERCENTILE", _) => Aggregate::Percentile,
            (name, _) => return Err(format!("there is no {name} here")),
        };
        let mut part = None;
        let mut of = match (call.name.as_str(), &call.args[..], &call.within) {
            ("PERCENTILE_CONT", [Sql::Number(n)], Some(of)) => {
                part = Some(*n);
                (**of).clone()
            }
            ("APPROX_PERCENTILE", [of, Sql::Number(n)], None) => {
                part = Some(*n);
                of.clone()
            }
            ("PERCENTILE_CONT" | "APPROX_PERCENTILE", ..) => {
                return Err("its percentile is not a number that is written out".to_string());
            }
            (_, [], None) if call.star => Sql::Number(Number::whole(1)),
            (_, [of], None) => of.clone(),
            (name, ..) => return Err(format!("{name} takes one value here")),
        };
        // `SUM(CASE WHEN … THEN x END)` is a sum of some rows.
        let mut when = None;
        if let Sql::Case(whens, or_else) = &of
            && let ([(own, then)], Sql::Null) = (&whens[..], &**or_else)
            && (what == Aggregate::Count && !can_be_null(then) || has_field(then))
        {
            when = Some(own.clone());
            of = then.clone();
        }
        let filters = when.iter().chain(call.filter.as_deref());
        let mut filter: Option<Expr> = None;
        for own in filters {
            let own = self.truth(own, true, scope, true)?;
            filter = Some(match filter {
                Some(before) => Expr::Two(Op::And, Box::new(before), Box::new(own)),
                None => own,
            });
        }
        let counts_rows = what == Aggregate::Count && !can_be_null(&of);
        let of = if counts_rows {
            // Any table of the condition is the one, since a condition can only be about one.
            let own = self.value(&of, scope, true)?;
            let mut parts = [&own].into_iter().chain(&filter);
            let named = parts.find_map(|x| crate::names::tables(x).into_iter().next());
            let set = match (scope, named) {
                (Scope::Dataset(set), _) => set.to_string(),
                (_, Some(table)) => table,
                _ => return Err("it counts rows without saying of which table".to_string()),
            };
            Expr::Name(self.fields.get(&set).map_or(set, |(name, _)| name.clone()))
        } else {
            self.value(&of, scope, true)?
        };
        let (of, filter) = (Box::new(of), filter.map(Box::new));
        Ok(Expr::Aggregate { what, of, part, by: Vec::new(), filter })
    }

    /// A condition of ours that is true exactly when that of SQL is true, or false when `wanted` is not. In SQL a comparison
    /// with nothing is neither.
    fn truth(&self, sql: &Sql, wanted: bool, scope: Scope, row: bool) -> Try<Expr> {
        let value = |sql: &Sql| self.value(sql, scope, row).map(Box::new);
        // Both sides have to be there.
        let there = |x: Expr, sides: &[&Sql]| -> Try<Expr> {
            let mut out = x;
            for side in sides.iter().filter(|side| can_be_null(side)) {
                let blank = Expr::IsBlank(value(self.day_of(side))?);
                let there = Expr::Not(Box::new(blank));
                out = Expr::Two(Op::And, Box::new(out), Box::new(there));
            }
            Ok(out)
        };
        let two = |op, a: &Sql, b: &Sql| -> Try<Expr> {
            Ok(Expr::Two(op, value(self.day_of(a))?, value(self.day_of(b))?))
        };
        let not = |x: Expr| Expr::Not(Box::new(x));
        match sql {
            Sql::Not(x) => self.truth(x, !wanted, scope, row),
            Sql::And(a, b) | Sql::Or(a, b) => {
                let op = if matches!(sql, Sql::And(..)) == wanted { Op::And } else { Op::Or };
                let a = self.truth(a, wanted, scope, row)?;
                Ok(Expr::Two(op, Box::new(a), Box::new(self.truth(b, wanted, scope, row)?)))
            }
            Sql::Compare(sign, a, b) => {
                let sign = match (sign.as_str(), wanted) {
                    (sign, true) => sign,
                    ("=", _) => "<>",
                    ("<>", _) => "=",
                    ("<", _) => ">=",
                    ("<=", _) => ">",
                    (">", _) => "<=",
                    (_, _) => "<",
                };
                // From a day on, or before it, is the same for a time as for its day. The others are not.
                let (time, day) = (self.is_time(a, scope), self.is_time(b, scope));
                let same = (time && sign != "<" && sign != ">=" && matches!(**b, Sql::Date(_)))
                    || (day && sign != ">" && sign != "<=" && matches!(**a, Sql::Date(_)));
                if same {
                    return Err(TIME.to_string());
                }
                match sign {
                    "=" if can_be_null(a) && can_be_null(b) => there(two(Op::Eq, a, b)?, &[a]),
                    "=" => two(Op::Eq, a, b),
                    "<>" => there(two(Op::Ne, a, b)?, &[a, b]),
                    "<" => two(Op::Lt, a, b),
                    "<=" => two(Op::Le, a, b),
                    ">" => two(Op::Gt, a, b),
                    _ => two(Op::Ge, a, b),
                }
            }
            Sql::Differs(a, b) => two(if wanted { Op::Ne } else { Op::Eq }, a, b),
            Sql::In(x, items) => {
                if self.is_time(x, scope) && items.iter().any(|item| matches!(item, Sql::Date(_))) {
                    return Err(TIME.to_string());
                }
                let x = self.day_of(x);
                let mut list = Vec::new();
                for item in items {
                    list.push(self.value(item, scope, row)?);
                }
                let own = Expr::In(value(x)?, list);
                if wanted { Ok(own) } else { there(not(own), &[x]) }
            }
            Sql::Between(x, from, to) => {
                if self.is_time(x, scope) && matches!(**to, Sql::Date(_)) {
                    return Err(TIME.to_string());
                }
                let x = self.day_of(x);
                if wanted {
                    return Ok(Expr::Between(value(x)?, value(from)?, value(to)?));
                }
                let (below, above) = (two(Op::Lt, x, from)?, two(Op::Gt, x, to)?);
                Ok(Expr::Two(Op::Or, Box::new(below), Box::new(above)))
            }
            Sql::Like(x, pattern, any_case) => {
                let own = self.like(value(x)?, pattern, *any_case)?;
                if wanted { Ok(own) } else { there(not(own), &[x]) }
            }
            Sql::IsNull(x) => {
                let own = Expr::IsBlank(value(self.day_of(x))?);
                Ok(if wanted { own } else { not(own) })
            }
            Sql::Bool(yes) => Ok(Expr::Bool(*yes == wanted)),
            Sql::Name(_) => Ok(Expr::Two(Op::Eq, value(sql)?, Box::new(Expr::Bool(wanted)))),
            Sql::Call(call) if matches!(call.name.as_str(), "CONTAINS" | "STARTSWITH") => {
                let [of, Sql::Text(text)] = &call.args[..] else {
                    return Err("it looks for a text that is not written out".to_string());
                };
                // Ours pays no attention to capitals, so only without them is it the same.
                let Sql::Call(Call { name, args, .. }) = of else {
                    return Err(CAPITALS.to_string());
                };
                let (true, [of]) = (name == "LOWER" && *text == text.to_lowercase(), &args[..])
                else {
                    return Err(CAPITALS.to_string());
                };
                let (x, text) = (value(of)?, Box::new(Expr::Text(text.clone())));
                let own = if call.name == "CONTAINS" {
                    Expr::Contains(x, text)
                } else {
                    Expr::StartsWith(x, text)
                };
                if wanted { Ok(own) } else { there(not(own), &[of]) }
            }
            _ => Err("it has a value where a condition belongs".to_string()),
        }
    }

    fn is_time(&self, sql: &Sql, scope: Scope) -> bool {
        let Sql::Name(parts) = sql else { return false };
        let Ok(Expr::Field(field)) = self.field(parts, scope) else { return false };
        self.times.contains(&(field.table.to_lowercase(), field.field.to_lowercase()))
    }

    /// Ours compare a time with a day by its day already.
    fn day_of<'a>(&self, sql: &'a Sql) -> &'a Sql {
        match sql {
            Sql::Call(Call { name, args, .. }) if name == "TO_DAY" => &args[0],
            sql => sql,
        }
    }

    fn like(&self, x: Box<Expr>, pattern: &Sql, any_case: bool) -> Try<Expr> {
        let Sql::Text(pattern) = pattern else {
            return Err("it looks for a text that is not written out".to_string());
        };
        let (starts, inner) = match pattern.strip_suffix('%') {
            Some(rest) => match rest.strip_prefix('%') {
                Some(inner) => (false, inner),
                None => (true, rest),
            },
            None => return self.like_whole(x, pattern, any_case),
        };
        if inner.is_empty() || inner.contains(['%', '_', '\\']) {
            return Err(format!("it looks for the pattern “{pattern}”"));
        }
        // Without letters there are no capitals to tell apart.
        if !any_case && inner.chars().any(char::is_alphabetic) {
            return Err(CAPITALS.to_string());
        }
        let text = Box::new(Expr::Text(inner.to_string()));
        Ok(if starts { Expr::StartsWith(x, text) } else { Expr::Contains(x, text) })
    }

    fn like_whole(&self, x: Box<Expr>, pattern: &str, any_case: bool) -> Try<Expr> {
        let letters = any_case && pattern.chars().any(char::is_alphabetic);
        if letters || pattern.contains(['%', '_', '\\']) {
            return Err(format!("it looks for the pattern “{pattern}”"));
        }
        Ok(Expr::Two(Op::Eq, x, Box::new(Expr::Text(pattern.to_string()))))
    }

    /// What the standard has and a model of ours does not.
    fn note_dropped(&mut self, model: &Json) {
        let mut words = false;
        let mut others: HashSet<String> = HashSet::new();
        let mut look = |json: &Json, described: bool| {
            words |= !json["ai_context"].is_null() || (described && !json["description"].is_null());
            for extension in list(json, "nonportable_extensions") {
                if let Some(vendor) = str_of(extension, "vendor_name").filter(|v| *v != VENDOR) {
                    others.insert(vendor.to_string());
                }
            }
        };
        look(model, true);
        for set in list(model, "datasets") {
            look(set, true);
            list(set, "fields").for_each(|field| look(field, true));
            list(set, "metrics").for_each(|metric| look(metric, false));
        }
        list(model, "relationships").for_each(|link| look(link, false));
        list(model, "metrics").for_each(|metric| look(metric, false));
        if words {
            let message = "Descriptions and other names of tables and fields were left out. A model has no place for them.".to_string();
            self.notes.push(Note { about: None, message, left_out: true });
        }
        if !others.is_empty() {
            let mut names: Vec<String> = others.into_iter().collect();
            names.sort();
            let message = format!("What only {} can read was left out.", names.join(", "));
            self.notes.push(Note { about: None, message, left_out: true });
        }
    }
}

const TIME: &str = "it compares a time with a day, which is midnight in SQL and the whole day here";
const CAPITALS: &str = "it tells capitals from small letters when it looks for a text";

fn adds(x: &Expr) -> bool {
    match x {
        Expr::Two(Op::Add | Op::Sub, ..) => true,
        Expr::Two(_, a, b) => adds(a) || adds(b),
        Expr::Minus(x) => adds(x),
        Expr::Call(_, args) => args.iter().any(adds),
        _ => false,
    }
}

fn has_field(sql: &Sql) -> bool {
    match sql {
        Sql::Name(_) => true,
        Sql::Minus(x) => has_field(x),
        Sql::Two(_, a, b) => has_field(a) || has_field(b),
        Sql::Case(whens, or_else) => {
            has_field(or_else) || whens.iter().any(|(_, then)| has_field(then))
        }
        Sql::Call(call) => call.args.iter().any(has_field),
        _ => false,
    }
}

fn can_be_null(sql: &Sql) -> bool {
    match sql {
        Sql::Number(_) | Sql::Text(_) | Sql::Bool(_) | Sql::Date(_) => false,
        Sql::Minus(x) => can_be_null(x),
        Sql::Two(_, a, b) => can_be_null(a) || can_be_null(b),
        Sql::Case(whens, or_else) => {
            can_be_null(or_else) || whens.iter().any(|(_, then)| can_be_null(then))
        }
        Sql::Call(call) => match call.name.as_str() {
            "COUNT" | "ZEROIFNULL" | "APPROX_COUNT_DISTINCT" => false,
            "COALESCE" | "IFNULL" | "NVL" => call.args.iter().all(can_be_null),
            "ABS" | "ROUND" => call.args.iter().any(can_be_null),
            _ => true,
        },
        _ => true,
    }
}

/// A name that a metric or a query can have.
fn name_like(name: &str) -> String {
    let letter = |c: char| if c.is_alphanumeric() || c == '_' { c } else { '_' };
    let mut out: String = name.chars().map(letter).collect();
    if !plain_name(&out) {
        out.insert(0, '_');
    }
    // A word of the language cannot be a name.
    let reads = |name: &str| Line::read(&format!("{name} = 1 + {name}")).is_ok();
    if reads(&out) { out } else { out + "_" }
}

/// What a canvas wrote into the file for other canvases.
struct OwnWords {
    file: ModelFile,
    metrics: HashMap<String, Metric>,
    tables: Vec<TableLine>,
}

fn own_words(model: &Json) -> Option<OwnWords> {
    let own = list(model, "nonportable_extensions").find(|e| e["vendor_name"] == VENDOR)?;
    let file = ModelFile::read(own["data"]["model"].as_str()?);
    // Without a sound model in it, the file counts as one from somewhere else.
    let lines = file.metrics().ok()?;
    let metrics = lines.metrics.into_iter().map(|m| (m.name.to_lowercase(), m)).collect();
    Some(OwnWords { file, metrics, tables: lines.tables })
}

impl OwnWords {
    /// The line of this table, unless its source was changed since.
    fn table(&self, name: &str, source: &str) -> Option<&TableLine> {
        let line = self.tables.iter().find(|line| line.name == name)?;
        let from = line.from.as_deref().unwrap_or(&line.name);
        let query = match line.from.as_deref().map(crate::Source::read) {
            Some(crate::Source::Query(own)) => {
                self.file.queries().find(|q| q.name.eq_ignore_ascii_case(&own))
            }
            _ => None,
        };
        (query.map_or(from, |query| query.text.trim()) == source).then_some(line)
    }

    /// The metrics that are still as the canvas wrote them, with all that they are made of. The others say something new, and
    /// then the standard's words count.
    fn untouched(&self, model: &Json) -> HashSet<String> {
        let kind = |name: &Json| {
            Some(match name.as_str()? {
                "Decimal" => Kind::Decimal,
                "String" => Kind::Text,
                "Boolean" => Kind::Bool,
                "Date" => Kind::Date,
                "DateTime" => Kind::DateTime,
                _ => Kind::Number,
            })
        };
        let fields = |set: &Json| TableFields {
            table: str_of(set, "name").map(unquoted).unwrap_or_default(),
            fields: list(set, "fields")
                .filter_map(|f| Some((unquoted(str_of(f, "name")?), kind(&f["datatype"])?)))
                .collect(),
        };
        let tables: Vec<TableFields> = list(model, "datasets").map(fields).collect();
        let Ok(again) = self.file.export("again", &tables) else { return HashSet::new() };
        let of = |model: &Json| -> HashMap<String, Json> {
            let named = |m: &Json| Some((unquoted(str_of(m, "name")?).to_lowercase(), m.clone()));
            list(model, "metrics").filter_map(named).collect()
        };
        let (now, was) = (of(model), of(&again.document));
        // A count of rows can be changed inside its table.
        let counts = |model: &Json| -> Vec<Json> {
            let sets = list(model, "datasets");
            let mut all: Vec<Json> = sets
                .flat_map(|set| list(set, "metrics").map(|m| m["expression"].clone()))
                .collect();
            all.sort_by_key(ToString::to_string);
            all
        };
        let same_counts = counts(model) == counts(&again.document);
        let same = |name: &String| {
            now.get(name).is_some_and(|now| was.get(name) == Some(now))
                && (same_counts || !now[name]["expression"].to_string().contains("AGG("))
        };
        let mut kept: HashSet<String> = self.metrics.keys().filter(|n| same(n)).cloned().collect();
        loop {
            let before = kept.len();
            let all: Vec<String> = kept.iter().cloned().collect();
            for name in all {
                if crate::names::uses(&self.metrics[&name].is)
                    .iter()
                    .any(|used| !kept.contains(used) && self.file.input(used).is_none())
                {
                    kept.remove(&name);
                }
            }
            if kept.len() == before {
                return kept;
            }
        }
    }
}
