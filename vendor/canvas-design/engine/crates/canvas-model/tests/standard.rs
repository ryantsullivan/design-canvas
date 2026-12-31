//! Import and export of the open standard: what goes along means the same, and what cannot is said.

use canvas_model::canvas_metrics::{Engine, Kind, Model, Question, TableData};
use canvas_model::standard::{Imported, TableFields, import};
use canvas_model::{Edit, ModelFile};
use serde_json::{Value as Json, json};

const SHOP: &str = include_str!("shop.model");

fn read(text: &str) -> ModelFile {
    let file = ModelFile::read(text);
    assert_eq!(file.problems(), [], "{text}");
    file
}

fn lines(file: &ModelFile) -> Vec<String> {
    let mut all: Vec<String> = file.entries().map(|placed| placed.entry.to_string()).collect();
    all.sort();
    all
}

fn export(file: &ModelFile, tables: &[TableFields]) -> Json {
    file.export("shops", tables).unwrap().document
}

fn sql_of(file: &ModelFile, metric: &str) -> String {
    let document = export(file, &[]);
    let metrics = document["metrics"].as_array().unwrap();
    let own = metrics.iter().find(|m| m["name"] == metric).unwrap();
    own["expression"]["sql"].as_str().unwrap_or("-").to_string()
}

fn left_out(done: &Imported) -> Vec<&str> {
    let out = done.notes.iter().filter(|note| note.left_out);
    out.filter_map(|note| note.about.as_deref()).collect()
}

/// A file with one table and these metrics, as somebody else would write it.
fn others(metrics: &[&str]) -> Json {
    let field = |name: &str| json!({ "name": name, "expression": { "sql": name } });
    let named =
        |(i, sql): (usize, &&str)| json!({ "name": format!("m{i}"), "expression": { "sql": sql } });
    let mut at = field("at");
    at["datatype"] = json!("DateTime");
    json!({
        "version": "0.3.0.dev0", "name": "other",
        "datasets": [{
            "name": "t", "source": "db.t",
            "fields": [field("a"), field("b"), field("s"), at,
                { "name": "net", "expression": { "sql": "a - b" } }]
        }],
        "metrics": metrics.iter().enumerate().map(named).collect::<Vec<Json>>()
    })
}

#[test]
fn a_canvas_gets_all_of_it_back() {
    let twelve: Json =
        serde_json::from_str(include_str!("../../canvas-metrics/tests/twelve.json")).unwrap();
    let twelve: Vec<String> = serde_json::from_value(twelve["model"].clone()).unwrap();
    for text in [SHOP, &twelve.join("\n")] {
        let file = read(text);
        let done = import(&export(&file, &[]).to_string()).unwrap();
        assert_eq!(done.notes, []);
        let without = |all: Vec<String>| -> Vec<String> {
            all.into_iter().filter(|line| !line.starts_with("model ")).collect()
        };
        assert_eq!(without(lines(&done.file)), without(lines(&file)));
        assert_eq!(done.edits(&done.file), []);
    }
}

/// Without our own words in it, as after a way through another tool: what is still there gives the same numbers.
#[test]
fn another_tool_gets_the_same_numbers() {
    let all: Json =
        serde_json::from_str(include_str!("../../canvas-metrics/tests/twelve.json")).unwrap();
    let text: Vec<String> = serde_json::from_value(all["model"].clone()).unwrap();
    let file = read(&text.join("\n"));
    let tables: Vec<TableFields> = all["tables"].as_array().unwrap().iter().map(fields).collect();
    let mut document = export(&file, &tables);
    document.as_object_mut().unwrap().remove("nonportable_extensions");
    let done = import(&document.to_string()).unwrap();
    let left = ["part", "last_year", "growth", "so_far", "four_weeks", "stock", "north"];
    let mut out = left_out(&done);
    out.sort();
    let mut left = left.to_vec();
    left.sort();
    assert_eq!(out, left);
    let ask = |file: &ModelFile, metric: &str| {
        let mut engine = Engine::new();
        let model: Model = file.metrics().unwrap();
        engine.set_model(model).unwrap();
        for table in all["tables"].as_array().unwrap() {
            let table: TableData = serde_json::from_value(table.clone()).unwrap();
            engine.set_table(table).unwrap();
        }
        let question = json!({ "metrics": [metric], "by": ["Sales[Shop]"], "total": true });
        let question: Question = serde_json::from_value(question).unwrap();
        let answer = serde_json::to_value(engine.ask(&question).unwrap()).unwrap();
        (answer["rows"].clone(), answer["total"].clone())
    };
    for metric in ["revenue", "orders", "average_order", "shops_selling", "large_days"] {
        assert_eq!(ask(&done.file, metric), ask(&file, metric), "{metric}");
    }
}

