//! What Claude changed directly, taken back one request at a time.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact};
use serde_json::{Value, json};
use support::{direct_design, engine, ok, post, send};

async fn step(engine: &Arc<Engine>, doc: &str, again: bool) -> Value {
    post(engine, "claude", json!({ "doc": doc, "again": again })).await.1["done"].clone()
}

/// The person asks Claude for something else, as the hook notes it.
fn asks(root: &Path) {
    std::thread::sleep(std::time::Duration::from_millis(20));
    // The engine makes this folder as it starts, which these tests leave out.
    std::fs::create_dir_all(root.join(".design-canvas")).unwrap();
    std::fs::write(root.join(".design-canvas/asked"), "again").unwrap();
}

fn names(engine: &Arc<Engine>) -> Vec<String> {
    let live = engine.docs.get("design:d").unwrap();
    let map = live.doc().get_or_insert_map("artboards");
    let mut names: Vec<_> = map.keys(&live.doc().transact()).map(String::from).collect();
    names.sort();
    names
}

async fn add(engine: &Arc<Engine>, name: &str) {
    ok(engine, "add_artboard", json!({ "path": "d", "artboards": [{ "name": name }] })).await;
}

#[tokio::test]
async fn one_request_goes_and_comes_back_and_the_persons_work_stays() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    assert_eq!(step(&engine, "design:d", false).await, false);
    let before = names(&engine);

    add(&engine, "One").await;
    asks(dir.path());
    // Several tools for one request.
    add(&engine, "Two").await;
    add(&engine, "Three").await;
    let live = engine.docs.get("design:d").unwrap();
    let theirs = r#"{"text":"Mine","x":0,"y":0}"#;
    live.doc().get_or_insert_map("notes").insert(&mut live.doc().transact_mut(), "mine", theirs);

    let with = |more: &[&str]| {
        let mut all = before.clone();
        all.extend(more.iter().map(ToString::to_string));
        all.sort();
        all
    };
    assert_eq!(step(&engine, "design:d", false).await, true);
    assert_eq!(names(&engine), with(&["one"]));
    assert_eq!(step(&engine, "design:d", true).await, true);
    assert_eq!(names(&engine), with(&["one", "three", "two"]));
    assert_eq!(step(&engine, "design:d", false).await, true);
    assert_eq!(step(&engine, "design:d", false).await, true);
    assert_eq!(names(&engine), before);
    assert_eq!(step(&engine, "design:d", false).await, false);
    let notes = live.doc().get_or_insert_map("notes");
    assert!(notes.contains_key(&live.doc().transact(), "mine"));
}

#[tokio::test]
async fn a_board_has_it_too() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let note = json!({ "path": "b", "items": [{ "type": "note", "text": "Hello" }] });
    ok(&engine, "add_items", note).await;
    let live = engine.docs.get("board:b").unwrap();
    let items = live.doc().get_or_insert_map("items");
    assert_eq!(items.len(&live.doc().transact()), 1);
    assert_eq!(step(&engine, "board:b", false).await, true);
    assert_eq!(items.len(&live.doc().transact()), 0);
}

#[tokio::test]
async fn an_artboard_that_the_person_moved_goes_and_comes_back_whole() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let before = names(&engine);
    add(&engine, "One").await;
    let live = engine.docs.get("design:d").unwrap();
    let artboards = live.doc().get_or_insert_map("artboards");
    let text =
        artboards.get(&live.doc().transact(), "one").unwrap().to_string(&live.doc().transact());
    let mut moved: Value = serde_json::from_str(&text).unwrap();
    moved["x"] = json!(4321);
    artboards.insert(&mut live.doc().transact_mut(), "one", moved.to_string());

    assert_eq!(step(&engine, "design:d", false).await, true);
    assert_eq!(names(&engine), before);
    assert_eq!(step(&engine, "design:d", true).await, true);
    let back = artboards.get(&live.doc().transact(), "one").unwrap();
    assert!(back.to_string(&live.doc().transact()).contains("4321"));
    let sources = live.doc().get_or_insert_map("sources");
    assert!(sources.contains_key(&live.doc().transact(), "one"));
}

#[tokio::test]
async fn a_request_that_left_nothing_does_not_take_the_one_before() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let note = |text: &str| json!({ "path": "b", "items": [{ "type": "note", "text": text }] });
    ok(&engine, "add_items", note("One")).await;
    let live = engine.docs.get("board:b").unwrap();
    let items = live.doc().get_or_insert_map("items");
    let ids = || items.keys(&live.doc().transact()).map(String::from).collect::<Vec<_>>();
    let one = ids();
    asks(dir.path());
    ok(&engine, "add_items", note("Two")).await;
    let two = ids().into_iter().find(|id| !one.contains(id)).unwrap();
    items.remove(&mut live.doc().transact_mut(), &two);

    assert_eq!(step(&engine, "board:b", false).await, false);
    assert_eq!(ids(), one);
    assert_eq!(step(&engine, "board:b", false).await, true);
    assert!(ids().is_empty());
}

