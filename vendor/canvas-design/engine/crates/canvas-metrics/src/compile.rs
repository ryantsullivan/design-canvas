//! From formulas to what has to be added up. Every aggregate of a metric becomes a [`Leaf`]: one table, the
//! rows that count, and the changes to its time. The rest of the metric is worked out from the leaves for each
//! row of the answer, so an average or a share is right at every level.

use std::sync::Arc;

use crate::calendar::{Day, Unit, parse_day};
use crate::each::Each;
use crate::error::{Code, Problem, Result, fail};
use crate::json::numbers;
use crate::number::Number;
use crate::ops::{self, Sort, sort_call, sort_of, sort_two};
use crate::question::{Picked, Value};
use crate::ranges::is_within;
use crate::schema::{CALENDAR, Field, Part, Schema};
use crate::syntax::{Aggregate, Earlier, Expr, FieldName, Function, Op, Scope, Whole, Window};
use crate::table::same_name;

/// Something that is worked out for each row of a table.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Row {
    Is(Value),
    Field(Field),
    /// The first day of the period that has a date.
    Start(Box<Row>, Unit),
    /// The first day of the month on the wall.
    MonthOn(Box<Row>),
    Minus(Box<Row>),
    Not(Box<Row>),
    Two(Op, Box<Row>, Box<Row>),
    /// A sum or a difference that is blank when one side is.
    Both(Op, Box<Row>, Box<Row>),
    In(Box<Row>, Vec<Value>),
    /// The text is in lower case.
    Contains(Box<Row>, String),
    StartsWith(Box<Row>, String),
    Call(Function, Vec<Row>),
    /// An `IF` that is blank when nobody can say whether its condition holds.
    Choose(Vec<Row>),
}

impl Row {
    pub fn fields(&self, out: &mut Vec<Field>) {
        match self {
            Row::Is(_) => {}
            Row::Field(field) => {
                if !out.contains(field) {
                    out.push(*field);
                }
            }
            Row::Start(x, _)
            | Row::MonthOn(x)
            | Row::Minus(x)
            | Row::Not(x)
            | Row::In(x, _)
            | Row::Contains(x, _)
            | Row::StartsWith(x, _) => x.fields(out),
            Row::Two(_, a, b) | Row::Both(_, a, b) => {
                a.fields(out);
                b.fields(out);
            }
            Row::Call(_, args) | Row::Choose(args) => args.iter().for_each(|x| x.fields(out)),
        }
    }

    fn swap(&mut self, from: Field, to: Field) {
        match self {
            Row::Field(field) if *field == from => *field = to,
            Row::Is(_) | Row::Field(_) => {}
            Row::Start(x, _)
            | Row::MonthOn(x)
            | Row::Minus(x)
            | Row::Not(x)
            | Row::In(x, _)
            | Row::Contains(x, _)
            | Row::StartsWith(x, _) => x.swap(from, to),
            Row::Two(_, a, b) | Row::Both(_, a, b) => {
                a.swap(from, to);
                b.swap(from, to);
            }
            Row::Call(_, args) | Row::Choose(args) => {
                args.iter_mut().for_each(|x| x.swap(from, to));
            }
        }
    }
}

/// What a blank means when it is added to something.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Blank {
    /// It is written in the formula, so it is never blank.
    Never,
    /// An amount, such as a sum or a count. A blank is nothing, and changes nothing.
    Nothing,
    /// A rate, an average, or the smallest of something. A blank is no answer, and stays one.
    Unknown,
}

impl Blank {
    /// What the blank of an aggregate means.
    pub fn of(what: Aggregate) -> Blank {
        match what {
            Aggregate::Sum
            | Aggregate::Count
            | Aggregate::CountUnique
            | Aggregate::Last
            | Aggregate::First => Blank::Nothing,
            _ => Blank::Unknown,
        }
    }

    /// Whether a row counts for this aggregate only when all parts of a sum or a difference in it are there. In an
    /// average, counting a part that nobody filled in as 0 would be a guess.
    pub fn needs_both(what: Aggregate) -> bool {
        !matches!(what, Aggregate::Sum | Aggregate::Last | Aggregate::First)
    }

    pub fn two(op: Op, a: Blank, b: Blank) -> Blank {
        match (op, a, b) {
            (_, Blank::Never, Blank::Never) => Blank::Never,
            (Op::Mul, Blank::Nothing, _) | (Op::Mul, _, Blank::Nothing) => Blank::Nothing,
            (Op::Div, Blank::Nothing, Blank::Never) => Blank::Nothing,
            (Op::Add | Op::Sub, Blank::Nothing, Blank::Nothing) => Blank::Nothing,
            _ => Blank::Unknown,
        }
    }

    pub fn call(function: Function, args: &[Blank]) -> Blank {
        match (function, args) {
            (Function::IfBlank, [_, Blank::Never | Blank::Nothing]) => Blank::Nothing,
            (Function::If, [_, a, b]) if *a != Blank::Unknown && *b != Blank::Unknown => {
                Blank::Nothing
            }
            (Function::If, [_, a]) if *a != Blank::Unknown => Blank::Nothing,
            (Function::Round | Function::Abs, [x, ..]) => *x,
            _ => Blank::Unknown,
        }
    }

    /// Whether a sum of two such parts has no answer when one of them is blank.
    pub fn stays(op: Op, a: Blank, b: Blank) -> bool {
        matches!(op, Op::Add | Op::Sub) && Blank::two(op, a, b) == Blank::Unknown
    }
}

impl Row {
    fn when_blank(&self) -> Blank {
        match self {
            Row::Is(_) => Blank::Never,
            Row::Field(_) => Blank::Nothing,
            Row::Minus(x) => x.when_blank(),
            Row::Two(op, a, b) | Row::Both(op, a, b) => {
                Blank::two(*op, a.when_blank(), b.when_blank())
            }
            Row::Call(function, args) => {
                Blank::call(*function, &args.iter().map(Row::when_blank).collect::<Vec<_>>())
            }
            _ => Blank::Unknown,
        }
    }
}

impl Row {
    /// A sum or a difference inside it has no answer for a row where one side is blank.
    fn needs_both(&mut self) {
        match self {
            Row::Is(_) | Row::Field(_) => {}
            Row::Start(x, _)
            | Row::MonthOn(x)
            | Row::Minus(x)
            | Row::Not(x)
            | Row::In(x, _)
            | Row::Contains(x, _)
            | Row::StartsWith(x, _) => x.needs_both(),
            Row::Two(op, a, b) | Row::Both(op, a, b) => {
                a.needs_both();
                b.needs_both();
                if matches!(op, Op::Add | Op::Sub) {
                    *self = Row::Both(*op, a.clone(), b.clone());
                }
            }
            Row::Call(_, args) | Row::Choose(args) => args.iter_mut().for_each(Row::needs_both),
        }
    }
}

