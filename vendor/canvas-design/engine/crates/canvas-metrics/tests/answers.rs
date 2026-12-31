//! Questions with answers that were worked out without this engine: by hand in `twelve.json`, and by
//! `oracle.py`, which shares no code with it, in `random.json`. `scripts/metrics-parity.mjs` puts the same
//! questions to the WebAssembly build.

use canvas_metrics::{Engine, Model, Question, TableData};
use serde_json::Value as Json;

fn number(value: &Json) -> Option<f64> {
    match value {
        Json::Array(parts) => Some(parts[1].as_f64()? / parts[2].as_f64()?),
        value => value.as_f64(),
    }
}

/// A period goes by its first day, and a month of the year by its name.
fn plain(value: &Json) -> Json {
    let name = |key| value.get(key).cloned();
    name("from").or(name("name")).unwrap_or_else(|| value.clone())
}

fn same(found: &Json, wanted: &Json) -> bool {
    match (number(found), number(wanted)) {
        // What is only added up is right to the last bit. A division may end one off.
        (Some(a), Some(b)) => a == b || (a - b).abs() <= 1e-12 * a.abs().max(b.abs()),
        (None, None) => plain(found) == *wanted,
        _ => false,
    }
}

fn same_row(found: &Json, wanted: &Json) -> bool {
    let (Some(a), Some(b)) = (found.as_array(), wanted.as_array()) else { return found == wanted };
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
}

fn try_all(file: &str) -> usize {
    let mut asked = 0;
    let mut wrong = 0;
    let all: Json = serde_json::from_str(file).unwrap();
    for set in all.as_array().unwrap_or(&vec![all.clone()]) {
        let lines: Vec<String> = serde_json::from_value(set["model"].clone()).unwrap();
        let mut engine = Engine::new();
        engine.set_model(Model::read(&lines.join("\n")).unwrap()).unwrap();
        for table in set["tables"].as_array().unwrap() {
            let table: TableData = serde_json::from_value(table.clone()).unwrap();
            engine.set_table(table).unwrap();
        }
        for checked in engine.check() {
            assert!(checked.holds, "{checked:?}");
        }
        for case in set["cases"].as_array().unwrap() {
            asked += 1;
            let question: Question = serde_json::from_value(case["question"].clone()).unwrap();
            let found = match engine.ask(&question) {
                Ok(answer) => serde_json::to_value(answer).unwrap(),
                Err(problem) => serde_json::json!({ "problem": problem }),
            };
            let rows = found["rows"].as_array();
            let wanted = case["rows"].as_array().unwrap();
            let codes: Vec<&Json> =
                found["notes"].as_array().into_iter().flatten().map(|n| &n["code"]).collect();
            let notes =
                case["notes"].as_array().is_none_or(|n| n.iter().all(|n| codes.contains(&n)));
            let good = rows.is_some_and(|rows| {
                rows.len() == wanted.len() && rows.iter().zip(wanted).all(|(a, b)| same_row(a, b))
            }) && (case["total"].is_null() || same_row(&found["total"], &case["total"]))
                && notes;
            if !good {
                wrong += 1;
                if wrong <= 5 {
                    let model =
                        if case["name"].is_null() { lines.join("\n") } else { String::new() };
                    eprintln!(
                        "{}\n{model}\n{}\n  found  {found}\n  wanted {} total {}\n",
                        case["name"], case["question"], case["rows"], case["total"]
                    );
                }
            }
        }
    }
    assert_eq!(wrong, 0, "of {asked} answers");
    asked
}

#[test]
fn twelve_metrics_by_hand() {
    assert_eq!(try_all(include_str!("twelve.json")), 12);
}

#[test]
fn random_questions_against_another_program() {
    // More of them than are kept here: METRICS_RANDOM=<a file from oracle.py> cargo test --release.
    match std::env::var("METRICS_RANDOM") {
        Ok(path) => try_all(&std::fs::read_to_string(path).unwrap()),
        Err(_) => try_all(include_str!("random.json")),
    };
}

/// `calendar.json` is plain, so that the pivots of sheets can keep to the same periods and blanks.
#[test]
fn periods_and_blanks() {
    let all: Json = serde_json::from_str(include_str!("calendar.json")).unwrap();
    for set in all["calendars"].as_array().unwrap() {
        let mut engine = Engine::new();
        let text = format!("{}\nn = COUNT(T)", set["calendar"].as_str().unwrap());
        engine.set_model(Model::read(&text).unwrap()).unwrap();
        for day in set["days"].as_array().unwrap() {
            let table = serde_json::json!({
                "name": "T", "columns": [{ "name": "Day", "kind": "date", "values": [day["day"]] }]
            });
            engine.set_table(serde_json::from_value(table).unwrap()).unwrap();
            for (unit, field) in
                [("week", "Week"), ("month", "Month"), ("quarter", "Quarter"), ("year", "Year")]
            {
                for by in [
                    serde_json::json!(format!("Calendar[{field}]")),
                    serde_json::json!({ "field": "T[Day]", "each": unit }),
                ] {
                    let question = serde_json::json!({ "metrics": ["n"], "by": [by] });
                    let question = serde_json::from_value(question).unwrap();
                    let answer = serde_json::to_value(engine.ask(&question).unwrap()).unwrap();
                    let found = &answer["rows"][0][0];
                    assert_eq!(
                        serde_json::json!([found["from"], found["name"]]),
                        day[unit],
                        "{day}"
                    );
                }
            }
        }
    }
    for set in all["blanks"].as_array().unwrap() {
        let mut engine = Engine::new();
        let table = serde_json::json!({
            "name": "T", "columns": [{ "name": "x", "kind": "number", "values": set["values"] }]
        });
        engine.set_table(serde_json::from_value(table).unwrap()).unwrap();
        for what in ["sum", "average", "min", "max", "median", "count", "countunique"] {
            let own =
                serde_json::json!({ "metrics": [{ "name": "m", "is": format!("{what}(T[x])") }] });
            let answer = engine.ask(&serde_json::from_value(own).unwrap()).unwrap();
            let answer = serde_json::to_value(answer).unwrap();
            assert!(same(&answer["rows"][0][0], &set[what]), "{what} of {set}: {answer}");
        }
    }
}