#[tokio::test]
async fn what_was_only_suggested_goes_before_what_was_made() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let before = names(&engine);
    // One request makes an artboard and then suggests another.
    add(&engine, "One").await;
    let with_one = names(&engine);
    let suggest = json!({
        "path": "d", "mode": "suggest", "reason": "One more.", "artboards": [{ "name": "Two" }]
    });
    ok(&engine, "add_artboard", suggest).await;
    let live = engine.docs.get("design:d").unwrap();
    let suggestions = live.doc().get_or_insert_map("suggestions");
    let open = || suggestions.len(&live.doc().transact());
    assert_eq!(open(), 1);

    let back = |again: bool| post(&engine, "claude", json!({ "doc": "design:d", "again": again }));
    let step = back(false).await.1;
    assert_eq!((&step["done"], &step["went"]["suggestions"]), (&json!(true), &json!(1)));
    assert_eq!((names(&engine), open()), (with_one.clone(), 0));
    let step = back(false).await.1;
    assert_eq!((&step["done"], &step["went"]["artboards"]), (&json!(true), &json!(1)));
    assert_eq!(names(&engine), before);
    let step = back(true).await.1;
    assert_eq!((&step["done"], &step["came"]["artboards"]), (&json!(true), &json!(1)));
    assert_eq!(names(&engine), with_one);
}

#[tokio::test]
async fn the_page_can_tell_how_long_ago_the_last_change_was() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let steps = || async {
        let (_, _, body) = send(&engine, "GET /api/design/claude?doc=design:d", None).await;
        serde_json::from_str::<Value>(&body).unwrap()
    };
    assert_eq!(steps().await, json!({ "undo": false, "redo": false, "ago": null }));
    add(&engine, "One").await;
    std::thread::sleep(std::time::Duration::from_millis(60));
    let now = steps().await;
    assert_eq!(now["undo"], true);
    assert!((60..30_000).contains(&now["ago"].as_u64().unwrap()), "{now}");
}

#[tokio::test]
async fn a_change_keeps_its_time_when_a_newer_one_left_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    add(&engine, "One").await;
    let suggest = json!({
        "path": "d", "mode": "suggest", "reason": "One more.", "artboards": [{ "name": "Two" }]
    });
    ok(&engine, "add_artboard", suggest).await;
    // The person rejects it.
    let live = engine.docs.get("design:d").unwrap();
    live.doc().get_or_insert_map("suggestions").clear(&mut live.doc().transact_mut());
    let answer = post(&engine, "claude", json!({ "doc": "design:d" })).await.1;
    assert_eq!(answer, json!({ "done": false, "spent": true, "kept": 0 }));
    let (_, _, body) = send(&engine, "GET /api/design/claude?doc=design:d", None).await;
    let now: Value = serde_json::from_str(&body).unwrap();
    assert!(now["ago"].as_u64().unwrap() < 60_000, "{now}");
}

/// The code of an artboard, or what the person makes of it.
fn code(engine: &Arc<Engine>, id: &str, to: Option<&str>) -> String {
    let live = engine.docs.get("design:d").unwrap();
    let mut txn = live.doc().transact_mut();
    if let Some(to) = to {
        design_canvas::live::set_source(&mut txn, id, to);
    }
    design_canvas::live::source(&txn, id).unwrap_or_default()
}

fn page(title: &str, level: u8, below: &str) -> String {
    format!(
        "export default function One() {{\n  return (\n    <main>\n      <h1 tabIndex={{{level}}}>{title}</h1>\n      <p>{below}</p>\n    </main>\n  );\n}}\n"
    )
}