impl Row {
    /// For a field that is worked out from others: where one of them is blank, so is the field. A ticket that is not
    /// closed yet is in no band of days.
    pub fn careful(self) -> Row {
        let all = |x: Box<Row>| Box::new(x.careful());
        match self {
            Row::Is(_) | Row::Field(_) => self,
            Row::Start(x, unit) => Row::Start(all(x), unit),
            Row::MonthOn(x) => Row::MonthOn(all(x)),
            Row::Minus(x) => Row::Minus(all(x)),
            Row::Not(x) => Row::Both(Op::Eq, all(x), Box::new(Row::Is(Value::Bool(false)))),
            Row::In(x, items) => Row::In(all(x), items),
            Row::Contains(x, text) => Row::Contains(all(x), text),
            Row::StartsWith(x, text) => Row::StartsWith(all(x), text),
            Row::Two(op @ (Op::Eq | Op::Ne), a, b) => Row::Two(op, all(a), all(b)),
            Row::Two(op, a, b) | Row::Both(op, a, b) => Row::Both(op, all(a), all(b)),
            Row::Call(function, args) => {
                let args = args.into_iter().map(Row::careful).collect();
                if function == Function::If { Row::Choose(args) } else { Row::Call(function, args) }
            }
            Row::Choose(args) => Row::Choose(args),
        }
    }
}

/// One of the conditions that all have to hold.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Condition {
    pub is: Row,
    pub fields: Vec<Field>,
}

fn spans(field: &Field) -> bool {
    matches!(field, Field::Calendar(part) if part.unit().is_some())
}

impl Condition {
    /// It picks days, and an earlier time moves them.
    pub fn is_span(&self) -> bool {
        !self.fields.is_empty() && self.fields.iter().all(spans)
    }

    /// It picks days and something else at once, so its days cannot be moved.
    fn is_mixed(&self) -> bool {
        !self.is_span() && self.fields.iter().any(spans)
    }
}

/// A change to the days that a number is for.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Step {
    Back(Earlier),
    Over(Window),
    /// Up to the last day of a table.
    UpTo(usize),
    Within(Condition),
}

/// Each stage counts everyone who got at least that far.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Reaching {
    /// Under its one name.
    pub field: Field,
    /// Which stages somebody picked.
    pub picked: Vec<Arc<Condition>>,
}

/// Counts what has begun and not ended at the end of a period.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Open {
    pub until: Field,
    /// Which days somebody picked. The conditions inside are about the day on which something began.
    pub days: Vec<Arc<Condition>>,
    /// The last day on which something ended.
    pub last: Option<Day>,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Leaf {
    pub what: Aggregate,
    pub table: usize,
    /// Nothing for a count of rows.
    pub of: Option<Row>,
    pub part: Option<crate::number::Number>,
    pub by: Vec<Field>,
    /// Which groups of the question still divide it.
    pub keep: Vec<bool>,
    pub conditions: Vec<Arc<Condition>>,
    /// Those of the aggregate itself, which are among the ones above.
    pub own: Vec<Arc<Condition>>,
    pub steps: Vec<Step>,
    pub reaching: Option<Reaching>,
    pub open: Option<Open>,
    /// The last day that the metric has data for.
    pub as_of: Option<Day>,
}

impl Leaf {
    /// The conditions on the days that the number is for.
    pub fn on_days(&self) -> &[Arc<Condition>] {
        self.open.as_ref().map_or(&self.conditions, |open| &open.days)
    }

    pub fn needs_dates(&self, groups: &[Field]) -> bool {
        let kept = groups.iter().zip(&self.keep).filter(|(_, keep)| **keep);
        !self.steps.is_empty()
            || self.open.is_some()
            || matches!(self.what, Aggregate::Last | Aggregate::First)
            || kept.map(|(field, _)| field).any(|f| matches!(f, Field::Calendar(_)))
            || self
                .conditions
                .iter()
                .any(|c| c.fields.iter().any(|f| matches!(f, Field::Calendar(_))))
    }
}

/// What is worked out for each row of the answer.
#[derive(Clone, Debug)]
pub(crate) enum Cell {
    Is(Value),
    Leaf(usize),
    Minus(Box<Cell>),
    Not(Box<Cell>),
    Two(Op, Box<Cell>, Box<Cell>),
    /// A sum or a difference that is blank when one side is.
    Both(Op, Box<Cell>, Box<Cell>),
    In(Box<Cell>, Vec<Value>),
    Call(Function, Vec<Cell>),
    /// One number of what something is for each customer.
    Each(Box<Each>),
}

impl Cell {
    fn when_blank(&self, leaves: &[Leaf]) -> Blank {
        match self {
            Cell::Is(_) => Blank::Never,
            Cell::Leaf(i) => Blank::of(leaves[*i].what),
            Cell::Each(each) => Blank::of(each.what),
            Cell::Minus(x) => x.when_blank(leaves),
            Cell::Two(op, a, b) | Cell::Both(op, a, b) => {
                Blank::two(*op, a.when_blank(leaves), b.when_blank(leaves))
            }
            Cell::Call(function, args) => {
                let args: Vec<Blank> = args.iter().map(|x| x.when_blank(leaves)).collect();
                Blank::call(*function, &args)
            }
            _ => Blank::Unknown,
        }
    }

    pub fn value(&self, leaf: &dyn Fn(usize) -> Value, each: &dyn Fn(&Each) -> Value) -> Value {
        let own = |x: &Cell| x.value(leaf, each);
        match self {
            Cell::Is(value) => value.clone(),
            Cell::Leaf(i) => leaf(*i),
            Cell::Each(all) => each(all),
            Cell::Minus(x) => ops::minus(own(x)),
            Cell::Not(x) => ops::not(own(x)),
            Cell::Two(op, a, b) => ops::two(*op, &own(a), &own(b)),
            Cell::Both(op, a, b) => ops::both(*op, &own(a), &own(b)),
            Cell::In(x, items) => is_in(&own(x), items),
            Cell::Call(function, args) => ops::call(*function, args.len(), |i| own(&args[i])),
        }
    }

    /// All that are worked out for each of something, also inside each other.
    pub fn eaches(&self, each: &mut dyn FnMut(&Each)) {
        match self {
            Cell::Is(_) | Cell::Leaf(_) => {}
            Cell::Each(all) => {
                each(all);
                all.cells().for_each(|x| x.eaches(each));
            }
            Cell::Minus(x) | Cell::Not(x) | Cell::In(x, _) => x.eaches(each),
            Cell::Two(_, a, b) | Cell::Both(_, a, b) => {
                a.eaches(each);
                b.eaches(each);
            }
            Cell::Call(_, args) => args.iter().for_each(|x| x.eaches(each)),
        }
    }

    pub fn move_leaves(&mut self, to: &[usize]) {
        match self {
            Cell::Is(_) => {}
            Cell::Leaf(i) => *i = to[*i],
            Cell::Minus(x) | Cell::Not(x) | Cell::In(x, _) => x.move_leaves(to),
            Cell::Two(_, a, b) | Cell::Both(_, a, b) => {
                a.move_leaves(to);
                b.move_leaves(to);
            }
            Cell::Call(_, args) => args.iter_mut().for_each(|x| x.move_leaves(to)),
            Cell::Each(each) => {
                let cells = each.of.iter_mut().chain(&mut each.only);
                cells.for_each(|x| x.move_leaves(to));
                each.there.iter_mut().for_each(|i| *i = to[*i]);
            }
        }
    }
}

