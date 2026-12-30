//! The routes the canvas page calls, over HTTP as the page calls them.

mod support;

use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{engine, ok, post, send};

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    std::fs::create_dir_all(dir.path().join("d/assets")).unwrap();
    std::fs::write(dir.path().join("d/assets/a b.svg"), "<svg/>").unwrap();
    std::fs::write(dir.path().join("secret.txt"), "secret").unwrap();
    (dir, engine)
}

#[tokio::test]
async fn the_page_compiles_and_edits_what_it_shows() {
    let (dir, engine) = project().await;
    let source = "import a from '../assets/a b.svg';\nexport const tweaks = { gap: { type: 'slider', value: 8 } };\nexport default () => <p title={a}>Hello</p>;\n";
    let ask = json!({ "design": "d", "artboard": "inbox", "source": source });
    let (status, out) = post(&engine, "compile", ask.clone()).await;
    assert_eq!((status, &out["errors"]), (200, &json!([])), "{out}");
    assert!(out["code"].as_str().unwrap().contains("data-dc-id"));
    assert_eq!(out["tweaks"][0]["name"], "gap");
    let id = out["elements"][0]["id"].clone();

    let mut change = ask.clone();
    change["ops"] = json!([{ "op": "setText", "id": id, "text": "Bye" }]);
    let (status, out) = post(&engine, "edit", change.clone()).await;
    assert_eq!((status, &out["created"]), (200, &json!([null])), "{out}");
    assert_eq!(out["source"], json!(source.replace("Hello", "Bye")));
    change["ops"] = json!([{ "op": "setText", "id": "gone", "text": "Bye" }]);
    let (status, out) = post(&engine, "edit", change).await;
    assert_eq!((status, &out["ok"]), (200, &json!(false)));
    assert!(out["message"].as_str().unwrap().contains("gone"), "{out}");

    // A new element goes in also when the page counts the ones in a fragment, and as the last one after it.
    let held = "export default () => (\n  <div>\n    <h1>One</h1>\n    <>\n      <p>Two</p>\n      <p>Three</p>\n    </>\n  </div>\n);\n";
    let mut added = ask.clone();
    added["source"] = json!(held);
    let (_, out) = post(&engine, "compile", added.clone()).await;
    let root = out["elements"][0]["id"].clone();
    added["ops"] = json!([{ "op": "insert", "parent": root, "index": 3, "jsx": "<hr />" }]);
    let (status, out) = post(&engine, "edit", added).await;
    assert_eq!(status, 200, "{out}");
    assert!(out["source"].as_str().unwrap().contains("</>\n    <hr />\n  </div>"), "{out}");

    let mut broken = ask.clone();
    broken["source"] = json!("export default () => <p>;");
    let (status, out) = post(&engine, "compile", broken).await;
    assert_eq!((status, &out["code"], &out["errors"][0]["line"]), (200, &json!(""), &json!(1)));
    // A checkout that replaces canvas.json does not stop the open canvas.
    std::fs::remove_file(dir.path().join("d/canvas.json")).unwrap();
    assert_eq!(post(&engine, "compile", ask.clone()).await.0, 200);
    let mut elsewhere = ask;
    elsewhere["design"] = json!("nowhere");
    assert_eq!(post(&engine, "compile", elsewhere).await.0, 404);
}

