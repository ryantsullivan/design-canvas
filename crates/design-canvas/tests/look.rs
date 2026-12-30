//! Pictures of artboards: what Claude sees with `look`, and what other canvases embed.

mod support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use canvas_engine::Engine;
use canvas_engine::embed::{EmbedRef, EmbedView};
use canvas_engine::yrs::Transact;
use design_canvas::live;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok};

/// A frame filled with one colour: the tweak's, or the theme's when it has none.
const FILLED: &str = "import { Text } from '@kit';\nimport dot from '../assets/dot.svg';\n\nexport const tweaks = { fill: { type: 'color', label: 'Fill', value: '#00ff00' } };\n\nexport default function Poster({ fill = '#00ff00' }) {\n  return (\n    <div style={{ background: fill, width: '100vw', height: '100vh' }}>\n      <Text>Hello</Text>\n      <img src={dot} alt=\"\" />\n    </div>\n  );\n}\n";

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    std::fs::create_dir_all(dir.path().join("d/assets")).unwrap();
    let dot = r#"<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>"#;
    std::fs::write(dir.path().join("d/assets/dot.svg"), dot).unwrap();
    let args = json!({ "path": "d", "artboards": [
        { "name": "Poster & print", "id": "poster", "width": 200, "height": 100, "source": FILLED },
        { "name": "Broken", "width": 200, "height": 100, "source": "export default <" },
    ] });
    ok(&engine, "add_artboard", args).await;
    (dir, engine)
}

fn reference(view: Option<&str>) -> EmbedRef {
    let mut reference = json!({ "kind": "design", "src": "d" });
    if let Some(view) = view {
        reference["view"] = json!(view);
    }
    serde_json::from_value(reference).unwrap()
}

async fn embed(engine: &Arc<Engine>, view: Option<&str>, w: f64, h: f64) -> EmbedView {
    engine.embed(&reference(view), w, h).await
}

/// The colour a rendered embed has at a place in its frame.
fn colour(svg: &str, x: u32, y: u32) -> [u8; 4] {
    let tree = resvg::usvg::Tree::from_str(svg, &Default::default()).unwrap();
    let size = tree.size().to_int_size();
    let mut pixels = resvg::tiny_skia::Pixmap::new(size.width(), size.height()).unwrap();
    resvg::render(&tree, Default::default(), &mut pixels.as_mut());
    let c = pixels.pixel(x, y).unwrap().demultiply();
    [c.red(), c.green(), c.blue(), c.alpha()]
}

