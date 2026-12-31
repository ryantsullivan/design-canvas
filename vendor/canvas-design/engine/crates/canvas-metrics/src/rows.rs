//! What is worked out row by row, and kept: columns, conditions and the days of a table. A page asks many
//! questions with the same filters, so most of this is worked out once.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::calendar::{Calendar, Day, Unit, WEEKDAYS, civil, day_of, weekday};
use crate::compile::{Condition, Row, is_in};
use crate::error::Result;
use crate::many::{Group, Spread, spread};
use crate::number::{Number, ten};
use crate::ops;
use crate::question::{Unworkable, Value};
use crate::ranges::{self, Cut};
use crate::schema::{Field, Part, Schema};
use crate::syntax::Op;
use crate::table::{Col, Data, Map, NO_DAY, NONE};

/// Which rows count.
pub(crate) struct Mask {
    pub rows: Vec<bool>,
    /// A value that the condition reads is an error, so nobody knows whether its row counts.
    pub bad: Option<Unworkable>,
}

/// A number for each row, and the values that the numbers stand for.
pub(crate) struct Coded {
    /// A blank is `NONE`.
    pub codes: Vec<u32>,
    pub values: Arc<Vec<Value>>,
}

/// Up to which day a table counts.
#[derive(Clone, Copy, PartialEq)]
pub(crate) struct Reach {
    pub first: Day,
    /// The last day that it has, or the last of the period that its last row stands for.
    pub last: Day,
    /// When every row is dated on the first day of a period, each stands for all of it. Targets are written so.
    pub each: Option<Unit>,
    /// False with one day only, the first of a month: nobody can say if it stands for a day, a month or a year.
    pub sure: bool,
}

/// How much is kept. Each column of a million rows is a few megabytes.
const MOST_KEPT: usize = 48;
/// The rows of all views together.
const MOST_VIEWED: usize = 40_000_000;

/// The rows of a table that count, once for each group of another table that they are in. It is used as a table of its
/// own, and its number comes after those of the tables.
pub(crate) struct View {
    key: String,
    pub home: usize,
    pub rows: Arc<Vec<u32>>,
    /// The numbers of those groups.
    pub codes: Vec<Arc<Vec<u32>>>,
    pub bad: Option<Unworkable>,
}

#[derive(Default)]
pub(crate) struct Kept {
    views: Vec<Arc<View>>,
    ways: Map<(usize, usize), Arc<Vec<u32>>>,
    days: Map<usize, Arc<Vec<Day>>>,
    ends: Map<usize, Option<(Day, Day)>>,
    reach: Map<usize, Option<Reach>>,
    columns: HashMap<String, Arc<Col>>,
    masks: HashMap<String, Arc<Mask>>,
    codes: HashMap<(usize, usize, usize, Cut), Arc<Coded>>,
}

/// The value of a part of the calendar for a day, as conditions see it.
pub(crate) fn part_value(calendar: &Calendar, part: Part, day: Day) -> Value {
    if day == NO_DAY {
        return Value::Blank;
    }
    match part {
        Part::Date => Value::Date(day),
        Part::Week => Value::Date(calendar.start(day, Unit::Week)),
        Part::Month => Value::Date(calendar.start(day, Unit::Month)),
        Part::Quarter => Value::Date(calendar.start(day, Unit::Quarter)),
        Part::Year => Value::Number(Number::whole(calendar.year_number(day).into())),
        Part::MonthOfYear => Value::Text(calendar.month_of_year(day).1.into()),
        Part::QuarterOfYear => Value::Text(format!("Q{}", calendar.quarter_of_year(day)).into()),
        Part::Season => calendar.season(day).map_or(Value::Blank, |s| Value::Text(s.into())),
        Part::Weekday => Value::Text(WEEKDAYS[weekday(day) as usize].into()),
    }
}

