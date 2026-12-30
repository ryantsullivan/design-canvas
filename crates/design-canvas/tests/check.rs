//! Holding a design to its kit, through the tools and with what a page measures.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok, post};

const RULES: &str = r#"{"version":1,"scales":{"space":{"tokens":"space","properties":["gap"]}}}"#;

/// Name a rules file in the test kit, and write it.
fn give_rules(root: &Path, rules: &str) {
    let file = root.join(".kit/kit.json");
    let mut kit: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    kit["rules"] = json!("rules.json");
    std::fs::write(file, kit.to_string()).unwrap();
    std::fs::write(root.join(".kit/rules.json"), rules).unwrap();
}

async fn project(source: &str) -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    give_rules(dir.path(), RULES);
    direct_design(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    let boards = json!([{ "name": "Inbox", "source": source }, { "name": "Later" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    (dir, engine)
}

fn rules(answer: &Value) -> Vec<&str> {
    let list = answer["findings"].as_array().into_iter().flatten();
    list.map(|f| f["rule"].as_str().unwrap()).collect()
}

const GOOD: &str =
    "import { Text } from '@kit';\nexport default () => <Text data-dc-id=\"hi\">Hi</Text>;\n";

#[tokio::test]
async fn a_change_answers_with_what_does_not_follow_the_kit() {
    let (_dir, engine) = project(GOOD).await;
    let source = "import { Text } from '@kit';\nexport default () => <Text style={{ gap: 13, color: '#f00' }}>Hi</Text>;\n";
    let read = ok(&engine, "read_design", json!({ "path": "d", "artboard": "inbox" })).await;
    let write =
        json!({ "path": "d", "artboard": "inbox", "source": source, "based_on": read["version"] });
    let out = ok(&engine, "write_artboard", write).await;
    assert_eq!((&out["errors"], rules(&out)), (&json!([]), vec!["raw-color", "off-scale"]));
    let first = &out["findings"][0];
    assert_eq!((&first["severity"], &first["line"]), (&json!("error"), &json!(2)));

    let edit = json!({ "path": "d", "artboard": "inbox", "find": "gap: 13, color: '#f00'", "replace": "gap: 'var(--space-3)'" });
    let out = ok(&engine, "propose_edit", edit).await;
    assert_eq!(out.get("findings"), None);
}

#[tokio::test]
async fn a_kit_whose_components_are_named_wrong_says_so() {
    let (dir, engine) = project(GOOD).await;
    let file = dir.path().join(".kit/kit.json");
    let kit = std::fs::read_to_string(&file).unwrap().replace("@kit", "@Kit!");
    std::fs::write(file, kit).unwrap();
    let out = ok(&engine, "check", json!({ "path": "d" })).await;
    assert!(out["problem"].as_str().unwrap().contains("components.import"), "{out}");
}

#[tokio::test]
async fn a_suggestion_answers_with_what_does_not_follow_the_kit() {
    let (_dir, engine) = project(GOOD).await;
    ok(&engine, "open_design", json!({ "path": "asked" })).await;
    let boards = json!([{ "name": "Inbox", "source": GOOD }]);
    ok(&engine, "add_artboard", json!({ "path": "asked", "artboards": boards })).await;
    let edit = json!({ "path": "asked", "artboard": "inbox", "find": "<Text ", "replace": "<Text style={{ color: '#f00' }} ", "reason": "It stands out." });
    let out = ok(&engine, "propose_edit", edit).await;
    assert!(out["suggestion"].is_string(), "{out}");
    assert_eq!(rules(&out), ["raw-color"]);
    // The design itself has not changed.
    let out = ok(&engine, "check", json!({ "path": "asked" })).await;
    assert!(!rules(&out).contains(&"raw-color"), "{out}");
}

#[tokio::test]
async fn a_check_covers_code_states_and_flows() {
    let (dir, engine) = project(GOOD).await;
    let out = ok(&engine, "check", json!({ "path": "d" })).await;
    // An artboard nobody has filled asks for nothing yet.
    assert_eq!(rules(&out), ["missing-state"]);
    assert_eq!(out["findings"][0]["missing"], json!(["empty", "loading", "error"]));
    assert_eq!(out["unmeasured"], json!(["inbox"]));
    assert_eq!(out.get("problem"), None);

    let write = json!({ "path": "d", "artboard": "later", "source": "export default () => <p>;" });
    ok(&engine, "write_artboard", write).await;
    let out = ok(&engine, "check", json!({ "path": "d", "artboard": "later" })).await;
    assert_eq!(rules(&out)[0], "broken-code");
    assert!(out["findings"].as_array().unwrap().iter().all(|f| f["artboard"] == "later"));

    let wrong = call(&engine, "check", json!({ "path": "d", "artboard": "gone" })).await;
    assert_eq!(wrong["isError"], true);

    // Rules that cannot be read are said so, and the checks every kit has go on.
    give_rules(dir.path(), r#"{"version":1,"contrast":{"text":"high"}}"#);
    let out = ok(&engine, "check", json!({ "path": "d", "artboard": "inbox" })).await;
    assert!(out["problem"].as_str().unwrap().contains("`contrast` cannot be read"), "{out}");
    assert_eq!(rules(&out), ["missing-state"]);
    let edit = json!({ "path": "d", "artboard": "inbox", "find": "Hi", "replace": "Hello" });
    let out = ok(&engine, "propose_edit", edit).await;
    assert!(out["kit_problem"].as_str().unwrap().contains("`contrast`"), "{out}");
}

#[tokio::test]
async fn what_a_page_measured_reaches_claude_until_the_source_changes() {
    let (dir, engine) = project(GOOD).await;
    let grey = json!([{ "element": "hi", "color": "rgb(170, 170, 170)", "background": "rgb(255, 255, 255)", "size": 14, "weight": 400 }]);
    let small = json!([{ "element": "hi", "width": 12, "height": 12 }]);
    let read = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let board = &read["artboards"][0];
    let kit_look = || support::kits(dir.path()).look("starter");
    let mut look = json!({ "source": GOOD, "width": board["width"], "height": board["height"], "kit": "starter", "kit_look": kit_look() });
    let drawn = json!([{ "texts": grey, "controls": small }, { "dark": true }]);
    let of = |artboard: &str, look: &Value| json!({ "design": "d", "measured": [{ "artboard": artboard, "look": look, "drawn": drawn }] });
    // A large design is a large request.
    let mut large = of("inbox", &look);
    large["more"] = json!("x".repeat(3 << 20));
    assert_eq!(post(&engine, "check", large).await.0, 200);

    // With other tokens the colours are others, so what the old kit showed no longer counts.
    std::fs::write(dir.path().join(".kit/base.json"), r#"{"font":{"sans":{"$value":["B"]}}}"#)
        .unwrap();
    let (_, out) = post(&engine, "check", of("inbox", &look)).await;
    assert_eq!(out["unmeasured"], json!(["inbox"]));
    look["kit_look"] = json!(kit_look());
    let body = |artboard: &str| of(artboard, &look);
    let (status, out) = post(&engine, "check", body("inbox")).await;
    assert_eq!(status, 200, "{out}");
    assert_eq!(rules(&out), ["contrast", "tap-target", "missing-state"]);
    assert_eq!(out["unmeasured"], json!([]));
    assert_eq!(post(&engine, "check", body("gone")).await.0, 200);

    let ask = json!({ "path": "d", "artboard": "inbox" });
    let out = ok(&engine, "check", ask.clone()).await;
    assert_eq!(rules(&out), ["contrast", "tap-target", "missing-state"]);
    assert_eq!(out["findings"][0]["line"], 2);

    // At another size it may look different, so the measurement no longer counts.
    ok(&engine, "update_artboard", json!({ "path": "d", "artboard": "inbox", "width": 500 })).await;
    let out = ok(&engine, "check", ask.clone()).await;
    assert_eq!(out["unmeasured"], json!(["inbox"]));

    let edit = json!({ "path": "d", "artboard": "inbox", "find": "Hi", "replace": "Hello" });
    ok(&engine, "propose_edit", edit).await;
    // A page that is a step behind has nothing to add.
    for _ in 0..2 {
        let out = ok(&engine, "check", ask.clone()).await;
        assert_eq!((rules(&out), &out["unmeasured"]), (vec!["missing-state"], &json!(["inbox"])));
        post(&engine, "check", body("inbox")).await;
    }
}

#[tokio::test]
async fn one_request_adds_the_states_and_the_check_names_what_is_missing() {
    let (dir, engine) = project(GOOD).await;
    give_rules(dir.path(), r#"{"version":1,"states":{"screen":["empty","loading","error"]}}"#);
    let missing = |out: &Value| {
        let list = out["findings"].as_array().cloned().unwrap_or_default();
        let found = list.into_iter().find(|f| f["rule"] == "missing-state");
        found.map(|f| f["missing"].clone()).unwrap_or_default()
    };
    let out = ok(&engine, "check", json!({ "path": "d" })).await;
    assert_eq!(missing(&out), json!(["empty", "loading", "error"]));

    let state = |name: &str, state: &str, source: &str| json!({ "name": name, "kind": "state", "of": "inbox", "state": state, "source": source });
    let boards = json!([
        state("Inbox, empty", "empty", &GOOD.replace("Hi", "Nothing to approve")),
        state("Inbox, loading", "loading", &GOOD.replace("Hi", "One moment")),
        // Still the screen itself.
        state("Inbox, error", "error", GOOD),
    ]);
    let out = ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    assert_eq!(out["added"].as_array().unwrap().len(), 3);
    let read = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let boards = read["artboards"].as_array().unwrap();
    let screen = boards.iter().find(|a| a["id"] == "inbox").unwrap();
    let states: Vec<&Value> = boards.iter().filter(|a| a["of"] == "inbox").collect();
    // In a row of their own below the screen.
    let below = screen["y"].as_f64().unwrap() + screen["height"].as_f64().unwrap();
    assert!(states.iter().all(|a| a["y"].as_f64().unwrap() > below), "{states:?}");
    assert_eq!(states[0]["x"], screen["x"]);
    let out = ok(&engine, "check", json!({ "path": "d" })).await;
    assert_eq!(missing(&out), json!(["error"]));
}
