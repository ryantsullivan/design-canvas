//! Links from many to many: a row counts once for each value that it has, and once in a total.

use canvas_metrics::{Behind, Code, Engine, Model, Problem, Question};
use serde_json::{Value, json};

const MODEL: &str = r#"
table Sales date:Day
link Sales[Customer] -> Customers[Name]
link Tags[Customer] <-> Customers[Name]
link Tags[Tag] -> Kinds[Tag]
sales = COUNT(Sales)
revenue = SUM(Sales[Value])
"#;

/// Ann is new and local, and new twice. Bo is local. Cy has no tag, and one sale has no customer.
fn engine(model: &str) -> Engine {
    let mut engine = Engine::new();
    engine.set_model(Model::read(model).unwrap()).unwrap();
    let col = |name: &str, kind: &str, values: Value| json!({ "name": name, "kind": kind, "values": values });
    for table in [
        json!({ "name": "Sales", "columns": [
            col("Day", "date", json!(["2025-01-05", "2026-01-05", "2026-01-06", "2026-02-01", "2026-02-02"])),
            col("Customer", "text", json!(["Ann", "Ann", "Bo", "Cy", null])),
            col("Value", "number", json!([5, 10, 20, 40, 80])),
        ] }),
        json!({ "name": "Customers", "columns": [
            col("Name", "text", json!(["Ann", "Bo", "Cy"])),
            col("City", "text", json!(["Hill", "Hill", "Quay"])),
        ] }),
        json!({ "name": "Tags", "columns": [
            col("Customer", "text", json!(["Ann", "Ann", "Ann", "Bo"])),
            col("Tag", "text", json!(["New", "Local", "New", "Local"])),
            col("Weight", "number", json!([1, 2, 3, 4])),
        ] }),
        json!({ "name": "Kinds", "columns": [
            col("Tag", "text", json!(["New", "Local"])),
            col("Kind", "text", json!(["Time", "Place"])),
        ] }),
    ] {
        engine.set_table(serde_json::from_value(table).unwrap()).unwrap();
    }
    engine
}

fn ask(question: Value) -> Value {
    let question: Question = serde_json::from_value(question).unwrap();
    serde_json::to_value(engine(MODEL).ask(&question).unwrap()).unwrap()
}

fn one(is: &str, by: Value) -> Value {
    ask(json!({ "metrics": [{ "name": "x", "is": is }], "by": by }))
}

fn refused(model: &str, is: &str, by: Value) -> Problem {
    let question = json!({ "metrics": [{ "name": "x", "is": is }], "by": by });
    engine(model).ask(&serde_json::from_value(question).unwrap()).unwrap_err()
}

fn overlaps(answer: &Value) -> Vec<(String, String)> {
    let notes = answer["notes"].as_array().unwrap().iter().filter(|note| note["code"] == "overlap");
    notes
        .map(|n| (n["metric"].as_str().unwrap().into(), n["field"].as_str().unwrap().into()))
        .collect()
}

#[test]
fn a_row_counts_once_for_each_value_and_once_in_the_total() {
    let answer =
        ask(json!({ "metrics": ["sales", "revenue"], "by": ["Tags[Tag]"], "total": true }));
    assert_eq!(answer["rows"], json!([["Local", 3, 35], ["New", 2, 15], [null, 2, 120]]));
    assert_eq!(answer["total"], json!([5, 155]));
    let tag = || "Tags[Tag]".to_string();
    assert_eq!(overlaps(&answer), [("sales".into(), tag()), ("revenue".into(), tag())]);
    let says = answer["notes"][0]["message"].as_str().unwrap();
    assert_eq!(
        says,
        "Some rows of Sales count for more than one Tags[Tag], so the parts do not add up to the whole."
    );
    // One link further, and together with a field of this side.
    let answer = ask(json!({ "metrics": ["revenue"], "by": ["Customers[City]", "Kinds[Kind]"] }));
    let rows =
        json!([["Hill", "Place", 35], ["Hill", "Time", 15], ["Quay", null, 40], [null, null, 80]]);
    assert_eq!(answer["rows"], rows);
}