#[tokio::test]
async fn what_is_as_it_was_is_said_by_name() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let board = json!({ "name": "One", "source": page("Team offsite", 1, "Below") });
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": [board] })).await;
    let undo =
        || async { post(&engine, "claude", json!({ "doc": "design:d" })).await.1["back"].clone() };
    let edit = |find: &str, to: &str| json!({ "path": "d", "artboard": "one", "find": find, "replace": to });

    asks(dir.path());
    ok(&engine, "propose_edit", edit("Team offsite", "Staff picnic")).await;
    assert_eq!(undo().await, json!(["“One” says “Team offsite” again."]));
    asks(dir.path());
    let slider =
        json!({ "type": "slider", "label": "Space here", "value": 24, "min": 8, "max": 48 });
    let main = json!([{ "element": "One/main", "style": "gap" }]);
    let slider =
        json!({ "path": "d", "artboard": "one", "name": "gap", "tweak": slider, "uses": main });
    ok(&engine, "add_tweak", slider).await;
    assert_eq!(undo().await, json!(["“One” has its old tweaks back."]));
    asks(dir.path());
    let other = json!({ "path": "d", "artboard": "one", "name": "Card", "height": 1234 });
    ok(&engine, "update_artboard", other).await;
    assert_eq!(
        undo().await,
        json!(["“Card” is called “One” again.", "“One” has its old size back."])
    );

    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let note = json!({ "path": "b", "items": [{ "id": "n", "type": "note", "text": "Hello" }] });
    ok(&engine, "add_items", note).await;
    asks(dir.path());
    let blue = json!({ "path": "b", "items": [{ "id": "n", "color": "blue" }] });
    ok(&engine, "update_items", blue).await;
    let answer = post(&engine, "claude", json!({ "doc": "board:b" })).await.1;
    assert_eq!(answer["back"], json!(["“Hello” is as it was."]), "{answer}");
}

#[tokio::test]
async fn words_that_the_person_changed_since_are_never_mixed_with_the_ones_before() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let board = json!({ "name": "One", "source": page("Team offsite", 1, "Below") });
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": [board] })).await;
    asks(dir.path());
    let edit = json!({ "path": "d", "artboard": "one", "find": "Team offsite", "replace": "Staff picnic" });
    ok(&engine, "propose_edit", edit).await;
    let undo = || async { post(&engine, "claude", json!({ "doc": "design:d" })).await.1 };
    let redo =
        || async { post(&engine, "claude", json!({ "doc": "design:d", "again": true })).await.1 };

    // Something else on the same line and the one below is no part of it.
    code(&engine, "one", Some(&page("Staff picnic", 2, "Under")));
    assert_eq!(undo().await["done"], true);
    assert_eq!(code(&engine, "one", None), page("Team offsite", 2, "Under"));
    assert_eq!(redo().await["done"], true);
    assert_eq!(code(&engine, "one", None), page("Staff picnic", 2, "Under"));

    // The same words are the person's now.
    code(&engine, "one", Some(&page("Summer party", 2, "Under")));
    let answer = undo().await;
    assert_eq!((&answer["done"], &answer["kept"]), (&json!(false), &json!(1)), "{answer}");
    assert_eq!(code(&engine, "one", None), page("Summer party", 2, "Under"));
    // So the one before is next, and that artboard has the person's words in it too.
    let answer = undo().await;
    assert_eq!((&answer["done"], &answer["kept"]), (&json!(false), &json!(1)), "{answer}");
    assert_eq!(names(&engine), ["one"]);
    assert_eq!(undo().await, json!({ "done": false, "spent": false, "kept": 0 }));
    // Once the person takes their words back, both can go.
    code(&engine, "one", Some(&page("Staff picnic", 1, "Below")));
    assert_eq!(undo().await["done"], true);
    assert_eq!(code(&engine, "one", None), page("Team offsite", 1, "Below"));
    assert_eq!(undo().await["went"]["artboards"], 1);
    assert_eq!(names(&engine), [""; 0]);
}

#[tokio::test]
async fn an_item_goes_back_field_by_field_and_the_rest_of_the_request_with_it() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let note = |id: &str| json!({ "id": id, "type": "note", "text": id });
    ok(&engine, "add_items", json!({ "path": "b", "items": [note("one"), note("two")] })).await;
    asks(dir.path());
    let items = json!([{ "id": "one", "text": "Uno" }, { "id": "two", "text": "Due" }]);
    ok(&engine, "update_items", json!({ "path": "b", "mode": "direct", "items": items })).await;
    let live = engine.docs.get("board:b").unwrap();
    let map = live.doc().get_or_insert_map("items");
    let item = |id: &str| -> Value {
        let txn = live.doc().transact();
        serde_json::from_str(&map.get(&txn, id).unwrap().to_string(&txn)).unwrap()
    };
    // The person moves one and rewords the other.
    for (id, key, value) in [("one", "x", json!(4321)), ("two", "text", json!("Mine"))] {
        let mut changed = item(id);
        changed[key] = value;
        map.insert(&mut live.doc().transact_mut(), id, changed.to_string());
    }
    let answer = post(&engine, "claude", json!({ "doc": "board:b" })).await.1;
    assert_eq!((&answer["done"], &answer["kept"]), (&json!(true), &json!(1)), "{answer}");
    assert_eq!((&item("one")["text"], &item("one")["x"]), (&json!("one"), &json!(4321)));
    assert_eq!(item("two")["text"], "Mine");
}