fn fields(table: &Json) -> TableFields {
    let table: TableData = serde_json::from_value(table.clone()).unwrap();
    let of = |column: &Json| {
        let kind: Kind = serde_json::from_value(column["kind"].clone()).unwrap();
        (column["name"].as_str().unwrap().to_string(), kind)
    };
    let json = serde_json::to_value(&table).unwrap();
    TableFields {
        table: table.name.clone(),
        fields: json["columns"].as_array().unwrap().iter().map(of).collect(),
    }
}

#[test]
fn the_sql_says_what_nothing_means() {
    let file = read(concat!(
        "table T from db.t\ntable Orders from db.orders\n",
        "gap = SUM(T[a]) - SUM(T[b])\n",
        "more = SUM(T[a]) + 5\n",
        "rate = (SUM(T[a]) + SUM(T[b])) / SUM(T[b]) - 1\n",
        "usual = AVERAGE((T[a] - T[b]) / T[a])\n",
        "not_north = COUNT(T WHERE T[region] <> \"North\")\n",
        "nobody = SUM(T[a] WHERE NOT T[region] IN (\"it's\", \"x\"))\n",
        "found = SUM(T[a] WHERE T[region] CONTAINS \"North\")\n",
        "order = SUM(Orders[group])\n",
    ));
    let cases = [
        (
            "gap",
            "CASE WHEN COALESCE(SUM(T.a), SUM(T.b)) IS NOT NULL THEN COALESCE(SUM(T.a), 0) - COALESCE(SUM(T.b), 0) END",
        ),
        ("more", "SUM(T.a) + 5"),
        (
            "rate",
            "((CASE WHEN COALESCE(SUM(T.a), SUM(T.b)) IS NOT NULL THEN COALESCE(SUM(T.a), 0) + COALESCE(SUM(T.b), 0) END) / SUM(T.b)) - 1",
        ),
        ("usual", "AVG((T.a - T.b) / T.a)"),
        ("not_north", "AGG(T.row_count)"),
        ("nobody", "SUM(T.a) FILTER (WHERE T.region NOT IN ('it''s', 'x') OR T.region IS NULL)"),
        ("found", "SUM(T.a) FILTER (WHERE CONTAINS(LOWER(T.region), 'north'))"),
    ];
    for (metric, sql) in cases {
        assert_eq!(sql_of(&file, metric), sql);
    }
    let document = export(&file, &[]);
    assert_eq!(
        document["datasets"][0]["metrics"][0]["expression"]["sql"],
        "COUNT(*) FILTER (WHERE region IS DISTINCT FROM 'North')"
    );
    assert_eq!(document["metrics"][7]["name"], "\"order\"");
    assert_eq!(sql_of(&file, "\"order\""), "SUM(Orders.\"group\")");
}

#[test]
fn sql_knows_no_order_of_stages() {
    let text = "table T from db.t\nstages T[s] \"Low\" > \"High\"\nfar = COUNT(T WHERE T[s] >= \"High\")\nhere = COUNT(T WHERE T[s] = \"High\")\nopen = COUNT(T) OPEN UNTIL T[end]\nreach = COUNT(T) REACHING T[s]\n";
    let done = read(text).export("t", &[]).unwrap();
    let about: Vec<&str> = done.notes.iter().filter_map(|note| note.about.as_deref()).collect();
    assert_eq!(about, ["far", "open", "reach"]);
}

#[test]
fn what_each_of_something_has_stays_here() {
    let text = "table T from db.t\nn = COUNT(T)\neach = AVERAGE(n BY T[k])\nmany = COUNTUNIQUE(T[k] WHERE n > 1)\nown = COUNTUNIQUE(T[k] WHERE COUNT(T) > 1)\nall_of = COUNTUNIQUE(T[k] WHERE T[v] > 1)\n";
    let done = read(text).export("t", &[]).unwrap();
    let about: Vec<&str> = done.notes.iter().filter_map(|note| note.about.as_deref()).collect();
    assert_eq!(about, ["each", "many", "own"]);
}

#[test]
fn what_the_model_works_out_stays_here() {
    let text = "table T from db.t\nlink T[k], Calendar[Weekday] -> R[k], R[d]\nT[days] = T[end] - T[start]\nlong = AVERAGE(T[days])\nhours = SUM(HOUR(T[at]))\nall = SUM(T[n])\n".replace("all =", "whole =");
    let done = read(&text).export("t", &[]).unwrap();
    let about: Vec<&str> = done.notes.iter().filter_map(|note| note.about.as_deref()).collect();
    assert_eq!(about, ["long", "hours"]);
    assert_eq!(done.document.get("relationships"), None);
    let fields = done.document["datasets"][0]["fields"].as_array().unwrap();
    let names: Vec<&str> = fields.iter().filter_map(|field| field["name"].as_str()).collect();
    assert!(names.contains(&"start") && !names.contains(&"days"), "{names:?}");
}

