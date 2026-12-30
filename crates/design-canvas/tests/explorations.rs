//! Saving a direction, trying another and coming back.

mod support;

use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, ok};

const CALM: &str = "import photo from '../assets/a.svg';\n\nexport default function Inbox() {\n  return (\n    <main>\n      <h1>Calm</h1>\n      <img src={photo} alt=\"\" />\n    </main>\n  );\n}\n";

async fn started() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = support::engine(dir.path());
    ok(&engine, "open_design", json!({ "path": "d", "title": "Approvals" })).await;
    std::fs::create_dir_all(dir.path().join("d/assets")).unwrap();
    std::fs::write(dir.path().join("d/assets/a.svg"), "<svg/>").unwrap();
    let boards = json!([{ "name": "Inbox", "source": CALM }, { "name": "Detail" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    (dir, engine)
}

async fn explorations(engine: &Arc<Engine>) -> Vec<Value> {
    let outline = ok(engine, "read_design", json!({ "path": "d" })).await;
    outline["explorations"].as_array().unwrap().clone()
}

async fn source(engine: &Arc<Engine>, path: &str, id: &str) -> String {
    let read = ok(engine, "read_design", json!({ "path": path, "artboard": id })).await;
    read["source"].as_str().unwrap().into()
}

#[tokio::test]
async fn a_direction_is_saved_whole_and_the_design_stays_as_it_is() {
    let (dir, engine) = started().await;
    let out = ok(&engine, "save_exploration", json!({ "path": "d", "name": "Calm list" })).await;
    assert_eq!(out["path"], "d/explorations/calm-list");
    let saved = dir.path().join("d/explorations/calm-list");
    assert_eq!(std::fs::read_to_string(saved.join("artboards/inbox.tsx")).unwrap(), CALM);
    assert_eq!(std::fs::read_to_string(saved.join("assets/a.svg")).unwrap(), "<svg/>");
    let left: Vec<_> = std::fs::read_dir(dir.path().join("d/explorations")).unwrap().collect();
    assert_eq!(left.len(), 1, "nothing half made is left");

    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!(outline["title"], "Approvals");
    assert_eq!(outline["explorations"][0]["name"], "Calm list");
    assert_eq!(outline["explorations"][0]["artboards"], 2);
    let args = json!({ "path": "d", "artboard": "inbox", "mode": "direct", "find": "Calm", "replace": "Loud" });
    ok(&engine, "propose_edit", args).await;
    assert!(source(&engine, "d/explorations/calm-list", "inbox").await.contains("Calm"));
    let designs = ok(&engine, "list_designs", json!({})).await;
    assert_eq!(designs["designs"].as_array().unwrap().len(), 1, "it is part of its design");

    for (path, name) in [("d", "calm LIST"), ("d", " "), ("d/explorations/calm-list", "Deeper")] {
        let out = call(&engine, "save_exploration", json!({ "path": path, "name": name })).await;
        assert_eq!(out["isError"], true, "{path} {name}");
    }
}

#[tokio::test]
async fn returning_keeps_what_is_there_now() {
    let (dir, engine) = started().await;
    ok(&engine, "save_exploration", json!({ "path": "d", "name": "Calm" })).await;
    let args = json!({ "path": "d", "artboard": "inbox", "mode": "direct", "find": "Calm", "replace": "Loud" });
    ok(&engine, "propose_edit", args).await;
    ok(&engine, "remove_artboard", json!({ "path": "d", "artboard": "detail", "mode": "direct" }))
        .await;
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": [{ "name": "Extra" }] })).await;
    std::fs::remove_file(dir.path().join("d/assets/a.svg")).unwrap();
    std::fs::write(dir.path().join("limits.csv"), "team,limit\n").unwrap();
    ok(&engine, "add_reference", json!({ "path": "d", "files": ["limits.csv"] })).await;

    let back = json!({ "path": "d", "exploration": "calm" });
    let out = ok(&engine, "bring_back", back.clone()).await;
    assert_eq!(
        (&out["artboards"], &out["before"]["name"]),
        (&json!(["inbox", "detail"]), &json!("Before Calm"))
    );
    assert!(source(&engine, "d", "inbox").await.contains("Calm"));
    assert!(dir.path().join("d/assets/a.svg").is_file(), "its picture is back");
    assert!(!dir.path().join("d/artboards/extra.tsx").exists());
    assert_eq!(ok(&engine, "read_design", json!({ "path": "d" })).await["title"], "Approvals");
    assert!(source(&engine, "d/explorations/before-calm", "inbox").await.contains("Loud"));
    // What the design is drawn from is there whichever direction shows, with its files.
    for path in ["d", "d/explorations/before-calm"] {
        let read = ok(&engine, "read_design", json!({ "path": path })).await;
        let file = read["references"][0]["file"].as_str().unwrap();
        assert!(std::path::Path::new(file).is_file() && file.contains(path), "{read}");
        assert!(!read["problems"].to_string().contains("references"), "{read}");
    }

    // Going to and fro saves nothing twice.
    let to = json!({ "path": "d", "exploration": "before-calm" });
    assert_eq!(ok(&engine, "bring_back", to).await["before"]["exploration"], "calm");
    assert_eq!(ok(&engine, "bring_back", back).await["before"]["exploration"], "before-calm");
    assert_eq!(explorations(&engine).await.len(), 2);
}

#[tokio::test]
async fn one_artboard_comes_back_as_any_change_of_claudes_does() {
    let (dir, engine) = started().await;
    ok(&engine, "save_exploration", json!({ "path": "d", "name": "Calm" })).await;
    let args = json!({ "path": "d", "artboard": "inbox", "mode": "direct", "find": "Calm", "replace": "Loud" });
    ok(&engine, "propose_edit", args).await;
    let moved = json!({ "path": "d", "artboard": "inbox", "x": 40, "y": 2000 });
    ok(&engine, "update_artboard", moved).await;
    ok(&engine, "remove_artboard", json!({ "path": "d", "artboard": "detail", "mode": "direct" }))
        .await;
    std::fs::write(dir.path().join("d/assets/a.svg"), "<svg id='new'/>").unwrap();

    let mut args = json!({ "path": "d", "exploration": "calm", "artboards": ["inbox", "detail"], "reason": "You liked it." });
    let out = ok(&engine, "bring_back", args.clone()).await;
    assert!(out["added"][0]["suggestion"].is_string(), "{out}");
    assert!(out["added"][1]["suggestion"].is_null(), "a new artboard is no loss: {out}");
    assert_eq!(out["files_changed"], json!(["assets/a.svg"]));
    assert!(source(&engine, "d", "inbox").await.contains("Loud"));

    args["mode"] = json!("direct");
    ok(&engine, "bring_back", args).await;
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let board = &outline["artboards"][0];
    assert_eq!((&board["x"], &board["y"]), (&json!(40), &json!(2000)), "it stays where it is");
    assert!(source(&engine, "d", "inbox").await.contains("Calm"));
    assert_eq!(explorations(&engine).await.len(), 1);

    for wrong in [
        json!({ "path": "d", "exploration": "loud" }),
        json!({ "path": "d", "exploration": "../d" }),
        json!({ "path": "d", "exploration": "calm", "artboards": ["nope"] }),
        json!({ "path": "d", "exploration": "calm", "mode": "suggest" }),
    ] {
        assert_eq!(call(&engine, "bring_back", wrong.clone()).await["isError"], true, "{wrong}");
    }
}

#[tokio::test]
async fn bringing_back_holds_when_things_are_odd() {
    let (dir, engine) = started().await;
    let faces = "export default function Faces() {\n  return <img src={`assets/face-${1}.svg`} alt=\"\" srcSet=\"assets/small.svg 1x, assets/large.svg 2x\" />;\n}\n";
    let files = ["face-1.svg", "small.svg", "large.svg", "other.svg"];
    for name in files {
        std::fs::write(dir.path().join("d/assets").join(name), "<svg/>").unwrap();
    }
    let boards = json!([{ "name": "Faces", "source": faces }, { "name": "Bold", "kind": "variant", "of": "inbox" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    ok(&engine, "save_exploration", json!({ "path": "d", "name": "Calm" })).await;
    for id in ["bold", "inbox", "faces", "detail"] {
        ok(&engine, "remove_artboard", json!({ "path": "d", "artboard": id, "mode": "direct" }))
            .await;
    }
    for name in files {
        std::fs::remove_file(dir.path().join("d/assets").join(name)).unwrap();
    }

    // The variant is named first and still belongs to its artboard, and a file whose name the code
    // puts together is back.
    let args =
        json!({ "path": "d", "exploration": "calm", "artboards": ["bold", "inbox", "faces"] });
    let out = ok(&engine, "bring_back", args).await;
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let bold = outline["artboards"].as_array().unwrap().iter().find(|a| a["id"] == "bold");
    assert_eq!(bold.unwrap()["of"], "inbox", "{out}");
    for name in &files[..3] {
        assert!(dir.path().join("d/assets").join(name).is_file(), "{name}");
    }
    assert!(!dir.path().join("d/assets/other.svg").exists());

    // Its code was not in the answer, so nothing can be written over it unread.
    let blind = json!({ "path": "d", "artboard": "inbox", "source": "export default () => null;", "based_on": out["added"][0]["version"] });
    assert_eq!(call(&engine, "write_artboard", blind).await["isError"], true);

    // One that is only suggested is suggested anew, and one that cannot come does not stop others.
    let mut args = json!({ "path": "d", "exploration": "calm", "artboards": ["detail"], "mode": "suggest", "reason": "It was good." });
    ok(&engine, "bring_back", args.clone()).await;
    let again = ok(&engine, "bring_back", args.clone()).await;
    assert!(again["added"][0]["suggestion"].is_string(), "{again}");
    args["mode"] = json!("direct");
    args["artboards"] = json!(["detail", "faces"]);
    let some = ok(&engine, "bring_back", args).await;
    assert_eq!(
        (&some["added"][0]["id"], &some["not_brought_back"][0]["id"]),
        (&json!("faces"), &json!("detail")),
        "{some}"
    );

    // One whose code is lost never empties the artboard that is there.
    std::fs::remove_file(dir.path().join("d/explorations/calm/artboards/inbox.tsx")).unwrap();
    for artboards in [json!(["inbox"]), Value::Null] {
        let args =
            json!({ "path": "d", "exploration": "calm", "artboards": artboards, "mode": "direct" });
        let out = call(&engine, "bring_back", args).await;
        assert!(out.to_string().contains("code of `inbox` is missing"), "{out}");
    }
}

#[tokio::test]
async fn a_comment_in_an_exploration_reaches_claude() {
    let (dir, engine) = started().await;
    ok(&engine, "save_exploration", json!({ "path": "d", "name": "Calm" })).await;
    let comments = dir.path().join("d/explorations/calm/comments");
    std::fs::create_dir_all(&comments).unwrap();
    let thread = json!({ "version": 1, "anchor": { "artboard": "inbox" }, "status": "open", "comments": [
        { "id": "a", "author": { "kind": "person", "name": "Dana" }, "body": "Warmer", "toClaude": true, "createdAt": "2026-01-02T09:00:00.000Z" }] });
    std::fs::write(comments.join("t-1.json"), thread.to_string()).unwrap();
    let out = ok(&engine, "get_feedback", json!({})).await;
    assert_eq!(out["requests"][0]["path"], "d/explorations/calm", "{out}");
}