pub(crate) fn is_in(value: &Value, items: &[Value]) -> Value {
    match value {
        Value::Error(_) => value.clone(),
        value => Value::Bool(items.iter().any(|item| match (item, value) {
            (Value::Range(ends), Value::Number(n)) => is_within(ends, *n),
            _ => ops::same(value, item),
        })),
    }
}

/// What the question and the words around an aggregate say about it.
#[derive(Clone, Default)]
pub(crate) struct Around {
    pub keep: Vec<bool>,
    pub conditions: Vec<Arc<Condition>>,
    pub steps: Vec<Step>,
    pub reaching: Option<Reaching>,
    pub open: Option<Open>,
}

pub(crate) struct Compiler<'a> {
    pub schema: &'a Schema,
    /// The question's groups, under their one names. After them the fields that something is worked out for each of.
    pub groups: Vec<Field>,
    /// How many of those are the question's.
    pub shown: usize,
    /// How many times something is worked out for each of a field.
    pub eaches: usize,
    /// The tables that the metrics take from. Not known yet while they are being looked for.
    tables: Option<&'a [usize]>,
    pub leaves: Vec<Leaf>,
    /// The metrics that are being worked out, to notice one that is made of itself.
    pub inside: Vec<String>,
    /// The metrics that were used on the way.
    pub used: Vec<String>,
    /// The inputs that were used on the way. In a cell, as the parts of a row are read without a change.
    pub moved_by: std::cell::RefCell<Vec<String>>,
    /// For a field that the model works out. It is there before anybody moves an input.
    pub settled: bool,
    pub size: usize,
    depth: std::cell::Cell<usize>,
}

/// More than any metric needs, and a stop for metrics that double at every step.
const LARGEST: usize = 5_000;
/// How far parts and metrics can stand inside each other. A page has 1 MB of stack.
const DEEPEST: usize = 200;

/// The tables that metrics take from, by name or as formulas. Which dates are the calendar's depends on them.
pub(crate) fn tables(schema: &Schema, metrics: &[(String, Expr)]) -> Result<Vec<usize>> {
    let around = Around::default();
    let mut tables = Vec::new();
    for (name, x) in metrics {
        let mut compiler = Compiler { tables: None, ..Compiler::new(schema, &[], &[]) };
        compiler.cell(x, &around).map_err(|p| p.on(name))?;
        for leaf in compiler.leaves {
            if !tables.contains(&leaf.table) {
                tables.push(leaf.table);
            }
        }
    }
    Ok(tables)
}

type Sorted<T> = Result<(T, Option<Sort>)>;

impl<'a> Compiler<'a> {
    pub fn new(schema: &'a Schema, groups: &'a [Field], tables: &'a [usize]) -> Self {
        Compiler {
            schema,
            groups: groups.to_vec(),
            shown: groups.len(),
            eaches: 0,
            tables: Some(tables),
            leaves: Vec::new(),
            inside: Vec::new(),
            used: Vec::new(),
            moved_by: Default::default(),
            settled: false,
            size: 0,
            depth: Default::default(),
        }
    }

    fn canonical(&self, field: Field) -> Field {
        self.tables.map_or(field, |tables| self.schema.canonical(field, tables))
    }

    fn input(&self, name: &str) -> Result<Option<Value>> {
        let Some((name, value)) = self.schema.input(name) else { return Ok(None) };
        if self.settled {
            let message = format!(
                "{name} is an input, and a field of a table cannot move with one. Use it in a metric."
            );
            return fail(Code::Unsupported, message);
        }
        let mut used = self.moved_by.borrow_mut();
        if !used.iter().any(|own| own == name) {
            used.push(name.to_string());
        }
        Ok(Some(Value::Number(value)))
    }

    pub fn named(&mut self, name: &str, around: &Around) -> Sorted<Cell> {
        if let Some(value) = self.input(name)? {
            return Ok((Cell::Is(value), Some(Sort::Number)));
        }
        let Some(metric) = self.schema.metric(name) else {
            if self.schema.table(name).is_ok() {
                return fail(
                    Code::WrongType,
                    format!("{name} is a table. Say what to take of it, as in COUNT({name})."),
                );
            }
            return fail(Code::UnknownName, format!("There is no metric {name}."));
        };
        let own = metric.name.clone();
        if self.inside.contains(&own) {
            let way = format!("{} → {own}", self.inside.join(" → "));
            return Err(Problem::new(
                Code::Circular,
                format!("This metric is made of itself: {way}."),
            )
            .on(&own));
        }
        if !self.used.contains(&own) {
            self.used.push(own.clone());
        }
        self.inside.push(own.clone());
        let cell = self.cell(&metric.is, around).map_err(|p| p.on(&own));
        self.inside.pop();
        cell
    }

    fn deeper(&self) -> Result<()> {
        self.depth.set(self.depth.get() + 1);
        if self.depth.get() > DEEPEST {
            return fail(Code::Unsupported, "This metric has too many parts inside each other.");
        }
        Ok(())
    }

    /// Something that has one value for each row of the answer.
    pub fn cell(&mut self, x: &Expr, around: &Around) -> Sorted<Cell> {
        self.deeper()?;
        let cell = self.cell_of(x, around);
        self.depth.set(self.depth.get() - 1);
        cell
    }

