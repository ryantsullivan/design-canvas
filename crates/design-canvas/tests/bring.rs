//! What is brought into a design: assets for it to show, and the references it is drawn from.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::live;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok, send, upload};

/// A PNG of one grey pixel, which is all these tests need of a picture.
const PNG: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0,
    1, 0, 0, 0, 1, 8, 0, 0, 0, 0, 0x3a, 0x7e, 0x9b, 0x55, 0, 0, 0, 0x0a, 0x49, 0x44, 0x41, 0x54,
    0x78, 0x9c, 0x63, 0x68, 0, 0, 0, 0x82, 0, 0x81, 0x77, 0xcd, 0x72, 0xb6, 0, 0, 0, 0, 0x49, 0x45,
    0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

fn put(root: &Path, name: &str, bytes: &[u8]) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, bytes).unwrap();
}

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    (dir, engine)
}

fn manifest(root: &Path) -> Value {
    serde_json::from_slice(&std::fs::read(root.join("d/canvas.json")).unwrap()).unwrap()
}

async fn refused(engine: &Arc<Engine>, name: &str, args: Value) -> String {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], true, "{result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn assets_are_kept_once_under_a_plain_name() {
    let (dir, engine) = project().await;
    let root = dir.path();
    put(root, "in/Team Lunch (2).PNG", PNG);
    put(root, "in/copy.png", PNG);
    put(root, "in/other/team-lunch-2.svg", b"<svg viewBox='0 0 30 20'/>");
    put(root, "in/notes.txt", b"words");
    let files =
        ["in/Team Lunch (2).PNG", "in/copy.png", "in/other/team-lunch-2.svg", "in/notes.txt"];
    let out = ok(&engine, "add_asset", json!({ "path": "d", "files": files })).await;
    let added = &out["added"];
    assert_eq!(added[0]["src"], "assets/team-lunch-2.png");
    assert_eq!(added[0]["import"], "import picture from '../assets/team-lunch-2.png';");
    assert_eq!((&added[0]["width"], &added[0]["kind"]), (&json!(1), &json!("image")));
    assert_eq!(added[1]["src"], added[0]["src"], "the same picture is stored once");
    assert_eq!(added[2]["src"], "assets/team-lunch-2.svg");
    assert_eq!((&added[2]["width"], &added[2]["height"]), (&json!(30), &json!(20)));
    assert!(out["failed"][0]["problem"].as_str().unwrap().contains("reference"), "{out}");
    assert_eq!(std::fs::read(root.join("d/assets/team-lunch-2.png")).unwrap(), PNG);
    assert!(root.join("in/copy.png").exists(), "what was given stays");

    // Another picture of the same name gets a name of its own.
    let (status, out) =
        upload(&engine, "asset?design=d&name=team-lunch-2.svg", b"<svg width='1' height='1'/>")
            .await;
    assert_eq!((status, &out["src"]), (200, &json!("assets/team-lunch-2-2.svg")));

    let elsewhere = tempfile::tempdir().unwrap();
    put(elsewhere.path(), "a.png", PNG);
    let file = elsewhere.path().join("a.png");
    let why = refused(&engine, "add_asset", json!({ "path": "d", "files": [file] })).await;
    assert!(why.contains("outside the project"), "{why}");
    let why = refused(&engine, "add_asset", json!({ "path": "d", "files": ["in"] })).await;
    assert!(why.contains("folder"), "{why}");
}

#[tokio::test]
async fn a_board_takes_assets_but_no_references() {
    let (dir, engine) = project().await;
    ok(&engine, "open_board", json!({ "path": "boards/b" })).await;
    put(dir.path(), "a.png", PNG);
    let (status, out) = upload(&engine, "asset?path=boards/b&name=a.png", PNG).await;
    assert_eq!((status, &out["src"]), (200, &json!("assets/a.png")));
    assert!(dir.path().join("boards/b/assets/a.png").is_file());
    let (status, head, _) =
        send(&engine, "GET /api/design/asset?design=boards/b&src=assets/a.png", None).await;
    assert!(status == 200 && head.contains("image/png"), "{head}");
    let args = json!({ "path": "boards/b", "files": ["a.png"] });
    assert!(refused(&engine, "add_reference", args).await.contains("no references"));
    let (status, _) = upload(&engine, "reference?design=boards/b&name=a.png", PNG).await;
    assert_eq!(status, 404);
}

