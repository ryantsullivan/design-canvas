//! Links between artboards, as Claude makes them.

mod support;

use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok};

const INBOX: &str = "import { Text } from '@kit';

export default function Inbox() {
  return (
    <main>
      <Text>First request</Text>
      <section>
        <Text>Second request</Text>
      </section>
    </main>
  );
}
";

async fn refused(engine: &Arc<Engine>, args: Value) -> String {
    let result = call(engine, "link", json!({ "path": "d", "links": args })).await;
    assert_eq!(result["isError"], true, "{result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

async fn link(engine: &Arc<Engine>, links: Value) -> Value {
    ok(engine, "link", json!({ "path": "d", "links": links })).await
}

/// The design `d` with an inbox, a request and a done screen, and the ids of the inbox's elements.
async fn project() -> (tempfile::TempDir, Arc<Engine>, Vec<String>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    let boards =
        json!([{ "name": "Inbox", "source": INBOX }, { "name": "Request" }, { "name": "Done" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let read = json!({ "path": "d", "artboard": "inbox", "elements": true });
    let elements = ok(&engine, "read_design", read).await["elements"].clone();
    let ids = elements.as_array().unwrap().iter().map(|e| e["id"].as_str().unwrap().into());
    (dir, engine, ids.collect())
}

fn read(dir: &tempfile::TempDir, name: &str) -> String {
    std::fs::read_to_string(dir.path().join("d").join(name)).unwrap()
}

#[tokio::test]
async fn a_whole_flow_is_linked_in_one_call() {
    let (dir, engine, ids) = project().await;
    let [_, first, section, second] = &ids[..] else { panic!("{ids:?}") };
    let out = link(
        &engine,
        json!([
            // Writing the id of the section changes the ids of what is in it.
            { "from": "inbox", "element": section, "to": "done", "trigger": "hover" },
            { "from": "inbox", "element": second, "to": "request", "transition": "push" },
            { "from": "inbox", "element": first, "to": "request", "transition": "push" },
            { "from": "request", "to": "inbox" },
            { "from": "done", "to": "inbox", "trigger": "delay", "delay": 1500, "transition": "fade" },
        ]),
    )
    .await;
    let links = out["links"].as_array().unwrap();
    assert_eq!(links.len(), 5, "{out}");
    assert_eq!(links[0]["id"], "inbox-to-done");
    assert_eq!(
        (&links[1]["id"], &links[2]["id"]),
        (&json!("inbox-to-request"), &json!("inbox-to-request-2"))
    );
    assert_eq!(links[4]["delay"], 1500);

    // Each element has its lasting id in the code, on the right one.
    let source = read(&dir, "artboards/inbox.tsx");
    for (n, tag, words) in [(1, "Text", "Second request"), (2, "Text", "First request")] {
        let id = links[n]["from"]["element"].as_str().unwrap();
        let written = format!("<{tag} data-dc-id=\"{id}\">{words}</{tag}>");
        assert!(source.contains(&written), "{written}\n{source}");
    }
    assert!(read(&dir, "canvas.json").contains("\"transition\": \"push\""));

    // Claude knows the new code, so it can write on top of it.
    let written = &out["ids_written"][0];
    assert_eq!(written["artboard"], "inbox");
    let args = json!({ "path": "d", "artboard": "inbox", "source": source, "based_on": written["version"] });
    ok(&engine, "write_artboard", args).await;
    let found = ok(&engine, "check", json!({ "path": "d" })).await["findings"].to_string();
    assert!(!found.contains("broken-flow"), "{found}");
}

#[tokio::test]
async fn a_link_changes_and_goes() {
    let (_dir, engine, ids) = project().await;
    let made =
        link(&engine, json!([{ "from": "inbox", "element": ids[1], "to": "request" }])).await;
    let element = made["links"][0]["from"]["element"].clone();

    // The same hotspot leads to one place.
    let again = link(&engine, json!([{ "from": "inbox", "element": element, "to": "done" }])).await;
    assert_eq!(
        (&again["links"][0]["id"], &again["links"][0]["to"]),
        (&json!("inbox-to-request"), &json!("done"))
    );
    assert_eq!(again["ids_written"], Value::Null, "the id is there already");

    // What is not given stays, however the link is named.
    link(&engine, json!([{ "id": "inbox-to-request", "transition": "push" }])).await;
    let back =
        link(&engine, json!([{ "from": "inbox", "element": element, "to": "request" }])).await;
    assert_eq!(back["links"][0]["transition"], "push");

    let waits = json!([{ "id": "inbox-to-request", "delay": 800 }]);
    let waits = link(&engine, waits).await["links"][0].clone();
    assert_eq!((&waits["from"], &waits["delay"]), (&json!({ "artboard": "inbox" }), &json!(800)));
    let clicks = json!([{ "id": "inbox-to-request", "trigger": "click" }]);
    assert_eq!(link(&engine, clicks).await["links"][0]["delay"], Value::Null);

    // Changing one into what another is takes the other away.
    link(&engine, json!([{ "from": "inbox", "to": "done", "trigger": "hover" }])).await;
    let one = link(&engine, json!([{ "id": "inbox-to-done", "trigger": "click" }])).await;
    assert_eq!(one["removed"], json!(["inbox-to-request"]));

    let gone = link(&engine, json!([{ "id": "inbox-to-done", "remove": true }])).await;
    assert_eq!(gone["removed"], json!(["inbox-to-done"]));
    let outline = ok(&engine, "read_design", json!({ "path": "d" })).await;
    assert_eq!(outline["flows"], json!([]));
}

#[tokio::test]
async fn links_that_cannot_work_are_refused_and_change_nothing() {
    let (dir, engine, ids) = project().await;
    let before = (read(&dir, "canvas.json"), read(&dir, "artboards/inbox.tsx"));
    for (args, why) in [
        (json!([{ "from": "inbox" }]), "needs `from` and `to`"),
        (json!([{ "from": "inbox", "to": "nowhere" }]), "no artboard `nowhere`"),
        (json!([{ "from": "inbox", "to": "inbox" }]), "back to itself"),
        (json!([{ "from": "inbox", "to": "done", "element": "nothing" }]), "`nothing`"),
        (
            json!([{ "from": "inbox", "to": "done", "trigger": "drag" }]),
            "`click`, `hover`, `delay`",
        ),
        (json!([{ "from": "inbox", "to": "done", "trigger": "delay" }]), "needs a `delay`"),
        (
            json!([{ "from": "inbox", "to": "done", "trigger": "hover", "delay": 5 }]),
            "`delay` trigger only",
        ),
        (json!([{ "id": "gone", "remove": true }]), "no link `gone`"),
        // The first would do, and does not stay on its own.
        (
            json!([{ "from": "inbox", "element": ids[1], "to": "done" }, { "from": "x", "to": "done" }]),
            "`x`",
        ),
    ] {
        let said = refused(&engine, args).await;
        assert!(said.contains(why), "{why}: {said}");
    }
    assert_eq!(before, (read(&dir, "canvas.json"), read(&dir, "artboards/inbox.tsx")));
}

#[tokio::test]
async fn a_design_that_takes_only_suggestions_gets_no_links() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    std::fs::create_dir_all(dir.path().join("d")).unwrap();
    let board = |id: &str| json!({ "id": id, "name": id, "x": 0, "y": 0, "width": 9, "height": 9 });
    let canvas = json!({ "version": 1, "title": "D", "mode": "suggest", "artboards": [board("a"), board("b")] });
    std::fs::write(dir.path().join("d/canvas.json"), canvas.to_string()).unwrap();
    let said = refused(&engine, json!([{ "from": "a", "to": "b" }])).await;
    assert!(said.contains("every change as a suggestion"), "{said}");
}

#[tokio::test]
async fn what_points_into_an_element_stays_when_the_element_is_linked() {
    let (dir, _engine, ids) = project().await;
    let [_, first, section, second] = &ids[..] else { panic!("{ids:?}") };
    // Written by hand, so its element has no lasting id.
    let mut canvas: Value = serde_json::from_str(&read(&dir, "canvas.json")).unwrap();
    let flow = |id: &str, element: &str| json!({ "id": id, "from": { "artboard": "inbox", "element": element }, "to": "done" });
    canvas["flows"] = json!([flow("one", second), flow("two", first)]);
    let next = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(next.path().join("d/artboards")).unwrap();
    std::fs::write(next.path().join("d/canvas.json"), canvas.to_string()).unwrap();
    for id in ["inbox", "request", "done"] {
        let name = format!("artboards/{id}.tsx");
        std::fs::write(next.path().join("d").join(&name), read(&dir, &name)).unwrap();
    }
    let engine = support::engine(next.path());
    let links = json!([
        { "from": "inbox", "element": section, "to": "request" },
        { "from": "inbox", "element": first, "to": "request", "trigger": "hover" },
    ]);
    link(&engine, links).await;
    let found = ok(&engine, "check", json!({ "path": "d" })).await["findings"].to_string();
    assert!(!found.contains("broken-flow"), "{found}");
    let source = read(&next, "artboards/inbox.tsx");
    for (id, words) in [(second, "Second request"), (first, "First request")] {
        assert!(source.contains(&format!("data-dc-id=\"{id}\">{words}")), "{source}");
    }
}

#[tokio::test]
async fn an_element_waits_while_a_suggestion_changes_its_code() {
    let (_dir, engine, ids) = project().await;
    let edit = json!({ "path": "d", "artboard": "inbox", "find": "First request", "replace": "Oldest request",
        "mode": "suggest", "reason": "It says what comes first." });
    ok(&engine, "propose_edit", edit).await;
    let on = |element: &str| json!([{ "from": "inbox", "element": element, "to": "done" }]);
    let said = refused(&engine, on(&ids[1])).await;
    assert!(said.contains("a suggestion that waits"), "{said}");
    // The whole artboard needs no id.
    link(&engine, on("")).await;
}