#[tokio::test]
async fn what_was_copied_is_drawn_as_it_was_then() {
    let (_dir, engine) = project().await;
    let ask = async |change: Value| {
        let mut body = json!({
            "design": "d",
            "board": { "id": "inbox", "name": "Inbox", "kind": "screen", "x": 0, "y": 0, "width": 200, "height": 100 },
            "source": "export default () => <div style={{ width: 80, height: 40, background: '#ff0000' }} />;\n",
            "tweaks": {},
        });
        body.as_object_mut().unwrap().extend(change.as_object().unwrap().clone());
        let (status, headers, _) = send(&engine, "POST /api/design/copied", Some(body)).await;
        (status, headers.contains("image/png"))
    };
    // The artboard need not be in the design any more, and a part of it is enough.
    assert_eq!(ask(json!({})).await, (200, true));
    let part = json!({ "x": 0, "y": 0, "width": 80, "height": 40 });
    assert_eq!(ask(json!({ "part": part, "dark": true })).await, (200, true));
    // Code that does not work any more, and a size that is no artboard's.
    assert_eq!(ask(json!({ "source": "export default () => <p>;" })).await, (409, false));
    let long = json!({ "id": "inbox", "name": "Inbox", "kind": "screen", "x": 0, "y": 0, "width": 375, "height": 9000 });
    assert_eq!(ask(json!({ "board": long })).await, (200, true));
    let huge = json!({ "id": "inbox", "name": "Inbox", "kind": "screen", "x": 0, "y": 0, "width": 90000, "height": 100 });
    assert_eq!(ask(json!({ "board": huge })).await, (400, false));
    assert_eq!(ask(json!({ "design": "nowhere" })).await.0, 404);
}

#[tokio::test]
async fn the_kit_comes_with_everything_it_needs() {
    let (_dir, engine) = project().await;
    let get = async |design: &str| {
        let (status, _, body) =
            send(&engine, &format!("GET /api/design/kit?design={design}"), None).await;
        (status, serde_json::from_str::<Value>(&body).unwrap())
    };
    let (status, kit) = get("d").await;
    assert_eq!((status, &kit["id"], &kit["message"]), (200, &json!("starter"), &Value::Null));
    assert_eq!(kit["module"], "export const Text = 'p';");
    let css = kit["css"].as_str().unwrap();
    assert!(css.contains("url(\"data:font/woff2;base64,Zm9udA==\")"), "{css}");
    assert!(kit["components"]["Text"]["props"]["size"].is_object());
    assert!(kit["tokens"]["light"].is_object() && kit["tokens"]["base"].is_object());

    // The page tells a design that is not there from one with a fault in it.
    let (status, gone) = get("nowhere").await;
    assert_eq!((status, &gone["missing"]), (404, &json!(true)));

    ok(&engine, "open_design", json!({ "path": "other", "kit": "northwind" })).await;
    let (status, kit) = get("other").await;
    assert_eq!((status, &kit["id"]), (200, &json!("starter")));
    assert!(kit["problem"].as_str().unwrap().contains("`northwind` is not installed"));
}

#[tokio::test]
async fn assets_and_the_frame_are_closed_in() {
    let (dir, engine) = project().await;
    let asset = |src: &str| format!("GET /api/design/asset?design=d&src={src}");
    let (status, head, body) = send(&engine, &asset("assets/a%20b.svg"), None).await;
    assert_eq!((status, &*body), (200, "<svg/>"));
    assert!(head.contains("image/svg+xml") && head.contains("policy: sandbox;"), "{head}");
    support::link(dir.path().join("secret.txt"), dir.path().join("d/assets/link.txt"));
    for src in [
        "assets/none.png",
        "assets/../canvas.json",
        "canvas.json",
        "/etc/passwd",
        "assets/link.txt",
    ] {
        assert_eq!(send(&engine, &asset(src), None).await.0, 404, "{src}");
    }

    // The whole folder can be a link too, as in a repository somebody else made.
    let away = tempfile::tempdir().unwrap();
    std::fs::write(away.path().join("private.png"), "private").unwrap();
    std::fs::remove_dir_all(dir.path().join("d/assets")).unwrap();
    support::link(away.path(), dir.path().join("d/assets"));
    assert_eq!(send(&engine, &asset("assets/private.png"), None).await.0, 404);

    let (status, head, body) = send(&engine, "GET /api/design/frame", None).await;
    assert_eq!((status, &*body), (200, "<p>frame</p>"));
    assert!(head.contains("policy: sandbox allow-scripts; default-src 'none'"), "{head}");
}