#[tokio::test(flavor = "multi_thread")]
async fn claude_sees_an_artboard_and_what_is_wrong_with_another() {
    let (_dir, engine) = project().await;
    let args = json!({ "path": "d", "artboards": ["poster", "broken"] });
    let result = call(&engine, "look", args).await;
    assert_eq!(result["isError"], false, "{result}");
    let said = &result["structuredContent"]["artboards"];
    assert_eq!((&said[0]["picture"], &said[0]["size"]), (&json!(1), &json!([400, 200])), "{said}");
    assert!(said[1]["problem"].as_str().unwrap().contains("does not compile"), "{said}");
    let pictures: Vec<&Value> =
        result["content"].as_array().unwrap().iter().filter(|c| c["type"] == "image").collect();
    assert_eq!(pictures.len(), 1);

    for (args, why) in [
        (json!({ "path": "d", "artboards": ["nope"] }), "no artboard"),
        (json!({ "path": "d", "artboards": [] }), "1 to 4"),
        (json!({ "path": "d", "artboards": ["poster"], "theme": "blue" }), "light"),
    ] {
        let refused = call(&engine, "look", args).await;
        assert_eq!(refused["isError"], true);
        assert!(refused["content"][0]["text"].as_str().unwrap().contains(why), "{refused}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn another_canvas_shows_an_artboard_and_follows_it() {
    let (_dir, engine) = project().await;
    // A frame of another shape: the artboard is in the middle, and the rest is clear.
    let view = embed(&engine, None, 200.0, 200.0).await;
    assert_eq!(view.problem, None);
    assert_eq!((view.title.as_str(), &view.live[..]), ("Poster & print", &["design:d".into()][..]));
    assert!(view.svg.contains("Poster &amp; print"));
    assert_eq!(colour(&view.svg, 190, 100), [0, 255, 0, 255]);
    assert_eq!(colour(&view.svg, 190, 10)[3], 0);

    let started = Instant::now();
    let again = embed(&engine, Some("poster"), 200.0, 200.0).await;
    assert!(again.svg == view.svg && started.elapsed().as_millis() < 300, "it is not drawn again");

    // What the person does on the page is in the next answer.
    {
        let live = engine.docs.get("design:d").unwrap();
        let red = FILLED.replace("#00ff00", "#ff0000");
        live::set_source(&mut live.doc().transact_mut(), "poster", &red);
    }
    let view = embed(&engine, Some("poster"), 200.0, 100.0).await;
    assert_eq!(colour(&view.svg, 190, 50), [255, 0, 0, 255]);

    for (view, why) in [("broken", "does not compile"), ("gone", "any more")] {
        let answer = embed(&engine, Some(view), 200.0, 100.0).await;
        assert!(answer.problem.unwrap().contains(why));
        // It asks again when the design changes, and then gets what was mended.
        assert_eq!(answer.live, ["design:d"]);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_artboard_is_drawn_as_the_page_shows_it() {
    let (dir, engine) = project().await;
    let dot = r##"<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="#0000ff"/></svg>"##;
    std::fs::create_dir_all(dir.path().join("d/assets/people")).unwrap();
    for name in ["mark.svg", "people/ana.svg"] {
        std::fs::write(dir.path().join("d/assets").join(name), dot).unwrap();
    }
    // Neither is what the artboard asks for, and neither is in its way.
    std::fs::write(dir.path().join("d/assets/people/song.mp3"), "la la").unwrap();
    std::fs::write(dir.path().join("d/assets/people/huge.png"), vec![0; 9 << 20]).unwrap();
    // It fills its artboard with a share of the height, and names its pictures without an import.
    let source = "const who = 'ana';\n\nexport default () => (\n  <div style={{ height: '100%', display: 'flex', alignItems: 'start', background: '#00ff00' }}>\n    <img src=\"assets/mark.svg\" alt=\"\" />\n    <div style={{ width: 50, height: 50, background: 'url(assets/mark.svg)' }} />\n    <img src={`assets/people/${who}.svg`} alt=\"\" />\n  </div>\n);\n";
    let args = json!({ "path": "d", "artboards": [
        { "name": "Names", "width": 200, "height": 100, "source": source },
    ] });
    ok(&engine, "add_artboard", args).await;
    let view = embed(&engine, Some("names"), 200.0, 100.0).await;
    assert_eq!(view.problem, None);
    for x in [25, 75, 125] {
        assert_eq!(colour(&view.svg, x, 25), [0, 0, 255, 255], "at {x}");
    }
    assert_eq!(colour(&view.svg, 190, 95), [0, 255, 0, 255], "it fills the artboard");
    let said =
        ok(&engine, "look", json!({ "path": "d", "artboards": ["names"], "whole": true })).await;
    assert_eq!(said["artboards"][0]["size"], json!([400, 200]), "{said}");
    assert!(said["artboards"][0].get("missing").is_none(), "{said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_long_artboard_fits_in_its_picture() {
    let (_dir, engine) = project().await;
    let long = |height: u32| {
        format!(
            "export default () => <div style={{{{ height: {height}, background: '#00ff00' }}}} />;"
        )
    };
    let args = json!({ "path": "d", "artboards": [
        { "name": "Long", "width": 400, "height": 800, "source": long(4000) },
        { "name": "Endless", "width": 400, "height": 800, "source": long(20_000) },
    ] });
    ok(&engine, "add_artboard", args).await;
    let args = json!({ "path": "d", "artboards": ["long", "endless"], "whole": true });
    let said = ok(&engine, "look", args).await;
    for (one, wide) in said["artboards"].as_array().unwrap().iter().zip([157, 31]) {
        let size = |at: usize| one["size"][at].as_u64().unwrap_or_default();
        assert!((1560..=1568).contains(&size(1)) && size(0).abs_diff(wide) < 3, "{one}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_picture_is_kept_for_a_canvas_that_stopped_waiting() {
    let (_dir, engine) = project().await;
    // A canvas that never waits long enough for one picture to be drawn, but asks again.
    let mut asked = 0;
    let view = loop {
        let wait = Duration::from_millis(200);
        match tokio::time::timeout(wait, embed(&engine, None, 200.0, 100.0)).await {
            Ok(view) => break view,
            Err(_) => asked += 1,
        }
        assert!(asked < 300, "no picture in a minute");
    };
    assert_eq!(view.problem, None);
}

#[tokio::test(flavor = "multi_thread")]
async fn chosen_tweaks_and_open_suggestions_are_in_the_picture() {
    let (dir, engine) = project().await;
    let canvas = std::fs::read_to_string(dir.path().join("d/canvas.json")).unwrap();
    let mut canvas: Value = serde_json::from_str(&canvas).unwrap();
    canvas["tweaks"] = json!({ "poster": { "fill": "#0000ff" } });
    std::fs::write(dir.path().join("d/canvas.json"), canvas.to_string()).unwrap();
    let live = engine.docs.get("design:d").unwrap();
    for _ in 0..80 {
        if live::read(&live.doc().transact(), None).unwrap().manifest.tweaks.contains_key("poster")
        {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let view = embed(&engine, Some("poster"), 200.0, 100.0).await;
    assert_eq!(colour(&view.svg, 190, 50), [0, 0, 255, 255]);

    let args = json!({ "path": "d", "artboard": "poster", "find": "Hello", "replace": "Goodbye to all",
        "mode": "suggest", "reason": "Warmer" });
    ok(&engine, "propose_edit", args).await;
    let look =
        |suggested: bool| json!({ "path": "d", "artboards": ["poster"], "suggested": suggested });
    let now = call(&engine, "look", look(false)).await["content"][1].clone();
    let then = call(&engine, "look", look(true)).await["content"][1].clone();
    assert_eq!((&now["type"], &then["type"]), (&json!("image"), &json!("image")));
    assert_ne!(now["data"], then["data"]);
}
