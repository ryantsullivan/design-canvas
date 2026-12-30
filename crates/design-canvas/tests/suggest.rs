//! Suggestions, from Claude's tools to the files and back.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use canvas_engine::yrs::{Map, Transact, WriteTxn};
use design_canvas::live::{self, Design};
use design_model::EditMode;
use serde_json::{Value, json};
use support::{call, engine, ok};

const SOURCE: &str = "import { Text } from '@kit';\n\nexport default function Inbox() {\n  return (\n    <main>\n      <Text>Waiting</Text>\n      <p>One</p>\n      <p>Two</p>\n      <p>Three</p>\n    </main>\n  );\n}\n";

/// The design `d` in `auto` mode, with an artboard that has content.
async fn project() -> (tempfile::TempDir, Arc<Engine>, Value) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let args = json!({ "path": "d", "artboards": [{ "name": "Inbox", "source": SOURCE }] });
    let added = ok(&engine, "add_artboard", args).await["added"][0].clone();
    assert_eq!(added.get("suggestion"), None, "a new artboard is made at once");
    (dir, engine, added["version"].clone())
}

fn design(engine: &Arc<Engine>) -> Design {
    live::read(&engine.docs.get("design:d").unwrap().doc().transact(), None).unwrap()
}

/// What the person does on the page.
fn person_writes(engine: &Arc<Engine>, source: &str) {
    let live = engine.docs.get("design:d").unwrap();
    live::set_source(&mut live.doc().transact_mut(), "inbox", source);
}

fn set_mode(engine: &Arc<Engine>, mode: &str) {
    let live = engine.docs.get("design:d").unwrap();
    let mut txn = live.doc().transact_mut();
    let canvas = txn.get_or_insert_map(live::CANVAS);
    canvas.insert(&mut txn, "mode", format!("\"{mode}\""));
}

fn edit(find: &str, replace: &str) -> Value {
    json!({ "path": "d", "artboard": "inbox", "find": find, "replace": replace, "reason": "Clearer" })
}

async fn refused(engine: &Arc<Engine>, name: &str, args: Value) -> String {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], true, "{name}: {result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

fn files(dir: &Path) -> Vec<Value> {
    let entries = std::fs::read_dir(dir.join("d/suggestions")).unwrap().flatten();
    entries.map(|e| serde_json::from_slice(&std::fs::read(e.path()).unwrap()).unwrap()).collect()
}

async fn accept(engine: &Arc<Engine>, suggestion: &Value) -> Value {
    let args = json!({ "path": "d", "suggestion": suggestion, "accept": true });
    ok(engine, "resolve_suggestion", args).await
}

#[tokio::test]
async fn a_change_to_content_waits_and_later_ones_build_on_it() {
    let (dir, engine, _) = project().await;
    let mut without = edit("One", "First");
    without.as_object_mut().unwrap().remove("reason");
    assert!(refused(&engine, "propose_edit", without.clone()).await.contains("reason"));

    let made = ok(&engine, "propose_edit", edit("One", "First")).await;
    assert_eq!(design(&engine).sources["inbox"], SOURCE, "the canvas has not changed");
    assert_eq!(made["errors"], json!([]), "{made}");
    without["find"] = json!("Three");
    without["replace"] = json!("Third <");
    let more = ok(&engine, "propose_edit", without).await;
    assert_eq!(more["suggestion"], made["suggestion"], "one suggestion for an artboard");
    assert_ne!(more["errors"], json!([]), "the errors are those of the suggested code");
    ok(&engine, "propose_edit", edit("Third <", "Third")).await;

    let on_disk = files(dir.path());
    assert_eq!(on_disk.len(), 1);
    let after = SOURCE.replace("One", "First").replace("Three", "Third");
    assert_eq!(
        (&on_disk[0]["before"]["source"], &on_disk[0]["after"]["source"]),
        (&json!(SOURCE), &json!(after))
    );
    assert_eq!(on_disk[0]["reason"], "Clearer");

    let read =
        |suggested: bool| json!({ "path": "d", "artboard": "inbox", "suggested": suggested });
    let plain = ok(&engine, "read_design", read(false)).await;
    assert_eq!((&plain["source"], &plain["suggestion"]), (&json!(SOURCE), &made["suggestion"]));
    assert_eq!(ok(&engine, "read_design", read(true)).await["source"], after);
    let listed = ok(&engine, "read_design", json!({ "path": "d" })).await["suggestions"].clone();
    assert_eq!((&listed[0]["kind"], listed[0].get("stale")), (&json!("change"), None));

    // What the person changes meanwhile stays, in the next change and when it is accepted.
    person_writes(&engine, &SOURCE.replace("Inbox()", "Late()"));
    ok(&engine, "propose_edit", edit("First", "1st")).await;
    let wanted = after.replace("First", "1st").replace("Inbox()", "Late()");
    accept(&engine, &made["suggestion"]).await;
    assert_eq!(design(&engine).sources["inbox"], wanted);
    assert!(files(dir.path()).is_empty());
    let on_disk = std::fs::read_to_string(dir.path().join("d/artboards/inbox.tsx")).unwrap();
    assert_eq!(on_disk, wanted);
}

