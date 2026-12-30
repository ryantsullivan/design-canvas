//! The kit panel's routes: what a kit is, a change to its tokens, and its specimen.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{engine, ok, post, send};

fn write(root: &Path, path: &str, text: impl ToString) {
    let file = root.join(path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text.to_string()).unwrap();
}

fn read(root: &Path, path: &str) -> Value {
    serde_json::from_slice(&std::fs::read(root.join(path)).unwrap()).unwrap()
}

const LIGHT: &str = "kits/acme/light.json";

/// A kit made in the project, with only a look, and a design `d` drawn with it.
async fn project(root: &Path) -> Arc<Engine> {
    let kit = json!({ "canvasKit": 1, "id": "acme", "label": "Acme", "version": "1.0.0",
        "description": "Quiet.",
        "tokens": { "light": "light.json", "dark": "dark.json", "base": "base.json" } });
    write(root, "kits/acme/kit.json", kit);
    let accent = |hex: &str| {
        json!({ "color": { "$type": "color",
            "accent": { "$value": hex, "$description": "The brand." } } })
    };
    write(root, LIGHT, accent("#0b5d4b"));
    write(root, "kits/acme/dark.json", accent("#7fd1bb"));
    write(root, "kits/acme/base.json", json!({}));
    write(root, ".canvas/config.json", json!({ "kitDev": "kits/acme" }));
    let engine = engine(root);
    canvas_engine::hub::start(&engine).await.unwrap();
    ok(&engine, "open_design", json!({ "path": "d", "kit": "acme" })).await;
    engine
}

fn kit_catalog(kit: &Path) -> Value {
    let catalog = std::fs::read_to_string(kit.join("components/catalog.json")).unwrap();
    serde_json::from_str(&catalog).unwrap()
}

async fn get(engine: &Arc<Engine>, route: &str) -> Value {
    let (status, _, body) = send(engine, &format!("GET /api/design/{route}?design=d"), None).await;
    assert_eq!(status, 200, "{body}");
    serde_json::from_str(&body).unwrap()
}

async fn change(engine: &Arc<Engine>, changes: Value) -> (u16, String) {
    let body = json!({ "design": "d", "kit": "acme", "changes": changes.clone() });
    let (status, answer) = post(engine, "kit/tokens", body).await;
    let stale = answer["message"].as_str().is_some_and(|m| m.contains("meanwhile"));
    assert_eq!(answer["stale"] == true, stale || answer.to_string().contains("no token"));
    if status == 200 {
        assert_eq!(answer["were"].as_array().map(Vec::len), changes.as_array().map(Vec::len));
    }
    (status, answer["message"].as_str().unwrap_or_default().to_string())
}

fn accent(from: &str, to: impl Into<Value>) -> Value {
    json!([{ "theme": "light", "path": "color.accent", "from": from, "to": to.into() }])
}

#[tokio::test]
async fn a_changed_token_is_written_and_every_page_can_tell() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = project(root).await;
    let look = get(&engine, "kit/look").await["look"].clone();
    assert_eq!(get(&engine, "kit").await["look"], look);
    assert_eq!(get(&engine, "kit/look").await["look"], look);

    assert_eq!(change(&engine, accent("#0b5d4b", "#224a70")).await, (200, String::new()));
    let token = &read(root, LIGHT)["color"]["accent"];
    assert_eq!(*token, json!({ "$value": "#224a70", "$description": "The brand." }));
    let kit = get(&engine, "kit").await;
    assert_ne!(kit["look"], look);
    assert!(kit["css"].as_str().unwrap().contains("--color-accent: #224a70;"));

    // The page that still shows the old colour is told, and nothing is written over.
    let (status, why) = change(&engine, accent("#0b5d4b", "#000000")).await;
    assert_eq!(status, 409);
    assert!(why.contains("changed meanwhile"), "{why}");
    assert_eq!(read(root, LIGHT)["color"]["accent"]["$value"], "#224a70");
}

#[tokio::test]
async fn a_token_the_kit_left_out_is_added_and_can_be_taken_out_again() {
    let dir = tempfile::tempdir().unwrap();
    let engine = project(dir.path()).await;
    let sans = |from: Value, to: Value| json!([{ "theme": "base", "path": "font.sans", "from": from, "to": to }]);
    let (lent, own) = (json!(["A", "serif"]), json!(["Acme Sans", "sans-serif"]));
    let body = json!({ "design": "d", "kit": "acme", "changes": sans(lent.clone(), own.clone()) });
    // The kit had none of its own, so going back takes it out.
    assert_eq!(post(&engine, "kit/tokens", body).await, (200, json!({ "were": [null] })));
    let file = "kits/acme/base.json";
    assert_eq!(read(dir.path(), file)["font"]["sans"]["$value"], own);
    assert_eq!(change(&engine, sans(own, Value::Null)).await.0, 200);
    assert_eq!(read(dir.path(), file)["font"]["sans"], Value::Null);
    let kit = get(&engine, "kit").await;
    assert_eq!(kit["tokens"]["base"]["font"]["sans"]["$value"], lent);
}

