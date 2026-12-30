//! Handing a finished design off as a folder to build from.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, engine, ok};

const INBOX: &str = "import { Text } from '@kit';
import type { Tone } from '@kit';
import team from '../assets/team.svg';

export const tweaks = {
  gap: { type: 'slider', label: 'Gap', min: 4, max: 24, step: 4, value: 8 },
  loud: { type: 'toggle', label: 'Loud', value: false },
};

export default function Inbox({ gap = 8 }) {
  return (
    <main style={{ padding: gap }}>
      <Text data-dc-id=\"first\">Review the laptop</Text>
      <img src={team} alt=\"\" />
      <video src=\"assets/intro.mp4\" />
    </main>
  );
}
";

fn plain(name: &str) -> String {
    format!(
        "import {{ Text }} from '@kit';\n\nexport default function Screen() {{\n  return <Text>{name}</Text>;\n}}\n"
    )
}

const CANVAS: &str = r#"{ "version": 1, "title": "Approvals", "mode": "direct",
    "artboards": [
        { "id": "inbox", "name": "Inbox", "x": 0, "y": 0, "width": 200, "height": 100 },
        { "id": "request", "name": "Request", "x": 300, "y": 0, "width": 200, "height": 100 },
        { "id": "inbox-empty", "name": "Inbox, empty", "kind": "state", "of": "inbox", "state": "empty",
          "x": 0, "y": 200, "width": 200, "height": 100 },
        { "id": "inbox-b", "name": "Dense", "kind": "variant", "of": "inbox",
          "x": 0, "y": 400, "width": 200, "height": 100 },
        { "id": "later", "name": "Later", "x": 600, "y": 0, "width": 200, "height": 100 }
    ],
    "flows": [
        { "id": "open", "from": { "artboard": "inbox", "element": "first" }, "to": "request", "transition": "push" },
        { "id": "back", "from": { "artboard": "request" }, "to": "inbox", "trigger": "delay", "delay": 900 }
    ],
    "notes": [{ "id": "n", "x": 0, "y": -200, "width": 200, "height": 100, "text": "The oldest\ncomes first." }],
    "tweaks": { "inbox": { "gap": 16 } } }"#;

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text).unwrap();
}

fn read(root: &Path, name: &str) -> String {
    std::fs::read_to_string(root.join(name)).unwrap_or_else(|e| panic!("{name}: {e}"))
}

fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    write(root, "designs/approvals/canvas.json", CANVAS);
    write(root, "designs/approvals/artboards/inbox.tsx", INBOX);
    for name in ["request", "inbox-empty", "inbox-b"] {
        write(root, &format!("designs/approvals/artboards/{name}.tsx"), &plain(name));
    }
    let review = r#"{ "state": "in-review", "decisions": [
        { "date": "2026-12-18T09:30:00.000Z", "decision": "Sort by age.", "by": "Ada Osei" },
        { "date": "2026-12-21T15:05:00.000Z", "decision": "Sent for review", "state": "in-review" },
        { "date": "2026-12-22T15:05:00.000Z", "decision": "Fix the empty state first.", "state": "draft" },
        { "date": "2026-12-22T16:05:00.000Z", "decision": "Sent for review", "state": "in-review" }
    ] }"#;
    write(root, "designs/approvals/review.json", review);
    let picture = r#"<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>"#;
    write(root, "designs/approvals/assets/team.svg", picture);
    write(root, "designs/approvals/assets/unused.svg", picture);
    write(root, "designs/approvals/assets/intro.mp4", "film");
    (dir, engine)
}

async fn hand_off(engine: &Arc<Engine>, more: Value) -> Value {
    ok(engine, "handoff", args(more)).await
}

