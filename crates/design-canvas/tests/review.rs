//! The review state of a design and its decision log: in `review.json`, in the live design, and what
//! Claude may do once a design is in review.

mod support;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::live;
use serde_json::{Value, json};
use support::{call, ok};

const CODE: &str = "export default function Inbox() {\n  return <h1>Approvals</h1>;\n}\n";

async fn started(mode: &str) -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = support::engine(dir.path());
    std::fs::create_dir_all(dir.path().join("d")).unwrap();
    let canvas = json!({ "version": 1, "title": "D", "mode": mode, "artboards": [] });
    std::fs::write(dir.path().join("d/canvas.json"), canvas.to_string()).unwrap();
    let boards = json!([{ "name": "Inbox", "source": CODE }, { "name": "Detail" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    (dir, engine)
}

fn file(root: &Path) -> Option<Value> {
    let bytes = std::fs::read(root.join("d/review.json")).ok()?;
    serde_json::from_slice(&bytes).ok()
}

async fn review(engine: &Arc<Engine>) -> Value {
    ok(engine, "read_design", json!({ "path": "d" })).await["review"].clone()
}

async fn wait_for(what: &str, done: impl Fn() -> bool) {
    for _ in 0..100 {
        if done() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("waited too long for {what}");
}

/// Wait for the end of a save that has written its files. The engine reads them once more at the end,
/// and until it no longer does, a change in between is only noticed at the next save.
async fn saved(engine: &Arc<Engine>) {
    engine.docs.flush("design:d").await.unwrap();
}

/// Set a value as a page does.
fn page_sets(engine: &Arc<Engine>, map: &str, key: &str, value: Value) {
    let live = engine.docs.get("design:d").unwrap();
    let mut txn = live.doc().transact_mut();
    txn.get_or_insert_map(map).insert(&mut txn, key, value.to_string());
}

#[tokio::test]
async fn a_state_and_its_decisions_are_kept_in_one_file() {
    let (dir, engine) = started("direct").await;
    assert_eq!(review(&engine).await, json!({ "state": "draft", "decisions": [] }));
    assert_eq!(file(dir.path()), None, "a draft needs no file");

    let set = |args: Value| {
        let mut all = json!({ "path": "d" });
        all.as_object_mut().unwrap().extend(args.as_object().unwrap().clone());
        ok(&engine, "set_review_state", all)
    };
    set(json!({ "state": "in-review" })).await;
    set(json!({ "decision": " Keep the filters. " })).await;
    let out = set(json!({ "state": "approved", "decision": "Ship it." })).await;
    let log = file(dir.path()).unwrap();
    assert_eq!((&log["state"], &log["reviewers"]), (&json!("approved"), &json!([])));
    let said: Vec<_> = (log["decisions"].as_array().unwrap().iter())
        .map(|d| (d["decision"].as_str().unwrap(), d["by"].as_str().unwrap(), d["state"].clone()))
        .collect();
    let expected = [
        ("Sent for review", "AI", json!("in-review")),
        ("Keep the filters.", "AI", Value::Null),
        ("Ship it.", "AI", json!("approved")),
    ];
    assert_eq!(said, expected);
    assert_eq!(out["review"]["decisions"], log["decisions"]);
    let listed = ok(&engine, "list_designs", json!({})).await;
    assert_eq!(listed["designs"][0]["review"], "approved");

    // Nothing new is no entry.
    let out = set(json!({ "state": "approved" })).await;
    assert!(out["note"].as_str().unwrap().contains("already"));
    assert_eq!(file(dir.path()).unwrap(), log);
    // A draft keeps its log.
    set(json!({ "state": "draft" })).await;
    assert_eq!(file(dir.path()).unwrap()["decisions"].as_array().unwrap().len(), 4);

    for wrong in [json!({}), json!({ "state": "done" }), json!({ "decision": " " })] {
        let mut args = wrong.clone();
        args["path"] = json!("d");
        assert_eq!(call(&engine, "set_review_state", args).await["isError"], true, "{wrong}");
    }
}

#[tokio::test]
async fn what_the_page_and_the_files_say_meet() {
    let (dir, engine) = started("auto").await;
    let when = "2026-12-22T14:00:00.000Z";
    let said =
        json!({ "date": when, "decision": "Sent for review", "by": "Ada", "state": "in-review" });
    page_sets(&engine, live::REVIEW, "state", json!("in-review"));
    page_sets(&engine, live::DECISIONS, when, said.clone());
    wait_for("the file", || file(dir.path()).is_some()).await;
    assert_eq!(file(dir.path()).unwrap()["decisions"], json!([said]));
    saved(&engine).await;

    // A pull brings another person's word, one that has the same time, and a field of its own.
    let theirs = json!({ "date": when, "decision": "Wider margins", "by": "Lin" });
    let whole = json!({ "state": "approved", "reviewers": ["Lin"], "decisions": [said, theirs], "due": "Friday" });
    std::fs::write(dir.path().join("d/review.json"), whole.to_string()).unwrap();
    for _ in 0..100 {
        if review(&engine).await["state"] == "approved" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(review(&engine).await["decisions"], json!([said, theirs]));
    let late = json!({ "date": "2026-12-22T15:00:00.000Z", "decision": "Print it", "by": "Ada" });
    page_sets(&engine, live::DECISIONS, "2026-12-22T15:00:00.000Z", late.clone());
    let all = json!([said, theirs, late]);
    wait_for("the last word", || file(dir.path()).unwrap()["decisions"] == all).await;
    assert_eq!(file(dir.path()).unwrap()["due"], "Friday");
    saved(&engine).await;

    // A file that cannot be read is said, and never written over.
    let broken = "<<<<<<< ours";
    std::fs::write(dir.path().join("d/review.json"), broken).unwrap();
    let mut problems = String::new();
    for _ in 0..100 {
        problems = ok(&engine, "read_design", json!({ "path": "d" })).await["problems"].to_string();
        if problems.contains("review.json") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(problems.contains("review.json"), "{problems}");
    assert_eq!(review(&engine).await["state"], "approved", "the last good one stays");
    let args = json!({ "path": "d", "state": "draft" });
    call(&engine, "set_review_state", args).await;
    assert_eq!(std::fs::read_to_string(dir.path().join("d/review.json")).unwrap(), broken);
}

fn live_kit(engine: &Arc<Engine>, id: &str) {
    page_sets(engine, live::CANVAS, "kit", json!(id));
}

#[tokio::test]
async fn a_state_takes_hold_after_a_decision_was_recorded_first() {
    let (dir, engine) = started("auto").await;
    let when = "2026-12-22T14:00:00.000Z";
    let said = json!({ "date": when, "decision": "Keep the filters", "by": "Ada" });
    page_sets(&engine, live::DECISIONS, when, said.clone());
    let set = json!({ "path": "d", "state": "approved" });
    assert_eq!(ok(&engine, "set_review_state", set).await["review"]["state"], "approved");
    assert_eq!(review(&engine).await["state"], "approved");
    assert_eq!(file(dir.path()).unwrap()["state"], "approved");
}

#[tokio::test]
async fn a_file_that_says_nothing_is_no_obstacle_and_a_broken_one_is_no_draft() {
    let (dir, engine) = started("auto").await;
    std::fs::write(dir.path().join("d/review.json"), r#"{"state":"draft"}"#).unwrap();
    ok(&engine, "set_review_state", json!({ "path": "d", "state": "in-review" })).await;
    assert_eq!(file(dir.path()).unwrap()["state"], "in-review");

    // Opened with a file nobody can read, the design is not taken for a draft.
    std::fs::write(dir.path().join("d/review.json"), "<<<<<<< ours").unwrap();
    let engine = support::engine(dir.path());
    let listed = ok(&engine, "list_designs", json!({})).await;
    assert_eq!(listed["designs"][0]["review"], "unreadable");
    let args = json!({ "path": "d", "artboard": "inbox", "name": "X", "mode": "direct" });
    let refused = call(&engine, "update_artboard", args).await;
    assert!(refused.to_string().contains("cannot be read"), "{refused}");
    let mended = json!({ "state": "approved", "reviewers": [], "decisions": [] });
    std::fs::write(dir.path().join("d/review.json"), mended.to_string()).unwrap();
    for _ in 0..100 {
        if review(&engine).await["state"] == "approved" {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the mended file was not read");
}

#[tokio::test]
async fn the_log_does_not_keep_an_approval_that_the_file_overruled() {
    let (dir, engine) = started("auto").await;
    let path = dir.path().join("d/review.json");
    ok(&engine, "set_review_state", json!({ "path": "d", "decision": "Keep the filters" })).await;
    std::fs::write(&path, "<<<<<<< ours").unwrap();
    let when = "2030-01-01T00:00:00.000Z";
    let said = json!({ "date": when, "decision": "Approved", "by": "Ada", "state": "approved" });
    page_sets(&engine, live::REVIEW, "state", json!("approved"));
    page_sets(&engine, live::DECISIONS, when, said);
    let theirs = json!({ "state": "in-review", "decisions": [] });
    std::fs::write(&path, theirs.to_string()).unwrap();
    for _ in 0..100 {
        let now = review(&engine).await;
        if now["state"] == "in-review" {
            assert_eq!(now["decisions"], json!([]), "{now}");
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the file was not read");
}

#[tokio::test]
async fn once_in_review_claude_only_suggests() {
    let (_dir, engine) = started("auto").await;
    let rename = json!({ "path": "d", "artboard": "inbox", "name": "Requests" });
    assert_eq!(ok(&engine, "update_artboard", rename.clone()).await.get("suggestion"), None);
    ok(&engine, "set_review_state", json!({ "path": "d", "state": "in-review" })).await;

    let mut again = rename.clone();
    again["name"] = json!("Waiting");
    again["reason"] = json!("Says what they do");
    assert!(ok(&engine, "update_artboard", again.clone()).await["suggestion"].is_string());
    again["mode"] = json!("direct");
    let refused = call(&engine, "update_artboard", again.clone()).await;
    assert!(refused.to_string().contains("in review"), "{refused}");
    let link = json!({ "path": "d", "links": [{ "from": "inbox", "to": "detail" }] });
    assert_eq!(call(&engine, "link", link.clone()).await["isError"], true);

    // What cannot be a suggestion waits for the person.
    ok(&engine, "save_exploration", json!({ "path": "d", "name": "Calm" })).await;
    let all = json!({ "path": "d", "exploration": "calm" });
    let refused = call(&engine, "bring_back", all).await;
    assert!(refused.to_string().contains("cannot wait as a suggestion"), "{refused}");
    live_kit(&engine, "other");
    let kit = json!({ "path": "d", "kit": "starter" });
    let refused = call(&engine, "use_kit", kit.clone()).await;
    assert!(refused.to_string().contains("in review"), "{refused}");

    ok(&engine, "set_review_state", json!({ "path": "d", "state": "draft" })).await;
    ok(&engine, "link", link).await;
    ok(&engine, "use_kit", kit).await;

    // The person can still have it the other way.
    let (_dir, engine) = started("direct").await;
    ok(&engine, "set_review_state", json!({ "path": "d", "state": "approved" })).await;
    assert_eq!(ok(&engine, "update_artboard", rename).await.get("suggestion"), None);
}
