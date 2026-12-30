//! Videos: what the engine asks a page to record, and what it does with what comes back.

mod support;

use std::sync::Arc;
use std::time::Duration;

use canvas_engine::Engine;
use canvas_engine::yrs::Doc;
use canvas_engine::yrs::sync::Awareness;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok, post, send};

const MOVES: &str = "export default function Moves() { return <p>Moves</p>; }\n";

/// The design `d` with two animations and a screen that stands still.
async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    direct_design(dir.path());
    let boards = json!([
        { "name": "One", "source": MOVES, "animation": { "seconds": 2 } },
        { "name": "Two", "source": MOVES, "animation": { "seconds": 1.5 } },
        { "name": "Still", "source": MOVES }
    ]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    (dir, engine)
}

/// Hand in a video, as a page does.
async fn hand_in(engine: &Arc<Engine>, id: &Value, video: &str) -> (u16, Value) {
    let id = id.as_str().unwrap();
    let remarks = "%5B%22Some%20players%20do%20not%20show%20this.%22%5D";
    let route = format!("POST /api/design/film/video?design=d&id={id}&remarks={remarks}");
    let (status, _, body) = send(engine, &route, Some(json!(video))).await;
    (status, serde_json::from_str(&body).unwrap_or(Value::Null))
}

fn body(id: &Value) -> Value {
    json!({ "design": "d", "id": id })
}

#[tokio::test]
async fn an_animation_says_how_long_it_runs() {
    let (dir, engine) = project().await;
    let file = || std::fs::read_to_string(dir.path().join("d/canvas.json")).unwrap();
    assert!(file().contains("\"seconds\": 1.5"));
    let update = |animation: Value| {
        call(
            &engine,
            "update_artboard",
            json!({ "path": "d", "artboard": "two", "animation": animation }),
        )
    };
    for wrong in [json!({ "seconds": 0 }), json!({ "seconds": 500 }), json!({}), json!(3)] {
        assert_eq!(update(wrong).await["isError"], true);
    }
    assert_eq!(update(Value::Null).await["isError"], false);
    assert!(!file().contains("\"seconds\": 1.5"));
}

#[tokio::test]
async fn a_page_begins_a_recording_and_the_videos_are_written_together() {
    let (dir, engine) = project().await;
    let ask = json!({ "design": "d", "artboards": ["two", "one"], "fps": 60, "theme": "dark" });
    let (status, film) = post(&engine, "film", ask).await;
    assert_eq!(status, 200, "{film}");
    assert_eq!(film["artboards"], json!(["two", "one"]));
    assert_eq!((&film["fps"], &film["theme"]), (&json!(60), &json!("dark")));
    let id = &film["id"];
    // It is this page's already.
    assert_eq!(post(&engine, "film/claim", body(id)).await.0, 409);
    assert_eq!(post(&engine, "film/goes-on", body(id)).await.0, 204);

    assert_eq!(hand_in(&engine, id, "000ftyp two").await, (200, json!({})));
    let exports = dir.path().join(".design-canvas/exports/d");
    assert!(!exports.exists());
    let (status, made) = hand_in(&engine, id, "000ftyp one").await;
    assert_eq!(status, 200, "{made}");
    let files: Vec<_> = made["files"].as_array().unwrap().iter().map(|f| &f["file"]).collect();
    let file = |name: &str| json!(format!(".design-canvas/exports/d/d-{name}-dark.mp4"));
    assert_eq!(files, [&file("two"), &file("one")]);
    assert_eq!(made["remarks"].as_array().unwrap().len(), 2);
    let two = std::fs::read_to_string(exports.join("d-two-dark.mp4")).unwrap();
    assert_eq!(two, "\"000ftyp two\"");

    // It is over.
    assert_eq!(hand_in(&engine, id, "000ftyp one").await.0, 409);
    assert_eq!(post(&engine, "film/goes-on", body(id)).await.0, 410);
}