#[tokio::test]
async fn references_are_read_listed_and_cited() {
    let (dir, engine) = project().await;
    let root = dir.path();
    put(root, "Flow sketch.png", PNG);
    put(root, "Limits.csv", b"team,limit\nOps,500\n");
    let args = json!({ "path": "d", "files": ["Flow sketch.png", "Limits.csv"] });
    let out = ok(&engine, "add_reference", args.clone()).await;
    let (sketch, limits) = (&out["added"][0], &out["added"][1]);
    assert_eq!((&sketch["id"], &sketch["kind"]), (&json!("flow-sketch"), &json!("picture")));
    assert_eq!((&limits["id"], &limits["kind"]), (&json!("limits"), &json!("text")));
    assert_eq!(std::fs::read(sketch["file"].as_str().unwrap()).unwrap(), PNG);
    assert!(
        Path::new(limits["file"].as_str().unwrap()).ends_with("d/references/limits/original.csv")
    );
    let saved = manifest(root);
    let places: Vec<_> = saved["references"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["x"].clone(), r["y"].clone()))
        .collect();
    assert_eq!(places, [(json!(-440), json!(0)), (json!(-440), json!(64))]);

    let again = ok(&engine, "add_reference", args).await;
    assert!(again["added"][0]["note"].is_string(), "{again}");
    assert_eq!(manifest(root)["references"].as_array().unwrap().len(), 2);

    let cites = json!([{ "reference": "flow-sketch", "at": "Left", "used": "The three columns" }]);
    let board = json!({ "name": "Inbox", "cites": cites });
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": [board] })).await;
    assert_eq!(manifest(root)["artboards"][0]["cites"], cites);
    let args = json!({ "path": "d", "artboard": "inbox", "cites": [{ "reference": "limits" }],
        "source": "export default function Inbox() { return <p>500</p>; }" });
    ok(&engine, "write_artboard", args).await;
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let cited: Vec<_> =
        outline["references"].as_array().unwrap().iter().map(|r| r["cited_by"].clone()).collect();
    assert_eq!(cited, [json!([]), json!(["inbox"])]);
    let args = json!({ "path": "d", "artboard": "inbox", "cites": [{ "reference": "nope" }] });
    let why = refused(&engine, "update_artboard", args).await;
    assert!(why.contains("`flow-sketch`, `limits`"), "{why}");
}

#[tokio::test]
async fn a_dropped_document_waits_for_the_page_to_put_it_on_the_canvas() {
    let (dir, engine) = project().await;
    let root = dir.path();
    let route = "reference?design=d&name=Brand%20guide.md";
    let (status, out) = upload(&engine, route, b"# Blue is for actions").await;
    assert_eq!((status, &out["known"]), (200, &json!(false)));
    let entry = out["reference"].clone();
    assert_eq!((&entry["id"], &entry["name"]), (&json!("brand-guide"), &json!("Brand guide.md")));
    assert!(manifest(root).get("references").is_none(), "the page adds it, so it can be undone");
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert!(outline["problems"].to_string().contains("references/brand-guide/"), "{outline}");

    let live = engine.docs.open("design:d").await.unwrap();
    let set = |value: Option<&Value>| {
        let doc = live.doc();
        let mut txn = doc.transact_mut();
        let map = txn.get_or_insert_map(live::REFERENCES);
        match value {
            Some(value) => drop(map.insert(&mut txn, "brand-guide", value.to_string())),
            None => drop(map.remove(&mut txn, "brand-guide")),
        }
    };
    let file = root.join("d/references/brand-guide/original.md");
    set(Some(&entry));
    engine.docs.flush("design:d").await.unwrap();
    assert_eq!(manifest(root)["references"][0]["id"], "brand-guide");
    // Taken off the canvas its files go too, and an undo brings them back.
    set(None);
    engine.docs.flush("design:d").await.unwrap();
    assert!(!file.exists() && manifest(root).get("references").is_none());
    set(Some(&entry));
    engine.docs.flush("design:d").await.unwrap();
    assert_eq!(std::fs::read(&file).unwrap(), b"# Blue is for actions");

    // A new file never takes the id of one that can still come back.
    set(None);
    engine.docs.flush("design:d").await.unwrap();
    let (_, out) = upload(&engine, route, b"# Green is for actions").await;
    assert_eq!(out["reference"]["id"], "brand-guide-2");
    set(Some(&entry));
    engine.docs.flush("design:d").await.unwrap();
    assert_eq!(std::fs::read(&file).unwrap(), b"# Blue is for actions");

    let src = "references/brand-guide/original.md";
    let (status, _, body) =
        send(&engine, &format!("GET /api/design/asset?design=d&src={src}"), None).await;
    assert_eq!((status, body.as_str()), (200, "# Blue is for actions"));
    for src in ["references/../canvas.json", "canvas.json", "references/"] {
        let (status, ..) =
            send(&engine, &format!("GET /api/design/asset?design=d&src={src}"), None).await;
        assert_eq!(status, 404, "{src}");
    }
}

#[tokio::test]
async fn pictures_that_come_together_under_one_name_are_all_kept() {
    let (dir, engine) = project().await;
    let send = async |n: usize| {
        let svg = format!("<svg viewBox='0 0 {n} 9'/>");
        let (_, out) = upload(&engine, "asset?design=d&name=image.svg", svg.as_bytes()).await;
        (svg, out["src"].as_str().unwrap().to_string())
    };
    let all = tokio::join!(send(1), send(2), send(3), send(4), send(5), send(6));
    for (svg, src) in [all.0, all.1, all.2, all.3, all.4, all.5] {
        assert_eq!(std::fs::read_to_string(dir.path().join("d").join(src)).unwrap(), svg);
    }
}

