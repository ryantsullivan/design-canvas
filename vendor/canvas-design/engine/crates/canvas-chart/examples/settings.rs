//! Draws charts from the shared settings, as a page asks for them, into one HTML page to look at.
//!
//!   cargo run -p canvas-chart --example settings -- out/settings.html

use canvas_chart::wire::answer;
use serde_json::{Value, json};

const LIGHT: &str = include_str!("../tests/neutral/kit.json");

fn main() {
    let path = std::env::args().nth(1).expect("the file to write");
    let kit: Value = serde_json::from_str(LIGHT).expect("the kit");
    let mut page = String::from(
        "<!doctype html><meta charset=utf-8><style>body{margin:0;font-family:sans-serif;font-size:12px}section{display:flex;flex-wrap:wrap;gap:16px;padding:16px}.dark{background:#1e1e1c;color:#eee}figure{margin:0;border:1px solid #8884;max-width:min-content}figcaption{padding:4px}</style>",
    );
    for theme in ["light", "dark"] {
        page += &format!("<section class={theme}>");
        for (kind, chart, data, (width, height)) in charts() {
            let look = json!({ "font": "Inter", "colors": kit[theme], "dark": theme == "dark" });
            let request = json!({ "op": "draw", "kind": kind, "chart": chart, "data": data, "look": look, "width": width, "height": height, "whole": true });
            let answer: Value = serde_json::from_str(&answer(&request.to_string())).expect("JSON");
            let drawing = &answer["ok"];
            let words = |key: &str| {
                let all = drawing[key].as_array().into_iter().flatten();
                all.map(|one| one["why"].as_str().or(one.as_str()).unwrap_or_default().to_string())
                    .collect::<Vec<_>>()
                    .join(" ")
            };
            page += &format!(
                "<figure>{}<figcaption>{kind} {} {} {}</figcaption></figure>",
                drawing["svg"].as_str().unwrap_or(&answer.to_string()),
                words("notes"),
                words("hidden"),
                answer["error"].as_str().unwrap_or_default()
            );
        }
        page += "</section>";
    }
    std::fs::write(path, page).expect("the page is written");
}

const MONTHS: [&str; 12] =
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

fn months(n: usize) -> Value {
    (0..n)
        .map(|at| json!({ "name": format!("2026-{:02}", at + 1), "text": format!("{} 2026", MONTHS[at]), "order": at }))
        .collect()
}

fn names(names: &[&str]) -> Value {
    names.iter().map(|text| json!({ "text": text })).collect()
}

