//! What an answer says beside its numbers: the edges, the problems, and the rows behind a number.

use canvas_metrics::wire::Session;
use serde_json::{Value as Json, json};

struct Page(Session);

impl Page {
    fn new(model: &str) -> Page {
        let twelve: Json = serde_json::from_str(include_str!("twelve.json")).unwrap();
        let mut page = Page(Session::default());
        for table in twelve["tables"].as_array().unwrap() {
            page.ok(json!({ "op": "table", "table": table }));
        }
        page.ok(json!({ "op": "model", "text": format!(
            "table Sales from sales date:Date\nlink Sales[Shop] -> Shops[Shop]\nlink Targets[Shop] -> Shops[Shop]\n\
             link Stock[Shop] -> Shops[Shop]\nrevenue = SUM(Sales[Revenue])\n{model}") }));
        page
    }

    fn send(&mut self, request: Json) -> Json {
        serde_json::from_str(&self.0.answer(&request.to_string())).unwrap()
    }

    fn ok(&mut self, request: Json) -> Json {
        let answer = self.send(request.clone());
        assert!(answer["error"].is_null(), "{request}\n{answer}");
        answer["ok"].clone()
    }

    fn rows(&mut self, question: Json) -> Json {
        self.ok(json!({ "op": "ask", "question": question }))["rows"].clone()
    }

    fn problem(&mut self, metric: &str, by: &[&str]) -> (String, String) {
        let question = json!({ "metrics": [{ "name": "m", "is": metric }], "by": by });
        let answer = self.send(json!({ "op": "ask", "question": question }));
        let text = |key: &str| answer["error"][key].as_str().unwrap_or("").to_string();
        assert!(!answer["error"].is_null(), "{metric}: {answer}");
        (text("code"), text("message"))
    }
}

#[test]
fn what_cannot_be_asked_says_why() {
    let mut page = Page::new("a = b\nb = a + 1");
    for (metric, by, code, words) in [
        ("a", &[][..], "circular", "a → b → a"),
        ("sales", &[], "wrong_type", "COUNT(sales)"),
        ("nothing", &[], "unknown_name", "There is no metric nothing"),
        ("SUM(Sales[Price])", &[], "unknown_name", "Sales has no field Price"),
        ("SUM(Sales[Shop])", &[], "wrong_type", "needs a number"),
        ("Sales[Revenue]", &[], "wrong_type", "SUM(Sales[Revenue])"),
        ("SUM(Shops[Shop])", &["Calendar[Month]"], "wrong_type", ""),
        ("COUNT(Shops)", &["Calendar[Month]"], "no_date", ""),
        ("COUNT(Shops)", &["Sales[Date]"], "no_date", ""),
        ("revenue", &["Stock[Units]"], "no_link", ""),
        ("revenue WHERE Sales[Revenue] = \"much\"", &[], "wrong_type", ""),
        ("SUM(Sales[Revenue] * Targets[Target])", &[], "no_link", ""),
    ] {
        let (found, message) = page.problem(metric, by);
        assert_eq!(found, code, "{metric}: {message}");
        assert!(message.contains(words), "{metric}: {message}");
    }
}

#[test]
fn a_number_that_cannot_be_worked_out_is_an_error_and_never_a_guess() {
    let mut page = Page::new("");
    let question = json!({ "metrics": [
        { "name": "a", "is": "revenue / 0" },
        { "name": "b", "is": "revenue AT LAST YEAR" },
        { "name": "c", "is": "IFBLANK(revenue WHERE Shops[Shop] = \"Moon\", 0)" },
        { "name": "d", "is": "revenue WHERE Shops[Shop] = \"Moon\"" }
    ] });
    let rows = page.rows(question);
    assert_eq!(
        rows,
        json!([[{ "error": "divided_by_zero" }, { "error": "needs_period" }, 0, null]])
    );
    // The groups are there all the same.
    let by = page.rows(json!({ "metrics": [{ "name": "b", "is": "revenue AT LAST YEAR" }], "by": ["Shops[Region]"] }));
    assert_eq!(
        by,
        json!([["North", { "error": "needs_period" }], ["South", { "error": "needs_period" }]])
    );

    // An error in a cell of the source.
    page.ok(json!({ "op": "table", "table": { "name": "Costs", "columns": [
        { "name": "Kind", "kind": "text", "values": ["Rent", "Rent", "Power"] },
        { "name": "Cost", "kind": "number", "values": [1, { "error": "#REF!" }, 2] }
    ] } }));
    let costs = page.rows(
        json!({ "metrics": [{ "name": "c", "is": "SUM(Costs[Cost])" }], "by": ["Costs[Kind]"] }),
    );
    assert_eq!(costs, json!([["Power", 2], ["Rent", { "error": "bad_value" }]]));
    let costs = page
        .rows(json!({ "metrics": [{ "name": "c", "is": "COUNT(Costs WHERE Costs[Cost] > 1)" }] }));
    assert_eq!(costs, json!([[{ "error": "bad_value" }]]));
}

