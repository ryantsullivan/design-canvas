//! Scenarios as if they were a field, `Inputs[Scenario]`. A question that is divided by it is asked once for each
//! scenario, and a filter on it moves the inputs to where that scenario has them. So tables, charts, filters and a
//! press on a row need nothing of their own for it.

use std::cmp::Ordering;

use serde_json::Map;

use crate::error::{Code, Problem, Result};
use crate::lines::Scenario;
use crate::ops;
use crate::question::{Answer, Asked, Column, Filter, Order, Question, Value};
use crate::syntax::{Expr, FieldName, Op};
use crate::table::same_name;

/// The table and the field that stand for the scenarios of the model.
pub const INPUTS: &str = "Inputs";
pub const SCENARIO: &str = "Scenario";
/// Every input at its start.
pub const BASE: &str = "Base";
/// Where a reader moved the inputs to.
pub const YOURS: &str = "Yours";

type Moved = Map<String, serde_json::Value>;

pub(crate) fn is_scenario(field: &FieldName) -> bool {
    same_name(&field.table, INPUTS) && same_name(&field.field, SCENARIO)
}

fn field() -> FieldName {
    FieldName { table: INPUTS.into(), field: SCENARIO.into() }
}

fn wrong<T>(message: &str) -> Result<T> {
    Err(Problem::new(Code::Unsupported, message).field(field()))
}

/// Whether a condition holds for a scenario. None when it is about anything else.
fn holds(x: &Expr, name: &str) -> Option<bool> {
    let is = |x: &Expr| matches!(x, Expr::Text(text) if same_name(text, name));
    match x {
        Expr::Two(op @ (Op::Eq | Op::Ne), a, b) => match &**a {
            Expr::Field(field) if is_scenario(field) => Some(is(b) == (*op == Op::Eq)),
            _ => None,
        },
        Expr::In(a, all) => match &**a {
            Expr::Field(field) if is_scenario(field) => Some(all.iter().any(is)),
            _ => None,
        },
        Expr::Not(x) => holds(x, name).map(|yes| !yes),
        Expr::Two(Op::And, a, b) => Some(holds(a, name)? && holds(b, name)?),
        Expr::Two(Op::Or, a, b) => Some(holds(a, name)? || holds(b, name)?),
        _ => None,
    }
}

/// Which of these a filter keeps. None when it is not about scenarios.
fn kept(filter: &Filter, names: &[&str]) -> Result<Option<Vec<bool>>> {
    let own: Expr;
    let x = match filter {
        Filter::Picked(picked) if is_scenario(&picked.field) => {
            let is = |name: &&str| {
                picked.is.iter().any(|v| v.as_str().is_some_and(|text| same_name(text, name)))
            };
            return Ok(Some(names.iter().map(is).collect()));
        }
        Filter::Picked(_) => return Ok(None),
        Filter::Text(text) => {
            own = crate::parse::expr(text)?;
            &own
        }
        Filter::Parts(x) => x,
    };
    if !x.to_string().to_lowercase().contains("inputs[scenario]") {
        return Ok(None);
    }
    let all: Option<Vec<bool>> = names.iter().map(|name| holds(x, name)).collect();
    match all {
        Some(all) => Ok(Some(all)),
        None => wrong("A filter on scenarios says which ones, and nothing else."),
    }
}

/// The filters on other fields, and the names that those on scenarios leave.
fn split<'a>(filters: &[Filter], names: &[&'a str]) -> Result<(Vec<Filter>, Vec<&'a str>, bool)> {
    let mut rest = Vec::new();
    let mut left = names.to_vec();
    let mut any = false;
    for filter in filters {
        match kept(filter, names)? {
            None => rest.push(filter.clone()),
            Some(keep) => {
                any = true;
                left.retain(|name| names.iter().zip(&keep).any(|(own, keep)| own == name && *keep));
            }
        }
    }
    Ok((rest, left, any))
}

fn names(scenarios: &[Scenario]) -> Vec<&str> {
    let own = scenarios.iter().map(|scenario| &*scenario.name);
    std::iter::once(BASE).chain(own).chain([YOURS]).collect()
}

/// Where the inputs are in a scenario.
fn moved(scenarios: &[Scenario], name: &str) -> Moved {
    let own = scenarios.iter().find(|scenario| same_name(&scenario.name, name));
    let mut out = Moved::new();
    for own in own.iter().flat_map(|scenario| &scenario.set) {
        out.insert(own.input.clone(), own.to.to_f64().into());
    }
    out
}

