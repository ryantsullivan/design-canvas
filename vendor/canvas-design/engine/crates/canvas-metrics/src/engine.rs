//! Questions in, answers out.

use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::adding::{Added, OUT, add_up};
use crate::calendar::{Day, Unit};
use crate::compile::{self, Around, Cell, Compiler, Condition, Leaf, Reaching, Row, Step};
use crate::each::{Place, Working, filled, picked};
use crate::error::{Code, Problem, Result, fail};
use crate::lines::{Metric, Model, Shown, is_currency};
use crate::many::Group;
use crate::ops;
use crate::question::{
    Answer, Asked, Checked, Column, Filter, Lacks, Note, NoteCode, Question, Top, Unworkable, Value,
};
use crate::ranges::{self, Cut, MOST_SHOWN};
use crate::rows::{Coded, Kept, Reach, part_shown, part_value, work_out};
use crate::scenarios::{INPUTS, SCENARIO, by_scenario, settle};
use crate::schema::{CALENDAR, Field, LinkReport, PARTS, Part, Schema, same_field};
use crate::seek::{Seek, Sought};
use crate::syntax::{Aggregate, Expr, FieldName, Op};
use crate::table::{Col, Data, Map, NO_DAY, NONE, Table, TableData, same_name};
use crate::times::{Run, Times};

/// A model with its tables, ready to be asked.
#[derive(Default)]
pub struct Engine {
    schema: Schema,
    links: Vec<LinkReport>,
    kept: Kept,
    ready: bool,
    /// Those for whom the filters with `BY` of the question at hand hold.
    listed: Vec<(FieldName, Vec<Value>)>,
}

/// What a metric is made of.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Described {
    pub name: String,
    /// The formula as it is written.
    pub is: String,
    /// The other metrics in it, from the outside in.
    pub uses: Vec<String>,
    /// The inputs that move it.
    pub inputs: Vec<String>,
    /// The tables that its numbers come from.
    pub tables: Vec<String>,
    /// The fields that can divide and filter all of it.
    pub fields: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<Problem>,
}

/// The rows behind a number.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Behind {
    pub metric: Option<Asked>,
    /// As in the question, with the groups of the pressed bar as picked values.
    #[serde(rename = "where")]
    pub filters: Vec<Filter>,
    /// When the metric takes from several tables: which one. The first when left out.
    pub table: Option<String>,
    /// All fields of the table when left out. Those of linked tables can stand here too.
    pub fields: Vec<FieldName>,
    pub skip: usize,
    pub limit: usize,
    /// As in the question.
    pub inputs: serde_json::Map<String, serde_json::Value>,
    #[serde(skip)]
    pub as_of: Option<Day>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Rows {
    pub table: String,
    /// All tables that the metric takes from.
    pub tables: Vec<String>,
    pub fields: Vec<String>,
    pub rows: Vec<Vec<Value>>,
    /// How many there are in all.
    pub count: usize,
}

/// The groups of the question that are no stretches of time, and what stands for them in each row.
pub(crate) struct Dimension {
    codes: Arc<Coded>,
    /// For a top five: the new number of each value, the blank last. `NONE` leaves its rows out.
    renamed: Option<Arc<Vec<u32>>>,
}

impl Dimension {
    /// Numbers up to here are values. Then comes the blank, and then the rest.
    fn size(&self) -> usize {
        self.codes.values.len()
    }
}

/// Days, numbered by the periods of the answer that they lie in.
struct Periods {
    parts: Vec<Part>,
    /// The period of each day since `Asking::from`.
    of_day: Vec<u32>,
    /// Some day of each period.
    day: Vec<Day>,
}

/// Rows, numbered by the cell of the answer that they are added to.
struct Grid {
    cells: Vec<u32>,
    /// How many rows each cell has.
    rows: Vec<u32>,
    stages: Vec<Stage>,
}

enum Stage {
    /// Numbered in full: cell × size + code.
    Full(u32),
    /// Numbered as they came: the earlier cell and the code.
    Seen(Vec<(u32, u32)>),
}

impl Grid {
    fn start(rows: usize) -> Grid {
        Grid { cells: vec![0; rows], rows: vec![0], stages: Vec::new() }
    }

    fn only(&mut self, rows: &[bool]) {
        for (cell, counts) in self.cells.iter_mut().zip(rows) {
            if !counts {
                *cell = OUT;
            }
        }
    }

    /// Divides every cell by one more number. `OUT` leaves a row out.
    fn divide(&mut self, codes: impl Iterator<Item = u32>, size: usize) {
        let full = self.rows.len().saturating_mul(size);
        if full <= (1 << 16).max(self.cells.len().min(1 << 20)) {
            let size = size as u32;
            for (cell, code) in self.cells.iter_mut().zip(codes) {
                if *cell != OUT {
                    *cell = if code == OUT { OUT } else { *cell * size + code };
                }
            }
            self.rows = vec![0; full];
            self.stages.push(Stage::Full(size));
            return;
        }
        let mut seen: Map<u64, u32> = Map::default();
        let mut pairs = Vec::new();
        for (cell, code) in self.cells.iter_mut().zip(codes) {
            if *cell != OUT {
                if code == OUT {
                    *cell = OUT;
                    continue;
                }
                let pair = (*cell, code);
                *cell =
                    *seen.entry(u64::from(*cell) << 32 | u64::from(code)).or_insert_with(|| {
                        pairs.push(pair);
                        pairs.len() as u32 - 1
                    });
            }
        }
        self.rows = vec![0; pairs.len()];
        self.stages.push(Stage::Seen(pairs));
    }

    fn count(&mut self) {
        self.rows.fill(0);
        for cell in &self.cells {
            if *cell != OUT {
                self.rows[*cell as usize] += 1;
            }
        }
    }

    /// The numbers that a cell was divided by.
    fn codes(&self, mut cell: u32) -> Vec<u32> {
        let mut out = vec![0; self.stages.len()];
        for (code, stage) in out.iter_mut().zip(&self.stages).rev() {
            match stage {
                Stage::Full(size) => {
                    *code = cell % size;
                    cell /= size;
                }
                Stage::Seen(pairs) => (cell, *code) = pairs[cell as usize],
            }
        }
        out
    }
}

/// What a leaf came to: a value for each group that has rows.
#[derive(Default)]
pub(crate) struct Found {
    pub values: Map<Vec<u32>, Value>,
    /// The same reason for all of them.
    pub why: Option<Unworkable>,
    cut: bool,
    short: bool,
    /// The periods of the leaf whose window would begin before the data.
    pub unknown: Vec<u32>,
    /// How the leaf's own periods follow from those of all groups. `None` when they are the same.
    pub period_of: Option<Vec<u32>>,
    /// The groups that share rows.
    pub twice: Vec<usize>,
}

pub(crate) struct Asking<'a> {
    schema: &'a Schema,
    kept: &'a mut Kept,
    /// Up to which day the tables of the question count.
    reaches: Map<usize, Reach>,
    /// Those of the question, and after them those that something is worked out for each of.
    pub groups: Vec<Field>,
    dimensions: Vec<Option<Dimension>>,
    /// The first and the last day that any table of the question has.
    ends: Option<(Day, Day)>,
    /// Some day of each period of all groups together.
    all: Vec<Day>,
    /// All days that a period of the answer can have.
    from: Day,
    to: Day,
    grids: Vec<(String, Arc<Grid>)>,
    /// For each view of a table the groups that it was made for.
    views: Vec<(usize, Vec<usize>)>,
}

impl Engine {
    pub fn new() -> Engine {
        Engine::default()
    }

    /// Takes a model in the place of the one there. The tables stay.
    pub fn set_model(&mut self, model: Model) -> Result<()> {
        for (i, metric) in model.metrics.iter().enumerate() {
            if model.metrics[..i].iter().any(|m| same_name(&m.name, &metric.name)) {
                return fail(
                    Code::TwiceNamed,
                    format!("There are two metrics named {}.", metric.name),
                );
            }
        }
        for (i, input) in model.inputs.iter().enumerate() {
            input.check()?;
            let same = |name: &String| same_name(name, &input.name);
            if model.inputs[..i].iter().any(|own| same(&own.name)) {
                let message = format!("There are two inputs named {}.", input.name);
                return fail(Code::TwiceNamed, message);
            }
            if model.metrics.iter().any(|own| same(&own.name)) {
                let message = format!(
                    "{} is an input and a metric. Give one of them another name.",
                    input.name
                );
                return fail(Code::TwiceNamed, message);
            }
        }
        for (i, table) in model.tables.iter().enumerate() {
            if same_name(&table.name, CALENDAR)
                || model.tables[..i].iter().any(|t| same_name(&t.name, &table.name))
            {
                return fail(
                    Code::TwiceNamed,
                    format!("There are two tables named {}.", table.name),
                );
            }
        }
        let c = &model.calendar;
        if !(1..=12).contains(&c.first_month) || !(0..7).contains(&c.week_start) {
            return fail(
                Code::Syntax,
                "The calendar has a month from 1 to 12 and a weekday from 0 to 6.",
            );
        }
        for (i, own) in model.stages.iter().enumerate() {
            if model.stages[..i].iter().any(|s| {
                same_name(&s.field.table, &own.field.table)
                    && same_name(&s.field.field, &own.field.field)
            }) {
                let message = format!("The stages of {} are there twice.", own.field);
                return fail(Code::TwiceNamed, message);
            }
        }
        let twice = |all: Vec<&FieldName>| {
            let own = |(i, a): (usize, &&FieldName)| {
                all[..i].iter().any(|b| same_field(a, b)).then(|| a.to_string())
            };
            all.iter().enumerate().find_map(own)
        };
        if let Some(name) = twice(model.fields.iter().map(|line| &line.name).collect()) {
            let message = format!("{name} is worked out twice.");
            return fail(Code::TwiceNamed, message);
        }
        if let Some(name) = twice(model.columns.iter().map(|line| &line.field).collect()) {
            let message = format!("There are two lines for the column {name}.");
            return fail(Code::TwiceNamed, message);
        }
        if model.currency.as_ref().is_some_and(|code| !is_currency(code)) {
            return fail(Code::Syntax, "A currency has three letters, as in currency EUR.");
        }
        self.schema.model = model;
        self.schema.moved.clear();
        self.changed();
        Ok(())
    }

    pub fn model(&self) -> &Model {
        &self.schema.model
    }

    /// Takes a table in the place of the one of its name, or beside the others.
    pub fn set_table(&mut self, data: TableData) -> Result<()> {
        if same_name(&data.name, CALENDAR) {
            return fail(
                Code::TwiceNamed,
                "The name Calendar belongs to the calendar. Give the table another one.",
            );
        }
        let table = Table::new(data)?;
        match self.schema.tables.iter_mut().find(|t| same_name(&t.name, &table.name)) {
            Some(own) => *own = table,
            None => self.schema.tables.push(table),
        }
        self.changed();
        Ok(())
    }

    pub fn drop_table(&mut self, name: &str) {
        self.schema.tables.retain(|t| !same_name(&t.name, name));
        self.changed();
    }

    fn changed(&mut self) {
        self.ready = false;
        self.kept = Kept::default();
    }

    fn prepare(&mut self) {
        if !self.ready {
            self.links = self.schema.prepare();
            self.ready = true;
        }
    }

    /// How well the links fit the rows.
    pub fn links(&mut self) -> Vec<LinkReport> {
        self.prepare();
        self.links.clone()
    }

    /// What is wrong with the dates that the model names for the tables that are there. A question that needs no days
    /// is answered all the same.
    pub fn wrong_dates(&mut self) -> Vec<Problem> {
        self.prepare();
        let schema = &self.schema;
        let named = |table: &Table| {
            let mut lines = schema.model.tables.iter().filter(|line| line.date.is_some());
            lines.any(|line| same_name(&line.name, &table.name))
        };
        let of = |(table, date): (&Table, &Result<(usize, usize)>)| {
            date.as_ref().err().filter(|_| named(table)).cloned()
        };
        schema.tables.iter().zip(&schema.dates).filter_map(of).collect()
    }

