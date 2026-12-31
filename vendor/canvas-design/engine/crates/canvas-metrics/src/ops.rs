//! What the signs and functions do to values, for one row and for the numbers of an answer alike.
//!
//! Nothing (a blank) added to an amount changes nothing. Which blanks are nothing, and which are no answer, is
//! settled where a formula is compiled. Nothing times something, or divided by it, is nothing. A
//! blank equals only a blank, and is neither more nor less than anything.

use std::cmp::Ordering;

use crate::clock;
use crate::error::{Code, Result, fail};
use crate::number::Number;
use crate::question::{Unworkable, Value};
use crate::syntax::{Function, Op};

/// What sort of value something gives.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Sort {
    Number,
    Text,
    Bool,
    Date,
    Time,
}

impl Sort {
    fn words(self) -> &'static str {
        match self {
            Sort::Number => "a number",
            Sort::Text => "text",
            Sort::Bool => "a yes or no",
            Sort::Date => "a date",
            Sort::Time => "a date with a time",
        }
    }

    fn is_date(self) -> bool {
        matches!(self, Sort::Date | Sort::Time)
    }

    pub fn need(self, wanted: Sort, where_: &str) -> Result<()> {
        if self == wanted {
            return Ok(());
        }
        fail(
            Code::WrongType,
            format!("{where_} needs {}, and this is {}.", wanted.words(), self.words()),
        )
    }
}

pub(crate) fn sort_of(value: &Value) -> Option<Sort> {
    Some(match value {
        Value::Number(_) => Sort::Number,
        Value::Text(_) => Sort::Text,
        Value::Bool(_) => Sort::Bool,
        Value::Date(_) => Sort::Date,
        Value::Time(_) => Sort::Time,
        _ => return None,
    })
}

pub(crate) fn sort_two(op: Op, a: Sort, b: Sort) -> Result<Sort> {
    let sign = op.word();
    if op.compares() {
        if a == b || (a.is_date() && b.is_date()) {
            return Ok(Sort::Bool);
        }
        return fail(
            Code::WrongType,
            format!(
                "“{sign}” compares {} with {}. Both sides have to be of one sort.",
                a.words(),
                b.words()
            ),
        );
    }
    if matches!(op, Op::And | Op::Or) {
        a.need(Sort::Bool, sign)?;
        b.need(Sort::Bool, sign)?;
        return Ok(Sort::Bool);
    }
    if op == Op::Sub && a == Sort::Date && b == Sort::Date {
        return Ok(Sort::Number);
    }
    if op == Op::Sub && a.is_date() && b.is_date() {
        return fail(
            Code::WrongType,
            "One of these dates has a time. DAY(a) - DAY(b) gives the days between them, and SECONDS(b, a) the seconds.",
        );
    }
    a.need(Sort::Number, &format!("“{sign}”"))?;
    b.need(Sort::Number, &format!("“{sign}”"))?;
    Ok(Sort::Number)
}

pub(crate) fn sort_call(function: Function, args: &[Option<Sort>]) -> Result<Option<Sort>> {
    let need = |at: usize, sort: Sort| match args.get(at).copied().flatten() {
        Some(found) => found.need(sort, function.word()),
        None => Ok(()),
    };
    let same = |a: Option<Sort>, b: Option<Sort>| match (a, b) {
        (Some(a), Some(b)) if a != b => fail(
            Code::WrongType,
            format!(
                "{} gives {} or {}. Both have to be of one sort.",
                function.word(),
                a.words(),
                b.words()
            ),
        ),
        _ => Ok(a.or(b)),
    };
    match function {
        Function::If => {
            need(0, Sort::Bool)?;
            same(args[1], args.get(2).copied().flatten())
        }
        Function::IfBlank => same(args[0], args[1]),
        Function::Round | Function::Abs => {
            need(0, Sort::Number)?;
            Ok(Some(Sort::Number))
        }
        Function::Day => match args[0] {
            Some(sort) if !sort.is_date() => sort.need(Sort::Time, function.word()).map(|()| None),
            _ => Ok(Some(Sort::Date)),
        },
        Function::Hour | Function::Seconds => {
            let clock = |sort: Sort| matches!(sort, Sort::Text | Sort::Time);
            let fits = match args {
                [Some(a), Some(b)] => {
                    (*a == Sort::Text && *b == Sort::Text) || (a.is_date() && b.is_date())
                }
                [Some(a), ..] | [None, Some(a)] => clock(*a),
                _ => true,
            };
            if fits {
                return Ok(Some(Sort::Number));
            }
            let message = format!(
                "{} needs a time, such as 07:45 as text, or a date with a time.",
                function.word()
            );
            fail(Code::WrongType, message)
        }
    }
}

const DAY: i64 = 86_400;
/// A text that is no time.
const NO_TIME: Value = Value::Error(Unworkable::BadValue);

