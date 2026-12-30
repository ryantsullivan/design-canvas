//! The design module inside a real engine, driven over MCP the way Claude Code drives it.

mod support;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::live;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok};

async fn refused(engine: &Arc<Engine>, name: &str, args: Value) -> String {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], true, "{name}: {result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

async fn wait_for(what: &str, mut check: impl FnMut() -> bool) {
    for _ in 0..80 {
        if check() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("timed out: {what}");
}

fn file(root: &Path, name: &str) -> String {
    std::fs::read_to_string(root.join(name)).unwrap_or_default()
}

/// A project with the design `d`, and in it the artboard `inbox` with this source.
async fn project(source: &str) -> (tempfile::TempDir, Arc<Engine>, String) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let args = json!({ "path": "d", "artboards": [{ "name": "Inbox", "source": source }] });
    let added = ok(&engine, "add_artboard", args).await;
    let version = added["added"][0]["version"].as_str().unwrap().to_string();
    (dir, engine, version)
}

#[tokio::test]
async fn a_new_design_opens_lists_and_reads_back() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    let path = "designs/approvals-inbox";
    let made = ok(&engine, "open_design", json!({ "path": path })).await;
    assert_eq!((&made["created"], &made["title"]), (&json!(true), &json!("Approvals inbox")));
    assert!(
        Path::new(made["kit_folder"].as_str().unwrap()).file_name().unwrap() == ".kit",
        "{made}"
    );
    let link = made["link"].as_str().unwrap();
    assert!(link.contains("doc=design%3Adesigns/approvals-inbox"), "{link}");

    let flow = json!({ "path": path, "artboards": [
        { "name": "Inbox", "width": 390, "height": 844, "fidelity": "wireframe" },
        { "name": "Request", "width": 390, "height": 844 },
        { "name": "Inbox, empty", "kind": "state", "of": "inbox", "state": "empty" },
    ] });
    let added = ok(&engine, "add_artboard", flow).await["added"].clone();
    let place = |n: usize| (added[n]["id"].clone(), added[n]["x"].clone(), added[n]["y"].clone());
    assert_eq!(place(0), (json!("inbox"), json!(0), json!(0)));
    assert_eq!(place(1), (json!("request"), json!(470), json!(0)));
    assert_eq!(place(2), (json!("inbox-empty"), json!(0), json!(964)));
    assert_eq!(added[2]["width"], 390, "a state has the size of its screen");
    assert_eq!(added[2]["fidelity"], "wireframe");

    // Everything is on disk when the call answers.
    let folder = dir.path().join(path);
    assert!(file(&folder, "artboards/inbox-empty.tsx").contains("function InboxEmpty()"));
    assert!(file(&folder, "canvas.json").contains("\"id\": \"request\""));

    let again = ok(&engine, "open_design", json!({ "path": format!("./{path}/") })).await;
    assert_eq!(again["created"], false);
    assert_eq!(again["artboards"].as_array().unwrap().len(), 3);
    assert_eq!(engine.docs.keys().len(), 1, "one design opens once, however it is spelled");
    let listed = ok(&engine, "list_designs", json!({})).await;
    let expected =
        json!([{ "path": path, "title": "Approvals inbox", "artboards": 3, "review": "draft" }]);
    assert_eq!(listed["designs"], expected);
    let views = engine.modules[0].embed_views(&engine, path).await.unwrap();
    assert_eq!((views.len(), views[1].title.as_str()), (3, "Request"));
}

#[tokio::test]
async fn paths_outside_the_project_and_unknown_designs_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    for path in ["../x", "/tmp/x", ".", ".git/x", ""] {
        let why = refused(&engine, "open_design", json!({ "path": path })).await;
        assert!(why.contains("inside the project"), "{path}: {why}");
    }
    assert!(refused(&engine, "read_design", json!({ "path": "d" })).await.contains("open_design"));

    // A link that leads out of the project, to a design or to an empty folder.
    let elsewhere = tempfile::tempdir().unwrap();
    support::link(elsewhere.path(), dir.path().join("link"));
    refused(&engine, "open_design", json!({ "path": "link/new" })).await;
    assert_eq!(std::fs::read_dir(elsewhere.path()).unwrap().count(), 0, "nothing is made there");
    let there = r#"{"version":1,"title":"x","artboards":[]}"#;
    std::fs::write(elsewhere.path().join("canvas.json"), there).unwrap();
    assert!(!engine.modules[0].owns("link"));
    refused(&engine, "open_design", json!({ "path": "link" })).await;
}