    /// The fields that the model works out from others and that cannot be worked out for the tables that are there. A
    /// question that does not need them is answered all the same.
    pub fn wrong_fields(&mut self) -> Vec<Problem> {
        self.prepare();
        let known = |(_, problem): &&(_, Problem)| problem.code != Code::NoData;
        self.schema.wrong.iter().filter(known).map(|(_, problem)| problem.clone()).collect()
    }

    /// The date that each table goes by, also when it was found without a word in the model. It can be a field of a
    /// table that this one is linked to. A table without one is left out.
    pub fn dates(&mut self) -> std::collections::BTreeMap<String, FieldName> {
        self.prepare();
        let schema = &self.schema;
        let mut dates = std::collections::BTreeMap::new();
        // One by one, as `collect` brings a sort of its own into the module of a page.
        for (table, date) in schema.tables.iter().zip(&schema.dates) {
            if let Ok((home, column)) = *date {
                dates.insert(table.name.clone(), schema.name(Field::Own(home, column)));
            }
        }
        dates
    }

    pub fn ask(&mut self, question: &Question) -> Result<Answer> {
        self.prepare();
        let scenarios = self.schema.model.scenarios.clone();
        by_scenario(&scenarios, question, &mut |question| self.settled(question))
    }

    /// Answers a question that says itself where the inputs are.
    fn settled(&mut self, question: &Question) -> Result<Answer> {
        self.schema.move_inputs(&question.inputs)?;
        if question.metrics.is_empty() {
            return fail(Code::Unsupported, "A question needs a metric.");
        }
        let mut own = question.clone();
        own.filters = self.picked_by(question)?;
        let question = &own;
        let mut answer = self.once(question)?;
        if question.total {
            let all = Question {
                by: Vec::new(),
                order: Vec::new(),
                top: None,
                limit: None,
                total: false,
                every_period: false,
                ..question.clone()
            };
            answer.total = Some(match self.once(&all)?.rows.pop() {
                Some(row) => row,
                None => vec![Value::Blank; question.metrics.len()],
            });
        }
        Ok(answer)
    }

    /// The values that a top five keeps, and how many it leaves.
    fn ranked(&mut self, question: &Question, top: &Top) -> Result<(Vec<Value>, usize)> {
        let named = |asked: &&Asked| match asked {
            Asked::Named(name) => same_name(name, &top.by),
            Asked::Own(own) => same_name(&own.name, &top.by),
        };
        let by = question.metrics.iter().find(named).cloned();
        let group =
            question.by.iter().find(|g| same_name(&g.field().to_string(), &top.field.to_string()));
        let Some(group) = group else {
            let message = format!("The first of {} can only be shown by that field.", top.field);
            return Err(Problem::new(Code::Unsupported, message).field(&top.field));
        };
        let answer = self.once(&Question {
            metrics: vec![by.unwrap_or_else(|| Asked::Named(top.by.clone()))],
            by: vec![group.clone()],
            filters: question.filters.clone(),
            order: vec![crate::question::Order { by: top.by.clone(), down: !top.lowest }],
            as_of: question.as_of,
            ..Question::default()
        })?;
        let count = answer.rows.len();
        let kept: Vec<Value> = answer
            .rows
            .into_iter()
            .filter(|row| matches!(row[1], Value::Number(_)))
            .take(top.count)
            .map(|mut row| row.swap_remove(0))
            .collect();
        let left = count - kept.len();
        Ok((kept, left))
    }

    fn once(&mut self, question: &Question) -> Result<Answer> {
        self.answered(question, MOST_ROWS)
    }

    /// Puts the values in the place of each filter such as `orders > 1 BY Orders[Customer]`. Those are found among
    /// what the other filters let through, once for the whole question.
    fn picked_by(&mut self, question: &Question) -> Result<Vec<Filter>> {
        self.listed.clear();
        let mut filters = Vec::new();
        let mut each = Vec::new();
        for filter in &question.filters {
            let x = match filter {
                Filter::Text(text) => Some(crate::parse::expr(text)?),
                Filter::Parts(x) => Some(x.clone()),
                _ => None,
            };
            match x {
                Some(Expr::By(x, field)) => each.push((x, field)),
                _ => filters.push(filter.clone()),
            }
        }
        let mut found = Vec::new();
        for (x, field) in each {
            let own = Question {
                metrics: vec![Asked::Own(crate::question::Own {
                    name: "filter".into(),
                    is: x.to_string(),
                })],
                by: vec![crate::question::Group::Field(field.clone())],
                filters: filters.clone(),
                as_of: question.as_of,
                ..Question::default()
            };
            let mut values = Vec::new();
            for mut row in self.answered(&own, usize::MAX)?.rows {
                match row.pop() {
                    Some(Value::Bool(yes)) => {
                        values.extend(row.pop().filter(|value| yes && *value != Value::Blank));
                    }
                    Some(Value::Error(_)) => {
                        let message = format!("{x} cannot be worked out for each {field}.");
                        return Err(Problem::new(Code::Unsupported, message).field(&field));
                    }
                    Some(Value::Blank) => {}
                    _ => {
                        let message = format!(
                            "A filter needs a yes or no before BY, as in orders > 1 BY {field}."
                        );
                        return fail(Code::WrongType, message);
                    }
                }
            }
            found.push((field, values));
        }
        self.listed = found;
        Ok(filters)
    }

    fn answered(&mut self, question: &Question, most: usize) -> Result<Answer> {
        self.kept.tidy();
        let top = match &question.top {
            Some(top) => Some((top, self.ranked(question, top)?)),
            None => None,
        };
        let schema = &self.schema;
        let mut metrics = Vec::new();
        for asked in &question.metrics {
            metrics.push(match asked {
                Asked::Named(own) => (own.clone(), Expr::Name(own.clone())),
                Asked::Own(own) => {
                    let x = crate::parse::expr(&own.is).map_err(|p| p.on(&own.name))?;
                    (own.name.clone(), x)
                }
            });
        }
        let tables = compile::tables(schema, &metrics)?;

        // The groups, under their one names.
        let mut groups = Vec::new();
        let mut columns = Vec::new();
        let mut units = Vec::new();
        for group in &question.by {
            let field = schema.field(group.field())?;
            let mut each = group.each();
            let (name, shown, ranges) = (group.field().to_string(), each, group.ranges());
            if each.is_some() && !matches!(schema.sort(field), ops::Sort::Date | ops::Sort::Time) {
                return fail(Code::WrongType, format!("{} is no date.", group.field()));
            }
            let mut field = field;
            if schema.canonical(field, &tables) == Field::Calendar(Part::Date) {
                field = Field::Calendar(Part::of(each.take().unwrap_or(Unit::Day)));
            } else if let (Field::Calendar(_), Some(_)) = (field, each) {
                return fail(Code::Unsupported, "A part of the calendar needs no “each”.");
            }
            let mut cut = each.map_or(Cut::None, Cut::Each);
            let mut wide = None;
            if let Some(ranges) = ranges {
                let (Field::Own(t, c), ops::Sort::Number, None) =
                    (field, schema.sort(field), shown)
                else {
                    let message = format!("{name} is no number of a table, so it has no ranges.");
                    return Err(Problem::new(Code::WrongType, message).field(name));
                };
                let settled = ranges::settle(ranges, &schema.tables[t].columns[c].2)?;
                cut = Cut::Ranges(settled);
                wide = Some(settled.shown());
            }
            columns.push(Column::Field { name, each: shown, ranges: wide });
            groups.push(field);
            units.push(cut);
        }
        let mut compiler = Compiler::new(schema, &groups, &tables);
        let mut conditions = Vec::new();
        for filter in &question.filters {
            match filter {
                Filter::Text(text) => {
                    conditions.extend(compiler.conditions(&crate::parse::expr(text)?)?);
                }
                Filter::Parts(x) => conditions.extend(compiler.conditions(x)?),
                Filter::Picked(picked) => conditions.push(compiler.picked(picked)?),
            }
        }
        for (field, values) in &self.listed {
            conditions.push(compiler.condition(picked(schema.field(field)?, values.clone()).is));
        }
        let around = Around { keep: vec![true; groups.len()], conditions, ..Around::default() };

        let mut cells = Vec::new();
        let mut leaves: Vec<Leaf> = Vec::new();
        for (asked, (name, x)) in question.metrics.iter().zip(&metrics) {
            let metric = match asked {
                Asked::Named(own) => schema.metric(own),
                Asked::Own(_) => None,
            };
            // An input can stand beside what it moves, such as the price in a table of scenarios.
            let input = schema.model.inputs.iter().find(|input| same_name(&input.name, name));
            let format = metric.map_or(input.and_then(|i| i.format), |m| m.format);
            columns.push(Column::Metric {
                name: metric.map_or(name.clone(), |m| m.name.clone()),
                label: metric.map_or(input.and_then(|i| i.label.clone()), |m| m.label.clone()),
                format,
                currency: format
                    .filter(|format| format.kind == Shown::Currency)
                    .and_then(|_| schema.model.currency.clone()),
                good: metric.and_then(|m| m.good),
            });
            compiler.size = 0;
            let (mut cell, _) = compiler.cell(x, &around).map_err(|p| p.on(name))?;
            // The metric's own last day: the first at which one of its tables ends.
            let mut own = std::mem::take(&mut compiler.leaves);
            let all = compiler.groups.len();
            leaves.iter_mut().chain(&mut own).for_each(|leaf| leaf.keep.resize(all, false));
            last_ends(&mut self.kept, schema, &mut own)?;
            let mut as_of = question.as_of;
            if as_of.is_none() && own.iter().any(moves) {
                let reaches = reaches(&mut self.kept, schema, &own, &compiler.groups)?;
                as_of = common_end(&own, &reaches).map(|(last, _)| last);
            }
            let mut places = Vec::new();
            for leaf in &mut own {
                leaf.as_of = as_of.filter(|_| moves(leaf));
                places.push(leaves.iter().position(|l| l == leaf).unwrap_or(leaves.len()));
                if places.last() == Some(&leaves.len()) {
                    leaves.push(leaf.clone());
                }
            }
            cell.move_leaves(&places);
            cells.push((name.clone(), cell));
        }
        // A share of the whole says nothing about which groups there are. The rows of its table do.
        let shown = compiler.shown;
        let is_shown = |leaf: &Leaf| leaf.keep[..shown].iter().all(|keep| *keep);
        for i in 0..leaves.len() {
            let table = leaves[i].table;
            let divided = |leaf: &Leaf| leaf.table == table && is_shown(leaf);
            if !leaves.iter().any(divided) {
                let leaf = Leaf {
                    what: Aggregate::Count,
                    table,
                    of: None,
                    part: None,
                    by: Vec::new(),
                    keep: (0..compiler.groups.len()).map(|i| i < shown).collect(),
                    conditions: around.conditions.clone(),
                    own: Vec::new(),
                    steps: Vec::new(),
                    reaching: None,
                    open: None,
                    as_of: None,
                };
                let reached = groups
                    .iter()
                    .chain(leaf.conditions.iter().flat_map(|c| &c.fields))
                    .all(|field| compiler.reach(table, *field).is_ok());
                if reached {
                    leaves.push(leaf);
                }
            }
        }
        let eaches = compiler.eaches;
        let groups = compiler.groups;
        units.resize(groups.len(), Cut::None);

        let mut asking = Asking::new(&mut self.kept, schema, groups, &units, &leaves)?;
        let mut rest = 0;
        if let Some((top, (_, left))) = &top
            && top.rest
            && *left > 0
        {
            let field = schema.canonical(schema.field(&top.field)?, &tables);
            let by_stage =
                |leaf: &Leaf| leaf.reaching.as_ref().is_some_and(|own| own.field == field);
            if leaves.iter().any(by_stage) {
                let message = "The rest of the stages has no number of its own. Take all stages, or leave the rest out.";
                return Err(Problem::new(Code::Unsupported, message).field(&top.field));
            }
        }
        if let Some((top, (kept, left))) = &top {
            let at = question
                .by
                .iter()
                .position(|g| same_name(&g.field().to_string(), &top.field.to_string()));
            let Some(dimension) = at.and_then(|at| asking.dimensions[at].as_mut()) else {
                return fail(
                    Code::Unsupported,
                    "A period cannot be part of a top five. Take a field of a table.",
                );
            };
            if matches!(dimension.codes.values.first(), Some(Value::Range(_))) {
                return fail(Code::Unsupported, "A range of numbers cannot be part of a top five.");
            }
            let size = dimension.size() as u32;
            let other = if top.rest && *left > 0 { size + 1 } else { NONE };
            let own = |code: u32, value: &Value| if kept.contains(value) { code } else { other };
            let mut renamed: Vec<u32> =
                (0..).zip(dimension.codes.values.iter()).map(|(i, v)| own(i, v)).collect();
            renamed.push(own(size, &Value::Blank));
            dimension.renamed = Some(Arc::new(renamed));
            rest = *left;
        }

        let mut found = Vec::with_capacity(leaves.len());
        for leaf in &leaves {
            found.push(asking.leaf(leaf, &units)?);
        }
        asking.answer(question, columns, &cells, &leaves, &found, &around, rest, (eaches, most))
    }