/// The value that an answer shows for a part of the calendar.
pub(crate) fn part_shown(calendar: &Calendar, part: Part, day: Day) -> Value {
    match part {
        Part::Date => Value::Date(day),
        Part::MonthOfYear => {
            let (n, name) = calendar.month_of_year(day);
            Value::Step { n, name: name.into() }
        }
        Part::QuarterOfYear => {
            let n = calendar.quarter_of_year(day);
            Value::Step { n, name: format!("Q{n}").into() }
        }
        Part::Weekday => {
            let n = (weekday(day) - calendar.week_start).rem_euclid(7) + 1;
            Value::Step { n, name: WEEKDAYS[weekday(day) as usize].into() }
        }
        Part::Season => part_value(calendar, part, day),
        Part::Week | Part::Month | Part::Quarter | Part::Year => {
            period(calendar, day, part.unit().unwrap_or(Unit::Day))
        }
    }
}

pub(crate) fn period(calendar: &Calendar, day: Day, unit: Unit) -> Value {
    let from = calendar.start(day, unit);
    let to = calendar.end(day, unit) - 1;
    Value::Period { from, to, name: calendar.name(from, unit).into() }
}

pub(crate) fn work_out(row: &Row, calendar: &Calendar, field: &dyn Fn(Field) -> Value) -> Value {
    let go = |x: &Row| work_out(x, calendar, field);
    let day = |x: &Row| match go(x) {
        Value::Date(day) => Ok(day),
        Value::Time(t) => Ok(t.div_euclid(86_400) as Day),
        other => Err(other),
    };
    let text = |x: &Row, found: &dyn Fn(&str) -> bool| match go(x) {
        Value::Text(text) => Value::Bool(found(&text.to_lowercase())),
        Value::Error(why) => Value::Error(why),
        _ => Value::Bool(false),
    };
    match row {
        Row::Is(value) => value.clone(),
        Row::Field(f) => field(*f),
        Row::Start(x, unit) => {
            day(x).map_or_else(|v| v, |day| Value::Date(calendar.start(day, *unit)))
        }
        Row::MonthOn(x) => day(x).map_or_else(
            |v| v,
            |day| {
                let (y, m, _) = civil(day);
                Value::Date(day_of(y, m, 1))
            },
        ),
        Row::Minus(x) => ops::minus(go(x)),
        Row::Not(x) => ops::not(go(x)),
        Row::Two(op, a, b) => ops::two(*op, &go(a), &go(b)),
        Row::Both(op, a, b) => ops::both(*op, &go(a), &go(b)),
        Row::In(x, items) => is_in(&go(x), items),
        Row::Contains(x, part) => text(x, &|t| t.contains(part.as_str())),
        Row::StartsWith(x, part) => text(x, &|t| t.starts_with(part.as_str())),
        Row::Call(function, args) => ops::call(*function, args.len(), |i| go(&args[i])),
        Row::Choose(args) => match go(&args[0]) {
            Value::Bool(true) => go(&args[1]),
            Value::Bool(false) => args.get(2).map_or(Value::Blank, go),
            other => other,
        },
    }
}

impl Kept {
    /// The rows of a table with these filters, once for each group that they are in.
    pub fn spread(
        &mut self,
        s: &Schema,
        home: usize,
        conditions: &[Arc<Condition>],
        groups: &[Group],
    ) -> Result<usize> {
        let key = format!("{home} {conditions:?} {groups:?}");
        let mut at = self.views.iter().position(|view| view.key == key);
        if at.is_none() {
            let Spread { rows, codes, bad } = spread(self, s, home, conditions, groups)?;
            let codes = codes.into_iter().map(Arc::new).collect();
            self.views.push(Arc::new(View { key, home, rows: Arc::new(rows), codes, bad }));
            at = Some(self.views.len() - 1);
        }
        Ok(s.tables.len() + at.unwrap_or(0))
    }

    pub fn view(&self, s: &Schema, table: usize) -> Option<&Arc<View>> {
        self.views.get(table.checked_sub(s.tables.len())?)
    }

    /// Forgets everything when there is too much of it. The numbers of the views are in all else that is kept.
    pub fn tidy(&mut self) {
        let size: usize = self.views.iter().map(|view| view.rows.len()).sum();
        if self.views.len() > MOST_KEPT || size > MOST_VIEWED {
            *self = Kept::default();
        }
    }