#[tokio::test]
async fn writes_are_checked_against_the_version_they_are_based_on() {
    let source = "one\ntwo\nthree\nfour\nfive\n";
    let (dir, engine, version) = project(source).await;
    let write = |source: &str, based_on: Option<&str>| {
        let mut args = json!({ "path": "d", "artboard": "inbox", "source": source });
        if let Some(v) = based_on {
            args["based_on"] = json!(v);
        }
        args
    };
    assert!(refused(&engine, "write_artboard", write("x", None)).await.contains("based_on"));
    assert!(refused(&engine, "write_artboard", write("x", Some("nope"))).await.contains("nope"));

    // The person changes the last line on the page, and Claude the first, from what it read before.
    let live = engine.docs.open("design:d").await.unwrap();
    let person = source.replace("five", "FIVE");
    live::set_source(&mut live.doc().transact_mut(), "inbox", &person);
    let claude = write(&source.replace("one", "ONE"), Some(&version));
    let out = ok(&engine, "write_artboard", claude).await;
    assert!(out["merged"].is_string(), "{out}");
    let both = "ONE\ntwo\nthree\nfour\nFIVE\n";
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), both);

    // The same line, from the old version: refused, and nothing changes.
    let clash = write(&source.replace("five", "5"), Some(&version));
    assert!(refused(&engine, "write_artboard", clash).await.contains("same lines"));
    let now = ok(&engine, "read_design", json!({ "path": "d", "artboard": "inbox" })).await;
    assert_eq!((&now["version"], &now["source"]), (&out["version"], &json!(both)));
}

#[tokio::test]
async fn a_version_claude_has_not_read_is_no_base_for_a_write() {
    let (dir, engine, _) = project("one\ntwo\n").await;
    let live = engine.docs.open("design:d").await.unwrap();
    live::set_source(&mut live.doc().transact_mut(), "inbox", "one\nTWO\n");
    // From the outline, and from an edit elsewhere in code that changed meanwhile.
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let edit = json!({ "path": "d", "artboard": "inbox", "find": "one", "replace": "1" });
    let edited = ok(&engine, "propose_edit", edit).await;
    assert!(edited["note"].is_string(), "{edited}");
    for version in [&outline["artboards"][0]["version"], &edited["version"]] {
        let args = json!({ "path": "d", "artboard": "inbox", "source": "x", "based_on": version });
        assert!(refused(&engine, "write_artboard", args).await.contains("read"));
    }
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), "1\nTWO\n");
}

#[tokio::test]
async fn an_edit_needs_code_that_is_found_once() {
    let (dir, engine, _) = project("a b\nb c\n").await;
    let edit =
        |find: &str| json!({ "path": "d", "artboard": "inbox", "find": find, "replace": "$1" });
    assert!(refused(&engine, "propose_edit", edit("z")).await.contains("not in `inbox`"));
    assert!(refused(&engine, "propose_edit", edit("b")).await.contains("2 times"));
    ok(&engine, "propose_edit", edit("a b\n")).await;
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), "$1b c\n");
}

#[tokio::test]
async fn artboards_change_and_go_with_what_points_at_them() {
    let (dir, engine, _) = project("keep me\n").await;
    let two = json!({ "path": "d", "artboards": [
        { "name": "Detail" }, { "name": "Other", "kind": "variant", "of": "inbox" }] });
    ok(&engine, "add_artboard", two).await;
    let moved = json!({ "path": "d", "artboard": "detail", "name": "Request", "y": -40.5 });
    let moved = ok(&engine, "update_artboard", moved).await["artboard"].clone();
    assert_eq!((&moved["name"], &moved["y"]), (&json!("Request"), &json!(-40.5)));
    for (key, value) in
        [("width", json!(0)), ("kind", json!("blob")), ("of", json!("detail")), ("x", json!("1"))]
    {
        let mut args = json!({ "path": "d", "artboard": "detail" });
        args[key] = value;
        refused(&engine, "update_artboard", args).await;
    }

    let live = engine.docs.open("design:d").await.unwrap();
    {
        let mut txn = live.doc().transact_mut();
        let flows = txn.get_or_insert_map(live::FLOWS);
        let flow = json!({ "id": "f", "from": { "artboard": "detail" }, "to": "inbox" });
        flows.insert(&mut txn, "f", flow.to_string());
        let tweaks = txn.get_or_insert_map(live::TWEAKS);
        tweaks.insert(&mut txn, "inbox/gap", "8");
    }
    let gone = ok(&engine, "remove_artboard", json!({ "path": "d", "artboard": "inbox" })).await;
    assert_eq!(gone["flows_removed"], 1);
    assert_eq!(file(dir.path(), gone["copy"].as_str().unwrap()), "keep me\n");
    assert!(!dir.path().join("d/artboards/inbox.tsx").exists());
    let left = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!((&left["flows"], &left["tweaks"]), (&json!([]), &json!({})));
    assert_eq!(left["problems"], json!([]));
}