#[tokio::test]
async fn what_no_kit_may_hold_is_refused_and_nothing_is_written() {
    let dir = tempfile::tempdir().unwrap();
    let engine = project(dir.path()).await;
    let before = std::fs::read(dir.path().join(LIGHT)).unwrap();
    for bad in [json!(""), json!("red;}"), json!("url(x)"), json!({}), json!([])] {
        let (status, why) = change(&engine, accent("#0b5d4b", bad.clone())).await;
        assert_eq!(status, 409, "{bad}");
        assert!(!why.is_empty(), "{bad}");
    }
    // One that is wrong holds back the others with it.
    let mut two = accent("#0b5d4b", "#224a70");
    two.as_array_mut()
        .unwrap()
        .push(json!({ "theme": "dark", "path": "color.gone", "from": "#000000", "to": "#111111" }));
    assert!(change(&engine, two).await.1.contains("no token `color.gone`"));
    assert_eq!(std::fs::read(dir.path().join(LIGHT)).unwrap(), before);
}

#[tokio::test]
async fn a_kit_from_elsewhere_or_a_locked_one_is_only_shown() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = project(root).await;
    let about = get(&engine, "kit/about").await;
    assert_eq!((&about["name"], &about["fixed"]), (&json!("Acme"), &Value::Null));
    assert_eq!((&about["specimen"], &about["locked"]), (&json!(false), &json!(false)));
    assert_eq!(about["kits"].as_array().unwrap().len(), 2);
    let look = about["look"].clone();

    let locked = json!({ "kitDev": "kits/acme", "kit": "starter", "locked": true });
    write(root, ".canvas/config.json", locked);
    let about = get(&engine, "kit/about").await;
    assert_ne!(about["look"], look);
    assert!(about["fixed"].as_str().unwrap().contains("locked"), "{about}");
    assert_eq!((&about["id"], &about["locked"]), (&json!("starter"), &json!(true)));
    // The page had the other kit on show.
    let (status, why) = change(&engine, accent("#0b5d4b", "#224a70")).await;
    assert_eq!((status, why.contains("another kit")), (409, true), "{why}");

    write(root, ".canvas/config.json", json!({ "kitDev": "kits/acme" }));
    ok(&engine, "use_kit", json!({ "kit": "starter", "path": "d" })).await;
    let about = get(&engine, "kit/about").await;
    assert!(about["fixed"].as_str().unwrap().contains("comes with the plugin"), "{about}");
    let body = json!({ "design": "d", "kit": "starter", "changes": [] });
    assert_eq!(post(&engine, "kit/tokens", body).await.0, 409);
}

#[tokio::test]
async fn a_kit_being_made_with_its_own_components_shows_its_tokens_as_they_are() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = project(root).await;
    let own = root.join("kits/acme");
    support::starter_kit(&own);
    let kit = std::fs::read_to_string(own.join("kit.json")).unwrap();
    let kit = kit.replace("starter", "acme").replace(
        r#"{"base":"base.json"}"#,
        r#"{"light":"light.json","dark":"dark.json","base":"base.json"}"#,
    );
    std::fs::write(own.join("kit.json"), kit).unwrap();
    assert_eq!(change(&engine, accent("#0b5d4b", "#224a70")).await, (200, String::new()));
    let kit = get(&engine, "kit").await;
    let css = kit["css"].as_str().unwrap();
    assert!(css.contains("--color-accent: #224a70;") && css.contains(".text{"), "{css}");
    // Without the styles of the components alone, the tokens come after what was built.
    let look = kit["look"].clone();
    std::fs::remove_file(own.join("dist/components.css")).unwrap();
    let kit = get(&engine, "kit").await;
    assert_ne!(kit["look"], look);
    let css = kit["css"].as_str().unwrap();
    let built = css.find("@font-face{font-family:A").unwrap();
    assert!(css.rfind("--color-accent: #224a70;").unwrap() > built, "{css}");

    // The drawing of an icon belongs to the look as well.
    let mut about: Value =
        serde_json::from_str(&std::fs::read_to_string(own.join("kit.json")).unwrap()).unwrap();
    about["icons"] = json!("icons");
    write(root, "kits/acme/kit.json", about);
    let mut catalog = kit_catalog(&own);
    catalog["icons"] = json!(["boat"]);
    write(root, "kits/acme/components/catalog.json", catalog);
    let kit = get(&engine, "kit").await;
    assert_eq!(kit["icons"], json!({ "boat": null }));
    let boat = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\"><path d=\"M3 3h9\"/></svg>";
    std::fs::create_dir_all(own.join("icons")).unwrap();
    std::fs::write(own.join("icons/boat.svg"), boat).unwrap();
    assert_ne!(get(&engine, "kit/look").await["look"], kit["look"]);
    assert_eq!(get(&engine, "kit").await["icons"], json!({ "boat": boat }));

    // The page has the starter kit while a file is broken, and the panel says why.
    std::fs::write(own.join("components/catalog.json"), "{").unwrap();
    let about = get(&engine, "kit/about").await;
    assert_eq!(
        (&about["id"], &get(&engine, "kit").await["id"]),
        (&json!("starter"), &json!("starter"))
    );
    assert!(about["errors"].to_string().contains("catalog.json"), "{about}");
}