    fn home(&self, s: &Schema, table: usize) -> usize {
        self.view(s, table).map_or(table, |view| view.home)
    }

    pub fn rows(&self, s: &Schema, table: usize) -> usize {
        self.view(s, table).map_or_else(|| s.tables[table].rows, |view| view.rows.len())
    }

    /// For each row of a table the row of another that it belongs to.
    fn way(&mut self, s: &Schema, from: usize, to: usize) -> Result<Arc<Vec<u32>>> {
        if let Some(way) = self.ways.get(&(from, to)) {
            return Ok(way.clone());
        }
        if let Some(view) = self.view(s, from).cloned() {
            let mut rows = view.rows.clone();
            if view.home != to {
                let next = self.way(s, view.home, to)?;
                rows = Arc::new(rows.iter().map(|row| next[*row as usize]).collect());
            }
            self.ways.insert((from, to), rows.clone());
            return Ok(rows);
        }
        let mut rows: Option<Arc<Vec<u32>>> = None;
        for step in s.single(from, to)? {
            let next = &s.ways[step].rows;
            rows = Some(match rows {
                None => next.clone(),
                Some(rows) => {
                    let on = |row: &u32| next.get(*row as usize).copied().unwrap_or(NONE);
                    Arc::new(rows.iter().map(on).collect())
                }
            });
        }
        let rows = rows.unwrap_or_else(|| Arc::new((0..s.tables[from].rows as u32).collect()));
        self.ways.insert((from, to), rows.clone());
        Ok(rows)
    }

    /// The day of each row, by the date that its table goes by.
    pub fn days(&mut self, s: &Schema, table: usize) -> Result<Arc<Vec<Day>>> {
        if let Some(days) = self.days.get(&table) {
            return Ok(days.clone());
        }
        let (to, column) = s.dates[self.home(s, table)].clone()?;
        let own = s.tables[to].columns[column].2.days().unwrap_or_default();
        let days = if to == table {
            own
        } else {
            let way = self.way(s, table, to)?;
            way.iter().map(|row| own.get(*row as usize).copied().unwrap_or(NO_DAY)).collect()
        };
        let days = Arc::new(days);
        self.days.insert(table, days.clone());
        Ok(days)
    }

    /// The first and the last day of a table that has any.
    pub fn ends(&mut self, s: &Schema, table: usize) -> Result<Option<(Day, Day)>> {
        let table = self.home(s, table);
        if let Some(ends) = self.ends.get(&table) {
            return Ok(*ends);
        }
        let days = self.days(s, table)?;
        let mut ends = (Day::MAX, Day::MIN);
        for day in days.iter().filter(|day| **day != NO_DAY) {
            ends = (ends.0.min(*day), ends.1.max(*day));
        }
        let ends = (ends.0 <= ends.1).then_some(ends);
        self.ends.insert(table, ends);
        Ok(ends)
    }

    pub fn reach(&mut self, s: &Schema, table: usize) -> Result<Option<Reach>> {
        if let Some(reach) = self.reach.get(&table) {
            return Ok(*reach);
        }
        let Some((first, last)) = self.ends(s, table)? else { return Ok(None) };
        let days = self.days(s, table)?;
        let calendar = &s.model.calendar;
        let starts = |unit: Unit| {
            days.iter().filter(|day| **day != NO_DAY).all(|day| {
                calendar.start(*day, unit) == *day || (unit == Unit::Month && civil(*day).2 == 1)
            })
        };
        let mut each = None;
        if starts(Unit::Month) {
            each = Some(Unit::Month);
            if first < last {
                each = [Unit::Year, Unit::Quarter].into_iter().find(|unit| starts(*unit)).or(each);
            }
        } else if last - first >= 14 && starts(Unit::Week) {
            each = Some(Unit::Week);
        }
        let sure = each.is_none() || first < last;
        let end = each.filter(|_| sure).map_or(last, |unit| calendar.end(last, unit) - 1);
        let reach = Some(Reach { first, last: end, each, sure });
        self.reach.insert(table, reach);
        Ok(reach)
    }

