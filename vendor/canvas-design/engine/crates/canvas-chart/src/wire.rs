//! What a page asks for, as JSON. Every part is read by hand from one `Value`, which keeps the module small and lets a
//! value that is no number stay what it is: not known.
//!
//! - `{ "op": "draw", "kind", "chart", "base", "data", "look", "width", "height", "whole", "room", "spans", "scale" }` answers the drawing, or
//!   `null` for a chart that has no picture yet.
//! - `{ "op": "trend", "values", "look", "width", "height" }` answers the small line under a number, or `null`.
//! - `{ "op": "settings", "kind", "divided" }` answers the settings that a menu can offer for a kind. `divided` is one small
//!   chart for each value of a field.
//! - `{ "op": "lines", "kind", "chart", "base", "data" }` answers what each line across the plot would say now.
//! - `{ "op": "mark", "line", "words" }` answers the parts of a mark's line, with other words when they are given.
//! - `{ "op": "rules", "kind", "chart", "base", "data" }` answers what each rule of a callout says now.
//!
//! `docs/CHARTS.md` has what goes into `data`.

use std::collections::BTreeMap;

use canvas_chart_callouts::{Category, Data, Series, Shape, Value};
use canvas_chart_file::{Fields, Kind, with_base};
use canvas_values::files::Way;
use canvas_values::{CellValue, Rgb};
use serde_json::{Value as Json, json};

use crate::file::About;
use crate::{ChartStyle, Facts, Frame, Look, Theme, draw_chart, spark};

fn text(json: &Json, key: &str) -> Option<String> {
    json.get(key)?.as_str().map(str::to_string)
}

fn is(json: &Json, key: &str) -> bool {
    json.get(key).and_then(Json::as_bool) == Some(true)
}

fn all<'a>(json: &'a Json, key: &str) -> impl Iterator<Item = &'a Json> {
    json.get(key).and_then(Json::as_array).into_iter().flatten()
}

fn value(json: &Json) -> Value {
    match json {
        Json::Null => Value::Blank,
        _ => json.as_f64().map_or(Value::Unknown, Value::Known),
    }
}

fn values(json: &Json, key: &str) -> Vec<Value> {
    all(json, key).map(value).collect()
}

fn fields(json: &Json, key: &str) -> Fields {
    json.get(key).and_then(Json::as_object).cloned().unwrap_or_default()
}

fn facts(json: &Json) -> Facts {
    let called = |one: &Json| {
        let text = text(one, "text").or_else(|| text(one, "name")).unwrap_or_default();
        (self::text(one, "name").unwrap_or_else(|| text.clone()), text)
    };
    let categories: Vec<Category> = all(json, "categories")
        .map(|one| {
            let (name, text) = called(one);
            Category {
                name,
                text,
                order: one.get("order").and_then(Json::as_i64),
                is_rest: is(one, "rest"),
                is_partial: is(one, "partial"),
                parts: self::text(one, "group").zip(self::text(one, "own")),
                edges: one
                    .get("edges")
                    .map(|own| [0, 1].map(|at| own.get(at)?.as_str().map(str::to_string))),
                day: self::text(one, "day").and_then(|day| {
                    let mut parts = day.split('-').map(|part| part.parse().ok());
                    Some([parts.next()??, parts.next()??, parts.next()??])
                }),
            }
        })
        .collect();
    let totals =
        all(json, "categories").enumerate().filter(|(_, one)| is(one, "total")).map(|(at, _)| at);
    let names = json.get("names").unwrap_or(&Json::Null);
    let name = |key: &str| text(names, key).unwrap_or_default();
    Facts {
        data: Data {
            shape: Shape::Plain,
            category_field: text(json, "categoryField"),
            series_field: text(json, "seriesField"),
            totals: totals.collect(),
            categories,
            series: all(json, "series")
                .map(|one| {
                    let (name, text) = called(one);
                    let (values, targets) = (values(one, "values"), values(one, "targets"));
                    Series { name, text, values, targets }
                })
                .collect(),
            targets: values(json, "targets"),
            only: all(json, "only")
                .filter_map(|one| {
                    Some((one.get(0)?.as_str()?.into(), one.get(1)?.as_str()?.into()))
                })
                .collect(),
        },
        series: all(json, "series")
            .map(|one| About {
                format: text(one, "format"),
                good: match text(one, "good").as_deref() {
                    Some("up") => Some(Way::Up),
                    Some("down") => Some(Way::Down),
                    _ => None,
                },
                x: values(one, "x"),
                sizes: values(one, "sizes"),
                lows: values(one, "lows"),
            })
            .collect(),
        names: [name("across"), name("up"), name("size")],
        target: name("target"),
        x_format: text(json, "xFormat"),
        size_format: text(json, "sizeFormat"),
    }
}

