//! Comments between the page, the files and Claude's tools.

mod support;

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use canvas_engine::Engine;
use canvas_engine::process::Process;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::live;
use design_canvas::posted::{PostedFile, posted_file};
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok, send};

const SOURCE: &str = "import { Text } from '@kit';\n\nexport default function Inbox() {\n  return (\n    <main>\n      <Text data-dc-id=\"title\">Waiting</Text>\n      <Text>Nothing else</Text>\n    </main>\n  );\n}\n";

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let args = json!({ "path": "d", "artboards": [{ "name": "Inbox", "source": SOURCE }] });
    ok(&engine, "add_artboard", args).await;
    (dir, engine)
}

fn comment(kind: &str, second: u32, body: &str) -> Value {
    json!({ "author": { "kind": kind, "name": "Dana" }, "body": body, "toClaude": kind == "person",
        "createdAt": format!("2026-01-02T09:00:{second:02}.000Z") })
}

/// What the page does when a person comments on the title of the artboard.
fn page_comments(engine: &Arc<Engine>, thread: &str, id: &str, comment: &Value) {
    let live = engine.docs.get("design:d").unwrap();
    let mut txn = live.doc().transact_mut();
    let anchor = json!({ "artboard": "inbox", "elements": ["title"], "quote": "Waiting" });
    let entry = json!({ "anchor": anchor, "status": "open" }).to_string();
    txn.get_or_insert_map(live::THREADS).insert(&mut txn, thread, entry);
    let key = format!("{thread}/{id}");
    txn.get_or_insert_map(live::COMMENTS).insert(&mut txn, key, comment.to_string());
}

