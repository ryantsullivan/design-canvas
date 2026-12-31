//! The columns of a histogram, with the numbers between them.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn draw(kind: &str, categories: Value, width: u32) -> Value {
    let values: Vec<usize> = (1..=categories.as_array().unwrap().len()).collect();
    let request = json!({
        "op": "draw", "kind": kind, "chart": {}, "base": { "bars.gap": 4 }, "look": {}, "width": width, "height": 260,
        "data": { "categories": categories, "series": [{ "name": "Orders", "values": values }] },
    });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert!(answer["error"].is_null(), "{answer}");
    answer["ok"].clone()
}

fn ranges(count: usize) -> Vec<Value> {
    let one = |n: usize| {
        let (from, to) = (format!("${}", n * 50), format!("${}", n * 50 + 50));
        json!({ "name": format!("{from} to {to}"), "edges": [from, to] })
    };
    (0..count).map(one).collect()
}

fn has(drawn: &Value, words: &str) -> bool {
    drawn["svg"].as_str().unwrap().contains(&format!(">{words}<"))
}

#[test]
fn the_numbers_stand_between_the_columns() {
    let drawn = draw("column", json!(ranges(4)), 600);
    for edge in ["$0", "$50", "$100", "$150", "$200"] {
        assert!(has(&drawn, edge), "{edge}: {}", drawn["svg"]);
    }
    assert!(!has(&drawn, "$0 to $50"));
    assert_eq!(drawn["spots"][1]["label"], "$50 to $100");
    // As many as fit, in steps that people count in.
    let drawn = draw("column", json!(ranges(20)), 400);
    assert!(has(&drawn, "$0") && has(&drawn, "$1000") && !has(&drawn, "$50"));
}

#[test]
fn an_open_range_has_one_edge_and_a_blank_its_name() {
    let all = json!([
        { "name": "Below $0", "edges": [null, "<$0"] },
        { "name": "$0 to $50", "edges": ["$0", "$50"] },
        { "name": "$50 and up", "edges": ["$50+", null] },
        { "name": "Blank" },
    ]);
    let drawn = draw("column", all.clone(), 600);
    assert!(has(&drawn, "&lt;$0") && has(&drawn, "$50+") && has(&drawn, "Blank"));
    // The open one has its name also where not all have theirs.
    let mut many = ranges(17);
    many.push(json!({ "name": "$850 and up", "edges": ["$850+", null] }));
    let drawn = draw("column", json!(many), 400);
    assert!(has(&drawn, "$850+") && !has(&drawn, "$50"), "{}", drawn["svg"]);
    // Lying bars have room for the whole name.
    assert!(has(&draw("bar", all, 600), "Below $0"));
}