#[tokio::test]
async fn a_change_that_undoes_the_suggestion_leaves_none() {
    let (dir, engine, _) = project().await;
    ok(&engine, "propose_edit", edit("One", "First")).await;
    let undone = ok(&engine, "propose_edit", edit("First", "One")).await;
    assert_eq!(undone["suggestion"], Value::Null);
    assert!(undone["note_on_suggestion"].as_str().unwrap().contains("nothing is suggested"));
    assert!(files(dir.path()).is_empty());
    let made = ok(&engine, "propose_edit", edit("One", "First")).await;
    let args = json!({ "path": "d", "suggestion": made["suggestion"], "accept": false });
    ok(&engine, "resolve_suggestion", args).await;
    assert_eq!(design(&engine).sources["inbox"], SOURCE);
    assert!(design(&engine).suggestions.is_empty());
}

#[tokio::test]
async fn a_stale_suggestion_is_said_and_can_only_be_written_again() {
    let (_dir, engine, _) = project().await;
    let made = ok(&engine, "propose_edit", edit("One", "First")).await;
    person_writes(&engine, &SOURCE.replace("One", "Uno"));
    let listed = ok(&engine, "read_design", json!({ "path": "d" })).await["suggestions"].clone();
    assert!(listed[0]["stale"].as_str().unwrap().contains("changed since"), "{listed}");
    let args = json!({ "path": "d", "suggestion": made["suggestion"], "accept": true });
    refused(&engine, "resolve_suggestion", args).await;
    assert!(
        refused(&engine, "propose_edit", edit("Two", "2")).await.contains("cannot be built on")
    );

    let read = ok(&engine, "read_design", json!({ "path": "d", "artboard": "inbox" })).await;
    let source = read["source"].as_str().unwrap().replace("Uno", "First");
    let args =
        json!({ "path": "d", "artboard": "inbox", "source": source, "based_on": read["version"] });
    let again = ok(&engine, "write_artboard", args).await;
    assert_eq!(again["suggestion"], made["suggestion"]);
    assert!(again["note_on_suggestion"].as_str().unwrap().contains("replaces"));
    accept(&engine, &again["suggestion"]).await;
    assert_eq!(design(&engine).sources["inbox"], source);
}

