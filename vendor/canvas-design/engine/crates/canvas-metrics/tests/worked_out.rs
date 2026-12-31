//! Fields that the model works out, clock times, links by weekday, and what a line says of a column.

use canvas_metrics::{Code, Engine, Line, Model, Question};
use serde_json::{Value, json};

fn page(model: &str, tables: Value) -> Engine {
    let mut engine = Engine::new();
    engine.set_model(Model::read(model).unwrap()).unwrap();
    for table in tables.as_array().unwrap() {
        engine.set_table(serde_json::from_value(table.clone()).unwrap()).unwrap();
    }
    engine
}

fn ask(engine: &mut Engine, question: Value) -> Value {
    let question: Question = serde_json::from_value(question).unwrap();
    serde_json::to_value(engine.ask(&question).unwrap()).unwrap()["rows"].clone()
}

fn col(name: &str, kind: &str, values: Value) -> Value {
    json!({ "name": name, "kind": kind, "values": values })
}

fn tickets() -> Value {
    json!([{ "name": "Tickets", "columns": [
        col("Opened", "date", json!(["2026-03-02", "2026-03-02", "2026-03-04", "2026-03-05", "2026-03-31"])),
        col("Closed", "date", json!(["2026-03-04", "2026-04-20", null, "2026-03-15", "2026-04-01"])),
        col("Team", "text", json!(["A", "B", "A", "B", "A"])),
        col("Size", "number", json!([1, 2, 3, null, 5])),
    ] }])
}

const TICKETS: &str = r#"
table Tickets date:Opened
Tickets[Band] = IF(Tickets[Days open] <= 7, "To 7 days", IF(Tickets[Days open] <= 30, "8 to 30 days", "Over 30 days"))
Tickets[Days open] = Tickets[Closed] - Tickets[Opened]
Tickets[Weekday] = Calendar[Weekday]
tickets = COUNT(Tickets)
days = AVERAGE(Tickets[Days open])
"#;

#[test]
fn a_field_from_others_is_like_any_other() {
    let mut page = page(TICKETS, tickets());
    assert!(page.wrong_fields().is_empty());
    // Bands stand in the order of their formula, and what is not closed is in none.
    assert_eq!(
        ask(&mut page, json!({ "metrics": ["tickets", "days"], "by": ["Tickets[Band]"] })),
        json!([
            ["To 7 days", 2, 1.5],
            ["8 to 30 days", 1, 10.0],
            ["Over 30 days", 1, 49.0],
            [null, 1, null]
        ])
    );
    assert_eq!(
        ask(&mut page, json!({ "metrics": ["tickets"], "where": ["Tickets[Days open] > 5"] })),
        json!([[2]])
    );
    assert_eq!(
        ask(
            &mut page,
            json!({ "metrics": ["tickets"], "where": ["Tickets[Weekday] = \"Monday\""] })
        ),
        json!([[2]])
    );
    // A new table takes the place of the old one, and its fields are worked out again.
    let mut other = tickets()[0].clone();
    other["columns"][1]["values"][1] = json!("2026-03-03");
    page.set_table(serde_json::from_value(other).unwrap()).unwrap();
    assert_eq!(ask(&mut page, json!({ "metrics": ["days"], "where": [] })), json!([[3.5]]));
}

#[test]
fn what_nobody_knows_stays_blank() {
    let model = r#"
table Tickets date:Opened
Tickets[A] = NOT Tickets[Size] > 2
Tickets[B] = Tickets[Size] > 2 OR Tickets[Team] = "B"
Tickets[C] = Tickets[Size] + 1
Tickets[D] = IF(Tickets[Closed] IS BLANK, "Open", IF(Tickets[Size] > 2, "Large", "Small"))
Tickets[E] = IFBLANK(Tickets[Size], 0) + 1
n = COUNT(Tickets)
"#;
    let mut page = page(model, tickets());
    let mut by = |field: &str| {
        ask(&mut page, json!({ "metrics": ["n"], "by": [format!("Tickets[{field}]")] }))
    };
    assert_eq!(by("A"), json!([[false, 2], [true, 2], [null, 1]]));
    assert_eq!(by("B"), json!([[false, 1], [true, 4]]));
    assert_eq!(by("C"), json!([[2, 1], [3, 1], [4, 1], [6, 1], [null, 1]]));
    assert_eq!(by("D"), json!([["Open", 1], ["Large", 1], ["Small", 2], [null, 1]]));
    assert_eq!(by("E"), json!([[1, 1], [2, 1], [3, 1], [4, 1], [6, 1]]));
}