#[tokio::test]
async fn one_bad_artboard_in_a_list_adds_none() {
    let (dir, engine, _) = project("x\n").await;
    std::fs::write(dir.path().join("d/artboards/loose.tsx"), "mine\n").unwrap();
    for id in ["inbox", "../up", "Bad"] {
        let list = json!([{ "name": "Good" }, { "name": "Bad", "id": id }]);
        refused(&engine, "add_artboard", json!({ "path": "d", "artboards": list })).await;
    }
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!(outline["artboards"].as_array().unwrap().len(), 1);
    assert!(outline["problems"].to_string().contains("loose.tsx` is not on"), "{outline}");
    let other = json!([{ "name": "Loose", "id": "loose", "source": "other" }]);
    refused(&engine, "add_artboard", json!({ "path": "d", "artboards": other })).await;
    // A file that is already there is taken on as it is, and a made-up id never takes it over.
    let list = json!([{ "name": "Loose" }, { "name": "Mine", "id": "loose" }]);
    let added = ok(&engine, "add_artboard", json!({ "path": "d", "artboards": list })).await;
    assert_eq!(added["added"][0]["id"], "loose-2");
    assert_eq!(file(dir.path(), "d/artboards/loose.tsx"), "mine\n");
}

#[tokio::test]
async fn page_edits_save_and_disk_edits_merge() {
    let (dir, engine, _) = project("one\ntwo\nthree\n").await;
    let live = engine.docs.open("design:d").await.unwrap();
    let read = || live::read(&live.doc().transact(), None).unwrap();
    let set = |to: &str| live::set_source(&mut live.doc().transact_mut(), "inbox", to);
    let inbox = || file(dir.path(), "d/artboards/inbox.tsx");

    set("one\ntwo\nTHREE\n");
    wait_for("the page's edit on disk", || inbox() == "one\ntwo\nTHREE\n").await;

    // An edit on disk, while the page has one that is not saved yet: both stay.
    set("one\ntwo\nTHREE!\n");
    std::fs::write(dir.path().join("d/artboards/inbox.tsx"), "ONE\ntwo\nTHREE\n").unwrap();
    let both = "ONE\ntwo\nTHREE!\n";
    wait_for("both edits", || read().sources["inbox"] == both && inbox() == both).await;

    // A new artboard written on disk by hand appears.
    let mut manifest: Value = serde_json::from_str(&file(dir.path(), "d/canvas.json")).unwrap();
    std::fs::write(dir.path().join("d/artboards/new.tsx"), "new\n").unwrap();
    let new = json!({ "id": "new", "name": "New", "x": 0, "y": 0, "width": 9, "height": 9 });
    manifest["artboards"].as_array_mut().unwrap().insert(0, new);
    manifest["later"] = json!({ "z": 1, "a": 2 });
    std::fs::write(dir.path().join("d/canvas.json"), manifest.to_string()).unwrap();
    wait_for("the new artboard", || {
        let now = read();
        now.manifest.artboards[0].id == "new" && now.sources.len() == 2
    })
    .await;
    // A file halfway through a checkout is gone for a moment; the artboard's code stays.
    std::fs::remove_file(dir.path().join("d/artboards/new.tsx")).unwrap();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(read().sources["new"], "new\n");
    // No value of canvas.json changed, so its bytes are still the ones written by hand.
    set("x\n");
    engine.docs.flush("design:d").await.unwrap();
    assert_eq!(file(dir.path(), "d/canvas.json"), manifest.to_string());
    assert_eq!(file(dir.path(), "d/artboards/new.tsx"), "new\n");
}

#[tokio::test]
async fn a_broken_canvas_json_is_left_alone_and_said() {
    let (dir, engine, _) = project("one\n").await;
    let good = file(dir.path(), "d/canvas.json");
    let path = dir.path().join("d/canvas.json");
    let live = engine.docs.open("design:d").await.unwrap();
    std::fs::write(&path, "<<<<<<< ours").unwrap();
    live::set_source(&mut live.doc().transact_mut(), "inbox", "two\n");
    let mut said = Value::Null;
    for _ in 0..40 {
        said = ok(&engine, "read_design", json!({ "path": "d" })).await["problems"].clone();
        if said.to_string().contains("canvas.json") {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(said.to_string().contains("canvas.json"), "{said}");
    // The last save when the engine stops keeps the code and does not write over the file.
    engine.docs.flush_all().await;
    assert_eq!(file(dir.path(), "d/canvas.json"), "<<<<<<< ours");
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), "two\n");

    let saves = live.save_count();
    std::fs::write(&path, &good).unwrap();
    // Counted when it is done. Nothing is marked unsaved while a save is still running.
    wait_for("the save after the fix", || live.save_count() > saves).await;
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert!(!outline["problems"].to_string().contains("canvas.json"), "{outline}");
}

