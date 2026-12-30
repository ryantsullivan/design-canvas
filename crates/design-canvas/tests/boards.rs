//! Boards as live documents: their files, and the tools they share with designs.

mod support;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::boards::live::ITEMS;
use design_canvas::live;
use serde_json::{Value, json};
use support::{call, engine, ok};

const HEAD: &str = r#"{"type":"board","version":1,"title":"Plan","later":7}"#;

/// The board `b` with a section, two notes in it, an arrow between them and a note outside.
fn write_board(root: &Path) {
    let items = [
        r#"{"id":"ideas","type":"section","x":0,"y":0,"width":700,"height":400,"text":"Ideas"}"#,
        r#"{"id":"one","type":"note","x":40,"y":80,"width":200,"height":200,"text":"Send a map","owner":"Dana"}"#,
        r#"{"id":"two","type":"note","x":400,"y":80,"width":200,"height":200,"text":"Call first"}"#,
        r#"{"id":"link","type":"arrow","from":{"item":"one"},"to":{"item":"two"}}"#,
        r#"{"id":"out","type":"note","x":900,"y":0,"width":200,"height":200,"text":"Later"}"#,
    ];
    std::fs::create_dir_all(root.join("b")).unwrap();
    std::fs::write(root.join("b/board.jsonl"), format!("{HEAD}\n{}\n", items.join("\n"))).unwrap();
}

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    write_board(dir.path());
    let engine = engine(dir.path());
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    (dir, engine)
}

/// What the page does when a person changes an item.
fn page_sets(engine: &Arc<Engine>, item: &Value) {
    let live = engine.docs.get("board:b").unwrap();
    let mut txn = live.doc().transact_mut();
    let items = txn.get_or_insert_map(ITEMS);
    items.insert(&mut txn, item["id"].as_str().unwrap(), item.to_string());
}

fn page_comments(engine: &Arc<Engine>, anchor: Value) {
    let live = engine.docs.get("board:b").unwrap();
    let mut txn = live.doc().transact_mut();
    let entry = json!({ "anchor": anchor, "status": "open" }).to_string();
    txn.get_or_insert_map(live::THREADS).insert(&mut txn, "t-1", entry);
    let comment = json!({ "author": { "kind": "person", "name": "Dana" }, "body": "Sort these",
        "toClaude": true, "createdAt": "2026-01-02T09:00:00.000Z" });
    txn.get_or_insert_map(live::COMMENTS).insert(&mut txn, "t-1/a", comment.to_string());
}

fn lines(root: &Path) -> Vec<Value> {
    let text = std::fs::read_to_string(root.join("b/board.jsonl")).unwrap();
    text.lines().map(|line| serde_json::from_str(line).unwrap()).collect()
}

fn line(root: &Path, id: &str) -> Value {
    lines(root).into_iter().find(|line| line["id"] == id).unwrap_or_default()
}

fn ids(items: &Value) -> Vec<&str> {
    items.as_array().unwrap().iter().map(|i| i["id"].as_str().unwrap()).collect()
}

