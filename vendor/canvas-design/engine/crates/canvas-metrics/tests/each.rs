//! A metric worked out for each customer, or for each value of any field, and what comes of all of them together.

use canvas_metrics::{Behind, Code, Engine, Model, Question};
use serde_json::{Value, json};

const MODEL: &str = r#"
table Orders date:Placed
link Orders[Customer] -> Customers[Name]
orders = COUNT(Orders)
revenue = SUM(Orders[Value])
per_customer = AVERAGE(revenue BY Orders[Customer])
again = COUNTUNIQUE(Orders[Customer] WHERE orders > 1)
best_month = MAX(revenue BY Calendar[Month])
target = SUM(Targets[Goal])
"#;

/// Ann has 10 and 30 in January and 20 in March, Bo has 40 in January and 5 a year before, Cy has 100 in March, and
/// one order of 7 has no name.
fn engine() -> Engine {
    let mut engine = Engine::new();
    engine.set_model(Model::read(MODEL).unwrap()).unwrap();
    let col = |name: &str, kind: &str, values: Value| json!({ "name": name, "kind": kind, "values": values });
    for table in [
        json!({ "name": "Orders", "columns": [
            col("Placed", "date", json!(["2026-01-05", "2026-01-20", "2026-03-02", "2026-01-07", "2025-01-09", "2026-03-31", "2026-03-04"])),
            col("Customer", "text", json!(["Ann", "Ann", "Ann", "Bo", "Bo", "Cy", null])),
            col("Value", "number", json!([10, 30, 20, 40, 5, 100, 7])),
            col("Shop", "text", json!(["Hill", "Quay", "Hill", "Hill", "Hill", "Quay", "Quay"])),
        ] }),
        json!({ "name": "Customers", "columns": [
            col("Name", "text", json!(["Ann", "Bo", "Cy", "Di"])),
            col("Kind", "text", json!(["Home", "Trade", "Trade", "Home"])),
        ] }),
        json!({ "name": "Targets", "columns": [col("Goal", "number", json!([5]))] }),
    ] {
        engine.set_table(serde_json::from_value(table).unwrap()).unwrap();
    }
    engine
}

fn ask(question: Value) -> Value {
    let question: Question = serde_json::from_value(question).unwrap();
    plain(serde_json::to_value(engine().ask(&question).unwrap()).unwrap()["rows"].clone())
}

/// Whole numbers without decimals, however they came about.
fn plain(value: Value) -> Value {
    match value {
        Value::Array(all) => all.into_iter().map(plain).collect(),
        Value::Object(all) => all.into_iter().map(|(name, value)| (name, plain(value))).collect(),
        Value::Number(n) => match n.as_f64().unwrap() {
            x if x.fract() == 0.0 => json!(x as i64),
            x => json!(x),
        },
        other => other,
    }
}

/// One number, without groups.
fn one(is: &str) -> Value {
    ask(json!({ "metrics": [{ "name": "x", "is": is }] }))[0][0].clone()
}

fn refused(is: &str) -> (Code, String) {
    let question = json!({ "metrics": [{ "name": "x", "is": is }] });
    let question: Question = serde_json::from_value(question).unwrap();
    let problem = engine().ask(&question).unwrap_err();
    (problem.code, problem.message)
}

#[test]
fn one_number_of_what_each_has() {
    // Ann 60, Bo 45, Cy 100. The order without a name is of nobody.
    assert_eq!(one("AVERAGE(revenue BY Orders[Customer]) * 3"), json!(205));
    assert_eq!(one("MEDIAN(revenue BY Orders[Customer])"), json!(60));
    assert_eq!(one("MAX(revenue BY Orders[Customer])"), json!(100));
    assert_eq!(one("SUM(revenue BY Orders[Customer])"), json!(205));
    assert_eq!(one("COUNT(revenue BY Orders[Customer])"), json!(3));
    assert_eq!(one("PERCENTILE(revenue, 1 BY Orders[Customer])"), json!(100));
    assert_eq!(
        one("AVERAGE(SUM(Orders[Value]) / COUNT(Orders) BY Customers[Kind])"),
        json!(34.16666666666667)
    );
    // By two fields: Ann 30 and 30, Bo 45, Cy 100.
    assert_eq!(one("AVERAGE(revenue BY Orders[Customer], Orders[Shop])"), json!(51.25));
    // The date on which each came first.
    assert_eq!(one("MAX(MIN(Orders[Placed]) BY Orders[Customer])"), json!("2026-03-31"));
}

