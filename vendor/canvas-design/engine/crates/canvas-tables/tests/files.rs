//! Real files all the way to an answer of the metrics engine.

use std::path::Path;

use canvas_metrics::{Engine, Kind, Model, Question, TableData};
use canvas_source::{discover, format_of};
use canvas_tables::{Loaded, read, settle};
use canvas_values::files::{DataType, SourceFile};
use serde_json::{Value, json};

/// Writes a file and reads it as a table named T, with columns whose type is settled here.
fn load(path: &str, content: &str, settled: &[(&str, DataType)]) -> Loaded {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(path), content).unwrap();
    load_from(dir.path(), path, settled)
}

fn load_from(root: &Path, path: &str, settled: &[(&str, DataType)]) -> Loaded {
    let source = SourceFile {
        path: path.into(),
        format: format_of(path).unwrap(),
        delimiter: None,
        decimal: None,
        skip: None,
        sheet: None,
        other: Default::default(),
    };
    let mut from = discover(root, &source, &[]).unwrap().reads(&[]);
    for (name, kind) in settled {
        from.columns.iter_mut().find(|c| c.name == *name).unwrap().kind = *kind;
    }
    read(root, &from, "T").unwrap()
}

fn kinds(table: &TableData) -> Vec<Kind> {
    table.columns.iter().map(|c| c.kind).collect()
}

fn ask(table: TableData, model: &str, question: Value) -> Value {
    let mut engine = Engine::new();
    engine.set_table(table).unwrap();
    engine.set_model(Model::read(model).unwrap()).unwrap();
    let question: Question = serde_json::from_value(question).unwrap();
    serde_json::to_value(engine.ask(&question).unwrap()).unwrap()["rows"].clone()
}

#[test]
fn what_somebody_said_about_a_column_counts() {
    let dir = tempfile::tempdir().unwrap();
    let csv =
        "Placed;Price;Code;Weight;Paid\n03/04/2027;1,250;007;n/a;yes\n05/04/2027;0,75;8;2,5;no\n";
    std::fs::write(dir.path().join("a.csv"), csv).unwrap();
    let source = SourceFile {
        path: "a.csv".into(),
        format: format_of("a.csv").unwrap(),
        delimiter: None,
        decimal: None,
        skip: None,
        sheet: None,
        other: Default::default(),
    };
    let found = discover(dir.path(), &source, &[]).unwrap();
    let names = |settled: &canvas_tables::Settled| -> Vec<String> {
        settled.doubts.iter().map(|(name, _)| name.clone()).collect()
    };
    assert_eq!(names(&settle(&found, "T", &[])), ["Placed", "Price", "Code"]);

    let model = r#"
column T[Placed] is date, day first
column t[price] is number, decimal comma
column T[Weight] is number, decimal comma, empty "N/A"
column T[Gone] is text
column Other[Code] is number
value = SUM(T[Price])
weight = SUM(T[Weight])
"#;
    let settled = settle(&found, "T", &Model::read(model).unwrap().columns);
    assert_eq!(names(&settled), ["Code"]);
    assert_eq!(settled.notes.len(), 1);
    let Loaded { table, notes } = read(dir.path(), &settled.reads, "T").unwrap();
    assert!(notes.is_empty(), "{notes:?}");
    let question = json!({ "metrics": ["value", "weight"], "by": ["T[Placed]"] });
    assert_eq!(
        ask(table, model, question),
        json!([["2027-04-03", 1.25, null], ["2027-04-05", 0.75, 2.5]])
    );
}