    /// Whether the numbers that somebody knows still come out.
    pub fn check(&mut self) -> Vec<Checked> {
        let checks = self.schema.model.checks.clone();
        checks
            .iter()
            .map(|check| {
                let mut run = || -> Result<(bool, Value)> {
                    let (known, places) = check.number()?;
                    let answer = self.ask(&Question {
                        metrics: vec![Asked::Own(crate::question::Own {
                            name: "check".into(),
                            is: check.is.to_string(),
                        })],
                        filters: check.filter.iter().cloned().map(Filter::Parts).collect(),
                        ..Question::default()
                    })?;
                    let found = answer.rows.first().and_then(|row| row.first()).cloned();
                    let found = found.unwrap_or(Value::Blank);
                    let holds = matches!(&found, Value::Number(n) if n.round(places) == known);
                    Ok((holds, found))
                };
                let (holds, found, problem) = match run() {
                    Ok((holds, found)) => (holds, found, None),
                    Err(problem) => (false, Value::Blank, Some(problem)),
                };
                Checked { check: check.to_string(), holds, found, problem }
            })
            .collect()
    }

    /// What a metric is made of, and what can divide it. For the menus, and for showing where a number is from.
    pub fn describe(&mut self, metric: &Metric) -> Described {
        self.prepare();
        let schema = &self.schema;
        let around = Around::default();
        // What is wrong with it shows below.
        let own = [(metric.name.clone(), metric.is.clone())];
        let tables = compile::tables(schema, &own).unwrap_or_default();
        let mut compiler = Compiler::new(schema, &[], &tables);
        compiler.inside.push(metric.name.clone());
        let problem = compiler.cell(&metric.is, &around).err().map(|p| p.on(&metric.name));
        let mut homes: Vec<usize> = Vec::new();
        for leaf in &compiler.leaves {
            if !homes.contains(&leaf.table) {
                homes.push(leaf.table);
            }
        }
        let mut fields = Vec::new();
        if problem.is_none() {
            let own = schema
                .tables
                .iter()
                .enumerate()
                .flat_map(|(t, table)| (0..table.columns.len()).map(move |c| Field::Own(t, c)));
            let parts = PARTS.iter().map(|(_, part)| Field::Calendar(*part));
            for field in own.chain(parts) {
                if homes.iter().all(|home| compiler.reach(*home, field).is_ok()) {
                    fields.push(schema.name(field).to_string());
                }
            }
        }
        if problem.is_none() && !schema.model.scenarios.is_empty() {
            let field = FieldName { table: INPUTS.into(), field: SCENARIO.into() };
            fields.push(field.to_string());
        }
        Described {
            name: metric.name.clone(),
            is: metric.is.to_string(),
            uses: compiler.used.clone(),
            inputs: compiler.moved_by.take(),
            tables: homes.iter().map(|t| schema.tables[*t].name.clone()).collect(),
            fields,
            problem,
        }
    }

    /// The value of an input that brings a metric to a goal, within what the input can be.
    pub fn seek(&mut self, ask: &Seek) -> Result<Sought> {
        self.prepare();
        ask.run(&self.schema.model.inputs.clone(), |question| self.ask(question))
    }

    /// The rows that a number was added up from.
    pub fn behind(&mut self, ask: &Behind) -> Result<Rows> {
        self.prepare();
        let (mut filters, mut inputs) = (ask.filters.clone(), ask.inputs.clone());
        settle(&self.schema.model.scenarios, &mut filters, &mut inputs)?;
        self.schema.move_inputs(&inputs)?;
        let own = Question { filters, as_of: ask.as_of, ..Question::default() };
        let filters = self.picked_by(&own)?;
        let schema = &self.schema;
        let metric = match &ask.metric {
            Some(Asked::Named(name)) => (name.clone(), Expr::Name(name.clone())),
            Some(Asked::Own(own)) => (own.name.clone(), crate::parse::expr(&own.is)?),
            None => return fail(Code::Unsupported, "Say which metric the rows are for."),
        };
        let tables = compile::tables(schema, std::slice::from_ref(&metric))?;
        let mut compiler = Compiler::new(schema, &[], &tables);
        let mut conditions = Vec::new();
        for filter in &filters {
            match filter {
                Filter::Text(text) => {
                    conditions.extend(compiler.conditions(&crate::parse::expr(text)?)?);
                }
                Filter::Parts(x) => conditions.extend(compiler.conditions(x)?),
                Filter::Picked(picked) => conditions.push(compiler.picked(picked)?),
            }
        }
        for (field, values) in &self.listed {
            conditions.push(compiler.condition(picked(schema.field(field)?, values.clone()).is));
        }
        let around = Around { conditions, ..Around::default() };
        let (cell, _) = compiler.cell(&metric.1, &around)?;
        let mut leaves = std::mem::take(&mut compiler.leaves);
        let all = compiler.groups.len();
        leaves.iter_mut().for_each(|leaf| leaf.keep.resize(all, false));
        last_ends(&mut self.kept, schema, &mut leaves)?;
        let reaches = reaches(&mut self.kept, schema, &leaves, &[])?;
        let as_of = ask.as_of.or(common_end(&leaves, &reaches).map(|(last, _)| last));
        if compiler.eaches > 0 {
            for leaf in &mut leaves {
                leaf.as_of = as_of.filter(|_| moves(leaf));
            }
            only_those(&mut self.kept, schema, &compiler, &cell, &mut leaves)?;
        }
        for leaf in &mut leaves {
            leaf.as_of = as_of;
            if let Some(Reaching { field: field @ Field::Own(t, c), picked }) = leaf.reaching.take()
                && !picked.is_empty()
            {
                let values = self.kept.codes(schema, t, (t, c), Cut::None)?.values.clone();
                leaf.conditions.push(got_as_far(schema, field, &picked, &values));
            }
        }
        let mut homes: Vec<usize> = Vec::new();
        for leaf in &leaves {
            if !homes.contains(&leaf.table) {
                homes.push(leaf.table);
            }
        }
        let table = match &ask.table {
            Some(name) => schema.table(name)?,
            None => match homes.first() {
                Some(table) => *table,
                None => return fail(Code::NoData, "This number does not come from any rows."),
            },
        };
        let mut counts = vec![false; schema.tables[table].rows];
        for leaf in leaves.iter().filter(|leaf| leaf.table == table) {
            let mut rows = vec![true; counts.len()];
            let ends_day = matches!(leaf.what, Aggregate::Last | Aggregate::First);
            let by_days = !leaf.steps.is_empty() || ends_day;
            let (many, conditions) = split(schema, table, &leaf.conditions)?;
            if !many.is_empty() {
                let view = self.kept.spread(schema, table, &many, &[])?;
                let mut own = vec![false; rows.len()];
                for row in self.kept.view(schema, view).iter().flat_map(|view| view.rows.iter()) {
                    own[*row as usize] = true;
                }
                rows = own;
            }
            for condition in &conditions {
                // Days that are moved are looked at below.
                if !by_days || !condition.is_span() || leaf.open.is_some() {
                    let mask = self.kept.mask(schema, table, condition)?;
                    rows.iter_mut().zip(&mask.rows).for_each(|(row, own)| *row &= own);
                }
            }
            if by_days || leaf.open.is_some() {
                let ends = self.kept.ends(schema, table)?;
                let Some((first, last)) = ends else { continue };
                let last = leaf.open.as_ref().and_then(|o| o.last).map_or(last, |d| d.max(last));
                let days = self.kept.days(schema, table)?;
                let calendar = &schema.model.calendar;
                let start = |day| calendar.start(calendar.start(day, Unit::Week), Unit::Year);
                let mut asking = Asking {
                    schema,
                    kept: &mut self.kept,
                    reaches: reaches.clone(),
                    groups: Vec::new(),
                    dimensions: Vec::new(),
                    ends,
                    all: Vec::new(),
                    from: start(first),
                    to: calendar.end(calendar.end(last, Unit::Week), Unit::Year),
                    grids: Vec::new(),
                    views: Vec::new(),
                };
                if leaf.open.is_some() {
                    let periods = asking.periods(Vec::new());
                    let day = asking.last_days(leaf, &periods, &[], first).ok();
                    let day = day.and_then(|days| days.first().map(|(_, _, day)| *day));
                    let lives = asking.lives(leaf)?;
                    for (row, (from, to)) in rows.iter_mut().zip(lives) {
                        *row &= day.is_some_and(|day| from <= day && day < to);
                    }
                    counts.iter_mut().zip(&rows).for_each(|(any, own)| *any |= own);
                    continue;
                }
                let mut runs = asking.runs_of(&leaf.conditions, None).pop().unwrap_or_default();
                if !leaf.steps.is_empty() {
                    let moved = asking.follow(leaf, &runs, None, first);
                    runs = moved
                        .map(|m| if m.short { Vec::new() } else { m.runs })
                        .unwrap_or_default();
                }
                for (row, day) in rows.iter_mut().zip(days.iter()) {
                    *row &= *day != NO_DAY && runs.iter().any(|(a, b)| a <= day && day < b);
                }
                if ends_day {
                    let filled = asking.filled_days(leaf, &[])?;
                    let mut ones: Map<Vec<u32>, Day> = Map::default();
                    for (key, days) in filled {
                        let mut inside =
                            days.into_iter().filter(|d| runs.iter().any(|(a, b)| a <= d && d < b));
                        let first = leaf.what == Aggregate::First;
                        if let Some(day) = if first { inside.next() } else { inside.next_back() } {
                            ones.insert(key, day);
                        }
                    }
                    let mut keys = Vec::new();
                    for field in &leaf.by {
                        if let Field::Own(t, c) = field {
                            keys.push(self.kept.codes(schema, table, (*t, *c), Cut::None)?);
                        }
                    }
                    for (i, row) in rows.iter_mut().enumerate() {
                        let one = |k: &Arc<Coded>| k.codes[i].min(k.values.len() as u32);
                        let key: Vec<u32> = keys.iter().map(one).collect();
                        *row &= ones.get(&key) == Some(&days[i]);
                    }
                }
            }
            counts.iter_mut().zip(&rows).for_each(|(any, own)| *any |= own);
        }
        let mut fields = Vec::new();
        if ask.fields.is_empty() {
            fields.extend((0..schema.tables[table].columns.len()).map(|c| Field::Own(table, c)));
        }
        for field in &ask.fields {
            fields.push(schema.field(field)?);
        }
        let mut columns = Vec::new();
        for field in &fields {
            compiler.one(table, *field)?;
            columns.push(self.kept.column(schema, table, &Row::Field(*field))?);
        }
        let all = counts.iter().enumerate().filter(|(_, counts)| **counts).map(|(i, _)| i);
        let limit = if ask.limit == 0 { 1000 } else { ask.limit };
        let rows = all
            .clone()
            .skip(ask.skip)
            .take(limit)
            .map(|i| columns.iter().map(|c| c.get(i)).collect())
            .collect();
        Ok(Rows {
            table: schema.tables[table].name.clone(),
            tables: homes.iter().map(|t| schema.tables[*t].name.clone()).collect(),
            fields: fields.iter().map(|f| schema.name(*f).to_string()).collect(),
            rows,
            count: all.count(),
        })
    }
}

