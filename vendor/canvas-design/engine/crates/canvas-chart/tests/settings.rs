//! Charts from the shared settings, as a page asks for them.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn ask(kind: &str, chart: Value, data: Value, size: (f64, f64)) -> Value {
    let kit: Value = serde_json::from_str(include_str!("neutral/kit.json")).unwrap();
    let look = json!({ "font": "Inter", "colors": kit["light"] });
    let request = json!({ "op": "draw", "kind": kind, "chart": chart, "data": data, "look": look, "width": size.0, "height": size.1 });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert!(answer["error"].is_null(), "{answer}");
    answer["ok"].clone()
}

fn drawn(kind: &str, chart: Value, data: Value) -> Value {
    ask(kind, chart, data, (560.0, 320.0))
}

fn series(values: Value) -> Value {
    json!({ "name": "Revenue", "format": "$#,##0", "values": values })
}

fn months(values: Value) -> Value {
    let count = values.as_array().unwrap().len();
    let categories: Vec<Value> = (0..count)
        .map(|at| json!({ "name": format!("2026-{:02}", at + 1), "text": format!("M{}", at + 1), "order": at }))
        .collect();
    json!({ "categoryField": "Calendar[Month]", "categories": categories, "series": [series(values)] })
}

fn shops(names: &[&str], values: Value) -> Value {
    let categories: Vec<Value> = names.iter().map(|name| json!({ "text": name })).collect();
    json!({ "categoryField": "Shops[Shop]", "categories": categories, "series": [series(values)] })
}

fn steps() -> Value {
    let mut data = shops(
        &["Sales", "Returns", "Goods", "Profit"],
        json!([1_000_000, -100_000, -600_000, 300_000]),
    );
    data["categories"][3]["total"] = json!(true);
    data
}

fn labels(drawing: &Value) -> Vec<&str> {
    drawing["spots"].as_array().unwrap().iter().map(|s| s["label"].as_str().unwrap()).collect()
}

fn notes(drawing: &Value) -> Vec<&str> {
    drawing["notes"].as_array().unwrap().iter().filter_map(Value::as_str).collect()
}

fn says(drawing: &Value, words: &str) -> bool {
    drawing["svg"].as_str().unwrap().contains(&format!(">{words}<"))
}

#[test]
fn a_subtotal_is_a_bar_with_the_sum_so_far_and_belongs_to_the_row_before_it() {
    let chart = json!({ "marks": { "net": "subtotal after Returns \"Net sales\"" }, "labels": { "show": "all" } });
    let drawing = drawn("waterfall", chart, steps());
    assert_eq!(labels(&drawing), ["Sales", "Returns", "Net sales", "Goods", "Profit"]);
    let spots = &drawing["spots"];
    assert_eq!(spots[2]["values"][0]["text"], "$900,000");
    assert_eq!((&spots[2]["index"], &spots[2]["made"]), (&json!(1), &json!(true)));
    assert_eq!((&spots[4]["index"], &spots[4]["made"]), (&json!(3), &Value::Null));
    assert!(says(&drawing, "$900K") && notes(&drawing).is_empty(), "{:?}", notes(&drawing));
    // A step that is gone takes its subtotal along, with a reason.
    let gone = json!({ "marks": { "net": "subtotal after Discounts" } });
    let gone = drawn("waterfall", gone, steps());
    assert_eq!(notes(&gone), ["Subtotal is not drawn. Discounts is not on the chart now."]);
}

#[test]
fn no_rule_takes_a_subtotal_for_a_second_highest() {
    let chart = json!({ "marks": { "net": "subtotal after Sales", "top": "callout highest" } });
    let drawing = drawn("waterfall", chart, steps());
    assert_eq!(drawing["callouts"][0]["text"], "Sales: $1M");
}

#[test]
fn callouts_stay_in_the_picture_and_off_the_bars() {
    let data = months(json!([400, 300, 700, 200, 650, 500]));
    let chart = json!({ "marks": { "a": "callout highest \"Best: {value}\"", "b": "callout biggest drop", "c": "callout at Month = 2030-01" } });
    for size in [(560.0, 320.0), (300.0, 180.0), (160.0, 110.0)] {
        for kind in ["column", "bar", "line", "area"] {
            let drawing = ask(kind, chart.clone(), data.clone(), size);
            let callouts = drawing["callouts"].as_array().unwrap();
            assert_eq!(callouts.len(), 2, "{kind} {size:?}");
            assert_eq!(callouts[0]["text"], "Best: $700");
            assert_eq!(callouts[1]["index"], 3);
            for one in callouts {
                let of = |key: &str| one[key].as_f64().unwrap();
                assert!(of("x") >= -3.0 && of("x") + of("width") <= size.0 + 3.0, "{kind} {one}");
                assert!(of("y") >= -3.0 && of("y") + of("height") <= size.1 + 3.0, "{kind} {one}");
            }
            assert_eq!(drawing["hidden"][0]["why"], "2030-01 is not on the chart now.");
            assert!(drawing["alt"].as_str().unwrap().contains("Best: $700"));
        }
    }
}