#[test]
fn a_rate_with_nothing_to_compare_with_is_blank() {
    let mut page = Page::new("before = revenue AT LAST YEAR\nspread = MAX(Sales[Revenue])");
    // Nothing is known of 2024. 2026 has 500.00, and 2025 had 350.30 up to 15 February.
    let growth = |is: &str| json!({ "name": "m", "is": is });
    for is in [
        "revenue / before - 1",
        "(revenue - before) / before",
        "-1 + revenue / before",
        "ROUND(revenue / before, 9) - 1",
    ] {
        let rows = page.rows(json!({ "metrics": [growth(is)], "by": ["Calendar[Year]"] }));
        assert_eq!(rows[0][1], Json::Null, "{is}");
        assert!((rows[1][1].as_f64().unwrap() - 149.7 / 350.3).abs() < 1e-9, "{is}: {rows}");
    }
    // Station sold nothing in January. A blank amount is nothing, and any other blank is no answer.
    for (is, wanted) in [
        ("revenue - 1", Json::Null),
        ("1 - revenue / 10", Json::Null),
        ("spread - SUM(Targets[Target])", Json::Null),
        ("revenue / 2 - SUM(Targets[Target])", json!(-25.0)),
        ("revenue - SUM(Targets[Target])", json!(-25.0)),
        ("revenue * 1.1 - SUM(Targets[Target])", json!(-25.0)),
        ("IFBLANK(revenue, 0) - 1", json!(-1)),
        ("IFBLANK(revenue, 0) - revenue", json!(0)),
        ("SUM(Sales[Revenue] - 1)", Json::Null),
    ] {
        // The target is of February, so it is asked for without a month.
        let is = is.replace("revenue", "(SUM(Sales[Revenue] WHERE Calendar[Month] = 2026-01))");
        let is = is.replace("spread", "MAX(Sales[Revenue] WHERE Calendar[Month] = 2026-01)");
        let is = is.replace(
            "SUM(Sales[Revenue] - 1)",
            "SUM(Sales[Revenue] - 1 WHERE Calendar[Month] = 2026-01)",
        );
        let rows =
            page.rows(json!({ "metrics": [growth(&is)], "where": ["Shops[Shop] = \"Station\""] }));
        assert_eq!(rows[0][0], wanted, "{is}");
    }
    // In a row too: a sale without an amount does not cost 1.
    page.ok(json!({ "op": "table", "table": { "name": "T", "columns": [
        { "name": "a", "kind": "number", "values": [5, null, 4] },
        { "name": "b", "kind": "number", "values": [1, 1, null] }
    ] } }));
    let rows = page.rows(
        json!({ "metrics": [growth("SUM(T[a] - 1)"), { "name": "n", "is": "SUM(T[a] - T[b])" }] }),
    );
    assert_eq!(rows, json!([[7, 7]]));
}

