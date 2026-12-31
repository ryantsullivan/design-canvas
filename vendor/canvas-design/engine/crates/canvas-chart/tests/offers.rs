//! What a page can offer for a chart, and that each of it does something.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn ask(request: Value) -> Value {
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert!(answer["error"].is_null(), "{answer}");
    answer["ok"].clone()
}

const NAMES: [&str; 5] = ["Old", "Mill", "Zinc", "Acorn", "Pine"];
const KINDS: [&str; 11] = [
    "column",
    "bar",
    "line",
    "area",
    "combo",
    "pie",
    "doughnut",
    "waterfall",
    "funnel",
    "scatter",
    "bubble",
];

fn data(series: usize) -> Value {
    let categories: Vec<Value> = (0..5)
        .map(|at| json!({ "name": format!("2026-0{}", at + 1), "text": NAMES[at], "order": at }))
        .collect();
    let all: Vec<Value> = (0..series)
        .map(|s| {
            let values: Vec<f64> =
                [410_000.5, 250_000.25, 380_000.75, 120_000.5, 300_000.0].iter().map(|n| n / (s + 1) as f64).collect();
            json!({ "name": format!("S{s}"), "format": "$#,##0", "values": values, "x": [1, 2, 3, 4, 5], "sizes": [1, 2, 3, 4, 5] })
        })
        .collect();
    json!({ "categoryField": "Calendar[Month]", "seriesField": "Shops[Name]", "categories": categories, "series": all })
}

fn draw(kind: &str, chart: &Value, base: &Value, series: usize) -> Value {
    let kit: Value = serde_json::from_str(include_str!("neutral/kit.json")).unwrap();
    let look = json!({ "font": "Inter", "colors": kit["light"] });
    ask(
        json!({ "op": "draw", "kind": kind, "chart": chart, "base": base, "data": data(series), "look": look, "width": 640, "height": 400 }),
    )
}

/// `{ "value.max": 5 }` as a file has it.
fn nested(key: &str, value: Value) -> Value {
    match key.split_once('.') {
        Some((first, rest)) => json!({ first: { rest: value } }),
        None => json!({ key: value }),
    }
}

fn tries(one: &Value) -> Vec<Value> {
    let takes = &one["takes"];
    match takes["is"].as_str().unwrap() {
        "yes or no" => vec![json!(true), json!(false)],
        "one of" => takes["of"].as_array().unwrap().iter().map(|one| one[0].clone()).collect(),
        "some of" => takes["of"].as_array().unwrap().iter().map(|one| json!([one[0]])).collect(),
        "number" if one["key"] == "text.size" => vec![json!(1.5)],
        "number" if one["key"].as_str().unwrap().starts_with("category") => {
            vec![json!(-3), json!(9)]
        }
        "number" => vec![json!(-90_000), json!(900_000)],
        "whole" if one["key"] == "bars.gap" => vec![json!(300)],
        "whole" => vec![json!(2)],
        "text" => vec![json!("Words")],
        "names" => vec![json!(["S1"])],
        "format" => vec![json!("0.00")],
        "color" => vec![json!("danger")],
        "points" => vec![json!(["highest"])],
        "mark" => match takes["mark"].as_str().unwrap() {
            "line" => vec![json!("line 200000")],
            "callout" => vec![json!("callout highest")],
            "compare" => vec![json!("compare first to last")],
            "subtotal" => vec![json!("subtotal after \"2026-02\"")],
            _ => vec![json!("total at \"2026-05\"")],
        },
        other => panic!("nobody can pick {other}"),
    }
}

#[test]
fn every_setting_that_is_offered_changes_the_chart_and_so_does_each_of_its_choices() {
    let mut idle = Vec::new();
    for kind in KINDS {
        for one in ask(json!({ "op": "settings", "kind": kind })).as_array().unwrap() {
            let key = one["key"].as_str().unwrap();
            let round = matches!(kind, "pie" | "doughnut");
            let full = match one["each"].as_str() {
                Some("series") if round => format!("{key}.2026-01"),
                // The last one of a combo is its line.
                Some("series") if matches!(key, "line" | "curve") => format!("{key}.S1"),
                Some("series") => format!("{key}.S0"),
                Some("marks") => format!("{key}.a"),
                _ => key.to_string(),
            };
            let tries = tries(one);
            let changed = |value: &Value| {
                // A setting can need others: labels that are there, or a stack.
                [1, 2, 3].iter().any(|series| {
                    [
                        json!({}),
                        json!({ "labels": { "show": "all" } }),
                        json!({ "stack": "stacked" }),
                        json!({ "labels": { "show": "all", "say": ["value"] } }),
                    ]
                    .iter()
                    .any(|base| {
                        let before = draw(kind, &json!({}), base, *series);
                        let after = draw(kind, &nested(&full, value.clone()), base, *series);
                        assert!(!after.is_null(), "{kind} {key} {value} has no picture");
                        let said = after["notes"].to_string();
                        assert!(
                            before["notes"] == after["notes"] || !said.contains("does not draw"),
                            "{kind} {key} {value}: {said}"
                        );
                        ["svg", "legend", "title", "subtitle", "source", "alt"]
                            .iter()
                            .any(|part| before[part] != after[part])
                    })
                })
            };
            let idles: Vec<&Value> = tries.iter().filter(|value| !changed(value)).collect();
            // What it is already changes nothing, which one choice can be.
            if idles.len() > 1 || idles.len() == tries.len() {
                idle.push(format!("{kind} {key}: {idles:?}"));
            }
        }
    }
    assert!(idle.is_empty(), "{}", idle.join("\n"));
}