#[tokio::test]
async fn a_page_cannot_name_a_file_outside_the_design() {
    let (dir, engine, _) = project("one\n").await;
    let live = engine.docs.open("design:d").await.unwrap();
    {
        let mut txn = live.doc().transact_mut();
        let board = json!({ "id": "x", "name": "x", "x": 0, "y": 0, "width": 9, "height": 9 });
        let boards = txn.get_or_insert_map(live::ARTBOARDS);
        boards.insert(&mut txn, "../../up", board.to_string());
        live::set_source(&mut txn, "../../up", "out\n");
    }
    assert!(engine.docs.flush("design:d").await.is_err());
    assert!(!dir.path().join("up.tsx").exists());
}

#[tokio::test]
async fn search_and_selection_find_the_place() {
    let (_dir, engine, _) = project("<Text>Waiting for YOU</Text>\n").await;
    let found = ok(&engine, "search_designs", json!({ "query": "waiting for you" })).await;
    let code = "<Text>Waiting for YOU</Text>";
    let expected = json!([{ "path": "d", "artboard": "inbox", "line": 1, "code": code }]);
    assert_eq!(found["found"], expected);
    assert_eq!(ok(&engine, "get_selection", json!({})).await["selection"], Value::Null);
    let live = engine.docs.open("design:d").await.unwrap();
    let state = json!({ "selection": { "artboard": "inbox", "elements": ["title"], "at": 5 } });
    live.awareness().set_local_state(state).unwrap();
    let selection = ok(&engine, "get_selection", json!({ "path": "d" })).await["selection"].clone();
    assert_eq!((&selection["path"], &selection["elements"]), (&json!("d"), &json!(["title"])));
}

#[tokio::test]
async fn code_merges_and_new_artboards_stay_while_canvas_json_is_broken() {
    let (dir, engine, _) = project("one\ntwo\nthree\n").await;
    let live = engine.docs.open("design:d").await.unwrap();
    let good = file(dir.path(), "d/canvas.json");
    // A pull leaves merge markers in one file and new code in the other, while the page types and
    // Claude adds an artboard.
    std::fs::write(dir.path().join("d/canvas.json"), "<<<<<<< ours").unwrap();
    std::fs::write(dir.path().join("d/artboards/inbox.tsx"), "ONE\ntwo\nthree\n").unwrap();
    live::set_source(&mut live.doc().transact_mut(), "inbox", "one\ntwo\nTHREE\n");
    let new = json!({ "path": "d", "artboards": [{ "name": "New", "source": "new\n" }] });
    assert!(refused(&engine, "add_artboard", new).await.contains("not saved yet"));
    engine.docs.flush_all().await;
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), "ONE\ntwo\nTHREE\n");
    assert_eq!(file(dir.path(), "d/artboards/new.tsx"), "new\n");
    // The new artboard goes on changing, and each change is saved.
    live::set_source(&mut live.doc().transact_mut(), "new", "newer\n");
    engine.docs.flush_all().await;
    assert_eq!(file(dir.path(), "d/artboards/new.tsx"), "newer\n");

    let saves = live.save_count();
    std::fs::write(dir.path().join("d/canvas.json"), good).unwrap();
    // Counted when it is done. Nothing is marked unsaved while a save is still running.
    wait_for("the save after the fix", || live.save_count() > saves).await;
    let now = live::read(&live.doc().transact(), None).unwrap();
    assert_eq!(now.sources["new"], "newer\n");
    assert!(file(dir.path(), "d/canvas.json").contains("\"new\""));
}

#[tokio::test]
async fn an_open_design_outlives_a_missing_canvas_json() {
    let (dir, engine, _) = project("one\n").await;
    std::fs::remove_file(dir.path().join("d/canvas.json")).unwrap();
    let again = ok(&engine, "open_design", json!({ "path": "d" })).await;
    assert_eq!((&again["created"], &again["artboards"][0]["id"]), (&json!(false), &json!("inbox")));
    assert!(file(dir.path(), "d/canvas.json").contains("inbox"));
}