#[test]
fn a_period_that_one_table_has_only_half_of_is_noted() {
    let mut page = Page::new("target = SUM(Targets[Target])\nso_far = target UP TO Sales");
    // Sales end on 15 February 2026. The targets of February are written on its first day, and stand for all of it.
    let mut notes = |metrics: &[&str], by: &[&str], filters: &[&str]| -> Vec<String> {
        let question = json!({ "metrics": metrics, "by": by, "where": filters });
        let answer = page.ok(json!({ "op": "ask", "question": question }));
        let one = |n: &Json| {
            assert_eq!(
                (&n["code"], &n["until"]),
                (&json!("uneven_end"), &json!("2026-02-15")),
                "{n}"
            );
            assert_eq!(
                n["message"],
                "Sales has numbers up to 15 Feb 2026, and Targets up to 28 Feb 2026."
            );
            n["metric"].as_str().unwrap().to_string()
        };
        // They also begin later than the sales, which is another note.
        let notes = answer["notes"].as_array().unwrap().iter();
        notes.filter(|n| n["code"] != "uneven_start").map(one).collect()
    };
    assert_eq!(notes(&["revenue", "target"], &["Calendar[Month]"], &[]), ["target"]);
    assert_eq!(notes(&["revenue", "target"], &[], &[]), ["target"]);
    assert_eq!(notes(&["revenue", "so_far"], &[], &[]), ["so_far"]);
    // January is over, and one table alone is even with itself.
    assert!(notes(&["revenue", "target"], &[], &["Calendar[Month] = 2026-01"]).is_empty());
    assert!(notes(&["target"], &["Calendar[Month]"], &[]).is_empty());

    // Targets for every month until June, of 100 each.
    let days: Vec<String> = (1..=6).map(|m| format!("2026-0{m}-01")).collect();
    page.ok(json!({ "op": "table", "table": { "name": "Targets", "columns": [
        { "name": "Month", "kind": "date", "values": days },
        { "name": "Shop", "kind": "text", "values": vec!["Harbor"; 6] },
        { "name": "Target", "kind": "decimal", "values": vec![100; 6] }
    ] } }));
    let year = page.rows(
        json!({ "metrics": ["revenue", "target", "so_far"], "where": ["Calendar[Year] = 2026"] }),
    );
    assert_eq!(year, json!([[500.0, 600.0, 200.0]]));
    // How far apart they are: 15 February to the end of June, and to the end of February.
    let mut lacks = |metric: &str| {
        let question =
            json!({ "metrics": ["revenue", metric], "where": ["Calendar[Year] = 2026"] });
        page.ok(json!({ "op": "ask", "question": question }))["notes"][0]["lacks"].clone()
    };
    assert_eq!(lacks("target"), json!({ "days": 135, "of": 181 }));
    assert_eq!(lacks("so_far"), json!({ "days": 13, "of": 59 }));
    let months = page.rows(json!({ "metrics": ["target", "so_far"], "by": ["Calendar[Month]"] }));
    let so_far: Vec<&Json> = months.as_array().unwrap().iter().map(|r| &r[2]).collect();
    assert_eq!(
        so_far,
        [&json!(100.0), &json!(100.0), &Json::Null, &Json::Null, &Json::Null, &Json::Null]
    );
    // A target for each day is cut on the day itself, and then both are even.
    let days: Vec<String> = (10..=20).map(|d| format!("2026-02-{d}")).collect();
    page.ok(json!({ "op": "table", "table": { "name": "Targets", "columns": [
        { "name": "Day", "kind": "date", "values": days },
        { "name": "Shop", "kind": "text", "values": vec!["Harbor"; 11] },
        { "name": "Target", "kind": "decimal", "values": vec![1; 11] }
    ] } }));
    let question = json!({ "metrics": ["revenue", "target", "so_far"], "where": ["Calendar[Month] = 2026-02"] });
    let answer = page.ok(json!({ "op": "ask", "question": question }));
    assert_eq!(answer["rows"], json!([[199.7, 11.0, 6.0]]));
    assert_eq!(answer["notes"].as_array().unwrap().len(), 1, "{answer}");
    let behind = json!({ "metric": "so_far", "where": ["Calendar[Month] = 2026-02"] });
    assert_eq!(page.ok(json!({ "op": "behind", "behind": behind }))["count"], 6);
    // When the sales go on, the same metric does too.
    page.ok(json!({ "op": "table", "table": { "name": "Sales", "columns": [
        { "name": "Date", "kind": "date", "values": ["2026-02-18"] },
        { "name": "Shop", "kind": "text", "values": ["Harbor"] },
        { "name": "Revenue", "kind": "decimal", "values": [5] }
    ] } }));
    assert_eq!(page.rows(json!({ "metrics": ["so_far"] })), json!([[9.0]]));
}