#[test]
fn only_those_for_whom_something_holds() {
    assert_eq!(one("again"), json!(2));
    assert_eq!(one("COUNTUNIQUE(Orders[Customer] WHERE orders > 1 AND revenue > 50)"), json!(1));
    assert_eq!(one("SUM(revenue BY Orders[Customer] WHERE orders > 1)"), json!(105));
    assert_eq!(one("COUNT(orders BY Orders[Customer] WHERE orders = 1)"), json!(1));
    // The rows are picked first: in Hill, Ann and Bo have two each.
    let hill = "COUNTUNIQUE(Orders[Customer] WHERE Orders[Shop] = \"Quay\" AND orders > 1)";
    assert_eq!(one(hill), json!(0));
    // Who is in the list of customers and never ordered.
    assert_eq!(one("COUNTUNIQUE(Customers[Name] WHERE orders = 0)"), json!(1));
    assert_eq!(one("again / COUNTUNIQUE(Orders[Customer]) * 3"), json!(2));
}

#[test]
fn it_is_worked_out_anew_for_each_row() {
    let by_month = ask(json!({
        "metrics": ["per_customer", "again", "orders"],
        "by": ["Calendar[Month]"],
        "where": ["Calendar[Year] = 2026"],
    }));
    let rows: Vec<Value> = by_month
        .as_array()
        .unwrap()
        .iter()
        .map(|r| json!([r[0]["name"], r[1], r[2], r[3]]))
        .collect();
    // January: Ann 40 and Bo 40. March: Ann 20 and Cy 100, and the order of nobody counts only as an order.
    assert_eq!(json!(rows), json!([["Jan 2026", 40, 1, 3], ["Mar 2026", 60, 0, 3]]));
    let by_shop =
        ask(json!({ "metrics": ["per_customer"], "by": ["Orders[Shop]"], "total": true }));
    assert_eq!(by_shop, json!([["Hill", 37.5], ["Quay", 65]]));
    let own = ask(json!({ "metrics": ["per_customer", "again"], "by": ["Orders[Customer]"] }));
    assert_eq!(own, json!([["Ann", 60, 1], ["Bo", 45, 1], ["Cy", 100, 0], [null, null, 0]]));
    let top = json!({ "metrics": ["per_customer"], "by": ["Orders[Shop]"],
        "top": { "field": "Orders[Shop]", "count": 1, "by": "revenue", "rest": true } });
    assert_eq!(ask(top), json!([["Quay", 65], [{ "rest": 1 }, 37.5]]));
}

#[test]
fn periods_can_be_what_it_is_worked_out_for() {
    // January 2025 has 5, January 80, March 127.
    assert_eq!(one("best_month"), json!(127));
    assert_eq!(one("AVERAGE(revenue BY Calendar[Month]) * 3"), json!(212));
    let by_year = json!({ "metrics": ["best_month", { "name": "n", "is": "COUNT(revenue BY Calendar[Month])" }],
        "by": ["Calendar[Year]"] });
    let by_year = ask(by_year);
    assert_eq!([&by_year[0][1], &by_year[0][2]], [&json!(5), &json!(1)]);
    assert_eq!([&by_year[1][1], &by_year[1][2]], [&json!(127), &json!(2)]);
    // One inside the other: the best month of each customer is 40, 40 and 100.
    assert_eq!(one("AVERAGE(best_month BY Orders[Customer])"), json!(60));
    assert_eq!(one("AVERAGE(MAX(revenue BY Orders[Shop]) BY Orders[Customer]) * 3"), json!(175));
    // Weekdays: Monday 10 + 20, Tuesday 30 + 100, Wednesday 40 + 7, Friday 5 (2025-01-09 is a Thursday).
    assert_eq!(one("MAX(revenue BY Calendar[Weekday])"), json!(130));
}

#[test]
fn earlier_times_and_wholes() {
    let year = |is: &str| {
        ask(json!({ "metrics": [{ "name": "x", "is": is }], "where": ["Calendar[Year] = 2026"] }))
            [0][0]
            .clone()
    };
    assert_eq!(year("AVERAGE(revenue BY Orders[Customer]) AT LAST YEAR"), json!(5));
    assert_eq!(year("AVERAGE(revenue AT LAST YEAR BY Orders[Customer])"), json!(5));
    assert_eq!(year("SUM(revenue BY Orders[Customer] WHERE revenue AT LAST YEAR > 0)"), json!(40));
    assert_eq!(year("AVERAGE(revenue BY Calendar[Month]) AT LAST YEAR"), json!(5));
    // The part that the largest customer has.
    assert_eq!(year("MAX(revenue SHARE OF TOTAL BY Orders[Customer])"), json!(100.0 / 207.0));
    let wide = json!({ "metrics": [{ "name": "x", "is": "per_customer OF ALL Orders[Shop] * 3" }], "by": ["Orders[Shop]"] });
    assert_eq!(ask(wide), json!([["Hill", 205], ["Quay", 205]]));
    let months = json!({ "metrics": [{ "name": "x", "is": "MAX(revenue BY Calendar[Month]) OF TOTAL" }], "by": ["Calendar[Year]"] });
    let months = ask(months);
    assert_eq!([&months[0][1], &months[1][1]], [&json!(127), &json!(127)]);
}