#[tokio::test]
async fn an_artboard_removed_here_and_moved_on_disk_stays_removed() {
    let (dir, engine, _) = project("one\n").await;
    let moved = file(dir.path(), "d/canvas.json").replace("\"x\": 0", "\"x\": 50");
    std::fs::write(dir.path().join("d/canvas.json"), moved).unwrap();
    ok(&engine, "remove_artboard", json!({ "path": "d", "artboard": "inbox" })).await;
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!((&outline["artboards"], &outline["problems"]), (&json!([]), &json!([])));
    assert!(!dir.path().join("d/artboards/inbox.tsx").exists());
}

#[test]
fn two_loads_of_one_design_keep_their_own_base() {
    use canvas_engine::{Persist, yrs::Doc};
    let dir = tempfile::tempdir().unwrap();
    let store = design_canvas::store::DesignStore::new(dir.path().to_path_buf());
    let board = json!({ "id": "a", "name": "A", "x": 0, "y": 0, "width": 9, "height": 9 });
    let manifest = json!({ "version": 1, "title": "x", "artboards": [board] });
    std::fs::create_dir_all(dir.path().join("d/artboards")).unwrap();
    std::fs::write(dir.path().join("d/canvas.json"), manifest.to_string()).unwrap();
    let code = dir.path().join("d/artboards/a.tsx");
    std::fs::write(&code, "old\n").unwrap();
    let (kept, dropped) = (Doc::new(), Doc::new());
    store.load("d", &kept).unwrap();
    std::fs::write(&code, "new\n").unwrap();
    store.load("d", &dropped).unwrap();
    store.merge_from_disk("d", &kept, &[]).unwrap();
    assert_eq!(live::source(&kept.transact(), "a").as_deref(), Some("new\n"));
}

#[tokio::test]
async fn links_out_of_the_project_are_not_followed() {
    let (dir, engine, _) = project("one\n").await;
    let elsewhere = tempfile::tempdir().unwrap();
    std::fs::write(elsewhere.path().join("secret.tsx"), "secret").unwrap();
    let link = |from: &Path, to: &str| support::link(from, dir.path().join(to));
    link(&elsewhere.path().join("secret.tsx"), "d/artboards/loose.tsx");
    let loose = json!({ "path": "d", "artboards": [{ "name": "Loose", "id": "loose" }] });
    assert!(refused(&engine, "add_artboard", loose).await.contains("outside the project"));

    std::fs::create_dir(dir.path().join("e")).unwrap();
    link(elsewhere.path(), "e/artboards");
    ok(&engine, "open_design", json!({ "path": "e" })).await;
    let new = json!({ "path": "e", "artboards": [{ "name": "New" }] });
    refused(&engine, "add_artboard", new).await;
    assert_eq!(std::fs::read_dir(elsewhere.path()).unwrap().count(), 1);
}

const INBOX: &str = "import { Text } from '@kit';

export default function Inbox({ size = 'md' }) {
  return (
    <main>
      <Text size={size}>Waiting for you</Text>
      <Text size=\"sm\">Nothing else</Text>
    </main>
  );
}
";

#[tokio::test]
async fn a_write_answers_with_what_is_wrong_in_the_code() {
    let (_dir, engine, version) = project(INBOX).await;
    let args = json!({ "path": "d", "artboard": "inbox", "find": "</main>", "replace": "</div>" });
    let broken = ok(&engine, "propose_edit", args).await;
    let error = broken["errors"][0].as_str().unwrap();
    assert!(error.contains("Line 8") && error.contains("</div>"), "{error}");
    let problems = ok(&engine, "read_design", json!({ "path": "d" })).await["problems"].clone();
    assert!(problems[0].as_str().unwrap().contains("inbox.tsx` does not compile"), "{problems}");

    let write = |source: String| {
        let args = json!({ "path": "d", "artboard": "inbox", "source": source, "based_on": broken["version"] });
        ok(&engine, "write_artboard", args)
    };
    let odd =
        "import _ from 'lodash';\nimport a from '../assets/a.png';\nexport const b = [_, a];\n";
    let errors = write(odd.into()).await["errors"].to_string();
    for part in ["cannot import `lodash`", "no file `assets/a.png`", "default export"] {
        assert!(errors.contains(part), "{part}: {errors}");
    }
    let good = json!({ "path": "d", "artboards": [{ "name": "Good", "source": INBOX }] });
    assert_eq!(ok(&engine, "add_artboard", good).await["added"][0]["errors"], json!([]));
    assert!(!version.is_empty());
}