    fn cell_of(&mut self, x: &Expr, around: &Around) -> Sorted<Cell> {
        self.size += 1;
        if self.size > LARGEST {
            return fail(Code::Unsupported, "This metric is made of too many parts.");
        }
        let is = |value: Value| {
            let sort = sort_of(&value);
            Ok((Cell::Is(value), sort))
        };
        match x {
            Expr::Number(n) => is(Value::Number(*n)),
            Expr::Text(text) => is(Value::Text(text.as_str().into())),
            Expr::Bool(yes) => is(Value::Bool(*yes)),
            Expr::Date(day) => is(Value::Date(*day)),
            Expr::Month(_) => {
                fail(Code::WrongType, "A month can only be compared with a date of a row.")
            }
            Expr::Name(name) => self.named(name, around),
            Expr::Field(field) => {
                self.schema.field(field)?;
                let message = format!(
                    "{field} has a value in every row. Say how to take them together, as in SUM({field})."
                );
                Err(Problem::new(Code::WrongType, message).field(field))
            }
            Expr::Aggregate { what, of, by, filter, .. } => {
                let ends = matches!(what, Aggregate::Last | Aggregate::First);
                let by_metric = filter.as_ref().is_some_and(|filter| self.has_metric(filter));
                let counts = *what == Aggregate::CountUnique && matches!(**of, Expr::Field(_));
                if !ends && (!by.is_empty() || by_metric && counts) {
                    return self.each(x, around);
                }
                self.leaf(x, around)
            }
            Expr::Minus(x) => {
                let (x, sort) = self.cell(x, around)?;
                need(sort, Sort::Number, "“-”")?;
                Ok((Cell::Minus(Box::new(x)), sort))
            }
            Expr::Not(x) => {
                let (x, sort) = self.cell(x, around)?;
                need(sort, Sort::Bool, "NOT")?;
                Ok((Cell::Not(Box::new(x)), sort))
            }
            Expr::Two(op, a, b) => {
                let (a, a_sort) = self.cell(a, around)?;
                let (b, b_sort) = self.cell(b, around)?;
                let sort = both(*op, a_sort, b_sort)?;
                let stays =
                    Blank::stays(*op, a.when_blank(&self.leaves), b.when_blank(&self.leaves));
                let (a, b) = (Box::new(a), Box::new(b));
                Ok((if stays { Cell::Both(*op, a, b) } else { Cell::Two(*op, a, b) }, sort))
            }
            Expr::Between(x, from, to) => self.cell(&between(x, from, to), around),
            Expr::IsBlank(x) => {
                let (x, _) = self.cell(x, around)?;
                Ok((Cell::In(Box::new(x), vec![Value::Blank]), Some(Sort::Bool)))
            }
            Expr::In(x, items) => {
                let (x, sort) = self.cell(x, around)?;
                let mut values = Vec::new();
                for item in items {
                    let (Cell::Is(value), own) = self.cell(item, around)? else {
                        return fail(Code::Syntax, "Only values can stand in a list.");
                    };
                    both(Op::Eq, sort, own)?;
                    values.push(value);
                }
                Ok((Cell::In(Box::new(x), values), Some(Sort::Bool)))
            }
            Expr::Contains(..) | Expr::StartsWith(..) => fail(
                Code::WrongType,
                "CONTAINS and STARTS WITH look into the texts of rows, after WHERE.",
            ),
            Expr::Call(function, args) => {
                crate::parse::check_call(*function, args)?;
                let mut cells = Vec::new();
                let mut sorts = Vec::new();
                for arg in args {
                    let (cell, sort) = self.cell(arg, around)?;
                    cells.push(cell);
                    sorts.push(sort);
                }
                Ok((Cell::Call(*function, cells), sort_call(*function, &sorts)?))
            }
            Expr::At(x, earlier) => {
                if let Earlier::Ago { n, .. } = earlier {
                    limits(*n)?;
                }
                let mut around = around.clone();
                fixed(&around)?;
                around.steps.push(Step::Back(*earlier));
                self.cell(x, &around)
            }
            Expr::Over(x, window) => {
                if let Window::Last { n, .. } = window {
                    limits(*n)?;
                }
                let mut around = around.clone();
                fixed(&around)?;
                around.steps.push(Step::Over(*window));
                self.cell(x, &around)
            }
            Expr::UpTo(x, table) => {
                let table = self.schema.table(table)?;
                self.schema.dates[table].clone()?;
                let mut around = around.clone();
                fixed(&around)?;
                around.steps.push(Step::UpTo(table));
                self.cell(x, &around)
            }
            Expr::Reaching(x, field) => {
                let around = self.reaching(around, field)?;
                self.cell(x, &around)
            }
            Expr::OpenUntil(x, field) => {
                let around = self.open(around, field)?;
                self.cell(x, &around)
            }
            Expr::Where(x, condition) => {
                let mut around = around.clone();
                for condition in self.conditions(condition)? {
                    around.add(condition);
                }
                self.cell(x, &around)
            }
            Expr::Of(x, whole) => {
                let around = self.widen(around, whole)?;
                self.cell(x, &around)
            }
            Expr::ShareOf(x, whole) => {
                let wide = self.widen(around, whole)?;
                let (part, sort) = self.cell(x, around)?;
                need(sort, Sort::Number, "SHARE OF")?;
                let (whole, _) = self.cell(x, &wide)?;
                Ok((Cell::Two(Op::Div, Box::new(part), Box::new(whole)), Some(Sort::Number)))
            }
            Expr::By(_, field) => only_a_filter(field),
        }
    }

    /// Whether something is worked out from many rows, and has no value for one.
    fn has_metric(&self, x: &Expr) -> bool {
        let own = |x: &Expr| self.has_metric(x);
        match x {
            Expr::Name(name) => self.schema.metric(name).is_some(),
            Expr::Number(_)
            | Expr::Text(_)
            | Expr::Bool(_)
            | Expr::Date(_)
            | Expr::Month(_)
            | Expr::Field(_) => false,
            Expr::Minus(x) | Expr::Not(x) | Expr::IsBlank(x) | Expr::In(x, _) => own(x),
            Expr::Two(_, a, b) | Expr::Contains(a, b) | Expr::StartsWith(a, b) => own(a) || own(b),
            Expr::Between(x, a, b) => own(x) || own(a) || own(b),
            Expr::Call(_, args) => args.iter().any(own),
            _ => true,
        }
    }

    /// The place of a field among the groups, for something that is worked out for each of its values.
    fn join(&mut self, field: Field, around: &mut Around) -> usize {
        let free =
            |i: &usize| self.groups[*i] == field && !around.keep.get(*i).is_some_and(|keep| *keep);
        let own = (self.shown..self.groups.len()).find(free);
        let at = own.unwrap_or_else(|| {
            self.groups.push(field);
            self.groups.len() - 1
        });
        if around.keep.len() <= at {
            around.keep.resize(at + 1, false);
        }
        around.keep[at] = true;
        at
    }

    /// The count of a table's rows, or of a field in them.
    fn rows(&mut self, of: &Expr, around: &Around) -> Result<usize> {
        let (of, by) = (Box::new(of.clone()), Vec::new());
        let rows = Expr::Aggregate { what: Aggregate::Count, of, part: None, by, filter: None };
        match self.leaf(&rows, around)? {
            (Cell::Leaf(i), _) => Ok(i),
            _ => fail(Code::Syntax, "This is no aggregate."),
        }
    }