#[test]
fn a_filter_picks_those_for_whom_something_holds() {
    let filter = |more: Value| {
        let mut filters = vec![json!("orders > 1 BY Orders[Customer]")];
        filters.extend(more.as_array().unwrap().iter().cloned());
        json!({ "metrics": ["revenue", "orders"], "by": ["Orders[Customer]"], "where": filters })
    };
    assert_eq!(ask(filter(json!([]))), json!([["Ann", 60, 3], ["Bo", 45, 2]]));
    // Found among what the other filters let through.
    assert_eq!(ask(filter(json!(["Calendar[Year] = 2026"]))), json!([["Ann", 60, 3]]));
    let months = json!({ "metrics": ["revenue"], "where": ["revenue > 100 BY Calendar[Month]"], "total": true });
    assert_eq!(ask(months), json!([[127]]));
    let none = json!({ "metrics": ["orders"], "where": ["orders > 9 BY Orders[Customer]"] });
    assert_eq!(ask(none), json!([[0]]));
}

/// Those whom the other table does not have count too, and so do all when the metric itself is of the whole.
#[test]
fn everybody_with_rows_counts() {
    let mut engine = engine();
    let names = json!({ "name": "Customers", "columns": [
        { "name": "Name", "kind": "text", "values": ["Ann"] },
        { "name": "Kind", "kind": "text", "values": ["Home"] },
    ] });
    engine.set_table(serde_json::from_value(names).unwrap()).unwrap();
    let mut one = |is: &str| {
        let question = json!({ "metrics": [{ "name": "x", "is": is }] });
        let question: Question = serde_json::from_value(question).unwrap();
        plain(serde_json::to_value(engine.ask(&question).unwrap()).unwrap()["rows"][0][0].clone())
    };
    assert_eq!(one("COUNT(revenue BY Orders[Customer])"), json!(3));
    assert_eq!(one("COUNT(revenue BY Customers[Name])"), json!(1));
    assert_eq!(one("COUNT(orders OF ALL Orders[Shop] BY Orders[Shop])"), json!(2));
    assert_eq!(one("MAX(orders OF ALL Orders[Shop] BY Orders[Shop])"), json!(7));
}

#[test]
fn the_rows_behind_it_are_of_those_who_count() {
    let mut e = engine();
    let mut count = |is: &str, filters: Value| {
        let ask = json!({ "metric": { "name": "x", "is": is }, "where": filters, "table": "Orders", "fields": ["Orders[Value]"] });
        let ask: Behind = serde_json::from_value(ask).unwrap();
        e.behind(&ask).map(|rows| rows.count).map_err(|p| p.code)
    };
    assert_eq!(count("per_customer", json!([])), Ok(6));
    assert_eq!(count("again", json!([])), Ok(5));
    assert_eq!(count("again", json!(["Calendar[Year] = 2026"])), Ok(3));
    assert_eq!(count("SUM(revenue BY Calendar[Month] WHERE orders > 2)", json!([])), Ok(6));
    assert_eq!(count("revenue", json!(["orders > 1 BY Orders[Customer]"])), Ok(5));
    assert_eq!(
        count(
            "AVERAGE(MAX(revenue BY Orders[Shop] WHERE orders > 1) BY Orders[Customer])",
            json!([])
        ),
        Err(Code::Unsupported)
    );
}

#[test]
fn what_makes_no_sense_says_what_does() {
    for (is, words) in [
        (
            "AVERAGE(Orders[Value] BY Orders[Customer])",
            "AVERAGE(SUM(Orders[Value]) BY Orders[Customer])",
        ),
        ("COUNT(orders > 1 BY Orders[Customer])", "after WHERE"),
        ("COUNTUNIQUE(revenue BY Orders[Customer])", "COUNTUNIQUE takes the field"),
        (
            "SUM(Orders[Value] WHERE orders > 1)",
            "SUM(revenue BY Orders[Customer] WHERE orders > 1)",
        ),
        ("revenue WHERE orders > 1", "BY Orders[Customer]"),
        ("AVERAGE(5 BY Orders[Customer])", "needs a metric"),
        ("SUM(revenue WHERE orders > 1 BY Orders[Customer])", "BY stands before WHERE"),
        ("best_month AT PREVIOUS PERIOD", "inside the brackets"),
        ("orders > 1 BY Orders[Customer]", "is a filter for a whole question"),
        ("AVERAGE(target BY Orders[Customer])", ""),
    ] {
        let (_, message) = refused(is);
        assert!(message.contains(words), "{is}: {message}");
    }
    assert_eq!(refused("AVERAGE(target BY Orders[Customer])").0, Code::NoLink);
}