impl<'a> Asking<'a> {
    fn new(
        kept: &'a mut Kept,
        schema: &'a Schema,
        groups: Vec<Field>,
        units: &[Cut],
        leaves: &[Leaf],
    ) -> Result<Asking<'a>> {
        let mut ends: Option<(Day, Day)> = None;
        for leaf in leaves.iter().filter(|leaf| leaf.needs_dates(&groups)) {
            if let Some((first, last)) = kept.ends(schema, leaf.table)? {
                let last =
                    leaf.open.as_ref().and_then(|open| open.last).map_or(last, |d| d.max(last));
                ends = Some(ends.map_or((first, last), |e| (e.0.min(first), e.1.max(last))));
            }
        }
        let reaches = reaches(kept, schema, leaves, &groups)?;
        let calendar = &schema.model.calendar;
        // Whole years, by both calendars, so that no period is cut off at the ends of the data.
        let (from, to) = ends.map_or((0, 0), |(first, last)| {
            let start = |day| calendar.start(calendar.start(day, Unit::Week), Unit::Year);
            (start(first), calendar.end(calendar.end(last, Unit::Week), Unit::Year))
        });
        if to - from > 400_000 {
            return fail(
                Code::NoData,
                "The dates of a table are more than a thousand years apart.",
            );
        }