#[tokio::test]
async fn an_edit_beside_a_suggestion_leaves_it_as_good_as_it_was() {
    let (_dir, engine, _) = project().await;
    let (first, third) = (edit("One", "First"), edit("Three", "Third"));
    ok(&engine, "propose_edit", first.clone()).await;
    let made = ok(&engine, "propose_edit", third.clone()).await;
    // The line between the two, which neither of them touches.
    person_writes(&engine, &SOURCE.replace("Two", "Dos"));
    accept(&engine, &made["suggestion"]).await;
    let wanted = SOURCE.replace("One", "First").replace("Two", "Dos").replace("Three", "Third");
    assert_eq!(design(&engine).sources["inbox"], wanted);

    // Where both changed the same words, the person's stay, and the page can have the rest.
    let (_dir, engine, _) = project().await;
    let because = |mut args: Value, reason: &str| {
        args["reason"] = json!(reason);
        args
    };
    ok(&engine, "propose_edit", because(first, "Clearer")).await;
    let made = ok(&engine, "propose_edit", because(third, "Shorter")).await;
    let mine = SOURCE.replace("One", "Uno");
    person_writes(&engine, &mine);
    let now = json!({ "board": design(&engine).manifest.artboards[0], "source": mine });
    let ask = json!({ "design": "d", "suggestion": made["suggestion"], "now": now });
    canvas_engine::hub::start(&engine).await.unwrap();
    let merged = support::post(&engine, "merge", ask).await.1;
    assert_eq!(merged["result"]["source"], mine.replace("Three", "Third"), "{merged}");
    assert_eq!(merged["left_out"], 1);
    assert!(merged["changes"][0]["accept"].as_str().unwrap().contains("changed since"), "{merged}");
    assert_eq!(merged["changes"][1]["accept"], Value::Null);
    let out = |at: usize| merged["changes"][at]["left_out"].clone();
    assert_eq!((out(0), out(1)), (json!(true), json!(false)));
    // Settling the one leaves the other as it was, which fits again once the person's words are gone.
    let id = made["suggestion"].as_str().unwrap();
    let settle = json!({ "path": "d", "suggestion": id, "change": 2, "accept": true });
    let settled = ok(&engine, "resolve_suggestion", settle).await;
    assert_eq!(settled["changes_left"], json!(["Clearer"]));
    assert_eq!(design(&engine).sources["inbox"], mine.replace("Three", "Third"));
    let accept = json!({ "path": "d", "suggestion": id, "accept": true });
    refused(&engine, "resolve_suggestion", accept.clone()).await;
    person_writes(&engine, &SOURCE.replace("Three", "Third"));
    ok(&engine, "resolve_suggestion", accept).await;
    let both = SOURCE.replace("One", "First").replace("Three", "Third");
    assert_eq!(design(&engine).sources["inbox"], both);
}

#[tokio::test]
async fn an_id_written_down_for_a_comment_does_not_stop_a_suggestion() {
    let (_dir, engine, _) = project().await;
    let made = ok(&engine, "propose_edit", edit("One", "First")).await;
    person_writes(&engine, &SOURCE.replace("<p>One", "<p data-dc-id=\"p-1\">One"));
    accept(&engine, &made["suggestion"]).await;
    let wanted = SOURCE.replace("<p>One", "<p data-dc-id=\"p-1\">First");
    assert_eq!(design(&engine).sources["inbox"], wanted);

    // Two on one line, and the words of one changed by the person too: that is still a conflict.
    person_writes(&engine, SOURCE);
    let made = ok(&engine, "propose_edit", edit("Two", "Second")).await;
    person_writes(&engine, &SOURCE.replace("<p>Two", "<p data-dc-id=\"p-2\">2"));
    let args = json!({ "path": "d", "suggestion": made["suggestion"], "accept": true });
    refused(&engine, "resolve_suggestion", args).await;

    let (_dir, engine, _) = project().await;
    let args =
        json!({ "path": "d", "artboard": "inbox", "mode": "suggest", "reason": "Not needed" });
    let made = ok(&engine, "remove_artboard", args).await;
    person_writes(&engine, &SOURCE.replace("<p>One", "<p data-dc-id=\"p-1\">One"));
    accept(&engine, &made["suggestion"]).await;
    assert!(design(&engine).sources.is_empty());
}

#[tokio::test]
async fn the_mode_of_the_design_and_of_the_call_decide() {
    let (_dir, engine, _) = project().await;
    let mut direct = edit("One", "First");
    direct["mode"] = json!("direct");
    ok(&engine, "propose_edit", direct.clone()).await;
    assert!(design(&engine).sources["inbox"].contains("First"));
    let args = json!({ "path": "d", "artboard": "inbox", "name": "Requests" });
    ok(&engine, "update_artboard", args.clone()).await;
    assert_eq!(design(&engine).manifest.artboards[0].name, "Requests");

    // A blank artboard, and one whose code does not parse, are written at once.
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": [{ "name": "New" }] })).await;
    let mut write = json!({ "path": "d", "artboard": "new", "source": "export default <" });
    let broken = ok(&engine, "write_artboard", write.clone()).await;
    write["source"] = json!(SOURCE);
    write["based_on"] = broken["version"].clone();
    let fixed = ok(&engine, "write_artboard", write).await;
    assert_eq!(fixed.get("suggestion"), None, "{fixed}");

    set_mode(&engine, "suggest");
    assert_eq!(design(&engine).manifest.mode, EditMode::Suggest);
    direct["find"] = json!("Two");
    assert!(refused(&engine, "propose_edit", direct).await.contains("every change"));
    let mut rename = args;
    rename["name"] = json!("Inbox");
    rename["reason"] = json!("Shorter");
    let renamed = ok(&engine, "update_artboard", rename).await;
    assert_eq!(design(&engine).manifest.artboards[0].name, "Requests");
    accept(&engine, &renamed["suggestion"]).await;
    assert_eq!(design(&engine).manifest.artboards[0].name, "Inbox");

    set_mode(&engine, "direct");
    ok(&engine, "propose_edit", edit("Two", "2nd")).await;
    assert!(design(&engine).sources["inbox"].contains("2nd"));
}