fn look(json: &Json) -> Look {
    let colors: BTreeMap<String, Rgb> = fields(json, "colors")
        .into_iter()
        .filter_map(|(name, hex)| Some((name, hex.as_str()?.parse().ok()?)))
        .collect();
    let theme = if is(json, "dark") { Theme::Dark } else { Theme::Light };
    Look::new(&ChartStyle::default(), &text(json, "font").unwrap_or_default(), &colors, theme)
}

fn span(json: Option<&Json>) -> Option<(f64, f64)> {
    let end = |at: usize| json?.get(at)?.as_f64();
    end(0).zip(end(1))
}

fn answered(request: &Json) -> Result<Json, String> {
    let side = |key: &str| request.get(key).and_then(Json::as_f64).unwrap_or(0.0);
    let kind = || {
        let word = text(request, "kind").unwrap_or_default();
        Kind::from_word(&word).ok_or(format!("There is no kind of chart called {word}."))
    };
    let (chart, base) = (fields(request, "chart"), fields(request, "base"));
    let given = |key: &str| request.get(key).unwrap_or(&Json::Null);
    match given("op").as_str() {
        Some("draw") => {
            let room = |at: usize| given("room").get(at).and_then(Json::as_f64);
            let frame = Frame {
                width: side("width"),
                height: side("height"),
                whole: is(request, "whole"),
                room: room(0).zip(room(1)),
                spans: [0, 1].map(|side| span(given("spans").get(side))),
                scale: span(request.get("scale")),
            };
            let (facts, look) = (facts(given("data")), look(given("look")));
            let drawing = draw_chart(kind()?, &chart, &base, &facts, &look, frame);
            serde_json::to_value(drawing).map_err(|error| error.to_string())
        }
        Some("trend") => {
            let cells: Vec<CellValue> = values(request, "values")
                .iter()
                .map(|value| match value {
                    Value::Known(n) => CellValue::number(*n),
                    Value::Blank => CellValue::Blank,
                    Value::Unknown => CellValue::error(canvas_values::ErrorCode::Value),
                })
                .collect();
            Ok(json!(spark(&cells, &look(given("look")), side("width"), side("height"))))
        }
        Some("rules") => {
            let kind = kind()?;
            let facts = facts(given("data"));
            Ok(crate::file::rules(kind, &with_base(&chart, &base), facts))
        }
        Some("lines") => {
            let kind = kind()?;
            let facts = facts(given("data"));
            Ok(crate::file::levels(kind, &with_base(&chart, &base), facts))
        }
        Some("settings") => Ok(crate::offers::settings(kind()?, is(request, "divided"))),
        Some("mark") => {
            crate::offers::mark(&text(request, "line").unwrap_or_default(), text(request, "words"))
        }
        _ => Err("This version does not know what is asked.".into()),
    }
}

/// Answers a request with `{ "ok": … }` or `{ "error": "a sentence" }`.
pub fn answer(request: &str) -> String {
    let read = serde_json::from_str::<Json>(request).map_err(|error| error.to_string());
    match read.and_then(|request| answered(&request)) {
        Ok(ok) => json!({ "ok": ok }),
        Err(error) => json!({ "error": error }),
    }
    .to_string()
}
