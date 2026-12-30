//! An open design or board whose main file cannot be read: the page is told that it is not saved, and
//! can save what is open over that file.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{direct_design, engine, ok, post, send};

const CONFLICT: &str = "<<<<<<< ours\n{}\n=======\n{ }\n>>>>>>> theirs\n";

async fn unsaved(engine: &Arc<Engine>, query: &str) -> Value {
    let (status, _, body) = send(engine, &format!("GET /api/design/unsaved?{query}"), None).await;
    assert_eq!(status, 200, "{body}");
    serde_json::from_str(&body).unwrap()
}

/// Damage a file, and wait until the engine has seen it.
async fn damage(engine: &Arc<Engine>, file: &Path, query: &str) -> Value {
    std::fs::write(file, CONFLICT).unwrap();
    for _ in 0..100 {
        let answer = unsaved(engine, query).await;
        if !answer.is_null() {
            return answer;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("the engine did not notice");
}

#[tokio::test]
async fn a_design_says_so_and_is_saved_over_the_damaged_file() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    assert_eq!(unsaved(&engine, "path=d").await, Value::Null);
    // A file that can be read is not saved over.
    assert_eq!(post(&engine, "save-over", json!({ "path": "d" })).await.0, 409);

    let file = dir.path().join("d/canvas.json");
    let add = |name: &str| json!({ "path": "d", "artboards": [{ "name": name }] });
    std::fs::write(&file, CONFLICT).unwrap();
    // The tool may say that it could not save. The canvas has the artboard all the same.
    support::call(&engine, "add_artboard", add("Late")).await;
    let said = damage(&engine, &file, "path=d").await;
    assert!(said["why"].as_str().unwrap().contains("both sides of a git merge"), "{said}");
    assert_eq!((&said["over"], &said["repair"]), (&json!(true), &json!(true)));

    let (status, answer) = post(&engine, "save-over", json!({ "path": "d" })).await;
    assert_eq!(status, 200, "{answer}");
    let kept = answer["kept"].as_str().unwrap();
    assert_eq!(std::fs::read_to_string(dir.path().join(kept)).unwrap(), CONFLICT);
    let saved = std::fs::read_to_string(&file).unwrap();
    assert!(saved.contains("\"Late\""), "{saved}");
    assert_eq!(unsaved(&engine, "path=d").await, Value::Null);
}

#[tokio::test]
async fn a_board_has_it_too() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let note = |text: &str| json!({ "path": "b", "items": [{ "type": "note", "text": text }] });
    ok(&engine, "add_items", note("Early")).await;
    let query = "path=b&board=true";
    let file = dir.path().join("b/board.jsonl");
    damage(&engine, &file, query).await;
    support::call(&engine, "add_items", note("Late")).await;

    let (status, answer) = post(&engine, "save-over", json!({ "path": "b", "board": true })).await;
    assert_eq!(status, 200, "{answer}");
    let saved = std::fs::read_to_string(&file).unwrap();
    assert!(saved.contains("Early") && saved.contains("Late"), "{saved}");
    assert_eq!(unsaved(&engine, query).await, Value::Null);
}

#[tokio::test]
async fn a_file_of_a_newer_version_is_never_written_over() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let file = dir.path().join("d/canvas.json");
    let mut newer: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    newer["version"] = json!(99);
    std::fs::write(&file, newer.to_string()).unwrap();
    support::call(
        &engine,
        "add_artboard",
        json!({ "path": "d", "artboards": [{ "name": "Late" }] }),
    )
    .await;
    let said = unsaved(&engine, "path=d").await;
    assert_eq!((&said["over"], &said["repair"]), (&json!(false), &json!(false)), "{said}");
    assert_eq!(post(&engine, "save-over", json!({ "path": "d" })).await.0, 409);
    assert_eq!(std::fs::read_to_string(&file).unwrap(), newer.to_string());
}

