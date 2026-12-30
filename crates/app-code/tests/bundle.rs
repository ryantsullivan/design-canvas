//! Components of a made-up app, brought together with what they need. `design-canvas` has the tests
//! that run and draw the result.

use std::path::Path;
use std::sync::Arc;

use app_code::{Bundle, Want, bundle, find};

const BADGE: &str = "export const Badge = () => <b>New</b>;\n";

fn app(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in files {
        write(dir.path(), path, text);
    }
    dir
}

fn write(root: &Path, path: &str, text: &str) {
    let path = root.join(path);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn want(from: &str, names: &[&str]) -> Want {
    Want::from([(from.to_string(), names.iter().map(ToString::to_string).collect())])
}

fn made(files: &[(&str, &str)], from: &str, names: &[&str]) -> Arc<Bundle> {
    bundle(app(files).path(), &want(from, names)).unwrap()
}

fn trouble(files: &[(&str, &str)], from: &str) -> String {
    let mut troubles = bundle(app(files).path(), &want(from, &["Badge"])).unwrap_err();
    assert_eq!((troubles.len(), troubles[0].import.as_str()), (1, from));
    troubles.remove(0).message
}

#[test]
fn a_package_and_an_alias_are_followed_and_react_is_shared() {
    let files = [
        (
            "tsconfig.json",
            r##"{ "compilerOptions": { "baseUrl": ".", "paths": { "#ui/*": ["lib/*"] } } }"##,
        ),
        (
            "lib/Badge.tsx",
            "import { useState } from 'react';\nimport { pick } from 'picker';\nimport { word } from './word.js';\nexport const Badge = () => <b>{pick(word, useState)}</b>;\n",
        ),
        ("lib/word.ts", "export const word: string = 'from TypeScript';\n"),
        ("src/index.ts", "export * from '#ui/Badge';\n"),
        (
            "node_modules/picker/package.json",
            r#"{ "exports": { ".": { "node": "./node.js", "import": "./index.mjs" } } }"#,
        ),
        ("node_modules/picker/index.mjs", "export const pick = (one) => one + ' picked';\n"),
    ];
    let bundle = made(&files, "@repo/src", &["Badge"]);
    for part in ["from TypeScript", "' picked'", "import * as shared0 from \"react\";"] {
        assert!(bundle.code.contains(part), "{part}: {}", bundle.code);
    }
    let modules = bundle.modules();
    assert_eq!(modules.keys().collect::<Vec<_>>(), ["@repo", "@repo/src"]);
    assert!(modules["@repo/src"].contains("as Badge }"), "{}", modules["@repo/src"]);
}

#[test]
fn styles_come_in_order_with_their_pictures_inside() {
    let files = [
        (
            "src/Badge.tsx",
            "import '@acme/ui/reset.css';\nimport './badge.scss';\nimport styles from './own.module.css';\nexport const Badge = () => <b className={styles.big}>New</b>;\n",
        ),
        (
            "src/badge.scss",
            "@use 'colours' as c;\n.badge { color: c.$ink; &:hover { background: url('/dot.svg'); } }\n",
        ),
        ("src/_colours.scss", "$ink: #123456;\n"),
        ("src/own.module.css", ".small { margin: 0 }\n.big { composes: small; padding: 0 }\n"),
        ("public/dot.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"),
        ("node_modules/@acme/ui/package.json", "{}"),
        (
            "node_modules/@acme/ui/reset.css",
            "@import url('https://fonts.example/a.css');\n.reset { top: 0; background: url(gone.png) }\n",
        ),
    ];
    let bundle = made(&files, "@repo/src/Badge", &["Badge"]);
    let at = |part: &str| bundle.css.find(part).unwrap_or_else(|| panic!("{part}: {}", bundle.css));
    assert!(at(".reset") < at("#123456") && at("#123456") < at("data:image/svg+xml;base64,"));
    assert!(at("data:image") < at("_big"));
    assert!(!bundle.css.contains("fonts.example"), "{}", bundle.css);
    let notes = bundle.notes.join("\n");
    assert!(notes.contains("https://fonts.example/a.css") && notes.contains("gone.png"), "{notes}");
}

#[test]
fn tailwind_says_to_use_what_was_built() {
    let files = [
        ("src/Badge.tsx", "import './a.css';\nexport const Badge = () => <b/>;\n"),
        ("src/a.css", "@tailwind base;\n.x { @apply p-4; }\n"),
    ];
    let notes = made(&files, "@repo/src/Badge", &["Badge"]).notes.join("\n");
    assert!(notes.contains("written for Tailwind"), "{notes}");
}

#[test]
fn what_only_works_elsewhere_has_a_stand_in() {
    let files = [
        (
            "src/Badge.tsx",
            "import 'server-only';\nimport Link from 'next/link';\nimport { useRouter } from 'next/navigation';\nimport logo from './logo.svg';\nimport { createHash } from 'node:crypto';\nexport const Badge = () => <Link href={useRouter().pathname}>{logo}{createHash}</Link>;\n",
        ),
        ("src/logo.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"),
    ];
    let bundle = made(&files, "@repo/src/Badge", &["Badge"]);
    assert!(bundle.code.contains("data:image/svg+xml;base64,"));
    assert!(bundle.notes[0].contains("`crypto`, which only a server has"), "{:?}", bundle.notes);
}

#[test]
fn a_missing_part_is_named_with_the_way_to_it() {
    let files = [
        ("src/Badge.tsx", "export { Badge } from './inner';\n"),
        ("src/inner.tsx", "import 'gone';\nexport const Badge = () => <b/>;\n"),
    ];
    let said = trouble(&files, "@repo/src/Badge");
    assert_eq!(
        said,
        "`src/inner.tsx`: It needs `gone`, which is not there. Install the project's packages if they are not. It is needed through src/Badge.tsx > src/inner.tsx."
    );
    // A `require` that the code is ready to go without is no trouble.
    let files = [(
        "src/Badge.js",
        "let x;\ntry { x = require('gone'); } catch {}\nexports.Badge = () => x;\n",
    )];
    made(&files, "@repo/src/Badge", &["Badge"]);
}

#[cfg(unix)]
#[test]
fn nothing_outside_the_project_is_read() {
    let other = app(&[
        ("secret.ts", "export const secret = 'hidden words';\n"),
        ("s.css", ".hidden {}"),
        ("_s.scss", ".hidden { top: 0 }"),
    ]);
    let path = other.path().display();
    for source in [
        format!("import {{ secret }} from '{path}/secret';\nexport const Badge = () => secret;\n"),
        "import { secret } from './link';\nexport const Badge = () => secret;\n".to_string(),
        "import './out.scss';\nexport const Badge = () => 1;\n".to_string(),
        "import './out.css';\nexport const Badge = () => 1;\n".to_string(),
    ] {
        let sass = format!("@import '{path}/s';");
        let css = format!("@import '{path}/s.css';\n.x {{ background: url('{path}/s.css') }}");
        let dir =
            app(&[("src/Badge.tsx", &source), ("src/out.scss", &sass), ("src/out.css", &css)]);
        link(other.path().join("secret.ts"), dir.path().join("src/link.ts"));
        match bundle(dir.path(), &want("@repo/src/Badge", &["Badge"])) {
            Ok(bundle) => assert!(!bundle.code.contains("hidden"), "{source}: {}", bundle.code),
            Err(troubles) => assert!(!troubles[0].message.contains("hidden"), "{troubles:?}"),
        }
    }
}

#[test]
fn a_change_deep_inside_is_noticed() {
    let dir = app(&[
        ("src/Badge.tsx", "import './a.css';\nexport const Badge = () => <b/>;\n"),
        ("src/a.css", "@import './b.css';"),
        ("src/b.css", ".old { top: 0 }"),
    ]);
    let want = want("@repo/src/Badge", &["Badge"]);
    let first = bundle(dir.path(), &want).unwrap();
    assert!(Arc::ptr_eq(&first, &bundle(dir.path(), &want).unwrap()));
    write(dir.path(), "src/b.css", ".newer { top: 0 }");
    let second = bundle(dir.path(), &want).unwrap();
    assert!(second.css.contains(".newer") && first.stamp != second.stamp, "{}", second.css);
}

#[test]
fn finding_leaves_out_what_is_not_the_apps() {
    let files = [
        ("src/Badge.tsx", BADGE),
        ("src/Badge.test.tsx", BADGE),
        ("src/Badge.stories.tsx", BADGE),
        ("src/badge-list/index.tsx", "export default () => <ul/>;\n"),
        ("src/app/badges/page.tsx", "export default function Badges() { return <main/>; }\n"),
        ("src/words.ts", "export const badge = 'badge';\n"),
        ("node_modules/x/Badge.tsx", BADGE),
        ("designs/a/canvas.json", "{}"),
        ("designs/a/artboards/Badge.tsx", BADGE),
    ];
    let dir = app(&files);
    let found = find(dir.path(), dir.path(), "badge", 2);
    let lines: Vec<&str> = found.components.iter().map(|c| c.import.as_str()).collect();
    let expected = [
        "import { Badge } from '@repo/src/Badge';",
        "import Badges from '@repo/src/app/badges/page';",
    ];
    assert_eq!((lines.as_slice(), found.total), (expected.as_slice(), 3));
    let list = find(dir.path(), &dir.path().join("src/badge-list"), "", 9);
    assert_eq!(list.components[0].import, "import BadgeList from '@repo/src/badge-list/index';");
}

/// The styles of a component whose stylesheet is `css`, and what was left out.
fn styled(css: &str, more: &[(&str, &str)]) -> (String, String) {
    let mut files = vec![
        ("package.json", "{}"),
        ("src/Badge.tsx", "import './a.css';\nexport const Badge = () => <b/>;\n"),
        ("src/a.css", css),
    ];
    files.extend(more);
    let bundle = made(&files, "@repo/src/Badge", &["Badge"]);
    (bundle.css.clone(), bundle.notes.join("\n"))
}

#[test]
fn addresses_in_styles_stay_whole() {
    let drawn = r#".a { background: url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"/>') } .b { top: 0 }"#;
    let (css, _) = styled(drawn, &[]);
    assert!(css.contains(r#"<svg xmlns=\"http://www.w3.org/2000/svg\"/>")"#), "{css}");
    let own = ":root { /* it's; */ --one: 'a;b' url( './dot.svg' ); --two: url(gone.svg) }\n.b { color: red }";
    let (css, notes) = styled(own, &[("src/dot.svg", "<svg/>")]);
    assert!(css.contains("--one:") && css.contains("data:image/svg+xml;base64,PHN2Zy8+"), "{css}");
    assert!(css.contains(".b") && notes.contains("`gone.svg` in `src/a.css`"), "{css} {notes}");
}

#[test]
fn stylesheets_come_from_packages_and_aliases() {
    let more = [
        ("node_modules/ui/package.json", r#"{ "main": "index.js", "style": "dist/ui.css" }"#),
        ("node_modules/ui/index.js", ""),
        ("node_modules/ui/dist/ui.css", ".ui { top: 1px }"),
        ("node_modules/plain/package.json", r#"{ "main": "index.js" }"#),
        ("node_modules/plain/index.js", ""),
    ];
    let (css, notes) = styled("@import 'ui';\n@import '~plain';\n", &more);
    assert!(
        css.contains(".ui") && notes.contains("`~plain` in `src/a.css` is left out"),
        "{notes}"
    );

    let sass = "@use '@/styles/mixins' as m;\n@use '#parts/size';\n@import '~grid/scss/all';\n.a { @include m.big; margin: size.$gap; padding: $wide }\n";
    let files = [
        ("package.json", "{}"),
        ("tsconfig.json", r##"{ "compilerOptions": { "paths": { "#parts/*": ["./parts/*"] } } }"##),
        ("parts/size.scss", "$gap: 3px;"),
        ("src/Badge.tsx", "import './a.scss';\nexport const Badge = () => <b/>;\n"),
        ("src/a.scss", sass),
        ("src/styles/_mixins.scss", "@mixin big { width: 9px }"),
        ("node_modules/grid/scss/_all.scss", "@import 'sizes';"),
        ("node_modules/grid/scss/_sizes.scss", "$wide: 7px;"),
    ];
    let css = &made(&files, "@repo/src/Badge", &["Badge"]).css;
    for part in ["width: 9px", "margin: 3px", "padding: 7px"] {
        assert!(css.contains(part), "{part}: {css}");
    }
}

#[test]
fn a_class_brings_all_it_is_composed_of() {
    let files = [
        (
            "src/Badge.tsx",
            "import styles from './a.module.css';\nexport const Badge = () => <b className={styles.primary}/>;\n",
        ),
        (
            "src/a.module.css",
            ".base { top: 0 }\n.button { composes: base; left: 0 }\n.primary { composes: button; color: red }\n",
        ),
    ];
    let code = &made(&files, "@repo/src/Badge", &["Badge"]).code;
    let line = code.lines().find(|line| line.starts_with("module.exports = {")).unwrap();
    let names: serde_json::Value =
        serde_json::from_str(line.trim_start_matches("module.exports = ").trim_end_matches(';'))
            .unwrap();
    let primary = names["primary"].as_str().unwrap();
    assert_eq!(primary.split(' ').count(), 3, "{primary}");
    assert!(primary.contains(names["base"].as_str().unwrap()), "{primary}");
}

#[test]
fn a_film_does_not_keep_the_rest_from_showing() {
    let files = [
        ("src/index.ts", "export * from './Badge';\nexport * from './Hero';\n"),
        ("src/Badge.tsx", BADGE),
        (
            "src/Hero.tsx",
            "import film from './intro.mp4';\nimport css from './w.css?inline';\nexport const Hero = () => <><style>{css}</style><video src={film}/></>;\n",
        ),
        ("src/intro.mp4", "film"),
        ("src/w.css", ".widget { top: 0 }"),
    ];
    let bundle = made(&files, "@repo/src", &["Badge"]);
    assert!(bundle.notes[0].contains("`src/intro.mp4` is left out"), "{:?}", bundle.notes);
    // Styles that are asked for as text are not on the whole artboard.
    assert!(bundle.code.contains("widget") && !bundle.css.contains("widget"), "{}", bundle.css);
}

#[test]
fn a_picture_is_what_the_framework_makes_of_it() {
    let next = [
        ("package.json", r#"{ "dependencies": { "next": "15.0.0" } }"#),
        (
            "src/Badge.tsx",
            "import logo from './logo.svg';\nexport const Badge = () => <img src={logo.src}/>;\n",
        ),
        ("src/logo.svg", "<svg/>"),
    ];
    let code = &made(&next, "@repo/src/Badge", &["Badge"]).code;
    assert!(code.contains("const address = {\"src\":\"data:"), "{code}");
}

#[test]
fn what_was_missing_is_seen_once_it_is_there() {
    let dir = app(&[
        ("package.json", "{}"),
        ("tsconfig.json", r#"{ "compilerOptions": { "paths": { "ui": ["./src/one.ts"] } } }"#),
        (
            "src/Badge.tsx",
            "import './a.css';\nimport { word } from 'ui';\nexport const Badge = () => word;\n",
        ),
        ("src/one.ts", "export const word = 'first word';\n"),
        ("src/two.ts", "export const word = 'second word';\n"),
        ("src/a.css", ".a { background: url(./dot.svg) }"),
    ]);
    let want = want("@repo/src/Badge", &["Badge"]);
    let first = bundle(dir.path(), &want).unwrap();
    assert!(
        first.code.contains("first word") && first.notes[0].contains("dot.svg"),
        "{:?}",
        first.notes
    );
    write(dir.path(), "src/dot.svg", "<svg/>");
    let second = bundle(dir.path(), &want).unwrap();
    assert!(second.css.contains("svg+xml") && second.notes.is_empty(), "{}", second.css);
    let paths = r#"{ "compilerOptions": { "paths": { "ui": ["./src/two.ts"] }, "strict": true } }"#;
    write(dir.path(), "tsconfig.json", paths);
    assert!(bundle(dir.path(), &want).unwrap().code.contains("second word"));
}

#[cfg(unix)]
#[test]
fn a_project_behind_a_link_works_the_same() {
    let dir = app(&[
        ("src/Badge.tsx", "import './a.css';\nexport const Badge = () => <b/>;\n"),
        ("src/a.css", ".a { background: url('/dot.svg') }"),
        ("public/dot.svg", "<svg/>"),
    ]);
    let other = tempfile::tempdir().unwrap();
    let shop = other.path().join("shop");
    link(dir.path(), &shop);
    let bundle = bundle(&shop, &want("@repo/src/Badge", &["Badge"])).unwrap();
    assert!(bundle.css.contains("svg+xml") && bundle.notes.is_empty(), "{:?}", bundle.notes);
    assert!(bundle.code.contains("[\"src/Badge.tsx\""), "{}", bundle.code);
    let found = find(&shop, &shop.join("src"), "", 5);
    assert_eq!(found.components[0].file, "src/Badge.tsx");
}

#[test]
fn the_styles_of_the_app_are_found_from_any_folder() {
    let mut files = vec![
        ("package.json".to_string(), "{}"),
        ("tailwind.config.js".to_string(), ""),
        ("src/app.css".to_string(), ".a {}"),
        ("src/ui/Badge.tsx".to_string(), BADGE),
    ];
    files.extend((0..15).map(|i| (format!("dist/assets/{i:02}.css"), ".b {}")));
    let files: Vec<_> = files.iter().map(|(path, text)| (path.as_str(), *text)).collect();
    let dir = app(&files);
    let found = find(dir.path(), &dir.path().join("src/ui"), "", 5);
    assert_eq!(found.stylesheets[..2], ["@repo/src/app.css", "@repo/dist/assets/00.css"]);
    let notes = found.notes.join("\n");
    assert!(notes.contains("10 of the 16") && notes.contains("Tailwind"), "{notes}");
}

#[test]
fn styles_stay_in_the_order_they_are_imported_in() {
    let app = app(&[("reset.css", "b { color: red }"), ("app.css", "b { color: blue }")]);
    let css = |first: &str, second: &str| {
        let want = [first, second].map(|name| (format!("@repo/{name}"), Default::default()));
        bundle(app.path(), &Want::from(want)).unwrap().css.clone()
    };
    let at = |css: &str, what: &str| css.find(what).unwrap();
    let one = css("reset.css", "app.css");
    assert!(at(&one, "red") < at(&one, "#00f"), "{one}");
    let other = css("app.css", "reset.css");
    assert!(at(&other, "#00f") < at(&other, "red"), "{other}");
}

#[test]
fn another_alias_counts_at_once_wherever_it_is_written() {
    let paths = |to: &str| {
        format!(r##"{{ "compilerOptions": {{ "paths": {{ "#ui/*": ["./{to}/*"] }} }} }}"##)
    };
    let app = app(&[
        ("tsconfig.json", "{\n  // It's in parts.\n  \"extends\": \"./settings/app\",\n}"),
        ("settings/app.json", &paths("../one").replace("./..", "..")),
        ("one/word.ts", "export const word = 'first';"),
        ("two/word.ts", "export const word = 'second';"),
        ("one/_size.scss", "$size: 11px;"),
        ("two/_size.scss", "$size: 22px;"),
        ("src/a.scss", "@use '#ui/size' as s;\nb { width: s.$size; }"),
        (
            "src/Badge.tsx",
            "import { word } from '#ui/word';\nimport './a.scss';\nexport const Badge = () => word;",
        ),
    ]);
    let badge = || bundle(app.path(), &want("@repo/src/Badge", &["Badge"])).unwrap();
    let before = badge();
    assert!(before.code.contains("first") && before.css.contains("11px"), "{}", before.css);
    write(app.path(), "settings/app.json", &paths("../two/.").replace("./..", ".."));
    let after = badge();
    assert!(after.code.contains("second") && after.css.contains("22px"), "{}", after.css);
}

#[test]
fn only_the_files_it_is_made_of_go_along() {
    let app = app(&[("package.json", "{}"), ("tsconfig.json", "{}"), ("src/Badge.tsx", BADGE)]);
    let badge = bundle(app.path(), &want("@repo/src/Badge", &["Badge"])).unwrap();
    let own: Vec<_> = badge.own_files().map(|file| file.file_name().unwrap()).collect();
    assert_eq!(own, ["Badge.tsx"]);
}

#[cfg(unix)]
fn link(from: impl AsRef<Path>, to: impl AsRef<Path>) {
    std::os::unix::fs::symlink(from, to).unwrap();
}