#[test]
fn rows_without_a_match_count_under_a_blank() {
    let mut page = Page::new("");
    let links = page.ok(json!({ "op": "table", "table": { "name": "Shops", "columns": [
        { "name": "Shop", "kind": "text", "values": ["Old Mill", "Harbor"] },
        { "name": "Region", "kind": "text", "values": ["North", "South"] }
    ] } }));
    let sales =
        links.as_array().unwrap().iter().find(|l| l["link"] == "link Sales[Shop] -> Shops[Shop]");
    assert_eq!(sales.unwrap()["unmatched"], 1, "{links}");
    assert_eq!(sales.unwrap()["examples"], json!(["Station"]));
    let rows = page.rows(json!({ "metrics": ["revenue"], "by": ["Shops[Region]"] }));
    assert_eq!(rows, json!([["North", 350.2], ["South", 629.9], [null, 19.9]]));

    // Two shops of one name: nobody can say which a sale is of.
    page.ok(json!({ "op": "table", "table": { "name": "Shops", "columns": [
        { "name": "Shop", "kind": "text", "values": ["Harbor", "Harbor"] },
        { "name": "Region", "kind": "text", "values": ["North", "South"] }
    ] } }));
    assert_eq!(page.problem("revenue", &["Shops[Region]"]).0, "repeated_key");
}

#[test]
fn the_date_of_a_linked_table_is_not_the_date_of_the_facts() {
    let mut page = Page::new(
        "before = revenue AT LAST YEAR\nshops = COUNT(Shops)\nstock = LAST(Stock[Units])",
    );
    page.ok(json!({ "op": "table", "table": { "name": "Shops", "columns": [
        { "name": "Shop", "kind": "text", "values": ["Old Mill", "Harbor", "Station"] },
        { "name": "Region", "kind": "text", "values": ["North", "South", "South"] },
        { "name": "Opened", "kind": "date", "values": ["2020-03-05", "2021-06-01", "2020-11-30"] }
    ] } }));
    let names = |rows: Json| -> Vec<Json> {
        let one = |r: &Json| json!([r[0]["name"], r[1], r[2]]);
        rows.as_array().unwrap().iter().map(one).collect()
    };
    let opened = json!({ "field": "Shops[Opened]", "each": "year" });
    // Old Mill sold 350.20 in all, Harbor 629.90 and Station 19.90.
    let one = page.rows(json!({ "metrics": ["revenue"], "where": ["Shops[Opened] = 2020-03"] }));
    assert_eq!(one, json!([[350.2]]));
    let picked = json!({ "field": "Shops[Opened]", "each": "year", "is": ["2020-01-01"] });
    let one = page.rows(json!({ "metrics": ["revenue"], "where": [picked] }));
    assert_eq!(one, json!([[370.1]]));
    let inside =
        json!({ "name": "m", "is": "SUM(Sales[Revenue] WHERE Shops[Opened] < 2021-01-01)" });
    assert_eq!(page.rows(json!({ "metrics": [inside] })), json!([[370.1]]));
    let years = page.rows(json!({ "metrics": ["revenue", "shops"], "by": [opened] }));
    assert_eq!(names(years), [json!(["2020", 370.1, 2]), json!(["2021", 629.9, 1])]);

    // An earlier time moves the days of the sales, and leaves the day of the opening alone: 150.10 and 200.20.
    let question = json!({ "metrics": ["revenue", "before"], "by": [opened], "where": ["Calendar[Year] = 2026"] });
    assert_eq!(
        names(page.rows(question)),
        [json!(["2020", 220.0, 150.1]), json!(["2021", 280.0, 200.2])]
    );
    let stock = page.rows(json!({ "metrics": ["stock"], "where": ["Shops[Opened] < 2021-01-01"] }));
    assert_eq!(stock, json!([[null]]));
    // The share is one of all shops, whenever they opened.
    let part = json!({ "metrics": [{ "name": "m", "is": "revenue SHARE OF ALL Shops" }], "where": ["Shops[Opened] >= 2021-01-01"] });
    assert_eq!(page.rows(part), json!([[0.6299]]));
    let behind = json!({ "metric": "revenue", "where": ["Shops[Opened] = 2020-11"] });
    assert_eq!(page.ok(json!({ "op": "behind", "behind": behind }))["count"], 1);

    // For the shops themselves it is their date. The last opening was on 1 June, so 2020 counts up to that day.
    let last = json!({ "name": "last", "is": "shops AT LAST YEAR" });
    let years = page.rows(json!({ "metrics": ["shops", last], "by": [opened] }));
    assert_eq!(names(years), [json!(["2020", 2, 0]), json!(["2021", 1, 1])]);
    // Both at once cannot be: the day would have to move for one and stay for the other.
    let both = json!({ "metrics": ["revenue", last], "by": [opened] });
    let answer = page.send(json!({ "op": "ask", "question": both }));
    assert_eq!(answer["error"]["code"], "unsupported", "{answer}");

    // The date of the sales still stands for the calendar, also for the targets.
    page.ok(json!({ "op": "model", "text": "table Sales from sales date:Date\nlink Sales[Shop] -> Shops[Shop]\n\
        link Targets[Shop] -> Shops[Shop]\ngap = SUM(Sales[Revenue]) - SUM(Targets[Target])" }));
    let gap = page.rows(json!({ "metrics": ["gap"], "where": ["Sales[Date] >= 2026-02-01"] }));
    assert_eq!(gap, json!([[-15.3]]));
}