#[tokio::test]
async fn a_reference_only_names_a_file_in_its_own_folder() {
    let (dir, engine) = project().await;
    let root = dir.path();
    put(root, "secret.txt", b"hush");
    put(root, "d/references/b/original.md", b"other");
    let live = engine.docs.open("design:d").await.unwrap();
    for file in ["/dev/zero", "references/a/../../../secret.txt", "references/b/original.md"] {
        let entry = json!({ "id": "a", "name": "a", "kind": "text", "file": file,
            "x": 0, "y": 0, "width": 9, "height": 9 });
        {
            let doc = live.doc();
            let mut txn = doc.transact_mut();
            let map = txn.get_or_insert_map(live::REFERENCES);
            map.insert(&mut txn, "a", entry.to_string());
        }
        let out = ok(&engine, "read_design", json!({ "path": "d" })).await;
        assert_eq!(out["references"][0]["file"], Value::Null, "{file}");
        assert!(out["problems"].to_string().contains("not in its own folder"), "{out}");
        put(root, "a.md", b"hush");
        ok(&engine, "add_reference", json!({ "path": "d", "files": ["a.md"] })).await;
    }

    // Nor through a link in that folder.
    let own = root.join("d/references/linked");
    std::fs::create_dir_all(&own).unwrap();
    support::link("../b/original.md", own.join("original.md"));
    support::link("../b", own.join("pictures"));
    // This one's own folder is the link, to a folder outside the project.
    let elsewhere = tempfile::tempdir().unwrap();
    put(elsewhere.path(), "pictures/1.png", PNG);
    support::link(elsewhere.path(), root.join("d/references/away"));
    {
        let doc = live.doc();
        let mut txn = doc.transact_mut();
        let map = txn.get_or_insert_map(live::REFERENCES);
        for id in ["linked", "away"] {
            let entry = json!({ "id": id, "name": "a", "kind": "text", "x": 0, "y": 0,
                "file": format!("references/{id}/original.md"), "width": 9, "height": 9 });
            map.insert(&mut txn, id, entry.to_string());
        }
    }
    let out = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let all = out["references"].as_array().unwrap();
    for id in ["linked", "away"] {
        let one = all.iter().find(|r| r["id"] == id).unwrap();
        assert_eq!((&one["file"], &one["pictures"]), (&Value::Null, &Value::Null), "{one}");
    }
}

#[tokio::test]
async fn a_long_name_keeps_its_ending() {
    let (_dir, engine) = project().await;
    let route = format!("reference?design=d&name={}.md", "a".repeat(140));
    let (status, out) = upload(&engine, &route, b"# Hi").await;
    assert_eq!(status, 200, "{out}");
    let name = out["reference"]["name"].as_str().unwrap();
    assert!(name.len() == 120 && name.ends_with("aa.md"), "{name}");
}

#[tokio::test]
async fn a_file_that_cannot_be_used_is_refused_with_the_reason() {
    let (_dir, engine) = project().await;
    let (status, out) =
        upload(&engine, "reference?design=d&name=a.jpg", b"\0\0\0\x18ftypheic").await;
    assert_eq!(status, 422);
    assert!(out["message"].as_str().unwrap().contains("HEIC"), "{out}");
    let (status, out) = upload(&engine, "reference?design=d&name=a.pdf", b"%PDF-1.7 no more").await;
    assert_eq!(status, 422);
    assert!(out["message"].as_str().unwrap().contains("damaged"), "{out}");
    let (status, _) = upload(&engine, "reference?design=nope&name=a.png", PNG).await;
    assert_eq!(status, 404);
}

#[tokio::test]
async fn a_film_can_be_read_in_parts() {
    let (_dir, engine) = project().await;
    let film = b"\0\0\0\x18ftypisom0123456789";
    let (_, out) = upload(&engine, "asset?design=d&name=a.mp4", film).await;
    assert_eq!((&out["kind"], &out["width"]), (&json!("video"), &Value::Null));
    let part = async |range: &str| {
        let request = "GET /api/design/asset?design=d&src=assets/a.mp4";
        // The header goes in with the request line, which `send` writes first.
        let request = format!("{request} HTTP/1.1\r\nRange: {range}\r\nX-Rest:");
        let (status, head, body) = send(&engine, &request, None).await;
        let at = head.lines().find_map(|l| l.strip_prefix("content-range: ").map(String::from));
        (status, at.unwrap_or_default(), body)
    };
    assert_eq!(part("bytes=12-15").await, (206, "bytes 12-15/22".into(), "0123".into()));
    assert_eq!(part("bytes=18-").await, (206, "bytes 18-21/22".into(), "6789".into()));
    assert_eq!(part("bytes=-2").await, (206, "bytes 20-21/22".into(), "89".into()));
    assert_eq!(part("bytes=22-").await.0, 416);
}