    pub fn column(&mut self, s: &Schema, table: usize, row: &Row) -> Result<Arc<Col>> {
        if let Row::Field(Field::Own(t, c)) = row
            && *t == table
        {
            return Ok(s.tables[*t].columns[*c].2.clone());
        }
        let key = format!("{table} {row:?}");
        if let Some(column) = self.columns.get(&key) {
            return Ok(column.clone());
        }
        let column = Arc::new(match row {
            Row::Field(Field::Own(t, c)) => {
                let way = self.way(s, table, *t)?;
                s.tables[*t].columns[*c].2.gather(&way)
            }
            Row::Two(op @ (Op::Mul | Op::Add | Op::Sub), a, b)
            | Row::Both(op @ (Op::Mul | Op::Add | Op::Sub), a, b) => {
                let (x, y) = (self.column(s, table, a)?, self.column(s, table, b)?);
                // Without a blank the two are the same.
                let full = x.blank.is_empty() && y.blank.is_empty();
                match exact_pair(*op, &x, &y) {
                    Some(column) if full || matches!(row, Row::Two(..)) => column,
                    _ => self.one_by_one(s, table, row)?,
                }
            }
            _ => self.one_by_one(s, table, row)?,
        });
        if self.columns.len() >= MOST_KEPT {
            self.columns.clear();
        }
        self.columns.insert(key, column.clone());
        Ok(column)
    }

    fn one_by_one(&mut self, s: &Schema, table: usize, row: &Row) -> Result<Col> {
        let count = self.rows(s, table);
        let mut values = Vec::with_capacity(count);
        self.each(s, table, row, |value| values.push(value))?;
        Col::from_values(values)
    }

    fn each(
        &mut self,
        s: &Schema,
        table: usize,
        row: &Row,
        mut take: impl FnMut(Value),
    ) -> Result<()> {
        let mut fields = Vec::new();
        row.fields(&mut fields);
        let calendar = &s.model.calendar;
        let mut days = None;
        let mut columns = Vec::new();
        for field in &fields {
            match field {
                Field::Own(..) => {
                    columns.push((*field, self.column(s, table, &Row::Field(*field))?));
                }
                Field::Calendar(_) => days = Some(self.days(s, table)?),
            }
        }
        for i in 0..self.rows(s, table) {
            take(work_out(row, calendar, &|field| match field {
                Field::Calendar(part) => {
                    days.as_ref().map_or(Value::Blank, |d| part_value(calendar, part, d[i]))
                }
                own => {
                    columns.iter().find(|(f, _)| *f == own).map_or(Value::Blank, |(_, c)| c.get(i))
                }
            }));
        }
        Ok(())
    }

    pub fn mask(&mut self, s: &Schema, table: usize, condition: &Condition) -> Result<Arc<Mask>> {
        let key = format!("{table} {:?}", condition.is);
        if let Some(mask) = self.masks.get(&key) {
            return Ok(mask.clone());
        }
        let mask = Arc::new(self.make_mask(s, table, condition)?);
        if self.masks.len() >= MOST_KEPT {
            self.masks.clear();
        }
        self.masks.insert(key, mask.clone());
        Ok(mask)
    }