#[tokio::test]
async fn one_element_changes_through_the_syntax_tree() {
    let (dir, engine, _) = project(INBOX).await;
    let read = json!({ "path": "d", "artboard": "inbox", "elements": true });
    let elements = ok(&engine, "read_design", read).await["elements"].clone();
    let texts: Vec<&Value> =
        elements.as_array().unwrap().iter().filter(|e| e["name"] == "Text").collect();
    assert_eq!((&texts[1]["text"], &texts[1]["line"]), (&json!("Nothing else"), &json!(7)));

    let args = json!({ "path": "d", "artboard": "inbox", "element": texts[1]["id"],
        "text": "All done", "props": { "size": "lg" }, "style": { "opacity": 0.5 } });
    let out = ok(&engine, "set_props", args).await;
    assert_eq!((&out["errors"], &out["element"]), (&json!([]), &texts[1]["id"]));
    let source = file(dir.path(), "d/artboards/inbox.tsx");
    assert!(
        source.contains(r#"<Text size="lg" style={{ opacity: 0.5 }}>All done</Text>"#),
        "{source}"
    );
    // Claude knows the result, so it can write on top of it.
    let args =
        json!({ "path": "d", "artboard": "inbox", "source": INBOX, "based_on": out["version"] });
    ok(&engine, "write_artboard", args).await;

    let from_code = json!({ "path": "d", "artboard": "inbox", "element": texts[0]["id"], "props": { "size": "lg" } });
    assert!(refused(&engine, "set_props", from_code).await.starts_with("Nothing changed."));
    let nothing = json!({ "path": "d", "artboard": "inbox", "element": texts[0]["id"] });
    refused(&engine, "set_props", nothing).await;
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), INBOX);

    let live = engine.docs.open("design:d").await.unwrap();
    let state =
        json!({ "selection": { "artboard": "inbox", "elements": [texts[0]["id"]], "at": 5 } });
    live.awareness().set_local_state(state).unwrap();
    let selection = ok(&engine, "get_selection", json!({})).await["selection"].clone();
    assert_eq!(selection["code"], json!([texts[0]]));
}

#[tokio::test]
async fn a_kit_that_is_not_there_is_said_with_the_folder_of_its_stand_in() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    let made = ok(&engine, "open_design", json!({ "path": "d", "kit": "northwind" })).await;
    assert!(made["problems"].to_string().contains("`northwind` is not installed"), "{made}");
    assert_eq!(made["kit"], "northwind");
    assert!(Path::new(made["kit_folder"].as_str().unwrap()).file_name().unwrap() == ".kit");

    // The starter kit itself, not built.
    std::fs::remove_file(dir.path().join(".kit/dist/kit.js")).unwrap();
    let made = ok(&engine, "open_design", json!({ "path": "e" })).await;
    assert!(made["problems"].to_string().contains("no file `dist/kit.js`"), "{made}");
}

#[tokio::test]
async fn a_tweak_that_cannot_be_a_control_is_a_warning() {
    let source = |tweaks: &str| {
        format!(
            "export const tweaks = {{ {tweaks} }};\nexport default function A() {{ return <p />; }}\n"
        )
    };
    let good = "gap: { type: 'slider', label: 'Gap', min: 0, max: 8, value: 4 }, \
        look: { type: 'select', options: ['a', 2], value: 2 }, \
        tone: { type: 'color', value: 'var(--color-accent)' }, on: { type: 'toggle', value: true }, \
        fade: { type: 'slider', min: 0, max: 1, value: 0.35 }";
    let (_dir, engine, version) = project(&source(good)).await;
    let bad = [
        ("{ type: 'slider', value: 1 }", "needs the numbers"),
        ("{ type: 'slider', min: 8, max: 0, value: 1 }", "not below"),
        ("{ type: 'slider', min: 0, max: 8, value: 9 }", "not between"),
        ("{ type: 'slider', min: 0, max: 8, value: 1, step: 0 }", "above 0"),
        ("{ type: 'slider', min: 0, max: 8, value: 1, step: 2 }", "whole number of steps"),
        ("{ type: 'select', value: 'a' }", "a list of `options`"),
        ("{ type: 'select', options: ['a'], value: 'b' }", "not one of its"),
        ("{ type: 'select', options: ['a', {}], value: 'a' }", "not all plain"),
        ("{ type: 'color', value: 1 }", "not a color"),
        ("{ type: 'toggle', value: 1 }", "not true or false"),
        ("{ type: 'dial', value: 1 }", "its `type` is not"),
    ];
    let all: Vec<_> = bad.iter().enumerate().map(|(i, (t, _))| format!("t{i}: {t}")).collect();
    let args = json!({ "path": "d", "artboard": "inbox", "source": source(good) });
    let wrote = ok(&engine, "write_artboard", args).await;
    assert_eq!(wrote["warnings"], Value::Null, "{wrote}");
    let args = json!({ "path": "d", "artboard": "inbox", "source": source(&all.join(", ")), "based_on": version });
    let wrote = ok(&engine, "write_artboard", args).await;
    for (i, (_, why)) in bad.iter().enumerate() {
        let said = wrote["warnings"][i].as_str().unwrap();
        assert!(said.contains(&format!("`t{i}`")) && said.contains(why), "{said}");
    }
    let named = "key: { type: 'toggle', value: true }, 'a/b': { type: 'toggle', value: true }";
    let args = json!({ "path": "d", "artboard": "inbox", "source": source(named), "based_on": wrote["version"] });
    let wrote = ok(&engine, "write_artboard", args).await;
    let said = wrote["warnings"].to_string();
    assert!(said.contains("keeps a prop") && said.contains("name of a prop"), "{said}");
}