#[test]
fn the_note_is_there_only_when_it_is_so() {
    // Bo has one tag.
    let bo = json!({ "metrics": ["revenue"], "by": ["Tags[Tag]"], "where": ["Sales[Customer] = \"Bo\""] });
    assert!(overlaps(&ask(bo)).is_empty());
    let new =
        json!({ "metrics": ["revenue"], "by": ["Tags[Tag]"], "where": ["Tags[Tag] = \"New\""] });
    assert!(overlaps(&ask(new)).is_empty());
    // The parts of an average never add up. Those of a share would.
    assert!(overlaps(&one("AVERAGE(Sales[Value])", json!(["Tags[Tag]"]))).is_empty());
    assert!(overlaps(&one("revenue / sales", json!(["Tags[Tag]"]))).is_empty());
    assert_eq!(overlaps(&one("revenue SHARE OF TOTAL", json!(["Tags[Tag]"]))).len(), 1);
    // From a tag to its customer, each row has one match.
    let tags = one("COUNT(Tags)", json!(["Customers[City]"]));
    assert_eq!((&tags["rows"], overlaps(&tags).len()), (&json!([["Hill", 4]]), 0));
}

#[test]
fn filters_are_about_one_row_of_the_other_table() {
    let sum = |filters: Value| {
        ask(json!({ "metrics": ["revenue"], "where": filters }))["rows"][0][0].clone()
    };
    assert_eq!(sum(json!(["Tags[Tag] IN (\"New\", \"Local\")"])), json!(35));
    assert_eq!(sum(json!(["Tags[Tag] = \"New\"", "Tags[Weight] = 2"])), json!(null));
    assert_eq!(sum(json!(["Tags[Tag] = \"New\"", "Tags[Weight] = 3"])), json!(15));
    assert_eq!(sum(json!(["Tags[Tag] <> \"New\""])), json!(155));
    assert_eq!(sum(json!([{ "field": "Tags[Tag]", "is": [null] }])), json!(120));
    assert_eq!(sum(json!(["sales > 2 BY Tags[Tag]"])), json!(35));
    let mixed = json!({ "metrics": ["revenue"], "where": ["Tags[Weight] > Sales[Value]"] });
    let why = engine(MODEL).ask(&serde_json::from_value(mixed).unwrap()).unwrap_err();
    assert_eq!(why.code, Code::Unsupported);
    let behind: Behind =
        serde_json::from_value(json!({ "metric": "sales", "where": ["Tags[Tag] = \"New\""] }))
            .unwrap();
    assert_eq!(engine(MODEL).behind(&behind).unwrap().count, 2);
}

#[test]
fn a_top_two_with_the_rest_counts_a_row_once_in_the_rest() {
    let top = |count: usize| {
        json!({ "metrics": ["sales"], "by": ["Tags[Weight]"],
            "top": { "field": "Tags[Weight]", "count": count, "by": "sales", "rest": true } })
    };
    let answer = ask(top(1));
    let rest = answer["rows"].as_array().unwrap().last().unwrap().clone();
    // Three weights are Ann's and one Bo's: of the two that are left of Ann's, her two sales count once.
    assert_eq!(rest[1], json!(5));
}

#[test]
fn a_sum_of_parts_says_that_it_counts_rows_twice() {
    let sum = one("SUM(revenue BY Tags[Tag])", json!([]));
    assert_eq!(sum["rows"], json!([[50]]));
    let says = sum["notes"][0]["message"].as_str().unwrap();
    assert!(says.ends_with("so this counts those rows more than once."), "{says}");
    let average = one("AVERAGE(revenue BY Tags[Tag])", json!([]));
    assert_eq!((&average["rows"], overlaps(&average).len()), (&json!([[25.0]]), 0));
}