fn on_disk(dir: &Path, thread: &str) -> Value {
    let file = std::fs::read(dir.join(format!("d/comments/{thread}.json"))).unwrap_or_default();
    serde_json::from_slice(&file).unwrap_or_default()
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
async fn a_request_reaches_claude_once_and_is_answered_in_its_thread() {
    let (dir, engine) = project().await;
    let none = ok(&engine, "await_requests", json!({ "path": "d", "timeout_sec": 1 })).await;
    assert_eq!(none, json!({ "requests": [], "timed_out": true, "problems": [] }));

    let waiting = tokio::spawn({
        let engine = engine.clone();
        async move { ok(&engine, "await_requests", json!({ "timeout_sec": 20 })).await }
    });
    tokio::time::sleep(Duration::from_millis(100)).await;
    let asked = Instant::now();
    page_comments(&engine, "t-1", "a", &comment("person", 1, "Make this warmer"));
    let got = waiting.await.unwrap();
    assert!(asked.elapsed() < Duration::from_secs(3));
    let request = &got["requests"][0];
    assert_eq!((&request["path"], &request["thread"]), (&json!("d"), &json!("t-1")));
    assert_eq!((&request["name"], &request["quote"]), (&json!("Inbox"), &json!("Waiting")));
    assert_eq!(request["code"][0]["id"], "title", "{request}");
    assert_eq!(request["comments"][0]["body"], "Make this warmer");
    let again = ok(&engine, "await_requests", json!({ "timeout_sec": 1 })).await;
    assert_eq!(again["timed_out"], true, "a request is given once");
    let feedback = ok(&engine, "get_feedback", json!({})).await;
    assert_eq!(feedback["requests"].as_array().unwrap().len(), 1, "it still waits");
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!(outline["comments"], json!({ "open": 1, "for_you": 1 }));

    ok(&engine, "reply", json!({ "path": "d", "thread": "t-1", "body": " Done. " })).await;
    let file = on_disk(dir.path(), "t-1");
    assert_eq!(file["comments"][1]["body"], "Done.", "{file}");
    assert_eq!(file["comments"][1]["author"], json!({ "kind": "claude", "name": "AI" }));
    assert_eq!(ok(&engine, "get_feedback", json!({})).await["requests"], json!([]));

    ok(&engine, "resolve", json!({ "path": "d", "thread": "t-1" })).await;
    assert_eq!(on_disk(dir.path(), "t-1")["status"], "resolved");
    for args in [
        json!({ "path": "d", "thread": "nope", "body": "x" }),
        json!({ "path": "d", "thread": "t-1", "body": " " }),
    ] {
        assert_eq!(call(&engine, "reply", args).await["isError"], true);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn threads_pulled_from_git_open_or_not_reach_claude() {
    let (dir, engine) = project().await;
    let thread =
        |body: &str| json!({ "version": 1, "comments": [comment("person", 1, body)] }).to_string();
    let other = dir.path().join("other");
    std::fs::create_dir_all(other.join("comments")).unwrap();
    std::fs::write(other.join("canvas.json"), r#"{"version":1,"title":"x","artboards":[]}"#)
        .unwrap();
    std::fs::write(other.join("comments/t-9.json"), thread("In a design nobody opened")).unwrap();
    let got = ok(&engine, "await_requests", json!({ "timeout_sec": 5 })).await;
    assert_eq!(
        (&got["requests"][0]["path"], &got["requests"][0]["thread"]),
        (&json!("other"), &json!("t-9"))
    );

    std::fs::write(dir.path().join("d/comments/t-2.json"), thread("In the open one")).unwrap();
    let got = ok(&engine, "await_requests", json!({ "timeout_sec": 10 })).await;
    assert_eq!(got["requests"][0]["thread"], "t-2", "{got}");

    // A comment added on disk and one added live are both kept.
    let mut file: Value = serde_json::from_str(&thread("In the open one")).unwrap();
    file["comments"][0]["id"] = json!("a");
    file["comments"].as_array_mut().unwrap().push(comment("person", 2, "From git"));
    file["comments"][1]["id"] = json!("b");
    std::fs::write(dir.path().join("d/comments/t-2.json"), file.to_string()).unwrap();
    ok(&engine, "reply", json!({ "path": "d", "thread": "t-2", "body": "From Claude" })).await;
    wait_for("both comments", || {
        let text = on_disk(dir.path(), "t-2").to_string();
        text.contains("From git") && text.contains("From Claude")
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_thread_that_cannot_be_read_is_said_and_left_alone() {
    let (dir, engine) = project().await;
    page_comments(&engine, "t-1", "a", &comment("person", 1, "Hello"));
    wait_for("the thread is saved", || on_disk(dir.path(), "t-1") != Value::Null).await;
    let file = dir.path().join("d/comments/t-1.json");
    std::fs::write(&file, "<<<<<<< ours").unwrap();
    std::fs::write(dir.path().join("d/comments/t-3.json"), r#"{"version":9}"#).unwrap();
    let mut problems = String::new();
    for _ in 0..60 {
        let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
        problems = outline["problems"].to_string();
        if problems.contains("t-1") && problems.contains("t-3") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(problems.contains("comments/t-1.json") && problems.contains("t-3"), "{problems}");

    // An entry that is no thread at all is an error, not a crash.
    {
        let live = engine.docs.get("design:d").unwrap();
        let mut txn = live.doc().transact_mut();
        txn.get_or_insert_map(live::COMMENTS).insert(&mut txn, "t-1/x", "5");
        drop(txn);
        assert!(live::read(&live.doc().transact(), None).is_err());
        let mut txn = live.doc().transact_mut();
        txn.get_or_insert_map(live::COMMENTS).remove(&mut txn, "t-1/x");
    }

    // Other work is still saved, and the thread is still there for the person.
    let args = json!({ "path": "d", "artboard": "inbox", "name": "Requests" });
    ok(&engine, "update_artboard", args).await;
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "<<<<<<< ours");
    let live = engine.docs.get("design:d").unwrap();
    assert!(live::read(&live.doc().transact(), None).unwrap().threads.contains_key("t-1"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_deleted_thread_goes_on_either_side() {
    let (dir, engine) = project().await;
    page_comments(&engine, "t-1", "a", &comment("person", 1, "One"));
    page_comments(&engine, "t-2", "a", &comment("person", 1, "Two"));
    wait_for("both are saved", || {
        on_disk(dir.path(), "t-1") != Value::Null && on_disk(dir.path(), "t-2") != Value::Null
    })
    .await;
    let live = engine.docs.get("design:d").unwrap();
    {
        let mut txn = live.doc().transact_mut();
        txn.get_or_insert_map(live::THREADS).remove(&mut txn, "t-1");
        txn.get_or_insert_map(live::COMMENTS).remove(&mut txn, "t-1/a");
    }
    wait_for("the file is gone", || !dir.path().join("d/comments/t-1.json").exists()).await;
    std::fs::remove_file(dir.path().join("d/comments/t-2.json")).unwrap();
    wait_for("the live thread is gone", || {
        live::read(&live.doc().transact(), None).unwrap().threads.is_empty()
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_rewrite_keeps_the_elements_people_commented_on() {
    let (_dir, engine) = project().await;
    page_comments(&engine, "t-1", "a", &comment("person", 1, "Make this warmer"));
    let read = ok(&engine, "read_design", json!({ "path": "d", "artboard": "inbox" })).await;
    let rewritten =
        SOURCE.replace(" data-dc-id=\"title\"", "").replace("<main>", "<main className=\"x\">");
    let args = |source: &str, version: &Value| json!({ "path": "d", "artboard": "inbox", "source": source, "based_on": version });
    let wrote = ok(&engine, "write_artboard", args(&rewritten, &read["version"])).await;
    assert_eq!(wrote["ids_put_back"], json!(["title"]), "{wrote}");
    let now = ok(&engine, "read_design", json!({ "path": "d", "artboard": "inbox" })).await;
    assert!(now["source"].as_str().unwrap().contains("data-dc-id=\"title\""));
    assert_eq!(now["version"], wrote["version"]);

    // Also when the code did not parse in between.
    let broken = ok(&engine, "write_artboard", args("export default <", &wrote["version"])).await;
    let wrote = ok(&engine, "write_artboard", args(&rewritten, &broken["version"])).await;
    assert_eq!(wrote["ids_put_back"], json!(["title"]), "{wrote}");

    let empty = "export default function Inbox() {\n  return <main />;\n}\n";
    let wrote = ok(&engine, "write_artboard", args(empty, &wrote["version"])).await;
    assert_eq!(wrote["ids_gone"], json!(["title"]), "{wrote}");
}

/// The requests that the listening hook would wake Claude for.
fn posted(dir: &Path) -> Vec<String> {
    let file = posted_file(&dir.join(".design-canvas"), &Process::claude().unwrap());
    let file: PostedFile = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    assert_eq!(file.pid, std::process::id());
    file.requests.into_iter().map(|r| format!("{} {}", r.path, r.artboard.unwrap())).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn only_requests_from_the_page_that_no_tool_gave_out_wake_claude() {
    let (dir, engine) = project().await;
    assert!(posted(dir.path()).is_empty());

    // One from a git pull waits for the person's next prompt.
    let pulled = json!({ "version": 1, "anchor": { "artboard": "inbox" },
        "comments": [comment("person", 1, "Pulled")] });
    std::fs::write(dir.path().join("d/comments/t-0.json"), pulled.to_string()).unwrap();
    let live = engine.docs.get("design:d").unwrap();
    wait_for("the pulled comment", || {
        let txn = live.doc().transact();
        live::read(&txn, None).is_ok_and(|design| design.threads.contains_key("t-0"))
    })
    .await;
    page_comments(&engine, "t-1", "a", &comment("person", 2, "Make this warmer"));
    wait_for("the page's comment", || !posted(dir.path()).is_empty()).await;
    assert_eq!(posted(dir.path()), ["d inbox"], "only the page's own");

    ok(&engine, "get_feedback", json!({})).await;
    assert!(posted(dir.path()).is_empty(), "Claude has it already");

    // An answer in the thread waits again, unless Claude is waiting for it in the tool.
    page_comments(&engine, "t-1", "b", &comment("person", 3, "Warmer still"));
    wait_for("the second comment", || !posted(dir.path()).is_empty()).await;
    ok(&engine, "reply", json!({ "path": "d", "thread": "t-1", "body": "Done." })).await;
    assert!(posted(dir.path()).is_empty(), "answered");

    // Deleting a comment leaves someone else's as the last, which is no request from the page.
    page_comments(&engine, "t-0", "z", &comment("person", 4, "Mine"));
    wait_for("a comment on the pulled one", || !posted(dir.path()).is_empty()).await;
    let edit = |map: &str, key: &str, value: Option<Value>| {
        let mut txn = live.doc().transact_mut();
        let map = txn.get_or_insert_map(map);
        match value {
            Some(value) => drop(map.insert(&mut txn, key, value.to_string())),
            None => drop(map.remove(&mut txn, key)),
        }
    };
    edit(live::COMMENTS, "t-0/z", None);
    wait_for("the comment to go", || posted(dir.path()).is_empty()).await;

    // One closed and opened again is a request again.
    page_comments(&engine, "t-2", "a", &comment("person", 5, "Bigger"));
    wait_for("the third comment", || !posted(dir.path()).is_empty()).await;
    ok(&engine, "get_feedback", json!({})).await;
    let status = |s: &str| Some(json!({ "anchor": { "artboard": "inbox" }, "status": s }));
    edit(live::THREADS, "t-2", status("resolved"));
    wait_for("it to close", || on_disk(dir.path(), "t-2")["status"] == "resolved").await;
    assert!(posted(dir.path()).is_empty());
    edit(live::THREADS, "t-2", status("open"));
    wait_for("it to open again", || !posted(dir.path()).is_empty()).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_page_can_ask_where_a_request_stands() {
    let (dir, engine) = project().await;
    canvas_engine::hub::start(&engine).await.unwrap();
    let stands = async |thread: &str| {
        let ask = format!("GET /api/design/asked?path=d&thread={thread}");
        let (status, _, body) = send(&engine, &ask, None).await;
        let body: Value = serde_json::from_str(&body).unwrap();
        (status, body["state"].as_str().unwrap_or_default().to_string())
    };
    page_comments(&engine, "t-1", "a", &comment("person", 2, "Make this warmer"));
    wait_for("the comment", || !posted(dir.path()).is_empty()).await;
    assert_eq!(stands("t-1").await, (200, "away".into()), "nobody listens");

    let me = std::process::id();
    let listener =
        dir.path().join(format!(".design-canvas/listeners/{}.json", Process::claude().unwrap()));
    std::fs::create_dir_all(listener.parent().unwrap()).unwrap();
    let listens = |pid: u32, woke: bool| {
        let said = json!({ "pid": pid, "woken": [], "woke": woke });
        std::fs::write(&listener, said.to_string()).unwrap();
    };
    let hears = async || {
        let (_, _, body) = send(&engine, "GET /api/design/listening?path=d", None).await;
        serde_json::from_str::<Value>(&body).unwrap()["listening"].as_bool().unwrap()
    };
    assert!(!hears().await);
    listens(me, false);
    assert!(hears().await);
    assert_eq!(stands("t-1").await.1, "waiting");
    listens(0, true);
    assert_eq!(stands("t-1").await.1, "waiting", "Claude was woken");
    let long_ago = std::time::SystemTime::now() - Duration::from_secs(300);
    std::fs::File::options().write(true).open(&listener).unwrap().set_modified(long_ago).unwrap();
    assert_eq!(stands("t-1").await.1, "away", "and stopped before it listened again");
    listens(0, false);
    assert_eq!(stands("t-1").await.1, "away");

    ok(&engine, "get_feedback", json!({})).await;
    assert_eq!(stands("t-1").await.1, "seen");
    page_comments(&engine, "t-1", "b", &comment("person", 3, "Warmer still"));
    assert_ne!(stands("t-1").await.1, "seen", "new words are a new request");
    assert_eq!(stands("t-9").await.0, 404);
}

#[tokio::test]
async fn a_comment_on_a_point_says_where_it_is() {
    let (_dir, engine) = project().await;
    let live = engine.docs.get("design:d").unwrap();
    {
        let mut txn = live.doc().transact_mut();
        let entry = json!({ "anchor": { "artboard": "inbox", "at": { "x": 40, "y": 90.5 } } });
        let map = txn.get_or_insert_map(live::THREADS);
        map.insert(&mut txn, "t-1", entry.to_string());
        let map = txn.get_or_insert_map(live::COMMENTS);
        map.insert(&mut txn, "t-1/a", comment("person", 1, "Too empty").to_string());
    }
    let got = ok(&engine, "get_feedback", json!({ "path": "d" })).await;
    assert_eq!(got["requests"][0]["point"], json!({ "x": 40, "y": 90.5 }));

    // Beside the artboards it is a place on the canvas.
    {
        let mut txn = live.doc().transact_mut();
        let entry = json!({ "anchor": { "at": { "x": 2400, "y": 300 } } });
        txn.get_or_insert_map(live::THREADS).insert(&mut txn, "t-1", entry.to_string());
    }
    let got = ok(&engine, "get_feedback", json!({ "path": "d" })).await;
    assert_eq!(got["requests"][0].get("point"), None);
    assert_eq!(got["requests"][0]["canvas_point"], json!({ "x": 2400, "y": 300 }));
}