fn charts() -> Vec<(&'static str, Value, Value, (f64, f64))> {
    let money = "$#,##0";
    let sales =
        [412e3, 398e3, 455e3, 372e3, 501e3, 560e3, 612e3, 590e3, 480e3, 455e3, 520e3, 688e3];
    let year = json!({ "categoryField": "Calendar[Month]", "categories": months(12), "series": [{ "name": "revenue", "text": "Revenue", "format": money, "values": sales }] });
    let shops = ["Harbor", "Old Mill", "Station", "Market Square"];
    let by_shop: Value = shops
        .iter()
        .enumerate()
        .map(|(i, name)| json!({ "name": name, "text": name, "format": money, "values": sales.map(|n| n * (0.5 + 0.22 * i as f64) + (i as f64) * 9e3) }))
        .collect();
    let lines = json!({ "categoryField": "Calendar[Month]", "seriesField": "Shops[Shop]", "categories": months(12), "series": by_shop });
    let steps = json!({ "categoryField": "Lines[Line]",
        "categories": [{ "text": "Gross sales" }, { "text": "Discounts" }, { "text": "Returns" }, { "text": "Goods" }, { "text": "Wages" }, { "text": "Rent" }, { "text": "Energy" }, { "text": "Profit", "total": true }],
        "series": [{ "name": "Amount", "format": money, "values": [2_480_000, -180_000, -95_000, -910_000, -520_000, -240_000, -65_000, 470_000] }] });
    let ranked = json!({ "categoryField": "Shops[Shop]", "categories": [{ "text": "Harbor" }, { "text": "Old Mill" }, { "text": "Station" }, { "text": "Market Square" }, { "text": "Airport" }, { "text": "21 others", "rest": true }],
        "series": [{ "name": "Revenue", "format": money, "values": [912_000, 744_000, 690_000, 512_000, 333_000, 1_204_000] }] });
    let target = json!({ "categoryField": "Shops[Shop]", "names": { "target": "Target" }, "categories": names(&["Harbor", "Old Mill", "Station", "Market Square"]),
        "series": [{ "name": "Revenue", "format": money, "values": [912_000, 744_000, 690_000, 512_000], "targets": [850_000, 800_000, 690_000, 600_000] }] });
    let two = json!({ "categoryField": "Calendar[Year]", "seriesField": "Shops[Shop]", "categories": [{ "name": "2025", "text": "2025", "order": 2025 }, { "name": "2026", "text": "2026", "order": 2026 }],
        "series": [{ "name": "Harbor", "format": money, "values": [612_000, 912_000] }, { "name": "Old Mill", "format": money, "values": [790_000, 744_000] }, { "name": "Station", "format": money, "values": [655_000, 690_000] }, { "name": "Market Square", "format": money, "values": [505_000, 512_000] }] });
    let combo = json!({ "categoryField": "Calendar[Month]", "categories": months(8), "series": [{ "name": "Revenue", "format": money, "values": sales[..8] }, { "name": "Margin", "format": "0.0%", "values": [0.31, 0.29, 0.33, 0.27, 0.36, 0.38, 0.41, 0.37] }] });
    let funnel = json!({ "categoryField": "Stage", "categories": names(&["Visits", "Baskets", "Checkouts", "Orders", "Second order"]), "series": [{ "name": "People", "format": "#,##0", "values": [48_200, 12_900, 8_410, 6_020, 640] }] });
    let dots = |n: usize| -> Vec<f64> {
        (0..14).map(|i| ((i * 37 + n * 11) % 23) as f64 / 23.0).collect()
    };
    let scatter = json!({ "names": { "across": "Footfall", "up": "Revenue", "size": "Staff" }, "xFormat": "#,##0", "sizeFormat": "#,##0",
        "categories": (0..14).map(|i| json!({ "text": format!("Shop {i}") })).collect::<Vec<_>>(),
        "series": [{ "name": "Revenue", "format": money, "values": dots(1).iter().map(|n| n * 9e5 + 1e5).collect::<Vec<_>>(), "x": dots(4).iter().map(|n| n * 9e3 + 1e3).collect::<Vec<_>>(), "sizes": dots(9).iter().map(|n| n * 30.0 + 2.0).collect::<Vec<_>>() }] });
    let size = (460.0, 280.0);
    let small = (240.0, 160.0);
    let full = json!({ "title": "From sales to profit", "marks": { "net": "subtotal after Returns \"Net sales\"", "start": "total first", "why": "callout \"biggest drop\" \"{name} takes {change}\"" } });
    let full = {
        let mut full = full;
        full["marks"]["why"] = json!("callout biggest drop \"{name} takes {change}\"");
        full["labels"] = json!({ "show": "all" });
        full
    };
    vec![
        ("waterfall", full.clone(), steps.clone(), (560.0, 320.0)),
        ("waterfall", full, steps.clone(), small),
        ("waterfall", json!({}), steps, size),
        (
            "line",
            json!({ "title": "Revenue", "marks": { "top": "callout highest", "low": "callout biggest drop \"{month}: {change}\"", "goal": "line 500000 \"Goal\"" } }),
            year.clone(),
            size,
        ),
        (
            "line",
            json!({ "title": "Revenue", "marks": { "top": "callout highest", "low": "callout lowest", "goal": "line average" } }),
            year.clone(),
            small,
        ),
        ("line", json!({}), lines.clone(), size),
        ("line", json!({}), lines.clone(), small),
        (
            "line",
            json!({ "category": { "only": "ends" }, "labels": { "show": "ends" } }),
            two.clone(),
            size,
        ),
        (
            "line",
            json!({ "category": { "only": "ends" }, "labels": { "show": "ends" } }),
            lines.clone(),
            (320.0, 260.0),
        ),
        (
            "column",
            json!({ "labels": { "show": "extremes" }, "marks": { "a": "line average", "b": "callout highest \"Best month yet\"" } }),
            year.clone(),
            size,
        ),
        (
            "column",
            json!({ "stack": "stacked", "labels": { "totals": true }, "marks": { "a": "callout highest" } }),
            lines.clone(),
            size,
        ),
        ("column", json!({ "stack": "share" }), lines.clone(), size),
        ("area", json!({ "stack": "share" }), lines.clone(), size),
        ("area", json!({ "stack": "stacked" }), lines, size),
        (
            "bar",
            json!({ "labels": { "show": "all" }, "marks": { "a": "callout highest \"Our largest\"", "b": "line average" } }),
            ranked.clone(),
            size,
        ),
        ("bar", json!({}), target.clone(), size),
        (
            "column",
            json!({ "marks": { "a": "callout first below target \"{name} missed by {gap}\"" } }),
            target,
            size,
        ),
        ("combo", json!({}), combo, size),
        (
            "doughnut",
            json!({ "marks": { "a": "callout highest \"{name} has {share}\"" }, "labels": { "show": "all", "say": ["share"] } }),
            ranked.clone(),
            size,
        ),
        ("pie", json!({ "labels": { "show": "all", "say": ["name", "share"] } }), ranked, size),
        ("funnel", json!({}), funnel.clone(), size),
        ("funnel", json!({}), funnel, small),
        ("scatter", json!({ "labels": { "show": "all", "say": ["name"] } }), scatter.clone(), size),
        ("bubble", json!({}), scatter, size),
        (
            "line",
            json!({ "curve": { "*": "smooth" }, "markers": { "*": true }, "marks": { "a": "trend" } }),
            year,
            small,
        ),
    ]
}
