//! Numbers that a reader can move: in a metric, inside a sum, in a condition, and searched for a goal.

use canvas_metrics::{Behind, Code, Engine, Line, Model, Question, Seek, wire::Session};
use serde_json::{Value, json};

const SHOP: &str = r#"
table Sales date:Date
input price_rise = 0 from -0.2 to 0.3 step 0.01 "Price rise" percent
input large = 100 from 0 to 1000 step 10 "Large order" currency
revenue = SUM(Sales[Units] * Sales[Price])
planned = revenue * (1 + price_rise)
raised = SUM(Sales[Units] * (Sales[Price] + large))
large_orders = COUNT(Sales) WHERE Sales[Units] * Sales[Price] > large
part = planned SHARE OF TOTAL
"#;

fn shop() -> Engine {
    let mut engine = Engine::new();
    engine.set_model(Model::read(SHOP).unwrap()).unwrap();
    let table = json!({ "name": "Sales", "columns": [
        { "name": "Date", "kind": "date", "values": ["2026-01-05", "2026-01-20", "2026-02-03", "2026-02-10"] },
        { "name": "Shop", "kind": "text", "values": ["A", "B", "A", "C"] },
        { "name": "Units", "kind": "number", "values": [10, 2, 5, 1] },
        { "name": "Price", "kind": "number", "values": [20, 30, 50, 500] },
    ] });
    engine.set_table(serde_json::from_value(table).unwrap()).unwrap();
    engine
}

fn ask(engine: &mut Engine, question: Value) -> Value {
    let question: Question = serde_json::from_value(question).unwrap();
    match engine.ask(&question) {
        Ok(answer) => serde_json::to_value(answer).unwrap()["rows"].clone(),
        Err(problem) => json!(problem.message),
    }
}

#[test]
fn a_line_reads_back() {
    for text in [
        r#"input price_rise = 0 from -0.2 to 0.3 step 0.01 "Price rise" percent note:"On every item.""#,
        "input shops = 12 from 1 to 40 step 1",
        "input = 5",
    ] {
        let line = Line::read(text).unwrap();
        assert_eq!(line.to_string(), text);
        let parts = serde_json::to_string(&line).unwrap();
        assert_eq!(serde_json::from_str::<Line>(&parts).unwrap(), line);
    }
    for (text, words) in [
        ("input a = 5 from 0 to 3 step 1", "starts outside"),
        ("input a = 0 from 3 to 0 step 1", "above its lowest"),
        ("input a = 0 from 0 to 3 step 0", "step"),
        ("input a = 0 from 0 to 3 step 4", "step"),
        ("input a = 0", "FROM"),
        ("input a = 0 from 0 to 3 step 1 good:up", "note"),
    ] {
        let problem = Line::read(text).unwrap_err();
        assert!(problem.message.contains(words), "{text}: {problem}");
    }
}

#[test]
fn a_moved_input_moves_what_uses_it() {
    let mut shop = shop();
    let all = json!(["revenue", "planned", "raised", "large_orders"]);
    let still = json!([[1010, 1010, 2810, 3]]);
    assert_eq!(ask(&mut shop, json!({ "metrics": all })), still);
    let moved = json!({ "metrics": all, "inputs": { "price_rise": 0.1, "Large": 200 } });
    assert_eq!(ask(&mut shop, moved), json!([[1010, 1111.0, 4610, 2]]));
    // The next question starts from the start again.
    assert_eq!(ask(&mut shop, json!({ "metrics": all })), still);
}

#[test]
fn a_moved_input_counts_in_groups_totals_and_a_top() {
    let mut shop = shop();
    let question: Question = serde_json::from_value(json!({
        "metrics": ["large_orders", "raised"], "by": ["Sales[Shop]"], "total": true,
        "top": { "field": "Sales[Shop]", "count": 1, "by": "raised", "rest": true },
        "inputs": { "large": 260 },
    }))
    .unwrap();
    // A: 10 * 280 + 5 * 310, B: 2 * 290, C: 1 * 760.
    let answer = serde_json::to_value(shop.ask(&question).unwrap()).unwrap();
    assert_eq!(answer["rows"], json!([["A", 0, 4350], [{ "rest": 2 }, 1, 1340]]));
    assert_eq!(answer["total"], json!([1, 5690]));
    // A filter in words can use one too.
    let rows = json!({ "metrics": ["revenue"], "where": ["Sales[Price] > large"], "inputs": { "large": 40 } });
    assert_eq!(ask(&mut shop, rows), json!([[750]]));
}

