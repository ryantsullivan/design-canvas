//! Claude's tools that change a board.

mod support;

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::boards::live::{BOARD, ITEMS};
use design_canvas::live;
use design_model::{Board, Rect};
use serde_json::{Value, json};
use support::{call, engine, ok};

async fn empty() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    (dir, engine)
}

fn board(root: &Path) -> Board {
    Board::read(&std::fs::read(root.join("b/board.jsonl")).unwrap()).unwrap()
}

fn rect(board: &Board, id: &str) -> Rect {
    board.items[id].rect().unwrap()
}

/// What the page does when a person adds items.
fn person_adds(engine: &Arc<Engine>, items: &[Value]) {
    let live = engine.docs.get("board:b").unwrap();
    let mut txn = live.doc().transact_mut();
    let map = txn.get_or_insert_map(ITEMS);
    for item in items {
        map.insert(&mut txn, item["id"].as_str().unwrap(), item.to_string());
    }
}

fn set_mode(engine: &Arc<Engine>, mode: &str) {
    let live = engine.docs.get("board:b").unwrap();
    let mut txn = live.doc().transact_mut();
    let map = txn.get_or_insert_map(BOARD);
    map.insert(&mut txn, "mode", format!("\"{mode}\""));
}

fn note(id: &str, x: i32, y: i32, text: &str) -> Value {
    json!({ "id": id, "type": "note", "x": x, "y": y, "width": 200, "height": 200, "text": text })
}

fn suggestions(root: &Path) -> BTreeMap<String, Value> {
    let entries = std::fs::read_dir(root.join("b/suggestions")).unwrap().flatten();
    let read = |file: std::path::PathBuf| -> Value {
        serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap()
    };
    entries.map(|e| read(e.path())).map(|s| (s["item"].as_str().unwrap().into(), s)).collect()
}

async fn refused(engine: &Arc<Engine>, name: &str, args: Value) -> String {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], true, "{name}: {result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

/// No two items lie on each other, unless one is a section around the other.
fn check_tidy(board: &Board) {
    let items: Vec<_> = board.items.values().filter(|i| !i.is_arrow()).collect();
    for (n, a) in items.iter().enumerate() {
        for b in &items[n + 1..] {
            let (one, other) = (a.rect().unwrap(), b.rect().unwrap());
            let around =
                (a.is_section() && one.holds(&other)) || (b.is_section() && other.holds(&one));
            assert!(around || !one.meets(&other), "`{}` {one:?} on `{}` {other:?}", a.id, b.id);
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_heading_with_a_place_is_as_wide_as_there_is_room() {
    let (dir, engine) = empty().await;
    let head = |id: &str, y: f64| json!({ "type": "text", "id": id, "text": "Spring concert, May 21", "fontSize": 48, "x": 0, "y": y });
    let items = json!([
        head("free", 0.0),
        { "id": "under", "text": "Book the hall", "x": 0, "y": 100 },
        head("beside", 600.0),
        { "id": "next", "text": "Tune the piano", "x": 340, "y": 600 }
    ]);
    ok(&engine, "add_items", json!({ "path": "b", "items": items })).await;
    let board = board(dir.path());
    assert!(rect(&board, "free").width > 400.0);
    assert_eq!(rect(&board, "beside").width, 320.0);
    assert!(board.items.values().all(|item| item.width.is_some() && item.height.is_some()));
    check_tidy(&board);
}

#[tokio::test(flavor = "multi_thread")]
async fn one_call_maps_out_a_plan() {
    let (dir, engine) = empty().await;
    let started = Instant::now();
    let items = json!([
        { "type": "section", "id": "before", "text": "Before the first day" },
        { "type": "section", "id": "week-one", "text": "The first week" },
        { "type": "shape", "shape": "rounded", "text": "Offer accepted", "in": "before" },
        { "type": "shape", "text": "Order a laptop", "in": "before" },
        { "type": "shape", "shape": "diamond", "text": "Laptop here?", "id": "here", "in": "before" },
        { "type": "shape", "text": "Meet the team", "in": "week-one" },
        { "type": "arrow", "from": "offer-accepted", "to": "order-a-laptop" },
        { "type": "arrow", "from": "order-a-laptop", "to": "here" },
        { "type": "arrow", "from": "here", "to": "meet-the-team", "text": "Yes" }
    ]);
    let made = ok(&engine, "add_items", json!({ "path": "b", "items": items })).await;
    assert!(started.elapsed() < Duration::from_secs(5));
    assert_eq!(made["added"].as_array().unwrap().len(), 9);
    let board = board(dir.path());
    check_tidy(&board);
    assert_eq!(board.problems(), [""; 0]);
    let sections = board.sections();
    assert_eq!((sections["here"], sections["meet-the-team"]), ("before", "week-one"));
    let x = |id: &str| rect(&board, id).x;
    assert!(x("offer-accepted") < x("order-a-laptop") && x("here") < x("meet-the-team"));
    let arrow = &board.items["here-to-meet-the-team"];
    assert_eq!(arrow.bound().collect::<Vec<_>>(), ["here", "meet-the-team"]);
    assert!(board.items.values().all(|i| i.by.as_deref() == Some("claude")));

    // More of it finds its place in the section, and the arrow stays bound.
    let more = json!({ "path": "b", "items": [
        { "text": "Lunch", "in": "week-one" }, { "text": "Set up access", "in": "week-one" } ] });
    ok(&engine, "add_items", more).await;
    let linked = json!({ "path": "b", "arrows": [{ "from": "meet-the-team", "to": "lunch" }] });
    ok(&engine, "connect", linked).await;
    let board = self::board(dir.path());
    check_tidy(&board);
    assert_eq!(board.sections()["lunch"], "week-one");
    assert!(board.items.contains_key("meet-the-team-to-lunch"));

    // One that leads back is over the one that was there, which keeps its line.
    let back = json!({ "path": "b", "arrows": [{ "from": "lunch", "to": "meet-the-team" }] });
    ok(&engine, "connect", back).await;
    let board = self::board(dir.path());
    let z = |id: &str| board.items[id].z;
    assert_eq!((z("meet-the-team-to-lunch"), z("lunch-to-meet-the-team")), (None, Some(1.0)));
    // It keeps its place when only its side changes.
    let side = json!({ "path": "b", "items": [
        { "id": "meet-the-team-to-lunch", "from": { "item": "meet-the-team", "side": "bottom" } } ] });
    ok(&engine, "update_items", side).await;
    assert_eq!(self::board(dir.path()).items["meet-the-team-to-lunch"].z, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_cannot_be_is_refused_and_changes_nothing() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "A")]);
    let one = |item: Value| json!({ "path": "b", "items": [{ "text": "Fine" }, item] });
    for (item, says) in [
        (json!({ "type": "cube" }), "is one of"),
        (json!({ "color": "mauve" }), "`color`"),
        (json!({ "id": "a" }), "already an item"),
        (json!({ "id": "No" }), "lowercase"),
        (json!({ "date": "soon" }), "2027-01-31"),
        (json!({ "colour": "red" }), "has no `colour`"),
        (json!({ "in": "a" }), "not a section"),
        (json!({ "width": 0 }), "between 1 and 20,000"),
        (json!({ "type": "arrow", "from": "a", "to": "gone" }), "not on this board"),
        (json!({ "type": "arrow", "from": "a" }), "needs a `to`"),
        (json!({ "type": "image", "src": "../x.png" }), "assets/"),
        (json!({ "type": "section" }), "needs a title"),
        (json!({ "type": "section", "id": "s", "text": "S", "in": "s" }), "not a section"),
    ] {
        let why = refused(&engine, "add_items", one(item.clone())).await;
        assert!(why.contains(says), "{item}: {why}");
    }
    let round = json!({ "path": "b", "items": [
        { "type": "section", "id": "s", "text": "S", "in": "t" },
        { "type": "section", "id": "t", "text": "T", "in": "s" } ] });
    assert!(refused(&engine, "add_items", round).await.contains("in itself"));
    engine.docs.flush("board:b").await.unwrap();
    assert_eq!(board(dir.path()).items.len(), 1);
    let file = json!({ "path": "b", "items": [{ "type": "video", "src": "assets/tour.mp4" }] });
    let made = ok(&engine, "add_items", file).await;
    assert_eq!(made["missing_files"], json!(["assets/tour.mp4"]));
}

#[tokio::test(flavor = "multi_thread")]
async fn new_items_keep_clear_of_what_is_there() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "A"), note("b", 240, 0, "B")]);
    let args = json!({ "path": "b", "items": [
        { "text": "One" }, { "text": "Two" },
        { "type": "section", "id": "s", "text": "There", "x": 2000, "y": 100 },
        { "id": "in-it", "text": "In it", "in": "s" } ] });
    ok(&engine, "add_items", args).await;
    let board = board(dir.path());
    check_tidy(&board);
    assert_eq!((rect(&board, "a").x, rect(&board, "s").x), (0.0, 2000.0));
    assert_eq!(board.sections()["in-it"], "s");
}