#[test]
fn every_period_and_order_and_limit() {
    let mut page = Page::new("");
    let question = json!({ "metrics": ["revenue"], "by": ["Calendar[Month]"], "every_period": true, "limit": 4,
        "where": ["Calendar[Date] >= 2025-02-01"] });
    let answer = page.ok(json!({ "op": "ask", "question": question }));
    let short = |r: &Json| (r[0]["name"].as_str().unwrap().to_string(), r[1].clone());
    let rows: Vec<_> = answer["rows"].as_array().unwrap().iter().map(short).collect();
    assert_eq!(rows[0], ("Feb 2025".into(), json!(199.7)));
    assert_eq!(rows[1], ("Mar 2025".into(), Json::Null));
    assert_eq!(answer["more"], 9);
    let rows = page.rows(json!({ "metrics": ["revenue"], "by": ["Shops[Shop]"],
        "order": [{ "by": "revenue", "down": true }], "limit": 1 }));
    assert_eq!(rows, json!([["Harbor", 629.9]]));
}

#[test]
fn a_pressed_bar_becomes_a_filter() {
    let mut page = Page::new("");
    for field in [
        "Calendar[Month]",
        "Calendar[Quarter]",
        "Calendar[Year]",
        "Calendar[Week]",
        "Calendar[Date]",
        "Calendar[Weekday]",
        "Calendar[Month of year]",
        "Shops[Region]",
        "Sales[Orders]",
    ] {
        let rows = page.rows(json!({ "metrics": ["revenue"], "by": [field] }));
        for row in rows.as_array().unwrap() {
            let picked = json!({ "field": field, "is": [row[0]] });
            let one = page.rows(json!({ "metrics": ["revenue"], "where": [picked] }));
            assert_eq!(one[0][0], row[1], "{picked}");
        }
    }
}

#[test]
fn the_rows_behind_a_number_add_up_to_it() {
    let mut page = Page::new(
        "before = revenue AT LAST YEAR\nstock = LAST(Stock[Units] BY Stock[Shop])\nrolling = revenue OVER LAST 28 DAYS",
    );
    let month = json!({ "field": "Calendar[Month]", "is": ["2026-02-01"] });
    for (metric, field, count, total) in [
        ("revenue", "Sales[Revenue]", 3, 199.7),
        ("before", "Sales[Revenue]", 1, 50.0),
        ("rolling", "Sales[Revenue]", 4, 379.9),
        ("stock", "Stock[Units]", 2, 61.0),
    ] {
        let behind =
            json!({ "metric": metric, "where": [month], "fields": [field, "Shops[Region]"] });
        let found = page.ok(json!({ "op": "behind", "behind": behind }));
        assert_eq!(found["count"], count, "{metric}: {found}");
        let sum: f64 =
            found["rows"].as_array().unwrap().iter().map(|r| r[0].as_f64().unwrap()).sum();
        assert!((sum - total).abs() < 1e-9, "{metric}: {found}");
    }
    let page_two = json!({ "metric": "revenue", "skip": 2, "limit": 2 });
    let found = page.ok(json!({ "op": "behind", "behind": page_two }));
    assert_eq!((found["count"].clone(), found["rows"].as_array().unwrap().len()), (json!(9), 2));
}

