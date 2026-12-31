//! Stacks that stand beside each other in groups.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn draw(kind: &str, chart: Value, width: u32) -> Value {
    let categories: Vec<Value> = ["Q1", "Q2", "Q3"]
        .iter()
        .flat_map(|group| {
            ["Shop", "Online"]
                .map(|own| json!({ "name": format!("{group}, {own}"), "group": group, "own": own }))
        })
        .collect();
    let request = json!({
        "op": "draw", "kind": kind, "chart": chart, "base": { "stack": "stacked" }, "look": {}, "width": width, "height": 260,
        "data": { "categories": categories, "series": [
            { "name": "North", "values": [1, 2, 5, 6, 3, 1] }, { "name": "South", "values": [2, 2, 4, 1, 3, null] },
        ] },
    });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert!(answer["error"].is_null(), "{answer}");
    answer["ok"].clone()
}

fn labels(drawn: &Value) -> Vec<&str> {
    drawn["spots"].as_array().unwrap().iter().map(|one| one["label"].as_str().unwrap()).collect()
}

fn times(drawn: &Value, words: &str) -> usize {
    drawn["svg"].as_str().unwrap().matches(&format!(">{words}<")).count()
}

#[test]
fn bars_of_a_group_stand_closer_and_the_group_is_named_once() {
    for (kind, axis) in [("column", 0), ("bar", 1)] {
        let drawn = draw(kind, json!({}), 600);
        assert_eq!(
            (times(&drawn, "Q2"), times(&drawn, "Shop"), times(&drawn, "Online")),
            (1, 3, 3),
            "{kind}"
        );
        let at = |spot: usize| drawn["spots"][spot]["values"][0]["at"][axis].as_f64().unwrap();
        assert!(at(2) - at(1) > (at(1) - at(0)) * 1.4, "{kind}");
        assert_eq!(labels(&drawn)[3], "Q2, Online");
        assert_eq!(drawn["notes"], json!([]), "{kind}");
    }
}

#[test]
fn names_of_bars_stand_upright_or_are_left_out_and_that_is_said() {
    let drawn = draw("column", json!({}), 190);
    assert_eq!((times(&drawn, "Q1"), times(&drawn, "Online")), (1, 3));
    assert_eq!(drawn["svg"].as_str().unwrap().matches("rotate(-90)").count(), 6);
    let drawn = draw("column", json!({}), 110);
    assert_eq!((times(&drawn, "Q1"), times(&drawn, "Shop"), times(&drawn, "Online")), (1, 0, 0));
    assert_eq!(drawn["notes"], json!(["Wider, this chart names each bar."]));
}

#[test]
fn values_without_room_on_any_bar_are_told() {
    let all = json!({ "labels": { "show": "all" } });
    let said = |kind, width| draw(kind, all.clone(), width)["notes"].clone();
    assert_eq!(
        said("column", 110),
        json!(["Wider, this chart names each bar.", "Wider, this chart shows its values."])
    );
    assert_eq!(said("column", 600), json!([]));
    assert_eq!(said("bar", 600), json!([]));
}

#[test]
fn an_order_by_size_keeps_groups_together() {
    let drawn = draw("column", json!({ "sort": "down" }), 600);
    let found = labels(&drawn);
    assert_eq!(
        found,
        ["Q2, Shop", "Q2, Online", "Q1, Shop", "Q1, Online", "Q3, Shop", "Q3, Online"]
    );
}