#[tokio::test]
async fn the_page_asks_what_accepting_a_suggestion_makes_of_what_it_shows() {
    let (_dir, engine) = project().await;
    let source = "export default function Inbox() {\n  return (\n    <main>\n      <h1>Hello</h1>\n      <p>Zero</p>\n      <p>One</p>\n    </main>\n  );\n}\n";
    let args = json!({ "path": "d", "artboards": [{ "name": "Inbox", "source": source }] });
    ok(&engine, "add_artboard", args).await;
    let args = json!({ "path": "d", "artboard": "inbox", "find": "<h1>Hello</h1>", "replace": "<div><h1>Hello</h1></div>", "reason": "Smaller" });
    let made = ok(&engine, "propose_edit", args).await;
    let live = engine.docs.get("design:d").unwrap();
    let board = {
        use canvas_engine::yrs::Transact;
        design_canvas::live::read(&live.doc().transact(), None).unwrap().manifest.artboards[0]
            .clone()
    };
    // The page shows something newer than the server knows.
    let newer = source.replace("One", "Two");
    let mut ask = json!({ "design": "d", "suggestion": made["suggestion"], "now": { "board": board, "source": newer } });
    let (status, out) = post(&engine, "merge", ask.clone()).await;
    assert_eq!(status, 200, "{out}");
    assert_eq!(
        out["result"]["source"],
        newer.replace("<h1>Hello</h1>", "<div><h1>Hello</h1></div>")
    );
    assert_eq!(out["ids"]["Inbox/main/h1"], "Inbox/main/div/h1", "{out}");

    ask["now"]["source"] = json!(source.replace("Hello", "Hi"));
    let (status, out) = post(&engine, "merge", ask.clone()).await;
    assert_eq!((status, &out["ok"]), (200, &json!(false)), "{out}");
    assert!(out["message"].as_str().unwrap().contains("changed since"));
    ask["suggestion"] = json!("nope");
    assert_eq!(post(&engine, "merge", ask).await.0, 404);
}

#[tokio::test]
async fn code_from_a_variant_keeps_the_ids_that_comments_point_at() {
    let (_dir, engine) = project().await;
    let source = "export default function Inbox() {\n  return (\n    <main>\n      <h1 data-dc-id=\"title\">Hello</h1>\n    </main>\n  );\n}\n";
    let args = json!({ "path": "d", "artboards": [{ "name": "Inbox", "source": source }] });
    ok(&engine, "add_artboard", args).await;
    let live = engine.docs.get("design:d").unwrap();
    {
        use canvas_engine::yrs::{Map, Transact, WriteTxn};
        let mut txn = live.doc().transact_mut();
        let anchor = json!({ "artboard": "inbox", "elements": ["title"], "quote": "Hello" });
        let entry = json!({ "anchor": anchor, "status": "open" }).to_string();
        txn.get_or_insert_map(design_canvas::live::THREADS).insert(&mut txn, "t", entry);
        let said = json!({ "author": { "kind": "person", "name": "Dana" }, "body": "Warmer",
            "toClaude": false, "createdAt": "2026-01-02T09:00:00.000Z" });
        let said = said.to_string();
        txn.get_or_insert_map(design_canvas::live::COMMENTS).insert(&mut txn, "t/a", said);
    }
    let variant =
        source.replace(" data-dc-id=\"title\"", "").replace("<main>", "<main className=\"bold\">");
    let ask = json!({ "design": "d", "artboard": "inbox", "before": &source, "source": &variant });
    let (status, out) = post(&engine, "replace", ask).await;
    assert_eq!(status, 200, "{out}");
    let kept = "<h1 data-dc-id=\"title\">Hello</h1>";
    assert!(out["source"].as_str().unwrap().contains(kept), "{out}");
    assert_eq!((&out["ids"]["title"], &out["gone"]), (&json!("title"), &json!([])), "{out}");

    // Once the code does not read, the elements are those of the code before it, however often the
    // page asks.
    let broken = source.replace("</main>", "");
    let args = json!({ "path": "d", "artboard": "inbox", "find": "</main>", "replace": "", "mode": "direct" });
    ok(&engine, "propose_edit", args).await;
    for _ in 0..2 {
        let ask =
            json!({ "design": "d", "artboard": "inbox", "before": broken, "source": variant });
        let out = post(&engine, "replace", ask).await.1;
        assert!(out["source"].as_str().unwrap().contains(kept), "{out}");
    }
}

