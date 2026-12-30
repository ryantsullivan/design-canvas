//! Making kits, with the tokens, fonts and rules of the real starter kit.

mod support;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::Engine;
use canvas_engine::color::Color;
use serde_json::{Value, json};
use support::{call, ok};

fn write(root: &Path, path: &str, text: impl AsRef<[u8]>) {
    let file = root.join(path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text).unwrap();
}

fn read(root: &Path, path: &str) -> Value {
    serde_json::from_slice(&std::fs::read(root.join(path)).unwrap()).unwrap()
}

/// An engine whose starter kit is the real one, but for its built components.
fn engine(root: &Path) -> Arc<Engine> {
    let engine = support::engine(root);
    let real =
        Path::new(&std::env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../../starter-kit/kit");
    for folder in ["tokens", "fonts", "examples", "."] {
        for entry in std::fs::read_dir(real.join(folder)).unwrap().flatten() {
            if entry.file_type().unwrap().is_file() {
                let to = Path::new(".kit").join(folder).join(entry.file_name());
                write(root, to.to_str().unwrap(), std::fs::read(entry.path()).unwrap());
            }
        }
    }
    let catalog = std::fs::read(real.join("components/catalog.json")).unwrap();
    write(root, ".kit/components/catalog.json", catalog);
    engine
}

async fn refused(engine: &Arc<Engine>, name: &str, args: Value) -> String {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], true, "{name}: {result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

fn color(root: &Path, kit: &str, theme: &str, role: &str) -> String {
    let file = read(root, &format!("kits/{kit}/tokens/{theme}.json"));
    file["color"][role]["$value"].as_str().unwrap_or_default().to_string()
}

const APP: &str = "@import 'tailwindcss';
:root {
  --background: 40 33% 98%; /* paper */
  --foreground: 24 10% 10%;
  --card: 0 0% 100%;
  --primary: 164 78% 20%;
  --primary-foreground: 0 0% 100%;
  --muted: 40 20% 94%;
  --muted-foreground: 25 6% 42%;
  --border: 40 15% 88%;
  --destructive: 0 72% 42%;
  --ring: var(--primary);
  --chart-2: #b45309;
  --sidebar-primary: #ff00ff;
  --radius: 0.25rem;
  --font-sans: 'Orla Sans', system-ui, sans-serif;
}
.dark {
  --background: 24 10% 8%;
  --foreground: 40 20% 94%;
  --primary: 160 50% 60%;
}
.promo { --primary: red; }
@media print { :root { --foreground: black; } }
@font-face {
  font-family: 'Orla Sans';
  src: url('/fonts/orla.woff2') format('woff2');
  font-weight: 100 900;
}
";

#[tokio::test]
async fn a_kit_from_an_app() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    write(root, "src/app.css", APP);
    write(root, "public/fonts/orla.woff2", "wOF2 orla");
    write(root, "public/fonts/OFL.txt", "SIL Open Font License");
    write(root, "node_modules/x/theme.css", ":root { --primary: blue; }");
    let svg =
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24"/></svg>"#;
    write(root, "public/logo.svg", svg);
    for name in ["add", "close", "menu"] {
        write(root, &format!("src/icons/{name}.svg"), svg);
    }

    let made = ok(&engine, "kit_from", json!({ "id": "orla-app", "from": ["."] })).await;
    assert_eq!(
        (&made["ok"], &made["errors"], &made["warnings"]),
        (&json!(true), &json!([]), &json!([]))
    );
    assert_eq!(
        made["kit"],
        json!({ "id": "orla-app", "label": "Orla App", "folder": "kits/orla-app" })
    );
    let found = &made["found"];
    assert!(
        found["light.accent"].as_str().unwrap().ends_with("from `--primary` in src/app.css:6"),
        "{found}"
    );
    assert_eq!(found["font.sans"], "Orla Sans from `--font-sans` in src/app.css:16");
    assert_eq!(found["icons"], "3 icons in src/icons");

    let given = Color::parse("hsl(164 78% 20%)").unwrap().hex();
    for role in ["accent", "focus"] {
        assert_eq!(color(root, "orla-app", "light", role), given);
    }
    assert_eq!(color(root, "orla-app", "light", "chart-2"), "#b45309");
    assert_eq!(
        color(root, "orla-app", "dark", "accent"),
        Color::parse("hsl(160 50% 60%)").unwrap().hex()
    );
    // The dark theme says nothing about surfaces, so they sit around its background.
    let raised = Color::parse(&color(root, "orla-app", "dark", "surface-raised")).unwrap();
    assert!((0.2..0.4).contains(&raised.oklch().l), "{}", raised.hex());

    let kit = read(root, "kits/orla-app/kit.json");
    assert_eq!(kit["fonts"][0]["family"], "Orla Sans");
    assert_eq!((&kit["logo"], &kit["icons"]), (&json!("logo.svg"), &json!("icons")));
    for file in
        ["fonts/orla.woff2", "fonts/OFL.txt", "fonts/geist-mono.woff2", "rules.json", "guide.md"]
    {
        assert!(root.join("kits/orla-app").join(file).is_file(), "{file}");
    }
    let base = read(root, "kits/orla-app/tokens/base.json");
    assert_eq!(base["radius"]["md"]["$value"], "4px");
    assert_eq!(base["font"]["sans"]["$value"][0], "Orla Sans");

    // It can be used at once.
    assert_eq!(read(root, ".canvas/config.json")["kitDev"], json!(["kits/orla-app"]));
    let design = ok(&engine, "open_design", json!({ "path": "d", "kit": "orla-app" })).await;
    assert_eq!(design["problems"], json!([]));
}