#[test]
fn a_metric_says_what_it_is_made_of() {
    let mut page = Page::new("target = SUM(Targets[Target])\ngap = revenue - target");
    let gap = page.ok(json!({ "op": "describe", "metric": "gap" }));
    assert_eq!(gap["uses"], json!(["revenue", "target"]));
    assert_eq!(gap["tables"], json!(["Sales", "Targets"]));
    let fields: Vec<&str> =
        gap["fields"].as_array().unwrap().iter().map(|f| f.as_str().unwrap()).collect();
    assert!(fields.contains(&"Shops[Region]") && fields.contains(&"Calendar[Month]"));
    assert!(!fields.contains(&"Sales[Orders]"));
    let new = page.ok(json!({ "op": "describe", "metric": "x = revenue + nothing" }));
    assert_eq!(new["problem"]["code"], "unknown_name");
}

#[test]
fn lines_go_to_menus_and_back() {
    let mut page = Page::new("");
    let line = "gap = revenue - SUM(Targets[Target]) \"Against target\" currency good:up";
    let parts = page.ok(json!({ "op": "read", "line": line }));
    assert_eq!(page.ok(json!({ "op": "write", "parts": parts })), line);
}

#[test]
fn a_calendar_of_whole_weeks_compares_the_same_weeks() {
    let mut page = Page(Session::default());
    page.ok(
        json!({ "op": "model", "text": "calendar year:Feb week:Sunday weeks:4-5-4 named:start\n\
        n = SUM(T[n])\nbefore = n AT LAST YEAR" }),
    );
    // The first days of the years 2023 and 2024, and the 53rd week of 2023.
    page.ok(json!({ "op": "table", "table": { "name": "T", "columns": [
        { "name": "Day", "kind": "date", "values": ["2023-01-29", "2024-01-28", "2024-02-04", "2025-02-01"] },
        { "name": "n", "kind": "number", "values": [1, 10, 100, 1000] }
    ] } }));
    let years = page.rows(json!({ "metrics": ["n", "before"], "by": ["Calendar[Year]"] }));
    assert_eq!((&years[1][1], &years[1][2]), (&json!(1100), &json!(11)));
    let weeks = page.rows(json!({ "metrics": ["n", "before"], "by": ["Calendar[Week]"], "where": ["Calendar[Week] = 2024-02-04"] }));
    assert_eq!((&weeks[0][1], &weeks[0][2]), (&json!(100), &json!(1)));
}

#[test]
fn a_table_goes_in_as_bytes() {
    let mut page = Page::new("");
    let head = json!({ "name": "Sales", "rows": 2, "columns": [
        { "name": "Date", "kind": "date", "values": "i32" },
        { "name": "Shop", "kind": "text", "values": "text", "words": ["Harbor", "Old Mill"], "blank": true },
        { "name": "Revenue", "kind": "decimal", "places": 2, "values": "i64" }
    ] }).to_string();
    let mut bytes = (head.len() as u32).to_le_bytes().to_vec();
    bytes.extend(head.as_bytes());
    [20_454_i32, 20_455].iter().for_each(|d| bytes.extend(d.to_le_bytes()));
    [1_u32, 0].iter().for_each(|d| bytes.extend(d.to_le_bytes()));
    bytes.extend([0, 1]);
    [1010_i64, 2020].iter().for_each(|d| bytes.extend(d.to_le_bytes()));
    assert!(page.0.load(&bytes).starts_with("{\"ok\""));
    let rows =
        page.rows(json!({ "metrics": ["revenue"], "by": ["Calendar[Date]", "Sales[Shop]"] }));
    assert_eq!(rows, json!([["2026-01-01", "Old Mill", 10.1], ["2026-01-02", null, 20.2]]));
    assert!(page.0.load(&bytes[..bytes.len() - 1]).contains("ends too early"));
    // No bytes, and no text, may stop the session.
    for n in 0..bytes.len() {
        page.0.load(&bytes[..n]);
    }
    page.0.answer("{");
}

#[test]
fn the_examples_in_the_documentation_can_be_read() {
    let text = include_str!("../../../../docs/METRICS.md");
    let model = text.split("```metrics\n").nth(1).unwrap().split("```").next().unwrap();
    let model = canvas_metrics::Model::read(model).unwrap();
    assert_eq!((model.metrics.len(), model.checks.len(), model.calendar.seasons.len()), (12, 1, 1));
    for row in
        text.split("## The words").nth(1).unwrap().split("`Calendar`").next().unwrap().lines()
    {
        for word in
            row.split('`').skip(1).step_by(2).filter(|w| w.contains('[') || w.starts_with("x "))
        {
            let word = word.replace("condition", "Shops[Shop] = \"A\"");
            let word = if word.starts_with("OF ") { format!("x {word}") } else { word };
            canvas_metrics::read_formula(&word).unwrap_or_else(|p| panic!("{word}: {p}"));
        }
    }
}