#[test]
fn a_link_from_many_to_many_stays_in_our_words() {
    let text = "table T from db.t\ntable S from db.s\nlink T[k] <-> S[k]\nall_t = SUM(T[n])\n";
    let done = read(text).export("t", &[]).unwrap();
    assert_eq!(done.document.get("relationships"), None);
    assert!(done.notes[0].message.contains("no link from many to many"), "{:?}", done.notes);
    let back = canvas_model::standard::import(&done.document.to_string()).unwrap();
    assert!(back.file.text().contains("link T[k] <-> S[k]"), "{}", back.file.text());
}

#[test]
fn a_change_from_elsewhere_counts() {
    let file = read(SHOP);
    let mut document = export(&file, &[]);
    let metrics = document["metrics"].as_array_mut().unwrap();
    let revenue = metrics.iter_mut().find(|m| m["name"] == "revenue").unwrap();
    revenue["expression"]["sql"] = json!("SUM(Sales.Revenue) - SUM(Sales.Returned)");
    let sales = &mut document["datasets"][0];
    assert_eq!(sales["name"], "Sales");
    let returned = json!({ "name": "Returned", "expression": { "sql": "Returned" } });
    sales["fields"].as_array_mut().unwrap().push(returned);
    let done = import(&document.to_string()).unwrap();
    let text = done.file.text();
    assert!(
        text.contains("revenue = SUM(Sales[Revenue]) - SUM(Sales[Returned]) \"Revenue\""),
        "{text}"
    );
    // What stands on it is taken from the standard as well, since our words may be older.
    assert!(!text.contains("gap = revenue - target"), "{text}");
    // Metrics that are not about it are as they were, with their format.
    assert!(text.contains("target = SUM(Targets[Target]) \"Target\" currency"), "{text}");
    assert!(text.contains("level Shops[Region] > Shops[Shop]"));

    // As a suggestion, only what is different.
    let edits: Vec<Edit> = done.edits(&file);
    let keys: Vec<String> =
        edits.iter().map(|edit| serde_json::to_value(edit).unwrap()["key"].to_string()).collect();
    assert!(keys.contains(&"\"metric revenue\"".to_string()), "{keys:?}");
    assert!(!keys.contains(&"\"metric target\"".to_string()), "{keys:?}");
    file.change(&edits).unwrap();
}

#[test]
fn reads_what_others_write() {
    let done = import(include_str!("books.yaml")).unwrap();
    assert_eq!(done.file.problems(), []);
    assert_eq!(done.file.text(), include_str!("books.model"));
    let notes: Vec<String> = done.notes.iter().map(|note| note.message.clone()).collect();
    assert_eq!(notes.join("\n") + "\n", include_str!("books.notes.txt"));
}