#[test]
fn what_cannot_be_worked_out_says_why() {
    let model = r#"
table Tickets date:Opened
Tickets[A] = Tickets[B] + 1
Tickets[B] = Tickets[A] + 1
Tickets[C] = Tickets[D] + 1
Tickets[D] = Tickets[Nothing] + 1
Tickets[Team] = 1
Tickets[E] = SUM(Tickets[Size])
Tickets[G] = Shops[Name]
Shops[X] = 1
n = COUNT(Tickets)
"#;
    let mut tables = tickets();
    tables
        .as_array_mut()
        .unwrap()
        .push(json!({ "name": "Shops", "columns": [col("Name", "text", json!(["x"]))] }));
    let mut page = page(model, tables);
    let wrong: Vec<(String, Code)> = page
        .wrong_fields()
        .into_iter()
        .map(|p| (p.field.clone().unwrap_or_default(), p.code))
        .collect();
    let field = |name: &str| format!("Tickets[{name}]");
    for (name, code) in [
        ("C", Code::UnknownName),
        ("D", Code::UnknownName),
        ("Team", Code::TwiceNamed),
        ("E", Code::WrongType),
        ("G", Code::NoLink),
    ] {
        assert!(wrong.contains(&(field(name), code)), "{name}: {wrong:?}");
    }
    assert_eq!(wrong.iter().filter(|(_, code)| *code == Code::Circular).count(), 2, "{wrong:?}");
    // The rest still works, and a question for one of them says what is wrong.
    assert_eq!(ask(&mut page, json!({ "metrics": ["n"] })), json!([[5]]));
    let question =
        serde_json::from_value(json!({ "metrics": ["n"], "by": ["Tickets[C]"] })).unwrap();
    let problem = page.ask(&question).unwrap_err();
    assert_eq!(problem.message, "Tickets[D] cannot be worked out. Tickets has no field Nothing.");
    for twice in ["T[A] = 1\nt[a] = 2", "column T[A] is text\ncolumn T[A] is number"] {
        let problem = Engine::new().set_model(Model::read(twice).unwrap()).unwrap_err();
        assert_eq!(problem.code, Code::TwiceNamed);
    }
}

#[test]
fn clock_times() {
    let model = r#"
table Runs date:Date
Runs[Hour] = HOUR(Runs[Planned])
Runs[Raw] = SECONDS(Runs[Planned], Runs[Left])
Runs[Late] = IF(Runs[Raw] < -43200, Runs[Raw] + 86400, Runs[Raw]) / 60
runs = COUNT(Runs)
late = AVERAGE(Runs[Late])
took = SUM(SECONDS(Runs[Start], Runs[End])) / 3600
days = SUM(DAY(Runs[End]) - DAY(Runs[Start]))
first = MIN(HOUR(Runs[Start]))
"#;
    let mut page = page(
        model,
        json!([{ "name": "Runs", "columns": [
        col("Date", "date", json!(["2026-11-02", "2026-11-02", "2026-11-03", "2026-11-03"])),
        col("Planned", "text", json!(["07:10", "07:55", "23:59", "7:30 pm"])),
        col("Left", "text", json!(["07:12:00", "07:54:00", "00:04:00", null])),
        col("Start", "datetime", json!(["2026-11-02T22:00:00", "2026-11-02T08:30:00", null, "2026-11-03T09:00:00"])),
        col("End", "datetime", json!(["2026-11-03T01:00:00", "2026-11-02T09:00:00", "2026-11-03T09:00:00", "2026-11-03T09:00:00"])),
    ] }]),
    );
    assert_eq!(page.wrong_fields(), []);
    assert_eq!(
        ask(&mut page, json!({ "metrics": ["runs", "late"], "by": ["Runs[Hour]"] })),
        json!([[7, 2, 0.5], [19, 1, null], [23, 1, 5.0]])
    );
    assert_eq!(
        ask(&mut page, json!({ "metrics": ["took", "days", "first"] })),
        json!([[3.5, 1, 8]])
    );
}

#[test]
fn a_text_that_is_no_time_is_an_error() {
    let mut page = page(
        "Runs[Hour] = HOUR(Runs[Planned])\nsum = SUM(Runs[Hour])",
        json!([{ "name": "Runs", "columns": [col("Planned", "text", json!(["07:10", "late"]))] }]),
    );
    assert_eq!(ask(&mut page, json!({ "metrics": ["sum"] })), json!([[{ "error": "bad_value" }]]));
    for (formula, says) in [
        ("SUM(HOUR(1))", "needs a time"),
        ("SUM(DAY(Runs[Planned]))", "DAY needs a date with a time"),
        ("SUM(SECONDS(Runs[Planned], 3))", "needs a time"),
    ] {
        let question = json!({ "metrics": [{ "name": "x", "is": formula }] });
        let problem = page.ask(&serde_json::from_value(question).unwrap()).unwrap_err();
        assert!(problem.message.contains(says), "{formula}: {problem}");
    }
}