async fn refused(engine: &Arc<Engine>, more: Value) -> String {
    let result = call(engine, "handoff", args(more)).await;
    assert_eq!(result["isError"], true, "{result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

fn args(more: Value) -> Value {
    let mut args = json!({ "path": "designs/approvals" });
    args.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    args
}

#[tokio::test(flavor = "multi_thread")]
async fn a_design_becomes_a_folder_to_build_from() {
    let (dir, engine) = project();
    let root = dir.path();
    let acceptance = json!({ "inbox": ["The oldest request\ncomes first."] });
    let out = hand_off(&engine, json!({ "acceptance": acceptance })).await;
    assert_eq!(out["folder"], "handoff/approvals", "{out}");
    let files: Vec<&str> =
        out["files"].as_array().unwrap().iter().map(|f| f.as_str().unwrap()).collect();
    assert_eq!(
        files,
        [
            "README.md",
            "assets/intro.mp4",
            "assets/team.svg",
            "kit/catalog.json",
            "kit/kit.css",
            "kit/kit.d.ts",
            "kit/kit.js",
            "kit/page.css",
            "pictures/dark/inbox-empty.png",
            "pictures/dark/inbox.png",
            "pictures/dark/request.png",
            "pictures/light/inbox-empty.png",
            "pictures/light/inbox.png",
            "pictures/light/request.png",
            "screens/inbox-empty.tsx",
            "screens/inbox.tsx",
            "screens/request.tsx",
            "handoff.json",
        ],
        "{out}"
    );
    assert_eq!(out["open"]["empty_left_out"], json!(["later"]));
    assert_eq!(out["open"]["not_approved"], "The design is in review.");
    assert_eq!(out["open"]["without_acceptance"], json!(["request"]));
    let picture = std::fs::read(root.join("handoff/approvals/pictures/light/inbox.png")).unwrap();
    assert!(picture.starts_with(b"\x89PNG"));

    let code = read(root, "handoff/approvals/screens/inbox.tsx");
    assert!(code.contains("import { Text } from '../kit/kit.js';"), "{code}");
    assert!(code.contains("in place of the defaults below: gap = 16."), "{code}");
    let types = read(root, "handoff/approvals/kit/kit.d.ts");
    assert!(types.contains("export const Text: any;\nexport type Tone = any;"), "{types}");

    let record: Value =
        serde_json::from_str(&read(root, "handoff/approvals/handoff.json")).unwrap();
    assert_eq!(record["links"][0]["what"], "Text \"Review the laptop\"");
    assert_eq!(record["artboards"][0]["values"][0]["value"], 16.0);
    let readme = read(root, "handoff/approvals/README.md");
    for says in [
        "- States: `empty` in `screens/inbox-empty.tsx`",
        "- This is Inbox in the state `empty`",
        "- Gap (`gap`): 16, and not 8 as in the code",
        "- Loud (`loud`): false\n",
        "A click on Text \"Review the laptop\" (`first`) opens Request, with the transition `push`.",
        "After 900 ms, the screen opens Inbox.",
        "plays the transition in reverse.",
        "put them where the product serves files: `assets/intro.mp4`\n",
        "- [ ] The oldest request comes first.",
        "earlier one.\n\n- Sort by age.\n- Fix the empty state first.\n\n## Notes from the canvas\n\n- The oldest comes first.",
    ] {
        assert!(readme.contains(says), "{says}\n\n{readme}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn some_artboards_with_the_package_of_the_product() {
    let (dir, engine) = project();
    let root = dir.path();
    let some = json!({ "artboards": ["inbox"], "package": "@acme/ui", "to": "docs/inbox" });
    let out = hand_off(&engine, some).await;
    assert_eq!(out["kit_from"], "@acme/ui");
    assert!(!root.join("docs/inbox/kit").exists());
    // Its states come with a screen, and a link out of the hand-off says so.
    assert!(root.join("docs/inbox/screens/inbox-empty.tsx").is_file());
    assert!(!root.join("docs/inbox/screens/request.tsx").exists());
    assert!(read(root, "docs/inbox/screens/inbox.tsx").contains("from '@acme/ui'"));
    assert!(
        read(root, "docs/inbox/README.md").contains("`request`, which is not in this hand-off")
    );

    // The kit can name its package.
    let kit =
        read(root, ".kit/kit.json").replace("\"import\"", "\"package\":\"@orla/ui\",\"import\"");
    write(root, ".kit/kit.json", &kit);
    assert_eq!(hand_off(&engine, json!({})).await["kit_from"], "@orla/ui");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_next_hand_off_keeps_what_people_did() {
    let (dir, engine) = project();
    let root = dir.path();
    let both = json!({ "inbox": ["It is fast."], "request": ["It is kept."] });
    hand_off(&engine, json!({ "acceptance": both })).await;
    write(root, "handoff/approvals/mine.md", "Mine");
    let one = json!({ "artboards": ["inbox"] });
    let out = hand_off(&engine, one.clone()).await;
    assert_eq!(out["open"].get("without_acceptance"), None, "{out}");
    assert!(read(root, "handoff/approvals/README.md").contains("- [ ] It is fast."));
    // What the last one had and this one has not is gone, and nothing else.
    assert!(!root.join("handoff/approvals/screens/request.tsx").exists());
    assert_eq!(read(root, "handoff/approvals/mine.md"), "Mine");

    write(root, "handoff/approvals/screens/inbox.tsx", "// Built.");
    let why = refused(&engine, one.clone()).await;
    assert!(why.contains("changed `screens/inbox.tsx`"), "{why}");
    assert_eq!(read(root, "handoff/approvals/screens/inbox.tsx"), "// Built.");
    hand_off(&engine, json!({ "artboards": ["inbox"], "replace": true })).await;
    let code = read(root, "handoff/approvals/screens/inbox.tsx");
    assert!(code.contains("function Inbox"));

    // Git on Windows writes other line ends, which changes nothing that is said.
    let text = read(root, "handoff/approvals/README.md").replace('\n', "\r\n");
    write(root, "handoff/approvals/README.md", &text);
    hand_off(&engine, one.clone()).await;

    // One that stopped halfway: its record is there, and a file is still the one from before.
    let mut record: Value =
        serde_json::from_str(&read(root, "handoff/approvals/handoff.json")).unwrap();
    assert_eq!(record.get("replaces"), None);
    record["replaces"] = record["files"].clone();
    record["files"]["screens/inbox.tsx"] = json!("0");
    write(root, "handoff/approvals/handoff.json", &record.to_string());
    std::fs::remove_file(root.join("handoff/approvals/README.md")).unwrap();
    // All of it again, where a screen that was left out has its acceptance still.
    hand_off(&engine, json!({})).await;
    assert!(read(root, "handoff/approvals/README.md").contains("- [ ] It is kept."));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_hand_off_writes_only_where_it_may() {
    let (dir, engine) = project();
    let root = dir.path();
    write(root, "src/app.ts", "app");
    write(
        root,
        "handoff/other/handoff.json",
        r#"{ "version": 1, "design": "d", "title": "D",
        "kit": { "id": "a", "name": "A", "version": "1.0.0", "import": "a" }, "artboards": [], "files": {} }"#,
    );
    // One that names files elsewhere, as anybody could write it.
    let outside = r#"{ "version": 1, "design": "designs/approvals", "title": "D",
        "kit": { "id": "a", "name": "A", "version": "1.0.0", "import": "a" }, "artboards": [],
        "files": { "../../src/app.ts": "" } }"#;
    write(root, "handoff/approvals/handoff.json", outside);
    for (more, says) in [
        (json!({ "to": "src" }), "holds something else"),
        (json!({ "to": "handoff/other" }), "holds the hand-off of `d`"),
        (json!({ "to": "../out" }), ""),
        (json!({ "replace": true }), "leads out of it"),
        (json!({ "package": "a'; b" }), "not the name of a package"),
        (json!({ "artboards": ["nope"] }), "no artboard"),
        (json!({ "artboards": ["later"] }), "nothing on these artboards"),
        (json!({ "acceptance": { "inbox-b": ["x"] } }), "not an artboard of this hand-off"),
    ] {
        let why = refused(&engine, more).await;
        assert!(why.contains(says), "{says}: {why}");
    }
    assert_eq!(read(root, "src/app.ts"), "app");

    std::fs::remove_dir_all(root.join("handoff/approvals")).unwrap();
    let read_one = json!({ "path": "designs/approvals", "artboard": "request" });
    let mut broken = read_one.clone();
    broken["based_on"] = ok(&engine, "read_design", read_one).await["version"].clone();
    broken["source"] = json!("export default <");
    ok(&engine, "write_artboard", broken).await;
    let why = refused(&engine, json!({})).await;
    assert!(
        why.contains("Fix the artboards that do not compile") && why.contains("`request`"),
        "{why}"
    );
    assert!(!root.join("handoff/approvals").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn the_packages_of_the_libraries_are_listed() {
    let (dir, engine) = project();
    let root = dir.path();
    hand_off(&engine, json!({})).await;
    assert!(!read(root, "handoff/approvals/README.md").contains("these packages"));

    let code = "import { motion } from 'motion/react';\nimport { Color } from 'three';\nimport { OrbitControls } from 'three/addons/controls/OrbitControls.js';\n\nexport default function Request() {\n  return <motion.p title={typeof OrbitControls}>{new Color('red').getHexString()}</motion.p>;\n}\n";
    write(root, "designs/approvals/artboards/request.tsx", code);
    let engine = support::engine(root);
    hand_off(&engine, json!({})).await;
    let page: Value = serde_json::from_str(include_str!("../../../canvas/package.json")).unwrap();
    let version = |name: &str| page["dependencies"][name].as_str().unwrap().to_string();
    let record: Value =
        serde_json::from_str(&read(root, "handoff/approvals/handoff.json")).unwrap();
    let packages = json!({ "motion": version("motion"), "three": version("three") });
    assert_eq!(record["packages"], packages);
    let list = format!("`motion@{}`, `three@{}`.", version("motion"), version("three"));
    assert!(read(root, "handoff/approvals/README.md").contains(&list));
}