#[tokio::test(flavor = "multi_thread")]
async fn items_change_move_and_go() {
    let (dir, engine) = empty().await;
    let section = json!({ "id": "s", "type": "section", "x": 1000, "y": 0, "width": 400, "height": 400, "text": "S" });
    let arrow =
        json!({ "id": "l", "type": "arrow", "from": { "item": "a" }, "to": { "item": "b" } });
    person_adds(&engine, &[note("a", 0, 0, ""), note("b", 1040, 80, "B"), section, arrow]);
    // Moving a section takes along what is in it.
    let args = json!({ "path": "b", "items": [
        { "id": "s", "x": 2000, "y": 50 },
        { "id": "a", "text": "Now it says something", "owner": "Dana", "date": "2027-02-01", "color": "blue" } ] });
    ok(&engine, "update_items", args).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "b").x, rect(&now, "b").y), (2040.0, 130.0));
    assert_eq!(now.items["a"].owner.as_deref(), Some("Dana"));
    assert_eq!(now.items["a"].by, None, "it is still the person's");

    let into = json!({ "path": "b", "items": [{ "id": "a", "in": "s" }] });
    ok(&engine, "update_items", into).await;
    let now = board(dir.path());
    check_tidy(&now);
    assert_eq!(now.sections()["a"], "s");
    let out = json!({ "path": "b", "items": [{ "id": "a", "in": null }], "mode": "direct", "remove": ["b"] });
    let done = ok(&engine, "update_items", out).await;
    assert_eq!(done["removed"], json!(["b", "l"]), "with the arrow bound to it");
    assert!(!board(dir.path()).sections().contains_key("a"));
    assert!(suggestions(dir.path()).is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn rewriting_what_a_person_wrote_waits_for_them() {
    let (dir, engine) = empty().await;
    let arrow =
        json!({ "id": "l", "type": "arrow", "from": { "item": "a" }, "to": { "item": "b" } });
    person_adds(&engine, &[note("a", 0, 0, "Send a map"), note("b", 400, 0, "B"), arrow]);
    let change = |reason: Value| json!({ "path": "b", "items": [{ "id": "a", "text": "Send a map by post" }], "remove": ["b"], "reason": reason });
    let why = refused(&engine, "update_items", change(Value::Null)).await;
    assert!(why.contains("needs a `reason`"), "{why}");
    let answer = ok(&engine, "update_items", change(json!("People lose mail."))).await;
    assert_eq!(answer["suggested"].as_array().unwrap().len(), 2, "{answer}");
    let open = suggestions(dir.path());
    assert_eq!(open.keys().collect::<Vec<_>>(), ["a", "b"], "the arrow goes with its note");
    assert_eq!(board(dir.path()).items["a"].text, "Send a map");

    // Later changes build on it, and moving the note is done at once.
    let moved = json!({ "path": "b", "items": [{ "id": "a", "x": 0, "y": 300 }] });
    ok(&engine, "update_items", moved).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "a").y, now.items["a"].text.as_str()), (300.0, "Send a map"));
    let open = suggestions(dir.path());
    assert_eq!((&open["a"]["before"]["y"], &open["a"]["after"]["y"]), (&json!(300), &json!(300)));

    // The person moves it too, which does not get in the way of the words.
    person_adds(&engine, &[note("a", 50, 600, "Send a map")]);
    for (item, accept) in [("a", true), ("b", true)] {
        let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
        let open = read["suggestions"].as_array().unwrap();
        let id = &open.iter().find(|s| s["item"] == item).unwrap()["id"];
        let args = json!({ "path": "b", "suggestion": id, "accept": accept });
        ok(&engine, "resolve_suggestion", args).await;
    }
    let now = board(dir.path());
    assert_eq!((rect(&now, "a").x, now.items["a"].text.as_str()), (50.0, "Send a map by post"));
    assert_eq!(now.items.len(), 1, "the arrow went with the note");
    assert!(suggestions(dir.path()).is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn gap_notes_are_suggestions_with_reasons_of_their_own() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "Order a laptop")]);
    let args = json!({ "path": "b", "mode": "suggest", "batch": "gaps", "reason": "Nobody owns this yet.", "items": [
        { "id": "who", "text": "Who tells reception?", "color": "pink" },
        { "id": "when", "text": "What if it is late?", "reason": "Laptops took three weeks last time." },
        { "type": "arrow", "id": "l", "from": "a", "to": "who" } ] });
    let answer = ok(&engine, "add_items", args).await;
    assert_eq!(answer["suggested"].as_array().unwrap().len(), 3);
    let open = suggestions(dir.path());
    assert_eq!(open["when"]["reason"], "Laptops took three weeks last time.");
    assert_eq!((&open["who"]["batch"], open["who"].get("before")), (&json!("gaps"), None));
    assert_eq!(board(dir.path()).items.len(), 1);

    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let listed = read["suggestions"].as_array().unwrap();
    let of = |item: &str| listed.iter().find(|s| s["item"] == item).unwrap().clone();
    assert!(of("l")["stale"].as_str().unwrap().contains("Accept that one first"));
    let settle = |item: &str, accept: bool| json!({ "path": "b", "suggestion": of(item)["id"], "accept": accept });
    let why = refused(&engine, "resolve_suggestion", settle("l", true)).await;
    assert!(why.contains("Accept that one first"), "{why}");
    ok(&engine, "resolve_suggestion", settle("when", false)).await;
    ok(&engine, "resolve_suggestion", settle("who", true)).await;
    ok(&engine, "resolve_suggestion", settle("l", true)).await;
    let now = board(dir.path());
    assert_eq!(now.items.keys().collect::<Vec<_>>(), ["a", "l", "who"]);
    check_tidy(&now);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_arrow_to_a_suggestion_waits_with_it() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "A")]);
    let add = json!({ "path": "b", "mode": "suggest", "reason": "It is missing.", "items": [{ "id": "n", "text": "N" }] });
    ok(&engine, "add_items", add).await;
    let link = json!({ "path": "b", "arrows": [{ "id": "l", "from": "a", "to": "n" }] });
    ok(&engine, "connect", link).await;
    let open = suggestions(dir.path());
    assert_eq!(open["l"]["reason"], "It is missing.");
    assert!(!board(dir.path()).items.contains_key("l"));
    // Changing what is only suggested changes the suggestion.
    let change = json!({ "path": "b", "items": [{ "id": "n", "text": "Better" }] });
    ok(&engine, "update_items", change).await;
    assert_eq!(suggestions(dir.path())["n"]["after"]["text"], "Better");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_board_can_ask_for_suggestions_only() {
    let (dir, engine) = empty().await;
    set_mode(&engine, "suggest");
    let add = |mode: Value| json!({ "path": "b", "mode": mode, "reason": "Why", "items": [{ "id": "n", "text": "N" }] });
    let why = refused(&engine, "add_items", add(json!("direct"))).await;
    assert!(why.contains("every change as a suggestion"), "{why}");
    ok(&engine, "add_items", add(Value::Null)).await;
    assert!(board(dir.path()).items.is_empty());
    assert_eq!(suggestions(dir.path()).len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_within_a_comment_leaves_the_rest_alone() {
    let (dir, engine) = empty().await;
    person_adds(
        &engine,
        &[
            note("a", 0, 0, "A"),
            note("b", 0, 240, "B"),
            note("c", 100, 480, "C"),
            note("beside", 240, 0, "Beside"),
            note("below", 0, 760, "Below"),
        ],
    );
    {
        let live = engine.docs.get("board:b").unwrap();
        let mut txn = live.doc().transact_mut();
        let area = json!({ "x": -20, "y": -20, "width": 240, "height": 720 });
        let entry = json!({ "anchor": { "area": area }, "status": "open" }).to_string();
        txn.get_or_insert_map(live::THREADS).insert(&mut txn, "t", entry);
        let comment = json!({ "author": { "kind": "person", "name": "Dana" }, "body": "Put these in a row",
            "toClaude": true, "createdAt": "2026-01-02T09:00:00.000Z" });
        txn.get_or_insert_map(live::COMMENTS).insert(&mut txn, "t/a", comment.to_string());
    }
    let why = refused(
        &engine,
        "update_items",
        json!({ "path": "b", "within": "t", "items": [{ "id": "below", "x": 5, "y": 5 }] }),
    )
    .await;
    assert!(why.contains("outside what the comment is about"), "{why}");
    engine.docs.flush("board:b").await.unwrap();
    let before = board(dir.path());
    // Without items, it is those the comment is about.
    ok(&engine, "arrange", json!({ "path": "b", "within": "t", "as": "grid", "columns": 3 })).await;
    let added = json!({ "path": "b", "within": "t", "items": [{ "id": "new", "text": "New" }] });
    ok(&engine, "add_items", added).await;
    // What was made for the comment can be changed for it too.
    let again = json!({ "path": "b", "within": "t", "items": [{ "id": "new", "text": "Newer" }, { "id": "c", "color": "green" }] });
    ok(&engine, "update_items", again).await;
    let now = board(dir.path());
    let row = ["a", "b", "c"].map(|id| rect(&now, id).y);
    assert!(row.iter().all(|y| *y == row[0]), "{row:?}");
    check_tidy(&now);
    for id in ["beside", "below"] {
        assert_eq!(now.items[id], before.items[id]);
    }
    assert_eq!(now.items["new"].text, "Newer");
    assert!(!rect(&now, "new").meets(&rect(&now, "below")));
}

#[tokio::test(flavor = "multi_thread")]
async fn forty_notes_become_themes_and_a_plan_becomes_a_timeline() {
    let (dir, engine) = empty().await;
    let notes: Vec<Value> = (0..40)
        .map(|n| note(&format!("n{n}"), n % 7 * 90, n / 7 * 70, &format!("Idea {n}")))
        .collect();
    person_adds(&engine, &notes);
    let titles = ["People", "Tools", "Space", "Money"];
    let groups: Vec<Value> = titles
        .iter()
        .enumerate()
        .map(|(g, title)| {
            let ids: Vec<String> =
                (0..40).filter(|n| n % 4 == g).map(|n| format!("n{n}")).collect();
            json!({ "title": title, "color": "blue", "items": ids })
        })
        .collect();
    let args = json!({ "path": "b", "as": "themes", "groups": groups });
    let done = ok(&engine, "arrange", args).await;
    assert_eq!(done["sections"].as_array().unwrap().len(), 4);
    let now = board(dir.path());
    check_tidy(&now);
    assert_eq!(now.sections()["n5"], "tools");
    assert!((0..40).all(|n| now.items[&format!("n{n}")].text == format!("Idea {n}")));
    assert!(suggestions(dir.path()).is_empty());

    let owners = ["Dana", "Lee"];
    let plan: Vec<Value> = (0..6)
        .map(|n| json!({ "id": format!("n{n}"), "owner": owners[n % 2], "date": format!("2027-0{}-10", n + 1) }))
        .collect();
    ok(&engine, "update_items", json!({ "path": "b", "items": plan })).await;
    let ids: Vec<String> = (0..6).map(|n| format!("n{n}")).collect();
    let done = ok(&engine, "arrange", json!({ "path": "b", "as": "timeline", "items": ids })).await;
    assert_eq!((&done["scale"], done["lanes"].as_array().unwrap().len()), (&json!("month"), 2));
    let now = board(dir.path());
    check_tidy(&now);
    assert!(rect(&now, "n0").x < rect(&now, "n2").x);
    assert_eq!(now.items["n1"].owner.as_deref(), Some("Lee"));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_page_can_follow_where_claude_works() {
    let (dir, engine) = empty().await;
    let add = json!({ "path": "b", "items": [{ "id": "n", "text": "N", "x": 700, "y": 90 }] });
    ok(&engine, "add_items", add).await;
    let live = engine.docs.get("board:b").unwrap();
    let state: Value = live.awareness().state(live.awareness().client_id()).unwrap();
    assert_eq!(state["user"], json!({ "name": "AI", "kind": "claude" }));
    let view = ["x", "y", "width"].map(|key| state["view"][key].as_f64().unwrap());
    assert_eq!(view, [700.0, 90.0, 200.0]);
    assert_eq!(state["status"], "Adding to the board");
    // Reading says so, and leaves where the last change was.
    ok(&engine, "read_board", json!({ "path": "b" })).await;
    let reading: Value = live.awareness().state(live.awareness().client_id()).unwrap();
    assert_eq!(reading["status"], "Reading the board");
    assert_eq!(reading["view"], state["view"]);
    assert_eq!(board(dir.path()).items.len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_large_board_is_changed_in_a_moment() {
    let (dir, engine) = empty().await;
    let notes: Vec<Value> = (0..2900)
        .map(|n| note(&format!("n{n}"), n % 60 * 240, n / 60 * 240, "A few words on a note"))
        .collect();
    person_adds(&engine, &notes);
    let started = Instant::now();
    ok(&engine, "add_items", json!({ "path": "b", "items": [{ "id": "one", "text": "One" }, { "id": "two" }, { "type": "arrow", "from": "one", "to": "two" }] })).await;
    let took = started.elapsed();
    assert!(took < Duration::from_secs(5), "{took:?}");
    assert_eq!(board(dir.path()).items.len(), 2903);
}

/// A comment of a person's on the board.
fn person_comments(engine: &Arc<Engine>, anchor: Value) {
    let live = engine.docs.get("board:b").unwrap();
    let mut txn = live.doc().transact_mut();
    let entry = json!({ "anchor": anchor, "status": "open" }).to_string();
    txn.get_or_insert_map(live::THREADS).insert(&mut txn, "t", entry);
    let comment = json!({ "author": { "kind": "person", "name": "Dana" }, "body": "Tidy this",
        "toClaude": true, "createdAt": "2026-01-02T09:00:00.000Z" });
    txn.get_or_insert_map(live::COMMENTS).insert(&mut txn, "t/a", comment.to_string());
}

fn section(id: &str, x: i32, y: i32, width: i32, height: i32) -> Value {
    json!({ "id": id, "type": "section", "x": x, "y": y, "width": width, "height": height, "text": id })
}

#[tokio::test(flavor = "multi_thread")]
async fn a_comment_on_a_section_is_about_what_is_in_it_also_after_a_restart() {
    let dir = tempfile::tempdir().unwrap();
    let engine = support::engine(dir.path());
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let inside = [note("a", 40, 80, "A"), note("b", 60, 300, "B"), note("c", 80, 520, "C")];
    person_adds(&engine, &[section("s", 0, 0, 320, 760), note("beside", 360, 0, "Beside")]);
    person_adds(&engine, &inside);
    person_comments(&engine, json!({ "elements": ["s"] }));
    let args = json!({ "path": "b", "within": "t", "as": "grid", "items": ["s"], "columns": 3 });
    ok(&engine, "arrange", args).await;
    let now = board(dir.path());
    check_tidy(&now);
    let row = ["a", "b", "c"].map(|id| rect(&now, id).y);
    assert!(row.iter().all(|y| *y == row[0]), "{row:?}");
    assert_eq!(rect(&now, "beside").x, 360.0);
    let add = json!({ "path": "b", "within": "t", "items": [{ "id": "new", "text": "New" }] });
    ok(&engine, "add_items", add).await;
    let into = json!({ "path": "b", "items": [section("other", 5000, 0, 400, 400)] });
    ok(&engine, "add_items", into).await;
    let out = json!({ "path": "b", "within": "t", "items": [{ "id": "a", "in": "other" }] });
    assert!(refused(&engine, "update_items", out).await.contains("outside"));

    let again = support::engine(dir.path());
    let change = json!({ "path": "b", "within": "t", "items": [{ "id": "new", "text": "Newer" }] });
    ok(&again, "update_items", change).await;
    assert_eq!(board(dir.path()).items["new"].text, "Newer");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_renamed_section_that_moves_stays_whole() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[section("s", 1000, 0, 400, 400), note("n", 1040, 100, "N")]);
    let args = json!({ "path": "b", "reason": "Clearer", "items": [{ "id": "s", "text": "New title", "x": 2000 }] });
    ok(&engine, "update_items", args).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "s").x, now.items["s"].text.as_str()), (2000.0, "s"));
    assert_eq!(now.sections()["n"], "s");
    let open = suggestions(dir.path());
    assert_eq!(open["s"]["after"]["text"], "New title");
    assert_eq!((&open["s"]["before"]["x"], &open["s"]["after"]["x"]), (&json!(2000), &json!(2000)));
}

#[tokio::test(flavor = "multi_thread")]
async fn longer_words_that_wait_move_nothing() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "A"), note("below", 0, 240, "Below")]);
    let long = "Many more words than fit. ".repeat(20);
    let args = |mode: Value| json!({ "path": "b", "mode": mode, "reason": "More", "items": [{ "id": "a", "text": long }] });
    ok(&engine, "update_items", args(Value::Null)).await;
    assert_eq!(rect(&board(dir.path()), "below").y, 240.0);
    ok(&engine, "update_items", args(json!("direct"))).await;
    let now = board(dir.path());
    check_tidy(&now);
    assert!(rect(&now, "a").height > 200.0);
    assert!(suggestions(dir.path()).is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_persons_sticker_and_arrow_do_not_just_go() {
    let (dir, engine) = empty().await;
    person_adds(
        &engine,
        &[
            note("a", 0, 0, "A"),
            note("b", 300, 0, "B"),
            note("blank", 600, 0, ""),
            json!({ "id": "up", "type": "sticker", "sticker": "thumbs-up", "x": 180, "y": 180, "width": 56, "height": 56 }),
            json!({ "id": "l", "type": "arrow", "from": { "item": "a" }, "to": { "item": "b" } }),
        ],
    );
    let args = json!({ "path": "b", "reason": "Done", "remove": ["up", "l", "blank"] });
    ok(&engine, "update_items", args).await;
    let left = board(dir.path());
    assert!(left.items.contains_key("up") && left.items.contains_key("l"));
    assert!(!left.items.contains_key("blank"), "nobody would miss it");
    assert_eq!(suggestions(dir.path()).keys().collect::<Vec<_>>(), ["l", "up"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_hangs_on_a_suggestion_goes_with_it() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "A")]);
    let suggest = |items: Value| json!({ "path": "b", "mode": "suggest", "reason": "Missing", "items": items });
    let risks = json!([{ "type": "section", "id": "risks", "text": "Risks" }, { "id": "n", "text": "N" },
        { "type": "arrow", "id": "l", "from": "a", "to": "n" }]);
    ok(&engine, "add_items", suggest(risks)).await;
    // A note for a section that is only suggested waits too.
    let late = json!({ "path": "b", "items": [{ "id": "late", "text": "Late", "in": "risks" }] });
    ok(&engine, "add_items", late).await;
    assert_eq!(suggestions(dir.path())["late"]["reason"], "Missing");
    assert_eq!(board(dir.path()).items.len(), 1);

    let id = &suggestions(dir.path());
    assert!(id.contains_key("l"));
    ok(&engine, "update_items", json!({ "path": "b", "remove": ["n"] })).await;
    assert_eq!(suggestions(dir.path()).keys().collect::<Vec<_>>(), ["late", "risks"]);

    let two =
        json!([{ "id": "m", "text": "M" }, { "type": "arrow", "id": "k", "from": "a", "to": "m" }]);
    ok(&engine, "add_items", suggest(two)).await;
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let open = read["suggestions"].as_array().unwrap();
    let id = &open.iter().find(|s| s["item"] == "m").unwrap()["id"];
    let no = json!({ "path": "b", "suggestion": id, "accept": false });
    ok(&engine, "resolve_suggestion", no).await;
    assert!(!suggestions(dir.path()).contains_key("k"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_suggestion_that_no_longer_fits_is_kept_until_somebody_decides() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "Old"), note("b", 0, 100, "B")]);
    let args = json!({ "path": "b", "reason": "Clearer", "items": [{ "id": "a", "text": "New" }] });
    ok(&engine, "update_items", args).await;
    person_adds(&engine, &[note("a", 0, 0, "Theirs")]);
    ok(&engine, "arrange", json!({ "path": "b", "as": "grid" })).await;
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    assert!(read["suggestions"][0]["stale"].is_string(), "{read}");
    assert_eq!(board(dir.path()).items["a"].text, "Theirs");
}