#[test]
fn dishes_by_week_weekday_and_option() {
    let model = r#"
table Meals date:Date
table Menu
table Hours
link Meals[Rota], Calendar[Weekday], Meals[Option] -> Menu[Week], Menu[Day], Menu[Option]
link Meals[Weekday] -> Hours[Day]
Meals[Weekday] = Calendar[Weekday]
served = SUM(Meals[Served])
"#;
    let mut page = page(
        model,
        json!([
            { "name": "Meals", "columns": [
                col("Date", "date", json!(["2026-09-07", "2026-09-08", "2026-09-14", "2026-09-16"])),
                col("Rota", "text", json!(["A", "A", "B", "B"])),
                col("Option", "text", json!(["Main", "Main", "Main", "Main"])),
                col("Served", "number", json!([10, 20, 30, 40])),
            ] },
            { "name": "Menu", "columns": [
                col("Week", "text", json!(["A", "A", "B"])),
                col("Day", "text", json!(["Mon", "Tue", "Mon"])),
                col("Option", "text", json!(["Main", "Main", "Main"])),
                col("Dish", "text", json!(["Pie", "Soup", "Rice"])),
            ] },
            { "name": "Hours", "columns": [
                col("Day", "text", json!(["mon", "Tues", "Wed."])),
                col("Open", "number", json!([8, 9, 10])),
            ] },
        ]),
    );
    let links = page.links();
    assert_eq!(
        (links[0].unmatched, &links[0].examples[..]),
        (1, &["B, Wednesday, Main".to_string()][..])
    );
    assert_eq!((links[1].unmatched, &links[1].problem), (0, &None));
    assert_eq!(
        ask(&mut page, json!({ "metrics": ["served"], "by": ["Menu[Dish]"] })),
        json!([["Pie", 10], ["Rice", 30], ["Soup", 20], [null, 40]])
    );
    assert_eq!(
        ask(&mut page, json!({ "metrics": ["served"], "by": ["Hours[Open]"] })),
        json!([[8, 40], [9, 20], [10, 40]])
    );
}

#[test]
fn lines_are_written_as_they_are_read() {
    for line in [
        "Tickets[Days open] = Tickets[Closed] - Tickets[Opened]",
        "'All tickets'[Late] = 'All tickets'[Days] > 5 note:\"More than a week of work\"",
        "Stages[Column] = HOUR(Stages[At])",
        "column Orders[Placed] is date, day first",
        "column Orders[Placed] is date, month first, empty \"-\" \"n/a\"",
        "column Orders[Price] is number, decimal comma",
        "column Orders[Code] is text",
        "column Orders[Paid] is yes or no",
        "link Meals[Rota], Calendar[Weekday] -> Menu[Week], Menu[Day]",
        "link Calendar[Weekday], Meals[Rota] -> Menu[Day], Menu[Week]",
    ] {
        let read = Line::read(line).unwrap();
        assert_eq!(read.to_string(), line);
        let json = serde_json::to_string(&read).unwrap();
        assert_eq!(serde_json::from_str::<Line>(&json).unwrap(), read);
    }
    for (line, says) in [
        ("link Calendar[Weekday] -> Hours[Day]", "Visits[Weekday]"),
        ("link Hours[Day] -> Calendar[Weekday]", "before the arrow"),
        ("Calendar[Winter] = 1", "Give the new one to a table"),
        ("column Orders[Code] is money", "number, text, date"),
        ("column Orders[Code] is text, day first", "“empty”"),
    ] {
        let problem = Line::read(line).unwrap_err();
        assert!(problem.message.contains(says), "{line}: {problem}");
    }
    assert!(matches!(Line::read("column = SUM(T[A])").unwrap(), Line::Metric(_)));
}

