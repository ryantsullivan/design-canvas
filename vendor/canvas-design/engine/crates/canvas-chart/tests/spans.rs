//! Charts beside each other with one scale: each says what its values reach, and holds what the others need.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn draw(kind: &str, values: Value, chart: Value, spans: Value) -> Value {
    let request = json!({
        "op": "draw", "kind": kind, "chart": chart, "base": {}, "look": {}, "width": 240, "height": 160, "spans": spans,
        "data": {
            "categories": [{ "name": "A" }, { "name": "B" }],
            "series": [{ "name": "S", "values": values, "x": [2, 7] }],
        },
    });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    answer["ok"].clone()
}

/// How high up a mark ends, from 0 at the top.
fn top(drawn: &Value, at: usize) -> f64 {
    drawn["spots"][at]["values"][0]["at"][1].as_f64().unwrap()
}

#[test]
fn two_charts_with_the_spans_of_both_have_one_scale() {
    let (small, large) = (json!([20, 50]), json!([400, 50]));
    for kind in ["column", "line", "area", "scatter"] {
        let own = [&small, &large].map(|v| draw(kind, v.clone(), json!({}), json!(null)));
        assert_ne!(top(&own[0], 1), top(&own[1], 1), "{kind}");
        assert_eq!(own[0]["spans"][0], json!([20.0, 50.0]), "{kind}");
        assert_eq!(own[1]["spans"][0], json!([50.0, 400.0]), "{kind}");
        let both = json!([[20, 400], [2, 7]]);
        let shared = [&small, &large].map(|v| draw(kind, v.clone(), json!({}), both.clone()));
        assert_eq!(top(&shared[0], 1), top(&shared[1], 1), "{kind}");
        // What it says of itself stays about itself.
        assert_eq!(shared[0]["spans"], own[0]["spans"], "{kind}");
    }
}

#[test]
fn a_scatter_says_what_goes_across_too_and_a_pie_has_no_scale() {
    let drawn = draw("scatter", json!([20, 50]), json!({}), json!(null));
    assert_eq!(drawn["spans"][1], json!([2.0, 7.0]));
    assert!(draw("pie", json!([20, 50]), json!({}), json!(null))["spans"].is_null());
}

#[test]
fn an_end_that_somebody_set_holds_for_all() {
    let chart = json!({ "value": { "max": 60 } });
    let own = draw("column", json!([20, 50]), chart.clone(), json!(null));
    let shared = draw("column", json!([20, 50]), chart, json!([[20, 400], null]));
    assert_eq!(top(&own, 1), top(&shared, 1));
}

#[test]
fn the_settings_of_small_charts_are_offered_where_there_are_some() {
    let keys = |divided: bool, kind: &str| {
        let request = json!({ "op": "settings", "kind": kind, "divided": divided });
        let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
        let all = answer["ok"].as_array().unwrap().clone();
        let keys = all.iter().map(|one| one["key"].as_str().unwrap().to_string());
        keys.filter(|key| key.starts_with("each.")).collect::<Vec<_>>()
    };
    assert!(keys(false, "column").is_empty());
    assert_eq!(keys(true, "column"), ["each.scale", "each.columns"]);
    assert_eq!(keys(true, "pie"), ["each.columns"]);
}
