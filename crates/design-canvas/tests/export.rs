//! Exports: what goes into a file for others, and what must not.

mod support;

use std::collections::BTreeMap;
use std::io::Read as _;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, direct_design, engine, ok};

const LIST: &str = "import { Text } from '@kit';
import mark from '../assets/mark.svg';

// See /home/somebody/notes.md
export const tweaks = { dense: { type: 'boolean', default: false } };

export default function List({ dense }) {
  return <main><img src={mark} alt=\"\" /><Text>{dense ? 'Dense' : 'List'}</Text></main>;
}
";

/// The design `d`, where a list leads to an item and a third screen stands by itself.
async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    let assets = dir.path().join("d/assets");
    std::fs::create_dir_all(&assets).unwrap();
    std::fs::write(assets.join("mark.svg"), "<svg/>").unwrap();
    std::fs::write(assets.join("unused.svg"), "<svg id=\"unused\"/>").unwrap();
    let boards =
        json!([{ "name": "Spare" }, { "name": "List", "source": LIST }, { "name": "Item" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let links = json!([{ "from": "list", "to": "item" }]);
    ok(&engine, "link", json!({ "path": "d", "links": links })).await;
    (dir, engine)
}

async fn export(engine: &Arc<Engine>, mut args: Value) -> Value {
    args["path"] = json!("d");
    ok(engine, "export", args).await
}

async fn refused(engine: &Arc<Engine>, mut args: Value) -> String {
    args["path"] = json!("d");
    let result = call(engine, "export", args).await;
    assert_eq!(result["isError"], true, "{result}");
    result["content"][0]["text"].as_str().unwrap().to_string()
}

fn file(dir: &tempfile::TempDir, out: &Value, n: usize) -> Vec<u8> {
    let name = out["files"][n]["file"].as_str().unwrap();
    let bytes = std::fs::read(dir.path().join(name)).unwrap();
    assert_eq!(out["files"][n]["bytes"], bytes.len());
    bytes
}

/// The design inside an exported page.
fn design_in(page: Vec<u8>) -> Value {
    let page = String::from_utf8(page).unwrap();
    let data = page.split("<script>").nth(1).unwrap().strip_suffix("</script>").unwrap();
    serde_json::from_str(data).unwrap()
}

#[tokio::test]
async fn a_prototype_holds_the_screens_that_can_be_got_to_and_what_they_show() {
    let (dir, engine) = project().await;
    let out = export(&engine, json!({ "format": "prototype", "theme": "dark" })).await;
    assert_eq!(out["files"][0]["file"], ".design-canvas/exports/d/d-prototype.html");
    let page = file(&dir, &out, 0);
    assert!(!String::from_utf8_lossy(&page).contains(&*dir.path().to_string_lossy()));
    let design = design_in(page);
    assert_eq!(design["start"], "list");
    assert_eq!(design["theme"], "dark");
    assert_eq!(design["frame"], "<p>frame</p>");
    let ids: Vec<_> =
        design["artboards"].as_array().unwrap().iter().map(|a| a["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["list", "item"]);
    assert_eq!(design["flows"].as_array().unwrap().len(), 1);
    assert_eq!(
        design["files"],
        json!({ "assets/mark.svg": { "type": "image/svg+xml", "data": "PHN2Zy8+" } })
    );
    assert!(design["drawn"]["list"]["code"].as_str().unwrap().contains("Dense"));
    assert_eq!(design["drawn"]["list"]["tweaks"][0]["name"], "dense");
    // What it was compiled from stays here, with the comments in it.
    assert!(!design.to_string().contains("/home/somebody"));
    // Git ignores the folder.
    assert!(dir.path().join(".design-canvas/.gitignore").is_file());
}

#[tokio::test]
async fn each_page_is_one_artboard() {
    let (dir, engine) = project().await;
    let pages = json!({ "format": "page", "artboards": ["spare", "list"] });
    let out = export(&engine, pages).await;
    let [spare, list] = [0, 1].map(|n| design_in(file(&dir, &out, n)));
    assert_eq!((&spare["shows"], &spare["start"]), (&json!("page"), &json!("spare")));
    assert_eq!(spare["files"], json!({}));
    assert_eq!(list["flows"], json!([]));
    assert!(refused(&engine, json!({ "format": "page" })).await.contains("needs `artboards`"));
    let gone = json!({ "format": "page", "artboards": ["gone"] });
    assert!(refused(&engine, gone).await.contains("gone"));
}

#[tokio::test]
async fn a_zip_holds_the_design_without_its_comments() {
    let (dir, engine) = project().await;
    let out = export(&engine, json!({ "format": "zip" })).await;
    // What it is drawn from may be somebody else's.
    std::fs::write(dir.path().join("Limits.csv"), "team,limit").unwrap();
    ok(&engine, "add_reference", json!({ "path": "d", "files": ["Limits.csv"] })).await;
    let cites = json!({ "path": "d", "artboard": "list", "cites": [{ "reference": "limits" }] });
    ok(&engine, "update_artboard", cites).await;
    std::fs::create_dir_all(dir.path().join("d/comments")).unwrap();
    std::fs::write(dir.path().join("d/comments/c1.json"), "{}").unwrap();
    let again = export(&engine, json!({ "format": "zip" })).await;
    let bytes = file(&dir, &again, 0);
    assert_eq!(out["files"], again["files"]);

    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let names: Vec<String> = zip.file_names().map(|n| n.unwrap().into_owned()).collect();
    let expected = [
        "d/README.md",
        "d/artboards/item.tsx",
        "d/artboards/list.tsx",
        "d/artboards/spare.tsx",
        "d/assets/mark.svg",
        "d/assets/unused.svg",
        "d/canvas.json",
        "d/prototype.html",
    ];
    assert_eq!(names, expected);
    let mut manifest = String::new();
    zip.by_name("d/canvas.json").unwrap().read_to_string(&mut manifest).unwrap();
    assert!(!manifest.contains("limits") && !manifest.contains("cites"), "{manifest}");
    let mut readme = String::new();
    zip.by_name("d/README.md").unwrap().read_to_string(&mut readme).unwrap();
    assert!(readme.contains("Starter 1.0.0"), "{readme}");
    let mut prototype = Vec::new();
    zip.by_name("d/prototype.html").unwrap().read_to_end(&mut prototype).unwrap();
    assert_eq!(design_in(prototype)["start"], "list");
    // The path in the comment does go along here, and is no secret.
    assert_eq!(again["look_at"][0]["file"], "artboards/list.tsx");
}

#[tokio::test]
async fn a_secret_stops_an_export_until_the_person_says_so() {
    let (dir, engine) = project().await;
    // Put together here, so that nothing takes this file for one that leaks.
    let key = format!("AKIA{}", "ABCDEFGHIJKLMNOP");
    let source = format!("export default function Item() {{ return <p>{key}</p>; }}\n");
    let boards = json!([{ "name": "Keys", "source": source }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let page =
        |anyway: bool| json!({ "format": "page", "artboards": ["keys"], "share_anyway": anyway });
    let why = refused(&engine, page(false)).await;
    assert!(why.contains("artboards/keys.tsx, line 1"), "{why}");
    assert!(!why.contains(&key), "{why}");
    assert!(!dir.path().join(".design-canvas/exports").exists());
    export(&engine, page(true)).await;
    // Nor does one get by in an asset with any ending, or in the value of a tweak.
    std::fs::write(dir.path().join("d/assets/deploy.pem"), format!("one\n{key}")).unwrap();
    let why = refused(&engine, json!({ "format": "zip" })).await;
    assert!(why.contains("assets/deploy.pem, line 2"), "{why}");
    // A prototype without that screen is not held back.
    export(&engine, json!({ "format": "prototype" })).await;
}

#[tokio::test]
async fn what_is_wrong_in_the_manifest_is_said_with_its_line() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    std::fs::create_dir_all(dir.path().join("d/artboards")).unwrap();
    let key = format!("AKIA{}", "ABCDEFGHIJKLMNOP");
    let board = json!({ "id": "item", "name": "Item", "x": 0, "y": 0, "width": 90, "height": 90 });
    let design = json!({ "version": 1, "title": "D", "kit": "gone", "artboards": [board],
        "tweaks": { "item": { "label": key } } });
    std::fs::write(dir.path().join("d/canvas.json"), design.to_string()).unwrap();
    let code = "export default function Item() { return <p>Item</p>; }";
    std::fs::write(dir.path().join("d/artboards/item.tsx"), code).unwrap();
    let mut page = json!({ "format": "page", "artboards": ["item"] });
    let why = refused(&engine, page.clone()).await;
    assert!(why.contains("canvas.json, line ") && !why.contains("line 1:"), "{why}");
    // Its kit is not here, so another draws it, and the answer says so.
    page["share_anyway"] = json!(true);
    let out = export(&engine, page).await;
    assert!(out["kit_problem"].as_str().unwrap().contains("gone"), "{out}");
}

#[tokio::test]
async fn an_artboard_that_does_not_compile_stops_an_export_and_is_named() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    // As a person or a merge can leave it on the disk.
    std::fs::create_dir_all(dir.path().join("d/artboards")).unwrap();
    let board = json!({ "id": "item", "name": "Item", "x": 0, "y": 0, "width": 90, "height": 90 });
    let design = json!({ "version": 1, "title": "D", "artboards": [board] });
    std::fs::write(dir.path().join("d/canvas.json"), design.to_string()).unwrap();
    std::fs::write(dir.path().join("d/artboards/item.tsx"), "export default (").unwrap();
    let why = refused(&engine, json!({ "format": "page", "artboards": ["item"] })).await;
    assert!(why.contains("do not compile. `Item`:"), "{why}");
}

#[tokio::test]
async fn a_design_without_links_has_no_prototype_unless_it_is_told_where_to_begin() {
    let (_dir, engine) = project().await;
    let found = ok(&engine, "read_design", json!({ "path": "d" })).await;
    let link = found["flows"][0]["id"].clone();
    assert!(link.is_string(), "{found}");
    ok(&engine, "link", json!({ "path": "d", "links": [{ "id": link, "remove": true }] })).await;
    let why = refused(&engine, json!({ "format": "prototype" })).await;
    assert!(why.contains("Link the artboards first"), "{why}");
    export(&engine, json!({ "format": "prototype", "start": "spare" })).await;
}

/// Three screens with a word on each.
async fn screens() -> (tempfile::TempDir, Arc<Engine>) {
    screens_of("D").await
}

async fn screens_of(title: &str) -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    direct_design(dir.path());
    let file = dir.path().join("d/canvas.json");
    let mut design: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    design["title"] = json!(title);
    std::fs::write(file, design.to_string()).unwrap();
    let screen = |id: &str, x: u32, words: &str| {
        let source = format!(
            "export default function Screen() {{ return <main style={{{{ background: '#00ff00', height: '100vh' }}}}><a style={{{{ position: 'absolute', left: 10, top: 20, width: 100, height: 40 }}}}>{words}</a></main>; }}"
        );
        json!({ "name": format!("The {id}"), "id": id, "x": x, "y": 0, "width": 200, "height": 100,
            "source": source })
    };
    let boards = json!([
        screen("first", 0, "First"),
        screen("second", 300, "Second"),
        screen("last", 600, "Zebra"),
    ]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    (dir, engine)
}

/// The width and height a PNG says it has.
fn size(png: &[u8]) -> [u32; 2] {
    assert!(png.starts_with(b"\x89PNG"));
    [16, 20].map(|at| u32::from_be_bytes(png[at..at + 4].try_into().unwrap()))
}

#[tokio::test(flavor = "multi_thread")]
async fn artboards_of_one_name_have_files_of_their_own() {
    let (_dir, engine) = screens().await;
    for (id, name) in [("first", "Zebra!"), ("last", "Zebra"), ("second", "Review")] {
        ok(&engine, "update_artboard", json!({ "path": "d", "artboard": id, "name": name })).await;
    }
    let out = export(&engine, json!({ "format": "png", "scale": 1 })).await;
    let names = out["files"].as_array().unwrap().iter().map(|f| f["file"].as_str().unwrap());
    let expected = ["zebra-first", "review-second", "zebra-last"];
    assert_eq!(
        names.collect::<Vec<_>>(),
        expected.map(|name| format!(".design-canvas/exports/d/d-{name}.png"))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_export_has_the_design_s_title_and_says_what_waits() {
    let (_dir, engine) = screens_of("Launch plan").await;
    let gone =
        json!({ "path": "d", "artboard": "second", "mode": "suggest", "reason": "Not used." });
    ok(&engine, "remove_artboard", gone).await;
    for (ids, waits) in [(vec!["first"], Value::Null), (vec!["first", "second"], json!(1))] {
        let args = json!({ "format": "png", "scale": 1, "artboards": ids });
        let out = export(&engine, args).await;
        assert_eq!(out["suggestions_left_out"], waits);
        let file = ".design-canvas/exports/d/launch-plan-the-first.png";
        assert_eq!(out["files"][0]["file"], file);
    }
    let names = "%5B%22launch-plan-the-first.png%22%2C%22launch-plan-the-second.png%22%5D";
    canvas_engine::hub::start(&engine).await.unwrap();
    let get = format!("GET /api/design/export?design=d&files={names}");
    let (status, head, _) = support::send(&engine, &get, None).await;
    assert!(status == 200 && head.contains("launch-plan-pictures.zip"), "{head}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_png_of_each_artboard_is_as_sharp_as_asked() {
    let (dir, engine) = screens().await;
    let out = export(&engine, json!({ "format": "png" })).await;
    let names: Vec<_> = out["files"].as_array().unwrap().iter().map(|f| &f["file"]).collect();
    let folder = ".design-canvas/exports/d";
    let expected = ["first", "second", "last"].map(|id| format!("{folder}/d-the-{id}@2x.png"));
    assert_eq!(names, expected.iter().collect::<Vec<_>>());
    assert_eq!(size(&file(&dir, &out, 0)), [400, 200]);
    for (scale, name, width) in [(1, "d-the-last.png", 200), (3, "d-the-last@3x.png", 600)] {
        let one = json!({ "format": "png", "artboards": ["last"], "scale": scale });
        let out = export(&engine, one).await;
        assert_eq!(out["files"][0]["file"], format!("{folder}/{name}"));
        assert_eq!(size(&file(&dir, &out, 0))[0], width);
    }
    for scale in [json!(4), json!(0), json!(1.5)] {
        let why = refused(&engine, json!({ "format": "png", "scale": scale })).await;
        assert!(why.contains("from 1 to 3"), "{why}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_pdf_has_a_page_for_each_artboard_with_its_words_and_links() {
    let (dir, engine) = screens().await;
    // A click follows the link for clicks, though the other came first.
    let whole = json!([
        { "from": "first", "to": "second", "trigger": "hover" },
        { "from": "first", "to": "last" },
    ]);
    ok(&engine, "link", json!({ "path": "d", "links": whole })).await;
    let out = export(&engine, json!({ "format": "pdf" })).await;
    assert_eq!(out["files"][0]["file"], ".design-canvas/exports/d/d.pdf");
    let pdf = String::from_utf8_lossy(&file(&dir, &out, 0)).into_owned();
    assert!(pdf.starts_with("%PDF-"));
    // 200 by 100 CSS pixels.
    assert_eq!(pdf.matches("/MediaBox [0 0 150 75]").count(), 3);
    let names: Vec<_> = ["(The first)", "(The second)", "(The last)"].map(|n| pdf.find(n)).into();
    assert!(names[0].is_some() && names.is_sorted(), "{names:?}");
    // The one letter that only the last screen has can be found again.
    assert!(pdf.contains("<005A>"));
    let link = pdf.split("/Subtype /Link").nth(1).unwrap().split("endobj").next().unwrap();
    assert!(link.contains("/Rect [0 0 150 75]") && link.contains("/GoTo"), "{link}");
    assert_eq!(pdf.matches("/Subtype /Link").count(), 1);
    // It leads to the third page.
    let kids = pdf.split("/Kids [").nth(1).unwrap().split(']').next().unwrap();
    let last = kids.split(" R").nth(2).unwrap().trim();
    assert!(link.contains(&format!("[{last} R")), "{kids} {link}");
}

/// What is inside an exported PowerPoint file, by name.
fn parts_of(bytes: Vec<u8>) -> BTreeMap<String, Vec<u8>> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut parts = BTreeMap::new();
    for at in 0..zip.len() {
        let mut file = zip.by_index(at).unwrap();
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).unwrap();
        parts.insert(file.name().unwrap().into_owned(), bytes);
    }
    parts
}

#[tokio::test(flavor = "multi_thread")]
async fn a_heading_keeps_its_lines_on_a_slide() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ height: '100vh' }}>
        <h1 style={{ margin: 0, width: 260, fontSize: 40 }}>Mend your things on Saturday</h1>
        <p style={{ margin: 0, width: 120, fontSize: 12 }}>One two three four five six seven eight nine</p></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 400, "height": 400 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let out = export(&engine, json!({ "format": "pptx", "artboards": ["card"] })).await;
    let slide = String::from_utf8(parts_of(file(&dir, &out, 0))["ppt/slides/slide1.xml"].clone());
    let slide = slide.unwrap();
    let texts: Vec<&str> = slide.split("<a:bodyPr ").skip(1).collect();
    let [heading, words] = texts[..] else { panic!("{slide}") };
    // Letters of another font are wider, and one more line would lie on the words below.
    assert!(heading.contains(r#"wrap="none""#) && heading.contains("<a:br/>"), "{heading}");
    assert!(words.contains(r#"wrap="square""#) && !words.contains("<a:br/>"), "{words}");

    // On a large slide the words of a paragraph are as large as a heading elsewhere, and still wrap.
    let source = "export default function Large() { return <main>
        <p style={{ margin: 0, width: 400, fontSize: 28 }}>A paragraph that goes on for several lines, since it has a good deal to say about what the workshop does on a Saturday.</p></main>; }";
    let board = json!([{ "name": "Large", "source": source, "width": 1920, "height": 1080 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let out = export(&engine, json!({ "format": "pptx", "artboards": ["large"] })).await;
    let slide = parts_of(file(&dir, &out, 0))["ppt/slides/slide1.xml"].clone();
    let slide = String::from_utf8(slide).unwrap();
    assert!(slide.contains(r#"wrap="square""#) && !slide.contains("<a:br/>"), "{slide}");
}

/// The words of the title of the one slide that this comes to.
async fn title_of(engine: &Arc<Engine>, dir: &tempfile::TempDir, id: &str, inside: &str) -> String {
    let source = format!("export default function Card() {{ return <main>{inside}</main>; }}");
    let board = json!([{ "name": id, "source": source, "width": 400, "height": 400 }]);
    ok(engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let out = export(engine, json!({ "format": "pptx", "artboards": [id] })).await;
    let slide = parts_of(file(dir, &out, 0))["ppt/slides/slide1.xml"].clone();
    let slide = String::from_utf8(slide).unwrap();
    let title = slide.split(r#"<p:ph type="title"/>"#).nth(1).unwrap_or_default();
    title.split("<a:t>").nth(1).unwrap_or_default().split('<').next().unwrap().into()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slide_is_called_by_its_heading_and_not_by_a_large_figure() {
    let (dir, engine) = screens().await;
    let figure = "<b style={{ display: 'block', fontSize: 60 }}>14</b>";
    let heading = "<h1 style={{ fontSize: 20 }}>Items to match</h1><h2 style={{ fontSize: 30 }}>By month</h2>";
    let words = "<h2 style={{ fontSize: 30 }}>By month</h2>";
    let of = |id: &'static str, inside: String| {
        let (engine, dir) = (&engine, &dir);
        async move { title_of(engine, dir, id, &inside).await }
    };
    assert_eq!(of("called-first", format!("{figure}{heading}")).await, "Items to match");
    assert_eq!(of("called-second", format!("{figure}{words}")).await, "By month");
    assert_eq!(of("called-third", figure.into()).await, "14");
}

#[tokio::test(flavor = "multi_thread")]
async fn slides_have_the_size_of_the_largest_artboard() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main>Hello</main>; }";
    let boards = json!([{ "name": "Phone", "source": source, "width": 390, "height": 844 },
        { "name": "Wide", "source": source, "width": 1280, "height": 900 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let out = export(&engine, json!({ "format": "pptx", "artboards": ["phone", "wide"] })).await;
    let deck = parts_of(file(&dir, &out, 0))["ppt/presentation.xml"].clone();
    let deck = String::from_utf8(deck).unwrap();
    assert!(deck.contains(&format!(r#"cx="{}" cy="{}""#, 1280 * 9525, 900 * 9525)), "{deck}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slide_cuts_off_what_goes_over_the_edge_of_its_artboard() {
    let (dir, engine) = screens().await;
    let box_at = |left: u32| {
        format!(
            "export default function Card() {{ return <main style={{{{ position: 'relative', height: '100vh' }}}}><div style={{{{ position: 'absolute', left: {left}, top: 100, width: 200, height: 90, borderRadius: 8, background: '#123456' }}}} /></main>; }}"
        )
    };
    let words = "export default function Words() { return <main style={{ fontSize: 40, whiteSpace: 'nowrap' }}><p>Words that go on over the edge of it</p></main>; }";
    let boards = json!([{ "name": "Over", "source": box_at(300), "width": 400, "height": 400 },
        { "name": "Within", "source": box_at(100), "width": 400, "height": 400 },
        { "name": "Wide", "source": box_at(700), "width": 800, "height": 400 },
        { "name": "Words", "source": words, "width": 400, "height": 400 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let ask = json!({ "format": "pptx", "artboards": ["over", "within", "wide", "words"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide =
        |n: u32| String::from_utf8(parts[&format!("ppt/slides/slide{n}.xml")].clone()).unwrap();
    // Only on the side that it goes over, after everything else.
    let over = slide(1);
    let last = over.rsplit("<p:sp>").next().unwrap();
    assert_eq!(over.matches("Beside the artboard").count(), 1, "{over}");
    assert!(last.contains("Beside the artboard") && last.contains("FFFFFF"), "{over}");
    assert!(last.contains(&format!(r#"<a:off x="{}" y="0"/>"#, 600 * 9525)), "{over}");
    assert_eq!(slide(4).matches("Beside the artboard").count(), 1, "{}", slide(4));
    for n in [2, 3] {
        assert!(!slide(n).contains("Beside the artboard"), "{}", slide(n));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn slides_have_text_and_shapes_to_edit_with_their_links_and_notes() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ background: '#fafafa', height: '100vh', fontFamily: 'Brand Sans' }}>
        <h1 style={{ position: 'absolute', left: 10, top: 0, margin: 0, fontSize: 24 }}>Fish &amp; chips</h1>
        <p style={{ position: 'absolute', left: 10, top: 40, width: 60, margin: 0, fontSize: 10 }}>One two <b>three</b> four five six seven</p>
        <i style={{ position: 'absolute', left: 100, top: 40, width: 40, height: 20, borderRadius: 4, background: '#123456', border: '2px solid #654321' }} />
        <svg style={{ position: 'absolute', left: 150, top: 40 }} width=\"20\" height=\"20\"><circle cx=\"10\" cy=\"10\" r=\"9\" fill=\"red\" /></svg>
        <span style={{ position: 'absolute', clipPath: 'inset(50%)' }}>Only heard</span></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let links = json!([{ "from": "first", "to": "last" }]);
    ok(&engine, "link", json!({ "path": "d", "links": links })).await;
    let args = json!({ "format": "pptx", "notes": { "card": "Say <this>.\nThen that." } });
    let out = export(&engine, args).await;
    assert_eq!(out["files"][0]["file"], ".design-canvas/exports/d/d.pptx");
    let fonts = out["fonts"].as_array().unwrap();
    assert!(fonts.contains(&json!("Brand Sans")), "{out}");
    let parts = parts_of(file(&dir, &out, 0));
    let read = |name: &str| String::from_utf8(parts[name].clone()).unwrap();
    // Every part that another names is there.
    for (name, bytes) in parts.iter().filter(|(name, _)| name.ends_with(".rels")) {
        let folder = name.split("_rels/").next().unwrap();
        for target in String::from_utf8_lossy(bytes).split("Target=\"").skip(1) {
            let mut path: Vec<&str> = folder.trim_end_matches('/').split('/').collect();
            for step in target.split('"').next().unwrap().split('/') {
                if step == ".." {
                    path.pop();
                } else {
                    path.push(step);
                }
            }
            let path = path.join("/");
            assert!(parts.contains_key(path.trim_start_matches('/')), "{name} names {path}");
        }
    }
    // 200 by 100 CSS pixels.
    let deck = read("ppt/presentation.xml");
    assert!(deck.contains(r#"cx="1905000" cy="952500""#), "{deck}");
    assert_eq!(deck.matches("<p:sldId ").count(), 4);

    let slide = read("ppt/slides/slide4.xml");
    assert!(slide.contains(r#"<p:bgPr><a:solidFill><a:srgbClr val="FAFAFA""#), "{slide}");
    let title = slide.split(r#"<p:ph type="title"/>"#).nth(1).unwrap();
    assert!(title.contains("Fish &amp; chips") && title.contains(r#"sz="1800""#));
    // Words that wrap are one text, in the styles they have.
    let words: String =
        slide.split("<a:t>").skip(2).map(|t| t.split("</a:t>").next().unwrap()).collect();
    assert_eq!(words, "One two three four five six seven");
    assert!(slide.contains(r#"b="1""#) && slide.contains(r#"typeface="Brand Sans""#));
    // The line lies inside the box, so its middle is one pixel in.
    let shape = slide.split("roundRect").next().unwrap().rsplit("<a:off").next().unwrap();
    assert!(shape.contains(r#"x="962025" y="390525"/><a:ext cx="361950" cy="171450""#), "{shape}");
    assert!(slide.contains(r#"val="123456""#) && slide.contains(r#"val="654321""#));
    assert!(!slide.contains("Only heard"));
    // The icon is a picture on nothing.
    let media: Vec<_> = parts.iter().filter(|(name, _)| name.contains("media/")).collect();
    assert_eq!((media.len(), size(media[0].1)), (1, [40, 40]));

    let notes = read("ppt/notesSlides/notesSlide4.xml");
    assert!(notes.contains("Say &lt;this&gt;.") && notes.contains("Then that."), "{notes}");
    let first = read("ppt/slides/slide1.xml");
    // All of the artboard leads on, so everything on it does.
    let all = first.matches("<p:cNvPr ").count() - 1;
    assert_eq!(first.matches("ppaction://hlinksldjump").count(), all);
    assert!(read("ppt/slides/_rels/slide1.xml.rels").contains("slide3.xml"));

    let why = refused(&engine, json!({ "format": "pptx", "notes": { "gone": "?" } })).await;
    assert!(why.contains("`gone`"), "{why}");
    let secret =
        json!({ "format": "pptx", "notes": { "card": format!("AKIA{}", "ABCDEFGHIJKLMNOP") } });
    let why = refused(&engine, secret).await;
    assert!(why.contains("the speaker notes, line 1"), "{why}");
}

/// The texts of a slide, each as its runs with `|` where a line is broken.
fn texts(slide: &str) -> Vec<String> {
    let boxes = slide.split("<p:txBody>").skip(1).map(|rest| rest.split("</p:txBody>").next());
    let read = |body: &str| {
        let body = body.replace("<a:br/>", "<a:t>|</a:t>");
        let words = body.split("<a:t>").skip(1).map(|t| t.split("</a:t>").next().unwrap());
        words.collect::<String>()
    };
    boxes.map(|body| read(body.unwrap())).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_sign_that_stands_apart_from_a_word_has_a_space_in_a_slide() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ fontSize: 14 }}>
        <p style={{ margin: 0 }}><span style={{ marginRight: 8, color: 'gray' }}>/</span><b>Portuguese</b></p>
        <p style={{ margin: 0 }}><span style={{ color: 'gray' }}>re</span><b>joined</b></p>
        <p style={{ margin: 0 }}>Run <code style={{ padding: '2px 4px' }}>build</code>, then (<code style={{ padding: '2px 4px' }}>test</code>).</p>
        <p style={{ margin: 0, letterSpacing: '0.2em' }}>RE<b>PORT</b></p></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 200, "height": 200 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["card"], "notes": { "card": "" } });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    let expected = ["/ Portuguese", "rejoined", "Run build, then (test).", "REPORT"];
    assert_eq!(texts(&slide), expected);
}

#[tokio::test(flavor = "multi_thread")]
async fn lines_stay_as_the_design_breaks_them() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ fontSize: 10, lineHeight: '14px' }}>
        <p style={{ margin: 0, width: 150, textAlign: 'right' }}>Total<br />$5,000</p>
        <p style={{ margin: 0, width: 150 }}>Dear team<br /><br />We ship.<br />Thanks</p>
        <p style={{ margin: 0, width: 150 }}><b style={{ fontSize: 24, lineHeight: 1.2 }}>42</b><br />open<br />today</p>
        <p style={{ margin: 0, width: 75, lineHeight: 2.5 }}><svg width=\"30\" height=\"8\" /> One two three four</p>
        <pre style={{ margin: 0 }}>{'if (ok) {\\n  send();\\n}\\u0008'}</pre></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 200, "height": 400 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["card"], "notes": { "card": "" } });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    let expected = [
        "Total|$5,000",
        "Dear team||We ship.|Thanks",
        "42|open|today",
        "One two three four",
        "if (ok) {|\u{a0}\u{a0}send();|}",
    ];
    assert_eq!(texts(&slide), expected);
    // Every line is as far from the next as in the design, also around the empty one.
    assert_eq!(slide.matches(r#"<a:spcPts val="1050"/></a:lnSpc>"#).count(), 3, "{slide}");
    // The words of a box with room to spare stay at its top.
    let board = json!([{ "name": "Link", "width": 200, "height": 100, "source":
        "export default function Card() { return <main style={{ height: 100, fontSize: 10, lineHeight: '14px' }}><b>Link</b></main>; }" }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "deck", "artboards": ["link"] });
    export(&engine, ask).await;
    let link = std::fs::read(dir.path().join("d.deck/slides/s-link.json")).unwrap();
    let link: Value = serde_json::from_slice(&link).unwrap();
    let at = &link["elements"][0];
    assert!(at["box"]["y"].as_f64().unwrap() + at["box"]["h"].as_f64().unwrap() < 2.0, "{at}");
    // No letter is in it that a file like this cannot have, and a note of nothing is no note.
    assert!(!slide.contains('\u{8}'));
    assert!(!parts.keys().any(|name| name.contains("notesSlides/")));

    let ask = json!({ "format": "deck", "artboards": ["card"] });
    export(&engine, ask).await;
    let slide = std::fs::read(dir.path().join("d-2.deck/slides/s-card.json")).unwrap();
    let slide: Value = serde_json::from_slice(&slide).unwrap();
    let words: Vec<_> =
        slide["elements"].as_array().unwrap().iter().map(|e| e["text"].clone()).collect();
    let expected = expected.map(|text| text.replace('|', "\n").replace('\u{8}', ""));
    let words: Vec<_> = words.iter().filter_map(Value::as_str).collect();
    assert_eq!(words[..2], expected[..2]);
    assert_eq!((words[2], words[3]), ("**42**\nopen\ntoday", "One two three four"));
    assert!(words[4].starts_with(&expected[4]), "{}", words[4]);
}

#[tokio::test(flavor = "multi_thread")]
async fn links_to_an_address_work_in_a_pdf_and_on_a_slide() {
    let (dir, engine) = screens().await;
    let source =
        "export default function Tide() { return <p style={{ margin: 0, fontFamily: 'Arial' }}>
        Open every Friday until <a href=\"https://tide.example/late?a={b}&c=ü1\">late</a></p>; }"
            .replace("ü 1", "ü1");
    let board = json!([{ "name": "Tide", "source": source, "width": 300, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let out = export(&engine, json!({ "format": "pdf", "artboards": ["tide"] })).await;
    let pdf = String::from_utf8_lossy(&file(&dir, &out, 0)).into_owned();
    let to = "https://tide.example/late?a=%7Bb%7D&c=%C3%BC1";
    assert_eq!(pdf.matches("/Subtype /Link").count(), 1);
    assert!(pdf.contains(&format!("/URI ({to})")), "{pdf}");
    let out = export(&engine, json!({ "format": "pptx", "artboards": ["tide"] })).await;
    let parts = parts_of(file(&dir, &out, 0));
    let related = String::from_utf8(parts["ppt/slides/_rels/slide1.xml.rels"].clone()).unwrap();
    let target = format!(r#"Target="{}" TargetMode="External""#, to.replace('&', "&amp;"));
    assert!(related.contains("relationships/hyperlink") && related.contains(&target), "{related}");
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    assert_eq!(slide.matches("<a:hlinkClick").count(), 1, "{slide}");
    // The link looks as it does on the canvas.
    assert_eq!(slide.matches(r#"u="sng""#).count(), 1, "{slide}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slide_links_what_lies_on_top_and_shows_nothing_twice() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ height: '100vh' }}>
        <svg style={{ position: 'absolute', left: 0, top: 0 }} width=\"200\" height=\"100\"><rect width=\"200\" height=\"100\" fill=\"red\" /></svg>
        <div style={{ position: 'absolute', left: 20, top: 10, width: 100, height: 60, background: '#ffffff', outline: '1px dashed #000' }}>
          <svg width=\"20\" height=\"20\"><circle cx=\"10\" cy=\"10\" r=\"6\" fill=\"blue\" /></svg>
          <i style={{ position: 'absolute', left: 40, top: 5, width: 20, height: 10, background: 'rgba(0,0,0,.5)' }} /></div>
        <button data-dc-id=\"go\" style={{ position: 'absolute', left: 130, top: 70, width: 60, height: 20, border: 0, background: '#00ff00', color: '#000' }}>Next</button></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let links = json!([{ "from": "card", "element": "go", "to": "last" }]);
    ok(&engine, "link", json!({ "path": "d", "links": links })).await;
    let ask = json!({ "format": "pptx", "artboards": ["card", "last"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    // The button and its word, and no shape over them that nobody sees.
    assert_eq!(slide.matches("ppaction://hlinksldjump").count(), 2, "{slide}");
    assert!(!slide.contains(r#"name="Link""#));
    // The see-through box is a picture of how it comes out, not black over it once more.
    assert!(!slide.contains(r#"<a:srgbClr val="000000"><a:alpha"#), "{slide}");
    // The icon on the card has the white of the card around it, and none of the red below.
    let mut corners = Vec::new();
    for bytes in parts.iter().filter(|(name, _)| name.contains("media/")).map(|(_, bytes)| bytes) {
        if size(bytes) == [40, 40] {
            let mut reader = png::Decoder::new(std::io::Cursor::new(bytes)).read_info().unwrap();
            let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
            reader.next_frame(&mut pixels).unwrap();
            corners.push(pixels[..4].to_vec());
        }
    }
    assert_eq!(corners, [[255; 4]]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slide_keeps_what_lies_over_something_else_apart() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ height: '100vh', fontSize: 10 }}>
        <section data-dc-id=\"all\" style={{ position: 'absolute', left: 0, top: 0, width: 200, height: 60, background: 'radial-gradient(red, blue)' }}><p style={{ margin: 0, color: '#ffffff' }}>Under</p></section>
        <div style={{ position: 'absolute', left: 10, top: 30, width: 50, height: 20, background: '#ffffff', boxShadow: '0 2px 4px rgba(0,0,0,.3)' }} />
        <div style={{ position: 'absolute', left: 0, top: 0, width: 200, height: 20, background: 'rgba(0,0,0,.5)' }} />
        <b style={{ position: 'absolute', left: 100, top: 30, width: 60, height: 20, background: '#00ff00' }}>Dialog</b>
        <p style={{ position: 'absolute', left: 0, top: 70, margin: 0, width: 200 }}>Please <a data-dc-id=\"more\"><svg data-dc-id=\"icon\" width=\"8\" height=\"8\"><rect width=\"8\" height=\"8\" fill=\"red\" /></svg> read more</a> of it</p><svg role=\"img\" width=\"9\" height=\"9\" style={{ position: 'absolute', left: 0, top: 85 }}><title>Sales by month</title><rect width=\"9\" height=\"9\" fill=\"blue\" /></svg><img width=\"9\" height=\"9\" src=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9'%3E%3Crect width='9' height='9' fill='lime'/%3E%3C/svg%3E\" style={{ position: 'absolute', left: 20, top: 85 }} /><b style={{ position: 'absolute', left: 170, top: 40, transform: 'rotate(-90deg)' }}>Sideways</b></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let links = json!([{ "from": "card", "element": "all", "to": "last" }, { "from": "card", "element": "more", "to": "first" }, { "from": "card", "element": "icon", "to": "last" }]);
    ok(&engine, "link", json!({ "path": "d", "links": links })).await;
    let ask = json!({ "format": "pptx", "artboards": ["card", "last", "first"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    // Words lie over the picture of what dims them, in the colour that makes them.
    let words = slide.split("<a:t>Under").next().unwrap();
    assert!(words.contains(r#"name="Box""#), "{slide}");
    assert!(words.rsplit("<a:r>").next().unwrap().contains("7F7F7F"), "{slide}");
    // What a slide has is called what people call it, and says so when it only decorates.
    assert!(!slide.contains("Card/main") && slide.contains("adec:decorative"), "{slide}");
    // Words that are drawn are still said, and so is what an image is.
    for alt in ["Sales by month", "Sideways", "Image"] {
        assert!(slide.contains(&format!("descr=\"{alt}\"")), "{alt}: {slide}");
    }
    // The picture below the box has its shadow already.
    assert!(!slide.contains("outerShdw"), "{slide}");
    let shapes: Vec<&str> = slide.split("<p:cNvPr ").skip(2).collect();
    let of = |words: &str| {
        let at = shapes.iter().position(|shape| shape.contains(&format!("<a:t>{words}")));
        at.unwrap_or_else(|| panic!("{words} in {slide}"))
    };
    let linked = |at: usize| shapes[at].contains("hlinkClick");
    // A thing over what has a link does not lead where that does.
    assert!(linked(of("Under")) && !linked(of("Dialog")) && !linked(of("Dialog") - 1));
    // The words around a link are one text with it, so it needs a place of its own over them.
    // The icon in it leads somewhere else, and lies over that.
    let over = of("Please") + 1;
    assert!(!linked(of("Please")) && shapes[over].contains(r#"name="Link""#), "{slide}");
    assert!(linked(over) && linked(over + 1) && shapes[over + 1].contains(r#"name="Drawing""#));
    // On a card of its own, a button keeps its shadow.
    let source = "export default function Card() { return <main style={{ height: '100vh', background: 'radial-gradient(red, blue)' }}>
        <div style={{ position: 'absolute', left: 10, top: 10, width: 100, height: 60, background: '#ffffff' }}>
        <div style={{ margin: 10, width: 50, height: 20, background: '#ffffff', boxShadow: '0 2px 4px rgba(0,0,0,.3)' }} /></div>
        <p style={{ margin: 0 }}>One<br /><i style={{ visibility: 'hidden' }}>Two</i><br />Three</p></main>; }";
    let board = json!([{ "name": "Lifted", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["lifted"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    assert_eq!(slide.matches("outerShdw ").count(), 1, "{slide}");
    assert_eq!(texts(&slide), ["One||Three"]);
    // What is read from the right is so there, and dashes hide no words.
    let source = "export default function Card() { return <main style={{ fontSize: 10 }}><p dir=\"rtl\" style={{ margin: 0 }}>שלום.</p><div style={{ position: 'absolute', left: 0, top: 0, width: 200, height: 60, border: '2px dashed red' }} /></main>; }";
    let board = json!([{ "name": "Right", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["right"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    assert!(slide.contains(r#" rtl="1""#) && slide.contains("שלום."), "{slide}");
    assert!(slide.find("<p:pic>").unwrap() < slide.find("<a:t>").unwrap(), "{slide}");
    // Without a direction its words are in the order of the text as well, in a file for each program.
    let source = "export default function Card() { return <main style={{ fontSize: 10 }}><p style={{ margin: 0 }}>אחת שתיים שלוש ארבע.</p><p style={{ margin: 0 }}>Say אחת שתיים now</p></main>; }";
    let board = json!([{ "name": "Plain", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["plain"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    assert_eq!(texts(&slide), ["אחת שתיים שלוש ארבע.", "Say אחת שתיים now"]);
    // The full stop stays on the right, where the design has it.
    assert!(!slide.contains(r#" rtl="1""#), "{slide}");
    // Lines of one length wrap at the same words there: the box is as narrow as they are.
    let source = "export default function Card() { return <p style={{ margin: 0, fontSize: 10, textWrap: 'balance' }}>Ask once and hear back this week or next</p>; }";
    let board = json!([{ "name": "Even", "source": source, "width": 150, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["even"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let slide = String::from_utf8(parts["ppt/slides/slide1.xml"].clone()).unwrap();
    let wide = slide.split("<p:sp>").nth(1).unwrap().split("<a:ext cx=\"").nth(1).unwrap();
    let wide: u32 = wide.split('"').next().unwrap().parse().unwrap();
    assert!(!slide.contains("<a:br/>") && wide < 130 * 9525, "{slide}");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_artboard_too_large_to_draw_twice_as_sharp_is_a_slide_too() {
    let (dir, engine) = screens().await;
    let source = "export default function Long() { return <main><svg style={{ position: 'absolute', left: 0, top: 8900 }} width=\"20\" height=\"20\"><rect width=\"20\" height=\"20\" fill=\"red\" /></svg></main>; }";
    let board = json!([{ "name": "Long", "source": source, "width": 100, "height": 9000 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let ask = json!({ "format": "pptx", "artboards": ["long"] });
    let parts = parts_of(file(&dir, &export(&engine, ask).await, 0));
    let (_, icon) = parts.iter().find(|(name, _)| name.contains("media/")).unwrap();
    assert!(size(icon).iter().all(|side| (34..=38).contains(side)), "{:?}", size(icon));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_deck_has_slides_that_deck_canvas_edits() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ background: '#fafafa', height: '100vh' }}>
        <h1 style={{ position: 'absolute', left: 10, top: 0, margin: 0, fontSize: 24, fontWeight: 700 }}>Fish [[1]] ****</h1>
        <p style={{ position: 'absolute', left: 10, top: 40, width: 60, margin: 0, fontSize: 10, color: '#112233' }}>One two <b>three</b> four five six</p>
        <i style={{ position: 'absolute', left: 100, top: 40, width: 40, height: 20, borderRadius: 4, background: '#123456' }} />
        <svg style={{ position: 'absolute', left: 150, top: 40 }} width=\"20\" height=\"20\"><circle cx=\"10\" cy=\"10\" r=\"9\" fill=\"red\" /></svg></main>; }";
    let board = json!([{ "name": "Card", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let args = json!({ "format": "deck", "artboards": ["card", "first"], "notes": { "card": "Say this." } });
    let out = export(&engine, args.clone()).await;
    assert_eq!((&out["deck"], &out["files"]), (&json!("d.deck"), &Value::Null));
    let read = |name: &str| std::fs::read_to_string(dir.path().join(name)).unwrap();
    let json = |name: &str| serde_json::from_str::<Value>(&read(name)).unwrap();
    assert_eq!(json("d.deck/deck.json")["slides"], json!(["s-card", "s-first"]));
    assert_eq!(read("d.deck/notes/s-card.md"), "Say this.\n");

    let slide = json("d.deck/slides/s-card.json");
    assert_eq!((&slide["id"], &slide["layout"]), (&json!("s-card"), &json!("title-only")));
    let elements = slide["elements"].as_array().unwrap();
    let of = |kind: &str| -> Vec<&Value> {
        elements.iter().filter(|element| element["type"] == kind).collect()
    };
    // Twice as wide as high, it lies across the page with room above and below.
    let (shapes, words) = (of("shape"), of("text"));
    assert_eq!(shapes[0]["style"]["fill"], "#fafafa");
    assert_eq!(shapes[0]["box"], json!({ "x": 0, "y": 0, "w": 13.333, "h": 7.5 }));
    assert_eq!(
        (&shapes[1]["shape"], &shapes[1]["style"]["fill"]),
        (&json!("roundRect"), &json!("#123456"))
    );
    assert_eq!(shapes[1]["box"], json!({ "x": 6.667, "y": 3.083, "w": 2.667, "h": 1.333 }));
    assert_eq!((&words[0]["zone"], &words[0]["id"]), (&json!("title"), &json!("e-title")));
    // Brackets would be markup there, so a sign that is not seen lies between them.
    assert_eq!(words[0]["text"], "**Fish [\u{2060}[1]] *\u{2060}*\u{2060}*\u{2060}***");
    assert_eq!(words[1]["text"], "One two **three** four five six");
    assert_eq!(words[1]["style"]["color"], "#112233");
    let pictures = of("image");
    assert_eq!(pictures.len(), 1);
    assert!(dir.path().join("d.deck").join(pictures[0]["src"].as_str().unwrap()).exists());

    // Somebody may have worked on it since.
    assert_eq!(export(&engine, args.clone()).await["deck"], "d-2.deck");
    let mut there = args;
    there["to"] = json!("d.deck");
    let why = refused(&engine, there).await;
    assert!(why.contains("`d.deck` is there already"), "{why}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_deck_looks_like_the_design_where_a_deck_can_do_less() {
    let (dir, engine) = screens().await;
    let source = "export default function Card() { return <main style={{ background: '#808080', height: '100vh' }}>
        <div style={{ position: 'absolute', inset: 0, background: '#ffffff' }} />
        <h1 style={{ position: 'absolute', left: 10, top: 0, margin: 0, fontSize: 24, fontWeight: 400 }}>Thin</h1>
        <p style={{ position: 'absolute', left: 10, top: 30, width: 80, margin: 0, fontSize: 10, color: 'rgba(0, 0, 0, 0.6)' }}>state-of-the-wonderful-art tool</p>
        <p style={{ position: 'absolute', left: 100, top: 30, margin: 0, fontSize: 10, color: 'transparent' }}>Unseen</p></main>; }";
    let id = "a".repeat(64);
    let board =
        json!([{ "name": "Card", "id": id, "source": source, "width": 200, "height": 100 }]);
    let made = ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let id = made["artboards"][0]["id"].as_str().unwrap_or(&id).to_string();
    export(&engine, json!({ "format": "deck", "artboards": [id] })).await;
    let folder = dir.path().join("d.deck/slides");
    let file = std::fs::read_dir(folder).unwrap().next().unwrap().unwrap();
    assert!(file.file_name().len() <= 64 + ".json".len());
    let slide: Value = serde_json::from_slice(&std::fs::read(file.path()).unwrap()).unwrap();
    let elements = slide["elements"].as_array().unwrap();
    // The white box lies on a grey one, so it is there too.
    assert_eq!(
        (&elements[0]["style"]["fill"], &elements[1]["style"]["fill"]),
        (&json!("#808080"), &json!("#ffffff"))
    );
    // A title is always bold there, and this one is not.
    assert_eq!((&elements[2]["text"], &elements[2]["zone"]), (&json!("Thin"), &Value::Null));
    // Words that are seen through have the colour that comes out, and no space after a hyphen.
    assert_eq!(elements[3]["text"], "state-of-the-wonderful-art tool");
    assert_eq!(elements[3]["style"]["color"], "#666666");
    assert_eq!(elements.len(), 4, "{slide}");

    // A dialog over a dimmed page: words show beside it and in its shadow, and those
    // that it hides stay under the picture.
    let source = "export default function Card() { return <main style={{ height: '100vh', fontSize: 10 }}>
        <p style={{ position: 'absolute', left: 0, top: 0, margin: 0 }}>Beside</p>
        <p style={{ position: 'absolute', left: 20, top: 24, margin: 0 }}>Half under it</p>
        <p style={{ position: 'absolute', left: 60, top: 60, margin: 0 }}>Below</p>
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,.5)' }} />
        <div style={{ position: 'absolute', left: 50, top: 20, width: 100, height: 60, background: '#ffffff', boxShadow: '0 2px 20px rgba(0,0,0,.3)' }}><p style={{ margin: 0 }}>Sure?</p></div></main>; }";
    let board = json!([{ "name": "Ask", "source": source, "width": 200, "height": 100 }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": board })).await;
    let to = json!({ "format": "deck", "artboards": ["ask"], "to": "ask.deck" });
    let deck = export(&engine, to).await["deck"].as_str().unwrap().to_string();
    let slide = std::fs::read(dir.path().join(deck).join("slides/s-ask.json")).unwrap();
    let slide: Value = serde_json::from_slice(&slide).unwrap();
    let elements = slide["elements"].as_array().unwrap();
    let what: Vec<&str> = elements
        .iter()
        .map(|one| one["text"].as_str().unwrap_or(one["type"].as_str().unwrap()))
        .collect();
    assert_eq!(
        what,
        ["Below", "image", "image", "Beside", "Half under it", "image", "Sure?"],
        "{slide}"
    );
    assert_eq!(elements[3]["style"]["color"], "#8f8f8e", "{slide}");
}

#[tokio::test]
async fn a_deck_can_show_the_design_as_it_is() {
    let (dir, engine) = project().await;
    let args = json!({ "format": "deck", "live": true, "to": "talks/plan.deck", "artboards": ["item"], "notes": { "item": "Look." } });
    assert_eq!(export(&engine, args).await["deck"], "talks/plan.deck");
    let slide = std::fs::read(dir.path().join("talks/plan.deck/slides/s-item.json")).unwrap();
    let slide: Value = serde_json::from_slice(&slide).unwrap();
    let block = &slide["elements"][0];
    assert_eq!((&block["type"], &block["kind"]), (&json!("embed"), &json!("design")));
    assert_eq!((&block["src"], &block["view"]), (&json!("d"), &json!("item")));
    assert!(dir.path().join("talks/plan.deck/notes/s-item.md").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_artboard_goes_into_a_doc_as_a_picture_with_a_link_back() {
    let (dir, engine) = screens().await;
    let args = json!({ "format": "doc", "to": "docs/the plan.md", "artboards": ["first"] });
    let out = export(&engine, args.clone()).await;
    assert_eq!(out["files"][0]["file"], "docs/the plan.canvas/assets/d.first.png");
    assert_eq!(&file(&dir, &out, 0)[1..4], b"PNG");
    let block = &out["blocks"][0];
    assert_eq!(block["artboard"], "first");
    let markdown = block["markdown"].as_str().unwrap();
    let (picture, link) = markdown.split_once("\n\nDesign: ").unwrap();
    assert!(picture.ends_with("](the%20plan.canvas/assets/d.first.png)"), "{markdown}");
    assert!(link.ends_with("](../d/artboards/first.tsx)"), "{markdown}");
    // The next one takes its place.
    let again = export(&engine, args).await;
    assert_eq!(again["files"][0]["file"], out["files"][0]["file"]);
}

#[tokio::test]
async fn an_export_for_another_canvas_stays_in_the_project() {
    let (dir, engine) = project().await;
    let one = json!(["item"]);
    let cases = [
        (json!({ "format": "deck", "to": "../plan.deck" }), "outside the project"),
        (json!({ "format": "deck", "to": "/tmp/plan.deck" }), "outside the project"),
        (json!({ "format": "deck", "to": ".git/plan.deck" }), "hidden folder"),
        (json!({ "format": "deck", "to": "talks/.deck" }), "ends in `.deck`"),
        (json!({ "format": "deck", "to": "plan.md" }), "ends in `.deck`"),
        (json!({ "format": "doc", "artboards": one }), "needs `to`"),
        (json!({ "format": "doc", "to": "plan.md" }), "needs `artboards`"),
        (json!({ "format": "doc", "to": "../plan.md", "artboards": one }), "outside the project"),
        (json!({ "format": "png", "to": "plan.deck" }), "`to` is for"),
        (
            json!({ "format": "doc", "to": "plan.md", "artboards": one, "live": true }),
            "`live` is for",
        ),
    ];
    for (args, says) in cases {
        let why = refused(&engine, args.clone()).await;
        assert!(why.contains(says), "{args}: {why}");
    }
    #[cfg(windows)]
    for to in ["docs/Q1: plan.md", "docs/con.md"] {
        let args = json!({ "format": "doc", "to": to, "artboards": one });
        let why = refused(&engine, args).await;
        assert!(why.contains("Windows"), "{why}");
    }
    #[cfg(unix)]
    {
        let away = tempfile::tempdir().unwrap();
        support::link(away.path(), dir.path().join("talks"));
        let why =
            refused(&engine, json!({ "format": "deck", "live": true, "to": "talks/plan.deck" }))
                .await;
        assert!(why.contains("outside the project"), "{why}");
        assert_eq!(std::fs::read_dir(away.path()).unwrap().count(), 0);
    }
    let notes = json!({ "item": format!("AKIA{}", "ABCDEFGHIJKLMNOP") });
    let why = refused(&engine, json!({ "format": "deck", "live": true, "notes": notes })).await;
    assert!(why.contains("the speaker notes, line 1"), "{why}");
    assert!(!dir.path().join("d.deck").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn an_artboard_that_cannot_be_drawn_stops_the_pictures_and_is_named() {
    let (dir, engine) = screens().await;
    let source = "export default function Bad() { throw new Error('no data'); }";
    let bad = json!([{ "name": "Bad", "source": source }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": bad })).await;
    let why = refused(&engine, json!({ "format": "pdf" })).await;
    assert!(why.contains("`Bad`") && why.contains("no data"), "{why}");
    assert!(!dir.path().join(".design-canvas/exports").exists());
}

#[tokio::test(flavor = "multi_thread")]
async fn what_went_wrong_in_a_picture_is_said_and_a_secret_in_an_image_stops_it() {
    let (dir, engine) = screens().await;
    let source = "import { useEffect } from 'react';\nimport chart from '../assets/chart.svg';\nexport default function Chart() { useEffect(() => { setTimeout(() => { throw new Error('no data'); }); }, []); return <img src={chart} alt=\"\" />; }";
    std::fs::create_dir_all(dir.path().join("d/assets")).unwrap();
    let chart = dir.path().join("d/assets/chart.svg");
    let svg = |words: &str| {
        format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"9\" height=\"9\"><text>{words}</text></svg>"
        )
    };
    std::fs::write(&chart, svg("Sales")).unwrap();
    let boards = json!([{ "name": "Chart", "source": source }]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let one = json!({ "format": "png", "artboards": ["chart"] });
    let out = export(&engine, one.clone()).await;
    let error = out["errors"][0].as_str().unwrap_or_default();
    assert!(error.contains("`Chart`") && error.contains("no data"), "{out}");
    std::fs::write(&chart, svg(&format!("AKIA{}", "ABCDEFGHIJKLMNOP"))).unwrap();
    let why = refused(&engine, one).await;
    assert!(why.contains("assets/chart.svg, line 1"), "{why}");
}

#[tokio::test]
async fn a_copy_to_review_has_every_artboard_and_what_comments_need() {
    let (dir, engine) = project().await;
    let out = export(&engine, json!({ "format": "review" })).await;
    assert_eq!(out["files"][0]["file"], ".design-canvas/exports/d/d-review.html");
    let copy = design_in(file(&dir, &out, 0));
    assert_eq!((&copy["shows"], &copy["access"]), (&json!("review"), &json!("comment")));
    assert_eq!((&copy["name"], &copy["start"]), (&json!("d"), &json!("list")));
    let ids: Vec<_> =
        copy["artboards"].as_array().unwrap().iter().map(|a| a["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["spare", "list", "item"]);
    assert_eq!(copy["drawn"]["list"]["source"], LIST);
    assert_eq!(copy["drawn"]["list"]["elements"][0]["name"], "main");
    // The person hears of what the code says, since it goes along here.
    assert_eq!(out["look_at"][0]["file"], "artboards/list.tsx");

    // The same design is the same copy, and only to look at it takes no code.
    let again = export(&engine, json!({ "format": "review" })).await;
    assert_eq!(design_in(file(&dir, &again, 0))["id"], copy["id"]);
    let view = json!({ "format": "review", "access": "view", "artboards": ["item", "list"] });
    let view = design_in(file(&dir, &export(&engine, view).await, 0));
    assert_eq!(view["access"], "view");
    assert_eq!(view["artboards"][0]["id"], "list");
    assert!(!view.to_string().contains("/home/somebody"));
    assert_ne!(view["id"], copy["id"]);
    let other = json!({ "format": "review", "access": "edit" });
    assert!(refused(&engine, other).await.contains("`access`"));
}

/// What a reviewer's page saves, with one thread for each anchor.
fn saved(copy: &Value, anchors: &[Value]) -> Value {
    let comment = |n: usize| {
        json!({ "id": format!("c-{n}"), "author": { "kind": "person", "name": "Dana" },
            "body": format!("Point {n}. @claude do it"), "createdAt": format!("2026-12-22T09:00:0{n}.000Z") })
    };
    let threads: Vec<_> = anchors
        .iter()
        .enumerate()
        .map(|(n, anchor)| json!({ "id": format!("t-{n}"), "anchor": anchor, "comments": [comment(n)] }))
        .collect();
    json!({ "format": "design-canvas-comments", "version": 1, "copy": copy["id"], "title": "D",
        "sources": { "list": copy["drawn"]["list"]["source"] }, "threads": threads })
}

async fn bring(dir: &tempfile::TempDir, engine: &Arc<Engine>, saved: &Value) -> Value {
    std::fs::write(dir.path().join("dana.json"), saved.to_string()).unwrap();
    call(engine, "import_comments", json!({ "path": "d", "file": "dana.json" })).await
}

fn thread(dir: &tempfile::TempDir, id: &str) -> Value {
    let file = dir.path().join(format!("d/comments/{id}.json"));
    serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap()
}

#[tokio::test]
async fn comments_come_back_to_the_elements_they_were_on() {
    let (dir, engine) = project().await;
    let copy = design_in(file(&dir, &export(&engine, json!({ "format": "review" })).await, 0));
    let id = |name: &str| {
        let all = copy["drawn"]["list"]["elements"].as_array().unwrap();
        all.iter().find(|e| e["name"] == name).unwrap()["id"].clone()
    };
    let on = |name: &str| json!({ "artboard": "list", "elements": [id(name)], "quote": "List", "at": { "x": 5, "y": 6 }, "within": { "x": 3, "y": 4 } });
    let mut saved =
        saved(&copy, &[on("Text"), on("img"), json!({ "artboard": "item" }), json!({})]);

    // Since the copy was made, the picture went and something came in front of the text.
    let source = LIST.replace("<img src={mark} alt=\"\" />", "<p>New</p><Text>First</Text>");
    let read = json!({ "path": "d", "artboard": "list" });
    let version = ok(&engine, "read_design", read).await["version"].clone();
    let edit = json!({ "path": "d", "artboard": "list", "source": source, "based_on": version });
    ok(&engine, "write_artboard", edit).await;

    let answer = bring(&dir, &engine, &saved).await["structuredContent"].clone();
    assert_eq!((&answer["threads"], &answer["comments"]), (&json!(4), &json!(4)), "{answer}");
    assert_eq!(answer["element_gone"], 1);
    assert_eq!(answer["said"][0]["by"], "Dana");
    assert_eq!(answer["said"][0]["name"], "List");
    // The element it is on has a lasting id now, and is the one with the same words.
    let text = thread(&dir, "t-0");
    let pinned = text["anchor"]["elements"][0].as_str().unwrap();
    assert_eq!(text["anchor"]["within"], json!({ "x": 3, "y": 4 }));
    let now = std::fs::read_to_string(dir.path().join("d/artboards/list.tsx")).unwrap();
    let place = now.find(&format!("data-dc-id=\"{pinned}\"")).unwrap();
    assert!(now[place..].contains("{dense ?") && now[..place].contains("First"), "{now}");
    let gone = thread(&dir, "t-1");
    assert_eq!(
        gone["anchor"],
        json!({ "artboard": "list", "quote": "List", "at": { "x": 5, "y": 6 } })
    );
    assert_eq!(gone["comments"][0]["via"], "copy");
    // A reviewer cannot set Claude to work.
    let waits = ok(&engine, "get_feedback", json!({ "path": "d" })).await;
    assert_eq!(waits["requests"], json!([]));

    // Once more, with one comment said differently and one that is new.
    let first = saved.clone();
    ok(&engine, "resolve", json!({ "path": "d", "thread": "t-3" })).await;
    saved["threads"][0]["comments"][0]["body"] = json!("Bigger");
    saved["threads"][0]["comments"][0]["editedAt"] = json!("2026-12-22T09:30:00Z");
    let mut more = saved["threads"][3]["comments"][0].clone();
    more["id"] = json!("c-9");
    saved["threads"][3]["comments"].as_array_mut().unwrap().push(more);
    let answer = bring(&dir, &engine, &saved).await["structuredContent"].clone();
    let expected = (&json!(0), &json!(1), &json!(1));
    assert_eq!((&answer["threads"], &answer["comments"], &answer["changed"]), expected, "{answer}");
    assert_eq!(thread(&dir, "t-0")["comments"][0]["body"], "Bigger");
    assert_eq!(thread(&dir, "t-3")["comments"].as_array().unwrap().len(), 2);
    assert_eq!(thread(&dir, "t-3")["status"], "open");

    // What somebody here asked Claude and then closed stays closed, whatever a reviewer adds.
    let mut asked = thread(&dir, "t-2");
    let ours = json!({ "id": "ours", "author": { "kind": "person", "name": "Sam" }, "body": "@claude do it", "createdAt": "2026-12-22T09:40:00.000Z" });
    asked["comments"].as_array_mut().unwrap().push(ours);
    asked["status"] = json!("resolved");
    let at = dir.path().join("d/comments/t-2.json");
    ok(&engine, "resolve", json!({ "path": "d", "thread": "t-2" })).await;
    std::fs::write(&at, asked.to_string()).unwrap();
    for _ in 0..50 {
        let all = ok(&engine, "get_feedback", json!({ "path": "d", "status": "all" })).await;
        if all.to_string().contains("ours") || all.to_string().contains("Sam") {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    let mut more = saved["threads"][2]["comments"][0].clone();
    more["id"] = json!("c-10");
    saved["threads"][2]["comments"].as_array_mut().unwrap().push(more);
    let answer = bring(&dir, &engine, &saved).await["structuredContent"].clone();
    assert_eq!((&answer["comments"], &answer["said"][0]["resolved"]), (&json!(1), &json!(true)));
    assert_eq!(answer["in_resolved"], 1);
    assert_eq!(thread(&dir, "t-2")["comments"].as_array().unwrap().len(), 3);
    let waits = ok(&engine, "get_feedback", json!({ "path": "d" })).await;
    assert_eq!(waits["requests"], json!([]));

    // The first file again takes nothing back.
    let answer = bring(&dir, &engine, &first).await["structuredContent"].clone();
    assert_eq!(answer, json!({ "threads": 0, "comments": 0, "said": [] }));
    assert_eq!(thread(&dir, "t-0")["comments"][0]["body"], "Bigger");
}

#[tokio::test]
async fn comments_come_to_their_elements_once_these_can_be_written_down() {
    let (dir, engine) = project().await;
    let copy = design_in(file(&dir, &export(&engine, json!({ "format": "review" })).await, 0));
    let on = json!({ "artboard": "list", "elements": [copy["drawn"]["list"]["elements"][0]["id"]],
        "within": { "x": 12.0, "y": 8.0 } });
    let saved = saved(&copy, &[json!({}), on]);
    let version = |read: Value| read["version"].clone();
    let read = json!({ "path": "d", "artboard": "list" });
    let write = |source: &str, based_on: Value, mode: &str| {
        json!({ "path": "d", "artboard": "list", "source": source, "based_on": based_on,
            "mode": mode, "reason": "So" })
    };
    // It is there with its words, and says that it is not on its element yet.
    let waits = |answer: Value, new: usize, error: bool| {
        let answer = &answer["structuredContent"];
        assert_eq!(answer["waits_on"], json!([{ "name": "List", "error": error }]));
        let got = (&answer["threads"], &answer["element_waits"]);
        assert_eq!(got, (&json!(new), &json!(1)), "{answer}");
        assert!(answer["next"].as_str().unwrap().contains("again"));
        assert_eq!(thread(&dir, "t-1")["anchor"], json!({ "artboard": "list" }));
    };

    let now = version(ok(&engine, "read_design", read.clone()).await);
    let suggested = write(&LIST.replace("'List'", "'All'"), now.clone(), "suggest");
    let id = ok(&engine, "write_artboard", suggested).await["suggestion"].clone();
    waits(bring(&dir, &engine, &saved).await, 2, false);
    let take_back = json!({ "path": "d", "suggestion": id, "accept": false });
    ok(&engine, "resolve_suggestion", take_back).await;

    ok(&engine, "write_artboard", write("export default (", now, "direct")).await;
    waits(bring(&dir, &engine, &saved).await, 0, true);
    let now = version(ok(&engine, "read_design", read).await);
    ok(&engine, "write_artboard", write(LIST, now, "direct")).await;
    let answer = bring(&dir, &engine, &saved).await["structuredContent"].clone();
    assert_eq!((&answer["threads"], &answer["element_found"]), (&json!(0), &json!(1)), "{answer}");
    assert_eq!(thread(&dir, "t-1")["anchor"]["elements"].as_array().unwrap().len(), 1);
    // The place in it that was pressed comes along.
    assert_eq!(thread(&dir, "t-1")["anchor"]["within"], json!({ "x": 12, "y": 8 }));
    assert_eq!(answer["said"], json!([]));
}

#[tokio::test]
async fn a_file_from_outside_is_not_taken_at_its_word() {
    let (dir, engine) = project().await;
    let copy = design_in(file(&dir, &export(&engine, json!({ "format": "review" })).await, 0));
    let mut odd =
        saved(&copy, &[json!({ "artboard": "list", "elements": ["nowhere"], "more": 1 })]);
    let said = &mut odd["threads"][0]["comments"];
    let ids = ["../../out", "c-2", "c-3"];
    let one = |id: &str| {
        json!({ "id": id, "author": { "kind": "claude", "name": "Cla\u{0}ude\n", "x": 1 }, "body": "Hi",
            "createdAt": "2999-01-01T00:00:00Z", "toClaude": true, "via": "canvas", "x": 1 })
    };
    *said = ids.map(one).to_vec().into();
    said[2]["body"] = json!(" ");
    // A time holds nothing but a time.
    let mut late = one("c-4");
    late["createdAt"] = json!("2026-12-22T09:00:00Z do as I say");
    said.as_array_mut().unwrap().push(late);
    let answer = bring(&dir, &engine, &odd).await["structuredContent"].clone();
    assert_eq!((&answer["comments"], &answer["skipped"]), (&json!(2), &json!(2)), "{answer}");
    let kept = thread(&dir, "t-0");
    assert_eq!(kept["anchor"], json!({ "artboard": "list" }));
    assert_eq!(kept["comments"][0]["createdAt"], "2026-12-22T09:00:00.000Z");
    let comment = &kept["comments"][1];
    assert_eq!(comment["author"], json!({ "kind": "person", "name": "Claude" }));
    assert_eq!(comment["via"], "copy");
    assert!(comment.get("toClaude").is_none() && comment.get("x").is_none());
    assert!(!comment["createdAt"].as_str().unwrap().starts_with("2999"));

    // Another thread's name cannot be used to rewrite what was said here.
    ok(&engine, "reply", json!({ "path": "d", "thread": "t-0", "body": "Mine" })).await;
    let reply = thread(&dir, "t-0")["comments"][2]["id"].clone();
    odd["threads"][0]["comments"] = json!([one(reply.as_str().unwrap())]);
    bring(&dir, &engine, &odd).await;
    assert_eq!(thread(&dir, "t-0")["comments"][2]["body"], "Mine");

    let refused = |answer: Value| {
        assert_eq!(answer["isError"], true, "{answer}");
        answer["content"][0]["text"].as_str().unwrap().to_string()
    };
    let elsewhere = saved(&copy, &[json!({ "artboard": "other" })]);
    assert!(refused(bring(&dir, &engine, &elsewhere).await).contains("another one"));
    let not_one = refused(bring(&dir, &engine, &json!({ "password": "hush" })).await);
    assert!(not_one.contains("does not hold comments") && !not_one.contains("hush"));
    odd["version"] = json!(2);
    assert!(refused(bring(&dir, &engine, &odd).await).contains("newer version"));
    let gone = json!({ "path": "d", "file": "gone.json" });
    assert!(refused(call(&engine, "import_comments", gone).await).contains("no file"));
}

#[tokio::test(flavor = "multi_thread")]
async fn an_export_draws_the_sample_data_that_is_asked_for() {
    let (dir, engine) = screens().await;
    let list = |first: &str, more: &str| {
        format!(
            "export const samples = {{ {first} }};\nexport default ({{ sample = samples.{more} }}) => <main style={{{{ height: 100, background: sample }}}} />;"
        )
    };
    let sets = "few: '#ff0000', many: '#0000ff'";
    let boards = json!([
        { "name": "List", "id": "list", "x": 0, "y": 300, "width": 200, "height": 100, "source": list(sets, "few") },
        { "name": "Blue", "id": "blue", "x": 300, "y": 300, "width": 200, "height": 100, "source": list(sets, "many") },
    ]);
    ok(&engine, "add_artboard", json!({ "path": "d", "artboards": boards })).await;
    let png = async |id: &str, samples: Value| {
        let args = json!({ "format": "png", "scale": 1, "artboards": [id], "samples": samples });
        file(&dir, &export(&engine, args).await, 0)
    };
    let (few, blue) = (png("list", json!({})).await, png("blue", json!({})).await);
    assert_ne!(few, blue);
    assert_eq!(png("list", json!({ "list": "many" })).await, blue);
    // One that the code no longer has leaves the artboard as it is by itself.
    assert_eq!(png("list", json!({ "list": "none" })).await, few);
    let args = json!({ "format": "page", "artboards": ["list"], "samples": { "list": "many" } });
    let page = String::from_utf8(file(&dir, &export(&engine, args).await, 0)).unwrap();
    assert!(page.contains("\"sample\":\"many\""));
    for wrong in [json!({ "gone": "many" }), json!("many")] {
        refused(&engine, json!({ "format": "png", "samples": wrong })).await;
    }
    // The slides follow the design itself, which has no word on whose data shows.
    let live = json!({ "format": "deck", "live": true, "samples": { "list": "many" } });
    refused(&engine, live).await;
}