#[tokio::test(flavor = "multi_thread")]
async fn accepting_leaves_an_item_where_the_person_moved_it() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("a", 0, 0, "A")]);
    let args = json!({ "path": "b", "mode": "suggest", "reason": "Apart", "items": [{ "id": "a", "x": 500, "y": 800, "color": "red" }] });
    ok(&engine, "update_items", args).await;
    person_adds(&engine, &[note("a", 300, 0, "A")]);
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let id = &read["suggestions"][0]["id"];
    let yes = json!({ "path": "b", "suggestion": id, "accept": true });
    ok(&engine, "resolve_suggestion", yes).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "a").x, rect(&now, "a").y), (300.0, 0.0));
    assert_eq!(now.items["a"].color.as_deref(), Some("red"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_section_is_as_large_as_asked_and_every_item_has_a_place_and_size() {
    let (dir, engine) = empty().await;
    let args = json!({ "path": "b", "items": [
        { "type": "section", "id": "s", "text": "S", "x": 0, "y": 0, "width": 1200, "height": 800 },
        { "id": "n", "text": "N", "in": "s" }, { "id": "m", "text": "M", "y": 2000 } ] });
    ok(&engine, "add_items", args).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "s").width, rect(&now, "s").height), (1200.0, 800.0));
    let whole = |i: &design_model::Item| [i.x, i.y, i.width, i.height].iter().all(Option::is_some);
    assert!(now.items.values().all(whole));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_arrow_with_a_free_end_moves_with_its_section() {
    let (dir, engine) = empty().await;
    let arrow = json!({ "id": "l", "type": "arrow", "from": { "item": "n" }, "to": { "x": 340, "y": 200 } });
    person_adds(&engine, &[section("s", 0, 0, 400, 400), note("n", 40, 80, "N"), arrow]);
    person_adds(&engine, &[section("outer", 3000, 0, 1000, 1000)]);
    ok(&engine, "update_items", json!({ "path": "b", "items": [{ "id": "s", "in": "outer" }] }))
        .await;
    let now = board(dir.path());
    let end = now.items["l"].to.clone().unwrap();
    let s = rect(&now, "s");
    assert_eq!((end.x.unwrap() - s.x, end.y.unwrap() - s.y), (340.0, 200.0));
    assert_eq!(now.sections()["s"], "outer");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_timeline_does_not_take_the_id_of_what_may_yet_stay() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[section("dana", 0, 0, 400, 400)]);
    let gone = json!({ "path": "b", "reason": "Empty", "remove": ["dana"] });
    ok(&engine, "update_items", gone).await;
    let args = json!({ "path": "b", "layout": "timeline", "items": [
        { "text": "One", "owner": "Dana", "date": "2027-01-04" } ] });
    ok(&engine, "add_items", args).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "dana").x, now.items["dana"].by.clone()), (0.0, None));
}