    /// `AVERAGE(revenue BY Orders[Customer] WHERE orders > 1)`
    fn each(&mut self, x: &Expr, around: &Around) -> Sorted<Cell> {
        let Expr::Aggregate { what, of, part, by, filter } = x else {
            return fail(Code::Syntax, "This is no aggregate.");
        };
        let word = what.word();
        if around.reaching.is_some() {
            return fail(
                Code::Unsupported,
                "REACHING does not go with a metric for each of something.",
            );
        }
        let of_field = if let Expr::Field(field) = &**of { Some(field) } else { None };
        let counted = *what == Aggregate::CountUnique;
        if counted && (of_field.is_none() || !by.is_empty()) {
            let message = "COUNTUNIQUE takes the field itself, as in COUNTUNIQUE(Orders[Customer] WHERE orders > 1).";
            return fail(Code::Unsupported, message);
        }
        if let (Some(field), false) = (of_field, counted) {
            self.schema.field(field)?;
            let message = format!(
                "{word} with BY takes a metric. Say how to take the rows together first, as in {word}(SUM({field}) BY {}).",
                by[0]
            );
            return Err(Problem::new(Code::WrongType, message).field(field));
        }
        let mut inner = around.clone();
        let mut fields = Vec::new();
        for name in
            if counted { of_field.map(std::slice::from_ref).unwrap_or_default() } else { by }
        {
            // As a group of a question: a key stays what it is, with those that the other table does not have.
            let field = self.schema.field(name)?;
            let date = Field::Calendar(Part::Date);
            fields.push(if self.canonical(field) == date { date } else { field });
        }
        let year = |step: &Step| matches!(step, Step::Back(Earlier::Ago { unit: Unit::Year, .. }));
        if fields.iter().any(spans) && !around.steps.iter().all(year) {
            return fail(
                Code::Unsupported,
                format!(
                    "This takes one number for each period and then moves them all. Put AT, OVER or UP TO inside the brackets, as in {word}(revenue AT PREVIOUS PERIOD BY Calendar[Month])."
                ),
            );
        }
        let scope = inner.keep.clone();
        let mut places = Vec::new();
        for field in &fields {
            let at = self.join(*field, &mut inner);
            if !places.contains(&at) {
                places.push(at);
            }
        }
        // First the rows, then who of them counts.
        let mut only = Vec::new();
        let mut parts: Vec<&Expr> = filter.iter().map(|filter| &**filter).collect();
        while let Some(part) = parts.pop() {
            match part {
                Expr::Two(Op::And, a, b) => parts.extend([&**b, &**a]),
                part if self.has_metric(part) => only.push(part),
                part => {
                    for condition in self.conditions(part)? {
                        inner.add(condition);
                    }
                }
            }
        }
        let mut there = Vec::new();
        if counted {
            there.push(self.rows(of, &inner)?);
        }
        let (cell, sort) = if counted {
            (None, Some(Sort::Number))
        } else {
            let (cell, sort) = self.cell(of, &inner)?;
            match (what, sort) {
                (Aggregate::Count, Some(Sort::Bool)) => {
                    let message = format!(
                        "To count only some, say which after WHERE, as in COUNT(orders BY {} WHERE orders > 1).",
                        by[0]
                    );
                    return fail(Code::WrongType, message);
                }
                (Aggregate::Count, _) => (Some(cell), Some(Sort::Number)),
                (Aggregate::Min | Aggregate::Max, Some(Sort::Date | Sort::Time)) => {
                    (Some(cell), sort)
                }
                _ => {
                    need(sort, Sort::Number, word)?;
                    (Some(cell), sort)
                }
            }
        };
        let mut tests = Vec::new();
        for part in only {
            let (test, sort) = self.cell(part, &inner)?;
            need(sort, Sort::Bool, "WHERE")?;
            tests.push(test);
        }
        if !counted {
            let mut inside = Vec::new();
            cell.iter().chain(&tests).for_each(|cell| cell.leaves(&mut |i| inside.push(i)));
            if inside.is_empty() {
                return fail(Code::WrongType, format!("{word} with BY needs a metric before BY."));
            }
            // As in an answer: a share of the whole says nothing about who there is. The rows of its table do.
            let whole = |leaf: &Leaf| {
                let kept = |i: usize| leaf.keep.get(i).is_some_and(|keep| *keep);
                (0..inner.keep.len()).all(|i| !inner.keep[i] || kept(i))
            };
            there.extend(inside.iter().filter(|i| whole(&self.leaves[**i])));
            for i in inside {
                let table = self.leaves[i].table;
                if !there.iter().any(|i| self.leaves[*i].table == table) {
                    let name = Expr::Name(self.schema.tables[table].name.clone());
                    there.push(self.rows(&name, &inner)?);
                }
            }
        }
        self.eaches += 1;
        let each = Each {
            id: self.eaches - 1,
            what: if counted { Aggregate::Count } else { *what },
            part: *part,
            by: places,
            scope,
            of: cell,
            only: tests,
            there,
        };
        Ok((Cell::Each(Box::new(each)), sort))
    }

    fn reaching(&self, around: &Around, name: &FieldName) -> Result<Around> {
        let mut around = around.clone();
        let field = self.schema.field(name)?;
        need(Some(self.schema.sort(field)), Sort::Text, "REACHING")?;
        if self.schema.stages(field).is_none() {
            let message = format!(
                "The order of the stages is not known. The model needs a line such as stages {name} \"First\" > \"Second\"."
            );
            return Err(Problem::new(Code::Unsupported, message).field(name));
        }
        if around.reaching.is_some() {
            return fail(Code::Unsupported, "REACHING can stand only once around a number.");
        }
        let field = self.canonical(field);
        if self.groups.iter().filter(|group| self.canonical(**group) == field).count() > 1 {
            let message = format!("The question has {name} twice.");
            return Err(Problem::new(Code::Unsupported, message).field(name));
        }
        let mut picked = Vec::new();
        let mut conditions = Vec::new();
        for condition in around.conditions {
            let own = |f: &Field| self.canonical(*f) == field;
            if condition.fields.is_empty() || !condition.fields.iter().any(own) {
                conditions.push(condition);
            } else if condition.fields.iter().all(own) {
                picked.push(condition);
            } else {
                let message =
                    format!("A filter mixes {name} with another field. Make two filters of it.");
                return Err(Problem::new(Code::Unsupported, message).field(name));
            }
        }
        around.conditions = conditions;
        around.reaching = Some(Reaching { field, picked });
        Ok(around)
    }

    fn open(&self, around: &Around, name: &FieldName) -> Result<Around> {
        let mut around = around.clone();
        let until = self.schema.field(name)?;
        if !matches!(until, Field::Own(..))
            || !matches!(self.schema.sort(until), Sort::Date | Sort::Time)
        {
            let message = format!("OPEN UNTIL needs the date on which a row ends. {name} is none.");
            return Err(Problem::new(Code::WrongType, message).field(name));
        }
        if around.open.is_some() {
            return fail(Code::Unsupported, "OPEN UNTIL can stand only once around a number.");
        }
        fixed(&around)?;
        let timed = |c: &Arc<Condition>| {
            !c.fields.is_empty() && c.fields.iter().all(|f| matches!(f, Field::Calendar(_)))
        };
        let (days, rest) = around.conditions.into_iter().partition(timed);
        around.conditions = rest;
        around.open = Some(Open { until, days, last: None });
        Ok(around)
    }