/// Rows can be late, such as the result of a query that has not run. Only what needs them waits, and nothing takes
/// another way around them.
#[test]
fn a_table_without_its_rows_stops_only_what_needs_it() {
    let model = r#"
table Sales from sales.csv
table Orders from orders.csv
table Shops from shops.csv
table Regions from regions.csv
table Stock from stock.csv date:Day
link Sales[Order] -> Orders[Order]
link Orders[Shop] -> Shops[Shop]
link Shops[Region] -> Regions[Region]
link Stock[Shop] -> Shops[Shop]
Sales[Late] = IF(Orders[Days] > 5, "Late", "In time")
revenue = SUM(Sales[Revenue])
stock = SUM(Stock[Pieces])
orders = COUNT(Orders)
both = revenue / orders
"#;
    let text = |name: &str, all: Value| col(name, "text", all);
    let tables = json!([
        { "name": "Sales", "columns": [
            text("Order", json!(["1", "2"])), col("Revenue", "number", json!([10, 20])) ] },
        { "name": "Orders", "columns": [
            text("Order", json!(["1", "2"])), text("Shop", json!(["Harbor", "Mill"])),
            col("Days", "number", json!([3, 9])),
            col("Placed", "date", json!(["2026-03-02", "2026-04-02"])) ] },
        { "name": "Shops", "columns": [
            text("Shop", json!(["Harbor", "Mill"])), text("Region", json!(["North", "South"])),
            col("Opened", "date", json!(["2020-01-01", "2021-01-01"])) ] },
        { "name": "Regions", "columns": [
            text("Region", json!(["North", "South"])), text("Head", json!(["Dana", "Lee"])) ] },
        { "name": "Stock", "columns": [
            text("Shop", json!(["Harbor", "Mill"])), col("Pieces", "number", json!([5, 6])),
            col("Day", "date", json!(["2026-03-02", "2026-03-02"])) ] },
    ]);
    let mut page = page(model, tables.clone());
    let question = |metric: &str, by: &str| -> Question {
        let by: Vec<&str> = Some(by).filter(|by| !by.is_empty()).into_iter().collect();
        serde_json::from_value(json!({ "metrics": [metric], "by": by })).unwrap()
    };
    let all = [
        ("revenue", ""),
        ("revenue", "Shops[Region]"),
        ("revenue", "Regions[Head]"),
        ("revenue", "Calendar[Month]"),
        ("revenue", "Sales[Late]"),
        ("stock", ""),
        ("stock", "Regions[Head]"),
        ("stock", "Calendar[Month]"),
        ("orders", ""),
        ("both", ""),
    ];
    let mut waiting = |gone: &str| -> Vec<(&str, &str)> {
        page.drop_table(gone);
        let mut waiting = Vec::new();
        for (metric, by) in all {
            if let Err(problem) = page.ask(&question(metric, by)) {
                assert_eq!(problem.code, Code::NoData, "{problem}");
                let says = format!("The rows of {gone} are not there yet.");
                assert!(problem.message.ends_with(&says), "{metric} by {by}: {problem}");
                waiting.push((metric, by));
            }
        }
        let back = tables.as_array().unwrap().iter().find(|t| t["name"] == gone).unwrap();
        page.set_table(serde_json::from_value(back.clone()).unwrap()).unwrap();
        waiting
    };
    // Sales go by the date of their order, and never by the day on which a shop opened.
    assert_eq!(
        waiting("Orders"),
        [&all[1..5], &all[8..]].concat(),
        "everything about orders, and nothing about the stock"
    );
    assert_eq!(waiting("Shops"), [all[1], all[2], all[6]]);
    assert_eq!(waiting("Regions"), [all[2], all[6]]);
    assert_eq!(waiting("Stock"), all[5..8]);
    for (metric, by) in all {
        page.ask(&question(metric, by)).unwrap();
    }
}

#[test]
fn a_second_way_or_date_that_waits_is_no_reason_to_take_the_first() {
    let model = r#"
table Sales from sales.csv
table Shops from shops.csv
table Orders from orders.csv
link Sales[Shop] -> Shops[Shop]
link Sales[Order] -> Orders[Order]
link Orders[Shop] -> Shops[Shop]
revenue = SUM(Sales[Revenue])
"#;
    let text = |name: &str| col(name, "text", json!(["1"]));
    let mut page = page(
        model,
        json!([
            { "name": "Sales", "columns": [
                text("Shop"), text("Order"), col("Revenue", "number", json!([10])) ] },
            { "name": "Shops", "columns": [
                text("Shop"), text("City"), col("Opened", "date", json!(["2020-01-01"])) ] },
        ]),
    );
    assert!(!page.dates().contains_key("Sales"));
    for by in ["Shops[City]", "Calendar[Year]"] {
        let question = json!({ "metrics": ["revenue"], "by": [by] });
        let problem = page.ask(&serde_json::from_value(question).unwrap()).unwrap_err();
        assert_eq!(problem.message, "The rows of Orders are not there yet.", "{by}");
    }
    let of = page.model().metrics[0].clone();
    let about = page.describe(&of);
    assert_eq!(about.problem, None);
    assert!(!about.fields.contains(&"Shops[City]".to_string()));
}
