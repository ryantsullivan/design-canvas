use design_model::{
    ArtboardKind, EditMode, Manifest, ReadError, Transition, is_new_id, is_plain_id,
};
use serde_json::{Value, json};

const EXAMPLE: &[u8] = include_bytes!("../../../examples/approvals/canvas.json");
const EXPLORATION: &[u8] =
    include_bytes!("../../../examples/approvals/explorations/calm-list/canvas.json");

fn read(value: Value) -> Result<Manifest, ReadError> {
    Manifest::read(value.to_string().as_bytes())
}

fn board(id: &str) -> Value {
    json!({ "id": id, "name": id, "x": 0, "y": 0, "width": 390, "height": 844 })
}

#[test]
fn the_example_reads_and_writes_byte_for_byte() {
    for file in [EXAMPLE, EXPLORATION] {
        let design = Manifest::read(file).unwrap();
        assert_eq!(design.problems(), Vec::<String>::new());
        assert_eq!(String::from_utf8(design.to_file()).unwrap(), String::from_utf8_lossy(file));
    }
}

#[test]
fn every_artboard_of_the_example_has_its_file() {
    let root = std::path::PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let folder = root.join("../../examples/approvals");
    let design = Manifest::read(EXAMPLE).unwrap();
    for a in &design.artboards {
        let file = folder.join(design_model::artboard_file(&a.id));
        assert!(file.is_file(), "{} is missing", file.display());
    }
}

#[test]
fn a_small_manifest_gets_the_defaults() {
    let design = read(json!({ "version": 1, "title": "Inbox", "artboards": [board("inbox")] }));
    let design = design.unwrap();
    assert_eq!((design.kit.as_str(), design.mode), ("starter", EditMode::Auto));
    assert_eq!(design.artboards[0].kind, ArtboardKind::Screen);
}

#[test]
fn what_this_version_does_not_know_is_kept() {
    let mut a = board("inbox");
    a["kind"] = json!("hologram");
    a["locked"] = json!(true);
    let given = json!({
        "version": 1, "title": "Inbox", "kit": "starter", "mode": "review", "artboards": [a],
        "flows": [{ "id": "f", "from": { "artboard": "inbox", "point": [1, 2] }, "to": "inbox",
            "trigger": "drag", "transition": "fade" }],
        "later": { "x": 1 }
    });
    let design = read(given.clone()).unwrap();
    assert_eq!(design.artboards[0].kind, ArtboardKind::Other("hologram".into()));
    assert_eq!(design.flows[0].transition, Transition::Fade);
    assert_eq!(serde_json::from_slice::<Value>(&design.to_file()).unwrap(), given);
}

#[test]
fn a_newer_version_is_refused_whatever_its_shape() {
    let err = read(json!({ "version": 2, "boards": {} })).unwrap_err();
    assert!(matches!(err, ReadError::Newer { found: 2, known: 1 }), "{err}");
}

#[test]
fn ids_that_repeat_or_cannot_name_a_file_are_refused() {
    for ids in [["inbox", "inbox"], ["inbox", "../x"], ["inbox", "Inbox"], ["inbox", ""]] {
        let boards = ids.map(board);
        let err = read(json!({ "version": 1, "title": "x", "artboards": boards })).unwrap_err();
        assert!(matches!(err, ReadError::Broken(_)), "{ids:?}: {err}");
    }
    assert!(is_plain_id("inbox-2") && !is_plain_id("-inbox") && !is_plain_id(&"a".repeat(65)));
    // Windows keeps `aux` and `com1` for itself, so nothing new gets them, but what has them is read.
    assert!(is_new_id("console") && is_new_id("com10") && !is_new_id("com1") && !is_new_id("aux"));
    assert!(is_plain_id("aux"));
}

#[test]
fn broken_links_and_sizes_are_problems_not_errors() {
    let mut a = board("inbox");
    a["width"] = json!(0);
    a["of"] = json!("gone");
    let design = read(json!({
        "version": 1, "title": "x", "artboards": [a],
        "flows": [{ "id": "f", "from": { "artboard": "inbox" }, "to": "detail", "delay": -1.5 }],
        "notes": [{ "id": "n", "x": 0, "y": 0, "width": -5, "height": 0, "text": "" }],
        "tweaks": { "old": { "density": 4 } }
    }))
    .unwrap();
    assert_eq!(design.problems().len(), 6, "{:?}", design.problems());
}

#[test]
fn places_are_written_short() {
    let mut a = board("inbox");
    a["x"] = json!(12.0);
    a["y"] = json!(-7.12345);
    let design = read(json!({ "version": 1, "title": "x", "artboards": [a] })).unwrap();
    let text = String::from_utf8(design.to_file()).unwrap();
    assert!(text.contains("\"x\": 12,") && text.contains("\"y\": -7.12,"), "{text}");
}

#[test]
fn a_number_too_large_to_round_still_reads_back() {
    let mut a = board("inbox");
    a["x"] = json!(1e307);
    let design = read(json!({ "version": 1, "title": "x", "artboards": [a] })).unwrap();
    assert_eq!(Manifest::read(&design.to_file()).unwrap(), design);
}

#[test]
fn a_missing_list_of_artboards_is_refused() {
    assert!(read(json!({ "version": 1, "title": "x", "artboard": [board("inbox")] })).is_err());
}
