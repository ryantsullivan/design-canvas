//! Components of the app that a design is for, used in artboards by import.

mod support;

use std::path::Path;
use std::sync::Arc;

use base64::Engine as _;
use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok};

const BADGE: &str = "import clsx from 'clsx';\nimport { forwardRef } from 'react';\nimport { label } from '@/words';\nimport styles from './Badge.module.css';\n\ninterface Props {\n  /** What it says. */\n  children?: string;\n  tone?: 'good' | 'bad';\n}\n\n/** Says how something stands. */\nexport const Badge = forwardRef<HTMLSpanElement, Props>(({ children = label, tone = 'good' }, ref) => (\n  <span ref={ref} className={clsx(styles.badge, styles[tone])}>{children}</span>\n));\n";

/// A small app with a package, an alias, a module of styles and a stylesheet for all of it.
const APP: &[(&str, &str)] = &[
    ("package.json", r#"{ "name": "shop" }"#),
    (
        "tsconfig.json",
        "{\n  // Read as the build does.\n  \"compilerOptions\": { \"paths\": { \"@/*\": [\"./src/*\"] } },\n}",
    ),
    ("node_modules/clsx/package.json", r#"{ "name": "clsx", "main": "index.js" }"#),
    ("node_modules/clsx/index.js", "module.exports = (...all) => all.filter(Boolean).join(' ');"),
    ("src/words.ts", "export const label: string = 'New';\n"),
    ("src/Badge.tsx", BADGE),
    (
        "src/Badge.module.css",
        ".badge { display: block; width: 100px; height: 100px; }\n.good { background: var(--good); }\n.bad { background: #ff0000; }\n",
    ),
    ("src/app.css", "@import './tokens.css';\nbody { margin: 0; }\n"),
    ("src/tokens.css", ":root { --good: #00ff00; }\n"),
];

fn project(more: &[(&str, &str)]) -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in APP.iter().chain(more) {
        write(dir.path(), path, text);
    }
    let engine = engine(dir.path());
    direct_design(dir.path());
    (dir, engine)
}

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

async fn add(engine: &Arc<Engine>, imports: &str, shown: &str) -> Value {
    let source = format!("{imports}\n\nexport default function Page() {{\n  return {shown};\n}}\n");
    let board =
        json!({ "name": "Page", "id": "page", "width": 200, "height": 100, "source": source });
    ok(engine, "add_artboard", json!({ "path": "d", "artboards": [board] })).await
}

/// The colour in the middle of the left half of the artboard, as Claude sees it.
async fn colour(engine: &Arc<Engine>) -> [u8; 3] {
    let seen = call(engine, "look", json!({ "path": "d", "artboards": ["page"] })).await;
    let content = seen["content"].as_array().unwrap();
    let picture = content.iter().find(|c| c["type"] == "image").unwrap_or_else(|| panic!("{seen}"));
    let png = base64::engine::general_purpose::STANDARD.decode(picture["data"].as_str().unwrap());
    let pixels = resvg::tiny_skia::Pixmap::decode_png(&png.unwrap()).unwrap();
    let pixel = pixels.pixel(pixels.width() / 4, pixels.height() * 9 / 10).unwrap();
    [pixel.red(), pixel.green(), pixel.blue()]
}

#[tokio::test(flavor = "multi_thread")]
async fn a_component_of_the_app_is_found_imported_and_drawn() {
    let (_dir, engine) = project(&[]);
    let found = ok(&engine, "find_components", json!({ "query": "badge" })).await;
    let badge = &found["components"][0];
    let line = badge["import"].as_str().unwrap();
    assert_eq!(line, "import { Badge } from '@repo/src/Badge';");
    assert_eq!(
        (&badge["file"], &badge["about"]),
        (&json!("src/Badge.tsx"), &json!("Says how something stands."))
    );
    assert_eq!(
        (&badge["problem"], &badge["props"][1]["name"]),
        (&Value::Null, &json!("tone")),
        "{found}"
    );
    assert_eq!(found["stylesheets"], json!(["@repo/src/app.css"]));

    let added = add(&engine, &format!("{line}\nimport '@repo/src/app.css';"), "<Badge />").await;
    assert_eq!(added["added"][0]["errors"], json!([]));
    assert_eq!(colour(&engine).await, [0, 255, 0]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_in_the_app_shows_in_the_design() {
    let (dir, engine) = project(&[]);
    let line = "import { Badge } from '@repo/src/Badge';";
    add(&engine, line, "<Badge tone=\"bad\" />").await;
    assert_eq!(colour(&engine).await, [255, 0, 0]);
    let styles =
        ".badge { width: 100px; height: 100px; display: block }\n.bad { background: #0000ff; }";
    write(dir.path(), "src/Badge.module.css", styles);
    assert_eq!(colour(&engine).await, [0, 0, 255]);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_import_that_cannot_be_used_says_why() {
    let more = [
        (
            "src/Chart.tsx",
            "import { draw } from 'charts';\nexport const Chart = () => <b>{draw()}</b>;\n",
        ),
        (
            "src/Panel.tsx",
            "import { Chart } from './Chart';\nexport const Panel = () => <Chart />;\n",
        ),
    ];
    let (_dir, engine) = project(&more);
    for (import, why) in [
        ("import { Panel } from '@repo/src/Panel';", "`src/Chart.tsx`: It needs `charts`"),
        ("import { Nope } from '@repo/src/Nope';", "There is no file `src/Nope`"),
        ("import { Bagde } from '@repo/src/Badge';", "no export called Bagde. It has: Badge"),
        ("import * as All from '@repo/src/Badge';", "Name what you import"),
        ("import { x } from '@repo/../secret';", "with no `..` in it"),
        ("import { Badge } from '../../../src/Badge';", "`@repo/`"),
    ] {
        // What is imported and not used does not count.
        let name = import.split([' ', '{', '}']).filter(|word| !word.is_empty()).nth(1).unwrap();
        let name = if name == "*" { "All" } else { name };
        let source = format!("{import}\nexport default () => <p>{{String({name})}}</p>;\n");
        let board = json!({ "name": "Page", "width": 200, "height": 100, "source": source });
        let said =
            call(&engine, "add_artboard", json!({ "path": "d", "artboards": [board] })).await;
        assert!(said.to_string().contains(why), "{import}: {said}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn what_real_apps_do_draws_too() {
    let more = [
        // Built for development, in a package.
        ("node_modules/dev-ui/package.json", r#"{ "main": "index.mjs" }"#),
        (
            "node_modules/dev-ui/index.mjs",
            "import { jsxDEV } from 'react/jsx-dev-runtime';\nexport const Box = (props) => jsxDEV('div', { ...props }, undefined, false);\n",
        ),
        // An effect that would run without end if the address were another object each time.
        (
            "src/Filters.tsx",
            "import { useEffect, useState } from 'react';\nimport { useSearchParams } from 'next/navigation';\nimport { Box } from 'dev-ui';\nexport interface FiltersProps { size: number }\nexport function Filters({ size }: FiltersProps) {\n  const params = useSearchParams();\n  const [, set] = useState<object>({});\n  useEffect(() => set({ of: params }), [params]);\n  return <Box style={{ width: size, height: size, background: '#0000ff' }} />;\n}\n",
        ),
        ("src/index.ts", "export * from './Filters';\n"),
    ];
    let (_dir, engine) = project(&more);
    let imports = "import { Filters, FiltersProps } from '@repo/src';\n\nconst args: FiltersProps = { size: 100 };";
    let added = add(&engine, imports, "<Filters {...args} />").await;
    assert_eq!(added["added"][0]["errors"], json!([]));
    assert_eq!(colour(&engine).await, [0, 0, 255]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_component_with_a_3d_library_of_its_own_draws_without_a_graphics_card() {
    let (_dir, engine) = project(&[
        ("node_modules/three/package.json", r#"{ "name": "three", "module": "three.js" }"#),
        (
            "node_modules/three/three.js",
            "export const REVISION = 'own';\nexport class Scene {}\nexport class WebGLRenderer { constructor() { throw new Error('No graphics card.'); } }\n",
        ),
        // A layer over it takes all that it exports.
        ("node_modules/layer/package.json", r#"{ "name": "layer", "module": "layer.js" }"#),
        ("node_modules/layer/layer.js", "export * from 'three';\n"),
        (
            "src/Globe.tsx",
            "import * as THREE from 'three';\nimport { WebGLRenderer } from 'layer';\n\nconst own = THREE.REVISION === 'own' && THREE.WebGLRenderer === WebGLRenderer;\nexport function Globe() {\n  const renderer = new THREE.WebGLRenderer();\n  renderer.setSize(10, 10);\n  renderer.render(new THREE.Scene());\n  const drawn = own && renderer.domElement.width === 10;\n  return <div style={{ width: 100, height: 100, background: drawn ? '#00ff00' : '#ff0000' }} />;\n}\n",
        ),
    ]);
    add(&engine, "import { Globe } from '@repo/src/Globe';", "<Globe />").await;
    assert_eq!(colour(&engine).await, [0, 255, 0]);
}

#[tokio::test]
async fn an_export_brings_the_components_along_and_looks_for_secrets_in_them() {
    let (dir, engine) = project(&[]);
    add(&engine, "import { Badge } from '@repo/src/Badge';", "<Badge />").await;
    let page = json!({ "path": "d", "format": "page", "artboards": ["page"] });
    ok(&engine, "export", page.clone()).await;
    let read = |name: &str| std::fs::read(dir.path().join(".design-canvas/exports/d").join(name));
    let html = String::from_utf8(read("d-page.html").unwrap()).unwrap();
    let data = html.split("<script>").nth(1).unwrap().strip_suffix("</script>").unwrap();
    let design: Value = serde_json::from_str(data).unwrap();
    let files = design["files"].as_object().unwrap();
    let (name, app) = files.iter().next().unwrap();
    // The frame asks for it by the last line of the artboard's code.
    let asked = name.strip_prefix("@repo:").unwrap();
    let code = design["drawn"]["page"]["code"].as_str().unwrap();
    assert!(code.ends_with(&format!("//# app={asked}")), "{code}");
    let app = base64::engine::general_purpose::STANDARD.decode(app["data"].as_str().unwrap());
    let app = String::from_utf8(app.unwrap()).unwrap();
    assert!(app.contains("forwardRef"), "{app}");
    assert!(!app.contains(&*dir.path().to_string_lossy()), "{app}");

    // Its file is not one of the design's own, and is looked at all the same, whatever is made.
    let key = ["AKIA", "Q3EGRZ7JN5XKTMWB"].concat();
    write(
        dir.path(),
        "src/words.ts",
        &format!("export const label = 'New';\nexport const key = '{key}';\n"),
    );
    for format in ["page", "review", "zip", "png", "pdf", "pptx", "deck", "doc"] {
        let mut args =
            json!({ "path": "d", "format": format, "artboards": ["page"], "start": "page" });
        if format == "doc" {
            args["to"] = json!("notes/plan.md");
        }
        let result = call(&engine, "export", args).await;
        let said = result["content"][0]["text"].as_str().unwrap();
        assert!(said.contains("src/words.ts, line 2"), "{format}: {said}");
    }
    let mut anyway = json!({ "path": "d", "format": "zip", "start": "page" });
    anyway["share_anyway"] = json!(true);
    ok(&engine, "export", anyway).await;
}

#[tokio::test]
async fn a_hand_off_names_the_files_of_the_app() {
    let (dir, engine) = project(&[]);
    add(&engine, "import { Badge } from '@repo/src/Badge';", "<Badge />").await;
    ok(&engine, "handoff", json!({ "path": "d" })).await;
    let read = |name: &str| std::fs::read_to_string(dir.path().join("handoff/d").join(name));
    assert!(read("README.md").unwrap().contains("do not build them again: `src/Badge`\n"));
    assert!(read("screens/page.tsx").unwrap().contains("from '@repo/src/Badge'"));
    let record: Value = serde_json::from_str(&read("handoff.json").unwrap()).unwrap();
    assert_eq!(record["artboards"][0]["fromApp"], json!(["src/Badge"]));
}