#[tokio::test]
async fn claude_adds_a_tweak_wired_to_elements() {
    let source = "export default function A() {\n  return <p style={{ gap: 8 }} />;\n}\n";
    let (dir, engine, _) = project(source).await;
    let tweak =
        json!({ "type": "slider", "label": "Gap", "min": 0, "max": 40, "value": 8, "unit": "px" });
    let args = json!({ "path": "d", "artboard": "inbox", "name": "gap", "tweak": tweak,
        "mode": "direct", "uses": [{ "element": "A/p", "style": "gap" }, { "element": "A/p", "style": "--gap" },
            { "element": "A/p", "style": "lineHeight" }] });
    let out = ok(&engine, "add_tweak", args.clone()).await;
    assert_eq!((&out["errors"], out.get("warnings")), (&json!([]), None), "{out}");
    let written = file(dir.path(), "d/artboards/inbox.tsx");
    assert!(
        written.contains(
            "gap: { type: \"slider\", label: \"Gap\", min: 0, max: 40, value: 8, unit: \"px\" }"
        ),
        "{written}"
    );
    assert!(written.contains("A({ gap = 8 })"), "{written}");
    assert!(
        written.contains("style={{ gap: gap, \"--gap\": `${gap}px`, lineHeight: `${gap}px` }}"),
        "{written}"
    );

    // A slider says what its number is without being told, but for a number that is no length.
    for (name, style, unit) in
        [("size", "fontSize", Some("px")), ("grow", "flexGrow", None), ("part", "--part", None)]
    {
        let tweak = json!({ "type": "slider", "label": name, "min": 0, "max": 40, "value": 8 });
        let args = json!({ "path": "d", "artboard": "inbox", "name": name, "tweak": tweak,
            "mode": "direct", "uses": [{ "element": "A/p", "style": style }] });
        ok(&engine, "add_tweak", args).await;
        let written = file(dir.path(), "d/artboards/inbox.tsx");
        let line = written.lines().find(|l| l.contains(&format!("{name}: {{ type"))).unwrap();
        assert_eq!(line.contains("unit: \"px\""), unit.is_some(), "{line}");
    }
    let written = file(dir.path(), "d/artboards/inbox.tsx");

    let mut bad = args.clone();
    bad["tweak"]["value"] = json!(80);
    assert!(refused(&engine, "add_tweak", bad).await.contains("not between"));
    let mut nowhere = args;
    nowhere["uses"] = json!([{ "element": "A/b", "style": "gap" }]);
    assert!(refused(&engine, "add_tweak", nowhere).await.starts_with("Nothing changed."));
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), written);
}

