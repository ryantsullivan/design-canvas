//! Arrows for a difference or a growth.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

struct Drawn(Value);

impl Drawn {
    /// What its arrow says, or why it is not there.
    fn says(&self) -> &str {
        let said = self.0["callouts"][0]["text"].as_str();
        said.or(self.0["hidden"][0]["why"].as_str()).unwrap_or_default()
    }
}

fn draw(kind: &str, chart: Value, format: &str, series: &[&[f64]], height: u32) -> Drawn {
    let count = series[0].len();
    let months: Vec<Value> = (0..count)
        .map(|n| {
            let (year, month) = (2024 + n / 4, n % 4 * 3 + 1);
            json!({
                "name": format!("{year}-Q{}", n % 4 + 1), "text": format!("Q{} {year}", n % 4 + 1), "order": n,
                "day": format!("{year}-{month:02}-01"), "partial": n == 9,
            })
        })
        .collect();
    let series: Vec<Value> = (series.iter().enumerate())
        .map(|(n, values)| json!({ "name": format!("S{n}"), "values": values, "format": format }))
        .collect();
    let request = json!({
        "op": "draw", "kind": kind, "chart": chart, "base": {}, "look": {}, "width": 520, "height": height,
        "data": { "categories": months, "series": series },
    });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert!(answer["error"].is_null(), "{answer}");
    if let Ok(folder) = std::env::var("PICTURES") {
        let name = format!("{kind}-{}", request.to_string().len());
        std::fs::write(format!("{folder}/{name}.svg"), answer["ok"]["svg"].as_str().unwrap())
            .unwrap();
    }
    Drawn(answer["ok"].clone())
}

const MONEY: &str = "$#,##0";
const SALES: [f64; 9] = [100.0, 130.0, 90.0, 160.0, 121.0, 150.0, 140.0, 180.0, 144.0];

fn sales(line: &str) -> Drawn {
    draw("column", json!({ "marks": { "a": line } }), MONEY, &[&SALES], 280)
}

#[test]
fn an_arrow_says_the_growth_the_amount_or_the_growth_of_each_year() {
    assert_eq!(sales("compare first to last").says(), "+44%");
    assert_eq!(sales("compare last to first as amount").says(), "\u{2212}$44");
    // Two years from the first quarter to the last, at a fifth each.
    assert_eq!(sales("compare first to last as yearly \"Growth\"").says(), "Growth +20% a year");
    assert_eq!(sales("compare first to highest \"We grew {change}.\"").says(), "We grew +80%.");
    assert!(sales("compare first to at 2024-Q3 as yearly").says().contains("a year or more"));
    assert!(sales("compare first to at 2030-Q1").says().contains("not on the chart"));
    assert!(sales("compare first to at 2024-Q1").says().contains("same point"));
}

#[test]
fn a_rate_is_compared_in_points_and_nothing_grows_from_a_loss() {
    let rates = [0.31, 0.34];
    let marks = json!({ "marks": { "a": "compare first to last" } });
    assert_eq!(draw("line", marks.clone(), "0.0%", &[&rates], 280).says(), "+3 points");
    let loss = [-20.0, 30.0];
    assert_eq!(draw("column", marks, MONEY, &[&loss], 280).says(), "+$50");
    let percent = json!({ "marks": { "a": "compare first to last as percent" } });
    assert!(draw("column", percent, MONEY, &[&loss], 280).says().contains("above zero"));
}

#[test]
fn a_quarter_that_is_not_over_is_not_the_last_one_and_says_so_when_it_is_named() {
    let mut values = SALES.to_vec();
    values.push(20.0);
    let with = |line: &str| {
        draw("column", json!({ "marks": { "a": line } }), MONEY, &[&values], 280).says().to_string()
    };
    assert_eq!(with("compare first to last"), "+44%");
    assert_eq!(with("compare first to at 2026-Q2"), "\u{2212}80% so far");
}

#[test]
fn arrows_have_rows_of_their_own_and_go_where_there_is_no_room() {
    let marks = json!({ "labels": { "show": "all" }, "marks": {
        "a": "compare first to last", "b": "compare first to at 2024-Q2", "c": "compare at 2024-Q2 to at 2024-Q4",
        "d": "callout lowest",
    } });
    let drawn = draw("column", marks.clone(), MONEY, &[&SALES], 280);
    let y = |at: usize| drawn.0["callouts"][at]["y"].as_f64().unwrap();
    assert_eq!(drawn.0["callouts"].as_array().unwrap().len(), 4);
    assert!(y(0) < y(1));
    // Above the bars, so that no value is hidden.
    let top = drawn.0["spots"][7]["values"][0]["at"][1].as_f64().unwrap();
    assert!((0..3).all(|at| y(at) < top));
    let low = draw("column", marks, MONEY, &[&SALES], 90);
    assert!(
        low.0["hidden"]
            .as_array()
            .unwrap()
            .iter()
            .any(|one| one["why"].as_str().unwrap().contains("too small"))
    );
}

#[test]
fn every_kind_with_an_axis_has_them() {
    let marks = json!({ "labels": { "show": "all" }, "marks": { "a": "compare first to last", "b": "compare lowest to highest" } });
    for kind in ["column", "bar", "line", "area", "combo", "waterfall"] {
        let drawn = draw(kind, marks.clone(), MONEY, &[&SALES], 300);
        assert_eq!(
            drawn.0["callouts"].as_array().unwrap().len(),
            2,
            "{kind}: {}",
            drawn.0["hidden"]
        );
    }
    let stacked = json!({ "stack": "stacked", "labels": { "totals": true }, "marks": { "a": "compare first to last", "b": "compare first of S1 to last of S1" } });
    let drawn = draw("column", stacked, MONEY, &[&SALES, &SALES], 300);
    assert_eq!(drawn.0["callouts"][1]["text"], "+44%");
    let drawn =
        draw("pie", json!({ "marks": { "a": "compare first to last" } }), MONEY, &[&SALES], 300);
    assert!(drawn.0["callouts"].is_null() || drawn.0["callouts"].as_array().unwrap().is_empty());
}