#[tokio::test]
async fn new_artboards_and_removals_can_be_suggested() {
    let (dir, engine, _) = project().await;
    let new = json!({ "path": "d", "mode": "suggest", "reason": "The next steps", "batch": "flow",
        "artboards": [{ "name": "Request" }, { "name": "Done" }] });
    let added = ok(&engine, "add_artboard", new).await["added"].clone();
    assert_ne!(added[0]["suggestion"], added[1]["suggestion"]);
    assert_ne!(added[0]["x"], added[1]["x"], "they do not lie on each other");
    assert_eq!(design(&engine).manifest.artboards.len(), 1);
    let args = json!({ "path": "d", "artboard": "request", "source": SOURCE });
    let wrote = ok(&engine, "write_artboard", args).await;
    assert_eq!(wrote["suggestion"], added[0]["suggestion"]);
    let read = ok(&engine, "read_design", json!({ "path": "d", "artboard": "request" })).await;
    assert_eq!(read["source"], SOURCE);
    accept(&engine, &added[0]["suggestion"]).await;
    assert_eq!(design(&engine).sources["request"], SOURCE);
    let args = json!({ "path": "d", "artboard": "done" });
    ok(&engine, "remove_artboard", args).await;
    assert!(files(dir.path()).is_empty(), "taking back an artboard that was only suggested");

    let args = json!({ "path": "d", "artboard": "inbox", "reason": "Not needed" });
    let gone = ok(&engine, "remove_artboard", args).await;
    assert!(design(&engine).manifest.artboard("inbox").is_some());
    let accepted = accept(&engine, &gone["suggestion"]).await;
    assert!(dir.path().join(accepted["copy"].as_str().unwrap()).is_file());
    assert!(design(&engine).manifest.artboard("inbox").is_none());
    assert!(!dir.path().join("d/artboards/inbox.tsx").exists());
}

#[tokio::test]
async fn suggested_artboards_keep_their_names_and_what_they_belong_to() {
    let (_dir, engine, _) = project().await;
    let long = "a-very-long-name-for-an-artboard-that-goes-on";
    let new = json!({ "path": "d", "mode": "suggest", "reason": "More states", "artboards": [
        { "name": "Request" }, { "name": "Request, empty", "id": "empty", "kind": "state", "of": "request" },
        { "name": "x", "id": format!("{long}-1") }, { "name": "y", "id": format!("{long}-2") },
    ] });
    let added = ok(&engine, "add_artboard", new).await["added"].clone();
    assert_eq!(design(&engine).suggestions.len(), 4, "{added}");

    let same = json!({ "path": "d", "artboards": [{ "name": "Request" }] });
    assert_eq!(ok(&engine, "add_artboard", same).await["added"][0]["id"], "request-2");
    let same = json!({ "path": "d", "artboards": [{ "name": "Request", "id": "request" }] });
    assert!(refused(&engine, "add_artboard", same).await.contains("already suggested"));

    let first = json!({ "path": "d", "suggestion": added[1]["suggestion"], "accept": true });
    assert!(refused(&engine, "resolve_suggestion", first.clone()).await.contains("first"));
    let reject = json!({ "path": "d", "suggestion": added[0]["suggestion"], "accept": false });
    ok(&engine, "resolve_suggestion", reject).await;
    ok(&engine, "resolve_suggestion", first).await;
    assert_eq!(design(&engine).manifest.artboard("empty").unwrap().of, None);
}

