//! What a canvas does with the file: read it, change it by hand or by menu, verify, suggest and settle.

use canvas_model::canvas_metrics::{Code, Engine, Question, TableData, read_field};
use canvas_model::{Edit, Entry, ModelFile, Standing};
use serde_json::{Value as Json, json};

const SHOP: &str = include_str!("shop.model");

fn shop() -> ModelFile {
    ModelFile::read(SHOP)
}

fn edits(edits: Json) -> Vec<Edit> {
    serde_json::from_value(edits).unwrap()
}

fn change(file: &ModelFile, own: Json) -> ModelFile {
    file.change(&edits(json!([own]))).unwrap_or_else(|p| panic!("{own}: {p}")).file
}

fn refused(file: &ModelFile, own: Json) -> Code {
    file.change(&edits(json!([own]))).err().unwrap_or_else(|| panic!("{own} was made")).code
}

/// The lines of `after` that `before` has not, and the other way round.
fn diff(before: &str, after: &str) -> (Vec<String>, Vec<String>) {
    let only = |a: &str, b: &str| {
        let mut left: Vec<&str> = b.lines().collect();
        let new = |line: &&str| match left.iter().position(|l| l == line) {
            Some(at) => {
                left.remove(at);
                false
            }
            None => true,
        };
        a.lines().filter(new).map(String::from).collect()
    };
    (only(before, after), only(after, before))
}

#[test]
fn a_file_stays_as_it_is() {
    let windows = SHOP.replace('\n', "\r\n");
    let odd = "\u{feff}  revenue = 1  \r\n\n\n#x\nb = 2";
    for text in [SHOP, &windows, odd, "", "\n"] {
        assert_eq!(ModelFile::read(text).text(), text.trim_start_matches('\u{feff}'));
    }
    assert_eq!(shop().problems(), []);
    let windows = ModelFile::read(&windows);
    assert_eq!(windows.problems(), []);
    assert_eq!(windows.queries().next(), shop().queries().next());
    let changed = change(&windows, json!({ "op": "add", "line": "command x\n  a\n  b" }));
    assert!(!changed.text().replace("\r\n", "").contains('\n'));
}