#[tokio::test]
async fn a_kit_from_a_brief_reads_well_whatever_the_colour() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    let accents =
        ["#ffe600", "#0b5d4b", "#7f7f7f", "#000000", "#ff5a1f", "#00c2ff", "#c2185b", "#5b21b6"];
    for (n, accent) in accents.iter().enumerate() {
        let id = format!("k{n}");
        let args = json!({ "id": id, "light": { "accent": accent }, "fonts": { "serif": "Orla Serif" },
            "tokens": { "radius.md": "0px" }, "guide": "# Loud" });
        let made = ok(&engine, "kit_from", args).await;
        assert_eq!((&made["ok"], &made["errors"]), (&json!(true), &json!([])), "{accent}");
        // Only what was asked for can be hard to read.
        for warning in made["warnings"].as_array().unwrap() {
            let warning = warning.as_str().unwrap();
            assert!(warning.contains("accent") || warning.contains("Orla"), "{accent}: {warning}");
        }
        assert_eq!(color(root, &id, "light", "accent"), *accent);
        let guesses = made["guesses"].to_string();
        assert!(guesses.contains("Orla Serif"), "{guesses}");
        assert!(guesses.contains("No dark theme was given"), "{guesses}");
        assert_eq!(
            read(root, &format!("kits/{id}/tokens/base.json"))["radius"]["md"]["$value"],
            "0px"
        );
    }
    assert_eq!(std::fs::read_to_string(root.join("kits/k0/guide.md")).unwrap(), "# Loud\n");
}

#[tokio::test]
async fn a_found_colour_that_cannot_be_read_is_moved_and_said() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    let theme = "export const colors = { brand: { DEFAULT: '#ffb000', dark: '#8a5a00' }, gray: { 50: '#fafaf9', 900: '#1c1917' } };
        export default { theme: { fontFamily: { sans: ['Orla', 'sans-serif'] }, borderRadius: { md: '10px' } } };";
    write(root, "web/tailwind.config.ts", theme);
    write(
        root,
        "web/brand/tokens.json",
        r##"{"color":{"danger":{"$value":"#9f1239","$type":"color"}}}"##,
    );
    let made = ok(&engine, "kit_from", json!({ "id": "sun", "from": ["web"] })).await;
    assert_eq!(made["ok"], true, "{made}");
    let warnings = made["warnings"].as_array().unwrap();
    assert!(warnings.len() == 1 && warnings[0].as_str().unwrap().contains("Orla"), "{made}");
    let guesses = made["guesses"].to_string();
    assert!(guesses.contains("accent was #ffb000 in the files"), "{guesses}");
    assert_eq!(color(root, "sun", "light", "brand"), "#ffb000");
    assert_eq!(color(root, "sun", "light", "danger"), "#9f1239");
    // `dark` is a shade beside `DEFAULT`, and the dark theme is made from the light one.
    assert_eq!(color(root, "sun", "light", "accent-hover"), "#8a5a00");
    let dark = Color::parse(&color(root, "sun", "dark", "accent")).unwrap().oklch();
    assert!(dark.l > 0.7 && (60.0..90.0).contains(&dark.h), "{dark:?}");
    assert_eq!(color(root, "sun", "light", "text"), "#1c1917");
    assert_eq!(read(root, "kits/sun/tokens/base.json")["radius"]["md"]["$value"], "10px");
}

