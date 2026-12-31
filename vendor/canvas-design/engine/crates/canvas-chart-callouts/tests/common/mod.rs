//! Made-up shops, by month.
#![allow(dead_code)]

use canvas_chart_callouts::{Callouts, Category, Data, Say, Series, Shape, Value, callouts};
use canvas_chart_file::{Fields, Kind};
use serde_json::json;

pub const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

pub fn month(at: usize) -> Category {
    Category {
        name: format!("2026-{:02}", at + 1),
        text: MONTHS[at].into(),
        order: Some(at as i64),
        ..Category::default()
    }
}

pub fn values(all: &[f64]) -> Vec<Value> {
    all.iter().map(|n| Value::Known(*n)).collect()
}

pub fn series(name: &str, all: &[f64]) -> Series {
    Series { name: name.into(), text: name.into(), values: values(all), ..Series::default() }
}

/// One line by month, from January.
pub fn months(all: &[f64]) -> Data {
    Data {
        category_field: Some("Month".into()),
        categories: (0..all.len()).map(month).collect(),
        series: vec![series("Revenue", all)],
        ..Data::default()
    }
}

pub fn shops(shape: Shape, all: &[(&str, &[f64])]) -> Data {
    Data {
        shape,
        series_field: Some("Shop".into()),
        series: all.iter().map(|(name, all)| series(name, all)).collect(),
        ..months(all[0].1)
    }
}

pub fn write(say: Say, _: Option<usize>, n: f64) -> String {
    let short = |n: f64| format!("{}", (n * 100.0).round() / 100.0);
    match say {
        Say::Value => short(n),
        Say::Share => format!("{}%", short(n * 100.0)),
        Say::Points => format!("{} points", short(n * 100.0)),
    }
}

pub fn all(data: &Data, lines: &[&str]) -> Callouts {
    let kind = if data.shape == Shape::Waterfall { Kind::Waterfall } else { Kind::Column };
    let marks: Fields = (lines.iter().enumerate())
        .map(|(at, line)| {
            line.parse::<canvas_chart_file::Mark>().unwrap_or_else(|e| panic!("{line}: {e}"));
            (format!("m{at}"), json!(line))
        })
        .collect();
    let chart = json!({ "marks": marks }).as_object().cloned().unwrap_or_default();
    callouts(kind, &chart, data, &write)
}

/// What one callout says, or why it is hidden.
pub fn say(data: &Data, line: &str) -> String {
    let found = all(data, &[line]);
    match (&found.shown[..], &found.hidden[..]) {
        ([one], []) => one.text.clone(),
        ([], [one]) => one.why.message(),
        _ => panic!("{found:?}"),
    }
}
