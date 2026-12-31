//! The names inside a formula: which metrics, tables and fields it has, and how one gets another name.

use canvas_metrics::{Aggregate, Expr, FieldName, Line, Scope, Whole};

/// A name where it stands, to be read or replaced.
pub(crate) enum Named<'a> {
    Metric(&'a mut String),
    Table(&'a mut String),
    Field(&'a mut FieldName),
}

/// Every name in the formulas and links of a line. Not what the line itself is called.
pub(crate) fn each(line: &mut Line, found: &mut dyn FnMut(Named)) {
    match line {
        Line::Metric(metric) => within(&mut metric.is, found),
        Line::Check(check) => {
            within(&mut check.is, found);
            if let Some(filter) = &mut check.filter {
                within(filter, found);
            }
        }
        Line::Link(link) => {
            link.from.iter_mut().chain(&mut link.to).for_each(|field| found(Named::Field(field)));
        }
        Line::Field(field) => within(&mut field.is, found),
        Line::Column(column) => found(Named::Field(&mut column.field)),
        Line::Stages(stages) => found(Named::Field(&mut stages.field)),
        Line::Scenario(scenario) => {
            scenario.set.iter_mut().for_each(|own| found(Named::Metric(&mut own.input)));
        }
        Line::Table(_)
        | Line::Calendar(_)
        | Line::Season(_)
        | Line::Currency(_)
        | Line::Input(_) => {}
    }
}

pub(crate) fn within(x: &mut Expr, found: &mut dyn FnMut(Named)) {
    match x {
        Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) | Expr::Date(_) | Expr::Month(_) => {}
        Expr::Field(field) => found(Named::Field(field)),
        Expr::Name(name) => found(Named::Metric(name)),
        Expr::Aggregate { what, of, part: _, by, filter } => {
            match (&what, &mut **of) {
                // `COUNT(Orders)` counts the rows of a table.
                (Aggregate::Count, Expr::Name(table)) if by.is_empty() => {
                    found(Named::Table(table))
                }
                (_, of) => within(of, found),
            }
            by.iter_mut().for_each(|field| found(Named::Field(field)));
            if let Some(filter) = filter {
                within(filter, found);
            }
        }
        Expr::Minus(x) | Expr::Not(x) | Expr::IsBlank(x) | Expr::At(x, _) | Expr::Over(x, _) => {
            within(x, found);
        }
        Expr::UpTo(x, table) => {
            within(x, found);
            found(Named::Table(table));
        }
        Expr::Reaching(x, field) | Expr::OpenUntil(x, field) | Expr::By(x, field) => {
            within(x, found);
            found(Named::Field(field));
        }
        Expr::Two(_, a, b) | Expr::Contains(a, b) | Expr::StartsWith(a, b) | Expr::Where(a, b) => {
            within(a, found);
            within(b, found);
        }
        Expr::In(x, items) => {
            within(x, found);
            items.iter_mut().for_each(|item| within(item, found));
        }
        Expr::Between(x, a, b) => {
            within(x, found);
            within(a, found);
            within(b, found);
        }
        Expr::Call(_, args) => args.iter_mut().for_each(|arg| within(arg, found)),
        Expr::Of(x, whole) | Expr::ShareOf(x, whole) => {
            within(x, found);
            if let Whole::All(scopes) = whole {
                for scope in scopes {
                    match scope {
                        Scope::Field(field) => found(Named::Field(field)),
                        Scope::Table(table) => found(Named::Table(table)),
                    }
                }
            }
        }
    }
}

/// Whether an aggregate stands in it.
pub(crate) fn adds_up(x: &Expr) -> bool {
    match x {
        Expr::Aggregate { .. } => true,
        Expr::Minus(x) | Expr::Not(x) | Expr::IsBlank(x) | Expr::In(x, _) => adds_up(x),
        Expr::Two(_, a, b) => adds_up(a) || adds_up(b),
        Expr::Between(x, a, b) => adds_up(x) || adds_up(a) || adds_up(b),
        Expr::Call(_, args) => args.iter().any(adds_up),
        _ => false,
    }
}

/// The metrics that a formula is made of, in small letters.
pub(crate) fn uses(x: &Expr) -> Vec<String> {
    let mut out = Vec::new();
    within(&mut x.clone(), &mut |name| {
        if let Named::Metric(name) = name {
            out.push(name.to_lowercase());
        }
    });
    out
}

/// The tables whose rows it reads, in small letters. `calendar` is one of them when it goes by days.
pub(crate) fn tables(x: &Expr) -> Vec<String> {
    let mut out = Vec::new();
    within(&mut x.clone(), &mut |name| match name {
        Named::Field(field) => out.push(field.table.to_lowercase()),
        Named::Table(table) => out.push(table.to_lowercase()),
        Named::Metric(_) => {}
    });
    if goes_by_days(x) {
        out.push("calendar".to_string());
    }
    out
}

fn goes_by_days(x: &Expr) -> bool {
    match x {
        Expr::At(..) | Expr::Over(..) | Expr::OpenUntil(..) => true,
        Expr::Aggregate { of, filter, .. } => {
            goes_by_days(of) || filter.as_ref().is_some_and(|filter| goes_by_days(filter))
        }
        Expr::Minus(x) | Expr::Not(x) | Expr::IsBlank(x) | Expr::In(x, _) => goes_by_days(x),
        Expr::Of(x, _) | Expr::ShareOf(x, _) | Expr::Reaching(x, _) => goes_by_days(x),
        Expr::Two(_, a, b) | Expr::Contains(a, b) | Expr::StartsWith(a, b) | Expr::Where(a, b) => {
            goes_by_days(a) || goes_by_days(b)
        }
        Expr::Between(x, a, b) => [x, a, b].into_iter().any(|x| goes_by_days(x)),
        Expr::Call(_, args) => args.iter().any(goes_by_days),
        _ => false,
    }
}