#[test]
fn a_change_touches_only_its_line() {
    let line =
        json!({ "op": "set", "key": "metric TARGET", "line": "target = SUM(Targets[Goal])" });
    let after = change(&shop(), line);
    let (gone, new) = diff(SHOP, &after.text());
    assert_eq!(gone, [r#"target  = SUM(Targets[Target])           "Target"         currency"#]);
    assert_eq!(new, ["target = SUM(Targets[Goal])"]);

    // A new line stands with those of its sort.
    let after = change(
        &after,
        json!({ "op": "add", "line": "north = revenue WHERE Shops[Region] = \"North\"" }),
    );
    assert!(after.text().contains("BY Stock[Shop])\nnorth = revenue"));
    let after =
        change(&after, json!({ "op": "add", "line": "level Shops[Manager] > Shops[Shop]" }));
    assert!(after.text().contains("\"Places\"\nlevel Shops[Manager]"));
    // The first of its sort finds its place, with space around it.
    let after = change(&ModelFile::new(), json!({ "op": "add", "line": "a = 1" }));
    let after = change(&after, json!({ "op": "add", "line": "table T from t.csv" }));
    let after = change(&after, json!({ "op": "add", "line": "query q\n  SELECT 1" }));
    let after = change(&after, json!({ "op": "add", "line": "query r\n  SELECT 2" }));
    let text =
        "model 1\n\nquery q\n  SELECT 1\n\nquery r\n  SELECT 2\n\ntable T from t.csv\n\na = 1\n";
    assert_eq!(after.text(), text);
    let after = change(&after, json!({ "op": "remove", "key": "query q" }));
    assert_eq!(after.text(), text.replace("query q\n  SELECT 1\n\n", ""));
}

#[test]
fn every_line_can_be_made_from_menus_alone() {
    // Parts, as a menu holds them, and never a text.
    let mut file = ModelFile::new();
    for line in shop().view().lines {
        let parts = serde_json::to_value(line.parts.unwrap()).unwrap();
        assert!(parts.is_object(), "{parts}");
        file = change(&file, json!({ "op": "add", "line": parts }));
    }
    let texts = |file: &ModelFile| {
        let mut all: Vec<String> = file.entries().map(|e| e.entry.to_string()).collect();
        all.sort();
        all
    };
    assert_eq!(texts(&file), texts(&shop()));
    // One part of a metric changes, and the line follows.
    let mut parts = serde_json::to_value(shop().view()).unwrap();
    let line = parts["lines"].as_array_mut().unwrap();
    let line = line.iter_mut().find(|l| l["key"] == "metric revenue").unwrap();
    line["parts"]["metric"]["is"]["aggregate"]["what"] = json!("average");
    let after =
        change(&shop(), json!({ "op": "set", "key": "metric revenue", "line": line["parts"] }));
    let (_, new) = diff(SHOP, &after.text());
    assert_eq!(new, [r#"revenue = AVERAGE(Sales[Revenue]) "Revenue" currency good:up"#]);
    let season = json!({ "season": { "name": "Fair", "from": "2026-05-01", "to": "2026-05-03" } });
    let after = change(&shop(), json!({ "op": "add", "line": season }));
    assert!(after.text().contains("12-31\nseason \"Fair\" 2026-05-01 to 2026-05-03\n"));
}

#[test]
fn what_cannot_be_read_stays_and_stops_only_what_needs_it() {
    let text = "model 1\nrevenue = SUM(\n  cost = SUM(Sales[Cost])\nmargin = revenue - cost\nfuture thing\n";
    let file = ModelFile::read(text);
    assert_eq!(file.text(), text);
    let model = file.metrics().unwrap();
    assert_eq!(
        model.metrics.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(),
        ["cost", "margin"]
    );
    let lines: Vec<_> = file.problems().iter().map(|p| (p.line, p.code)).collect();
    assert_eq!(
        lines,
        [(Some(2), Code::Syntax), (Some(4), Code::UnknownName), (Some(5), Code::Syntax)]
    );
    let view = file.view();
    assert_eq!((view.lines[0].key.as_str(), view.lines[0].parts.is_none()), ("line 2", true));
    // It can be put right by the key that the view gives.
    let fixed = change(&file, json!({ "op": "set", "key": "line 2", "line": "revenue = 5" }));
    assert_eq!(fixed.problems().len(), 1);

    // These could change every number.
    for text in [
        "calendar year:Foo",
        "link Sales[Shop] Shops[Shop]",
        "season Holiday",
        "table 'Sales",
        "table A\ntable a",
        "calendar year:Feb\ncalendar year:Mar",
        "model 2",
        "a = 1\n<<<<<<< ours\nb = 1\n=======\nb = 2\n>>>>>>> theirs",
    ] {
        let file = ModelFile::read(text);
        assert!(file.metrics().is_err(), "{text}");
        assert!(file.view().stopped.is_some());
        assert!(!file.problems().is_empty(), "{text}");
    }
    assert_eq!(
        refused(&ModelFile::read("model 2"), json!({ "op": "add", "line": "a = 1" })),
        Code::Unsupported
    );
    // Of two metrics of one name neither is right.
    let file = ModelFile::read("a = 1\nA = 2\nb = 3");
    assert_eq!(file.metrics().unwrap().metrics.len(), 1);
    assert_eq!(refused(&file, json!({ "op": "remove", "key": "metric a" })), Code::TwiceNamed);
    assert_eq!(change(&file, json!({ "op": "remove", "key": "line 2" })).text(), "a = 1\nb = 3");
}

#[test]
fn says_what_does_not_fit_together() {
    let codes = |text: &str| -> Vec<Code> {
        ModelFile::read(text).problems().iter().map(|p| p.code).collect()
    };
    assert_eq!(codes("a = b\nb = c + 1\nc = a"), [Code::Circular; 3]);
    assert_eq!(codes("check nothing = 5"), [Code::UnknownName]);
    assert_eq!(codes("n = COUNT(Orders)"), []);
    assert_eq!(codes("table T from query q"), [Code::UnknownName]);
    assert_eq!(codes("level S[a] > S[b]\nlevel S[a] > S[c]"), [Code::TwoWays]);
    assert_eq!(codes("level S[a] > S[b] > S[a]"), [Code::Circular]);
    assert_eq!(codes("level S[a] > S[b] > S[c]\nlevel S[d] > S[b] > S[c]"), []);
    let next =
        |field: &str| shop().opens_into(&read_field(field).unwrap()).map(ToString::to_string);
    assert_eq!(next("shops[region]").as_deref(), Some("Shops[Shop]"));
    assert_eq!(next("Shops[Shop]"), None);
}

#[test]
fn another_name_goes_everywhere() {
    let after = change(
        &shop(),
        json!({ "op": "rename", "what": "metric", "name": "revenue", "to": "net_sales" }),
    );
    let text = after.text();
    assert!(!text.contains("revenue"), "{text}");
    assert!(text.contains("check net_sales = 1082292") && text.contains("net_sales AT LAST YEAR"));
    assert_eq!(after.problems(), []);

    let after = change(
        &shop(),
        json!({ "op": "rename", "what": "table", "name": "shops", "to": "Our shops" }),
    );
    let text = after.text();
    assert!(text.contains("link Sales[Shop] -> 'Our shops'[Shop]"));
    assert!(text.contains("level 'Our shops'[Region] > 'Our shops'[Shop] \"Places\""));
    assert!(text.contains("table 'Our shops' from shops.sheet!Shops"));

    // The table that a target goes up to counts as one of its own.
    let file = change(&shop(), json!({ "op": "add", "line": "due = target UP TO Sales" }));
    let file =
        change(&file, json!({ "op": "rename", "what": "table", "name": "Sales", "to": "Till" }));
    assert!(file.text().contains("due = target UP TO Till"));
    let own = json!([{ "op": "set", "key": "table till", "line": "table Till from till.csv" }]);
    assert!(file.change(&edits(own)).unwrap().moved.contains(&"due".to_string()));

    let after = change(
        &shop(),
        json!({ "op": "rename", "what": "field", "name": "Sales[Date]", "to": "Day" }),
    );
    assert!(after.text().contains("table Sales from shops.sheet!Sales date:Day\n"));
    let field = json!({ "op": "rename", "what": "field", "name": "Shops[Shop]", "to": "Name" });
    let after = change(&shop(), field);
    assert!(after.text().contains("> Shops[Name]") && after.text().contains("-> Shops[Name]"));
    assert!(after.text().contains("BY Stock[Shop]"));

    for (to, code) in
        [("gap", Code::TwiceNamed), ("two words", Code::Syntax), ("where", Code::Syntax)]
    {
        let own = json!({ "op": "rename", "what": "metric", "name": "revenue", "to": to });
        assert_eq!(refused(&shop(), own), code, "{to}");
    }
}

#[test]
fn stages_and_open_items_go_by_their_names() {
    let rename = |what: &str, name: &str, to: &str| json!({ "op": "rename", "what": what, "name": name, "to": to });
    let file = change(&shop(), rename("field", "People[Reached]", "Stage"));
    let file = change(&file, rename("field", "Tickets[Closed]", "Done"));
    let file = change(&file, rename("table", "Tickets", "Cases"));
    let (_, new) = diff(SHOP, &file.text());
    let wanted = [
        r#"stages People[Stage] "Applied" > "Interview" > "Hired""#,
        "Cases[Days open] = Cases[Done] - Cases[Opened] note:\"Calendar days\"",
        "Cases[Band] = IF(Cases[Days open] <= 7, \"To 7 days\", \"Over 7 days\")",
        "reached = COUNT(People) REACHING People[Stage]",
        "open_tickets = COUNT(Cases) OPEN UNTIL Cases[Done]",
        "slow = COUNT(Cases WHERE Cases[Band] = \"Over 7 days\")",
    ];
    assert_eq!(new, wanted);
    // Two orders of the same stages, or a currency that is none, could change every number.
    for line in ["stages People[reached] \"Hired\" > \"Applied\"", "currency USD", "currency euros"]
    {
        let file = ModelFile::read(&format!("{SHOP}{line}\n"));
        assert!(file.metrics().is_err() && !file.problems().is_empty(), "{line}");
    }
}

#[test]
fn metrics_for_each_of_something_go_by_their_names() {
    let own = "per_shop = AVERAGE(revenue BY Sales[Shop] WHERE target > 5)\nregular = COUNTUNIQUE(Sales[Shop] WHERE revenue > 1)\n";
    let file = ModelFile::read(&format!("{}\n{own}", shop().text()));
    let rename = |what: &str, name: &str, to: &str| json!({ "op": "rename", "what": what, "name": name, "to": to });
    let file = change(&file, rename("field", "Sales[Shop]", "Place"));
    let file = change(&file, rename("metric", "revenue", "income"));
    for line in [
        "per_shop = AVERAGE(income BY Sales[Place] WHERE target > 5)",
        "regular = COUNTUNIQUE(Sales[Place] WHERE income > 1)",
    ] {
        assert!(file.text().contains(line), "{}", file.text());
    }
}

#[test]
fn fields_that_are_worked_out_go_by_their_names() {
    let rename =
        |name: &str, to: &str| json!({ "op": "rename", "what": "field", "name": name, "to": to });
    let file = change(&shop(), rename("Tickets[Days open]", "Age"));
    let (_, new) = diff(SHOP, &file.text());
    assert_eq!(
        new,
        [
            "Tickets[Age] = Tickets[Closed] - Tickets[Opened] note:\"Calendar days\"",
            "Tickets[Band] = IF(Tickets[Age] <= 7, \"To 7 days\", \"Over 7 days\")",
        ]
    );
    assert_eq!(refused(&shop(), rename("Tickets[Band]", "days OPEN")), Code::TwiceNamed);

    // What a number is made of goes down to the fields that a field is worked out from.
    let set = |key: &str, line: &str| json!({ "op": "set", "key": key, "line": line });
    let moved = |own: Json| shop().moved(&change(&shop(), own));
    let days = "Tickets[Days open] = Tickets[Closed] - Tickets[Opened] + 1";
    assert_eq!(moved(set("field tickets[days open]", days)), ["slow"]);
    let column = "column Tickets[Closed] is date, month first";
    let closed = moved(json!({ "op": "add", "line": column }));
    assert_eq!(closed, ["open_tickets", "slow"]);

    // A line that is there twice or cannot be read counts for nothing, and one about a column stops everything.
    let with = |line: &str| ModelFile::read(&format!("{SHOP}{line}\n"));
    let twice = with("Tickets[band] = 1");
    assert!(!twice.problems().is_empty());
    assert_eq!(twice.metrics().unwrap().fields.len(), 1);
    assert_eq!(with("Tickets[New] = 1 +").metrics().unwrap().fields.len(), 2);
    assert!(with("column Tickets[Size] is money").metrics().is_err());
    assert!(with("column Sales[Date] is text").metrics().is_err());
    // Tables can be called as a line begins.
    for line in ["Events[Late] = 1", "Level[Late] = 1", "Model[Late] = 1", "Query[Late] = 1"] {
        assert_eq!(with(line).problems(), [], "{line}");
    }
}

#[test]
fn a_link_from_many_to_many_is_a_line_like_others() {
    let own = "link Tags[Shop] <-> Shops[Shop]\nnew_shops = SUM(Sales[Revenue] WHERE Tags[Tag] = \"New\")\n";
    let file = ModelFile::read(&format!("{}\n{own}", shop().text()));
    let view = serde_json::to_value(file.view()).unwrap();
    let links = view["links"].as_array().unwrap();
    assert_eq!(links.last().unwrap()["both"], true);
    assert!(links[0].get("both").is_none());

    // The words of the metric are those of the ways to its fields too, in either direction.
    let verify = json!({ "op": "verify", "metric": "new_shops", "by": "Dana", "on": "2026-12-30" });
    let sure = change(&file, verify);
    let key = "link Tags[Shop] <-> Shops[Shop]";
    let one = json!({ "op": "set", "key": key.to_lowercase(), "line": key.replace("<->", "->") });
    assert!(sure.verified("new_shops").is_some());
    assert!(change(&sure, one).verified("new_shops").is_none());
    // A metric that needs nothing of the other table has nothing to do with the link.
    let verify = json!({ "op": "verify", "metric": "revenue", "by": "Dana", "on": "2026-12-30" });
    let sure = change(&shop(), verify);
    let added = change(&sure, json!({ "op": "add", "line": "link Sales[Shop] <-> Tags[Shop]" }));
    assert!(sure.verified("revenue").is_some() && added.verified("revenue").is_some());

    let rename = json!({ "op": "rename", "what": "field", "name": "Tags[Shop]", "to": "Place" });
    assert!(change(&file, rename).text().contains("link Tags[Place] <-> Shops[Shop]"));
    // The parts that a menu sends back.
    let line =
        view["lines"].as_array().unwrap().iter().find(|line| line["sort"] == "link").unwrap();
    let mut parts = line["parts"].clone();
    parts["link"]["both"] = json!(true);
    let set = json!({ "op": "set", "key": line["key"], "line": parts });
    let after = change(&file, set);
    assert!(after.text().contains("link Sales[Shop] <-> Shops[Shop]"), "{}", after.text());
}

#[test]
fn verified_stands_for_the_exact_words() {
    let verify = |metric: &str| json!({ "op": "verify", "metric": metric, "by": "Dana", "on": "2026-12-30" });
    let file = change(&change(&shop(), verify("revenue")), verify("gap"));
    assert_eq!(file.verified("Gap").unwrap().by, "Dana");
    // Written down, so that the seal never changes by accident. Marks in files would stop to hold.
    assert_eq!(file.seal("gap").unwrap(), "185ff0e7e5cf8a96");
    let text = file.text();
    let plain: String =
        text.split_inclusive('\n').filter(|line| !line.starts_with("column ")).collect();
    assert_eq!(ModelFile::read(&plain).seal("gap").unwrap(), "ed7c9df317be79b7");
    let without = ModelFile::read(&plain.replace("currency EUR\n", ""));
    assert_eq!(without.seal("gap").unwrap(), "8057e05349dccb12");

    let set = |key: &str, line: &str| json!({ "op": "set", "key": key, "line": line });
    let holds = |own: Json| {
        let after = change(&file, own);
        (after.verified("revenue").is_some(), after.verified("gap").is_some())
    };
    let both = (true, true);
    // Its words, or those of what it is made of.
    assert_eq!(holds(set("metric target", "target = SUM(Targets[Goal])")), (true, false));
    assert_eq!(holds(set("metric target", "target = SUM(Targets[Target]) \"Goal\"")), both);
    assert_eq!(
        holds(set("metric revenue", "revenue = SUM(Sales[Revenue]) \"Sales\"")),
        (false, true)
    );
    assert_eq!(
        holds(set("table sales", "table Sales from other.sheet!Sales date:Date")),
        (false, false)
    );
    // What it has nothing to do with.
    assert_eq!(holds(set("metric stock", "stock = 5")), both);
    assert_eq!(holds(set("calendar", "calendar year:Mar")), both);
    assert_eq!(holds(json!({ "op": "add", "line": "link Sales[Item] -> Items[Item]" })), both);
    // The rows of a query are what its words give.
    let file2 = change(
        &shop(),
        json!({ "op": "add", "line": "orders = SUM(Orders[orders]) WHERE Shops[Region] = \"North\"" }),
    );
    let file2 = change(&file2, verify("orders"));
    let query = change(&file2, set("query weekly_orders", "query weekly_orders\n  SELECT 1"));
    assert!(query.verified("orders").is_none());
    let link =
        change(&file2, set("link orders[shop] -> shops[shop]", "link Orders[shop] -> Shops[Code]"));
    assert!(link.verified("orders").is_none());
    let calendar =
        change(&change(&shop(), verify("last_year")), set("calendar", "calendar year:Mar"));
    assert!(calendar.verified("last_year").is_none());

    // Its currency, and the order of stages that it goes by.
    assert_eq!(holds(set("currency", "currency USD")), (false, false));
    let file3 = change(&change(&shop(), verify("reached")), verify("open_tickets"));
    let more = set("stages people[reached]", "stages People[Reached] \"Applied\" > \"Hired\"");
    let after = change(&file3, more);
    assert!(after.verified("reached").is_none() && after.verified("open_tickets").is_some());
    assert!(change(&file3, set("currency", "currency USD")).verified("reached").is_some());

    // The line of the mark goes too, and a change by hand in the file has the same effect.
    let after = change(&file, set("metric target", "target = SUM(Targets[Goal])"));
    assert!(!after.text().contains("verified gap") && after.text().contains("verified revenue"));
    let by_hand =
        ModelFile::read(&file.text().replace("SUM(Targets[Target])", "MAX(Targets[Target])"));
    assert!(by_hand.verified("gap").is_none() && by_hand.verified("revenue").is_some());
    assert_eq!(by_hand.view().lines.iter().filter(|l| l.verified.is_some()).count(), 1);
    // Spaces and comments are no words.
    let spaces = ModelFile::read(&file.text().replace("target  =", "# Set each month.\ntarget ="));
    assert!(spaces.verified("gap").is_some());

    // Another name for what it uses is still the same metric.
    let rename = |what: &str, name: &str, to: &str| json!({ "op": "rename", "what": what, "name": name, "to": to });
    assert_eq!(holds(rename("metric", "target", "goal")), both);
    assert_eq!(holds(rename("table", "Sales", "Till")), both);
    assert_eq!(holds(rename("metric", "revenue", "profit")), (false, true));
    assert_eq!(holds(rename("field", "Sales[Revenue]", "Net")), (false, false));
    assert_eq!(holds(json!({ "op": "unverify", "metric": "gap" })), (true, false));

    // Nobody can write or suggest a mark.
    assert_eq!(
        refused(
            &shop(),
            json!({ "op": "add", "line": "verified gap by \"Dana\" on 2026-12-30 as 00" })
        ),
        Code::Unsupported
    );
}

fn suggestion(edits: Json) -> Json {
    json!({
        "op": "suggest", "id": "returns", "author": { "kind": "claude", "name": "Claude" },
        "createdAt": "2026-12-30T09:05:00Z", "reason": "Returns were counted as sales.", "edits": edits
    })
}

#[test]
fn a_suggestion_waits_in_the_file() {
    let file = change(
        &shop(),
        suggestion(json!([
            { "op": "set", "key": "metric revenue", "line": "revenue = SUM(Sales[Revenue]) - SUM(Sales[Returns]) currency" },
            { "op": "add", "line": "returns = SUM(Sales[Returns])" },
            { "op": "remove", "key": "event New window display 2026-04-10" },
            { "op": "add", "line": "query returned\n  SELECT 1\n\n  FROM returns" }
        ])),
    );
    let text = file.text();
    let end = &text[text.find("\nsuggestion").unwrap()..];
    assert_eq!(
        end,
        r#"
suggestion returns by claude at 2026-12-30T09:05:00Z "Returns were counted as sales."
  + query returned
  +   SELECT 1
  +
  +   FROM returns

  - revenue = SUM(Sales[Revenue]) "Revenue" currency good:up
  + revenue = SUM(Sales[Revenue]) - SUM(Sales[Returns]) currency

  + returns = SUM(Sales[Returns])

  - event "New window display" 2026-04-10 to 2026-04-20 in "Shop events"
"#
    );
    // Nothing else changed, and no number did.
    assert_eq!(text.replace(end, ""), SHOP);
    assert_eq!(file.metrics().unwrap(), shop().metrics().unwrap());
    let view = ModelFile::read(&text).view();
    let own = &view.suggestions[0];
    let mut moves = own.moves.clone();
    moves.sort();
    assert_eq!(moves, ["average_order", "gap", "last_year", "planned", "returns", "revenue"]);
    assert!(own.changes.iter().all(|c| c.standing == Standing::Open));

    // All of it.
    let accept = json!({ "op": "settle", "suggestion": "returns", "accept": true });
    let done = file.change(&edits(json!([accept]))).unwrap();
    let after = done.file.text();
    assert!(!after.contains("suggestion") && !after.contains("New window"));
    assert!(
        after.contains("\nreturns = SUM")
            && after.contains("query returned\n  SELECT 1\n\n  FROM returns\n")
    );
    assert_eq!((done.refused.len(), done.problems.len()), (0, 0));
    // Nothing of it.
    let none = change(&file, json!({ "op": "settle", "suggestion": "returns", "accept": false }));
    assert_eq!(none.text(), SHOP);
    // One change of it.
    let one = change(
        &file,
        json!({ "op": "settle", "suggestion": "returns", "accept": true, "changes": [2] }),
    );
    assert!(one.text().contains("\nreturns = SUM"));
    assert_eq!(one.view().suggestions[0].changes.len(), 3);

    // Somebody changed the line meanwhile.
    let other =
        change(&file, json!({ "op": "set", "key": "metric revenue", "line": "revenue = 5" }));
    let done = other.change(&edits(json!([accept]))).unwrap();
    assert_eq!(done.refused.len(), 1);
    assert_eq!(done.refused[0].change, 1);
    let left = &done.file.view().suggestions[0];
    assert_eq!((left.changes.len(), left.changes[0].standing), (1, Standing::Stale));
    assert!(done.file.text().contains("\nrevenue = 5\n"));
    // Somebody did the same by hand.
    let same = change(&file, json!({ "op": "add", "line": "returns = SUM(Sales[Returns])" }));
    assert_eq!(same.view().suggestions[0].changes[2].standing, Standing::Done);
    assert!(same.change(&edits(json!([accept]))).unwrap().refused.is_empty());
}

#[test]
fn a_suggestion_cannot_bring_more_than_lines() {
    let bad = [
        json!([{ "op": "verify", "metric": "gap", "by": "Claude", "on": "2026-12-30" }]),
        json!([{ "op": "set", "key": "metric gap", "line": "gap = revenue - target \"Against target\" currency good:up" }]),
        json!([]),
    ];
    for own in bad {
        assert_eq!(refused(&shop(), suggestion(own)), Code::Unsupported);
    }
    // Written into the file by hand, it can still not be accepted.
    let text = "gap = 1\n\nsuggestion x by claude at 2026-12-30T09:05:00Z\n  + verified gap by \"Dana\" on 2026-12-30 as 00\n";
    let done = ModelFile::read(text).with("x").unwrap();
    assert_eq!((done.refused.len(), done.file.text().as_str()), (1, text));
    // A name that would end the line early.
    let mut own = suggestion(json!([{ "op": "add", "line": "x = 1" }]));
    own["author"] = json!({ "kind": "person", "name": "A\" at 2026\n+ b = 2" });
    let file = change(&shop(), own);
    assert_eq!(file.suggestions().next().unwrap().changes.len(), 1);
    // What goes and is still used is said.
    let after = shop().change(&edits(json!([{ "op": "remove", "key": "metric target" }]))).unwrap();
    assert_eq!(after.problems.len(), 1);
    assert!(after.moved.contains(&"gap".to_string()));
}

/// The twelve metrics that were worked out by hand give the same answers out of a file, and so does a file that was
/// changed on the way.
#[test]
fn the_twelve_metrics_from_a_file() {
    let all: Json =
        serde_json::from_str(include_str!("../../canvas-metrics/tests/twelve.json")).unwrap();
    let lines: Vec<String> = serde_json::from_value(all["model"].clone()).unwrap();
    let direct = canvas_model::canvas_metrics::Model::read(&lines.join("\n")).unwrap();
    let mut file = ModelFile::new();
    for line in &lines {
        // From menus, as parts.
        let parts = serde_json::to_value(Entry::read(line).unwrap()).unwrap();
        file = change(&file, json!({ "op": "add", "line": parts }));
    }
    let answers = |model| -> Vec<Json> {
        let mut engine = Engine::new();
        engine.set_model(model).unwrap();
        for table in all["tables"].as_array().unwrap() {
            let table: TableData = serde_json::from_value(table.clone()).unwrap();
            engine.set_table(table).unwrap();
        }
        assert!(engine.check().iter().all(|checked| checked.holds));
        let ask = |case: &Json| {
            let question: Question = serde_json::from_value(case["question"].clone()).unwrap();
            serde_json::to_value(engine.ask(&question).unwrap()).unwrap()
        };
        all["cases"].as_array().unwrap().iter().map(ask).collect()
    };
    let read_again = ModelFile::read(&file.text());
    assert_eq!(answers(read_again.metrics().unwrap()), answers(direct));
}

#[test]
fn two_canvases_change_one_file() {
    use canvas_model::disk;
    let root = tempfile::tempdir().unwrap();
    std::thread::scope(|scope| {
        for canvas in 0..4 {
            let root = root.path();
            scope.spawn(move || {
                for i in 0..10 {
                    let line = format!("m{canvas}_{i} = {i}");
                    let edits = edits(json!([{ "op": "add", "line": line }]));
                    disk::change(root, "shop.model", &edits).unwrap();
                }
            });
        }
    });
    let file = disk::read(root.path(), "shop.model").unwrap().unwrap();
    assert_eq!(file.metrics().unwrap().metrics.len(), 40);
    let twice = edits(json!([{ "op": "add", "line": "m0_0 = 1" }]));
    let before = std::fs::read(root.path().join("shop.model")).unwrap();
    assert!(matches!(
        disk::change(root.path(), "shop.model", &twice),
        Err(disk::Failed::Refused(_))
    ));
    assert_eq!(std::fs::read(root.path().join("shop.model")).unwrap(), before);
    assert!(disk::read(root.path(), "none.model").unwrap().is_none());
    // Nothing is left beside it.
    let names = std::fs::read_dir(root.path()).unwrap().count();
    assert_eq!(names, 2);
}

/// `src/model/index.ts` has the types of what a page gets. TypeScript reads this example with them.
#[test]
fn the_page_gets_what_its_types_say() {
    let verify = json!({ "op": "verify", "metric": "gap", "by": "Dana", "on": "2026-12-30" });
    let file = change(&shop(), verify);
    let set = json!({ "op": "set", "key": "metric target", "line": "target = 5" });
    let add = json!({ "op": "add", "line": "part = revenue SHARE OF ALL Shops" });
    let file = change(&file, suggestion(json!([set, add])));
    let file = ModelFile::read(&(file.text() + "\nbroken = SUM(\n"));
    // The page works its numbers out from the same model.
    let own = file.view().metrics.unwrap();
    assert_eq!(canvas_model::canvas_metrics::Model::read(&own).unwrap(), file.metrics().unwrap());
    let json = serde_json::to_string_pretty(&file.view()).unwrap();
    let text = format!(
        "// Written by the tests of engine/crates/canvas-model. With WRITE=1 they write it again.\nimport type {{ ModelView }} from '../../src/model';\n\nexport const view: ModelView = {json};\n"
    );
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../test/fixtures/model-view.ts");
    if std::env::var_os("WRITE").is_some() {
        std::fs::write(path, &text).unwrap();
    }
    let there = std::fs::read_to_string(path).unwrap().replace("\r\n", "\n");
    assert!(there == text, "Run this test with WRITE=1 and commit what it writes.");
}

#[test]
fn the_example_in_the_documentation_is_sound() {
    let text = include_str!("../../../../docs/MODEL.md").replace("\r\n", "\n");
    let mut blocks = text.split("```model\n").skip(1).map(|rest| rest.split("```").next().unwrap());
    let file = ModelFile::read(blocks.next().unwrap());
    assert_eq!(file.problems(), []);
    assert!(file.verified("revenue").is_some(), "{:?}", file.seal("revenue"));
    let suggested = ModelFile::read(blocks.next().unwrap());
    assert_eq!(suggested.suggestions().next().unwrap().changes.len(), 2);
}

#[test]
fn inputs_and_scenarios_go_by_their_names() {
    const TEXT: &str = "model 1\n\ninput price_rise = 0 from -0.2 to 0.3 step 0.01 \"Price rise\" percent\nscenario \"Bold\" price_rise 0.1\n\nrevenue = SUM(Sales[Revenue])\nplanned = revenue * (1 + price_rise)\n";
    let file = ModelFile::read(TEXT);
    assert_eq!(file.problems(), []);
    assert_eq!(file.metrics().unwrap().inputs.len(), 1);
    assert_eq!(file.scenarios().next().unwrap().set[0].to.to_string(), "0.1");

    // Another name goes everywhere, and a mark holds until the start changes.
    let verify = json!({ "op": "verify", "metric": "planned", "by": "Dana", "on": "2026-12-30" });
    let file = change(&file, verify);
    let name = json!({ "op": "rename", "what": "metric", "name": "price_rise", "to": "rise" });
    let after = change(&file, name);
    assert!(after.text().contains("input rise = 0 ") && after.text().contains("\"Bold\" rise 0.1"));
    assert!(after.text().contains("(1 + rise)") && after.verified("planned").is_some());
    let set = |line: &str| json!([{ "op": "set", "key": "input price_rise", "line": line }]);
    let wider = file.change(&edits(set("input price_rise = 0 from -1 to 1 step 0.01"))).unwrap();
    assert_eq!((wider.moved.len(), wider.file.verified("planned").is_some()), (0, true));
    let start = file.change(&edits(set("input price_rise = 0.1 from -1 to 1 step 0.1"))).unwrap();
    assert_eq!(
        (start.moved, start.file.verified("planned").is_some()),
        (vec!["planned".into()], false)
    );

    // One name is one thing.
    for own in [
        json!({ "op": "add", "line": "price_rise = 5" }),
        json!({ "op": "add", "line": "input Revenue = 0 from 0 to 1 step 1" }),
        json!({ "op": "rename", "what": "metric", "name": "revenue", "to": "price_rise" }),
        json!({ "op": "rename", "what": "metric", "name": "price_rise", "to": "planned" }),
    ] {
        assert_eq!(refused(&file, own.clone()), Code::TwiceNamed, "{own}");
    }
    let both = ModelFile::read(&format!("{TEXT}price_rise = 5\n"));
    assert_eq!(both.problems()[0].code, Code::TwiceNamed);
    let model = both.metrics().unwrap();
    assert_eq!((model.inputs.len(), model.metrics.len()), (0, 2));

    // What a scenario cannot do is said, and so is an input that went.
    let problems = |text: &str| -> Vec<String> {
        ModelFile::read(text).problems().into_iter().map(|p| p.message).collect()
    };
    let far = problems(&TEXT.replace("price_rise 0.1", "price_rise 0.5, shops 3"));
    assert_eq!(
        far,
        ["Bold: price_rise goes from -0.2 to 0.3.", "Bold: There is no input named shops."]
    );
    let gone = file.change(&edits(json!([{ "op": "remove", "key": "input price_rise" }]))).unwrap();
    assert_eq!(gone.problems.len(), 2);

    // Where new ones go.
    let new = json!({ "op": "add", "line": { "scenario": { "name": "Careful", "set": [{ "input": "price_rise", "to": "0.02" }] } } });
    let after = change(&file, new);
    assert!(after.text().contains("rise 0.1\nscenario \"Careful\" price_rise 0.02\n\nrevenue"));
}

#[test]
fn a_table_can_come_from_a_flow() {
    use canvas_model::disk::{NoResult, result};
    use canvas_model::{Checks, ResultKind, ResultNote, Source};
    let line = "table Weekly from flows/weekly.flow!clean_orders date:Placed";
    let file = change(&shop(), json!({ "op": "add", "line": line }));
    assert_eq!(file.problems(), []);
    assert!(file.text().contains(&format!("{line}\n")));
    let other = json!({ "op": "add", "line": "table Other from flows/weekly.flow" });
    let problems = change(&file, other).problems();
    assert!(problems[0].message.starts_with("Say which step of the flow Other"), "{problems:?}");

    let table = file.metrics().unwrap().tables.into_iter().find(|t| t.name == "Weekly").unwrap();
    let files = Source::read(&table.from.unwrap()).result_in("shop.model").unwrap();
    let root = tempfile::tempdir().unwrap();
    let write = |path: &str, text: &str| {
        let path = root.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    };
    assert_eq!(result(root.path(), &files), Err(NoResult::NotYet));
    write(&files.rows, "rows");
    // Rows alone may be half of something.
    assert_eq!(result(root.path(), &files), Err(NoResult::NotYet));

    // The example of the documentation, and one with neither of the two new parts.
    let docs = include_str!("../../../../docs/MODEL.md").replace("\r\n", "\n");
    let example = docs.split("```json\n").nth(1).unwrap().split("```").next().unwrap();
    write(&files.note, example);
    let note = result(root.path(), &files).unwrap();
    assert_eq!(note.checks, Some(Checks::Passed));
    assert!(note.from[0].fingerprint.is_some());
    let as_json = |text: &str| serde_json::from_str::<Json>(text).unwrap();
    assert_eq!(as_json(&note.text()), as_json(example));
    let mut json = as_json(example);
    json.as_object_mut().unwrap().remove("checks");
    json["from"][0].as_object_mut().unwrap().remove("fingerprint");
    // Something that comes later is kept.
    json["owner"] = json!("Dana");
    json["columns"][0]["unit"] = json!("day");
    json["columns"][1]["kind"] = json!("interval");
    let note = ResultNote::read(&json.to_string()).unwrap();
    assert_eq!((note.checks, &note.from[0].fingerprint), (None, &None));
    assert_eq!(note.columns[1].kind, ResultKind::Other("interval".into()));
    assert_eq!(as_json(&note.text()), json);
    // New rows can stand beside the old note for a moment.
    let own = note.id.clone();
    assert!(own.is_some() && note.is_of(own.as_deref()));
    assert!(!note.is_of(Some("another")) && !note.is_of(None));
    json.as_object_mut().unwrap().remove("id");
    let without = ResultNote::read(&json.to_string()).unwrap();
    assert!(without.is_of(None) && !without.is_of(own.as_deref()));
    json["format"] = json!("table-result.v2");
    assert_eq!(ResultNote::read(&json.to_string()).unwrap_err().code, Code::Unsupported);
    write(&files.note, "{");
    assert!(matches!(result(root.path(), &files), Err(NoResult::Unread(_))));
}