    fn widen(&self, around: &Around, whole: &Whole) -> Result<Around> {
        let mut around = around.clone();
        let Whole::All(scopes) = whole else {
            around.keep.fill(false);
            return Ok(around);
        };
        let mut found = Vec::new();
        for scope in scopes {
            found.push(match scope {
                Scope::Field(field) => (None, Some(self.canonical(self.schema.field(field)?))),
                Scope::Table(name) if same_name(name, CALENDAR) => (None, None),
                Scope::Table(name) => (Some(self.schema.table(name)?), None),
            });
        }
        let covered = |field: &Field| {
            found.iter().any(|scope| match scope {
                (_, Some(one)) => self.canonical(*field) == *one,
                (Some(table), _) => {
                    (matches!(field, Field::Own(t, _) if t == table)
                        && !matches!(self.canonical(*field), Field::Calendar(_)))
                        || matches!(self.canonical(*field), Field::Own(t, _) if t == *table)
                }
                (None, None) => matches!(field, Field::Calendar(_)),
            })
        };
        for (keep, group) in around.keep.iter_mut().zip(&self.groups) {
            *keep &= !covered(group);
        }
        let stays = |condition: &Condition| -> Result<bool> {
            let count = condition.fields.iter().filter(|f| covered(f)).count();
            if count > 0 && count < condition.fields.len() {
                return fail(
                    Code::Unsupported,
                    "A filter mixes a field of OF ALL with another one. Make two filters of it.",
                );
            }
            Ok(count == 0)
        };
        let left = |all: Vec<Arc<Condition>>| -> Result<Vec<Arc<Condition>>> {
            let mut left = Vec::new();
            for condition in all {
                if stays(&condition)? {
                    left.push(condition);
                }
            }
            Ok(left)
        };
        around.conditions = left(around.conditions)?;
        if let Some(open) = &mut around.open {
            open.days = left(std::mem::take(&mut open.days))?;
        }
        if around.reaching.as_ref().is_some_and(|r| covered(&r.field)) {
            around.reaching = None;
        }
        let mut steps = Vec::new();
        for step in around.steps {
            let keep = match &step {
                Step::Within(condition) => stays(condition)?,
                _ => true,
            };
            if keep {
                steps.push(step);
            }
        }
        around.steps = steps;
        Ok(around)
    }

    fn leaf(&mut self, x: &Expr, around: &Around) -> Sorted<Cell> {
        let Expr::Aggregate { what, of, part, by, filter } = x else {
            return fail(Code::Syntax, "This is no aggregate.");
        };
        let word = what.word();
        let mut table = None;
        let mut row = None;
        let mut sort = Sort::Number;
        if let (Aggregate::Count, Expr::Name(name)) = (what, &**of) {
            let unknown = |p: Problem| p.code == Code::UnknownName;
            if self.schema.metric(name).is_some() && self.schema.table(name).is_err_and(unknown) {
                return fail(
                    Code::WrongType,
                    format!("{name} is a metric, and COUNT takes a table or a field."),
                );
            }
            table = Some(self.schema.table(name)?);
        } else {
            let (of, own) = self.row(of)?;
            if let Some(own) = own {
                match what {
                    Aggregate::Count | Aggregate::CountUnique => {}
                    Aggregate::Min | Aggregate::Max
                        if matches!(own, Sort::Date | Sort::Time | Sort::Number) =>
                    {
                        sort = own;
                    }
                    _ => own.need(Sort::Number, word)?,
                }
            }
            let mut fields = Vec::new();
            of.fields(&mut fields);
            let tables: Vec<usize> = fields
                .iter()
                .filter_map(|f| if let Field::Own(t, _) = f { Some(*t) } else { None })
                .collect();
            let mut several = None;
            for t in &tables {
                // The one whose rows each belong to one row of every other.
                let mut problem = None;
                for other in &tables {
                    problem = problem.or(self.schema.single(*t, *other).err());
                }
                match problem {
                    None => table = Some(*t),
                    Some(p) if p.code == Code::Several => several = Some(p),
                    Some(p) if p.code != Code::NoLink => return Err(p),
                    Some(_) => {}
                }
            }
            if tables.is_empty() {
                return fail(
                    Code::WrongType,
                    format!("{word} needs a field, as in {word}(Sales[Revenue])."),
                );
            }
            if table.is_none() {
                if let Some(problem) = several {
                    return Err(problem);
                }
                return fail(
                    Code::NoLink,
                    format!("The fields in {word} are of tables that no link brings together."),
                );
            }
            let mut of = of;
            if Blank::needs_both(*what) {
                of.needs_both();
            }
            row = Some(of);
        }
        let Some(table) = table else { return fail(Code::Syntax, "There is no table here.") };
        if around.open.is_some() && matches!(what, Aggregate::Last | Aggregate::First) {
            return fail(
                Code::Unsupported,
                format!(
                    "{word} and OPEN UNTIL both pick a day. Take one of them, as in SUM(…) OPEN UNTIL …."
                ),
            );
        }
        let mut around = around.clone();
        let mut own = Vec::new();
        if let Some(filter) = filter {
            for condition in self.conditions(filter)? {
                if condition.is_span() {
                    around.add(condition);
                } else {
                    own.push(condition.clone());
                    around.conditions.push(condition);
                }
            }
        }
        let mut fields = Vec::new();
        for field in by {
            let field = self.schema.field(field)?;
            self.one(table, field)?;
            fields.push(field);
        }
        let leaf = Leaf {
            what: *what,
            table,
            of: row,
            part: *part,
            by: fields,
            keep: around.keep,
            conditions: around.conditions,
            own,
            steps: around.steps,
            reaching: around.reaching,
            open: around.open,
            as_of: None,
        };
        if self.tables.is_none() {
            self.leaves.push(leaf);
            return Ok((Cell::Leaf(self.leaves.len() - 1), Some(sort)));
        }
        // Another metric looks this date up, so here it is no calendar that an earlier time could move.
        if !leaf.steps.is_empty()
            || leaf.open.is_some()
            || matches!(what, Aggregate::Last | Aggregate::First)
        {
            let kept = self.groups.iter().zip(&leaf.keep).filter(|(_, keep)| **keep);
            let mut fields = kept
                .map(|(f, _)| f)
                .chain(leaf.conditions.iter().chain(leaf.on_days()).flat_map(|c| &c.fields));
            if let Some(Field::Own(t, c)) = fields
                .find(|f| matches!(f, Field::Own(t, c) if self.schema.dates[table] == Ok((*t, *c))))
            {
                let field = self.schema.name(Field::Own(*t, *c));
                let message = format!(
                    "{field} is the calendar for {} and not for the other tables here. Use Calendar, or ask in two questions.",
                    self.schema.tables[table].name
                );
                return Err(Problem::new(Code::Unsupported, message).field(field));
            }
        }
        for (group, keep) in self.groups.iter().zip(&leaf.keep) {
            if *keep {
                self.reach(table, *group)?;
            }
        }
        for condition in &leaf.conditions {
            for field in &condition.fields {
                self.reach(table, *field)?;
            }
        }
        if leaf.needs_dates(&self.groups) {
            self.reach(table, Field::Calendar(Part::Date))?;
        }
        if let Some(open) = &leaf.open {
            self.one(table, open.until)?;
        }
        if let Some(reaching) = &leaf.reaching {
            self.one(table, reaching.field)?;
        }
        self.leaves.push(leaf);
        Ok((Cell::Leaf(self.leaves.len() - 1), Some(sort)))
    }

    /// Whether a row of a table has one value of a field, and not many.
    pub fn one(&self, table: usize, field: Field) -> Result<()> {
        self.reach(table, field)?;
        let Field::Own(to, _) = field else { return Ok(()) };
        self.schema.single(table, to).map(|_| ()).map_err(|p| p.field(self.schema.name(field)))
    }