#[tokio::test]
async fn a_person_is_called_what_git_calls_them() {
    let (dir, engine) = project().await;
    let git = |args: &[&str]| {
        let git = std::process::Command::new("git").args(args).current_dir(dir.path()).output();
        assert!(git.unwrap().status.success());
    };
    git(&["init", "-q"]);
    git(&["config", "user.name", "Dana Whitfield"]);
    let (status, _, body) = send(&engine, "GET /api/design/me", None).await;
    assert_eq!((status, body.as_str()), (200, r#"{"name":"Dana Whitfield"}"#));
}

#[tokio::test]
async fn the_page_exports_downloads_and_brings_comments_back() {
    let (_dir, engine) = project().await;
    let get = async |files: Value| {
        let files = canvas_engine::encode_query(&files.to_string());
        send(&engine, &format!("GET /api/design/export?design=d&files={files}"), None).await
    };
    let code = |words: &str| format!("export default () => <p>{words}</p>;\n");
    let boards =
        json!([{ "name": "One", "source": code("1") }, { "name": "Two", "source": code("2") }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;

    let ask = json!({ "design": "d", "format": "page", "artboards": ["one", "two"] });
    let (status, out) = post(&engine, "export", ask).await;
    assert_eq!(
        (status, &out["files"][1]["file"]),
        (200, &json!(".design-canvas/exports/d/d-two.html")),
        "{out}"
    );
    let (status, head, body) = get(json!(["d-one.html"])).await;
    assert_eq!(status, 200);
    assert!(head.contains("attachment; filename*=utf-8''d-one.html"), "{head}");
    assert!(head.contains("nosniff") && body.contains("<script>"));
    let (status, head, _) = get(json!(["d-one.html", "d-two.html"])).await;
    assert!(status == 200 && head.contains("''d-pages.zip"), "{head}");
    // Only what is in the design's own folder for exports.
    for files in [json!(["../../../secret.txt"]), json!([".."]), json!(["gone.html"]), json!([])] {
        assert_eq!(get(files.clone()).await.0, 404, "{files}");
    }

    let key = code(&format!("AKIA{}", "ABCDEFGHIJKLMNOP"));
    let boards = json!([{ "name": "Key", "source": key }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let mut ask = json!({ "design": "d", "format": "page", "artboards": ["key"] });
    let (status, out) = post(&engine, "export", ask.clone()).await;
    assert_eq!((status, &out["secret"]), (409, &json!(true)));
    let why = out["message"].as_str().unwrap();
    assert!(why.contains("artboards/key.tsx, line 1") && !why.contains("ask the person"), "{why}");
    ask["share_anyway"] = json!(true);
    // Only what the person has seen goes along.
    ask["seen"] = json!("Something else.");
    let (status, out) = post(&engine, "export", ask.clone()).await;
    assert_eq!((status, &out["message"]), (409, &json!(why)));
    ask["seen"] = json!(why);
    assert_eq!(post(&engine, "export", ask).await.0, 200);
    let (status, out) = post(&engine, "export", json!({ "design": "d", "format": "tar" })).await;
    assert_eq!((status, &out["secret"]), (409, &json!(false)));

    let said = json!({ "format": "design-canvas-comments", "version": 1, "threads": [
        { "id": "t1", "anchor": { "artboard": "one" }, "comments": [{ "id": "c1", "author": { "kind": "human", "name": "Dana" }, "body": "Nice", "createdAt": "2026-12-01T10:00:00.000Z" }] },
    ] });
    let ask = json!({ "design": "d", "saved": said.to_string() });
    let (status, out) = post(&engine, "comments", ask).await;
    assert_eq!((status, &out["threads"], &out["comments"]), (200, &json!(1), &json!(1)), "{out}");
    let (status, out) = post(&engine, "comments", json!({ "design": "d", "saved": "{}" })).await;
    assert_eq!(status, 409);
    assert!(
        out["message"].as_str().unwrap().starts_with("The file does not hold comments"),
        "{out}"
    );
}
