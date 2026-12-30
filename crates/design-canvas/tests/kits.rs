//! Kits: which one a design is drawn with, the project's default and lock, and the checker.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, engine, ok};

fn write(root: &Path, path: &str, text: impl ToString) {
    let file = root.join(path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text.to_string()).unwrap();
}

/// A kit with only a look, in `kits/<id>`.
fn look(root: &Path, id: &str, accent: &str) {
    let kit = json!({ "canvasKit": 1, "id": id, "label": id.to_uppercase(), "version": "1.0.0",
        "description": "Quiet.", "tokens": { "light": "light.json", "dark": "light.json" } });
    write(root, &format!("kits/{id}/kit.json"), kit);
    let light = json!({ "color": { "accent": { "$value": accent } } });
    write(root, &format!("kits/{id}/light.json"), light);
}

fn config(root: &Path, config: Value) {
    write(root, ".canvas/config.json", config);
}

async fn refused(engine: &Arc<Engine>, name: &str, args: Value) -> String {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], true, "{name}: {result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

/// What a page gets for a design.
fn bundle(root: &Path, design: &str) -> Value {
    let file = std::fs::read(root.join(design).join("canvas.json")).unwrap();
    let design: Value = serde_json::from_slice(&file).unwrap();
    support::kits(root).bundle(design["kit"].as_str().unwrap_or("starter")).unwrap()
}

#[tokio::test]
async fn a_kit_with_only_a_look_is_drawn_with_the_starter_components() {
    let dir = tempfile::tempdir().unwrap();
    look(dir.path(), "acme", "#0b5d4b");
    config(dir.path(), json!({ "kitDev": "kits/acme" }));
    let engine = engine(dir.path());
    let made = ok(&engine, "open_design", json!({ "path": "d", "kit": "acme" })).await;
    assert_eq!(made["problems"], json!([]));
    assert!(made["kit_folder"].as_str().unwrap().ends_with("kits/acme"));
    assert!(
        Path::new(made["kit_components_folder"].as_str().unwrap()).file_name().unwrap() == ".kit"
    );

    let kit = bundle(dir.path(), "d");
    assert_eq!((&kit["id"], &kit["problem"]), (&json!("acme"), &Value::Null));
    assert_eq!(kit["module"], "export const Text = 'p';");
    assert_eq!(kit["tokens"]["light"]["color"]["accent"]["$value"], "#0b5d4b");
    assert!(kit["components"]["Text"].is_object());
    assert!(kit["states"]["screen"].is_array());
    let css = kit["css"].as_str().unwrap();
    assert!(css.contains(":root[data-kit=\"acme\"]") && css.contains("--color-accent: #0b5d4b;"));
    assert!(css.contains(".text{color:var(--color-text)}"));
    // It is held to the starter kit's components, with its own colours.
    let (held, problem) = support::kits(dir.path()).rules("acme");
    assert_eq!((held.label.as_str(), problem), ("ACME", None));
    assert!(held.catalog.component("Text").is_some());
    assert_eq!(held.tokens.light["color-accent"], "#0b5d4b");
    let starter = dir.path().join(".kit/kit.json");
    let whole = std::fs::read_to_string(&starter).unwrap();
    std::fs::write(&starter, whole.replacen('{', r#"{"rules":"../rules.json","#, 1)).unwrap();
    let (_, problem) = support::kits(dir.path()).rules("acme");
    assert!(problem.unwrap().starts_with("rules"));
    std::fs::write(&starter, whole).unwrap();
    let (held, problem) = support::kits(dir.path()).rules("gone");
    assert_eq!(held.label, "Starter");
    assert!(problem.unwrap().contains("`gone` is not installed"));
    // What the kit leaves out is as in the starter kit, its font included.
    assert_eq!(kit["tokens"]["base"]["font"]["sans"]["$value"], json!(["A", "serif"]));
    assert!(css.contains("@font-face{font-family:\"A\";src:url(\"data:font/woff2;base64,"));
    // A part of an artboard can show the other theme.
    assert!(css.starts_with("@layer part-theme{") && css.contains(" [data-theme=\"dark\"]:not("));

    // Only the dark theme changes this one, so a light part takes it back.
    write(
        dir.path(),
        "kits/acme/light.json",
        json!({ "color": { "accent": { "$value": "#0b5d4b" } },
        "shadow": { "md": { "$value": "0 0 9px black" } } }),
    );
    let css = bundle(dir.path(), "d")["css"].as_str().unwrap().to_string();
    let light = css.split(" [data-theme=\"light\"]:not(").nth(1).unwrap().lines().next().unwrap();
    assert_eq!(light.matches("--shadow-md:").count(), 2, "{light}");

    // The next load shows a changed token.
    look(dir.path(), "acme", "#224a70");
    assert!(bundle(dir.path(), "d")["css"].as_str().unwrap().contains("#224a70"));
}

#[tokio::test]
async fn a_design_starts_with_the_default_kit_and_can_take_another() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for (id, accent) in [("acme", "#0b5d4b"), ("birch", "#224a70")] {
        look(root, id, accent);
    }
    config(root, json!({ "kitDev": ["kits/acme", "kits/birch"], "kitVersions": "1" }));
    let engine = engine(root);
    let ids = |list: &Value| -> Vec<(String, bool)> {
        let kits = list["kits"].as_array().unwrap().iter();
        kits.map(|k| (k["id"].as_str().unwrap().into(), k["default"] == true)).collect()
    };
    let list = ok(&engine, "list_kits", json!({})).await;
    let all = |default: &str| -> Vec<(String, bool)> {
        ["acme", "birch", "starter"].map(|id| (id.to_string(), id == default)).into()
    };
    assert_eq!(ids(&list), all("starter"));
    assert_eq!((&list["locked"], &list["problems"]), (&json!(false), &json!([])));

    assert_eq!(ok(&engine, "use_kit", json!({ "kit": "birch" })).await["default"], "birch");
    assert_eq!(ids(&ok(&engine, "list_kits", json!({})).await), all("birch"));
    let made = ok(&engine, "open_design", json!({ "path": "d" })).await;
    assert_eq!(made["kit"], "birch");
    let saved = std::fs::read_to_string(root.join(".canvas/config.json")).unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&saved).unwrap(),
        json!({ "kitDev": ["kits/acme", "kits/birch"], "kit": "birch" })
    );

    ok(&engine, "use_kit", json!({ "kit": "acme", "path": "d" })).await;
    let file = std::fs::read_to_string(root.join("d/canvas.json")).unwrap();
    assert!(file.contains("\"kit\": \"acme\""), "{file}");
    assert_eq!(bundle(dir.path(), "d")["id"], "acme");
    let why = refused(&engine, "use_kit", json!({ "kit": "cedar", "path": "d" })).await;
    assert!(why.contains("`cedar` is not installed") && why.contains("list_kits"), "{why}");
}