#[test]
fn the_rows_behind_a_number_follow_it() {
    let mut shop = shop();
    let behind = |inputs: Value| -> Behind {
        serde_json::from_value(json!({ "metric": "large_orders", "limit": 10, "inputs": inputs }))
            .unwrap()
    };
    assert_eq!(shop.behind(&behind(json!({}))).unwrap().count, 3);
    assert_eq!(shop.behind(&behind(json!({ "large": 400 }))).unwrap().count, 1);
}

#[test]
fn says_what_an_input_cannot_be() {
    let mut shop = shop();
    let with = |inputs: Value| json!({ "metrics": ["planned"], "inputs": inputs });
    let too_far = ask(&mut shop, with(json!({ "price_rise": 0.5 })));
    assert_eq!(too_far, json!("price_rise takes a number from -0.2 to 0.3."));
    let words = ask(&mut shop, with(json!({ "price_rise": "a lot" })));
    assert_eq!(words, too_far);
    assert_eq!(ask(&mut shop, with(json!({ "rise": 1 }))), json!("There is no input rise."));

    let twice = Model::read("input a = 0 from 0 to 1 step 1\nA = 5").unwrap();
    assert_eq!(shop.set_model(twice).unwrap_err().code, Code::TwiceNamed);
    let field = format!("{SHOP}\nSales[New price] = Sales[Price] * (1 + price_rise)");
    shop.set_model(Model::read(&field).unwrap()).unwrap();
    let wrong = shop.wrong_fields();
    assert!(wrong[0].message.contains("is an input"), "{wrong:?}");
}

#[test]
fn a_metric_says_which_inputs_move_it() {
    let mut shop = shop();
    let mut moved_by = |name: &str| {
        let metric = shop.model().metrics.iter().find(|m| m.name == name).unwrap().clone();
        let described = shop.describe(&metric);
        assert_eq!(described.problem, None);
        described.inputs
    };
    assert_eq!(moved_by("revenue"), [""; 0]);
    assert_eq!(moved_by("part"), ["price_rise"]);
    assert_eq!(moved_by("raised"), ["large"]);
    assert_eq!(moved_by("large_orders"), ["large"]);
}

#[test]
fn finds_the_input_that_reaches_a_goal() {
    let mut shop = shop();
    let mut seek = |metric: &str, input: &str, goal: f64| {
        let question = serde_json::from_value(json!({ "metrics": [metric] })).unwrap();
        shop.seek(&Seek { question, input: input.into(), goal }).unwrap()
    };
    let found = seek("planned", "price_rise", 1111.0);
    assert_eq!((found.reached, found.best), (true, Some((0.1, 1111.0))));
    // Out of reach: the closest that the input can be.
    let found = seek("planned", "price_rise", 5000.0);
    assert_eq!((found.reached, found.best), (false, Some((0.3, 1313.0))));
    assert!(seek("revenue", "price_rise", 5000.0).flat);
    // Between two whole orders is nothing.
    let found = seek("large_orders", "large", 2.5);
    assert!(!found.reached && found.jumps, "{found:?}");
}

#[test]
fn a_page_can_ask_for_all_of_it() {
    let mut session = Session { engine: shop() };
    let question = json!({ "op": "ask", "question": { "metrics": ["planned"], "inputs": { "price_rise": 0.05 } } });
    let answer: Value = serde_json::from_str(&session.answer(&question.to_string())).unwrap();
    assert_eq!(answer["ok"]["rows"], json!([[1060.5]]));
    let seek = json!({ "op": "seek",
        "question": { "metrics": ["planned"], "where": ["Sales[Shop] = \"A\""], "inputs": { "price_rise": 0.2 } },
        "input": "price_rise", "goal": 427.5,
    });
    let found: Value = serde_json::from_str(&session.answer(&seek.to_string())).unwrap();
    assert_eq!(found["ok"]["best"], json!([-0.05, 427.5]));
}

const SCENARIOS: &str = r#"
scenario "Careful" price_rise 0.02
scenario "Bold" price_rise 0.1, large 200
"#;

fn with_scenarios() -> Engine {
    let mut shop = shop();
    shop.set_model(Model::read(&format!("{SHOP}{SCENARIOS}")).unwrap()).unwrap();
    shop
}