    fn make_mask(&mut self, s: &Schema, table: usize, condition: &Condition) -> Result<Mask> {
        let calendar = &s.model.calendar;
        let mut bad = None;
        let mut holds = |value: Value| match value {
            Value::Error(why) => {
                bad = Some(why);
                false
            }
            value => ops::truth(&value),
        };
        let tables: Vec<Option<usize>> = condition
            .fields
            .iter()
            .map(|f| if let Field::Own(t, _) = f { Some(*t) } else { None })
            .collect();
        // Only about the calendar: once for each day.
        if !tables.is_empty() && tables.iter().all(Option::is_none) {
            let days = self.days(s, table)?;
            let mut test = |day: Day| {
                holds(work_out(&condition.is, calendar, &|field| match field {
                    Field::Calendar(part) => part_value(calendar, part, day),
                    Field::Own(..) => Value::Blank,
                }))
            };
            let blank = test(NO_DAY);
            let Some((first, last)) = self.ends(s, table)? else {
                return Ok(Mask { rows: vec![blank; days.len()], bad });
            };
            let each: Vec<bool> = (first..=last).map(&mut test).collect();
            let one = |day: &Day| {
                if *day == NO_DAY { blank } else { each[(*day - first) as usize] }
            };
            return Ok(Mask { rows: days.iter().map(one).collect(), bad });
        }
        // Only about one other table: once for each of its rows.
        if let [Some(other), rest @ ..] = &tables[..]
            && *other != table
            && rest.iter().all(|t| *t == Some(*other))
        {
            let there = self.mask(s, *other, condition)?;
            let blank = holds(work_out(&condition.is, calendar, &|_| Value::Blank));
            let way = self.way(s, table, *other)?;
            let one = |row: &u32| there.rows.get(*row as usize).copied().unwrap_or(blank);
            return Ok(Mask { rows: way.iter().map(one).collect(), bad: there.bad.or(bad) });
        }
        if let [Field::Own(t, c)] = condition.fields[..]
            && t == table
        {
            let column = &s.tables[t].columns[c].2;
            if column.bad.is_empty() {
                if let Data::Text(codes, words) = &column.data {
                    // Those that a filter with `BY` found can be many.
                    if let Row::In(x, items) = &condition.is
                        && let (Row::Field(_), true) = (&**x, items.len() > 16)
                    {
                        let text = |item: &Value| match item {
                            Value::Text(text) => Some(text.clone()),
                            _ => None,
                        };
                        let own: HashSet<Arc<str>> = items.iter().filter_map(text).collect();
                        let blank = items.contains(&Value::Blank);
                        let each: Vec<bool> = words.iter().map(|word| own.contains(word)).collect();
                        let one = |code: &u32| each.get(*code as usize).copied().unwrap_or(blank);
                        return Ok(Mask { rows: codes.iter().map(one).collect(), bad });
                    }
                    // Once for each different text.
                    let mut test =
                        |value: Value| holds(work_out(&condition.is, calendar, &|_| value.clone()));
                    let blank = test(Value::Blank);
                    let each: Vec<bool> =
                        words.iter().map(|word| test(Value::Text(word.clone()))).collect();
                    let one = |code: &u32| each.get(*code as usize).copied().unwrap_or(blank);
                    return Ok(Mask { rows: codes.iter().map(one).collect(), bad });
                }
                if let Some(rows) = plain_comparison(&condition.is, column) {
                    return Ok(Mask { rows, bad: None });
                }
            }
        }
        let mut rows = Vec::with_capacity(self.rows(s, table));
        self.each(s, table, &condition.is, |value| rows.push(holds(value)))?;
        Ok(Mask { rows, bad })
    }

    pub fn codes(
        &mut self,
        s: &Schema,
        table: usize,
        field: (usize, usize),
        cut: Cut,
    ) -> Result<Arc<Coded>> {
        let (t, c) = field;
        let key = (table, t, c, cut);
        if let Some(codes) = self.codes.get(&key) {
            return Ok(codes.clone());
        }
        let codes = if t == table {
            let column = &s.tables[t].columns[c].2;
            match cut {
                Cut::None => {
                    let codes = column.codes();
                    Coded { codes: codes.codes, values: Arc::new(codes.values) }
                }
                Cut::Ranges(wide) => {
                    ranges::codes(column, wide).map_err(|p| p.field(s.name(Field::Own(t, c))))?
                }
                Cut::Each(unit) => {
                    let calendar = &s.model.calendar;
                    let mut seen: Map<Day, u32> = Map::default();
                    let mut values = Vec::new();
                    let days = column.days().unwrap_or_default();
                    let mut one = |day: Day| {
                        if day == NO_DAY {
                            return NONE;
                        }
                        *seen.entry(calendar.start(day, unit)).or_insert_with(|| {
                            values.push(period(calendar, day, unit));
                            values.len() as u32 - 1
                        })
                    };
                    let codes = days.iter().map(|day| one(*day)).collect();
                    Coded { codes, values: Arc::new(values) }
                }
            }
        } else {
            let own = self.codes(s, t, field, cut)?;
            let way = self.way(s, table, t)?;
            let one = |row: &u32| own.codes.get(*row as usize).copied().unwrap_or(NONE);
            Coded { codes: way.iter().map(one).collect(), values: own.values.clone() }
        };
        let codes = Arc::new(codes);
        if self.codes.len() >= MOST_KEPT {
            self.codes.clear();
        }
        self.codes.insert(key, codes.clone());
        Ok(codes)
    }
}