#[tokio::test]
async fn what_kit_from_refuses() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    let accent = json!({ "accent": "#0b5d4b" });
    for (args, says) in [
        (json!({ "id": "Acme" }), "cannot be a kit's id"),
        (json!({ "id": "acme" }), "Say what the kit is made from"),
        (json!({ "id": "acme", "from": ["../x"] }), "outside the project"),
        (json!({ "id": "acme", "from": ["x"] }), "nothing at `x`"),
        (json!({ "id": "acme", "light": { "main": "#000" } }), "no color role `main`"),
        (json!({ "id": "acme", "light": { "accent": "teal-ish" } }), "is not a color"),
        (json!({ "id": "acme", "light": accent, "folder": "../kit" }), "inside the project"),
        (
            json!({ "id": "acme", "light": accent, "tokens": { "radius.md": "1px;}" } }),
            "plain CSS value",
        ),
        (
            json!({ "id": "acme", "light": accent, "tokens": { "colour.x": "1px" } }),
            "is not a token",
        ),
        (json!({ "id": "starter", "light": accent }), "There is a kit `starter` already"),
    ] {
        let text = refused(&engine, "kit_from", args.clone()).await;
        assert!(text.contains(says), "{args}: {text}");
    }
    assert!(!root.join("kits").exists() && !root.join(".canvas/config.json").exists());

    ok(&engine, "kit_from", json!({ "id": "acme", "light": accent, "label": "Acme" })).await;
    let again = json!({ "id": "acme", "light": { "accent": "#5b21b6" } });
    assert!(refused(&engine, "kit_from", again.clone()).await.contains("`replace`"));
    // Made again, it keeps its version and what was written by hand.
    let mut kit = read(root, "kits/acme/kit.json");
    kit["version"] = json!("2.1.0");
    write(root, "kits/acme/kit.json", kit.to_string());
    write(root, "kits/acme/guide.md", "# Mine\n");
    let mut again = again;
    again["replace"] = json!(true);
    let made = ok(&engine, "kit_from", again.clone()).await;
    assert_eq!(made["kit"]["label"], "Acme");
    assert_eq!(read(root, "kits/acme/kit.json")["version"], "2.1.0");
    assert_eq!(std::fs::read_to_string(root.join("kits/acme/guide.md")).unwrap(), "# Mine\n");
    assert_eq!(color(root, "acme", "light", "accent"), "#5b21b6");

    write(root, ".canvas/config.json", r#"{"kit":"starter","locked":true}"#);
    assert!(refused(&engine, "kit_from", again).await.contains("locked to the kit `starter`"));
}

/// Make the kit `k` from one file, and answer with what was made.
async fn from_file(name: &str, text: &str) -> (tempfile::TempDir, Value) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    write(dir.path(), name, text);
    let made = ok(&engine, "kit_from", json!({ "id": "k", "from": ["."] })).await;
    assert_eq!(made["ok"], true, "{made}");
    (dir, made)
}