#[tokio::test]
async fn nothing_is_recorded_that_does_not_run_or_holds_a_secret() {
    let (_dir, engine) = project().await;
    let ask = |more: Value| {
        let mut ask = json!({ "design": "d" });
        ask.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        post(&engine, "film", ask)
    };
    for (wrong, why) in [
        (json!({ "artboards": ["still"] }), "how long it runs"),
        (json!({ "artboards": ["gone"] }), "no artboard `gone`"),
        (json!({ "fps": 24 }), "30 or 60"),
        (json!({ "scale": 9 }), "`scale`"),
    ] {
        let (status, said) = ask(wrong).await;
        assert_eq!(status, 409);
        assert!(said["message"].as_str().unwrap().contains(why), "{said}");
    }
    // Something else than a video ends it.
    let (_, film) = ask(json!({ "artboards": ["one"] })).await;
    assert_eq!(hand_in(&engine, &film["id"], "<html>").await.0, 409);
    assert_eq!(post(&engine, "film/goes-on", body(&film["id"])).await.0, 410);

    let source = format!("export default () => <p>AKIA{}</p>;\n", "ABCDEFGHIJKLMNOP");
    let boards =
        json!([{ "id": "key", "name": "Key", "source": source, "animation": { "seconds": 1 } }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let (status, said) = ask(json!({})).await;
    assert_eq!((status, &said["secret"]), (409, &json!(true)));
    let (status, film) = ask(json!({ "share_anyway": true, "seen": said["message"] })).await;
    // What the person has seen is told without the words that are for Claude.
    assert_eq!(status, 200, "{film}");
}

#[tokio::test]
async fn a_secret_that_is_written_during_a_recording_is_not_handed_out() {
    let (dir, engine) = project().await;
    let (_, film) = post(&engine, "film", json!({ "design": "d" })).await;
    let id = &film["id"];
    assert_eq!(hand_in(&engine, id, "000ftyp one").await, (200, json!({})));
    let source = format!("export default () => <p>AKIA{}</p>;\n", "ABCDEFGHIJKLMNOP");
    let read = ok(&engine, "read_design", json!({ "path": "d", "artboard": "two" })).await;
    let written =
        json!({ "path": "d", "artboard": "two", "source": source, "based_on": read["version"] });
    ok(&engine, "write_artboard", written).await;
    let (status, said) = hand_in(&engine, id, "000ftyp two").await;
    assert_eq!((status, &said["secret"]), (409, &json!(true)));
    assert!(!dir.path().join(".design-canvas/exports/d").exists());
    // It is over.
    assert_eq!(post(&engine, "film/goes-on", body(id)).await.0, 410);
}

#[tokio::test]
async fn claude_waits_for_the_first_page_that_takes_it_on() {
    let (_dir, engine) = project().await;
    let export = json!({ "path": "d", "format": "mp4" });
    let refused = call(&engine, "export", export.clone()).await;
    assert!(refused["content"][0]["text"].as_str().unwrap().contains("not open anywhere"));

    // A page opens the design.
    let live = engine.docs.open("design:d").await.unwrap();
    let mut page = Awareness::new(Doc::new());
    page.set_local_state(json!({ "user": { "kind": "person" } })).unwrap();
    live.awareness().apply_update_with(page.update().unwrap(), "page").unwrap();

    // The recording that Claude waits for, as the page is told of it.
    let asked = || async {
        for _ in 0..100 {
            let state: Option<Value> = live.awareness().state(live.awareness().client_id());
            if let Some(id) = state.map(|s| s["film"].clone()).filter(Value::is_string) {
                return id;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("no page was asked");
    };
    let made = tokio::spawn({
        let (engine, export) = (engine.clone(), export.clone());
        async move { call(&engine, "export", export).await }
    });
    let id = asked().await;
    let (status, film) = post(&engine, "film/claim", body(&id)).await;
    assert_eq!((status, &film["artboards"]), (200, &json!(["one", "two"])));
    assert_eq!((&film["fps"], &film["id"]), (&json!(30), &id));
    assert_eq!(post(&engine, "film/claim", body(&id)).await.0, 409);
    for video in ["000ftyp one", "000ftyp two"] {
        assert_eq!(hand_in(&engine, &id, video).await.0, 200);
    }
    let made = made.await.unwrap();
    assert_eq!(made["structuredContent"]["files"].as_array().unwrap().len(), 2, "{made}");

    // Nothing says any longer that it waits.
    let now: Option<Value> = live.awareness().state(live.awareness().client_id());
    assert!(now.is_none_or(|s| s["film"].is_null()));

    // The person stops the next one, and Claude hears of it.
    live.awareness().set_local_state(json!({})).unwrap();
    let stopped = tokio::spawn({
        let engine = engine.clone();
        async move { call(&engine, "export", export).await }
    });
    let id = asked().await;
    let mut stop = body(&id);
    stop["why"] = json!("Recording was stopped.");
    assert_eq!(post(&engine, "film/stop", stop).await.0, 204);
    let stopped = stopped.await.unwrap();
    assert_eq!(stopped["content"][0]["text"], "Recording was stopped.");
}