async fn wait_for(what: &str, mut check: impl FnMut() -> bool) {
    for _ in 0..100 {
        if check() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("timed out: {what}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_board_is_made_once_and_has_a_link() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    let made = ok(&engine, "open_board", json!({ "path": "boards/team-plan" })).await;
    assert_eq!((&made["title"], &made["created"]), (&json!("Team plan"), &json!(true)));
    assert!(made["link"].as_str().unwrap().contains("doc=board%3Aboards/team-plan"), "{made}");
    let file = dir.path().join("boards/team-plan/board.jsonl");
    assert!(file.is_file());
    let again = ok(&engine, "open_board", json!({ "path": "boards/team-plan/board.jsonl" })).await;
    assert_eq!((&again["path"], &again["created"]), (&json!("boards/team-plan"), &json!(false)));

    std::fs::remove_file(&file).unwrap();
    ok(&engine, "open_board", json!({ "path": "boards/team-plan" })).await;
    assert!(file.is_file(), "an open board whose file went is put back");

    let outside = call(&engine, "open_board", json!({ "path": "../away" })).await;
    assert_eq!(outside["isError"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_folder_is_a_design_or_a_board() {
    let (dir, engine) = project().await;
    support::direct_design(dir.path());
    for (tool, path, says) in [
        ("open_design", "b", "is a board"),
        ("open_board", "d", "is a design"),
        ("read_board", "d", "There is no board"),
        ("read_design", "b", "is a board"),
    ] {
        let refused = call(&engine, tool, json!({ "path": path })).await;
        let text = refused["content"][0]["text"].as_str().unwrap();
        assert!(refused["isError"] == true && text.contains(says), "{tool}: {text}");
    }
    let list = ok(&engine, "list_designs", json!({})).await;
    assert_eq!(list["designs"][0]["path"], "d");
    assert_eq!(list["boards"], json!([{ "path": "b", "title": "Plan", "items": 5 }]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_design_that_comes_to_an_open_board_takes_the_folder() {
    let (dir, engine) = project().await;
    let canvas = r#"{"version":1,"title":"D","artboards":[]}"#;
    std::fs::write(dir.path().join("b/canvas.json"), canvas).unwrap();
    assert_eq!(ok(&engine, "open_design", json!({ "path": "b" })).await["title"], "D");
    assert_eq!(call(&engine, "read_board", json!({ "path": "b" })).await["isError"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_design_under_a_board_is_listed_too() {
    let (dir, engine) = project().await;
    support::direct_design(&dir.path().join("b"));
    let list = ok(&engine, "list_designs", json!({})).await;
    let paths = (&list["boards"][0]["path"], &list["designs"][0]["path"]);
    assert_eq!(paths, (&json!("b"), &json!("b/d")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_board_is_read_whole_by_section_and_by_area() {
    let (_dir, engine) = project().await;
    let whole = ok(&engine, "read_board", json!({ "path": "b" })).await;
    assert_eq!(ids(&whole["items"]), ["ideas", "link", "one", "out", "two"]);
    assert_eq!(whole["items"][2]["in"], "ideas");
    let section = ok(&engine, "read_board", json!({ "path": "b", "section": "ideas" })).await;
    assert_eq!(ids(&section["items"]), ["ideas", "link", "one", "two"]);
    let area = json!({ "x": 0, "y": 40, "width": 300, "height": 300 });
    let area = ok(&engine, "read_board", json!({ "path": "b", "area": area })).await;
    assert_eq!(ids(&area["items"]), ["link", "one"], "with the arrow that leads there");
    let gone = call(&engine, "read_board", json!({ "path": "b", "section": "one" })).await;
    assert_eq!(gone["isError"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_large_board_is_read_in_parts() {
    let dir = tempfile::tempdir().unwrap();
    write_board(dir.path());
    let file = dir.path().join("b/board.jsonl");
    let mut text = std::fs::read_to_string(&file).unwrap();
    for n in 0..600 {
        let (x, y) = (2000 + n % 30 * 240, n / 30 * 240);
        text += &format!("{}\n", json!({ "id": format!("n{n}"), "type": "note", "x": x, "y": y }));
    }
    std::fs::write(&file, text).unwrap();
    let engine = engine(dir.path());
    let outline = ok(&engine, "open_board", json!({ "path": "b" })).await;
    assert_eq!(outline["count"], 605);
    assert_eq!(ids(&outline["sections"]), ["ideas"]);
    assert_eq!(outline["sections"][0]["holds"], 2);
    assert_eq!(outline["items"].as_array().unwrap().len(), 400);
    assert_eq!(outline["more"], 201, "600 notes and the one outside");
}

#[tokio::test(flavor = "multi_thread")]
async fn page_changes_are_saved_and_what_is_unknown_is_kept() {
    let (dir, engine) = project().await;
    let mut one = line(dir.path(), "one");
    one["x"] = json!(50);
    page_sets(&engine, &one);
    engine.docs.flush("board:b").await.unwrap();
    assert_eq!(line(dir.path(), "one")["x"], 50);
    let head = &lines(dir.path())[0];
    assert_eq!((&head["type"], &head["later"]), (&json!("board"), &json!(7)));
    assert_eq!(lines(dir.path()).len(), 6);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_on_disk_meets_one_on_the_page() {
    let (dir, engine) = project().await;
    let file = dir.path().join("b/board.jsonl");
    let (mut one, text) = (line(dir.path(), "one"), std::fs::read_to_string(&file).unwrap());
    one["x"] = json!(60);
    page_sets(&engine, &one);
    // Another program changes the words of the same note, and takes one away.
    let text = text.replace("Send a map", "Send two maps");
    let kept: Vec<&str> = text.lines().filter(|line| !line.contains(r#""id":"out""#)).collect();
    std::fs::write(&file, kept.join("\n")).unwrap();
    wait_for("both changes in the file", || {
        let one = line(dir.path(), "one");
        one["x"] == 60 && one["text"] == "Send two maps"
    })
    .await;
    assert_eq!(line(dir.path(), "out"), Value::Null);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_that_cannot_be_read_is_left_alone() {
    let (dir, engine) = project().await;
    let file = dir.path().join("b/board.jsonl");
    std::fs::write(&file, "<<<<<<< ours\n").unwrap();
    let mut one =
        json!({ "id": "one", "type": "note", "x": 1, "y": 2, "width": 200, "height": 200 });
    page_sets(&engine, &one);
    assert!(engine.docs.flush("board:b").await.is_err());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "<<<<<<< ours\n");
    let outline = ok(&engine, "read_board", json!({ "path": "b" })).await;
    assert!(outline["problems"][0].as_str().unwrap().contains("board.jsonl"), "{outline}");

    // Once it can be read again, the page's change is saved.
    write_board(dir.path());
    one["text"] = json!("Kept");
    page_sets(&engine, &one);
    wait_for("the page's change in the file", || line(dir.path(), "one")["text"] == "Kept").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_area_comment_reaches_claude_with_its_items_and_is_answered() {
    let (dir, engine) = project().await;
    page_comments(&engine, json!({ "area": { "x": 0, "y": 0, "width": 650, "height": 390 } }));
    let got = ok(&engine, "await_requests", json!({ "path": "b", "timeout_sec": 5 })).await;
    let request = &got["requests"][0];
    assert_eq!((&request["path"], &request["area"]["width"]), (&json!("b"), &json!(650)));
    assert_eq!(ids(&request["items"]), ["link", "one", "two"], "not the section around them");

    let args = json!({ "path": "b", "thread": "t-1", "body": "Sorted." });
    ok(&engine, "reply", args).await;
    let thread = std::fs::read(dir.path().join("b/comments/t-1.json")).unwrap();
    let thread: Value = serde_json::from_slice(&thread).unwrap();
    assert_eq!(thread["comments"][1]["body"], "Sorted.");
    assert_eq!(ok(&engine, "get_feedback", json!({})).await["requests"], json!([]));
    ok(&engine, "resolve", json!({ "path": "b", "thread": "t-1" })).await;
    assert_eq!(ok(&engine, "read_board", json!({ "path": "b" })).await["comments"]["open"], 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_comment_on_a_board_nobody_has_open_is_found() {
    let dir = tempfile::tempdir().unwrap();
    write_board(dir.path());
    std::fs::create_dir_all(dir.path().join("b/comments")).unwrap();
    let thread = json!({ "version": 1, "anchor": { "elements": ["two"] }, "status": "open",
        "comments": [{ "id": "a", "author": { "kind": "person", "name": "Dana" },
            "body": "Shorter", "toClaude": true, "createdAt": "2026-01-02T09:00:00Z" }] });
    std::fs::write(dir.path().join("b/comments/t-9.json"), thread.to_string()).unwrap();
    let engine = engine(dir.path());
    let got = ok(&engine, "get_feedback", json!({})).await;
    assert_eq!(ids(&got["requests"][0]["items"]), ["two"], "{got}");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_selection_and_the_search_know_boards() {
    let (_dir, engine) = project().await;
    let live = engine.docs.get("board:b").unwrap();
    let state = json!({ "selection": { "items": ["two", "gone"], "at": 5 } });
    live.awareness().set_local_state(state).unwrap();
    for args in [json!({}), json!({ "path": "b" })] {
        let selection = &ok(&engine, "get_selection", args).await["selection"];
        assert_eq!(selection["path"], "b");
        assert_eq!(ids(&selection["items"]), ["two"]);
        assert_eq!(selection["items"][0]["text"], "Call first");
    }
    let found = ok(&engine, "search_designs", json!({ "query": "dana" })).await;
    assert_eq!(
        found["found"],
        json!([{ "path": "b", "item": "one", "type": "note", "text": "Send a map" }])
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_new_board_starts_from_a_template() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    for template in ["blank", "retro", "brainstorm", "journey-map", "roadmap", "priorities"] {
        let path = format!("boards/our-{template}");
        let args = json!({ "path": path, "template": template });
        let made = ok(&engine, "open_board", args.clone()).await;
        assert_eq!(made["title"], format!("Our {}", template.replace('-', " ")));
        assert_eq!(made["items"].as_array().unwrap().is_empty(), template == "blank");
        assert_eq!(made["problems"], json!([]));
        // Never over what is on a board already.
        let again = call(&engine, "open_board", args).await;
        assert_eq!(again["isError"] == true, template != "blank", "{again}");
    }
    // One that a person made and left empty takes a template too.
    ok(&engine, "open_board", json!({ "path": "boards/theirs", "title": "Spring" })).await;
    let args = json!({ "path": "boards/theirs", "template": "retro" });
    let filled = ok(&engine, "open_board", args).await;
    assert_eq!((&filled["title"], &filled["created"]), (&json!("Spring"), &json!(false)));
    assert_eq!(filled["count"], 18);
    // A note more is as far from the others as they are from each other, and has their color.
    let items = json!([{ "id": "more", "text": "Release each week", "in": "actions" },
        { "id": "odd", "text": "Ask the team", "in": "actions", "color": "yellow" }]);
    ok(&engine, "add_items", json!({ "path": "boards/theirs", "items": items })).await;
    let read = json!({ "path": "boards/theirs", "section": "actions" });
    let read = ok(&engine, "read_board", read).await;
    let note = |id: &str| {
        let items = read["items"].as_array().unwrap();
        let note = items.iter().find(|item| item["id"] == id).unwrap();
        json!([note["x"], note["y"], note["color"]])
    };
    assert_eq!(note("more"), json!([1240, 628, "blue"]));
    assert_eq!(note("odd"), json!([1480, 628, "yellow"]));
    let other = json!({ "path": "boards/x", "template": "poem" });
    let refused = call(&engine, "open_board", other).await;
    assert!(refused["content"][0]["text"].as_str().unwrap().contains("`journey-map`"));
    assert!(!dir.path().join("boards/x").exists());
}