#[test]
fn scenarios_stand_side_by_side() {
    let mut shop = with_scenarios();
    let mut question = json!({
        "metrics": ["price_rise", "planned", "large_orders"], "by": ["Inputs[Scenario]"],
    });
    let rows =
        json!([["Base", 0, 1010, 3], ["Careful", 0.02, 1030.2, 3], ["Bold", 0.1, 1111.0, 2]]);
    assert_eq!(ask(&mut shop, question.clone()), rows);
    // What a reader moved is one more.
    question["inputs"] = json!({ "price_rise": 0.3 });
    let all = ask(&mut shop, question.clone());
    assert_eq!(all.as_array().unwrap()[3], json!(["Yours", 0.3, 1313.0, 3]));
    question["order"] = json!([{ "by": "planned", "down": true }]);
    question["limit"] = json!(2);
    let names = |rows: Value| -> Vec<String> {
        let rows = rows.as_array().unwrap().iter();
        rows.map(|row| row[0].as_str().unwrap().to_string()).collect()
    };
    assert_eq!(names(ask(&mut shop, question)), ["Yours", "Bold"]);

    // The scenario first, and the shops by their number in each.
    let nested = json!({
        "metrics": ["planned"], "by": ["Inputs[Scenario]", "Sales[Shop]"], "where": ["Sales[Shop] <> \"C\""],
        "order": [{ "by": "Inputs[Scenario]", "down": true }, { "by": "planned" }], "limit": 3,
    });
    let rows = json!([["Bold", "B", 66.0], ["Bold", "A", 495.0], ["Careful", "B", 61.2]]);
    assert_eq!(ask(&mut shop, nested), rows);

    let columns = Session { engine: with_scenarios() }.answer(
        &json!({ "op": "ask", "question": { "metrics": ["price_rise"], "by": ["Inputs[Scenario]"] } })
            .to_string(),
    );
    assert!(columns.contains(r#""label":"Price rise","format":{"kind":"percent"}"#), "{columns}");
}

#[test]
fn scenarios_go_with_other_groups_and_filters() {
    let mut shop = with_scenarios();
    let question = json!({
        "metrics": ["planned"], "by": ["Sales[Shop]", "Inputs[Scenario]"],
        "where": ["Sales[Shop] <> \"C\"", { "field": "Inputs[Scenario]", "is": ["Bold", "Base"] }],
    });
    assert_eq!(
        ask(&mut shop, question),
        json!([["A", "Base", 450], ["A", "Bold", 495.0], ["B", "Base", 60], ["B", "Bold", 66.0]])
    );
    // A filter moves everything to one scenario, and what a reader moves goes on top.
    let one = |filter: Value, inputs: Value| json!({ "metrics": ["planned", "large_orders"], "where": [filter], "inputs": inputs });
    let bold = json!({ "field": "Inputs[Scenario]", "is": ["Bold"] });
    assert_eq!(ask(&mut shop, one(bold.clone(), json!({}))), json!([[1111.0, 2]]));
    let words = json!("Inputs[Scenario] = \"bold\"");
    assert_eq!(ask(&mut shop, one(words, json!({ "price_rise": 0 }))), json!([[1010, 2]]));
    let several = ask(&mut shop, one(json!("Inputs[Scenario] <> \"Bold\""), json!({})));
    assert!(several.as_str().unwrap().contains("one scenario at a time"), "{several}");
    let none = ask(&mut shop, one(json!("Inputs[Scenario] = \"Wild\""), json!({})));
    assert_eq!(none, json!("There is no such scenario."));
    let mixed = json!("Inputs[Scenario] = \"Bold\" OR Sales[Shop] = \"A\"");
    assert!(ask(&mut shop, one(mixed, json!({}))).as_str().unwrap().contains("nothing else"));

    let behind = json!({ "metric": "large_orders", "limit": 10, "where": [bold] });
    let behind: Behind = serde_json::from_value(behind).unwrap();
    assert_eq!(shop.behind(&behind).unwrap().count, 2);
    let top = json!({
        "metrics": ["planned"], "by": ["Sales[Shop]", "Inputs[Scenario]"],
        "top": { "field": "Sales[Shop]", "count": 1, "by": "planned" },
    });
    assert!(ask(&mut shop, top).as_str().unwrap().contains("top five"));
    let planned = shop.model().metrics.iter().find(|m| m.name == "planned").unwrap().clone();
    assert!(shop.describe(&planned).fields.contains(&"Inputs[Scenario]".to_string()));
}