#[test]
fn csv_and_json_give_the_same_answer_to_the_cent() {
    let csv = "Shop,Day,Revenue\nHarbor,2026-01-31,$0.10\nHarbor,2026-02-01,$0.20\n\
               Old Mill,2026-02-28,\"$1,200.05\"\n,2026-02-28,$1.00\nOld Mill,2026-02-28,\n";
    let json = r#"[{"Shop":"Harbor","Day":"2026-01-31","Revenue":0.1},
        {"Shop":"Harbor","Day":"2026-02-01","Revenue":0.2},
        {"Shop":"Old Mill","Day":"2026-02-28","Revenue":1200.05},
        {"Day":"2026-02-28","Revenue":1.00},{"Shop":"Old Mill","Day":"2026-02-28"}]"#;
    for (path, content) in [("a.csv", csv), ("a.json", json)] {
        let Loaded { table, notes } = load(path, content, &[]);
        assert!(notes.is_empty(), "{notes:?}");
        assert_eq!(kinds(&table), [Kind::Text, Kind::Date, Kind::Number]);
        let model = "table T from t date:Day\nrevenue = SUM(T[Revenue])\nrows = COUNT(T)";
        let by = |by: &str| {
            ask(table.clone(), model, json!({ "metrics": ["revenue", "rows"], "by": [by] }))
        };
        assert_eq!(
            by("T[Shop]"),
            json!([["Harbor", 0.3, 2], ["Old Mill", 1200.05, 2], [null, 1.0, 1]])
        );
        let months = by("Calendar[Month]");
        assert_eq!(months[0][1], json!(0.1));
        assert_eq!(months[1][1], json!(1201.25));
    }
}

#[test]
fn a_value_that_does_not_fit_makes_its_sum_an_error_and_is_named() {
    use DataType::{Boolean, Date, Number};
    let csv = "Shop,Units,Day,Open,At\nA,1,2026-01-01,true,2026-01-01T10:00:00\n\
               A,2,soon,maybe,2026-01-02T11:30:05\nB,many,2026-01-03,false,later\nB,4,,,\n";
    let settled = [("Units", Number), ("Day", Date), ("Open", Boolean), ("At", Date)];
    let Loaded { table, notes } = load("a.csv", csv, &settled);
    assert_eq!(kinds(&table), [Kind::Text, Kind::Number, Kind::Date, Kind::Bool, Kind::DateTime]);
    assert_eq!(notes.len(), 4, "{notes:?}");
    assert!(notes.contains(&"Units: `many` in row 3 is not a number".to_string()), "{notes:?}");
    let model = "table T from t date:Day\nunits = SUM(T[Units])\nrows = COUNT(T)";
    let by = |metric: &str, by: &str| {
        ask(table.clone(), model, json!({ "metrics": [metric], "by": [by] }))
    };
    assert_eq!(by("units", "T[Shop]"), json!([["A", 3], ["B", { "error": "bad_value" }]]));
    let of = |name: &str| {
        let column = table.columns.iter().find(|c| c.name == name).unwrap();
        serde_json::to_value(column).unwrap()["values"].clone()
    };
    let bad = json!({ "error": "#VALUE!" });
    assert_eq!(of("Day"), json!(["2026-01-01", bad, "2026-01-03", null]));
    assert_eq!(of("Open"), json!([true, bad, false, null]));
    assert_eq!(of("At"), json!(["2026-01-01T10:00:00", "2026-01-02T11:30:05", bad, null]));
}

#[test]
fn a_parquet_file_keeps_its_types() {
    let root = Path::new("../canvas-source/tests/files");
    let Loaded { table, .. } = load_from(root, "types-zstd.parquet", &[]);
    let kind = |name: &str| table.columns.iter().find(|c| c.name == name).unwrap().kind;
    assert_eq!(kind("Day"), Kind::Date);
    assert_eq!(kind("At"), Kind::DateTime);
    assert_eq!(kind("Open"), Kind::Bool);
    let model =
        "table T from t date:Day\ncost = SUM(T[Cost])\nlatest = MAX(T[Day])\nmoment = MAX(T[At])";
    let rows = ask(table.clone(), model, json!({ "metrics": ["cost", "latest", "moment"] }));
    assert_eq!(rows, json!([[-1234.46, "2027-02-28", "2027-01-05T09:30:15"]]));
}