/// A debug build takes many times the stack of a release build. `scripts/metrics-parity.mjs` goes as deep in a page.
#[test]
fn numbers_at_the_edge_stop_nothing() {
    let thread = std::thread::Builder::new().stack_size(32 << 20).spawn(at_the_edge).unwrap();
    thread.join().unwrap();
}

fn at_the_edge() {
    let mut page = Page::new("");
    // The largest whole numbers add up past 64 bits.
    page.ok(json!({ "op": "table", "table": { "name": "Big", "columns": [
        { "name": "Day", "kind": "date", "values": ["0001-01-01", "0001-12-31", "0002-02-02"] },
        { "name": "n", "kind": "number", "values": [9.0e15, 9.0e15, 1.0e300] },
        { "name": "m", "kind": "number", "values": [9007199254740991_i64, 9007199254740991_i64, 1] }
    ] } }));
    let rows = page.rows(json!({ "metrics": [
        { "name": "a", "is": "SUM(Big[m] * Big[m] * Big[m])" }, { "name": "b", "is": "SUM(Big[n] * Big[n])" },
        { "name": "c", "is": "SUM(Big[m]) * SUM(Big[m]) * SUM(Big[m])" }
    ] }));
    assert!(rows[0][0].as_f64().unwrap() > 1e47 && rows[0][2].as_f64().unwrap() > 1e48, "{rows}");
    // As deep as it goes, and deeper.
    let nested = |n: usize| {
        let mut model = "m0 = COUNT(Big) + 1".to_string();
        (1..n).for_each(|i| model += &format!("\nm{i} = -(m{} + 1)", i - 1));
        model
    };
    for n in [60, 1000] {
        page.ok(json!({ "op": "model", "text": nested(n) }));
        let question = json!({ "metrics": [format!("m{}", n - 1)], "where": [vec!["Big[m] > 0"; n].join(" AND ")] });
        let answer = page.send(json!({ "op": "ask", "question": question }));
        assert_eq!(answer["error"].is_null(), n == 60, "{answer}");
    }
    let back = vec!["AT 10000 YEARS AGO"; 190].join(" ");
    for metric in [format!("COUNT(Big) {back}"), format!("COUNT(Big) OVER LAST 10000 YEARS {back}")]
    {
        for by in ["Calendar[Year]", "Calendar[Week]", "Calendar[Date]", "Calendar[Weekday]"] {
            let question = json!({ "metrics": [{ "name": "m", "is": metric }], "by": [by], "every_period": true });
            page.send(json!({ "op": "ask", "question": question }));
        }
    }
    let table = |day: i32| {
        let head = json!({ "name": "T", "rows": 1, "columns": [{ "name": "d", "kind": "date", "values": "i32" }] });
        let head = head.to_string();
        [&(head.len() as u32).to_le_bytes()[..], head.as_bytes(), &day.to_le_bytes()].concat()
    };
    assert!(page.0.load(&table(20_000)).starts_with("{\"ok\""));
    assert!(page.0.load(&table(i32::MAX)).starts_with("{\"error\""));
}

#[test]
fn which_date_a_table_goes_by() {
    let mut page = Page::new("table Orders date:Paid\nlink Lines[Order] -> Orders[Order]");
    let table = |name: &str, dates: &[&str]| {
        let mut columns = vec![json!({ "name": "Order", "kind": "text", "values": ["a"] })];
        for date in dates {
            columns.push(json!({ "name": date, "kind": "date", "values": ["2026-01-01"] }));
        }
        json!({ "op": "table", "table": { "name": name, "columns": columns } })
    };
    page.ok(table("Orders", &["Sent", "Paid"]));
    page.ok(table("Lines", &[]));
    page.ok(table("Stock", &["Day"]));
    page.ok(table("Unclear", &["Sent", "Paid"]));
    let dates = page.ok(json!({ "op": "dates" }));
    for (table, date) in
        [("Lines", "Orders[Paid]"), ("Orders", "Orders[Paid]"), ("Stock", "Stock[Day]")]
    {
        assert_eq!(dates[table], date, "{dates}");
    }
    assert!(dates.get("Unclear").is_none(), "{dates}");
}
