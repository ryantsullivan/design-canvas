//! Charts that are a setting on another one: dots, back to back, Pareto, range bars and steps.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn drawn(kind: &str, chart: Value, series: Value) -> Value {
    let kit: Value = serde_json::from_str(include_str!("neutral/kit.json")).unwrap();
    let look = json!({ "font": "Inter", "colors": kit["light"] });
    let names = ["Harbour", "Station", "Old Mill", "Quarry"];
    let categories: Vec<Value> = names.iter().map(|name| json!({ "text": name })).collect();
    let data = json!({ "categories": categories, "series": series });
    let request = json!({ "op": "draw", "kind": kind, "chart": chart, "data": data, "look": look, "width": 560, "height": 320 });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert!(answer["error"].is_null(), "{answer}");
    answer["ok"].clone()
}

fn one(values: Value) -> Value {
    json!([{ "name": "Revenue", "format": "$#,##0", "values": values }])
}

fn two() -> Value {
    json!([
        { "name": "Last year", "format": "$#,##0", "values": [40, 30, 20, 10] },
        { "name": "This year", "format": "$#,##0", "values": [50, 25, 20, 80] },
    ])
}

/// Where a value is, by its row and its series.
fn at(drawing: &Value, row: usize, series: usize) -> (f64, f64) {
    let at = &drawing["spots"][row]["values"][series]["at"];
    (at[0].as_f64().unwrap(), at[1].as_f64().unwrap())
}

fn says(drawing: &Value, words: &str) -> bool {
    drawing["svg"].as_str().unwrap().contains(&format!(">{words}<"))
}

#[test]
fn dots_of_one_row_stand_on_one_line() {
    let chart = json!({ "bars": { "draw": "dots" }, "labels": { "show": "all" } });
    let drawing = drawn("bar", chart, two());
    assert_eq!(at(&drawing, 0, 0).1, at(&drawing, 0, 1).1);
    assert!(at(&drawing, 0, 0).0 < at(&drawing, 0, 1).0);
    assert_eq!(drawing["svg"].as_str().unwrap().matches("<circle").count(), 8);
    assert_eq!(drawing["notes"], json!([]));
    // The label of the lower one is on its left, and of the greater one on its right.
    assert!(says(&drawing, "$40") && says(&drawing, "$50"));
}

#[test]
fn back_to_back_goes_both_ways_with_numbers_that_are_above_zero() {
    let drawing = drawn("bar", json!({ "bars": { "mirror": true } }), two());
    let (left, right) = (at(&drawing, 2, 0), at(&drawing, 2, 1));
    let middle = (left.0 + right.0) / 2.0;
    assert!(left.0 < right.0 && left.1 == right.1);
    // The same number is as long on both sides, in every row.
    let longest = at(&drawing, 0, 0).0;
    assert!(((middle - longest) - (middle - left.0) * 2.0).abs() < 0.01);
    assert!(!drawing["svg"].as_str().unwrap().contains(">-"));
    assert_eq!(drawing["spots"][0]["values"][0]["text"], "$40");
    let alone = drawn("bar", json!({ "bars": { "mirror": true } }), one(json!([1, 2, 3, 4])));
    assert_eq!(alone["notes"], json!(["Bars go back to back when there are two to compare."]));
}

#[test]
fn a_pareto_adds_up_to_everything() {
    let chart =
        json!({ "sort": "down", "running": "share", "marks": { "best": "callout highest" } });
    let drawing = drawn("column", chart.clone(), one(json!([10, 40, 30, 20])));
    let shares: Vec<&str> =
        (0..4).map(|row| drawing["spots"][row]["values"][1]["text"].as_str().unwrap()).collect();
    assert_eq!(shares, ["40%", "70%", "90%", "100%"]);
    assert_eq!(drawing["spots"][0]["label"], "Station");
    // The highest is a bar, and never the share.
    assert_eq!(drawing["callouts"][0]["index"], 1);
    for odd in [json!([10, -4, 3, 2]), json!([10, { "error": "?" }, 3, 2])] {
        let drawing = drawn("column", chart.clone(), one(odd));
        assert!(drawing["spots"][0]["values"].as_array().unwrap().len() == 1);
        assert!(drawing["notes"].to_string().contains("running share is left out"));
    }
}

#[test]
fn a_range_goes_from_one_number_to_the_other() {
    let series = json!([{ "name": "Price", "format": "$#,##0", "lows": [900, 950, null, 910], "values": [990, 960, 970, 930] }]);
    let drawing = drawn("bar", json!({ "labels": { "show": "all" } }), series);
    assert!(says(&drawing, "$900 to $990"));
    assert_eq!(drawing["spots"][0]["values"][0]["text"], "$900 to $990");
    // Without a lower end there is no bar.
    assert!(drawing["spots"][2]["values"][0]["at"].is_null());
    assert!(!says(&drawing, "$0"));
}

#[test]
fn a_level_holds_until_it_changes() {
    let way = |curve: Value| {
        drawn("line", json!({ "curve": curve }), one(json!([1, 5, 2, 4])))["svg"].clone()
    };
    let straight = way(json!({}));
    assert_ne!(way(json!({ "*": "steps" })), straight);
    assert_ne!(way(json!({ "Revenue": "smooth" })), straight);
}