#[test]
fn time_goes_on_as_before() {
    let answer = one("revenue AT LAST YEAR", json!(["Tags[Tag]", "Calendar[Year]"]));
    let year = |row: &Value| row[1]["from"] == "2026-01-01";
    let rows: Vec<Value> =
        answer["rows"].as_array().unwrap().iter().filter(|row| year(row)).cloned().collect();
    let got: Vec<(&Value, &Value)> = rows.iter().map(|row| (&row[0], &row[2])).collect();
    assert_eq!(got[..2], [(&json!("Local"), &json!(5)), (&json!("New"), &json!(5))]);
}

#[test]
fn a_field_with_many_values_stands_in_no_formula_for_rows() {
    let why = refused(MODEL, "SUM(Sales[Value] * Tags[Weight])", json!([]));
    assert_eq!(why.code, Code::Several);
    assert!(
        why.message.starts_with("A row of Sales can belong to more than one of Tags."),
        "{}",
        why.message
    );
    let last = refused(MODEL, "LAST(Sales[Value] BY Tags[Tag])", json!([]));
    assert_eq!(last.code, Code::Several);
}

#[test]
fn links_to_one_row_go_first() {
    // Without the first link there would be a second way, over the tags.
    let model = MODEL.replace("sales =", "link Sales[Customer] <-> Tags[Customer]\nsales =");
    let question = json!({ "metrics": ["revenue"], "by": ["Customers[City]"] });
    let answer = engine(&model).ask(&serde_json::from_value(question).unwrap()).unwrap();
    let rows = serde_json::to_value(answer).unwrap()["rows"].clone();
    assert_eq!(rows, json!([["Hill", 35], ["Quay", 40], [null, 80]]));
    assert_eq!(refused(&model, "revenue", json!(["Tags[Tag]"])).code, Code::TwoWays);
}

#[test]
fn the_report_tells_about_both_directions() {
    let reports = engine(MODEL).links();
    let own = reports.iter().find(|report| report.link.contains("<->")).unwrap();
    assert_eq!(reports.len(), 3);
    assert_eq!((own.rows, own.unmatched, own.several, own.most), (4, 0, Some(0), Some(1)));
    let back = own.back.as_ref().unwrap();
    assert_eq!((back.rows, back.unmatched, back.several, back.most), (3, 1, Some(1), Some(3)));
    assert_eq!(back.examples, ["Cy"]);
}

#[test]
fn a_repeated_key_names_the_way_out() {
    let model =
        MODEL.replace("Tags[Customer] <-> Customers[Name]", "Customers[Name] -> Tags[Customer]");
    let why = refused(&model, "revenue", json!(["Tags[Tag]"]));
    assert_eq!(why.code, Code::RepeatedKey);
    assert!(why.message.contains("<->"), "{}", why.message);
}

#[test]
fn the_line_reads_and_writes_the_same() {
    let model = Model::read(MODEL).unwrap();
    assert!(model.links[1].both && !model.links[0].both);
    assert_eq!(model.links[1].to_string(), "link Tags[Customer] <-> Customers[Name]");
    let weekday = "link Sales[Customer], Calendar[Weekday] <-> Tags[Customer], Tags[Tag]";
    assert_eq!(Model::read(weekday).unwrap_err().code, Code::Syntax);
}

/// The first table goes by a date of the second, and never the other way round.
#[test]
fn dates_come_only_in_the_direction_of_the_line() {
    let table = |name: &str, columns: Value| -> canvas_metrics::TableData {
        serde_json::from_value(json!({ "name": name, "columns": columns })).unwrap()
    };
    let dates = |link: &str| {
        let mut engine = Engine::new();
        engine.set_model(Model::read(link).unwrap()).unwrap();
        let day = json!({ "name": "Day", "kind": "date", "values": ["2026-01-01", "2026-01-02"] });
        let key = json!({ "name": "Id", "kind": "text", "values": ["a", "b"] });
        engine.set_table(table("Orders", json!([key, day]))).unwrap();
        engine.set_table(table("Lines", json!([key]))).unwrap();
        engine.dates().contains_key("Lines")
    };
    assert!(dates("link Lines[Id] <-> Orders[Id]"));
    assert!(!dates("link Orders[Id] <-> Lines[Id]"));
}