/// Where the answer says items are, against where they are.
fn check_places(said: &Value, now: &Board) {
    let said = said.as_array().unwrap();
    assert!(!said.is_empty());
    for place in said {
        let is = rect(now, place["id"].as_str().unwrap());
        assert_eq!((place["x"].as_f64(), place["y"].as_f64()), (Some(is.x), Some(is.y)));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn themes_for_a_comment_leave_a_section_outside_it_alone() {
    let (dir, engine) = empty().await;
    person_adds(
        &engine,
        &[
            section("ideas", 0, 0, 320, 400),
            note("a", 40, 80, "A"),
            note("b", 600, 0, "B"),
            note("near", 900, 0, "Near"),
        ],
    );
    person_comments(&engine, json!({ "elements": ["a", "b"] }));
    let args = json!({ "path": "b", "within": "t", "as": "themes",
        "groups": [{ "title": "Ideas", "items": ["a", "b"] }] });
    let said = ok(&engine, "arrange", args).await;
    let now = board(dir.path());
    check_tidy(&now);
    assert_eq!((rect(&now, "ideas").x, rect(&now, "ideas").width), (0.0, 320.0));
    assert_eq!(rect(&now, "near").x, 900.0);
    let made = said["sections"][0]["id"].as_str().unwrap();
    assert_ne!(made, "ideas");
    assert_eq!(now.items[made].text, "Ideas");
    let of = now.sections();
    assert_eq!((of["a"], of["b"]), (made, made));
    assert!(said["removed"].is_null(), "{said}");
    check_places(&said["sections"], &now);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_timeline_for_a_comment_leaves_an_earlier_one_alone() {
    let (dir, engine) = empty().await;
    let task = |id: &str, y: i32, date: &str| {
        let mut task = note(id, 0, y, id);
        (task["owner"], task["date"]) = (json!("Dana"), json!(date));
        task
    };
    person_adds(&engine, &[task("a", 0, "2027-01-04"), task("b", 300, "2027-02-08")]);
    ok(&engine, "arrange", json!({ "path": "b", "as": "timeline" })).await;
    let before = board(dir.path());
    person_comments(&engine, json!({ "elements": ["a"] }));
    let args = json!({ "path": "b", "within": "t", "as": "timeline" });
    let said = ok(&engine, "arrange", args).await;
    let now = board(dir.path());
    check_tidy(&now);
    for (id, item) in before.items.iter().filter(|(id, _)| *id != "a") {
        assert_eq!(now.items.get(id), Some(item));
    }
    assert!(now.items["a"] != before.items["a"]);
    check_places(&said["lanes"], &now);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_item_goes_out_of_its_section_to_the_place_given() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[section("s", 0, 0, 400, 400), note("n", 40, 80, "N")]);
    let to = |item: Value| json!({ "path": "b", "items": [item] });
    ok(&engine, "update_items", to(json!({ "id": "n", "in": null, "x": 900, "y": 200 }))).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "n").x, rect(&now, "n").y), (900.0, 200.0));
    // Also one that is in none.
    ok(&engine, "update_items", to(json!({ "id": "n", "in": null, "x": 1200 }))).await;
    assert_eq!(rect(&board(dir.path()), "n").x, 1200.0);
    let both = to(json!({ "id": "n", "in": "s", "x": 900 }));
    assert!(refused(&engine, "update_items", both).await.contains("not both"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_null_takes_a_size_or_a_shape_away() {
    let (dir, engine) = empty().await;
    let nothing = json!({ "id": "n", "text": "N", "x": null, "y": null, "width": null, "height": null,
        "shape": null, "from": null, "to": null, "in": null, "color": null });
    ok(&engine, "add_items", json!({ "path": "b", "items": [
        nothing, { "id": "d", "type": "shape", "shape": "diamond", "text": "D", "width": 600, "height": 500 } ] })).await;
    let args = json!({ "id": "d", "width": null, "height": null, "shape": null, "x": null });
    ok(&engine, "update_items", json!({ "path": "b", "items": [args] })).await;
    let now = board(dir.path());
    let d = &now.items["d"];
    assert_eq!(d.shape, None);
    assert_eq!((d.width, d.height), {
        let (width, height) = d.kind.size();
        (Some(width), Some(height))
    });
}

#[tokio::test(flavor = "multi_thread")]
async fn what_may_go_keeps_its_place_until_the_person_agrees() {
    let (dir, engine) = empty().await;
    person_adds(&engine, &[note("old", 0, 0, "Old")]);
    let gone = json!({ "path": "b", "reason": "Done", "remove": ["old"] });
    ok(&engine, "update_items", gone).await;
    let args = json!({ "path": "b", "items": [{ "id": "new", "text": "New" }] });
    ok(&engine, "add_items", args).await;
    check_tidy(&board(dir.path()));
    let change = json!({ "path": "b", "items": [{ "id": "old", "color": "red" }] });
    assert!(refused(&engine, "update_items", change).await.contains("takes `old` away"));

    // Moved with the rest, it is still suggested to go, and can.
    person_adds(&engine, &[note("new", 20, 20, "New")]);
    for mode in ["direct", "suggest"] {
        let args =
            json!({ "path": "b", "as": "grid", "columns": 1, "mode": mode, "reason": "Tidy" });
        ok(&engine, "arrange", args).await;
        assert!(suggestions(dir.path())["old"]["after"].is_null());
    }
    check_tidy(&board(dir.path()));
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let open = read["suggestions"].as_array().unwrap();
    let id = &open.iter().find(|s| s["item"] == "old").unwrap()["id"];
    let yes = json!({ "path": "b", "suggestion": id, "accept": true });
    ok(&engine, "resolve_suggestion", yes).await;
    assert!(!board(dir.path()).items.contains_key("old"));
}

/// The plan that a person has: a section that is full, with another below it when `below`.
async fn full(below: bool) -> (tempfile::TempDir, Arc<Engine>, Vec<Value>) {
    let (dir, engine) = empty().await;
    let section = |id: &str, y: i32, height: i32| json!({ "id": id, "type": "section", "x": 0, "y": y, "width": 520, "height": height, "text": id });
    let mut mine = vec![
        section("stalls", 0, 320),
        note("plants", 40, 80, "Plants"),
        note("mugs", 280, 80, "Mugs"),
        note("mine", 640, 40, "New idea"),
    ];
    if below {
        mine.push(section("music", 360, 320));
    }
    person_adds(&engine, &mine);
    (dir, engine, mine)
}

fn two() -> Value {
    json!({ "path": "b", "mode": "suggest", "reason": "Nobody has it yet.", "items": [
        { "id": "food", "text": "Food", "in": "stalls" }, { "id": "aid", "text": "First aid", "in": "stalls" } ] })
}

#[tokio::test(flavor = "multi_thread")]
async fn notes_suggested_in_a_section_move_nothing() {
    let (dir, engine, mine) = full(false).await;
    ok(&engine, "add_items", two()).await;
    let open = suggestions(dir.path());
    assert_eq!(open.keys().collect::<Vec<_>>(), ["aid", "food"]);
    let before = board(dir.path());
    assert_eq!(before.items.len(), mine.len());

    // Claude goes on from there: what comes next is not put on them, and changing one keeps its section.
    let more = json!({ "path": "b", "mode": "suggest", "reason": "Too.", "items": [{ "id": "tea", "text": "Tea", "in": "stalls" }] });
    ok(&engine, "add_items", more).await;
    let better = json!({ "path": "b", "items": [{ "id": "aid", "text": "First aid tent" }] });
    ok(&engine, "update_items", better).await;
    let open = suggestions(dir.path());
    assert_eq!(open.len(), 3);

    // Only one is taken, and it is in the section, which grew for it. Nothing else moved.
    for (item, accept) in [("food", false), ("tea", false), ("aid", true)] {
        let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
        let id = read["suggestions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["item"] == item)
            .unwrap()["id"]
            .clone();
        let args = json!({ "path": "b", "suggestion": id, "accept": accept });
        ok(&engine, "resolve_suggestion", args).await;
    }
    let now = board(dir.path());
    assert_eq!(now.sections().get("aid"), Some(&"stalls"));
    assert!(rect(&now, "stalls").holds(&rect(&now, "aid")));
    for id in ["plants", "mugs", "mine"] {
        assert_eq!(now.items[id], before.items[id]);
    }
    check_tidy(&now);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_low_section_grows_around_a_note_that_was_suggested() {
    let (dir, engine) = empty().await;
    let items = json!([section("low", 3000, 0, 640, 280),
        { "id": "gate", "type": "shape", "text": "Gate", "x": 3040, "y": 80, "width": 560, "height": 100 },
        section("under", 3000, 330, 640, 280)]);
    ok(&engine, "add_items", json!({ "path": "b", "mode": "direct", "items": items })).await;
    let add = json!({ "path": "b", "mode": "suggest", "reason": "The bus.",
        "items": [{ "id": "bus", "text": "Parking", "in": "low" }] });
    ok(&engine, "add_items", add).await;
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let id = read["suggestions"][0]["id"].clone();
    ok(&engine, "resolve_suggestion", json!({ "path": "b", "suggestion": id, "accept": true }))
        .await;
    let now = board(dir.path());
    // As much is left below it as beside it.
    assert!(rect(&now, "low").holds(&rect(&now, "bus").grown(40.0)), "{:?}", rect(&now, "low"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_note_suggested_in_a_section_with_no_room_goes_clear_of_everything() {
    // Neither below, where another section is, nor beside, where a note is.
    let (dir, engine, _) = full(true).await;
    let answer = ok(&engine, "add_items", two()).await;
    assert_eq!(answer["below_their_section"], json!(["food", "aid"]));
    let open = suggestions(dir.path());
    assert_eq!(open.keys().collect::<Vec<_>>(), ["aid", "food"]);
    let mut with = board(dir.path());
    for s in open.values() {
        let item: design_model::Item = serde_json::from_value(s["after"].clone()).unwrap();
        with.items.insert(item.id.clone(), item);
    }
    check_tidy(&with);
    // Not in the section below either.
    let sections = with.sections();
    assert!(!sections.contains_key("food") && !sections.contains_key("aid"));

    // One that moves is said to be outside as well.
    person_adds(&engine, &[note("wall", 700, 260, "Wall")]);
    let args = json!({ "path": "b", "mode": "suggest", "reason": "It is a stall.", "items": [{ "id": "mine", "in": "stalls" }] });
    let answer = ok(&engine, "update_items", args).await;
    assert_eq!(answer["below_their_section"], json!(["mine"]));
}

#[tokio::test(flavor = "multi_thread")]
async fn notes_suggested_in_an_empty_section_fill_its_rows() {
    let (dir, engine) = empty().await;
    let wide = json!({ "id": "stalls", "type": "section", "x": 0, "y": 0, "width": 760, "height": 360, "text": "Stalls" });
    let narrow = json!({ "id": "music", "type": "section", "x": 900, "y": 0, "width": 280, "height": 320, "text": "Music" });
    person_adds(&engine, &[wide, narrow]);
    let items = json!([{ "id": "a", "text": "A", "in": "stalls" }, { "id": "b", "text": "B", "in": "stalls" }, { "id": "c", "text": "C", "in": "music" }]);
    let args = json!({ "path": "b", "mode": "suggest", "reason": "To begin.", "items": items });
    ok(&engine, "add_items", args).await;
    let open = suggestions(dir.path());
    let at = |id: &str| (open[id]["after"]["x"].as_f64(), open[id]["after"]["y"].as_f64());
    assert_eq!(at("a"), (Some(40.0), Some(80.0)));
    assert_eq!(at("b"), (Some(280.0), Some(80.0)));
    assert_eq!(at("c"), (Some(940.0), Some(80.0)));
    assert!(open.values().all(|s| s.get("section").is_none()));
}

#[tokio::test(flavor = "multi_thread")]
async fn notes_added_to_a_section_go_on_its_rows() {
    let (dir, engine) = empty().await;
    let (a, b) = (note("a", 100, 80, "Blue capes"), note("b", 320, 80, "Tin hats"));
    person_adds(&engine, &[section("home", 0, 0, 900, 320), a, b]);
    let items = json!([{ "id": "c", "text": "Glass beads", "in": "home" }, { "id": "d", "text": "Bells", "in": "home" }, { "id": "e", "text": "Boots", "in": "home" }]);
    ok(&engine, "add_items", json!({ "path": "b", "mode": "direct", "items": items })).await;
    let board = board(dir.path());
    let at = |id: &str| (rect(&board, id).x, rect(&board, id).y);
    assert_eq!(at("c"), (540.0, 80.0));
    assert_eq!(at("d"), (100.0, 300.0));
    assert_eq!(at("e"), (320.0, 300.0));
}

#[tokio::test(flavor = "multi_thread")]
async fn notes_added_to_an_empty_section_lie_the_same_wherever_it_is() {
    let mut found = Vec::new();
    for x in [0, 2000] {
        let (dir, engine) = empty().await;
        person_adds(&engine, &[section("home", x, 0, 760, 360)]);
        let item = |id: &str| json!({ "id": id, "text": id, "in": "home" });
        let items = ["c", "d", "e"].map(item);
        ok(&engine, "add_items", json!({ "path": "b", "mode": "direct", "items": items })).await;
        let board = board(dir.path());
        let at = |id: &str| (rect(&board, id).x - f64::from(x), rect(&board, id).y);
        found.push(["c", "d", "e"].map(at));
    }
    assert_eq!(found[0], found[1]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_section_does_not_grow_for_what_the_person_put_elsewhere() {
    let (dir, engine, _) = full(false).await;
    let args = json!({ "path": "b", "mode": "suggest", "reason": "It is a stall.", "items": [{ "id": "mine", "in": "stalls", "text": "New stall" }] });
    ok(&engine, "update_items", args).await;
    person_adds(&engine, &[note("mine", 2000, 2000, "New idea")]);
    let id =
        ok(&engine, "read_board", json!({ "path": "b" })).await["suggestions"][0]["id"].clone();
    let args = json!({ "path": "b", "suggestion": id, "accept": true });
    ok(&engine, "resolve_suggestion", args).await;
    let now = board(dir.path());
    assert_eq!((now.items["mine"].text.as_str(), now.items["mine"].x), ("New stall", Some(2000.0)));
    assert_eq!(rect(&now, "stalls").height, 320.0);
}

#[tokio::test(flavor = "multi_thread")]
async fn new_words_and_moves_that_are_suggested_make_no_room_for_themselves() {
    let (dir, engine, _) = full(false).await;
    set_mode(&engine, "suggest");
    let long = "Plants, seeds and pots from the allotment. ".repeat(12);
    let args = json!({ "path": "b", "reason": "Say which.", "items": [
        { "id": "plants", "text": long }, { "id": "mine", "in": "stalls" } ] });
    ok(&engine, "update_items", args).await;
    let open = suggestions(dir.path());
    assert_eq!(open.keys().collect::<Vec<_>>(), ["mine", "plants"]);
    assert_eq!(open["mine"]["section"]["id"], "stalls");
}

#[tokio::test(flavor = "multi_thread")]
async fn words_can_have_a_size_and_be_bold() {
    let (dir, engine) = empty().await;
    let items = json!([
        { "id": "title", "type": "text", "text": "Spring plan", "fontSize": 48, "bold": true },
        { "id": "word", "type": "text", "text": "Announcements", "fontSize": 64 },
        { "id": "a", "text": "A note with some words in it", "fontSize": 64 } ]);
    ok(&engine, "add_items", json!({ "path": "b", "items": items })).await;
    let now = board(dir.path());
    assert_eq!((now.items["title"].font_size, now.items["title"].bold), (Some(48.0), true));
    // One word is on one line.
    assert!(rect(&now, "word").width > 450.0 && rect(&now, "word").height < 100.0);
    assert!(rect(&now, "a").height > 200.0);
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await.to_string();
    assert!(read.contains("fontSize"), "{read}");

    let plain = json!([{ "id": "title", "fontSize": null, "bold": false }]);
    ok(&engine, "update_items", json!({ "path": "b", "items": plain })).await;
    let now = board(dir.path());
    assert_eq!((now.items["title"].font_size, now.items["title"].bold), (None, false));
    let some = json!([{ "id": "a", "boldWords": [{ "words": "note" }, { "words": "gone" }] }]);
    ok(&engine, "update_items", json!({ "path": "b", "items": some.clone() })).await;
    let now = board(dir.path());
    assert_eq!(now.items["a"].bold_in(), vec![2..6]);
    for change in [json!({ "id": "a", "bold": true }), some[0].clone()] {
        ok(&engine, "update_items", json!({ "path": "b", "items": [change] })).await;
    }
    assert_eq!(board(dir.path()).items["a"].bold_in(), vec![2..6]);
    let words = json!({ "path": "b", "items": [{ "id": "a", "boldWords": ["note"] }] });
    assert!(refused(&engine, "update_items", words).await.contains("`boldWords`"));
    let huge = json!({ "path": "b", "items": [{ "id": "a", "fontSize": 4000 }] });
    assert!(refused(&engine, "update_items", huge).await.contains("between 8 and 512"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_section_grows_for_words_that_are_accepted_and_over_nothing() {
    let (dir, engine, _) = full(false).await;
    let long = "Plants, seeds and pots from the allotment. ".repeat(12);
    let args = json!({ "path": "b", "mode": "suggest", "reason": "Say which.", "items": [{ "id": "plants", "text": long }] });
    ok(&engine, "update_items", args).await;
    let open = suggestions(dir.path());
    let id = open["plants"]["section"]["id"].clone();
    assert_eq!((open.len(), id), (1, json!("stalls")));
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let args = json!({ "path": "b", "suggestion": read["suggestions"][0]["id"], "accept": true });
    ok(&engine, "resolve_suggestion", args).await;
    let now = board(dir.path());
    assert!(rect(&now, "stalls").holds(&rect(&now, "plants")));

    // What a person puts below meanwhile does not end up in it.
    let args = json!({ "path": "b", "mode": "suggest", "reason": "Nobody has it.", "items": [
        { "id": "food", "text": "Food", "in": "stalls" }, { "id": "aid", "text": "Aid", "in": "stalls" } ] });
    ok(&engine, "add_items", args).await;
    let was = rect(&now, "stalls");
    let needs = suggestions(dir.path()).values().any(|s| s.get("section").is_some());
    person_adds(&engine, &[note("late", 40, was.bottom() as i32 + 10, "Late")]);
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    for s in read["suggestions"].as_array().unwrap() {
        let args = json!({ "path": "b", "suggestion": s["id"], "accept": true });
        ok(&engine, "resolve_suggestion", args).await;
    }
    let now = board(dir.path());
    assert!(needs);
    assert!(!now.sections().contains_key("late"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_section_grows_down_for_a_note_beside_its_edge() {
    let (dir, engine) = empty().await;
    let stalls = json!({ "id": "stalls", "type": "section", "x": 0, "y": 0, "width": 520, "height": 320, "text": "Stalls" });
    person_adds(&engine, &[stalls, note("plants", 10, 80, "Plants")]);
    let long = "Plants, seeds and pots from the allotment. ".repeat(12);
    let args = json!({ "path": "b", "mode": "suggest", "reason": "Say which.", "items": [{ "id": "plants", "text": long }] });
    ok(&engine, "update_items", args).await;
    let read = ok(&engine, "read_board", json!({ "path": "b" })).await;
    let args = json!({ "path": "b", "suggestion": read["suggestions"][0]["id"], "accept": true });
    ok(&engine, "resolve_suggestion", args).await;
    let now = board(dir.path());
    assert_eq!((rect(&now, "stalls").x, rect(&now, "stalls").y), (0.0, 0.0));
    assert!(rect(&now, "stalls").holds(&rect(&now, "plants")));
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_person_locked_stays_as_it_is() {
    let (dir, engine) = empty().await;
    let mut held = note("held", 0, 0, "Ours");
    held["locked"] = json!(true);
    person_adds(&engine, &[held, note("free", 20, 20, "")]);
    let change = json!({ "path": "b", "items": [{ "id": "held", "text": "Mine" }] });
    assert!(refused(&engine, "update_items", change).await.contains("unlock it"));
    let gone = json!({ "path": "b", "remove": ["held"] });
    assert!(refused(&engine, "update_items", gone).await.contains("unlock it"));
    let group = json!({ "path": "b", "items": [{ "id": "free", "group": "pair" }] });
    ok(&engine, "update_items", group).await;
    assert_eq!(board(dir.path()).items["free"].group.as_deref(), Some("pair"));
    let was = board(dir.path()).items["held"].clone();
    let grid = json!({ "path": "b", "as": "grid", "columns": 1 });
    let done = ok(&engine, "arrange", grid).await;
    let now = board(dir.path());
    assert_eq!(now.items["held"], was);
    assert!(done.get("locked").is_none_or(|ids| *ids == json!(["held"])), "{done}");
}
