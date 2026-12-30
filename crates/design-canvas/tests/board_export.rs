//! Boards for others: a picture of all of one or of a section, and what Claude sees of it.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, engine, ok};

const BOARD: &str = r#"{"type":"board","version":1,"title":"Refunds & returns"}
{"id":"flow","type":"section","x":0,"y":0,"width":900,"height":400,"text":"How it goes","color":"blue"}
{"id":"ask","type":"shape","x":60,"y":120,"width":200,"height":100,"text":"Ask for it"}
{"id":"pay","type":"shape","x":560,"y":120,"width":200,"height":100,"text":"Pay <it> back","shape":"ellipse"}
{"id":"ask-pay","type":"arrow","from":{"item":"ask"},"to":{"item":"pay"},"text":"within a week"}
{"id":"ideas","type":"section","x":0,"y":500,"width":900,"height":400,"text":"Ideas"}
{"id":"one","type":"note","x":60,"y":600,"width":200,"height":200,"text":"One form"}
{"id":"shot","type":"image","x":400,"y":600,"width":200,"height":100,"src":"assets/gone.png","alt":"The form"}
{"id":"clip","type":"video","x":650,"y":600,"width":200,"height":100,"src":"assets/clip.mp4","alt":"A tour"}
"#;

fn project(board: &str) -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("b")).unwrap();
    std::fs::write(dir.path().join("b/board.jsonl"), board).unwrap();
    let engine = engine(dir.path());
    (dir, engine)
}

fn read(root: &Path, out: &Value, name: &str) -> Vec<u8> {
    let file = out["files"][0]["file"].as_str().unwrap();
    assert_eq!(file, format!(".design-canvas/exports/b/{name}"));
    std::fs::read(root.join(file)).unwrap()
}

/// The width and the height that a PNG says it has.
fn size(png: &[u8]) -> (u32, u32) {
    assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    let at = |n: usize| u32::from_be_bytes(png[n..n + 4].try_into().unwrap());
    (at(16), at(20))
}