    /// Whether a field can divide and filter a table.
    pub fn reach(&self, table: usize, field: Field) -> Result<()> {
        let to = match field {
            Field::Own(to, _) => to,
            Field::Calendar(_) => match &self.schema.dates[table] {
                Ok((to, _)) => *to,
                Err(problem) => return Err(problem.clone().field(self.schema.name(field))),
            },
        };
        self.schema.path(table, to).map(|_| ()).map_err(|p| p.field(self.schema.name(field)))
    }

    /// The parts of a condition that all have to hold.
    pub fn conditions(&self, x: &Expr) -> Result<Vec<Arc<Condition>>> {
        if let Expr::Two(Op::And, a, b) = x {
            self.deeper()?;
            let mut all = self.conditions(a)?;
            all.extend(self.conditions(b)?);
            self.depth.set(self.depth.get() - 1);
            return Ok(all);
        }
        if let Expr::Between(x, from, to) = x {
            return self.conditions(&between(x, from, to));
        }
        let (is, sort) = self.row(x)?;
        need(sort, Sort::Bool, "WHERE")?;
        Ok(vec![self.condition(is)])
    }

    pub fn condition(&self, mut is: Row) -> Arc<Condition> {
        let mut fields = Vec::new();
        is.fields(&mut fields);
        // A filter on the date that a table goes by is one on the calendar, so that it follows an earlier time.
        if let [one @ Field::Own(..)] = fields[..]
            && self.canonical(one) == Field::Calendar(Part::Date)
        {
            is.swap(one, Field::Calendar(Part::Date));
            fields = vec![Field::Calendar(Part::Date)];
        }
        Arc::new(Condition { is, fields })
    }

    /// Values that somebody picked, as an answer gave them.
    pub fn picked(&self, picked: &Picked) -> Result<Arc<Condition>> {
        let field = self.schema.field(&picked.field)?;
        let mut row = Row::Field(field);
        let mut sort = self.schema.sort(field);
        let mut unit = None;
        if let Some(each) = picked.each {
            if !matches!(sort, Sort::Date | Sort::Time) {
                return fail(Code::WrongType, format!("{} is no date.", picked.field));
            }
            row = Row::Start(Box::new(row), each);
            sort = Sort::Date;
            unit = Some(each);
        } else if let Field::Calendar(part) = field {
            unit = part.unit();
        }
        let calendar = &self.schema.model.calendar;
        let mut values = Vec::new();
        for value in &picked.is {
            use serde_json::Value as Json;
            let value = match value {
                Json::Object(map) => map.get("from").or(map.get("name")).unwrap_or(value),
                value => value,
            };
            let found = match (sort, value) {
                (_, Json::Null) => Some(Value::Blank),
                (Sort::Text, Json::String(text)) => Some(Value::Text(text.as_str().into())),
                (Sort::Bool, Json::Bool(yes)) => Some(Value::Bool(*yes)),
                (Sort::Number, Json::Number(n)) => {
                    n.as_f64().map(|x| Value::Number(Number::from_f64(x)))
                }
                (Sort::Number, Json::Object(range)) => {
                    numbers(range, ["least", "below"]).map(|ends| Value::Range(Arc::new(ends)))
                }
                (Sort::Number, Json::String(day)) if field == Field::Calendar(Part::Year) => {
                    parse_day(day)
                        .map(|d| Value::Number(Number::whole(calendar.year_number(d).into())))
                }
                (Sort::Date | Sort::Time, Json::String(day)) => day
                    .get(..10)
                    .and_then(parse_day)
                    .map(|d| Value::Date(unit.map_or(d, |unit| calendar.start(d, unit)))),
                _ => None,
            };
            let Some(found) = found else {
                // `Display` would bring a second way of writing JSON into the module of a page.
                let value = serde_json::to_string(value).unwrap_or_default();
                return Err(Problem::new(
                    Code::WrongType,
                    format!("{value} is no value of {}.", picked.field),
                )
                .field(&picked.field));
            };
            values.push(found);
        }
        Ok(self.condition(Row::In(Box::new(row), values)))
    }

    /// Something that has a value for each row of a table.
    pub fn row(&self, x: &Expr) -> Sorted<Row> {
        self.deeper()?;
        let row = self.row_of(x);
        self.depth.set(self.depth.get() - 1);
        row
    }

    fn row_of(&self, x: &Expr) -> Sorted<Row> {
        let is = |value: Value| {
            let sort = sort_of(&value);
            Ok((Row::Is(value), sort))
        };
        match x {
            Expr::Number(n) => is(Value::Number(*n)),
            Expr::Text(text) => is(Value::Text(text.as_str().into())),
            Expr::Bool(yes) => is(Value::Bool(*yes)),
            Expr::Date(day) => is(Value::Date(*day)),
            Expr::Month(_) => fail(Code::WrongType, "A month can only be compared with a date."),
            Expr::Field(field) => {
                let field = self.schema.field(field)?;
                Ok((Row::Field(field), Some(self.schema.sort(field))))
            }
            Expr::Minus(x) => {
                let (x, sort) = self.row(x)?;
                need(sort, Sort::Number, "“-”")?;
                Ok((Row::Minus(Box::new(x)), sort))
            }
            Expr::Not(x) => {
                let (x, sort) = self.row(x)?;
                need(sort, Sort::Bool, "NOT")?;
                Ok((Row::Not(Box::new(x)), sort))
            }
            Expr::Two(op, a, b) if op.compares() => self.compare(*op, a, b),
            Expr::Two(op, a, b) => {
                let (a, a_sort) = self.row(a)?;
                let (b, b_sort) = self.row(b)?;
                let sort = both(*op, a_sort, b_sort)?;
                let stays = Blank::stays(*op, a.when_blank(), b.when_blank());
                let (a, b) = (Box::new(a), Box::new(b));
                Ok((if stays { Row::Both(*op, a, b) } else { Row::Two(*op, a, b) }, sort))
            }
            Expr::Between(x, from, to) => self.row(&between(x, from, to)),
            Expr::IsBlank(x) => {
                let (x, _) = self.row(x)?;
                Ok((Row::In(Box::new(x), vec![Value::Blank]), Some(Sort::Bool)))
            }
            Expr::In(x, items) => {
                // Months need a comparison of their own.
                if items.iter().any(|item| matches!(item, Expr::Month(_))) {
                    let mut any: Option<Row> = None;
                    for item in items {
                        let (one, _) = self.compare(Op::Eq, x, item)?;
                        any = Some(match any {
                            Some(any) => Row::Two(Op::Or, Box::new(any), Box::new(one)),
                            None => one,
                        });
                    }
                    return Ok((any.unwrap_or(Row::Is(Value::Bool(false))), Some(Sort::Bool)));
                }
                let (row, _) = self.row(x)?;
                let mut values = Vec::new();
                for item in items {
                    let (Row::Two(_, _, item), _) = self.compare(Op::Eq, x, item)? else {
                        return fail(Code::Syntax, "Only values can stand in a list.");
                    };
                    let Row::Is(value) = *item else {
                        return fail(Code::Syntax, "Only values can stand in a list.");
                    };
                    values.push(value);
                }
                Ok((Row::In(Box::new(row), values), Some(Sort::Bool)))
            }
            Expr::Contains(inner, text) | Expr::StartsWith(inner, text) => {
                let contains = matches!(x, Expr::Contains(..));
                let (row, sort) = self.row(inner)?;
                need(sort, Sort::Text, if contains { "CONTAINS" } else { "STARTS WITH" })?;
                let Expr::Text(text) = &**text else {
                    return fail(Code::Syntax, "The text to look for stands in quotes.");
                };
                let (row, text) = (Box::new(row), text.to_lowercase());
                let found =
                    if contains { Row::Contains(row, text) } else { Row::StartsWith(row, text) };
                Ok((found, Some(Sort::Bool)))
            }
            Expr::Call(function, args) => {
                crate::parse::check_call(*function, args)?;
                let mut rows = Vec::new();
                let mut sorts = Vec::new();
                for arg in args {
                    let (row, sort) = self.row(arg)?;
                    rows.push(row);
                    sorts.push(sort);
                }
                Ok((Row::Call(*function, rows), sort_call(*function, &sorts)?))
            }
            Expr::Name(name) if self.schema.input(name).is_some() => {
                let value = self.input(name)?.unwrap_or(Value::Blank);
                Ok((Row::Is(value), Some(Sort::Number)))
            }
            Expr::Name(name) => {
                let message = if self.schema.metric(name).is_some() {
                    format!(
                        "{name} is a metric, and here a field of a row has to stand, such as Sales[Revenue]. For a metric of each customer say so, as in SUM(revenue BY Orders[Customer] WHERE {name} > 1)."
                    )
                } else {
                    format!("Which table is {name} in? Write it as in Sales[{name}].")
                };
                fail(Code::WrongType, message)
            }
            Expr::Aggregate { .. } => fail(
                Code::WrongType,
                "An aggregate cannot stand inside another one or after WHERE.",
            ),
            Expr::At(..)
            | Expr::Over(..)
            | Expr::UpTo(..)
            | Expr::Reaching(..)
            | Expr::OpenUntil(..)
            | Expr::Of(..)
            | Expr::ShareOf(..)
            | Expr::Where(..) => fail(
                Code::WrongType,
                "AT, OVER, OF and WHERE follow a metric, not the field of a row.",
            ),
            Expr::By(_, field) => only_a_filter(field),
        }
    }