#[tokio::test]
async fn one_whose_files_are_gone_is_written_again_whole() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let add = json!({ "path": "d", "artboards": [{ "name": "Kept" }] });
    ok(&engine, "add_artboard", add).await;
    engine.docs.flush("design:d").await.unwrap();
    std::fs::remove_dir_all(dir.path().join("d")).unwrap();
    let mut said = Value::Null;
    for _ in 0..100 {
        said = unsaved(&engine, "path=d").await;
        if !said.is_null() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert!(said["why"].as_str().unwrap().contains("is gone"), "{said}");
    assert_eq!((&said["over"], &said["repair"]), (&json!(true), &json!(false)));
    let (status, answer) = post(&engine, "save-over", json!({ "path": "d" })).await;
    assert_eq!((status, &answer["kept"]), (200, &Value::Null), "{answer}");
    assert!(dir.path().join("d/canvas.json").is_file());
    assert!(dir.path().join("d/artboards/kept.tsx").is_file());
}

#[tokio::test]
async fn a_request_to_repair_ends_when_it_is_saved_over() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let file = dir.path().join("d/canvas.json");
    damage(&engine, &file, "path=d").await;
    assert_eq!(post(&engine, "repair", json!({ "path": "d" })).await.0, 200);
    assert_eq!(unsaved(&engine, "path=d").await["asked"], true);
    assert_eq!(post(&engine, "save-over", json!({ "path": "d" })).await.0, 200);
    assert_eq!(damage(&engine, &file, "path=d").await["asked"], false);
}

/// Ask until the answer is null or not, as `wanted` says.
async fn until(engine: &Arc<Engine>, query: &str, wanted: impl Fn(&Value) -> bool) -> Value {
    for _ in 0..100 {
        let answer = unsaved(engine, query).await;
        if wanted(&answer) {
            return answer;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("it still says {}", unsaved(engine, query).await);
}

fn git(root: &Path, args: &[&str]) {
    let who = ["-c", "user.name=Ada", "-c", "user.email=ada@studio.example"];
    let out = std::process::Command::new("git").current_dir(root).args(who).args(args).output();
    let out = out.unwrap();
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
}

#[tokio::test]
async fn files_that_git_takes_away_and_brings_back_are_saved_again() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    std::fs::write(dir.path().join(".gitignore"), ".*\n").unwrap();
    git(dir.path(), &["init", "-q", "-b", "main"]);
    git(dir.path(), &["add", "-f", ".gitignore"]);
    git(dir.path(), &["commit", "-q", "-m", "Begin"]);
    git(dir.path(), &["checkout", "-q", "-b", "work"]);
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let add = json!({ "path": "d", "artboards": [{ "name": "Kept" }] });
    ok(&engine, "add_artboard", add).await;
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    let note = json!({ "path": "b", "items": [{ "type": "note", "text": "Kept" }] });
    ok(&engine, "add_items", note).await;
    engine.docs.flush_all().await;
    git(dir.path(), &["add", "."]);
    git(dir.path(), &["commit", "-q", "-m", "Work"]);

    for _ in 0..2 {
        git(dir.path(), &["checkout", "-q", "main"]);
        assert!(!dir.path().join("d/canvas.json").exists());
        for query in ["path=d", "path=b&board=true"] {
            let said = until(&engine, query, |said| !said.is_null()).await;
            assert!(said["why"].as_str().unwrap().contains("is gone"), "{said}");
        }
        git(dir.path(), &["checkout", "-q", "work"]);
        for query in ["path=d", "path=b&board=true"] {
            until(&engine, query, Value::is_null).await;
        }
    }
    let read = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert!(read["artboards"].to_string().contains("Kept"), "{read}");
    // Changes are saved as before.
    let note = json!({ "path": "b", "items": [{ "type": "note", "text": "Late" }] });
    ok(&engine, "add_items", note).await;
    let saved = std::fs::read_to_string(dir.path().join("b/board.jsonl")).unwrap();
    assert!(saved.contains("Kept") && saved.contains("Late"), "{saved}");
}

#[tokio::test]
async fn one_that_was_deleted_and_put_back_is_saved() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    ok(&engine, "open_board", json!({ "path": "b" })).await;
    engine.docs.flush_all().await;
    for (path, query) in [("d", "path=d"), ("b", "path=b&board=true")] {
        let (_, gone) = post(&engine, "delete", json!({ "path": path })).await;
        // Until the engine has seen that the files are away, which the page is not told.
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        assert_eq!(unsaved(&engine, query).await, Value::Null);
        let (status, back) = post(&engine, "put-back", json!({ "id": gone["id"] })).await;
        assert_eq!(status, 200, "{back}");
        assert_eq!(unsaved(&engine, query).await, Value::Null);
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        assert_eq!(unsaved(&engine, query).await, Value::Null);
    }
}