async fn refused(engine: &Arc<Engine>, tool: &str, args: Value) -> String {
    let result = call(engine, tool, args).await;
    assert_eq!(result["isError"], true, "{result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn a_board_and_a_section_export_as_a_picture_and_as_shapes() {
    let (dir, engine) = project(BOARD);
    let export = |args: Value| {
        let mut args = args;
        args["path"] = json!("b");
        let engine = engine.clone();
        async move { ok(&engine, "export", args).await }
    };

    // All of it, with the room around it, at two pixels for each of the board's.
    let out = export(json!({ "format": "png" })).await;
    assert_eq!(size(&read(dir.path(), &out, "refunds-returns@2x.png")), (2 * 980, 2 * 980));
    let missing = out["missing"].to_string();
    assert!(missing.contains("assets/gone.png") && missing.contains("A video is"), "{missing}");

    let out = export(json!({ "format": "png", "section": "flow", "scale": 1 })).await;
    assert_eq!(size(&read(dir.path(), &out, "refunds-returns-how-it-goes.png")), (980, 480));
    assert!(out["missing"].is_null(), "{out}");

    let out = export(json!({ "format": "svg", "theme": "dark" })).await;
    let svg = String::from_utf8(read(dir.path(), &out, "refunds-returns.svg")).unwrap();
    assert!(svg.starts_with("<svg") && svg.contains("<title>Refunds &amp; returns</title>"));

    let out = export(json!({ "format": "pdf", "section": "flow" })).await;
    let pdf = read(dir.path(), &out, "refunds-returns-how-it-goes.pdf");
    assert!(pdf.starts_with(b"%PDF-"));
}

#[tokio::test]
async fn an_address_on_a_board_can_be_opened_in_its_pdf() {
    let note = r#"{"id":"n","type":"note","x":0,"y":0,"width":300,"height":200,"text":"See https://tide.example/plan, please"}"#;
    let (dir, engine) = project(&format!("{BOARD}{note}\n"));
    let out = ok(&engine, "export", json!({ "path": "b", "format": "pdf" })).await;
    let pdf = read(dir.path(), &out, "refunds-returns.pdf");
    let pdf = String::from_utf8_lossy(&pdf);
    assert!(pdf.contains("/URI (https://tide.example/plan)"));
}

#[tokio::test]
async fn sections_of_one_name_have_files_of_their_own() {
    let (dir, engine) = project(&BOARD.replace("How it goes", "Ideas"));
    for id in ["flow", "ideas"] {
        let args = json!({ "path": "b", "format": "svg", "section": id });
        let out = ok(&engine, "export", args).await;
        read(dir.path(), &out, &format!("refunds-returns-ideas-{id}.svg"));
    }
}

#[tokio::test]
async fn an_export_says_how_many_suggestions_it_leaves_out() {
    let (_dir, engine) = project(BOARD);
    // One changes an item outside the section, and one adds an item in it.
    let change = json!({ "path": "b", "mode": "suggest", "reason": "Clearer.",
        "items": [{ "id": "one", "text": "One short form" }] });
    ok(&engine, "update_items", change).await;
    let add = json!({ "path": "b", "mode": "suggest", "reason": "A step is missing.",
        "items": [{ "type": "note", "text": "Check it", "x": 300, "y": 240, "width": 100, "height": 100 }] });
    ok(&engine, "add_items", add).await;
    for (section, left_out) in [(None, 2), (Some("flow"), 1), (Some("ideas"), 1)] {
        let mut args = json!({ "path": "b", "format": "png", "scale": 1 });
        if let Some(section) = section {
            args["section"] = json!(section);
        }
        let out = ok(&engine, "export", args).await;
        assert_eq!(out["suggestions_left_out"], left_out, "{section:?} {out}");
    }
}

#[tokio::test]
async fn letters_that_the_board_s_font_does_not_have_are_drawn() {
    let words = |text: &str| {
        let note = json!({ "id": "a", "type": "note", "x": 0, "y": 0, "width": 300, "height": 200, "text": text });
        format!("{{\"type\":\"board\",\"version\":1,\"title\":\"b\"}}\n{note}\n")
    };
    for (text, whole) in [("🚀 Launch → tell Zoë ≤ ★ ☑ Привет", true), ("one \u{10fffd}", false)]
    {
        let (dir, engine) = project(&words(text));
        let out = ok(&engine, "export", json!({ "path": "b", "format": "png" })).await;
        let png = read(dir.path(), &out, "b@2x.png");
        if let Some(to) = std::env::var_os("KEEP_PICTURE").filter(|_| whole) {
            std::fs::write(to, png).unwrap();
        }
        // The page shows a warning for the words that these begin with.
        let said = out["missing"][0].as_str().unwrap_or_default();
        assert_eq!(said.starts_with("No font here has these characters: "), !whole, "{out}");
    }
}

#[tokio::test]
async fn claude_sees_a_board_or_a_section_of_it() {
    let (_dir, engine) = project(BOARD);
    let seen = call(&engine, "look", json!({ "path": "b" })).await;
    assert_eq!(seen["isError"], false, "{seen}");
    assert_eq!(seen["content"][1]["mimeType"], "image/png");
    // Where the picture is on the board, so that Claude can tell places on it.
    let shows = &seen["structuredContent"]["shows"];
    assert_eq!(shows, &json!({ "x": -40, "y": -40, "width": 980, "height": 980 }));
    let part = ok(&engine, "look", json!({ "path": "b", "section": "ideas" })).await;
    assert_eq!(part["shows"]["y"], 460);

    let why = refused(&engine, "look", json!({ "path": "b", "artboards": ["one"] })).await;
    assert!(why.contains("is a board"), "{why}");
}

#[tokio::test]
async fn what_cannot_be_made_of_a_board_is_said() {
    let (dir, engine) = project(BOARD);
    for (args, says) in [
        (json!({ "format": "pptx" }), "convert_board"),
        (json!({ "format": "png", "section": "one" }), "There are `flow`, `ideas`."),
        (json!({ "format": "png", "scale": 9 }), "from 1 to 3"),
        (json!({ "format": "png", "theme": "blue" }), "`light` or `dark`"),
    ] {
        let mut args = args;
        args["path"] = json!("b");
        let why = refused(&engine, "export", args).await;
        assert!(why.contains(says), "{why}");
    }
    ok(&engine, "open_board", json!({ "path": "new" })).await;
    let why = refused(&engine, "export", json!({ "path": "new", "format": "png" })).await;
    assert_eq!(why, "There is nothing on this board yet.");
    support::direct_design(dir.path());
    let why = refused(&engine, "export", json!({ "path": "d", "format": "svg" })).await;
    assert!(why.contains("are for boards"), "{why}");
}

#[tokio::test]
async fn a_secret_stops_only_the_exports_it_would_be_in() {
    let key = format!("AKIA{}", "Q3EGMTZ7RWXN4K2P");
    let (dir, engine) = project(&BOARD.replace("One form", &format!("The key:\\n{key}")));
    let why = refused(&engine, "export", json!({ "path": "b", "format": "svg" })).await;
    assert!(why.contains("the board holds what looks like a secret"), "{why}");
    assert!(why.contains("board.jsonl, line ") && !why.contains(&key), "{why}");
    assert!(!dir.path().join(".design-canvas/exports").exists());
    ok(&engine, "export", json!({ "path": "b", "format": "svg", "section": "flow" })).await;
    let anyway = json!({ "path": "b", "format": "svg", "share_anyway": true });
    ok(&engine, "export", anyway).await;
}

#[tokio::test]
async fn a_secret_in_a_picture_that_is_text_stops_an_export() {
    let key = format!("AKIA{}", "Q3EGMTZ7RWXN4K2P");
    let (dir, engine) = project(&BOARD.replace("gone.png", "setup.svg"));
    std::fs::create_dir_all(dir.path().join("b/assets")).unwrap();
    let svg = format!(r#"<svg xmlns="http://www.w3.org/2000/svg"><text>{key}</text></svg>"#);
    std::fs::write(dir.path().join("b/assets/setup.svg"), svg).unwrap();
    let why = refused(&engine, "export", json!({ "path": "b", "format": "png" })).await;
    assert!(why.contains("assets/setup.svg, line 1") && !why.contains(&key), "{why}");
    ok(&engine, "export", json!({ "path": "b", "format": "png", "section": "flow" })).await;
}

#[tokio::test]
async fn a_board_becomes_a_doc_and_a_deck_beside_it_and_none_is_written_over() {
    let (dir, engine) = project(BOARD);
    let convert = |args: Value| {
        let mut args = args;
        args["path"] = json!("b");
        let engine = engine.clone();
        async move { ok(&engine, "convert_board", args).await }
    };
    let text = |file: &str| std::fs::read_to_string(dir.path().join(file)).unwrap();
    std::fs::create_dir_all(dir.path().join("b/assets")).unwrap();
    std::fs::write(dir.path().join("b/assets/gone.png"), "png").unwrap();

    let out = convert(json!({ "format": "doc", "to": "docs/refunds.md" })).await;
    assert_eq!(out["doc"], "docs/refunds.md");
    let doc = text("docs/refunds.md");
    assert!(
        doc.starts_with("# Refunds & returns\n\nFrom the board [Refunds & returns](../b/board")
    );
    assert!(doc.contains("## How it goes\n"), "{doc}");
    assert!(doc.contains("![The form](refunds.canvas/assets/b.gone.png)"), "{doc}");
    assert!(doc.contains("[A tour](../b/assets/clip.mp4)"), "{doc}");
    assert_eq!(text("docs/refunds.canvas/assets/b.gone.png"), "png");
    // Its steps lead only one way, but what is written on the arrow is more than a list says.
    assert!(dir.path().join("docs/refunds.canvas/assets/b.flow.png").is_file());

    // The first takes the free name beside the board, and the next one another.
    assert_eq!(convert(json!({ "format": "doc", "section": "ideas" })).await["doc"], "b.md");
    assert!(text("b.md").starts_with("# Ideas\n"));
    assert_eq!(convert(json!({ "format": "doc" })).await["doc"], "b-2.md");
    let args = json!({ "path": "b", "format": "doc", "to": "docs/refunds.md" });
    let why = refused(&engine, "convert_board", args).await;
    assert!(why.contains("is there already"), "{why}");

    let out = convert(json!({ "format": "deck", "title": "For the team" })).await;
    assert_eq!(out["deck"], "b.deck");
    let deck: Value = serde_json::from_str(&text("b.deck/deck.json")).unwrap();
    assert_eq!(deck["title"], "For the team");
    assert_eq!(deck["slides"], json!(["s-cover", "s-flow", "s-ideas"]));
    let slide: Value = serde_json::from_str(&text("b.deck/slides/s-flow.json")).unwrap();
    assert_eq!(slide["elements"][1]["type"], "connector");
    assert!(dir.path().join("b.deck/assets/b.gone.png").is_file());
}

#[tokio::test]
async fn a_board_becomes_wireframes_that_are_linked_as_its_arrows_lead() {
    let (dir, engine) = project(BOARD);
    let out = ok(&engine, "convert_board", json!({ "path": "b", "format": "design" })).await;
    assert_eq!((&out["design"], &out["screens"]), (&json!("b-wireframes"), &json!("steps")));
    assert!(out["link"].as_str().unwrap().contains("doc=design%3Ab-wireframes"));
    assert_eq!(out["artboards"][0]["errors"], json!([]));
    let file = dir.path().join("b-wireframes/canvas.json");
    let design: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    assert_eq!(design["title"], "Refunds & returns wireframes");
    assert_eq!(design["artboards"][0]["fidelity"], "wireframe");
    let from = json!({ "artboard": "ask-for-it", "element": "to-pay-it-back" });
    assert_eq!(design["flows"][0]["from"], from);
    assert_eq!(design["flows"][0]["to"], "pay-it-back");
}

#[tokio::test]
async fn a_board_does_not_become_hundreds_of_wireframes() {
    let mut board = r#"{"type":"board","version":1,"title":"Long"}"#.to_string();
    for at in 0..61 {
        let x = at * 300;
        board += &format!(
            "\n{{\"id\":\"s{at}\",\"type\":\"shape\",\"x\":{x},\"y\":0,\"width\":200,\"height\":100,\"text\":\"Step {at}\"}}"
        );
        if at > 0 {
            let before = at - 1;
            board += &format!(
                "\n{{\"id\":\"a{at}\",\"type\":\"arrow\",\"from\":{{\"item\":\"s{before}\"}},\"to\":{{\"item\":\"s{at}\"}}}}"
            );
        }
    }
    let (dir, engine) = project(&(board + "\n"));
    let args = json!({ "path": "b", "format": "design" });
    let why = refused(&engine, "convert_board", args).await;
    assert!(why.contains("61 wireframes"), "{why}");
    assert!(!dir.path().join("b-wireframes").exists());
}

#[tokio::test]
async fn a_board_turns_into_nothing_outside_the_project_or_with_a_secret_in_it() {
    let key = format!("AKIA{}", "Q3EGMTZ7RWXN4K2P");
    let (dir, engine) = project(&BOARD.replace("One form", &key));
    for (args, says) in [
        (json!({ "format": "doc" }), "looks like a secret"),
        (json!({ "format": "deck" }), "looks like a secret"),
        (json!({ "format": "design" }), "looks like a secret"),
        (json!({ "format": "doc", "to": "../out.md" }), "outside the project"),
        (json!({ "format": "doc", "to": ".git/out.md" }), "hidden folder"),
        (json!({ "format": "deck", "to": "out" }), "ends in `.deck`"),
        (json!({ "format": "doc", "size": "phone" }), "is for `design`"),
        (json!({ "format": "png" }), "`export` makes pictures"),
        (json!({ "format": "doc", "section": "one" }), "no section `one`"),
    ] {
        let mut args = args;
        args["path"] = json!("b");
        let why = refused(&engine, "convert_board", args).await;
        assert!(why.contains(says), "{why}");
    }
    assert!(!dir.path().join("b.md").exists() && !dir.path().join("b.deck").exists());
    assert!(!dir.path().join("b-wireframes").exists());
}

#[tokio::test]
async fn the_page_exports_and_converts_a_board_in_one_place() {
    let (_dir, engine) = project(BOARD);
    canvas_engine::hub::start(&engine).await.unwrap();
    let ask = |format: &str| json!({ "design": "b", "format": format });
    let (status, out) = support::post(&engine, "export", ask("svg")).await;
    assert_eq!(
        (status, &out["files"][0]["file"]),
        (200, &json!(".design-canvas/exports/b/refunds-returns.svg"))
    );
    let get = "GET /api/design/export?design=b&files=%5B%22refunds-returns.svg%22%5D";
    let (status, head, body) = support::send(&engine, get, None).await;
    assert_eq!(status, 200);
    assert!(head.contains("attachment") && body.starts_with("<svg"), "{head}");
    let (status, out) = support::post(&engine, "export", ask("doc")).await;
    assert_eq!((status, &out["doc"]), (200, &json!("b.md")));
}

#[tokio::test]
async fn a_picture_that_cannot_be_that_sharp_says_so_and_is_not_called_so() {
    let far = json!({ "id": "a", "type": "note", "x": 12000, "y": 9000, "width": 200, "height": 200, "text": "Far" });
    let near = json!({ "id": "b", "type": "note", "x": 0, "y": 0, "width": 200, "height": 200, "text": "Near" });
    let board = format!("{{\"type\":\"board\",\"version\":1,\"title\":\"b\"}}\n{far}\n{near}\n");
    let (_dir, engine) = project(&board);
    let out = ok(&engine, "export", json!({ "path": "b", "format": "png" })).await;
    let text = out.to_string();
    assert!(text.contains("b.png") && !text.contains("@2x"), "{text}");
    assert!(out["missing"].is_null(), "{text}");
    assert!(out["remarks"].to_string().contains("too large for a picture that sharp"), "{text}");
}