#[tokio::test]
async fn stylesheets_that_are_easy_to_misread() {
    // An address with slashes, a pale `--accent` beside `--primary`, themes to pick, a class whose
    // name holds `light`, translucent borders, and a dark theme that changes only the scale.
    let css = "@import url(//fonts.example/css?family=X);
:root { --gray-1: #ffffff; --gray-12: #171717; --background: var(--gray-1); --foreground: var(--gray-12);
  --primary: #0b5d4b; --accent: hsl(240 4.8% 95.9%); --input: #8a8a8a;
  --radius: 0.625rem; --radius-md: calc(var(--radius) - 2px); --radius-lg: var(--radius); }
.dark { --gray-1: #101010; --gray-12: #ededed; --input: oklch(1 0 0 / 15%); }
[data-theme='rose'] { --primary: #e11d48; }
.highlight { --primary: #ffff00; }
.btn-light { --primary: #ffffff; }";
    let (dir, made) = from_file("app.css", css).await;
    let color = |theme, role| color(dir.path(), "k", theme, role);
    assert_eq!(color("light", "accent"), "#0b5d4b", "{made}");
    assert_eq!(color("light", "surface-hover"), "#f4f4f5");
    assert_eq!(
        (color("dark", "canvas"), color("dark", "text")),
        ("#101010".into(), "#ededed".into())
    );
    let edge = Color::parse(&color("dark", "control-border")).unwrap().oklch().l;
    assert!((0.4..0.65).contains(&edge), "{edge}");
    let base = read(dir.path(), "kits/k/tokens/base.json");
    let radius = |size: &str| base["radius"][size]["$value"].clone();
    assert_eq!((radius("md"), radius("lg")), (json!("8px"), json!("10px")));

    // Dark by default, with a little more in `.dark`.
    let css = ":root { --background: #0b0b0c; --foreground: #eee; } .dark { --primary: #8db0ff; }";
    let (dir, made) = from_file("app.css", css).await;
    assert_eq!(self::color(dir.path(), "k", "dark", "canvas"), "#0b0b0c");
    let light = Color::parse(&self::color(dir.path(), "k", "light", "canvas")).unwrap();
    assert!(
        light.oklch().l > 0.9 && made["guesses"][0].as_str().unwrap().contains("dark by default")
    );
}

#[tokio::test]
async fn theme_objects_and_token_files_that_are_easy_to_misread() {
    let theme = "export const Note = () => <p>Don't</p>;
const light = { palette: { primary: { main: '#1565c0', dark: '#0d47a1' }, error: { main: '#9f1239' } }, shape: { borderRadius: 2 } };
const dark = { palette: { primary: { main: '#90caf9', dark: '#a5d5fa' } } };";
    let (dir, made) = from_file("theme.tsx", theme).await;
    let color = |theme, role| color(dir.path(), "k", theme, role);
    assert_eq!(
        (color("light", "accent"), color("light", "accent-hover")),
        ("#1565c0".into(), "#0d47a1".into()),
        "{made}"
    );
    assert_eq!(
        (color("dark", "accent"), color("dark", "accent-hover")),
        ("#90caf9".into(), "#a5d5fa".into())
    );
    assert_eq!(color("light", "danger"), "#9f1239");
    assert_eq!(read(dir.path(), "kits/k/tokens/base.json")["radius"]["md"]["$value"], "2px");

    let tokens = r#"{ "color": { "primary": { "$value": { "colorSpace": "srgb", "components": [0, 0, 1] } } },
        "radius": { "md": { "$value": { "value": 6, "unit": "px" } } } }"#;
    let (dir, made) = from_file("tokens.json", tokens).await;
    assert_eq!(self::color(dir.path(), "k", "light", "accent"), "#0000ff", "{made}");
    assert_eq!(read(dir.path(), "kits/k/tokens/base.json")["radius"]["md"]["$value"], "6px");
}

#[tokio::test]
async fn fonts_of_one_name_and_one_font_of_two_weights() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    for family in ["sans", "mono"] {
        write(root, &format!("fonts/{family}/regular.woff2"), format!("wOF2 {family}"));
        write(root, &format!("fonts/{family}/OFL.txt"), format!("licence of {family}"));
    }
    write(root, "fonts/pointer/Birch-Bold.woff2", "version https://large-files.example/spec/v1");
    let face = |family: &str, weight: &str| {
        format!(
            "@font-face {{ font-family: 'Orla {family}'; src: url(fonts/{family}/regular.woff2); font-weight: {weight}; }}\n"
        )
    };
    let css = [face("sans", "400"), face("sans", "bolder"), face("mono", "400 oops")].concat();
    write(
        root,
        "app.css",
        css + ":root { --primary: #0b5d4b; --font-sans: 'Orla sans'; --font-mono: 'Orla mono'; }",
    );
    let made = ok(&engine, "kit_from", json!({ "id": "k", "from": ["."] })).await;
    assert_eq!(made["ok"], true, "{made}");
    assert!(made["guesses"].to_string().contains("Birch-Bold.woff2 is not a WOFF2 font"), "{made}");
    let fonts = read(root, "kits/k/kit.json")["fonts"].clone();
    let of = |family: &str| -> Vec<Value> {
        let all = fonts.as_array().unwrap().iter();
        all.filter(|font| font["family"] == family).cloned().collect()
    };
    let sans = of("Orla sans");
    assert_eq!((sans.len(), &sans[0]["weight"], &sans[1]["weight"]), (2, &json!(400), &json!(700)));
    assert_eq!(sans[0]["file"], sans[1]["file"]);
    let mono = &of("Orla mono")[0];
    let text = |path: &str| std::fs::read_to_string(root.join("kits/k").join(path)).unwrap();
    assert_eq!(
        (text(sans[0]["file"].as_str().unwrap()), text(mono["file"].as_str().unwrap())),
        ("wOF2 sans".into(), "wOF2 mono".into())
    );
    assert_eq!(text("fonts/orla-mono-OFL.txt"), "licence of mono");
}

#[tokio::test]
async fn making_a_kit_again_touches_only_what_is_made() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    write(root, "src/tokens/light.json", "{}");
    write(root, "app.css", ":root { --primary: #0b5d4b; }");
    let icon =
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24"/></svg>"#;
    for name in ["add", "cart", "menu", "close"] {
        write(root, &format!("icons/{name}.svg"), icon);
    }
    let args = json!({ "id": "acme", "folder": "design/acme", "from": ["."], "light": { "comment": "#ffe0b2" } });
    ok(&engine, "kit_from", args.clone()).await;
    let tokens = read(root, "design/acme/tokens/light.json");
    assert_eq!(tokens["color"]["comment"]["$value"], "#ffe0b2");

    // What was made before is not read as the app, and what this does not make stays.
    let mut kit = read(root, "design/acme/kit.json");
    kit["importMap"] = json!({});
    write(root, "design/acme/kit.json", kit.to_string());
    write(root, "app.css", ":root { --primary: #5b21b6; }");
    std::fs::remove_file(root.join("icons/cart.svg")).unwrap();
    let mut again = args.clone();
    again["replace"] = json!(true);
    let made = ok(&engine, "kit_from", again.clone()).await;
    let tokens = read(root, "design/acme/tokens/light.json");
    assert_eq!(tokens["color"]["accent"]["$value"], "#5b21b6");
    assert_eq!(read(root, "design/acme/kit.json")["importMap"], json!({}));
    assert!(
        made["guesses"].to_string().contains("not in the files that were read: cart.svg"),
        "{made}"
    );

    for folder in ["src", "design"] {
        again["folder"] = json!(folder);
        again["id"] = json!("other");
        let text = refused(&engine, "kit_from", again.clone()).await;
        assert!(text.contains("does not hold the kit `other`"), "{text}");
    }
    let long = json!({ "id": "long", "light": { "accent": "#0b5d4b" }, "label": "x".repeat(81) });
    assert!(refused(&engine, "kit_from", long).await.contains("80 characters"));
    let bare =
        json!({ "id": "bare", "light": { "accent": "#0b5d4b" }, "tokens": { "radius.md": 4 } });
    assert!(refused(&engine, "kit_from", bare).await.contains("needs a unit"));

    // Side by side, each kit is in the project's list.
    let two = ["birch", "cedar"].map(|id| json!({ "id": id, "light": { "accent": "#0b5d4b" } }));
    tokio::join!(ok(&engine, "kit_from", two[0].clone()), ok(&engine, "kit_from", two[1].clone()));
    assert_eq!(read(root, ".canvas/config.json")["kitDev"].as_array().unwrap().len(), 3);
}

#[tokio::test]
async fn a_specimen_shows_every_token_and_component() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    let icon = r#"<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M0 0h48"/></svg>"#;
    write(root, "brand/logo.svg", icon);
    for name in ["add", "close", "menu"] {
        write(root, &format!("brand/icons/{name}.svg"), icon);
    }
    let kit = json!({ "id": "acme", "from": ["brand"], "light": { "accent": "#ffd400" } });
    ok(&engine, "kit_from", kit).await;
    let args = json!({ "kit": "acme", "checks": ["Is this the right yellow?"] });
    let made = ok(&engine, "kit_specimen", args.clone()).await;
    assert_eq!((&made["path"], &made["created"]), (&json!("designs/acme-specimen"), &json!(true)));
    let folder = root.join("designs/acme-specimen");
    let source =
        |id: &str| std::fs::read_to_string(folder.join(format!("artboards/{id}.tsx"))).unwrap();
    let canvas = || read(root, "designs/acme-specimen/canvas.json");

    for theme in ["light", "dark"] {
        let tokens = read(root, &format!("kits/acme/tokens/{theme}.json"));
        for role in
            tokens["color"].as_object().unwrap().keys().filter(|role| !role.starts_with('$'))
        {
            assert!(
                source(&format!("colors-{theme}")).contains(&format!("var(--color-{role})")),
                "{role}"
            );
        }
    }
    let base = read(root, "kits/acme/tokens/base.json");
    let shown = source("type") + &source("shape");
    for (group, tokens) in
        base.as_object().unwrap().iter().filter(|(name, _)| !name.starts_with('$'))
    {
        for name in tokens.as_object().unwrap().keys().filter(|name| !name.starts_with('$')) {
            assert!(shown.contains(&format!("\"{group}-{name}\"")), "{group}.{name}");
        }
    }
    let catalog = read(root, ".kit/components/catalog.json");
    let boards = made["artboards"].to_string();
    for component in catalog["components"].as_array().unwrap() {
        let example = component["example"].as_str().unwrap();
        let name = example.trim_start_matches("examples/").trim_end_matches(".tsx");
        assert!(boards.contains(&format!("component-{name}\"")), "{example}");
    }
    let sheet = std::fs::read_to_string(folder.join("assets/icons.svg")).unwrap();
    assert!(
        canvas_engine::kits::is_plain_svg(&sheet) && !sheet.contains("width=\"48\""),
        "{sheet}"
    );
    assert!(folder.join("assets/logo.svg").is_file() && folder.join("assets/hills.svg").is_file());

    // Every board compiles, and none lies on another.
    for board in canvas()["artboards"].as_array().unwrap() {
        let id = board["id"].as_str().unwrap();
        let read =
            ok(&engine, "read_design", json!({ "path": "designs/acme-specimen", "artboard": id }))
                .await;
        assert!(read["errors"].as_array().is_none_or(|errors| errors.is_empty()), "{id}: {read}");
    }
    let place =
        |board: &Value| ["x", "y", "width", "height"].map(|side| board[side].as_f64().unwrap());
    let places: Vec<_> = canvas()["artboards"].as_array().unwrap().iter().map(place).collect();
    for (n, a) in places.iter().enumerate() {
        let hit = |b: &[f64; 4]| {
            a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
        };
        assert!(!places[n + 1..].iter().any(hit), "{n}");
    }
    let notes = canvas()["notes"].clone();
    assert_eq!(notes[0]["text"], "Is this the right yellow?");
    assert!(notes.to_string().contains("accent on surface reaches"), "{notes}");

    // Made again: what a person moved, wrote and added stays, and the new colour shows.
    let design = json!("designs/acme-specimen");
    ok(&engine, "update_artboard", json!({ "path": design, "artboard": "type", "x": -5000 })).await;
    ok(&engine, "add_artboard", json!({ "path": design, "artboards": [{ "name": "Mine" }] })).await;
    let kit = json!({ "id": "acme", "light": { "accent": "#0b5d4b" }, "replace": true });
    ok(&engine, "kit_from", kit).await;
    let again = ok(&engine, "kit_specimen", json!({ "kit": "acme" })).await;
    assert_eq!(again["created"], false);
    assert!(source("colors-light").contains("#0b5d4b"));
    let now = canvas();
    let find = |id: &str| {
        now["artboards"].as_array().unwrap().iter().find(|b| b["id"] == id).unwrap().clone()
    };
    assert_eq!((&find("type")["x"], &find("mine")["name"]), (&json!(-5000), &json!("Mine")));
    // What the checker said is put right; what Claude asked is still for the person to answer.
    let notes = now["notes"].as_array().unwrap();
    assert_eq!((notes.len(), &notes[0]["text"]), (1, &json!("Is this the right yellow?")));
    ok(&engine, "kit_specimen", json!({ "kit": "acme", "checks": [] })).await;
    assert!(canvas().get("notes").is_none());

    // What the kit's changes move is moved, and an artboard of the person's keeps its id and code.
    let x = find("brand")["x"].clone();
    ok(&engine, "use_kit", json!({ "kit": "starter", "path": design })).await;
    let mine = json!({ "path": design, "artboards": [{ "name": "Component extra" }] });
    ok(&engine, "add_artboard", mine).await;
    let mine = source("component-extra");
    let mut catalog = read(root, ".kit/components/catalog.json");
    let list = catalog["components"].as_array_mut().unwrap();
    list.retain(|component| component["example"] != "examples/badge.tsx");
    for (name, folder) in [("Extra", "more"), ("Most", "most")] {
        list.push(json!({ "name": name, "group": "Actions", "props": {}, "example": format!("examples/{folder}/extra.tsx") }));
    }
    write(root, ".kit/components/catalog.json", catalog.to_string());
    let example = "import logo from \"./logo.svg\";\nexport default function Specimen() {\n  return <img src={logo} alt=\"\" />;\n}\n";
    write(root, ".kit/examples/more/extra.tsx", example);
    write(root, ".kit/examples/more/logo.svg", icon.replace("M0 0h48", "M1 1h8"));
    write(
        root,
        ".kit/examples/most/extra.tsx",
        example.replace("./logo.svg", "../assets/logo.svg"),
    );
    let mut kit = read(root, "kits/acme/kit.json");
    kit["label"] = json!("Acme \"Bold\"");
    write(root, "kits/acme/kit.json", kit.to_string());
    let mut light = read(root, "kits/acme/tokens/light.json");
    for step in 1..=9 {
        light["color"]["deep"][format!("{step}00")] = json!({ "$value": "#123456" });
    }
    write(root, "kits/acme/tokens/light.json", light.to_string());
    let made = ok(&engine, "kit_specimen", json!({ "kit": "acme" })).await;
    let boards = made["artboards"].to_string();
    assert!(
        boards.contains("\"kit-component-extra\"") && boards.contains("\"component-extra-2\""),
        "{boards}"
    );
    assert_eq!(source("component-extra"), mine);
    assert!(source("colors-light").contains("var(--color-deep-500)"));
    assert!(source("kit-component-extra").contains("\"../assets/extra-logo.svg\""));
    let now = canvas();
    assert_eq!(now["kit"], "acme");
    let all = now["artboards"].as_array().unwrap();
    assert!(!all.iter().any(|board| board["id"] == "component-badge"));
    let find = |id: &str| all.iter().find(|board| board["id"] == id).unwrap();
    assert_eq!((&find("type")["x"], &find("brand")["x"]), (&json!(-5000), &x));
    assert!(find("component-button")["y"].as_f64() >= find("colors-light")["height"].as_f64());
    for id in ["brand", "kit-component-extra", "component-extra-2"] {
        let read = ok(&engine, "read_design", json!({ "path": design, "artboard": id })).await;
        assert!(read["errors"].as_array().is_none_or(|errors| errors.is_empty()), "{id}: {read}");
    }

    let settle = |state: &str| json!({ "path": design, "state": state });
    ok(&engine, "set_review_state", settle("approved")).await;
    let text = refused(&engine, "kit_specimen", json!({ "kit": "acme" })).await;
    assert!(text.contains("in review or approved"), "{text}");
    ok(&engine, "set_review_state", settle("draft")).await;

    ok(&engine, "open_design", json!({ "path": "designs/other" })).await;
    let text =
        refused(&engine, "kit_specimen", json!({ "kit": "acme", "path": "designs/other" })).await;
    assert!(text.contains("is not the specimen of `acme`"), "{text}");
}