/// Takes a filter on one scenario out, and moves the inputs to it. What was moved besides stays on top.
pub(crate) fn settle(
    scenarios: &[Scenario],
    filters: &mut Vec<Filter>,
    inputs: &mut Moved,
) -> Result<()> {
    let names = names(scenarios);
    let (rest, left, any) = split(filters, &names)?;
    if !any {
        return Ok(());
    }
    let [one] = left[..] else {
        return wrong(if left.is_empty() {
            "There is no such scenario."
        } else {
            "Numbers follow one scenario at a time. Show them by Scenario to see several."
        });
    };
    for (name, to) in moved(scenarios, one) {
        if !inputs.keys().any(|own| same_name(own, &name)) {
            inputs.insert(name, to);
        }
    }
    *filters = rest;
    Ok(())
}

/// Answers a question that can speak of scenarios with whatever answers the others: the engine, or the totals that an
/// exported file keeps.
pub fn by_scenario(
    scenarios: &[Scenario],
    question: &Question,
    ask: &mut dyn FnMut(&Question) -> Result<Answer>,
) -> Result<Answer> {
    if scenarios.is_empty() {
        return ask(question);
    }
    let mut own = question.clone();
    let Some(at) = own.by.iter().position(|group| is_scenario(group.field())) else {
        settle(scenarios, &mut own.filters, &mut own.inputs)?;
        return ask(&own);
    };
    if own.top.is_some() {
        return wrong(
            "A top five cannot be shown by scenario. Take the top or the scenarios away.",
        );
    }
    own.by.remove(at);
    let mut names = names(scenarios);
    if own.inputs.is_empty() {
        names.pop();
    }
    let (rest, mut names, _) = split(&question.filters, &names)?;
    own.filters = rest;
    // Scenarios stand as in the model, or the other way round.
    let is_own = |order: &Order| same_name(&order.by, &field().to_string());
    let first = question.order.first().is_some_and(is_own);
    if question.order.iter().any(|order| is_own(order) && order.down) {
        names.reverse();
    }
    own.order.retain(|order| !is_own(order));
    let is_metric = |order: &&Order| {
        question.metrics.iter().any(|own| match own {
            Asked::Named(name) => same_name(name, &order.by),
            Asked::Own(own) => same_name(&own.name, &order.by),
        })
    };
    let by_metric = own.order.first().filter(is_metric).cloned();
    if by_metric.is_some() {
        own.order.clear();
    }
    own.limit = None;
    own.total = false;

    let mut out =
        Answer { columns: Vec::new(), rows: Vec::new(), total: None, more: 0, notes: Vec::new() };
    // Each row with the place of its groups before the scenario, and of the scenario.
    let mut heads: Vec<Vec<Value>> = Vec::new();
    let mut rows: Vec<(usize, usize, Vec<Value>)> = Vec::new();
    for (place, name) in names.iter().enumerate() {
        if *name != YOURS {
            own.inputs = moved(scenarios, name);
        } else {
            own.inputs = question.inputs.clone();
        }
        let answer = ask(&own)?;
        out.columns = answer.columns;
        out.more += answer.more;
        for note in answer.notes {
            if !out.notes.contains(&note) {
                out.notes.push(note);
            }
        }
        // Every scenario has its groups in the same order, so the next one is almost always right here.
        let mut next = 0;
        for mut row in answer.rows {
            let after = (next..heads.len()).chain(0..next);
            let head = { after }.find(|i| heads[*i][..] == row[..at]).unwrap_or_else(|| {
                heads.push(row[..at].to_vec());
                heads.len() - 1
            });
            next = head + usize::from(at == own.by.len());
            row.insert(at, Value::Text((*name).into()));
            rows.push((head, place, row));
        }
    }
    if names.is_empty() {
        return wrong("There is no such scenario.");
    }
    out.columns.insert(at, Column::Field { name: field().to_string(), each: None, ranges: None });
    let by_metric = by_metric.and_then(|order| {
        let same = |column: &Column| matches!(column, Column::Metric { name, .. } if same_name(name, &order.by));
        out.columns.iter().position(same).map(|at| (at, order.down))
    });
    ops::put_in_order(&mut rows, |a, b| {
        let of_metric = match by_metric {
            Some((at, down)) => ops::for_show(&a.2[at], &b.2[at], down),
            None => Ordering::Equal,
        };
        let scenario = if first { a.1.cmp(&b.1) } else { Ordering::Equal };
        scenario.then(of_metric).then((a.0, a.1).cmp(&(b.0, b.1)))
    });
    out.rows = rows.into_iter().map(|(_, _, row)| row).collect();
    if let Some(limit) = question.limit {
        out.more += out.rows.len().saturating_sub(limit);
        out.rows.truncate(limit);
    }
    Ok(out)
}