/// Two columns of exact numbers at once. `None` when that does not fit, and then it goes row by row.
fn exact_pair(op: Op, a: &Col, b: &Col) -> Option<Col> {
    let (Data::Exact(x, s), Data::Exact(y, t)) = (&a.data, &b.data) else { return None };
    if !a.bad.is_empty() || !b.bad.is_empty() {
        return None;
    }
    let blanks = !a.blank.is_empty() || !b.blank.is_empty();
    let (values, scale): (Option<Vec<i64>>, u8) = if op == Op::Mul {
        if s + t > 9 {
            return None;
        }
        (x.iter().zip(y).map(|(x, y)| x.checked_mul(*y)).collect(), s + t)
    } else {
        // A blank changes nothing in a sum, and both together are one. Row by row knows that.
        if blanks {
            return None;
        }
        let scale = *s.max(t);
        let (p, q) = (ten(scale - s) as i64, ten(scale - t) as i64);
        let one = |(x, y): (&i64, &i64)| {
            let (x, y) = (x.checked_mul(p)?, y.checked_mul(q)?);
            if op == Op::Add { x.checked_add(y) } else { x.checked_sub(y) }
        };
        (x.iter().zip(y).map(one).collect(), scale)
    };
    let blank = if blanks {
        (0..x.len()).map(|i| a.is_blank(i) || b.is_blank(i)).collect()
    } else {
        Vec::new()
    };
    Some(Col { data: Data::Exact(values?, scale), blank, bad: Vec::new() })
}

/// A number or a day against one that is written out, which is what most filters are.
fn plain_comparison(row: &Row, column: &Col) -> Option<Vec<bool>> {
    if let Row::In(x, items) = row {
        return matches!(&**x, Row::Field(_)).then(|| ranges::within(column, items)).flatten();
    }
    let Row::Two(op, a, b) = row else { return None };
    let (Row::Field(_), Row::Is(value)) = (&**a, &**b) else { return None };
    fn all<T: PartialOrd + Copy>(op: Op, v: &[T], x: T, col: &Col) -> Vec<bool> {
        let mut out: Vec<bool> = match op {
            Op::Eq => v.iter().map(|v| *v == x).collect(),
            Op::Ne => v.iter().map(|v| *v != x).collect(),
            Op::Lt => v.iter().map(|v| *v < x).collect(),
            Op::Le => v.iter().map(|v| *v <= x).collect(),
            Op::Gt => v.iter().map(|v| *v > x).collect(),
            _ => v.iter().map(|v| *v >= x).collect(),
        };
        for (out, blank) in out.iter_mut().zip(&col.blank) {
            if *blank {
                *out = op == Op::Ne;
            }
        }
        out
    }
    if !op.compares() {
        return None;
    }
    match (&column.data, value) {
        (Data::Exact(v, scale), Value::Number(Number::Exact { digits, scale: own }))
            if own <= scale =>
        {
            let x = i64::try_from(digits.checked_mul(ten(scale - own))?).ok()?;
            Some(all(*op, v, x, column))
        }
        (Data::Day(v), Value::Date(day)) => Some(all(*op, v, *day, column)),
        _ => None,
    }
}
