//! What the pages of a design show Claude doing.

mod support;

use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok};

const SOURCE: &str = "import { Text } from '@kit';\n\nexport default function Inbox() {\n  return (\n    <main>\n      <Text data-dc-id=\"title\">Waiting</Text>\n      <Text data-dc-id=\"rest\">Nothing else</Text>\n    </main>\n  );\n}\n";

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    (dir, engine)
}

/// Claude's awareness state, without who it is.
fn shown(engine: &Arc<Engine>) -> Value {
    let live = engine.docs.get("design:d").unwrap();
    let Some(mut state) = live.awareness().state::<Value>(live.awareness().client_id()) else {
        return Value::Null;
    };
    let user = state.as_object_mut().unwrap().remove("user");
    assert_eq!(user, Some(json!({ "name": "AI", "kind": "claude" })));
    state
}

async fn add(engine: &Arc<Engine>, name: &str) {
    let args = json!({ "path": "d", "artboards": [{ "name": name, "source": SOURCE }] });
    ok(engine, "add_artboard", args).await;
}

#[tokio::test]
async fn the_pages_show_what_claude_works_on() {
    let (dir, engine) = project().await;
    assert_eq!(shown(&engine), json!({ "status": "Looking at the design" }));
    add(&engine, "Inbox").await;
    assert_eq!(shown(&engine), json!({ "status": "Adding an artboard", "artboard": "inbox" }));
    ok(&engine, "read_design", json!({ "path": "d", "artboard": "inbox" })).await;
    assert_eq!(shown(&engine), json!({ "status": "Reading Inbox", "artboard": "inbox" }));

    // Only what an edit changed is marked, not what is around it.
    let find =
        json!({ "path": "d", "artboard": "inbox", "find": "Nothing else", "replace": "Done" });
    ok(&engine, "propose_edit", find).await;
    let editing = |elements: Value| json!({ "status": "Editing Inbox", "artboard": "inbox", "elements": elements });
    assert_eq!(shown(&engine), editing(json!(["rest"])));
    let words = json!({ "path": "d", "artboard": "inbox", "element": "title", "text": "Sorted" });
    ok(&engine, "set_props", words).await;
    assert_eq!(shown(&engine), editing(json!(["title"])));

    // What is new is marked as one, without what is in it.
    let find = json!({ "path": "d", "artboard": "inbox", "find": "    </main>",
        "replace": "      <ul data-dc-id=\"list\"><li>One</li><li>Two</li></ul>\n    </main>" });
    ok(&engine, "propose_edit", find).await;
    assert_eq!(shown(&engine), editing(json!(["list"])));

    let variants = json!({ "path": "d", "artboard": "inbox", "variants": [{ "name": "Dense" }] });
    ok(&engine, "make_variants", variants).await;
    let making = json!({ "status": "Making variants of Inbox", "artboard": "inbox" });
    assert_eq!(shown(&engine), making);

    let links = json!([{ "from": "inbox", "element": "title", "to": "inbox" }]);
    call(&engine, "link", json!({ "path": "d", "links": links })).await;
    assert_eq!(shown(&engine), json!({ "status": "Linking the artboards" }));

    std::fs::write(dir.path().join("limits.csv"), "team,limit\nOps,500\n").unwrap();
    ok(&engine, "add_reference", json!({ "path": "d", "files": ["limits.csv"] })).await;
    assert_eq!(shown(&engine), json!({ "status": "Reading a reference" }));

    ok(&engine, "remove_artboard", json!({ "path": "d", "artboard": "inbox" })).await;
    assert_eq!(shown(&engine), json!({ "status": "Removing Inbox" }));
}

#[tokio::test]
async fn it_goes_when_claude_waits_or_stops() {
    let (_dir, engine) = project().await;
    add(&engine, &"A very long name ".repeat(5)).await;
    let id = shown(&engine)["artboard"].clone();
    ok(&engine, "check", json!({ "path": "d", "artboard": id })).await;
    let status = shown(&engine)["status"].as_str().unwrap().to_string();
    assert_eq!(status, "Checking A very long name A very long name A very…");
    ok(&engine, "await_requests", json!({ "path": "d", "timeout_sec": 1 })).await;
    assert_eq!(shown(&engine), Value::Null);

    tokio::time::pause();
    ok(&engine, "read_design", json!({ "path": "d" })).await;
    tokio::time::advance(std::time::Duration::from_secs(15)).await;
    ok(&engine, "read_design", json!({ "path": "d" })).await;
    tokio::time::advance(std::time::Duration::from_secs(15)).await;
    tokio::task::yield_now().await;
    assert_eq!(shown(&engine), json!({ "status": "Reading the design" }));
    tokio::time::advance(std::time::Duration::from_secs(6)).await;
    tokio::task::yield_now().await;
    assert_eq!(shown(&engine), Value::Null);
}
