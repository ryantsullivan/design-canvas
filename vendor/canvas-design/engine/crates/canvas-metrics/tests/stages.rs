//! How far each got, and what is open: worked out by hand on a list that fits on a page.

use canvas_metrics::wire::Session;
use serde_json::{Value as Json, json};

struct Page(Session);

impl Page {
    fn new(model: &str) -> Page {
        let mut page = Page(Session::default());
        page.table(
            "People",
            json!([
                { "name": "Applied", "kind": "date", "values": ["2026-01-05", "2026-01-20", "2026-02-03", "2026-02-10", "2026-03-02", "2026-03-04", "2026-03-04"] },
                { "name": "Job", "kind": "text", "values": ["Baker", "Baker", "Driver", "Driver", "Baker", "Driver", "Driver"] },
                { "name": "Reached", "kind": "text", "values": ["Hired", "Applied", "Interview", "Applied", "Interview", "Withdrawn", null] },
                { "name": "Days", "kind": "number", "values": [30, 2, 10, 4, 20, 1, 1] }
            ]),
        );
        // 3 comes back on 4 March, 5 on the day it came, and 6 has no day on which it came.
        page.table(
            "Tickets",
            json!([
                { "name": "Opened", "kind": "date", "values": ["2026-01-10", "2026-01-15", "2026-01-31", "2026-02-20", "2026-02-21", null, "2026-03-02"] },
                { "name": "Closed", "kind": "date", "values": ["2026-01-20", "2026-02-28", "2026-03-04", null, "2026-02-21", "2026-02-22", "9999-12-31"] },
                { "name": "Team", "kind": "text", "values": ["Orders", "Orders", "Billing", "Billing", "Orders", "Orders", "Orders"] },
                { "name": "Hours", "kind": "decimal", "values": [1, 2, 4.5, null, 16, 32, 64] }
            ]),
        );
        let text = format!(
            "table Tickets date:Opened\nstages People[Reached] \"Applied\" > \"Interview\" > \"Offer\" > \"Hired\"\n\
             people = COUNT(People)\nreached = people REACHING People[Reached]\n\
             open = COUNT(Tickets) OPEN UNTIL Tickets[Closed]\n{model}"
        );
        page.ok(json!({ "op": "model", "text": text }));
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

    fn table(&mut self, name: &str, columns: Json) {
        self.ok(json!({ "op": "table", "table": { "name": name, "columns": columns } }));
    }

    fn ask(&mut self, is: &str, by: &[&str], filters: &[&str]) -> Json {
        let question =
            json!({ "metrics": [{ "name": "m", "is": is }], "by": by, "where": filters });
        self.ok(json!({ "op": "ask", "question": question }))
    }

    /// Periods go by their names.
    fn rows(&mut self, is: &str, by: &[&str], filters: &[&str]) -> Json {
        let short = |v: &Json| v.get("name").unwrap_or(v).clone();
        let answer = self.ask(is, by, filters);
        let rows = answer["rows"].as_array().unwrap().iter();
        rows.map(|row| row.as_array().unwrap().iter().map(short).collect::<Json>()).collect()
    }

    fn problem(&mut self, is: &str) -> String {
        let question = json!({ "metrics": [{ "name": "m", "is": is }] });
        let answer = self.send(json!({ "op": "ask", "question": question }));
        answer["error"]["message"].as_str().unwrap_or_else(|| panic!("{is}: {answer}")).to_string()
    }

    fn behind(&mut self, metric: &str, filters: &[&str]) -> Json {
        let behind = json!({ "metric": metric, "where": filters });
        self.ok(json!({ "op": "behind", "behind": behind }))["count"].clone()
    }
}

#[test]
fn each_stage_has_all_who_got_that_far() {
    let mut page = Page::new("");
    let stage = &["People[Reached]"][..];
    // Nobody stopped at an offer, and still one got there. The other two count for no stage.
    let all = json!([
        ["Applied", 5],
        ["Interview", 3],
        ["Offer", 1],
        ["Hired", 1],
        ["Withdrawn", 1],
        [null, 1]
    ]);
    assert_eq!(page.rows("reached", stage, &[]), all);
    let rows = page.rows(
        "reached",
        &["People[Job]", "People[Reached]"],
        &["NOT People[Reached] IS BLANK"],
    );
    let wanted = json!([
        ["Baker", "Applied", 3],
        ["Baker", "Interview", 2],
        ["Baker", "Offer", 1],
        ["Baker", "Hired", 1],
        ["Driver", "Applied", 2],
        ["Driver", "Interview", 1],
        ["Driver", "Offer", 0],
        ["Driver", "Hired", 0],
        ["Driver", "Withdrawn", 1]
    ]);
    assert_eq!(rows, wanted);
    // Plain counts are in the same order.
    let rows = page.rows("people", stage, &[]);
    let wanted =
        json!([["Applied", 2], ["Interview", 2], ["Hired", 1], ["Withdrawn", 1], [null, 1]]);
    assert_eq!(rows, wanted);
    let question = json!({ "metrics": ["people"], "by": stage, "order": [{ "by": "People[Reached]", "down": true }] });
    let answer = page.ok(json!({ "op": "ask", "question": question }));
    assert_eq!(answer["rows"][1][0], "Hired", "{answer}");

    // Not a sum: the usual number of days of all who got that far.
    let rows = page.rows(
        "MEDIAN(People[Days]) REACHING People[Reached]",
        stage,
        &["People[Reached] = \"Interview\""],
    );
    assert_eq!(rows, json!([["Interview", 20]]));
    let part = "ROUND(reached SHARE OF ALL People[Reached], 2)";
    assert_eq!(
        page.rows(part, stage, &["People[Reached] = \"Interview\""]),
        json!([["Interview", 0.43]])
    );
    // What stands inside is about the people: who of them was hired in the end.
    let hired = "(people WHERE People[Reached] = \"Hired\") REACHING People[Reached] / reached";
    assert_eq!(
        page.rows(hired, stage, &["People[Reached] IN (\"Interview\", \"Offer\")"])[1],
        json!(["Offer", 1.0])
    );
}

#[test]
fn a_press_on_a_stage_shows_the_same_number() {
    let mut page = Page::new("");
    for (stage, count) in [("Applied", 5), ("Interview", 3), ("Offer", 1), ("Withdrawn", 1)] {
        let filter = format!("People[Reached] = \"{stage}\"");
        assert_eq!(page.rows("reached", &[], &[&filter]), json!([[count]]), "{stage}");
        assert_eq!(page.behind("reached", &[&filter]), count, "{stage}");
    }
    assert_eq!(page.rows("reached", &[], &[]), json!([[7]]));
    let filter = "People[Reached] >= \"Interview\"";
    assert_eq!(page.rows("people", &[], &[filter]), json!([[3]]));
    assert_eq!(page.rows("people", &[], &["\"Interview\" > People[Reached]"]), json!([[2]]));
    let filter = "People[Reached] BETWEEN \"Interview\" AND \"Offer\"";
    assert_eq!(page.rows("people", &[], &[filter]), json!([[2]]));
}

#[test]
fn stages_that_are_not_known_are_said() {
    let mut page = Page::new("");
    let notes = page.ask("reached", &["People[Reached]"], &[])["notes"].clone();
    assert_eq!(notes[0]["code"], "outside_stages");
    let words = notes[0]["message"].as_str().unwrap();
    assert!(words.contains("“Withdrawn”, a blank"), "{words}");
    for (is, words) in [
        ("people REACHING People[Job]", "stages People[Job]"),
        ("people REACHING People[Days]", "needs text"),
        ("reached REACHING People[Reached]", "only once"),
        ("COUNT(People WHERE People[Reached] > \"Phone call\")", "none of the stages"),
        ("people REACHING Tickets[Team]", "stages Tickets[Team]"),
        ("LAST(Tickets[Hours]) OPEN UNTIL Tickets[Closed]", "both pick a day"),
        ("(COUNT(Tickets) AT LAST YEAR) OPEN UNTIL Tickets[Closed]", "behind OPEN UNTIL"),
        ("COUNT(Tickets) OPEN UNTIL Tickets[Team]", "Tickets[Team] is none"),
        ("open OPEN UNTIL Tickets[Closed]", "only once"),
        ("people OPEN UNTIL Tickets[Closed]", "no link"),
    ] {
        let problem = page.problem(is);
        assert!(problem.contains(words), "{is}: {problem}");
    }
}

#[test]
fn what_is_open_at_the_end_of_each_month() {
    let mut page = Page::new("usual = MEDIAN(Tickets[Hours]) OPEN UNTIL Tickets[Closed]");
    let month = &["Calendar[Month]"][..];
    // The last thing that is known is an end, on 4 March.
    let rows = page.rows("open", month, &[]);
    assert_eq!(rows, json!([["Jan 2026", 2], ["Feb 2026", 2], ["Mar 2026", 2]]));
    assert_eq!(page.rows("open", &[], &[]), json!([[2]]));
    assert_eq!(page.rows("open", &[], &["Calendar[Month] = 2026-01"]), json!([[2]]));
    assert_eq!(page.behind("open", &["Calendar[Month] = 2026-01"]), 2);
    assert_eq!(page.behind("open", &[]), 2);
    // At the end of 21 February the one of that day is closed again.
    assert_eq!(page.rows("open", &[], &["Calendar[Date] <= 2026-02-21"]), json!([[3]]));
    let hours = "SUM(Tickets[Hours]) OPEN UNTIL Tickets[Closed]";
    assert_eq!(
        page.rows(hours, month, &[]),
        json!([["Jan 2026", 6.5], ["Feb 2026", 4.5], ["Mar 2026", 64.0]])
    );
    assert_eq!(
        page.rows("usual", month, &[]),
        json!([["Jan 2026", 3.25], ["Feb 2026", 4.5], ["Mar 2026", 64.0]])
    );
    // A team where all is closed has none, and one that has not begun is not there.
    let rows =
        page.rows("open", &["Tickets[Team]", "Calendar[Month]"], &["Calendar[Month] <= 2026-02"]);
    let wanted = json!([
        ["Billing", "Jan 2026", 1],
        ["Billing", "Feb 2026", 2],
        ["Orders", "Jan 2026", 1],
        ["Orders", "Feb 2026", 0]
    ]);
    assert_eq!(rows, wanted);
    // Inside, a date is that on which it began.
    let from_january = "COUNT(Tickets WHERE Calendar[Month] = 2026-01) OPEN UNTIL Tickets[Closed]";
    assert_eq!(
        page.rows(from_january, month, &[]),
        json!([["Jan 2026", 2], ["Feb 2026", 1], ["Mar 2026", 0]])
    );
    assert_eq!(page.rows("open AT 1 MONTH AGO", month, &[])[0], json!(["Feb 2026", 2]));
    assert_eq!(page.rows("open AT 20 DAYS AGO", &[], &[]), json!([[2]]));
    // The last Saturday is 28 February.
    assert_eq!(page.rows("open", &[], &["Calendar[Weekday] = \"Saturday\""]), json!([[2]]));
    let days = page.rows("open", &["Calendar[Weekday]"], &["Calendar[Month] = 2026-01"]);
    assert_eq!(days.as_array().unwrap().len(), 7);
    assert_eq!([&days[4], &days[5]], [&json!(["Friday", 1]), &json!(["Saturday", 2])]);
}

#[test]
fn ends_that_are_only_planned_are_said() {
    let mut page = Page::new(
        "table Members\nmembers = COUNT(Members) OPEN UNTIL Members[Ends]\nnow = members UP TO Members",
    );
    page.ok(json!({ "op": "table", "table": { "name": "Members", "columns": [
        { "name": "Began", "kind": "date", "values": ["2026-01-05", "2026-02-10", "2026-03-12"] },
        { "name": "Ends", "kind": "date", "values": ["2026-02-28", "2027-01-31", "2028-03-31"] }
    ] } }));
    page.ok(json!({ "op": "model", "text": "table Members date:Began\nmembers = COUNT(Members) OPEN UNTIL Members[Ends]\nnow = members UP TO Members" }));
    let answer = page.ask("members", &[], &[]);
    assert_eq!(answer["rows"], json!([[0]]));
    assert_eq!(answer["notes"][0]["code"], "later_ends");
    let words = answer["notes"][0]["message"].as_str().unwrap();
    assert!(words.contains("12 Mar 2026") && words.contains("UP TO Members"), "{words}");
    let answer = page.ask("now", &[], &[]);
    assert_eq!((&answer["rows"], &answer["notes"]), (&json!([[2]]), &json!([])));
}

#[test]
fn a_window_goes_back_from_the_last_day() {
    let mut page = Page::new("");
    // The last ticket came on 2 March.
    let window = "COUNT(Tickets) OVER LAST 28 DAYS";
    assert_eq!(page.rows(window, &[], &[]), json!([[3]]));
    // 28 days earlier it would begin on 6 January, before the first ticket, so nobody knows.
    assert_eq!(page.rows(&format!("{window} AT 28 DAYS AGO"), &[], &[]), json!([[null]]));
    let before = "COUNT(Tickets) OVER LAST 10 DAYS AT 10 DAYS AGO";
    // From 11 to 20 February.
    assert_eq!(page.rows(before, &[], &[]), json!([[1]]));
    assert_eq!(
        page.rows("COUNT(Tickets) AT LAST YEAR", &[], &[]),
        json!([[{ "error": "needs_period" }]])
    );
}

#[test]
fn amounts_say_their_currency() {
    let mut page =
        Page::new("currency EUR\nhours = SUM(Tickets[Hours]) currency2\nn = COUNT(Tickets) number");
    let question = json!({ "metrics": ["hours", "n"] });
    let answer = page.ok(json!({ "op": "ask", "question": question }));
    assert_eq!(answer["columns"][0]["metric"]["currency"], "EUR");
    assert!(answer["columns"][1]["metric"]["currency"].is_null());
}

#[test]
fn a_blank_in_a_row_is_no_guess() {
    let mut page = Page::new("");
    page.table(
        "T",
        json!([
            { "name": "A", "kind": "number", "values": [10, 10] },
            { "name": "B", "kind": "number", "values": [9, null] }
        ]),
    );
    for (is, wanted) in [
        ("AVERAGE((T[A] - T[B]) / T[A])", json!(0.1)),
        ("MAX(T[A] - T[B])", json!(1)),
        ("COUNT(T[A] - T[B])", json!(1)),
        ("AVERAGE(T[A] - IFBLANK(T[B], 0))", json!(5.5)),
        // An amount that nobody filled in changes nothing in a sum, as between two sums.
        ("SUM(T[A] - T[B])", json!(11)),
        ("SUM(T[A]) - SUM(T[B])", json!(11)),
    ] {
        assert_eq!(page.rows(is, &[], &[]), json!([[wanted]]), "{is}");
    }
}

#[test]
fn what_runs_on_says_where_it_stops() {
    let mut page = Page::new("");
    for (name, days) in [
        ("In", json!(["2026-09-01", "2026-09-10", "2026-09-30"])),
        ("Out", json!(["2026-09-02", "2026-09-20", "2026-09-20"])),
    ] {
        page.table(
            name,
            json!([
                { "name": "Day", "kind": "date", "values": days },
                { "name": "Amount", "kind": "number", "values": [10, 20, 30] }
            ]),
        );
    }
    let run = "(SUM(In[Amount]) - SUM(Out[Amount])) OVER ALL TO DATE";
    let answer = page.ask(run, &["Calendar[Week]"], &[]);
    let rows = answer["rows"].as_array().unwrap();
    // The week of the 30th is not there.
    assert_eq!((rows.len(), &rows[2][1]), (3, &json!(-30)));
    assert_eq!(answer["notes"][0]["code"], "uneven_end");
    let words = "Out ends on 20 Sep 2026, so this stops there. In goes on after it.";
    assert_eq!(answer["notes"][0]["message"], words);
    // Up to a day that both have, there is nothing to say.
    assert_eq!(
        page.ask(run, &["Calendar[Week]"], &["Calendar[Date] <= 2026-09-20"])["notes"],
        json!([])
    );
}

#[test]
fn a_wrong_question_or_model_says_what_is_right() {
    let mut page = Page::new("");
    let question = json!({ "metrics": ["people"], "by": [{ "People": "Job" }] });
    let answer = page.send(json!({ "op": "ask", "question": question }));
    let words = answer["error"]["message"].as_str().unwrap();
    assert!(words.contains("Shops[Region]"), "{words}");
    assert_eq!(page.ok(json!({ "op": "wrong_dates" })), json!([]));
    page.ok(json!({ "op": "model", "text": "table People date:Hired\ntable Absent date:Day" }));
    let wrong = page.ok(json!({ "op": "wrong_dates" }));
    assert_eq!(wrong.as_array().unwrap().len(), 1);
    assert_eq!(wrong[0]["message"], "People has no field Hired.");
}

#[test]
fn a_target_that_begins_later_is_said() {
    let mut page = Page::new("");
    for (name, days) in [
        ("Sales", json!(["2024-01-02", "2025-06-10", "2026-01-05", "2026-02-10"])),
        ("Targets", json!(["2026-01-01", "2026-02-01", null, null])),
        ("Returns", json!(["2024-01-20", "2025-06-12", "2026-01-05", "2026-02-10"])),
    ] {
        page.table(
            name,
            json!([
                { "name": "Day", "kind": "date", "values": days },
                { "name": "Amount", "kind": "number", "values": [1, 2, 3, 4] }
            ]),
        );
    }
    let mut starts = |other: &str, by: &[&str], filters: &[&str]| {
        let sum = |table: &str| json!({ "name": table, "is": format!("SUM({table}[Amount])") });
        let question = json!({ "metrics": [sum("Sales"), sum(other)], "by": by, "where": filters });
        let answer = page.ok(json!({ "op": "ask", "question": question }));
        let notes = answer["notes"].as_array().unwrap().clone().into_iter();
        notes.filter(|note| note["code"] == "uneven_start").collect::<Vec<_>>()
    };
    let words = "Targets begins on 1 Jan 2026, and Sales also counts for the days before it.";
    for filters in [&[][..], &["Calendar[Date] >= 2025-01-01"], &["Calendar[Year] IN (2024, 2026)"]]
    {
        let notes = starts("Targets", &[], filters);
        assert_eq!(notes.len(), 1, "{filters:?}");
        assert_eq!((&notes[0]["metric"], &notes[0]["message"]), (&json!("Sales"), &json!(words)));
    }
    assert_eq!(starts("Targets", &[], &["Calendar[Year] = 2026"]), [json!(null); 0]);
    assert_eq!(starts("Targets", &["Calendar[Year]"], &[]), [json!(null); 0]);
    // Goods come back a while after they are sold.
    assert_eq!(starts("Returns", &[], &[]), [json!(null); 0]);
}