#[tokio::test]
async fn a_locked_project_uses_its_kit_and_no_other() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    look(root, "acme", "#0b5d4b");
    config(root, json!({ "kitDev": "kits/acme" }));
    let engine = engine(root);
    ok(&engine, "open_design", json!({ "path": "d", "kit": "acme" })).await;

    config(root, json!({ "kitDev": "kits/acme", "kit": "starter", "locked": true }));
    let list = ok(&engine, "list_kits", json!({})).await;
    assert_eq!((&list["locked"], list["kits"].as_array().unwrap().len()), (&json!(true), 1));
    for args in [json!({ "kit": "acme" }), json!({ "kit": "acme", "path": "d" })] {
        assert!(refused(&engine, "use_kit", args).await.contains("locked to the kit `starter`"));
    }
    let why = refused(&engine, "use_kit", json!({ "kit": "starter" })).await;
    assert!(why.contains(".canvas/config.json"), "{why}");
    let why = refused(&engine, "open_design", json!({ "path": "e", "kit": "acme" })).await;
    assert!(why.contains("locked") && !root.join("e").exists(), "{why}");
    assert_eq!(ok(&engine, "open_design", json!({ "path": "e" })).await["kit"], "starter");

    // A design made with another kit before is drawn with the project's, and says so.
    let kit = bundle(dir.path(), "d");
    assert_eq!(kit["id"], "starter");
    assert!(kit["problem"].as_str().unwrap().contains("locked"), "{kit}");
}

#[tokio::test]
async fn a_kit_is_checked_by_id_or_by_folder() {
    let dir = tempfile::tempdir().unwrap();
    look(dir.path(), "acme", "#0b5d4b");
    look(dir.path(), "pale", "#ffe08a");
    write(
        dir.path(),
        "kits/pale/rules.json",
        json!({ "version": 1, "contrast": { "pairs": [["accent", "canvas", 4.5]] } }),
    );
    let kit = std::fs::read_to_string(dir.path().join("kits/pale/kit.json")).unwrap();
    let mut kit: Value = serde_json::from_str(&kit).unwrap();
    kit["rules"] = json!("rules.json");
    kit["logo"] = json!("logo.svg");
    write(dir.path(), "kits/pale/kit.json", kit);
    config(dir.path(), json!({ "kitDev": "kits/acme" }));
    let engine = engine(dir.path());

    let check = ok(&engine, "kit_check", json!({ "kit": "acme" })).await;
    assert_eq!((&check["ok"], &check["errors"]), (&json!(true), &json!([])));
    assert_eq!(check["kit"]["components"], "starter");
    let check = ok(&engine, "kit_check", json!({ "kit": "kits/pale" })).await;
    assert_eq!((&check["ok"], &check["errors"]), (&json!(false), &json!(["logo.svg is missing."])));
    let warnings = check["warnings"].to_string();
    assert!(warnings.contains("In the light theme, accent on surface"), "{warnings}");
    assert!(warnings.contains("In the light theme, accent on canvas"), "{warnings}");
    let why = refused(&engine, "kit_check", json!({ "kit": "nowhere" })).await;
    assert!(why.contains("not installed"), "{why}");
}

#[tokio::test]
async fn a_kit_with_a_broken_part_is_stood_in_for() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    support::starter_kit(&root.join("kits/own"));
    let kit = std::fs::read_to_string(root.join("kits/own/kit.json")).unwrap();
    write(root, "kits/own/kit.json", kit.replace("starter", "own"));
    config(root, json!({ "kitDev": "kits/own" }));
    ok(&engine, "open_design", json!({ "path": "d", "kit": "own" })).await;
    assert_eq!(bundle(root, "d")["id"], "own");
    write(root, "kits/own/components/catalog.json", "{,");
    let kit = bundle(root, "d");
    assert_eq!(kit["id"], "starter");
    assert!(kit["problem"].as_str().unwrap().contains("catalog.json` is not valid JSON"), "{kit}");
    // What the page offers of the kit that stands in can be inserted.
    assert!(support::kits(root).pieces_of("d").contains_key("Text"));

    // The settings may hold a lock, so nothing is chosen while they cannot be read.
    write(root, ".canvas/config.json", "<<<<<<<");
    for (tool, args) in [
        ("use_kit", json!({ "kit": "starter" })),
        ("use_kit", json!({ "kit": "starter", "path": "d" })),
        ("open_design", json!({ "path": "e" })),
    ] {
        assert!(refused(&engine, tool, args).await.contains("is not valid JSON"));
    }
}