/// Each line is SQL and what it is here, or the start of why it is not.
#[test]
fn sql_and_what_it_is_here() {
    let cases = [
        ("SUM(t.a)", "SUM(t[a])"),
        (
            "sum(\"t\".\"a\") / nullif(count(distinct t.b), 0)",
            "SUM(t[a]) / IF(COUNTUNIQUE(t[b]) <> 0, COUNTUNIQUE(t[b]))",
        ),
        ("SUM(t.net)", "SUM(t[a] - t[b])"),
        ("SUM(CASE WHEN t.s = 'x' THEN t.a END)", "SUM(t[a] WHERE t[s] = \"x\")"),
        ("SUM(CASE WHEN t.s = 'x' THEN t.a ELSE 0 END)", "SUM(IF(t[s] = \"x\", t[a], 0))"),
        (
            "SUM(CASE t.s WHEN 'x' THEN 1 WHEN 'y' THEN 2 END)",
            "SUM(IF(t[s] = \"x\", 1, IF(t[s] = \"y\", 2)))",
        ),
        ("COUNT(CASE WHEN t.s = 'x' THEN 1 END)", "COUNT(t WHERE t[s] = \"x\")"),
        (
            "AVG(t.a) FILTER (WHERE t.s <> 'x')",
            "AVERAGE(t[a] WHERE t[s] <> \"x\" AND NOT t[s] IS BLANK)",
        ),
        (
            "AVG(t.a) FILTER (WHERE NOT (t.a > 5 OR t.s IS NULL))",
            "AVERAGE(t[a] WHERE t[a] <= 5 AND NOT t[s] IS BLANK)",
        ),
        (
            "SUM(t.a) FILTER (WHERE t.s NOT IN ('x', 'y'))",
            "SUM(t[a] WHERE NOT t[s] IN (\"x\", \"y\") AND NOT t[s] IS BLANK)",
        ),
        ("SUM(t.a) FILTER (WHERE t.s ILIKE '%new%')", "SUM(t[a] WHERE t[s] CONTAINS \"new\")"),
        (
            "SUM(t.a) FILTER (WHERE t.at >= DATE '2026-01-01' AND t.at < DATE '2027-01-01')",
            "SUM(t[a] WHERE t[at] >= 2026-01-01 AND t[at] < 2027-01-01)",
        ),
        ("PERCENTILE_CONT(0.9) WITHIN GROUP (ORDER BY t.a)", "PERCENTILE(t[a], 0.9)"),
        ("COALESCE(SUM(t.a), 0) * -1", "IFBLANK(SUM(t[a]), 0) * -1"),
        ("COUNT(IFNULL(t.a, 0))", "COUNT(t)"),
        ("COUNT(CASE WHEN t.a > 1 THEN t.b END)", "COUNT(t[b] WHERE t[a] > 1)"),
        ("STDDEV(CASE WHEN t.a > 1 THEN 4 END)", "STDEV(IF(t[a] > 1, 4))"),
        ("SUM(t.a) FILTER (WHERE CAST(t.at AS DATE) IS NULL)", "SUM(t[a] WHERE t[at] IS BLANK)"),
        // What has no words here, or would be another number.
        ("SUM(t.a) FILTER (WHERE t.at <= DATE '2026-12-31')", "! it compares a time"),
        ("SUM(t.a) FILTER (WHERE t.s LIKE 'New%')", "! it tells capitals"),
        ("SUM(t.a) FILTER (WHERE t.s LIKE 'a_c')", "! it looks for the pattern"),
        ("SUM(t.a) OVER (ORDER BY t.b)", "! it goes over the rows"),
        ("SUM(DISTINCT t.a)", "! there is no SUM(DISTINCT"),
        ("t.a", "! a field stands outside"),
        ("COUNT(*)", "! it counts rows without"),
        ("SUM(t.nothing)", "! t has no field named nothing"),
        ("SUM(t.a) % 2", "! there is no “%” here"),
        ("SUM(t.a) || 'x'", "! there is no “||” here"),
        ("SUM(t.a", "! “)” is missing"),
        ("SUM(t.a); DROP", "! “;” has no meaning"),
        ("'a", "! a quote has no end"),
        ("", "! "),
    ];
    let done = import(&others(&cases.map(|(sql, _)| sql)).to_string()).unwrap();
    for (i, (sql, wanted)) in cases.iter().enumerate() {
        let name = format!("m{i}");
        match wanted.strip_prefix("! ") {
            Some(why) => {
                let note = done.notes.iter().find(|n| n.about.as_deref() == Some(&name)).unwrap();
                let start = format!("{name} was left out: {why}");
                assert!(
                    note.left_out && note.message.starts_with(&start),
                    "{sql}: {}",
                    note.message
                );
            }
            None => {
                let line = done.file.get(&format!("metric {name}")).map(|entry| entry.to_string());
                assert_eq!(line, Some(format!("{name} = {wanted}")), "{sql}");
            }
        }
    }
    let deep = "(".repeat(5000);
    assert_eq!(left_out(&import(&others(&[&deep]).to_string()).unwrap()), ["m0"]);
}

#[test]
fn strange_files_are_refused_or_read() {
    for text in ["", "a: [", "[]", "name: x", "{\"datasets\": 5}", "\u{0}"] {
        assert!(import(text).is_err(), "{text}");
    }
    // Names and notes can hold no second line, and a word of the language gets another name.
    let strange = json!({ "datasets": [{ "name": "a\nb = 1", "source": "x\ny = 2", "fields": [] },
        { "name": "ok", "source": "s", "fields": [{ "name": "q", "expression": { "sql": "q" } }] }],
        "metrics": [{ "name": "sum", "expression": { "sql": "SUM(ok.q)" }, "description": "one\ntwo = 5" },
        { "name": "total sales", "expression": { "sql": "SUM(ok.q)" } },
        { "name": "total_sales", "expression": { "sql": "SUM(ok.q)" } }] });
    let done = import(&strange.to_string()).unwrap();
    let names: Vec<String> =
        done.file.metrics().unwrap().metrics.iter().map(|m| m.name.clone()).collect();
    assert_eq!(names.len(), 3, "{}", done.file.text());
    assert_eq!(names[1..], ["total_sales", "total_sales_2"]);
}