#[test]
fn lines_stand_at_their_numbers_and_never_at_a_guess() {
    let chart = |line: &str| json!({ "marks": { "a": line } });
    let data = months(json!([100, 200, 600]));
    let of = |line: &str| drawn("column", chart(line), data.clone());
    assert!(says(&of("line average"), "Average $300"));
    assert!(says(&of("line median"), "Median $200"));
    // The axis goes on to a line above all bars.
    assert!(says(&of("line 900 \"Goal\""), "Goal $900"));
    assert_eq!(notes(&of("line target")), ["The chart has no target, so there is no line for it."]);
    let unknown = months(json!([100, { "error": "bad_value" }, 600]));
    let unknown = drawn("column", chart("line average"), unknown);
    assert!(notes(&unknown).contains(&"A value is an error, so the average is not known."));
}

#[test]
fn before_and_after_is_the_first_and_the_last_with_both_values() {
    let mut data = months(json!([100, 500, 300]));
    data["series"].as_array_mut().unwrap().push(json!({ "name": "Costs", "values": [80, 20, 90] }));
    let chart = json!({ "category": { "only": "ends" }, "labels": { "show": "ends" } });
    let drawing = drawn("line", chart, data);
    assert_eq!(labels(&drawing), ["M1", "M3"]);
    assert_eq!(drawing["spots"][1]["index"], 2);
    assert!(says(&drawing, "$100") && says(&drawing, "Revenue $300") && says(&drawing, "Costs 90"));
    assert_eq!(drawing["legend"], "none");
}

#[test]
fn an_order_keeps_the_rest_last_and_the_rows_known() {
    let mut data = shops(&["A", "B", "C", "7 others"], json!([1, 3, 2, 9]));
    data["categories"][3]["rest"] = json!(true);
    let drawing = drawn("bar", json!({ "sort": "down" }), data);
    assert_eq!(labels(&drawing), ["B", "C", "A", "7 others"]);
    let rows: Vec<i64> =
        drawing["spots"].as_array().unwrap().iter().map(|s| s["index"].as_i64().unwrap()).collect();
    assert_eq!(rows, [1, 2, 0, 3]);
}

#[test]
fn targets_are_in_sight_and_under_the_pointer() {
    let mut data = shops(&["A", "B"], json!([80, 120]));
    data["series"][0]["targets"] = json!([200, 100]);
    data["names"] = json!({ "target": "Goal" });
    let chart = json!({ "marks": { "a": "callout first below target \"{name}: {gap}\"" } });
    let drawing = drawn("bar", chart, data);
    let values = &drawing["spots"][0]["values"];
    assert_eq!((&values[1]["text"], &values[1]["entry"]), (&json!("$200"), &json!(1)));
    assert_eq!(drawing["entries"][1]["name"], "Goal");
    assert!(values[1]["at"][0].as_f64() > values[0]["at"][0].as_f64());
}

#[test]
fn a_line_with_percentages_gets_a_scale_of_its_own() {
    let mut data = months(json!([100_000, 200_000]));
    let margin = json!({ "name": "Margin", "format": "0.0%", "values": [0.2, 0.4] });
    data["series"].as_array_mut().unwrap().push(margin);
    let drawing = drawn("combo", json!({}), data.clone());
    assert!(says(&drawing, "40%") && says(&drawing, "$200K"));
    let same = drawn("combo", json!({ "axis": { "Margin": "value" } }), data);
    assert!(!says(&same, "40%"));
}

#[test]
fn numbers_follow_what_the_person_chose() {
    let data = months(json!([1_250_000, 2_500_000]));
    let all = |numbers: Value| {
        drawn("column", json!({ "labels": { "show": "all" }, "numbers": numbers }), data.clone())
    };
    assert!(says(&all(json!({})), "$1.25M"));
    assert!(says(&all(json!({ "unit": "thousands", "decimals": 0 })), "$1,250K"));
    assert!(says(&all(json!({ "decimals": 2 })), "$1,250,000.00"));
}

#[test]
fn what_is_not_drawn_yet_is_said() {
    let data = months(json!([1, 2, 3]));
    let chart =
        json!({ "missing": "line", "marks": { "a": "trend" }, "value": { "scale": "log" } });
    let drawing = drawn("line", chart, data.clone());
    assert_eq!(notes(&drawing).len(), 3, "{:?}", notes(&drawing));
    // Another chart than was asked for is never drawn in its place.
    assert!(drawn("line", json!({ "rank": true }), data.clone()).is_null());
    assert!(drawn("treemap", json!({}), data).is_null());
}

#[test]
fn a_funnel_says_which_part_of_the_first_is_left() {
    let data = shops(&["Visits", "Orders"], json!([200, 50]));
    let drawing = drawn("funnel", json!({}), data);
    assert_eq!(drawing["spots"][1]["values"][0]["share"], "25%");
    let below = drawn("funnel", json!({}), shops(&["Visits", "Orders"], json!([200, -50])));
    assert!(below["spots"].as_array().unwrap().is_empty());
}