#[tokio::test]
async fn a_number_is_the_same_however_it_is_written() {
    let dir = tempfile::tempdir().unwrap();
    let engine = project(dir.path()).await;
    let base = r#"{"leading":{"tight":{"$value":1.0}},"easing":{"out":{"$value":[0.0,0,1.0,1]}}}"#;
    write(dir.path(), "kits/acme/base.json", base);
    let changes = json!([
        { "theme": "base", "path": "leading.tight", "from": 1, "to": 1.1 },
        { "theme": "base", "path": "easing.out", "from": [0, 0, 1, 1], "to": [0, 0, 0.5, 1] },
    ]);
    assert_eq!(change(&engine, changes).await, (200, String::new()));
}

#[tokio::test]
async fn the_specimen_is_made_from_the_page_and_made_new_from_itself() {
    let dir = tempfile::tempdir().unwrap();
    let engine = project(dir.path()).await;
    let make = |design: &'static str| {
        let engine = engine.clone();
        async move { post(&engine, "kit/specimen", json!({ "design": design })).await }
    };
    let (status, made) = make("d").await;
    assert_eq!((status, &made["path"]), (200, &json!("designs/acme-specimen")), "{made}");
    assert_eq!(make("designs/acme-specimen").await, (200, made));
    let route = "GET /api/design/kit/about?design=designs/acme-specimen";
    let about = send(&engine, route, None).await.2;
    assert!(about.contains(r#""specimen":true"#), "{about}");
    // The kit is judged by itself, and what a person adds is judged as always.
    let check = || post(&engine, "check", json!({ "design": "designs/acme-specimen" }));
    let (status, report) = check().await;
    assert_eq!((status, &report["findings"]), (200, &json!([])), "{report}");
    let source =
        "export default () => <button style={{ width: 8, height: 8, color: '#abc' }}>x</button>";
    let mine = json!({ "path": "designs/acme-specimen",
        "artboards": [{ "id": "mine", "name": "Mine", "source": source }] });
    ok(&engine, "add_artboard", mine).await;
    let found = check().await.1["findings"].clone();
    let found = found.as_array().unwrap();
    assert!(!found.is_empty() && found.iter().all(|f| f["artboard"] == "mine"), "{found:?}");
}

#[tokio::test]
async fn a_component_is_inserted_with_its_import() {
    let dir = tempfile::tempdir().unwrap();
    let engine = project(dir.path()).await;
    let source = "export default function Page() {\n  return <div></div>;\n}\n";
    let read =
        post(&engine, "compile", json!({ "design": "d", "artboard": "a", "source": source }));
    let root = read.await.1["elements"][0]["id"].clone();
    let insert = |name: &str| {
        let op = json!({ "op": "insertComponent", "parent": root, "index": 0, "name": name,
            "style": { "alignSelf": "flex-start" } });
        post(
            &engine,
            "edit",
            json!({ "design": "d", "artboard": "a", "source": source, "ops": [op] }),
        )
    };
    let (status, made) = insert("Text").await;
    let code = made["source"].as_str().unwrap_or_default();
    assert!(status == 200 && code.contains("import { Text } from \"@kit\""), "{made}");
    assert!(code.contains("alignSelf: \"flex-start\"") && made["created"][0].is_string(), "{made}");
    assert_eq!(insert("Spaceship").await.1["ok"], false);
}