#[tokio::test]
async fn variants_stand_in_a_row_and_can_be_mixed() {
    let (dir, engine, version) = project(INBOX).await;
    let five: Vec<Value> =
        ["Dense", "Cards", "Split", "Timeline", "Quiet"].map(|name| json!({ "name": name })).into();
    let made = json!({ "path": "d", "artboard": "inbox", "variants": five });
    let out = ok(&engine, "make_variants", made).await;
    let added = out["added"].as_array().unwrap();
    let numbers: Vec<_> = added.iter().map(|a| a["number"].as_u64().unwrap()).collect();
    assert_eq!(numbers, [1, 2, 3, 4, 5]);
    assert!(added.iter().all(|a| a["y"] == added[0]["y"] && a["of"] == "inbox"), "{out}");
    assert_eq!(out["start_from"], json!({ "inbox": { "version": version, "source": INBOX } }));

    // The person sees each come in: writing one that is still empty is direct.
    let source = "export default function Cards() { return <p>Cards</p>; }\n";
    let write = json!({ "path": "d", "artboard": "cards", "source": source });
    assert!(ok(&engine, "write_artboard", write).await.get("suggestion").is_none());

    let mix = json!({ "path": "d", "artboard": "cards",
        "variants": [{ "name": "Cards on a timeline", "mixes": ["cards", "timeline"], "source": source }] });
    let out = ok(&engine, "make_variants", mix).await;
    let sixth = &out["added"][0];
    assert_eq!((&sixth["number"], &sixth["of"]), (&json!(6), &json!("inbox")), "{out}");
    assert_eq!(sixth["mixes"], json!(["cards", "timeline"]));
    assert_eq!(out["start_from"]["cards"]["source"], source);
    assert!(out["start_from"]["timeline"].is_object());
    assert_eq!(file(dir.path(), "d/artboards/inbox.tsx"), INBOX);
    assert!(file(dir.path(), "d/canvas.json").contains("\"mixes\""));

    let gone = json!({ "path": "d", "artboard": "inbox", "variants": [{ "name": "x", "mixes": ["cards", "nine"] }] });
    assert!(refused(&engine, "make_variants", gone).await.contains("`nine`"));
}

#[tokio::test]
async fn suggested_variants_are_numbered_as_given_and_look_like_what_they_start_from() {
    let (_dir, engine, _) = project(INBOX).await;
    let made = json!({ "path": "d", "artboard": "inbox", "mode": "suggest", "reason": "To choose from.",
        "variants": [{ "name": "Dense" }, { "name": "Cards" }, { "name": "Ample" }] });
    let out = ok(&engine, "make_variants", made).await;
    let numbers: Vec<_> = out["added"].as_array().unwrap().iter().map(|a| &a["number"]).collect();
    assert_eq!(numbers, [1, 2, 3], "{out}");
    let args = json!({ "path": "d", "artboard": "dense", "reason": "Tighter.",
        "find": "export default", "replace": "// Tight.\nexport default" });
    ok(&engine, "propose_edit", args).await;
    let more = json!({ "path": "d", "artboard": "inbox", "reason": "One more.", "mode": "suggest",
        "variants": [{ "name": "Bare" }] });
    assert_eq!(ok(&engine, "make_variants", more).await["added"][0]["number"], 4);

    let made = json!({ "path": "d", "artboard": "inbox", "variants": [{ "name": "Wide" }] });
    ok(&engine, "make_variants", made).await;
    let wider = json!({ "path": "d", "artboard": "wide", "width": 1600, "fidelity": "wireframe" });
    ok(&engine, "update_artboard", wider).await;
    let more = json!({ "path": "d", "artboard": "wide", "variants": [{ "name": "Wider" }] });
    let out = ok(&engine, "make_variants", more).await;
    let added = &out["added"][0];
    assert_eq!(
        (&added["width"], &added["fidelity"], &added["of"]),
        (&json!(1600), &json!("wireframe"), &json!("inbox")),
        "{out}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_list_of_every_kind_says_what_waits_in_a_design() {
    let dir = tempfile::tempdir().unwrap();
    let example = Path::new(&std::env::var_os("CARGO_MANIFEST_DIR").unwrap())
        .join("../../examples/approvals");
    let design = dir.path().join("approvals");
    for part in ["comments", "suggestions", "artboards"] {
        std::fs::create_dir_all(design.join(part)).unwrap();
        for file in std::fs::read_dir(example.join(part)).unwrap().flatten() {
            std::fs::copy(file.path(), design.join(part).join(file.file_name())).unwrap();
        }
    }
    std::fs::copy(example.join("canvas.json"), design.join("canvas.json")).unwrap();
    // A board in the same folder, with an answer on one of its items.
    let board = example.join("../onboarding/board.jsonl");
    std::fs::copy(board, design.join("board.jsonl")).unwrap();
    let answered = std::fs::read(design.join("comments/oldest-first.json")).unwrap();
    let mut answered: Value = serde_json::from_slice(&answered).unwrap();
    answered["anchor"] = json!({ "elements": ["invite"] });
    std::fs::write(design.join("comments/on-an-item.json"), answered.to_string()).unwrap();
    let engine = engine(dir.path());
    let all = call(&engine, "list_designs", json!({ "everything": true })).await;
    let all = all["content"][0]["text"].as_str().unwrap();
    let waits = "waiting for the person: 1 suggestion and 1 answer";
    assert_eq!(all.matches(waits).count(), 1, "{all}");
}