#[test]
fn bubbles_say_their_three_numbers_and_leave_out_what_has_no_size() {
    let mut data = shops(&["A", "B", "C"], json!([10, 20, 30]));
    data["names"] = json!({ "across": "Visits", "up": "Revenue", "size": "Staff" });
    data["series"][0]["x"] = json!([1, 2, 3]);
    data["series"][0]["sizes"] = json!([4, null, 6]);
    let drawing = drawn("bubble", json!({}), data);
    assert_eq!(labels(&drawing), ["C", "A"]);
    let values = drawing["spots"][0]["values"].as_array().unwrap();
    let said: Vec<_> = values.iter().map(|v| (v["name"].as_str(), v["text"].as_str())).collect();
    let is = |name, text| (Some(name), Some(text));
    assert_eq!(said, [is("Visits", "3"), is("Revenue", "$30"), is("Staff", "6")]);
    assert_eq!(notes(&drawing), ["1 bubble has no size, or one below zero, not drawn."]);
}

#[test]
fn nothing_breaks_at_any_size() {
    let kinds = [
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
    let chart = json!({ "labels": { "show": "all", "totals": true }, "legend": { "place": "ends" }, "marks": { "a": "callout highest", "b": "line average", "c": "subtotal after first" } });
    for values in
        [json!([]), json!([null, null]), json!([5]), json!([0, 0]), json!([1e12, -3, "x", null])]
    {
        for kind in kinds {
            for size in [(0.0, 0.0), (90.0, 60.0), (400.0, 90.0), (90.0, 400.0), (2000.0, 900.0)] {
                for stack in ["none", "stacked", "share"] {
                    let mut chart = chart.clone();
                    chart["stack"] = json!(stack);
                    let drawing = ask(kind, chart, months(values.clone()), size);
                    let svg = drawing["svg"].as_str().unwrap();
                    assert!(
                        !svg.contains("NaN") && !svg.contains("inf"),
                        "{kind} {size:?} {values}"
                    );
                }
            }
        }
    }
}

#[test]
fn the_menu_of_rules_says_what_each_would_say() {
    let request = json!({ "op": "rules", "kind": "line", "data": months(json!([3, 1, 2])) });
    let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    assert_eq!(answer["ok"][0], json!({ "rule": "highest", "says": "M1: $3" }));
    assert_eq!(answer["ok"][6]["why"], "The chart has no target.");
}

#[test]
fn a_doughnut_has_its_total_in_the_middle_only_when_asked() {
    let draw = |chart| ask("doughnut", chart, months(json!([3000, 1000])), (300.0, 300.0));
    let is_said = |drawing: &Value| drawing["svg"].as_str().unwrap().contains(">$4,000<");
    assert!(!is_said(&draw(json!({}))));
    let asked = draw(json!({ "pie": { "middle": "total" } }));
    assert!(is_said(&asked), "{asked}");
    assert_eq!(asked["notes"], json!([]));
}

#[test]
fn a_small_change_is_no_steep_climb_from_before_to_after() {
    let rise = |to: f64| {
        let chart = json!({ "category": { "only": "ends" }, "labels": { "show": "ends" } });
        let drawing = drawn("line", chart, months(json!([100.0, to])));
        let height = |at: usize| drawing["spots"][at]["values"][0]["at"][1].as_f64().unwrap();
        height(0) - height(1)
    };
    assert!((0.0..30.0).contains(&rise(100.5)), "{}", rise(100.5));
    assert!(rise(150.0) > 80.0, "{}", rise(150.0));
}

#[test]
fn a_name_at_the_end_of_a_line_has_its_color_where_there_are_several() {
    let dots = |names: &[&str]| {
        let mut data = months(json!([1, 2, 3]));
        data["series"] =
            names.iter().map(|name| json!({ "name": name, "values": [1, 2, 3] })).collect();
        let drawing = drawn("line", json!({ "legend": "ends" }), data);
        drawing["svg"].as_str().unwrap().matches("<circle").count()
    };
    assert_eq!(dots(&["Sales", "Cost"]) - 2 * dots(&["Sales"]), 2);
}

#[test]
fn the_legend_of_a_pie_goes_by_the_room_and_not_by_the_picture_that_it_makes_smaller() {
    let kit: Value = serde_json::from_str(include_str!("neutral/kit.json")).unwrap();
    let legend = |size: (f64, f64), room: Value| {
        let data = shops(&["Old Mill", "Harbour"], json!([3, 5]));
        let look = json!({ "font": "Inter", "colors": kit["light"] });
        let request = json!({ "op": "draw", "kind": "pie", "data": data, "look": look, "width": size.0, "height": size.1, "room": room });
        let answer: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
        answer["ok"]["legend"].clone()
    };
    // A widget of 320 by 240: the picture beside a legend is 200 wide, and the one above it 160 high.
    for size in [(320.0, 240.0), (200.0, 240.0), (320.0, 160.0)] {
        assert_eq!(legend(size, json!([320, 240])), "right");
    }
    assert_eq!(legend((200.0, 240.0), Value::Null), "bottom");
}
