//! One scale for several charts of any kind and size.

use canvas_chart::wire::answer;
use serde_json::{Value, json};

fn draw(kind: &str, values: &[f64], chart: Value, scale: Value, height: u32) -> Value {
    let categories: Vec<Value> =
        (0..values.len()).map(|n| json!({ "text": format!("Shop {n}") })).collect();
    let x: Vec<usize> = (0..values.len()).collect();
    let request = json!({
        "op": "draw", "kind": kind, "chart": chart, "base": {}, "width": 400, "height": height, "scale": scale,
        "look": { "colors": {} },
        "data": {
            "categories": categories,
            "series": [{ "name": "Revenue", "values": values, "format": "$#,##0", "x": x }],
        },
    });
    let said: Value = serde_json::from_str(&answer(&request.to_string())).unwrap();
    said["ok"].clone()
}

/// How high above the bottom of the plot the mark of the first value ends, as a part of the plot's height.
fn part(drawing: &Value, bottom: f64, top: f64) -> f64 {
    let y = drawing["spots"][0]["values"][0]["at"][1].as_f64().unwrap();
    (bottom - y) / (bottom - top)
}

#[test]
fn what_a_scale_ends_at_goes_by_no_size() {
    for kind in ["column", "bar", "line", "area", "waterfall", "scatter"] {
        let [small, large] =
            [120, 700].map(|height| draw(kind, &[1400.0, 900.0], json!({}), Value::Null, height));
        assert_eq!(small["scale"], large["scale"], "{kind}");
        let most = match kind {
            // Its steps stand on each other.
            "waterfall" => 2500.0,
            // It begins near its dots, so its steps are smaller.
            "scatter" => 1400.0,
            _ => 1500.0,
        };
        assert_eq!(small["scale"][1], most, "{kind}: {}", small["scale"]);
    }
    let own = draw("column", &[1400.0], json!({ "value": { "max": 5000 } }), Value::Null, 300);
    assert_eq!(own["scale"], json!([0.0, 5000.0]));
    assert!(draw("pie", &[1400.0], json!({}), Value::Null, 300)["scale"].is_null());
}

#[test]
fn the_same_value_is_as_high_in_each_of_them() {
    let scale = json!([0.0, 4000.0]);
    for height in [150, 300, 640] {
        for (kind, chart) in [
            ("column", json!({})),
            ("line", json!({})),
            // The scale is that of all, whatever one of them says by itself.
            ("column", json!({ "value": { "max": 90000 } })),
        ] {
            let one = draw(kind, &[1000.0, 900.0], chart, scale.clone(), height);
            let spot = &one["spots"][0];
            let top = spot["y"].as_f64().unwrap();
            let bottom = top + spot["height"].as_f64().unwrap();
            assert!((part(&one, bottom, top) - 0.25).abs() < 0.01, "{kind} at {height}");
        }
    }
    let said = draw("column", &[1000.0], json!({ "value": { "same": "revenue" } }), scale, 300);
    assert_eq!(said["notes"], json!([]));
}