fn whole(n: i64) -> Value {
    Value::Number(Number::whole(n.into()))
}

fn order(a: &Value, b: &Value) -> Option<Ordering> {
    Some(match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.compare(*b),
        (Value::Text(a), Value::Text(b)) => a.cmp(b),
        (Value::Bool(a), Value::Bool(b)) => a.cmp(b),
        (Value::Date(a), Value::Date(b)) => a.cmp(b),
        (Value::Time(a), Value::Time(b)) => a.cmp(b),
        // A time against a day goes by its day, so `<= 2026-06-30` has all of that day.
        (Value::Time(a), Value::Date(b)) => a.div_euclid(DAY).cmp(&i64::from(*b)),
        (Value::Date(a), Value::Time(b)) => i64::from(*a).cmp(&b.div_euclid(DAY)),
        _ => return None,
    })
}

pub(crate) fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Blank, Value::Blank) => true,
        _ => order(a, b) == Some(Ordering::Equal),
    }
}

pub(crate) fn two(op: Op, a: &Value, b: &Value) -> Value {
    if let Value::Error(_) = a {
        return a.clone();
    }
    if let Value::Error(_) = b {
        return b.clone();
    }
    let ordered = |wanted: fn(Ordering) -> bool| Value::Bool(order(a, b).is_some_and(wanted));
    match op {
        Op::Eq => Value::Bool(same(a, b)),
        Op::Ne => Value::Bool(!same(a, b)),
        Op::Lt => ordered(Ordering::is_lt),
        Op::Le => ordered(Ordering::is_le),
        Op::Gt => ordered(Ordering::is_gt),
        Op::Ge => ordered(Ordering::is_ge),
        Op::And => Value::Bool(truth(a) && truth(b)),
        Op::Or => Value::Bool(truth(a) || truth(b)),
        _ => sums(op, a, b),
    }
}

/// A sum, a difference or a condition that has no answer when one side is blank and that matters.
pub(crate) fn both(op: Op, a: &Value, b: &Value) -> Value {
    match (a, b) {
        (Value::Error(_), _) | (_, Value::Error(_)) => two(op, a, b),
        // One side can settle it alone.
        (Value::Bool(one), _) | (_, Value::Bool(one))
            if matches!((op, one), (Op::And, false) | (Op::Or, true)) =>
        {
            Value::Bool(*one)
        }
        (Value::Blank, _) | (_, Value::Blank) => Value::Blank,
        _ => two(op, a, b),
    }
}

fn sums(op: Op, a: &Value, b: &Value) -> Value {
    let zero = |v: &Value| match v {
        Value::Number(n) => Some(*n),
        Value::Blank if matches!(op, Op::Add | Op::Sub) => Some(Number::ZERO),
        _ => None,
    };
    if let (Op::Sub, Value::Date(a), Value::Date(b)) = (op, a, b) {
        return Value::Number(Number::whole(i128::from(*a) - i128::from(*b)));
    }
    if matches!((a, b), (Value::Blank, Value::Blank)) {
        return Value::Blank;
    }
    let (Some(a), Some(b)) = (zero(a), zero(b)) else { return Value::Blank };
    Value::Number(match op {
        Op::Add => a.add(b),
        Op::Sub => a.sub(b),
        Op::Mul => a.mul(b),
        _ => match a.div(b) {
            Some(n) => n,
            None => return Value::Error(Unworkable::DividedByZero),
        },
    })
}

pub(crate) fn truth(value: &Value) -> bool {
    matches!(value, Value::Bool(true))
}

pub(crate) fn not(value: Value) -> Value {
    match value {
        Value::Error(_) => value,
        value => Value::Bool(!truth(&value)),
    }
}

pub(crate) fn minus(value: Value) -> Value {
    match value {
        Value::Number(n) => Value::Number(n.neg()),
        other => other,
    }
}