#[tokio::test]
async fn a_suggested_removal_leaves_what_belongs_to_it_alone() {
    let (_dir, engine, _) = project().await;
    let state = json!({ "path": "d", "artboards": [
        { "name": "Late", "kind": "state", "of": "inbox", "source": SOURCE.replace("Inbox", "Late") }] });
    ok(&engine, "add_artboard", state).await;
    let args = json!({ "path": "d", "artboard": "inbox", "reason": "Not needed" });
    ok(&engine, "remove_artboard", args).await;
    let mut change = edit("One", "First");
    change["artboard"] = json!("late");
    let made = ok(&engine, "propose_edit", change).await;
    accept(&engine, &made["suggestion"]).await;
    assert_eq!(design(&engine).manifest.artboard("late").unwrap().of.as_deref(), Some("inbox"));
}

#[tokio::test]
async fn two_suggestions_for_one_artboard_become_one() {
    let (_dir, engine, _) = project().await;
    let made = ok(&engine, "propose_edit", edit("One", "First")).await;
    let id = made["suggestion"].as_str().unwrap();
    let first = json!(design(&engine).suggestions[id]).to_string();
    let args = json!({ "path": "d", "suggestion": id, "accept": false });
    ok(&engine, "resolve_suggestion", args).await;
    ok(&engine, "propose_edit", edit("Three", "Third")).await;
    {
        // As an undo on the page brings it back.
        let live = engine.docs.get("design:d").unwrap();
        let mut txn = live.doc().transact_mut();
        txn.get_or_insert_map(live::SUGGESTIONS).insert(&mut txn, id, first);
    }
    ok(&engine, "propose_edit", edit("Inbox()", "Late()")).await;
    let now = design(&engine);
    assert_eq!(now.suggestions.len(), 1);
    let after = &now.suggestions.values().next().unwrap().after.as_ref().unwrap().source;
    assert!(["First", "Third", "Late()"].iter().all(|word| after.contains(word)), "{after}");
}

#[tokio::test]
async fn changes_with_their_own_reasons_are_settled_one_by_one() {
    let (dir, engine, _) = project().await;
    let change = |find: &str, to: &str, reason: &str| {
        let mut args = edit(find, to);
        args["reason"] = json!(reason);
        args
    };
    // Three lines right below each other.
    ok(&engine, "propose_edit", change("One", "First", "Clearer first line")).await;
    ok(&engine, "propose_edit", change("Two", "Second", "Clearer second line")).await;
    // More of the same change is not one more.
    ok(&engine, "propose_edit", change("Second", "Next", "Clearer second line")).await;
    let made = ok(&engine, "propose_edit", change("Three", "Third", "Clearer third line")).await;
    let id = made["suggestion"].as_str().unwrap().to_string();
    let file = &files(dir.path())[0];
    assert_eq!(file["steps"].as_array().unwrap().len(), 2);
    let read = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let all = ["Clearer first line", "Clearer second line", "Clearer third line"];
    assert_eq!(read["suggestions"][0]["changes"], json!(all));

    // Taking the last one back leaves the others with their own reasons.
    ok(&engine, "propose_edit", change("<main>", "<main lang=\"en\">", "Names the language")).await;
    ok(&engine, "propose_edit", change("<main lang=\"en\">", "<main>", "Names the language")).await;
    let read = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!(read["suggestions"][0]["changes"], json!(all));

    let settle = |change: u32, accept: bool| json!({ "path": "d", "suggestion": id, "change": change, "accept": accept });
    assert!(refused(&engine, "resolve_suggestion", settle(4, true)).await.contains("not open"));
    // The person works on in the artboard meanwhile.
    person_writes(&engine, &SOURCE.replace("<main>", "<main id=\"all\">"));
    let second = ok(&engine, "resolve_suggestion", settle(2, true)).await;
    assert_eq!(second["changes_left"], json!([all[0], all[2]]));
    let now = SOURCE.replace("<main>", "<main id=\"all\">").replace("Two", "Next");
    assert_eq!(design(&engine).sources["inbox"], now);

    let first = ok(&engine, "resolve_suggestion", settle(1, false)).await;
    assert_eq!(first["changes_left"], json!([all[2]]));
    let open = &design(&engine).suggestions[&id];
    assert_eq!(open.steps, []);
    assert_eq!(open.after.as_ref().unwrap().source, now.replace("Three", "Third"));
    assert_eq!(design(&engine).sources["inbox"], now, "rejecting leaves the artboard alone");
    ok(&engine, "resolve_suggestion", settle(1, true)).await;
    assert_eq!(design(&engine).sources["inbox"], now.replace("Three", "Third"));
    assert!(design(&engine).suggestions.is_empty());
}