#[test]
fn a_page_knows_where_the_parts_of_a_chart_stand() {
    let parts = |kind: &str, chart: Value| {
        let drawn = draw(kind, &chart, &json!({}), 2);
        let parts = drawn["parts"].as_array().cloned().unwrap_or_default();
        for one in &parts {
            let side = |key: &str| one[key].as_f64().unwrap();
            assert!(side("x") >= -0.1 && side("x") + side("width") <= 640.1, "{kind} {one}");
            assert!(side("y") >= -0.1 && side("y") + side("height") <= 400.1, "{kind} {one}");
        }
        parts.iter().map(|one| one["part"].as_str().unwrap().to_string()).collect::<Vec<_>>()
    };
    for kind in ["column", "bar", "line", "area", "waterfall", "scatter", "bubble"] {
        let found = parts(kind, json!({}));
        assert!(found.contains(&"value".into()) && found.contains(&"category".into()), "{kind}");
    }
    let off = json!({ "value": { "show": false }, "category": { "show": false } });
    assert!(parts("column", off).is_empty());
    let second = parts("column", json!({ "axis": { "S1": "second" } }));
    assert!(second.contains(&"second".into()));
    assert!(parts("line", json!({})).contains(&"legend".into()));
    for kind in ["column", "bar", "line", "pie", "funnel"] {
        let labelled = parts(kind, json!({ "labels": { "show": "all" } }));
        assert!(labelled.contains(&"label".into()), "{kind}");
    }
}

#[test]
fn a_line_across_says_what_it_comes_to_or_why_it_is_not_there() {
    let lines = ask(json!({ "op": "lines", "kind": "column", "data": data(1) }));
    assert_eq!(lines[0], json!({ "rule": "average", "says": "$292K" }));
    assert_eq!(lines[2]["why"], "The chart has no target, so there is no line for it.");
}

#[test]
fn the_words_of_a_mark_change_without_the_rest_of_its_line() {
    let mark = |line: &str, words: Value| {
        let mut request = json!({ "op": "mark", "line": line });
        if !words.is_null() {
            request["words"] = words;
        }
        ask(request)
    };
    let named = "callout at \"Shops[Name]\" = \"Old Mill\"";
    let one = mark(named, Value::Null);
    assert_eq!((&one["kind"], &one["words"]), (&json!("callout"), &Value::Null));
    let said = mark(one["line"].as_str().unwrap(), json!("The \"best\" one"));
    assert_eq!((&said["about"], &said["words"]), (&one["about"], &json!("The \"best\" one")));
    assert_eq!(mark(said["line"].as_str().unwrap(), json!(""))["line"], one["line"]);
    assert_eq!(mark("line 5000", Value::Null)["about"], "5000");
}

#[test]
fn a_part_has_at_most_five_choices_beside_it_and_the_rest_is_for_the_search() {
    for kind in KINDS {
        let all = ask(json!({ "op": "settings", "kind": kind }));
        // A chart has one series or several, so choices for only one of the two never stand together.
        for not in ["one series", "many series"] {
            for part in ["chart", "value", "category", "shape", "label", "legend", "words"] {
                let mut choices: Vec<&str> = all
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter(|one| one["when"] != not)
                    .filter(|one| one["parts"].as_array().unwrap().iter().any(|own| own == part))
                    // A legend and the words show all that they have. `beside` in src/charts/settings.ts does the same.
                    .filter(|one| {
                        one["beside"] == true
                            || part == "legend"
                            || part == "words"
                            || one["key"] == "marks"
                    })
                    .filter(|one| {
                        one["beside"] == true
                            || one["takes"]["mark"].is_null()
                            || one["takes"]["mark"] == "line"
                    })
                    // Marks on a bar are in its right-click menu, and not among the settings beside it.
                    .filter(|one| part != "shape" || one["key"] != "marks")
                    .map(|one| one["choice"].as_str().unwrap())
                    .collect();
                choices.sort_unstable();
                choices.dedup();
                assert!(choices.len() <= 5, "{kind}, {part}: {choices:?}");
            }
        }
    }
}
