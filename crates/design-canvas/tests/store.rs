//! What a save does when a file changes on disk in the middle of it, between the engine's merge and
//! the write. The store is called directly, since that moment is too short to hit from outside.

use canvas_engine::Persist;
use canvas_engine::yrs::{Doc, Transact};
use design_canvas::live;
use design_canvas::store::DesignStore;
use serde_json::{Value, json};

#[test]
fn a_canvas_json_written_during_a_save_is_kept_and_merged() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("d/canvas.json");
    let code = dir.path().join("d/artboards/inbox.tsx");
    let board = |id: &str| json!({ "id": id, "name": id, "x": 0, "y": 0, "width": 9, "height": 9 });
    let mut manifest = json!({ "version": 1, "title": "D", "artboards": [board("inbox")] });
    std::fs::create_dir_all(code.parent().unwrap()).unwrap();
    std::fs::write(&file, manifest.to_string()).unwrap();
    std::fs::write(&code, "one\n").unwrap();
    let store = DesignStore::new(dir.path().to_path_buf());
    let doc = Doc::new();
    store.load("d", &doc).unwrap();

    live::set_source(&mut doc.transact_mut(), "inbox", "two\n");
    manifest["artboards"].as_array_mut().unwrap().push(board("new"));
    std::fs::write(&file, manifest.to_string()).unwrap();
    std::fs::write(dir.path().join("d/artboards/new.tsx"), "new\n").unwrap();
    store.save("d", &doc).unwrap();
    let on_disk: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert_eq!(on_disk, manifest);
    assert_eq!(std::fs::read_to_string(&code).unwrap(), "two\n");
    let design = live::read(&doc.transact(), None).unwrap();
    assert_eq!(design.manifest.artboards.len(), 2);
    assert_eq!((&*design.sources["inbox"], &*design.sources["new"]), ("two\n", "new\n"));

    // The same for the code of an artboard.
    std::fs::write(&code, "two\nend\n").unwrap();
    live::set_source(&mut doc.transact_mut(), "new", "newer\n");
    store.save("d", &doc).unwrap();
    let design = live::read(&doc.transact(), None).unwrap();
    assert_eq!(design.sources["inbox"], "two\nend\n");
    assert_eq!(std::fs::read_to_string(&code).unwrap(), "two\nend\n");

    // And beside a file that cannot be read.
    std::fs::write(dir.path().join("d/artboards/new.tsx"), [0xff]).unwrap();
    manifest["title"] = json!("Renamed");
    std::fs::write(&file, manifest.to_string()).unwrap();
    std::fs::write(&code, "two\nlast\n").unwrap();
    let mut moved = design.clone();
    moved.manifest.artboards[0].x = 40.0;
    live::change(&mut doc.transact_mut(), &design, &moved);
    let error = store.save("d", &doc).unwrap_err().to_string();
    assert!(error.contains("new.tsx is not UTF-8"), "{error}");
    let on_disk: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert_eq!((&on_disk["title"], &on_disk["artboards"][0]["x"]), (&json!("Renamed"), &json!(40)));
    assert_eq!(live::source(&doc.transact(), "inbox").unwrap(), "two\nlast\n");
}