        let mut dimensions = Vec::new();
        for (field, cut) in groups.iter().zip(units) {
            dimensions.push(match field {
                Field::Own(t, c) => {
                    let mut codes = kept.codes(schema, *t, (*t, *c), *cut)?;
                    if let (Some(own), Cut::None) = (schema.stages(*field), cut) {
                        // A stage where nobody stopped is one all the same.
                        let mut values = codes.values.to_vec();
                        for stage in own {
                            let stage = Value::Text(stage.as_str().into());
                            if !values.contains(&stage) {
                                values.push(stage);
                            }
                        }
                        codes = Arc::new(Coded { codes: Vec::new(), values: Arc::new(values) });
                    }
                    Some(Dimension { codes, renamed: None })
                }
                _ => None,
            });
        }
        let mut asking = Asking {
            schema,
            kept,
            reaches,
            groups,
            dimensions,
            ends,
            all: Vec::new(),
            from,
            to,
            grids: Vec::new(),
            views: Vec::new(),
        };
        asking.all = asking.periods(asking.parts(|_| true)).day;
        Ok(asking)
    }

    /// The groups of a leaf that are stretches of time.
    fn parts(&self, keep: impl Fn(usize) -> bool) -> Vec<Part> {
        let mut parts = Vec::new();
        for (i, field) in self.groups.iter().enumerate() {
            if let Field::Calendar(part) = field
                && part.unit().is_some()
                && keep(i)
            {
                parts.push(*part);
            }
        }
        parts
    }

    fn periods(&self, parts: Vec<Part>) -> Periods {
        let calendar = &self.schema.model.calendar;
        let mut seen: Map<Vec<Day>, u32> = Map::default();
        let mut day = Vec::new();
        let of_day = (self.from..self.to)
            .map(|d| {
                let key = parts.iter().map(|part| match part {
                    Part::MonthOfYear => calendar.month_of_year(d).0,
                    Part::QuarterOfYear => calendar.quarter_of_year(d),
                    part => calendar.start(d, part.unit().unwrap_or(Unit::Day)),
                });
                *seen.entry(key.collect()).or_insert_with(|| {
                    day.push(d);
                    day.len() as u32 - 1
                })
            })
            .collect();
        Periods { parts, of_day, day }
    }

    /// Which days the filters on the calendar let through.
    fn days_of(&self, condition: &Condition) -> Vec<bool> {
        let calendar = &self.schema.model.calendar;
        (self.from..self.to).map(|day| ops::truth(&on_day(condition, calendar, day))).collect()
    }

    /// The stretches of days of each period, or of everything.
    fn runs_of(&self, conditions: &[Arc<Condition>], periods: Option<&Periods>) -> Vec<Vec<Run>> {
        let masks: Vec<Vec<bool>> =
            conditions.iter().filter(|c| c.is_span()).map(|c| self.days_of(c)).collect();
        let mut runs: Vec<Vec<Run>> = vec![Vec::new(); periods.map_or(1, |p| p.day.len())];
        for i in 0..(self.to - self.from) as usize {
            if masks.iter().all(|mask| mask[i]) {
                let day = self.from + i as Day;
                let own = &mut runs[periods.map_or(0, |p| p.of_day[i] as usize)];
                match own.last_mut() {
                    Some(last) if last.1 == day => last.1 = day + 1,
                    _ => own.push((day, day + 1)),
                }
            }
        }
        runs
    }

    fn follow(
        &self,
        leaf: &Leaf,
        runs: &[Run],
        periods: Option<&Periods>,
        first: Day,
    ) -> std::result::Result<crate::times::Moved, Unworkable> {
        let calendar = &self.schema.model.calendar;
        let each = periods.and_then(|p| p.parts.iter().filter_map(|part| part.unit()).min());
        let times = Times {
            calendar,
            each,
            bounded: each.is_some() || leaf.on_days().iter().any(|c| c.is_span()),
            at_end: leaf.open.is_some(),
            as_of: leaf.as_of.unwrap_or(self.to),
            first,
        };
        let within = |i: usize, day| match &leaf.steps[i] {
            Step::Within(condition) => ops::truth(&on_day(condition, calendar, day)),
            _ => true,
        };
        times.follow(runs, &leaf.steps, &within, &|table| self.reaches.get(&table).map(|r| r.last))
    }

    /// Numbers for one of the question's groups that is no stretch of time, in the rows of a table.
    fn dimension(&mut self, grid: &mut Grid, table: usize, group: usize, cut: Cut) -> Result<()> {
        match (self.groups[group], &self.dimensions[group]) {
            (Field::Own(t, c), Some(dimension)) => {
                let size = dimension.size();
                let of_view = self.views.iter().find(|(view, _)| *view == table);
                let at = of_view.and_then(|(_, own)| own.iter().position(|own| *own == group));
                if let (Some(at), Some(view)) = (at, self.kept.view(self.schema, table)) {
                    let size = size + if dimension.renamed.is_some() { 2 } else { 1 };
                    grid.divide(view.codes[at].iter().copied(), size);
                    return Ok(());
                }
                let renamed = dimension.renamed.clone();
                let codes = self.kept.codes(self.schema, table, (t, c), cut)?;
                let own = codes.codes.iter().map(|code| (*code).min(size as u32));
                match renamed {
                    None => grid.divide(own, size + 1),
                    Some(renamed) => {
                        grid.divide(own.map(|code| renamed[code as usize]), size + 2);
                    }
                }
            }
            (Field::Calendar(part), _) => {
                let days = self.kept.days(self.schema, table)?;
                let calendar = &self.schema.model.calendar;
                let blank = steady(calendar, part) as u32;
                let codes: Vec<u32> =
                    (self.from..self.to).map(|day| steady_code(calendar, part, day)).collect();
                let one = |day: &Day| {
                    if *day == NO_DAY { blank } else { codes[(*day - self.from) as usize] }
                };
                grid.divide(days.iter().map(one), blank as usize + 1);
            }
            _ => {}
        }
        Ok(())
    }

    /// The table in which to add up a leaf. Where a row can be in many groups, that is a list in which it stands once for
    /// each. The conditions that made the list are done with.
    fn through(
        &mut self,
        table: usize,
        conditions: &[Arc<Condition>],
        steady: &[usize],
        units: &[Cut],
    ) -> Result<Option<(usize, Vec<Arc<Condition>>)>> {
        let (many, rest) = split(self.schema, table, conditions)?;
        let (mut own, mut groups) = (Vec::new(), Vec::new());
        for i in steady {
            if let (Field::Own(t, c), Some(dimension)) = (self.groups[*i], &self.dimensions[*i])
                && self.schema.is_many(table, self.groups[*i])?
            {
                own.push(*i);
                groups.push(Group {
                    field: (t, c),
                    cut: units[*i],
                    size: dimension.size() as u32,
                    renamed: dimension.renamed.clone(),
                });
            }
        }
        if many.is_empty() && own.is_empty() {
            return Ok(None);
        }
        let view = self.kept.spread(self.schema, table, &many, &groups)?;
        if !self.views.iter().any(|(known, _)| *known == view) {
            self.views.push((view, own));
        }
        Ok(Some((view, rest)))
    }

    /// Which groups share rows that count.
    fn twice(&self, table: usize, cells: &[u32]) -> Vec<usize> {
        let own = self.views.iter().find(|(view, _)| *view == table);
        let (Some((_, groups)), Some(view)) = (own, self.kept.view(self.schema, table)) else {
            return Vec::new();
        };
        let twice = crate::many::twice(&view.rows, &view.codes, |i| cells[i] != OUT);
        twice.into_iter().map(|at| groups[at]).collect()
    }

    /// Which groups divide a leaf and are no stretches of time.
    pub fn steady_groups(&self, keep: &[bool]) -> Vec<usize> {
        (0..self.groups.len())
            .filter(|i| keep.get(*i).is_some_and(|keep| *keep) && !self.is_stretch(*i))
            .collect()
    }

    /// Every stage with all who got at least that far. Each is a number of its own, so medians are right too.
    fn stages(&mut self, leaf: &Leaf, reaching: &Reaching, units: &[Cut]) -> Result<Found> {
        let schema = self.schema;
        let Field::Own(t, c) = reaching.field else { return Ok(Found::default()) };
        let group = (0..self.groups.len())
            .find(|i| leaf.keep[*i] && schema.canonical(self.groups[*i], &[]) == reaching.field);
        let mut own = Leaf { reaching: None, ..leaf.clone() };
        let Some((group, dimension)) =
            group.and_then(|group| Some((group, self.dimensions[group].as_ref()?)))
        else {
            if !reaching.picked.is_empty() {
                let values = self.kept.codes(schema, t, (t, c), Cut::None)?.values.clone();
                own.conditions.push(got_as_far(schema, reaching.field, &reaching.picked, &values));
            }
            return self.leaf(&own, units);
        };
        let (codes, renamed) = (dimension.codes.clone(), dimension.renamed.clone());
        own.keep[group] = false;
        // Its place among the groups that are no stretches of time.
        let steady = self.steady_groups(&leaf.keep);
        let place = steady.iter().position(|i| *i == group).unwrap_or(0);
        let listed = schema.stages(reaching.field).unwrap_or_default();
        let nothing = match leaf.what {
            Aggregate::Count | Aggregate::CountUnique => Value::Number(crate::number::Number::ZERO),
            _ => Value::Blank,
        };
        let mut found = Found::default();
        let mut heads: std::collections::HashSet<Vec<u32>> = std::collections::HashSet::new();
        let mut shown = Vec::new();
        for (code, value) in (0..).zip(codes.values.iter().chain([&Value::Blank])) {
            let to = renamed.as_ref().map_or(code, |renamed| renamed[code as usize]);
            if to == NONE || !holds(&reaching.picked, value) {
                continue;
            }
            let is_listed = stage_place(listed, value).is_some();
            let mut stage = own.clone();
            let condition = as_far_as(listed, reaching.field, std::slice::from_ref(value));
            stage.conditions.push(condition);
            let one = self.leaf(&stage, units)?;
            found.why = found.why.or(one.why);
            found.cut |= one.cut;
            found.short |= one.short;
            found.twice.extend(one.twice);
            found.unknown = one.unknown;
            found.period_of = one.period_of;
            for (mut key, value) in one.values {
                if is_listed {
                    heads.insert(key.clone());
                }
                key.insert(place, to);
                found.values.insert(key, value);
            }
            if is_listed {
                shown.push(to);
            }
        }
        for head in heads {
            for to in &shown {
                let mut key = head.clone();
                key.insert(place, *to);
                found.values.entry(key).or_insert_with(|| nothing.clone());
            }
        }
        Ok(found)
    }

    /// From when and until before when each row is open. One that is never open begins after it ends.
    fn lives(&mut self, leaf: &Leaf) -> Result<Vec<Run>> {
        let Some(open) = &leaf.open else { return Ok(Vec::new()) };
        let days = self.kept.days(self.schema, leaf.table)?;
        let column = self.kept.column(self.schema, leaf.table, &Row::Field(open.until))?;
        let ends = column.days().unwrap_or_default();
        let one = |(from, to): (&Day, &Day)| match (*from, *to) {
            (NO_DAY, _) => (Day::MAX, Day::MIN),
            (from, to) if is_no_end(to) => (from, Day::MAX),
            life => life,
        };
        Ok(days.iter().zip(&ends).map(one).collect())
    }

    /// The day at whose end something is open, for each period and each weekday or season that divides it.
    fn last_days(
        &self,
        leaf: &Leaf,
        periods: &Periods,
        timed: &[Part],
        first: Day,
    ) -> std::result::Result<Vec<(u32, Vec<u32>, Day)>, Unworkable> {
        let calendar = &self.schema.model.calendar;
        let own: Vec<&Arc<Condition>> = leaf.on_days().iter().filter(|c| !c.is_span()).collect();
        let mut out = Vec::new();
        for (period, runs) in (0..).zip(self.runs_of(leaf.on_days(), Some(periods))) {
            let moved = self.follow(leaf, &runs, Some(periods), first)?;
            let mut seen: Vec<Vec<u32>> = Vec::new();
            let days = moved.runs.iter().rev().flat_map(|(from, to)| (*from..*to).rev());
            for day in days.take_while(|day| *day >= first) {
                if !own.iter().all(|c| ops::truth(&on_day(c, calendar, day))) {
                    continue;
                }
                let codes: Vec<u32> =
                    timed.iter().map(|part| steady_code(calendar, *part, day)).collect();
                if !seen.contains(&codes) {
                    out.push((period, codes.clone(), day));
                    seen.push(codes);
                }
                if timed.is_empty() {
                    break;
                }
            }
        }
        Ok(out)
    }

    /// What has begun and not ended, at the end of each period.
    fn open(
        &mut self,
        leaf: &Leaf,
        units: &[Cut],
        periods: &Periods,
        found: &mut Found,
    ) -> Result<()> {
        let schema = self.schema;
        let table = leaf.table;
        let steady = self.steady_groups(&leaf.keep);
        let (timed, own): (Vec<usize>, Vec<usize>) =
            steady.iter().partition(|group| self.is_timed(**group));
        let lives = self.lives(leaf)?;
        let mut rows: Vec<bool> = lives.iter().map(|(from, to)| from < to).collect();
        for condition in &leaf.conditions {
            let mask = self.kept.mask(schema, table, condition)?;
            found.why = found.why.or(mask.bad);
            rows.iter_mut().zip(&mask.rows).for_each(|(row, own)| *row &= own);
        }
        let mut column = None;
        if let Some(of) = &leaf.of {
            let own = self.kept.column(schema, table, of)?;
            if leaf.what == Aggregate::Sum && !own.blank.is_empty() {
                rows.iter_mut().zip(&own.blank).for_each(|(row, blank)| *row &= !blank);
            }
            column = Some(own);
        }
        let mut grid = Grid::start(lives.len());
        grid.only(&rows);
        for group in &own {
            self.dimension(&mut grid, table, *group, units[*group])?;
        }
        found.twice = self.twice(table, &grid.cells);
        let Some((first, _)) = self.kept.ends(schema, table)? else { return Ok(()) };
        let part =
            |i: &usize| if let Field::Calendar(part) = self.groups[*i] { part } else { Part::Date };
        let parts: Vec<Part> = timed.iter().map(part).collect();
        let wanted = match self.last_days(leaf, periods, &parts, first) {
            Ok(wanted) => wanted,
            Err(why) => {
                // The groups are there all the same.
                found.why = Some(why);
                vec![(0, vec![0; parts.len()], self.to - 1)]
            }
        };
        let mut days: Vec<Day> = wanted.iter().map(|(_, _, day)| *day).collect();
        sort_days(&mut days);
        days.dedup();
        let mut at_day: Vec<Vec<(u32, Vec<u32>)>> = vec![Vec::new(); days.len()];
        for (period, codes, day) in wanted {
            at_day[days.partition_point(|d| *d < day)].push((period, codes));
        }
        let mut keep = |cell: u32, at: usize, value: &Value| {
            let codes = grid.codes(cell);
            for (period, of_day) in &at_day[at] {
                let (mut of_day, mut codes) = (of_day.iter(), codes.iter());
                let mut key: Vec<u32> = Vec::with_capacity(steady.len() + 1);
                for group in &steady {
                    let next = if timed.contains(group) { of_day.next() } else { codes.next() };
                    key.extend(next);
                }
                key.push(*period);
                found.values.insert(key, value.clone());
            }
        };

        // Counts and exact sums: what begins and what ends, added up along the days.
        let whole = match (leaf.what, column.as_deref()) {
            (Aggregate::Count, None) => Some((None, 0)),
            (Aggregate::Sum, Some(Col { data: Data::Exact(v, scale), bad, .. }))
                if bad.is_empty() =>
            {
                Some((Some(v), *scale))
            }
            _ => None,
        };
        let cells = grid.rows.len();
        if let Some((values, scale)) = whole {
            let wide = days.len() + 1;
            let place = |day: Day| days.partition_point(|d| *d < day);
            let lives: Vec<(u32, u32)> =
                lives.iter().map(|(from, to)| (place(*from) as u32, place(*to) as u32)).collect();
            let block = (MOST_AT_ONCE / wide).max(1);
            for start in (0..cells).step_by(block) {
                let size = block.min(cells - start) * wide;
                // The sum, how many are open, and how many have ever begun.
                let mut sums = vec![(0i128, 0i64, 0i64); size];
                for (i, (cell, (from, to))) in grid.cells.iter().zip(&lives).enumerate() {
                    let cell = (*cell as usize).wrapping_sub(start);
                    if cell >= block || (cell + 1) * wide > size {
                        continue;
                    }
                    let x = values.map_or(0, |v| i128::from(v[i]));
                    let one = &mut sums[cell * wide + *from as usize];
                    *one = (one.0 + x, one.1 + 1, one.2 + 1);
                    let one = &mut sums[cell * wide + *to as usize];
                    *one = (one.0 - x, one.1 - 1, one.2);
                }
                for (i, own) in sums.chunks(wide).enumerate() {
                    let mut so_far = (0i128, 0i64, 0i64);
                    for (at, (x, open, begun)) in own[..days.len()].iter().enumerate() {
                        so_far = (so_far.0 + x, so_far.1 + open, so_far.2 + begun);
                        let value = match so_far {
                            (_, _, 0) => continue,
                            (_, open, _) if values.is_none() => {
                                Value::Number(crate::number::Number::whole(open.into()))
                            }
                            (_, 0, _) => Value::Blank,
                            (sum, _, _) => Value::Number(crate::number::Number::exact(sum, scale)),
                        };
                        keep((start + i) as u32, at, &value);
                    }
                }
            }
            return Ok(());
        }
        // Anything else is worked out for one day after the other.
        for (at, day) in days.iter().enumerate() {
            let mut begun = vec![false; cells];
            let mut now = vec![OUT; lives.len()];
            for ((now, cell), (from, to)) in now.iter_mut().zip(&grid.cells).zip(&lives) {
                if *cell != OUT && from <= day {
                    begun[*cell as usize] = true;
                    if day < to {
                        *now = *cell;
                    }
                }
            }
            let Some(of) = &leaf.of else { continue };
            let added = self.add(leaf, of, &now, cells)?;
            for (cell, _) in (0..).zip(&begun).filter(|(_, begun)| **begun) {
                keep(cell, at, &added.value(&[cell]));
            }
        }
        Ok(())
    }

    fn leaf(&mut self, leaf: &Leaf, units: &[Cut]) -> Result<Found> {
        if let Some(reaching) = &leaf.reaching {
            return self.stages(leaf, reaching, units);
        }
        let schema = self.schema;
        let steady = self.steady_groups(&leaf.keep);
        let mut found = Found::default();
        let home = leaf;
        let mut listed = None;
        if let Some((table, conditions)) =
            self.through(home.table, &home.conditions, &steady, units)?
        {
            found.why = self.kept.view(schema, table).and_then(|view| view.bad);
            listed = Some(Leaf { table, conditions, ..home.clone() });
        }
        let leaf = listed.as_ref().unwrap_or(home);
        let table = leaf.table;
        let parts = self.parts(|i| leaf.keep[i]);
        let all_parts = self.parts(|_| true);
        let periods = self.periods(parts);
        if periods.parts != all_parts {
            let one = |day: &Day| periods.of_day[(*day - self.from) as usize];
            let mut of: Vec<u32> = self.all.iter().map(one).collect();
            // Rows without a date.
            of.push(if periods.parts.is_empty() { 0 } else { periods.day.len() as u32 });
            found.period_of = Some(of);
        }
        if leaf.open.is_some() {
            self.open(leaf, units, &periods, &mut found)?;
            return Ok(found);
        }
        let ends_day = matches!(leaf.what, Aggregate::Last | Aggregate::First);
        let by_days = !leaf.steps.is_empty() || ends_day;

        let mut conditions: Vec<&Arc<Condition>> = Vec::new();
        conditions.extend(leaf.conditions.iter().filter(|c| !by_days || !c.is_span()));
        for condition in &conditions {
            if let Some(why) = self.kept.mask(schema, table, condition)?.bad {
                found.why = Some(why);
            }
        }
        let key = format!(
            "{table} {steady:?} {:?} {by_days} {:?} {conditions:?}",
            periods.parts, leaf.by
        );
        let grid = match self.grids.iter().find(|(own, _)| *own == key) {
            Some((_, grid)) => grid.clone(),
            None => {
                let mut grid = Grid::start(self.kept.rows(schema, table));
                for condition in &conditions {
                    grid.only(&self.kept.mask(schema, table, condition)?.rows);
                }
                for group in &steady {
                    self.dimension(&mut grid, table, *group, units[*group])?;
                }
                if by_days {
                    self.divide_by(&mut grid, table, &leaf.by)?;
                }
                if by_days || !periods.parts.is_empty() {
                    let days = self.kept.days(schema, table)?;
                    let from = self.from;
                    if by_days {
                        let one =
                            |day: &Day| if *day == NO_DAY { OUT } else { (*day - from) as u32 };
                        grid.divide(days.iter().map(one), (self.to - from) as usize);
                    } else {
                        let blank = periods.day.len();
                        let one = |day: &Day| {
                            if *day == NO_DAY {
                                blank as u32
                            } else {
                                periods.of_day[(*day - from) as usize]
                            }
                        };
                        grid.divide(days.iter().map(one), blank + 1);
                    }
                }
                grid.count();
                let grid = Arc::new(grid);
                self.grids.push((key, grid.clone()));
                grid
            }
        };

        found.twice = self.twice(table, &grid.cells);
        let added = match &leaf.of {
            None => None,
            Some(of) => Some(self.add(leaf, of, &grid.cells, grid.rows.len())?),
        };
        let rows = |cells: &[u32]| {
            let n: u64 = cells.iter().map(|cell| u64::from(grid.rows[*cell as usize])).sum();
            Value::Number(crate::number::Number::whole(n.into()))
        };
        if !by_days {
            let timed = !periods.parts.is_empty();
            for cell in (0..grid.rows.len() as u32).filter(|cell| grid.rows[*cell as usize] > 0) {
                let mut key = grid.codes(cell);
                if !timed {
                    key.push(0);
                }
                let value = added.as_ref().map_or_else(|| rows(&[cell]), |a| a.value(&[cell]));
                found.values.insert(key, value);
            }
            return Ok(found);
        }

        // By day first. Then every period takes the days that it is for.
        let mut order: Vec<(Vec<u32>, u32)> = (0..grid.rows.len() as u32)
            .filter(|cell| grid.rows[*cell as usize] > 0)
            .map(|cell| (grid.codes(cell), cell))
            .collect();
        ops::put_in_order(&mut order, |a, b| a.0.cmp(&b.0));
        let cells: Vec<u32> = order.iter().map(|(_, cell)| *cell).collect();
        let mut added = added;
        if let Some(added) = &mut added {
            added.run_along(&cells);
        }
        let Some((first, _)) = self.kept.ends(schema, table)? else { return Ok(found) };
        let runs = self.runs_of(&leaf.conditions, Some(&periods));
        let mut wanted: Vec<Vec<Run>> = Vec::with_capacity(runs.len());
        for own in &runs {
            if leaf.steps.is_empty() {
                wanted.push(own.clone());
                continue;
            }
            match self.follow(leaf, own, Some(&periods), first) {
                Ok(moved) => {
                    found.short |= moved.short && !moved.runs.is_empty();
                    if moved.short {
                        found.unknown.push(wanted.len() as u32);
                    }
                    found.cut |= moved.cut;
                    wanted.push(if moved.short { Vec::new() } else { moved.runs });
                }
                Err(why) => {
                    // The groups are there all the same.
                    found.why = Some(why);
                    wanted.push(vec![(self.from, self.to)]);
                }
            }
        }
        let filled = if ends_day { Some(self.filled_days(home, &steady)?) } else { None };
        let groups = steady.len();
        // A weekday has a last day of its own. A shop has not.
        let timed: Vec<usize> = (0..groups).filter(|i| self.is_timed(steady[*i])).collect();
        let mut at = 0;
        while at < order.len() {
            let head = &order[at].0[..groups + leaf.by.len()];
            let end = at + order[at..].partition_point(|(codes, _)| codes[..head.len()] == *head);
            let day = |i: usize| self.from + order[i].0[head.len()] as Day;
            let place = |wanted: Day| {
                let (mut low, mut high) = (at, end);
                while low < high {
                    let middle = usize::midpoint(low, high);
                    if day(middle) < wanted { low = middle + 1 } else { high = middle }
                }
                low
            };
            for (period, runs) in wanted.iter().enumerate() {
                let mut stretches: Vec<(usize, usize)> = runs
                    .iter()
                    .map(|(from, to)| (place(*from), place(*to)))
                    .filter(|(from, to)| from < to)
                    .collect();
                if stretches.is_empty() {
                    continue;
                }
                if let Some(filled) = &filled {
                    // The one day that counts, whether or not this group has rows on it.
                    let own: Vec<u32> = timed
                        .iter()
                        .map(|i| head[*i])
                        .chain(head[groups..].iter().copied())
                        .collect();
                    let days = filled.get(&own).map_or(&[][..], |days| days);
                    let last = leaf.what == Aggregate::Last;
                    let inside = |(from, to): &Run| {
                        let days = &days[days.partition_point(|d| d < from)..];
                        let days = &days[..days.partition_point(|d| d < to)];
                        if last { days.last().copied() } else { days.first().copied() }
                    };
                    let each = runs.iter().filter_map(inside);
                    let one = if last { each.max() } else { each.min() };
                    stretches = one
                        .map(|day| (place(day), place(day + 1)))
                        .into_iter()
                        .filter(|(from, to)| from < to)
                        .collect();
                }
                let value = match &added {
                    Some(added) => added.stretches(&cells, &stretches),
                    None => {
                        let own: Vec<u32> = stretches
                            .iter()
                            .flat_map(|(from, to)| cells[*from..*to].iter().copied())
                            .collect();
                        rows(&own)
                    }
                };
                let mut key = head[..groups].to_vec();
                key.push(period as u32);
                let sum = found.values.entry(key).or_insert(Value::Blank);
                *sum = ops::two(crate::syntax::Op::Add, sum, &value);
            }
            at = end;
        }
        Ok(found)
    }

    fn add(&mut self, leaf: &Leaf, of: &Row, cells: &[u32], count: usize) -> Result<Added> {
        let column = self.kept.column(self.schema, leaf.table, of)?;
        let mut codes = None;
        if leaf.what == Aggregate::CountUnique {
            codes = Some(match of {
                Row::Field(Field::Own(t, c)) => {
                    self.kept.codes(self.schema, leaf.table, (*t, *c), Cut::None)?
                }
                _ => {
                    let own = column.codes();
                    Arc::new(Coded { codes: own.codes, values: Arc::new(own.values) })
                }
            });
        }
        let codes = codes.as_ref().map(|c| (&c.codes[..], c.values.len()));
        Ok(add_up(leaf.what, leaf.part, &column, codes, cells, count))
    }

    fn divide_by(&mut self, grid: &mut Grid, table: usize, by: &[Field]) -> Result<()> {
        for field in by {
            match field {
                Field::Own(t, c) => {
                    let codes = self.kept.codes(self.schema, table, (*t, *c), Cut::None)?;
                    let size = codes.values.len();
                    grid.divide(codes.codes.iter().map(|code| (*code).min(size as u32)), size + 1);
                }
                Field::Calendar(_) => {
                    return fail(Code::Unsupported, "The last day cannot be found for each date.");
                }
            }
        }
        Ok(())
    }

    fn is_timed(&self, group: usize) -> bool {
        matches!(self.groups[group], Field::Calendar(_))
    }

    /// The days on which there is something, for each of what `BY` names. Filters and groups that are not
    /// about time do not count here: the last day is the last day of the table, for every shop in it.
    fn filled_days(&mut self, leaf: &Leaf, steady: &[usize]) -> Result<Map<Vec<u32>, Vec<Day>>> {
        let schema = self.schema;
        let through = self.through(leaf.table, &leaf.own, &[], &[])?;
        let (table, own) = through.unwrap_or_else(|| (leaf.table, leaf.own.clone()));
        let mut grid = Grid::start(self.kept.rows(schema, table));
        let of_time = |c: &&Arc<Condition>| {
            !c.is_span()
                && !c.fields.is_empty()
                && c.fields.iter().all(|f| matches!(f, Field::Calendar(_)))
        };
        for condition in own.iter().chain(leaf.conditions.iter().filter(of_time)) {
            grid.only(&self.kept.mask(schema, table, condition)?.rows);
        }
        if let Some(of) = &leaf.of {
            let column = self.kept.column(schema, table, of)?;
            if !column.blank.is_empty() {
                let filled: Vec<bool> = column.blank.iter().map(|blank| !blank).collect();
                grid.only(&filled);
            }
        }
        for group in
            steady.iter().filter(|group| self.is_timed(**group)).copied().collect::<Vec<_>>()
        {
            self.dimension(&mut grid, table, group, Cut::None)?;
        }
        self.divide_by(&mut grid, table, &leaf.by)?;
        let days = self.kept.days(schema, table)?;
        let from = self.from;
        let one = |day: &Day| if *day == NO_DAY { OUT } else { (*day - from) as u32 };
        grid.divide(days.iter().map(one), (self.to - from) as usize);
        grid.count();
        let mut out: Map<Vec<u32>, Vec<Day>> = Map::default();
        for cell in (0..grid.rows.len() as u32).filter(|cell| grid.rows[*cell as usize] > 0) {
            let mut codes = grid.codes(cell);
            let day = from + codes.pop().unwrap_or(0) as Day;
            out.entry(codes).or_default().push(day);
        }
        out.values_mut().for_each(sort_days);
        Ok(out)
    }

    /// Up to which day a leaf counts, and how many of its days come after this one. `None` when none does, in all of the
    /// periods of the answer.
    fn goes_past(&self, leaf: &Leaf, until: Day) -> Option<(Day, Lacks)> {
        let reach = self.reaches.get(&leaf.table).filter(|_| adds_over_time(leaf))?;
        let calendar = &self.schema.model.calendar;
        let mut last = if reach.sure { reach.last } else { Day::MAX };
        // What is cut at a day still has all of the month that a row on its first day stands for.
        for step in &leaf.steps {
            let cut = match step {
                Step::UpTo(table) => self.reaches.get(table).map(|r| r.last),
                _ => leaf.as_of,
            };
            if let Some(cut) = cut {
                last = last.min(reach.each.map_or(cut, |unit| calendar.end(cut, unit) - 1));
            }
        }
        if self.from == self.to {
            // The question does not say which days, so it is about all of them.
            let whole = reach.last.max(until);
            let last = last.min(calendar.end(whole, Unit::Year) - 1);
            let lacks = Lacks { days: last - until, of: last - reach.first + 1 };
            return (last > until).then_some((last, lacks));
        }
        let periods = self.periods(self.parts(|i| leaf.keep[i]));
        let runs = self.runs_of(&leaf.conditions, Some(&periods));
        let mut past = None;
        for (from, to) in runs.iter().flatten() {
            let end = last.min(to - 1);
            if *from <= last.min(if reach.sure { last } else { reach.first }) && *to > reach.first {
                let (upto, lacks) = past.get_or_insert((end, Lacks { days: 0, of: 0 }));
                *upto = end.max(*upto);
                lacks.of += end - from.max(&reach.first) + 1;
                lacks.days += (end - until.max(from - 1)).max(0);
            }
        }
        past.filter(|(_, lacks)| lacks.days > 0)
    }

    /// Whether a leaf also counts for days before the one on which the last of the tables begins, in a period that has
    /// both. A few days without a row say nothing, except in a table with a row for each period.
    fn goes_before(&self, leaf: &Leaf, late: &Reach) -> bool {
        let moved = leaf.steps.iter().any(|step| matches!(step, Step::Back(_) | Step::Over(_)));
        let Some(reach) = self.reaches.get(&leaf.table).filter(|_| adds_over_time(leaf) && !moved)
        else {
            return false;
        };
        let few = if late.each.is_some() { 0 } else { 27 };
        let before = |from: Day| late.first - from.max(reach.first) > few;
        if self.from == self.to {
            return before(reach.first);
        }
        let periods = self.periods(self.parts(|i| leaf.keep[i]));
        let runs = self.runs_of(&leaf.conditions, Some(&periods));
        // Days that a filter leaves out in between are still of the same number.
        runs.iter().any(|own| {
            own.last().is_some_and(|(_, to)| *to > late.first)
                && own.iter().any(|(from, to)| *to > reach.first && before(*from))
        })
    }

    /// What to say about values that are none of the stages of their field.
    fn outside_stages(&self, field: Field) -> Option<String> {
        let Field::Own(t, c) = field else { return None };
        let listed = self.schema.stages(field)?;
        let codes = self.schema.tables[t].columns[c].2.codes();
        let mut others: Vec<String> = Vec::new();
        for value in &codes.values {
            if let (Value::Text(text), None) = (value, stage_place(listed, value)) {
                others.push(format!("“{text}”"));
            }
        }
        if codes.codes.contains(&NONE) {
            others.push("a blank".to_string());
        }
        let more = others.len().saturating_sub(3);
        others.truncate(3);
        if more > 0 {
            others.push(format!("{more} more"));
        }
        (!others.is_empty()).then(|| {
            format!(
                "{} also has {}, which the model does not name as stages. They count for themselves and for no stage.",
                self.schema.name(field),
                others.join(", ")
            )
        })
    }

    /// Ends long after the last beginning are planned ones, or a table that is not up to date.
    fn later_ends(&self, leaf: &Leaf) -> Option<String> {
        let last = leaf.open.as_ref()?.last?;
        let begun = self.reaches.get(&leaf.table)?.last;
        let cut = leaf.steps.iter().any(|step| matches!(step, Step::UpTo(_)));
        if cut || leaf.as_of.is_none_or(|as_of| as_of <= begun + 31) {
            return None;
        }
        let day = |day| self.schema.model.calendar.name(day, Unit::Day);
        let name = &self.schema.tables[leaf.table].name;
        Some(format!(
            "The last of {name} begins on {}, and some end up to {}. If those ends are only planned, count UP TO {}.",
            day(begun),
            day(last),
            crate::syntax::lone_name(name),
        ))
    }

    /// Adds the ranges between the lowest and the highest that have no rows, so that a gap shows as one.
    fn fill_ranges(
        &self,
        steady: &[usize],
        keys: &mut Vec<Vec<u32>>,
        seen: &mut std::collections::HashSet<Vec<u32>>,
    ) -> Result<()> {
        for (at, group) in steady.iter().enumerate() {
            let Some(dimension) = &self.dimensions[*group] else { continue };
            let is_range = |code: &u32| {
                matches!(dimension.codes.values.get(*code as usize), Some(Value::Range(_)))
            };
            let own = keys.iter().map(|key| key[at]).filter(is_range);
            let (Some(first), Some(last)) = (own.clone().min(), own.max()) else { continue };
            let count = (last - first) as usize + 1;
            if count > MOST_SHOWN {
                let message =
                    format!("These are {count} ranges. Make them wider, for at most {MOST_SHOWN}.");
                return fail(Code::Unsupported, message);
            }
            // What stands beside the ranges, once for each.
            let mut beside: std::collections::HashSet<Vec<u32>> = std::collections::HashSet::new();
            let mut added = Vec::new();
            for key in keys.iter() {
                let mut one = key.clone();
                one[at] = first;
                if !beside.insert(one.clone()) {
                    continue;
                }
                if beside.len() * count > MOST_ROWS {
                    // Too many for a chart, and in a table nobody looks for a gap.
                    added.clear();
                    break;
                }
                for code in first..=last {
                    one[at] = code;
                    added.push(one.clone());
                }
            }
            for key in added {
                if seen.insert(key.clone()) {
                    keys.push(key);
                }
            }
        }
        Ok(())
    }

    pub fn is_stretch(&self, group: usize) -> bool {
        matches!(self.groups[group], Field::Calendar(part) if part.unit().is_some())
    }

    /// The code of a row that has no value for a group that is no stretch of time.
    pub fn blank_of(&self, group: usize) -> u32 {
        match (self.groups[group], &self.dimensions[group]) {
            (Field::Calendar(part), _) => steady(&self.schema.model.calendar, part) as u32,
            (_, Some(dimension)) => dimension.size() as u32,
            _ => 0,
        }
    }

    /// The number that each period of all groups has among the periods of only some of them. The last is that of the
    /// rows without a date.
    pub fn numbers(&self, keep: &dyn Fn(usize) -> bool) -> Vec<u32> {
        let own = self.periods(self.parts(keep));
        let one = |day: &Day| own.of_day[(*day - self.from) as usize];
        let mut numbers: Vec<u32> = self.all.iter().map(one).collect();
        numbers.push(if own.parts.is_empty() { 0 } else { own.day.len() as u32 });
        numbers
    }

    /// The value of a group at a place, as an answer shows it.
    pub fn value_at(&self, group: usize, place: &Place, rest: usize) -> Value {
        let calendar = &self.schema.model.calendar;
        let code = place.codes[group];
        match (self.groups[group], &self.dimensions[group]) {
            (Field::Calendar(part), _) if self.is_stretch(group) => {
                let day = self.all.get(place.period as usize);
                day.map_or(Value::Blank, |day| part_shown(calendar, part, *day))
            }
            (Field::Calendar(Part::Weekday), _) if code == 7 => Value::Blank,
            // The first day of all was a Thursday.
            (Field::Calendar(Part::Weekday), _) => {
                part_shown(calendar, Part::Weekday, code as Day - 3)
            }
            (Field::Calendar(_), _) => {
                let season = calendar.seasons.get(code as usize);
                season.map_or(Value::Blank, |s| Value::Text(s.name.as_str().into()))
            }
            (_, Some(d)) if code as usize == d.size() + 1 => Value::Rest(rest),
            (_, Some(d)) => d.codes.values.get(code as usize).cloned().unwrap_or(Value::Blank),
            _ => Value::Blank,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn answer(
        &self,
        question: &Question,
        columns: Vec<Column>,
        cells: &[(String, Cell)],
        leaves: &[Leaf],
        found: &[Found],
        around: &Around,
        rest: usize,
        (eaches, most): (usize, usize),
    ) -> Result<Answer> {
        let calendar = &self.schema.model.calendar;
        let shown = around.keep.len();
        let steady = self.steady_groups(&around.keep);
        let periods = self.periods(self.parts(|i| i < shown));
        // Some period of all groups for each of the answer.
        let of_all = self.numbers(&|i| i < shown);
        let mut some = vec![0; periods.day.len() + 1];
        for (all, own) in of_all.iter().enumerate().rev() {
            some[*own as usize] = all as u32;
        }

        // Every group that some table has rows for.
        let mut keys: Vec<Vec<u32>> = Vec::new();
        let mut seen: std::collections::HashSet<Vec<u32>> = std::collections::HashSet::new();
        for (leaf, found) in leaves.iter().zip(found) {
            if !leaf.keep[..shown].iter().all(|keep| *keep) {
                continue;
            }
            if leaf.keep[shown..].iter().all(|keep| !*keep) {
                for key in found.values.keys() {
                    if seen.insert(key.clone()) {
                        keys.push(key.clone());
                    }
                }
                continue;
            }
            // Only the groups that show, which come first.
            let mut among: Vec<u32> = vec![0; of_all.len()];
            for (all, own) in of_all.iter().enumerate() {
                let leafs = found.period_of.as_ref().map_or(all as u32, |of| of[all]);
                among[leafs as usize] = *own;
            }
            for key in found.values.keys() {
                let mut own = key[..steady.len()].to_vec();
                own.push(key.last().map_or(0, |period| among[*period as usize]));
                if seen.insert(own.clone()) {
                    keys.push(own);
                }
            }
        }
        if shown == 0 {
            keys = vec![vec![0]];
        }
        if let (true, Some((first, last)), false) =
            (question.every_period, self.ends, periods.parts.is_empty())
        {
            let runs = self.runs_of(&around.conditions, Some(&periods));
            let mut heads: Vec<Vec<u32>> =
                keys.iter().map(|key| key[..steady.len()].to_vec()).collect();
            ops::put_in_order(&mut heads, Ord::cmp);
            heads.dedup();
            for (period, runs) in runs.iter().enumerate() {
                if runs.iter().any(|(from, to)| *from <= last && *to > first) {
                    for head in &heads {
                        let mut key = head.clone();
                        key.push(period as u32);
                        if seen.insert(key.clone()) {
                            keys.push(key);
                        }
                    }
                }
            }
        }

        self.fill_ranges(&steady, &mut keys, &mut seen)?;

        let own: Vec<&Cell> = cells.iter().map(|(_, cell)| cell).collect();
        let working = Working::new(self, leaves, found, &own, eaches);
        let mut rows: Vec<Vec<Value>> = Vec::with_capacity(keys.len());
        for key in &keys {
            let mut codes = vec![0; self.groups.len()];
            for (group, code) in steady.iter().zip(key) {
                codes[*group] = *code;
            }
            let place = Place { codes, period: some[key[steady.len()] as usize] };
            let mut row = Vec::with_capacity(columns.len());
            row.extend((0..shown).map(|group| self.value_at(group, &place, rest)));
            row.extend(cells.iter().map(|(_, cell)| working.value(cell, &place)));
            rows.push(row);
        }

        let mut order = Vec::new();
        for wanted in &question.order {
            let at = columns.iter().position(|column| match column {
                Column::Field { name, .. } | Column::Metric { name, .. } => {
                    same_name(name, &wanted.by)
                }
            });
            let Some(at) = at else {
                let message = format!(
                    "The rows cannot be put in order by {}, which is not in the question.",
                    wanted.by
                );
                return fail(Code::UnknownName, message);
            };
            order.push((at, wanted.down));
        }
        order.extend((0..shown).map(|at| (at, false)));
        let is_rest = |row: &[Value]| row[..shown].iter().any(|v| matches!(v, Value::Rest(_)));
        let listed: Vec<Option<&[String]>> =
            self.groups.iter().map(|group| self.schema.order(*group)).collect();
        // Stages are in their own order, and what is none of them comes after.
        let by_stage = |at: usize, a: &Value, b: &Value, down: bool| {
            let (Some(Some(stages)), Value::Text(_), Value::Text(_)) = (listed.get(at), a, b)
            else {
                return std::cmp::Ordering::Equal;
            };
            let place = |v: &Value| stage_place(stages, v).unwrap_or(u32::MAX);
            let own = place(a).cmp(&place(b));
            if down { own.reverse() } else { own }
        };
        ops::put_in_order(&mut rows, |a, b| {
            // Within a period, the rest comes after the others, however large it is.
            let first = order.first().map(|(at, _)| *at);
            let of_metric = first.is_some_and(|at| at >= shown);
            let rest =
                if of_metric { is_rest(a).cmp(&is_rest(b)) } else { std::cmp::Ordering::Equal };
            order.iter().fold(rest, |so_far, (at, down)| {
                so_far
                    .then_with(|| by_stage(*at, &a[*at], &b[*at], *down))
                    .then_with(|| ops::for_show(&a[*at], &b[*at], *down))
            })
        });
        let limit = question.limit.unwrap_or(most).min(most);
        let more = rows.len().saturating_sub(limit);
        rows.truncate(limit);

        let mut notes = Vec::new();
        let over_time: Vec<Leaf> = leaves.iter().filter(|l| adds_over_time(l)).cloned().collect();
        let even = common_end(&over_time, &self.reaches);
        let late = over_time
            .iter()
            .filter_map(|leaf| Some((leaf.table, self.reaches.get(&leaf.table)?)))
            .max_by_key(|(_, reach)| reach.first);
        for (name, cell) in cells {
            let own = |test: &dyn Fn(&Found) -> bool| {
                let mut any = false;
                cell.leaves(&mut |i| any |= test(&found[i]));
                any
            };
            let mut note = |code, message: &str, until| {
                let (metric, message) = (name.clone(), message.to_string());
                notes.push(Note { code, metric, message, until, lacks: None, field: None });
            };
            let mut as_of = None;
            cell.leaves(&mut |i| as_of = as_of.or(leaves[i].as_of));
            if own(&|found| found.cut) {
                note(
                    NoteCode::PartPeriod,
                    "The last period is not over, so it is compared with the same days of the earlier one.",
                    as_of,
                );
            }
            if own(&|found| found.short) {
                note(
                    NoteCode::ShortWindow,
                    "Where the data does not go back far enough, the number is left blank.",
                    None,
                );
            }
            // What runs on over the days stops where the first table ends, and leaves the days after it blank.
            if let Some(until) = as_of.filter(|_| question.as_of.is_none())
                && !own(&|found| found.cut)
            {
                let (mut stops, mut long) = (false, None);
                cell.leaves(&mut |i| {
                    let leaf = &leaves[i];
                    stops |= !leaf.steps.is_empty();
                    let free = Leaf { steps: Vec::new(), ..leaf.clone() };
                    let up_to = leaf.steps.iter().any(|step| matches!(step, Step::UpTo(_)));
                    if long.is_none() && !up_to && self.goes_past(&free, until).is_some() {
                        long = Some(leaf.table);
                    }
                });
                let ends = |table: &usize| self.reaches.get(table).is_some_and(|r| r.last == until);
                let mut short = None;
                cell.leaves(&mut |i| short = short.or(Some(leaves[i].table).filter(ends)));
                if let (true, Some(long), Some(short)) = (stops, long, short) {
                    let name = |table: usize| &self.schema.tables[table].name;
                    let message = format!(
                        "{} ends on {}, so this stops there. {} goes on after it.",
                        name(short),
                        calendar.name(until, Unit::Day),
                        name(long),
                    );
                    note(NoteCode::UnevenEnd, &message, Some(until));
                }
            }
            let mut outside = None;
            let mut later: Option<String> = None;
            cell.leaves(&mut |i| {
                outside = outside.or(leaves[i].reaching.as_ref().map(|own| own.field));
                later = later.take().or_else(|| self.later_ends(&leaves[i]));
            });
            if let Some(message) = outside.and_then(|field| self.outside_stages(field)) {
                note(NoteCode::OutsideStages, &message, None);
            }
            if let Some(message) = later {
                note(NoteCode::LaterEnds, &message, as_of);
            }
            if let Some((short, late)) = late {
                let mut long = None;
                cell.leaves(&mut |i| {
                    if long.is_none() && self.goes_before(&leaves[i], late) {
                        long = Some(leaves[i].table);
                    }
                });
                if let Some(long) = long {
                    let name = |table: usize| &self.schema.tables[table].name;
                    let message = format!(
                        "{} begins on {}, and {} also counts for the days before it.",
                        name(short),
                        calendar.name(late.first, Unit::Day),
                        name(long),
                    );
                    note(NoteCode::UnevenStart, &message, None);
                }
            }
            if let Some((until, short)) = even {
                let mut long = None;
                cell.leaves(&mut |i| {
                    if long.is_none() {
                        long =
                            self.goes_past(&leaves[i], until).map(|past| (leaves[i].table, past));
                    }
                });
                if let Some((long, (last, lacks))) = long {
                    let name = |table: usize| &self.schema.tables[table].name;
                    let message = format!(
                        "{} has numbers up to {}, and {} up to {}.",
                        name(short),
                        calendar.name(until, Unit::Day),
                        name(long),
                        calendar.name(last, Unit::Day),
                    );
                    note(NoteCode::UnevenEnd, &message, Some(until));
                    notes.last_mut().unwrap().lacks = Some(lacks);
                }
            }
            for (group, table, again) in shared(cell, leaves, found, shown) {
                let field = self.schema.name(self.groups[group]).to_string();
                let of = &self.schema.tables[table].name;
                let so = if again {
                    "so this counts those rows more than once"
                } else {
                    "so the parts do not add up to the whole"
                };
                let message = format!("Some rows of {of} count for more than one {field}, {so}.");
                notes.push(Note {
                    code: NoteCode::Overlap,
                    metric: name.clone(),
                    message,
                    until: None,
                    lacks: None,
                    field: Some(field),
                });
            }
        }
        Ok(Answer { columns, rows, total: None, more, notes })
    }
}

/// The conditions over a link from many to many, and the others.
type Split = (Vec<Arc<Condition>>, Vec<Arc<Condition>>);

fn split(schema: &Schema, table: usize, conditions: &[Arc<Condition>]) -> Result<Split> {
    let (mut many, mut rest) = (Vec::new(), Vec::new());
    for condition in conditions {
        let mut is_many = false;
        for field in &condition.fields {
            is_many |= schema.is_many(table, *field)?;
        }
        if is_many { &mut many } else { &mut rest }.push(condition.clone());
    }
    Ok((many, rest))
}

/// The groups whose parts of a number share rows, so that they do not add up to the whole: with the table of the rows,
/// and whether the number itself is a sum of such parts.
fn shared(
    cell: &Cell,
    leaves: &[Leaf],
    found: &[Found],
    shown: usize,
) -> Vec<(usize, usize, bool)> {
    let mut all: Vec<(usize, usize)> = Vec::new();
    cell.leaves(&mut |i| {
        for group in &found[i].twice {
            if !all.iter().any(|(own, _)| own == group) {
                all.push((*group, leaves[i].table));
            }
        }
    });
    let mut sums = Vec::new();
    cell.eaches(&mut |each| {
        if each.what == Aggregate::Sum {
            sums.extend(&each.by);
        }
    });
    let of = |(group, table): (usize, usize)| {
        let again = group >= shown;
        let counts = if again { sums.contains(&group) } else { cell.adds(leaves, group) };
        counts.then_some((group, table, again))
    };
    all.into_iter().filter_map(of).collect()
}

/// Whether a leaf takes from other days than those that somebody looks at.
fn moves(leaf: &Leaf) -> bool {
    !leaf.steps.is_empty() || leaf.open.is_some()
}

/// Leaves only the rows of those that a number counts, where it is worked out for each of something.
fn only_those(
    kept: &mut Kept,
    schema: &Schema,
    compiler: &Compiler,
    cell: &Cell,
    leaves: &mut [Leaf],
) -> Result<()> {
    let mut wanted: Vec<(Vec<usize>, Condition)> = Vec::new();
    let units = vec![Cut::None; compiler.groups.len()];
    let mut asking = Asking::new(kept, schema, compiler.groups.clone(), &units, leaves)?;
    let mut found = Vec::new();
    for leaf in leaves.iter() {
        found.push(asking.leaf(leaf, &units)?);
    }
    let working = Working::new(&asking, leaves, &found, &[cell], compiler.eaches);
    let all = Place { codes: vec![0; asking.groups.len()], period: 0 };
    let mut unknown = false;
    cell.eaches(&mut |each| {
        let mut own = Vec::new();
        each.leaves(&mut |i| own.push(i));
        let conditions = if each.only.is_empty() {
            each.by.iter().map(|group| filled(asking.groups[*group])).collect()
        } else {
            // Inside another one, who counts depends on whom one looks at.
            let outside = !each.scope.contains(&true);
            Vec::from_iter(working.condition(each, &all).filter(|_| outside))
        };
        unknown |= conditions.is_empty();
        wanted.extend(conditions.into_iter().map(|one| (own.clone(), one)));
    });
    if unknown {
        return fail(Code::Unsupported, "The rows behind this number cannot be listed.");
    }
    for (own, condition) in wanted {
        let condition = Arc::new(condition);
        for i in own {
            leaves[i].conditions.push(condition.clone());
        }
    }
    Ok(())
}

/// Whether a leaf adds something up over time. What there was on one day does not.
fn adds_over_time(leaf: &Leaf) -> bool {
    !matches!(leaf.what, Aggregate::Last | Aggregate::First) && leaf.open.is_none()
}

/// The place of a value among the stages of its field.
fn stage_place(stages: &[String], value: &Value) -> Option<u32> {
    let Value::Text(text) = value else { return None };
    stages.iter().position(|stage| **stage == **text).map(|i| i as u32)
}

/// Whether a value of the one field that these conditions are about is let through.
fn holds(conditions: &[Arc<Condition>], value: &Value) -> bool {
    let calendar = crate::calendar::Calendar::default();
    conditions.iter().all(|c| ops::truth(&work_out(&c.is, &calendar, &|_| value.clone())))
}

/// The rows that got as far as the first of these values. A value that is no stage stands only for itself.
fn as_far_as(stages: &[String], field: Field, values: &[Value]) -> Arc<Condition> {
    let first = values.iter().filter_map(|value| stage_place(stages, value)).min();
    let reached = first.map_or(&[][..], |first| &stages[first as usize..]);
    let others = values.iter().filter(|value| stage_place(stages, value).is_none()).cloned();
    let all = reached.iter().map(|stage| Value::Text(stage.as_str().into())).chain(others);
    let is = Row::In(Box::new(Row::Field(field)), all.collect());
    Arc::new(Condition { is, fields: vec![field] })
}

/// The same for the values that somebody picked, of those that the field has and those that are its stages.
fn got_as_far(
    schema: &Schema,
    field: Field,
    picked: &[Arc<Condition>],
    values: &[Value],
) -> Arc<Condition> {
    let stages = schema.stages(field).unwrap_or_default();
    let named = stages.iter().map(|stage| Value::Text(stage.as_str().into()));
    let all = values.iter().cloned().chain(named).chain([Value::Blank]);
    as_far_as(stages, field, &all.filter(|value| holds(picked, value)).collect::<Vec<_>>())
}

/// Nothing filled in, or the last year that a calendar has, which many programs write for “never”.
fn is_no_end(day: Day) -> bool {
    day == NO_DAY || crate::calendar::civil(day).0 >= 9999
}

/// Finds the last day on which something ended, where what is open is counted.
fn last_ends(kept: &mut Kept, schema: &Schema, leaves: &mut [Leaf]) -> Result<()> {
    for leaf in leaves {
        if let Some(open) = &mut leaf.open {
            let column = kept.column(schema, leaf.table, &Row::Field(open.until))?;
            let days = column.days().unwrap_or_default();
            open.last = days.into_iter().filter(|day| !is_no_end(*day)).max();
        }
    }
    Ok(())
}

/// Up to which day each table counts that the leaves take from, or are cut by. A table that is only looked up,
/// such as the shops, says nothing about time, unless the question asks for its dates.
fn reaches(
    kept: &mut Kept,
    schema: &Schema,
    leaves: &[Leaf],
    groups: &[Field],
) -> Result<Map<usize, Reach>> {
    let mut out = Map::default();
    for leaf in leaves {
        let looked_up = schema.ways.iter().any(|way| way.to == leaf.table && way.several.is_none());
        let own = (leaf.needs_dates(groups) || !looked_up).then_some(leaf.table);
        let cuts =
            leaf.steps.iter().filter_map(|s| if let Step::UpTo(t) = s { Some(*t) } else { None });
        for table in own.into_iter().chain(cuts) {
            if schema.dates[table].is_ok()
                && let Some(reach) = kept.reach(schema, table)?
            {
                out.insert(table, reach);
            }
        }
    }
    Ok(out)
}

/// The last day that all of these tables have, and the table that ends there.
fn common_end(leaves: &[Leaf], reaches: &Map<usize, Reach>) -> Option<(Day, usize)> {
    let own = leaves.iter().filter_map(|leaf| Some((leaf, reaches.get(&leaf.table)?)));
    // Of a table that is counted by what is open, the last thing that is known can be an end.
    let end = |leaf: &Leaf, reach: &Reach| {
        let open = leaves.iter().filter(|other| other.table == leaf.table);
        let last = open.filter_map(|other| other.open.as_ref()?.last).max();
        last.map_or(reach.last, |day| day.max(reach.last))
    };
    let ends = |sure: bool| {
        let own = own.clone().filter(move |(_, reach)| reach.sure == sure);
        own.map(|(leaf, reach)| (end(leaf, reach), leaf.table)).min()
    };
    ends(true).or(ends(false))
}

/// With the sort that there is for exact numbers, as each kind of its own would add to the page.
fn sort_days(days: &mut Vec<Day>) {
    let mut own: Vec<i64> = days.iter().map(|day| i64::from(*day)).collect();
    own.sort_unstable();
    days.clear();
    days.extend(own.into_iter().map(|day| day as Day));
}

/// The most rows that an answer has.
const MOST_ROWS: usize = 50_000;

/// How many sums over time are held at once.
const MOST_AT_ONCE: usize = 1 << 20;

fn steady_code(calendar: &crate::calendar::Calendar, part: Part, day: Day) -> u32 {
    if part == Part::Weekday {
        return crate::calendar::weekday(day) as u32;
    }
    let season = calendar.season(day);
    let own = season.and_then(|name| calendar.seasons.iter().position(|s| s.name == name));
    own.map_or(steady(calendar, part) as u32, |i| i as u32)
}

/// How many different values a part of the calendar has that is no stretch of time.
fn steady(calendar: &crate::calendar::Calendar, part: Part) -> usize {
    if part == Part::Weekday { 7 } else { calendar.seasons.len() }
}

fn on_day(condition: &Condition, calendar: &crate::calendar::Calendar, day: Day) -> Value {
    work_out(&condition.is, calendar, &|field| match field {
        Field::Calendar(part) => part_value(calendar, part, day),
        Field::Own(..) => Value::Blank,
    })
}

impl Cell {
    /// Whether the numbers of a group's values would add up to the whole, if none of them shared rows. Those of an average
    /// or of a rate never do.
    fn adds(&self, leaves: &[Leaf], group: usize) -> bool {
        let own = |x: &Cell| x.adds(leaves, group);
        let is_fixed = |x: &Cell| {
            let mut fixed = true;
            x.leaves(&mut |i| fixed &= !leaves[i].keep[group]);
            fixed
        };
        match self {
            Cell::Is(_) | Cell::Not(_) | Cell::In(..) => false,
            Cell::Leaf(i) => {
                leaves[*i].keep[group]
                    && matches!(
                        leaves[*i].what,
                        Aggregate::Sum | Aggregate::Count | Aggregate::Last | Aggregate::First
                    )
            }
            Cell::Minus(x) => own(x),
            Cell::Two(Op::Div, a, b) | Cell::Both(Op::Div, a, b) => own(a) && is_fixed(b),
            Cell::Two(Op::Mul, a, b) | Cell::Both(Op::Mul, a, b) => {
                own(a) && is_fixed(b) || own(b) && is_fixed(a)
            }
            Cell::Two(Op::Add | Op::Sub, a, b) | Cell::Both(_, a, b) => own(a) || own(b),
            Cell::Two(..) => false,
            Cell::Call(_, args) => args.iter().any(own),
            Cell::Each(each) => {
                matches!(each.what, Aggregate::Sum | Aggregate::Count)
                    && each.of.as_ref().is_none_or(|of| own(of) || each.what == Aggregate::Count)
            }
        }
    }

    pub fn leaves(&self, each: &mut dyn FnMut(usize)) {
        match self {
            Cell::Is(_) => {}
            Cell::Leaf(i) => each(*i),
            Cell::Minus(x) | Cell::Not(x) | Cell::In(x, _) => x.leaves(each),
            Cell::Two(_, a, b) | Cell::Both(_, a, b) => {
                a.leaves(each);
                b.leaves(each);
            }
            Cell::Call(_, args) => args.iter().for_each(|x| x.leaves(each)),
            Cell::Each(all) => all.leaves(each),
        }
    }
}