    fn compare(&self, op: Op, a: &Expr, b: &Expr) -> Sorted<Row> {
        // The value goes to the right, so there is one way to look at it.
        let value = |x: &Expr| matches!(x, Expr::Date(_) | Expr::Month(_) | Expr::Text(_));
        if value(a) && !value(b) {
            let turned = match op {
                Op::Lt => Op::Gt,
                Op::Le => Op::Ge,
                Op::Gt => Op::Lt,
                Op::Ge => Op::Le,
                same => same,
            };
            return self.compare(turned, b, a);
        }
        let (mut a, a_sort) = self.row(a)?;
        let part = match a {
            Row::Field(Field::Calendar(part)) => Some(part),
            _ => None,
        };
        // Texts that are stages have an order of their own.
        if let (Row::Field(field), Expr::Text(text)) = (&a, b)
            && !matches!(op, Op::Eq | Op::Ne)
            && let Some(stages) = self.schema.stages(*field)
        {
            let Some(at) = stages.iter().position(|stage| stage == text) else {
                let name = self.schema.name(*field);
                let message =
                    format!("“{text}” is none of the stages of {name}: {}.", stages.join(", "));
                return Err(Problem::new(Code::UnknownName, message).field(name));
            };
            let found = match op {
                Op::Lt => &stages[..at],
                Op::Le => &stages[..=at],
                Op::Gt => &stages[at + 1..],
                _ => &stages[at..],
            };
            let values = found.iter().map(|stage| Value::Text(stage.as_str().into())).collect();
            return Ok((Row::In(Box::new(a), values), Some(Sort::Bool)));
        }
        let calendar = &self.schema.model.calendar;
        let (b, b_sort) = match b {
            Expr::Date(day) | Expr::Month(day)
                if matches!(part, Some(Part::Week | Part::Month | Part::Quarter)) =>
            {
                // A month of whole weeks begins some days before or after the first.
                let whole = matches!(b, Expr::Month(_)) && calendar.pattern.is_some();
                let day = if whole { day + 14 } else { *day };
                let unit = part.and_then(Part::unit).unwrap_or(Unit::Day);
                (Row::Is(Value::Date(calendar.start(day, unit))), Some(Sort::Date))
            }
            Expr::Month(day) if matches!(a_sort, Some(Sort::Date | Sort::Time)) => {
                a = Row::MonthOn(Box::new(a));
                (Row::Is(Value::Date(*day)), Some(Sort::Date))
            }
            b => self.row(b)?,
        };
        let sort = both(op, a_sort, b_sort)?;
        Ok((Row::Two(op, Box::new(a), Box::new(b)), sort))
    }
}

impl Around {
    /// Days are picked after what was said before has moved them.
    fn add(&mut self, condition: Arc<Condition>) {
        if condition.is_span() && !self.steps.is_empty() && self.open.is_none() {
            self.steps.push(Step::Within((*condition).clone()));
        } else {
            self.conditions.push(condition);
        }
    }
}

fn need(sort: Option<Sort>, wanted: Sort, where_: &str) -> Result<()> {
    sort.map_or(Ok(()), |sort| sort.need(wanted, where_))
}

fn both(op: Op, a: Option<Sort>, b: Option<Sort>) -> Result<Option<Sort>> {
    match (a, b) {
        (Some(a), Some(b)) => sort_two(op, a, b).map(Some),
        _ if op.compares() || matches!(op, Op::And | Op::Or) => Ok(Some(Sort::Bool)),
        _ => Ok(Some(Sort::Number)),
    }
}

fn between(x: &Expr, from: &Expr, to: &Expr) -> Expr {
    let side =
        |op, bound: &Expr| Box::new(Expr::Two(op, Box::new(x.clone()), Box::new(bound.clone())));
    Expr::Two(Op::And, side(Op::Ge, from), side(Op::Le, to))
}

fn only_a_filter<T>(field: &FieldName) -> Result<T> {
    let message = format!(
        "A condition with BY is a filter for a whole question. In a metric it stands in the brackets, as in SUM(revenue BY {field} WHERE orders > 1)."
    );
    fail(Code::Unsupported, message)
}

fn limits(n: i32) -> Result<()> {
    if (1..=10_000).contains(&n) {
        return Ok(());
    }
    fail(Code::Syntax, "A length of time goes from 1 to 10000.")
}

fn fixed(around: &Around) -> Result<()> {
    if around.open.is_some() {
        return fail(
            Code::Unsupported,
            "AT, OVER and UP TO stand behind OPEN UNTIL, as in COUNT(Tickets) OPEN UNTIL Tickets[Closed] AT LAST YEAR.",
        );
    }
    if around.conditions.iter().any(|c| c.is_mixed()) {
        return fail(
            Code::Unsupported,
            "A filter mixes a date with something else, so it cannot move to another time. Make two filters of it.",
        );
    }
    Ok(())
}