/// The other arguments are only worked out when they are needed.
pub(crate) fn call(function: Function, count: usize, arg: impl Fn(usize) -> Value) -> Value {
    let first = arg(0);
    match function {
        Function::If => match first {
            Value::Error(_) => first,
            first if truth(&first) => arg(1),
            _ if count > 2 => arg(2),
            _ => Value::Blank,
        },
        Function::IfBlank => {
            if first == Value::Blank {
                arg(1)
            } else {
                first
            }
        }
        Function::Round => match first {
            Value::Number(n) => {
                let places = match if count > 1 { arg(1) } else { Value::Blank } {
                    Value::Number(Number::Exact { digits, .. }) => digits.clamp(0, 9) as u8,
                    _ => 0,
                };
                Value::Number(n.round(places))
            }
            other => other,
        },
        Function::Abs => match first {
            Value::Number(n) => Value::Number(n.abs()),
            other => other,
        },
        Function::Day => match first {
            Value::Time(t) => Value::Date(t.div_euclid(DAY) as crate::calendar::Day),
            other => other,
        },
        Function::Hour => match first {
            Value::Time(t) => whole(t.rem_euclid(DAY) / 3600),
            Value::Text(text) => clock::read(&text).and_then(|c| c.hour).map_or(NO_TIME, whole),
            other => other,
        },
        Function::Seconds => {
            let seconds = |value: Value| match value {
                Value::Time(t) if count > 1 => Ok(Number::whole(t.into())),
                Value::Time(t) => Ok(Number::whole(t.rem_euclid(DAY).into())),
                Value::Date(day) => Ok(Number::whole(i128::from(day) * i128::from(DAY))),
                Value::Text(text) => clock::read(&text).map(|c| c.seconds).ok_or(NO_TIME),
                other => Err(other),
            };
            let from = match seconds(first) {
                Ok(n) if count > 1 => n,
                Ok(n) => return Value::Number(n),
                Err(other) => return other,
            };
            seconds(arg(1)).map_or_else(|other| other, |to| Value::Number(to.sub(from)))
        }
    }
}

/// Puts decimals in the order of `f64::total_cmp`. As whole numbers that come in the same order, since those are sorted
/// elsewhere too, and each kind of its own would add a few kilobytes to the page.
pub(crate) fn sort_floats(list: &mut [f64]) {
    // A negative number has its bits the other way round. Doing it twice gives the number back.
    let turned = |bits: i64| bits ^ ((bits >> 63) as u64 >> 1) as i64;
    let mut keys: Vec<i64> = list.iter().map(|n| turned(n.to_bits() as i64)).collect();
    keys.sort_unstable();
    for (n, key) in list.iter_mut().zip(keys) {
        *n = f64::from_bits(turned(key) as u64);
    }
}

/// Puts a list in order, and keeps equal ones as they were. One sort for every kind of thing, since each kind of its own
/// would add a few kilobytes to the page.
pub(crate) fn put_in_order<T>(list: &mut Vec<T>, by: impl Fn(&T, &T) -> Ordering) {
    let mut places: Vec<usize> = (0..list.len()).collect();
    sort_places(&mut places, &|a, b| by(&list[a], &list[b]));
    let mut from: Vec<Option<T>> = std::mem::take(list).into_iter().map(Some).collect();
    list.extend(places.into_iter().filter_map(|place| from[place].take()));
}

#[inline(never)]
fn sort_places(places: &mut [usize], by: &dyn Fn(usize, usize) -> Ordering) {
    places.sort_unstable_by(|a, b| by(*a, *b).then(a.cmp(b)));
}

/// For showing rows in order. What is no real value goes last, either way.
pub(crate) fn for_show(a: &Value, b: &Value, down: bool) -> Ordering {
    let rank = |v: &Value| match v {
        Value::Rest(_) => 3,
        Value::Blank => 1,
        Value::Error(_) => 2,
        _ => 0,
    };
    let letters = |a: &str, b: &str| {
        let lower = |s: &str| s.chars().flat_map(char::to_lowercase).collect::<String>();
        if a.is_ascii() && b.is_ascii() {
            let (x, y) = (a.bytes(), b.bytes());
            let own = x.map(|c| c.to_ascii_lowercase()).cmp(y.map(|c| c.to_ascii_lowercase()));
            return own.then_with(|| a.cmp(b));
        }
        lower(a).cmp(&lower(b)).then_with(|| a.cmp(b))
    };
    rank(a).cmp(&rank(b)).then_with(|| {
        let order = match (a, b) {
            (Value::Text(a), Value::Text(b)) => letters(a, b),
            (Value::Period { from: a, .. }, Value::Period { from: b, .. }) => a.cmp(b),
            (Value::Step { n: a, .. }, Value::Step { n: b, .. }) => a.cmp(b),
            (Value::Range(a), Value::Range(b)) => match (a[0], b[0]) {
                (Some(a), Some(b)) => a.compare(b),
                (a, b) => a.is_some().cmp(&b.is_some()),
            },
            _ => order(a, b).unwrap_or(Ordering::Equal),
        };
        if down { order.reverse() } else { order }
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn decimals_come_in_the_order_of_total_cmp() {
        let (inf, nan) = (f64::INFINITY, f64::NAN);
        let mut list = vec![2.5, -0.0, nan, -inf, 1e-310, 0.0, -2.5, -nan, inf, -1e300, 2.5, 1e300];
        let mut right = list.clone();
        right.sort_by(f64::total_cmp);
        super::sort_floats(&mut list);
        let bits = |list: &[f64]| list.iter().map(|n| n.to_bits()).collect::<Vec<_>>();
        assert_eq!(bits(&list), bits(&right));
    }
}