#[tokio::test]
async fn a_change_that_builds_on_another_waits_for_it() {
    let (_dir, engine, _) = project().await;
    let mut first = edit("<p>One</p>", "<p>One</p>\n      <b>New</b>");
    first["reason"] = json!("Adds a line");
    ok(&engine, "propose_edit", first).await;
    let mut then = edit("<b>New</b>", "<b>Newer</b>");
    then["reason"] = json!("Says it better");
    let made = ok(&engine, "propose_edit", then).await;
    let settle = |change: u32, accept: bool| json!({ "path": "d", "suggestion": made["suggestion"], "change": change, "accept": accept });
    let why = refused(&engine, "resolve_suggestion", settle(2, true)).await;
    assert!(why.contains("Accept that one first"), "{why}");
    let why = refused(&engine, "resolve_suggestion", settle(1, false)).await;
    assert!(why.contains("Reject that one first"), "{why}");
    ok(&engine, "resolve_suggestion", settle(1, true)).await;
    ok(&engine, "resolve_suggestion", settle(1, true)).await;
    assert!(design(&engine).sources["inbox"].contains("<b>Newer</b>"));
}

#[tokio::test]
async fn a_rewrite_in_place_of_a_suggestion_is_one_change() {
    let (_dir, engine, version) = project().await;
    ok(&engine, "propose_edit", edit("One", "First")).await;
    let args = json!({ "path": "d", "artboard": "inbox", "based_on": version, "reason": "Another way",
        "source": SOURCE.replace("Two", "Second") });
    let made = ok(&engine, "write_artboard", args).await;
    let open = &design(&engine).suggestions[made["suggestion"].as_str().unwrap()];
    assert_eq!((open.reason.as_str(), open.steps.len()), ("Another way", 0));
}

#[tokio::test]
async fn an_artboard_that_is_brought_back_has_its_links_states_and_place() {
    let (_dir, engine, _) = project().await;
    let more = json!({ "path": "d", "artboards": [{ "name": "Empty", "of": "inbox" }, { "name": "Last" }] });
    ok(&engine, "add_artboard", more).await;
    let was = design(&engine);
    let side = was.side("inbox").unwrap();
    let remove = json!({ "path": "d", "artboard": "inbox", "mode": "direct" });
    ok(&engine, "remove_artboard", remove).await;
    assert_eq!(design(&engine).manifest.artboard("empty").unwrap().of, None);

    // As the page writes it.
    let link = |id: &str, from: &str, to: &str| json!({ "id": id, "from": { "artboard": from }, "to": to });
    let suggestion = json!({
        "author": { "kind": "person", "name": "Ada" }, "createdAt": "2026-12-22T10:00:00Z",
        "reason": "Bring it back.", "artboard": "inbox", "from": "0".repeat(40), "after": side,
        "with": {
            "links": [link("on", "inbox", "last"), link("back", "last", "inbox"), link("lost", "inbox", "gone")],
            "tweaks": { "size": 3 }, "states": ["empty", "gone"], "earlier": [],
        },
    });
    {
        let live = engine.docs.get("design:d").unwrap();
        let mut txn = live.doc().transact_mut();
        txn.get_or_insert_map(live::SUGGESTIONS).insert(&mut txn, "back", suggestion.to_string());
    }
    accept(&engine, &json!("back")).await;
    let now = design(&engine).manifest;
    let order: Vec<_> = now.artboards.iter().map(|a| a.id.as_str()).collect();
    assert_eq!(order, ["inbox", "empty", "last"]);
    assert_eq!(now.artboard("empty").unwrap().of.as_deref(), Some("inbox"));
    let links: Vec<_> = now.flows.iter().map(|f| f.id.as_str()).collect();
    assert_eq!(links.len(), 2, "{links:?}");
    assert!(links.contains(&"on") && links.contains(&"back"));
    assert_eq!(now.tweaks["inbox"]["size"], json!(3));
}