#[tokio::test]
async fn an_export_follows_what_changed() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let engine = engine(root);
    let kit =
        json!({ "id": "acme", "light": { "accent": "#0b5d4b" }, "description": "Quiet: green." });
    ok(&engine, "kit_from", kit).await;
    let export = |args: Value| {
        let engine = engine.clone();
        async move { ok(&engine, "kit_export", args).await }
    };
    let first = export(json!({ "kit": "acme" })).await;
    assert_eq!((&first["version"], &first["last_version"]), (&json!("0.1.0"), &Value::Null));
    let folder = ".design-canvas/exports/kits/acme";
    let plugin = read(root, &format!("{folder}/.claude-plugin/plugin.json"));
    assert_eq!((&plugin["name"], &plugin["version"]), (&json!("acme-kit"), &json!("0.1.0")));
    let skill =
        std::fs::read_to_string(root.join(folder).join("skills/acme-kit/SKILL.md")).unwrap();
    assert!(skill.contains("| `accent` | #0b5d4b |"), "{skill}");
    assert!(!root.join(folder).join("kit/release.json").exists());
    // As others get it, it is a kit like any other.
    let (kit, check) = canvas_engine::kits::check_kit(&root.join(folder));
    assert!(kit.is_some() && check.ok(), "{:?}", check.errors);

    // Nothing changed, then words, then a value, then a token that is gone.
    assert_eq!(export(json!({ "kit": "acme" })).await["version"], "0.1.0");
    write(root, "kits/acme/guide.md", "# Mine\n");
    assert_eq!(export(json!({ "kit": "acme" })).await["version"], "0.1.1");
    let light = "kits/acme/tokens/light.json";
    let mut tokens = read(root, light);
    tokens["color"]["accent"]["$value"] = json!("#0b5d4c");
    write(root, light, tokens.to_string());
    let minor = export(json!({ "kit": "acme" })).await;
    assert_eq!(minor["version"], "0.2.0");
    assert!(
        minor["changes"][0]
            .as_str()
            .unwrap()
            .contains("`color.accent` (light) from #0b5d4b to #0b5d4c")
    );
    assert_eq!(read(root, "kits/acme/kit.json")["version"], "0.2.0");

    for theme in ["light", "dark"] {
        let path = format!("kits/acme/tokens/{theme}.json");
        let mut tokens = read(root, &path);
        let colors = tokens["color"].as_object_mut().unwrap();
        let soft = colors.remove("accent-soft").unwrap();
        colors.insert("accent-tint".into(), soft);
        write(root, &path, tokens.to_string());
    }
    write(
        root,
        "src/a.css",
        "a {\n  color: var(--color-accent);\n  background: var(--color-accent-soft);\n}\n",
    );
    write(root, "docs/look.md", "Use color.accent-soft here, and never --color-accent-soft-2.\n");
    let gone = json!([{ "token": "color.accent-soft", "instead": "color.accent-tint", "used": ["docs/look.md:1", "src/a.css:3"] }]);
    assert_eq!(ok(&engine, "kit_check", json!({ "kit": "acme" })).await["gone"], gone);
    let preview = export(json!({ "kit": "acme", "preview": true })).await;
    assert_eq!((&preview["version"], &preview["gone"]), (&json!("1.0.0"), &gone));
    assert_eq!(read(root, "kits/acme/kit.json")["version"], "0.2.0");
    // A later version that the person chose is kept.
    let mut kit = read(root, "kits/acme/kit.json");
    kit["version"] = json!("2.0.0");
    write(root, "kits/acme/kit.json", kit.to_string());
    let major = export(json!({ "kit": "acme", "to": "plugins/acme" })).await;
    assert_eq!((&major["version"], &major["last_version"]), (&json!("2.0.0"), &json!("0.2.0")));
    assert_eq!(read(root, "plugins/acme/kit/kit.json")["version"], "2.0.0");

    // Exports and specimens are made again, so they are not places to change.
    ok(&engine, "kit_specimen", json!({ "kit": "acme" })).await;
    for theme in ["light", "dark"] {
        let path = format!("kits/acme/tokens/{theme}.json");
        let mut tokens = read(root, &path);
        tokens["color"].as_object_mut().unwrap().remove("accent-tint");
        write(root, &path, tokens.to_string());
        let check = ok(&engine, "kit_check", json!({ "kit": "acme" })).await;
        let says = check["breaking"][0].as_str().unwrap();
        if theme == "light" {
            assert_eq!(says, "The token `color.accent-tint` is gone from the light tokens.");
        } else {
            assert_eq!(says, "The token `color.accent-tint` is gone.");
            assert_eq!(check["gone"][0]["used"], json!([]));
        }
    }

    // One that is kept as a plugin, with a link in it, by the plugin's folder.
    let own = json!({ "canvasKit": 1, "id": "birch", "label": "Birch", "version": "1.0.0-beta.1", "tokens": { "light": "light.json" } });
    write(root, "brand/kit/kit.json", own.to_string());
    write(root, "brand/.claude-plugin/plugin.json", r#"{"name":"birch","version":"1.0.0-beta.1"}"#);
    let accent = |value: &str| {
        write(
            root,
            "brand/kit/one.json",
            json!({ "color": { "accent": { "$value": value } } }).to_string(),
        )
    };
    accent("#0b5d4b");
    support::link("one.json", root.join("brand/kit/light.json"));
    assert_eq!(export(json!({ "kit": "brand" })).await["version"], "1.0.0-beta.1");
    assert!(root.join(".design-canvas/exports/kits/birch/kit/light.json").is_file());
    accent("#0b5d4c");
    assert_eq!(export(json!({ "kit": "brand" })).await["version"], "1.0.0-beta.2");
    assert_eq!(read(root, "brand/.claude-plugin/plugin.json")["version"], "1.0.0-beta.2");
    accent("#0b5d4d");
    write(root, "brand/kit/kit.json", own.to_string().replace("-beta.1", ""));
    write(root, "brand/.claude-plugin/plugin.json", r#"{"name":"birch","version":"1.0.0"}"#);
    assert_eq!(export(json!({ "kit": "brand" })).await["version"], "1.0.0");

    // What cannot be exported, and where to.
    write(root, "src/b.css", "");
    for (args, says) in [
        (json!({ "kit": "starter" }), "is not made in this project"),
        (json!({ "kit": "acme", "to": "src" }), "holds something else"),
        (json!({ "kit": "acme", "to": "kits/acme/out" }), "outside the kit's own folder"),
        (json!({ "kit": "birch" }), "is not installed"),
    ] {
        let text = refused(&engine, "kit_export", args.clone()).await;
        assert!(text.contains(says), "{args}: {text}");
    }
    let rules = read(root, "kits/acme/rules.json");
    for (wrong, says) in
        [("{", "not valid JSON"), (r#"{"version":1,"contrast":{"text":"high"}}"#, "contrast")]
    {
        write(root, "kits/acme/rules.json", wrong);
        let check = ok(&engine, "kit_check", json!({ "kit": "acme" })).await;
        let errors = check["errors"].to_string();
        assert!(
            check["ok"] == false && errors.contains("rules.json: ") && errors.contains(says),
            "{errors}"
        );
    }
    write(root, "kits/acme/rules.json", rules.to_string());
    write(root, "kits/acme/tokens/base.json", "{");
    assert!(refused(&engine, "kit_export", json!({ "kit": "acme" })).await.contains("Fix the kit"));
    write(root, ".canvas/config.json", r#"{"kit":"starter","locked":true}"#);
    assert!(refused(&engine, "kit_export", json!({ "kit": "kits/acme" })).await.contains("locked"));
}
