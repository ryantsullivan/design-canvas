//! What the home page asks for: every design and board, a picture of each, and a new one.

mod support;

use std::sync::Arc;
use std::time::Duration;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{engine, ok, post, send};

async fn project() -> (tempfile::TempDir, Arc<Engine>) {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    (dir, engine)
}

async fn files(engine: &Arc<Engine>) -> Vec<Value> {
    let (status, _, body) = send(engine, "GET /api/design/files", None).await;
    assert_eq!(status, 200, "{body}");
    serde_json::from_str(&body).unwrap()
}

/// Long enough for the next file to have a later time.
async fn later() {
    tokio::time::sleep(Duration::from_millis(20)).await;
}

#[tokio::test]
async fn everything_is_listed_by_when_it_changed_and_what_is_broken_says_why() {
    let (dir, engine) = project().await;
    assert_eq!(files(&engine).await, Vec::<Value>::new());

    let put = |path: &str, text: &str| {
        let file = dir.path().join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    };
    put("designs/newer/canvas.json", r#"{"version":99,"title":"N"}"#);
    later().await;
    put("designs/merged/canvas.json", "<<<<<<< ours\n{}\n");
    later().await;
    put("boards/torn/board.jsonl", "{");
    later().await;
    ok(&engine, "open_design", json!({ "path": "designs/a", "title": "First" })).await;
    ok(&engine, "add_artboard", json!({ "path": "designs/a", "artboards": [{ "name": "Inbox" }] }))
        .await;
    later().await;
    ok(&engine, "open_board", json!({ "path": "boards/b", "title": "Second" })).await;

    let list = files(&engine).await;
    let paths: Vec<&str> = list.iter().map(|one| one["path"].as_str().unwrap()).collect();
    assert_eq!(paths, ["boards/b", "designs/a", "boards/torn", "designs/merged", "designs/newer"]);
    let of = |n: usize| (&list[n]["kind"], &list[n]["title"], &list[n]["size"]);
    assert_eq!(of(0), (&json!("board"), &json!("Second"), &json!(0)));
    assert_eq!(of(1), (&json!("design"), &json!("First"), &json!(1)));
    let why = |n: usize| list[n]["problem"].as_str().unwrap();
    assert_eq!(why(2), "Its file board.jsonl is damaged.");
    assert!(why(3).contains("both sides of a git merge"));
    assert!(why(4).contains("newer version"));
    let repair = |n: usize| (&list[n]["repair"], &list[n]["asked"]);
    assert_eq!(repair(3), (&json!(true), &json!(false)));
    assert_eq!(repair(4), (&json!(false), &json!(false)), "only an update helps");

    // What is said about a design is not a change of it, and a file it shows is.
    later().await;
    put("designs/a/comments/x.json", "{}");
    assert_eq!(files(&engine).await[1]["cover"], list[1]["cover"]);
    put("designs/a/assets/a.svg", "<svg/>");
    let list_now = files(&engine).await;
    assert_eq!(list_now[0]["path"], "designs/a");
    assert_ne!(list_now[0]["cover"], list[1]["cover"]);
    // An older file in its place is another picture too, and so is none.
    let file = std::fs::File::create(dir.path().join("designs/a/assets/a.svg")).unwrap();
    file.set_modified(std::time::SystemTime::UNIX_EPOCH).unwrap();
    drop(file);
    let older = files(&engine).await;
    let of = |list: &[Value]| {
        list.iter().find(|one| one["path"] == "designs/a").unwrap()["cover"].clone()
    };
    assert_ne!(of(&older), of(&list_now));
    std::fs::remove_file(dir.path().join("designs/a/assets/a.svg")).unwrap();
    assert_ne!(of(&files(&engine).await), of(&older));
}

#[tokio::test]
async fn a_title_begins_a_design_or_a_board_and_takes_the_place_of_none() {
    let (dir, engine) = project().await;
    let new = |title: &str, board: bool| {
        let (engine, body) = (engine.clone(), json!({ "title": title, "board": board }));
        async move { post(&engine, "new", body).await }
    };
    assert_eq!(new("iPhone app", false).await, (200, json!({ "path": "designs/iphone-app" })));
    assert_eq!(new("iPhone app", false).await, (200, json!({ "path": "designs/iphone-app-2" })));
    assert_eq!(new(" Q3\nplan ", true).await, (200, json!({ "path": "boards/q3-plan" })));
    let (status, body) = new("  ", true).await;
    assert_eq!((status, &body["message"]), (409, &json!("Give it a title first.")));

    let list = files(&engine).await;
    let titles: Vec<&str> = list.iter().map(|one| one["title"].as_str().unwrap()).collect();
    assert_eq!(titles.len(), 3);
    assert!(titles.contains(&"iPhone app") && titles.contains(&"Q3 plan"));
    // Each opens as one that a tool made.
    ok(&engine, "read_design", json!({ "path": "designs/iphone-app-2" })).await;
    ok(&engine, "open_board", json!({ "path": "boards/q3-plan" })).await;

    {
        let outside = tempfile::tempdir().unwrap();
        std::fs::remove_dir_all(dir.path().join("boards")).unwrap();
        support::link(outside.path(), dir.path().join("boards"));
        assert_eq!(new("Elsewhere", true).await.0, 409);
        assert_eq!(std::fs::read_dir(outside.path()).unwrap().count(), 0);

        // Nor where the list would not show it.
        support::unlink(&dir.path().join("boards"));
        std::fs::create_dir(dir.path().join("kept")).unwrap();
        support::link(dir.path().join("kept"), dir.path().join("boards"));
        let (status, body) = new("Linked", true).await;
        assert_eq!(status, 409);
        assert!(body["message"].as_str().unwrap().contains("which is a link here"), "{body}");
        assert_eq!(std::fs::read_dir(dir.path().join("kept")).unwrap().count(), 0);
    }
}

#[tokio::test]
async fn a_cover_is_the_first_screen_that_can_be_drawn() {
    let (dir, engine) = project().await;
    let cover = |path: &str| {
        let (engine, request) = (engine.clone(), format!("GET /api/design/cover?path={path}&v=1"));
        async move { send(&engine, &request, None).await }
    };
    ok(&engine, "open_design", json!({ "path": "d" })).await;
    assert_eq!(cover("d").await.0, 404);
    let good = "export default () => <p>Hello</p>;\n";
    ok(
        &engine,
        "add_artboard",
        json!({ "path": "d", "artboards": [
            { "name": "Broken", "source": "export default (" },
            { "name": "Good", "width": 360, "height": 900, "source": good }
        ] }),
    )
    .await;
    assert_eq!(cover("d&last=true").await.0, 204);
    let (status, head, first) = cover("d").await;
    assert_eq!(status, 200);
    assert!(head.contains("content-type: image/png") && head.contains("max-age=14400"), "{head}");

    ok(&engine, "open_board", json!({ "path": "b" })).await;
    assert_eq!(cover("b").await.0, 404);
    ok(&engine, "add_items", json!({ "path": "b", "items": [{ "text": "Hi" }] })).await;
    assert_eq!(cover("b").await.0, 200);
    assert_eq!(cover("../b").await.0, 404);
    assert_eq!(cover("none").await.0, 404);
    assert_eq!(cover("../b&last=true").await.0, 404);

    // The next session has the picture at once, also while the one of now is made.
    let engine = support::engine(dir.path());
    canvas_engine::hub::start(&engine).await.unwrap();
    let cover =
        async |path: &str| send(&engine, &format!("GET /api/design/cover?path={path}"), None).await;
    let last = cover("d&last=true").await;
    assert!(last.0 == 200 && last.2 == first && last.1.contains("no-store"), "{}", last.1);
    let file = dir.path().join("d/canvas.json");
    let text = std::fs::read_to_string(&file).unwrap();
    std::fs::write(&file, text.replace("900", "300")).unwrap();
    assert!(cover("d&last=true").await.2 == first);
    let now = cover("d").await;
    assert!(now.0 == 200 && now.2 != first);
    assert!(cover("d&last=true").await.2 == now.2);
}

/// What is in a folder, by its path in it.
fn tree(folder: &std::path::Path) -> std::collections::BTreeMap<String, Vec<u8>> {
    let mut found = std::collections::BTreeMap::new();
    let mut left = vec![folder.to_path_buf()];
    while let Some(next) = left.pop() {
        for entry in std::fs::read_dir(next).into_iter().flatten().flatten() {
            match entry.path() {
                path if path.is_dir() => left.push(path),
                path => {
                    let name =
                        path.strip_prefix(folder).unwrap().to_str().unwrap().replace('\\', "/");
                    found.insert(name, std::fs::read(path).unwrap());
                }
            }
        }
    }
    found
}

async fn titles(engine: &Arc<Engine>) -> Vec<String> {
    let mut all: Vec<String> =
        files(engine).await.iter().map(|one| one["title"].as_str().unwrap().into()).collect();
    all.sort();
    all
}

async fn a_design_and_a_board(dir: &tempfile::TempDir, engine: &Arc<Engine>) {
    ok(engine, "open_design", json!({ "path": "designs/a", "title": "Plan" })).await;
    ok(engine, "add_artboard", json!({ "path": "designs/a", "artboards": [{ "name": "Inbox" }] }))
        .await;
    std::fs::create_dir_all(dir.path().join("designs/a/assets")).unwrap();
    std::fs::write(dir.path().join("designs/a/assets/a.svg"), "<svg/>").unwrap();
    ok(engine, "open_board", json!({ "path": "boards/b", "title": "Ideas" })).await;
    ok(engine, "add_items", json!({ "path": "boards/b", "items": [{ "text": "Call  Sam" }] }))
        .await;
}

#[tokio::test]
async fn a_title_changes_and_a_copy_has_what_is_shown() {
    let (dir, engine) = project().await;
    a_design_and_a_board(&dir, &engine).await;
    for (path, title) in [("designs/a", " Road\nmap "), ("boards/b", "Notes")] {
        let body = json!({ "path": path, "title": title });
        assert_eq!(post(&engine, "rename", body).await.0, 200);
    }
    assert_eq!(titles(&engine).await, ["Notes", "Road map"]);
    assert_eq!(
        ok(&engine, "read_design", json!({ "path": "designs/a" })).await["title"],
        "Road map"
    );
    assert_ne!(post(&engine, "rename", json!({ "path": "designs/a", "title": " " })).await.0, 200);

    // What people may look for it by.
    let list = files(&engine).await;
    let names = |path: &str| list.iter().find(|one| one["path"] == path).unwrap()["names"].clone();
    assert_eq!(names("designs/a"), json!(["Inbox"]));
    assert_eq!(names("boards/b"), json!(["Call Sam"]));
    let words = async || {
        let (status, _, body) = send(&engine, "GET /api/design/words", None).await;
        assert_eq!(status, 200, "{body}");
        serde_json::from_str::<Value>(&body).unwrap()
    };
    assert_eq!(words().await["boards/b"], json!(["Call Sam"]));
    let source = "export default () => <h1>Team offsite</h1>;\n";
    let artboard = json!({ "name": "Inbox 2", "source": source });
    ok(&engine, "add_artboard", json!({ "path": "designs/a", "artboards": [artboard] })).await;
    files(&engine).await;
    let found = words().await;
    assert!(found["designs/a"].as_array().unwrap().contains(&json!("Team offsite")), "{found}");

    let copy = |path: &str| {
        let (engine, body) = (engine.clone(), json!({ "path": path }));
        async move { post(&engine, "duplicate", body).await }
    };
    let made = json!({ "path": "designs/road-map-copy", "title": "Road map copy" });
    assert_eq!(copy("designs/a").await, (200, made));
    assert_eq!(copy("designs/road-map-copy").await.1["title"], "Road map copy 2");
    assert_eq!(copy("boards/b").await.1["path"], "boards/notes-copy");
    let (was, now) =
        (tree(&dir.path().join("designs/a")), tree(&dir.path().join("designs/road-map-copy")));
    assert_eq!(was["artboards/inbox.tsx"], now["artboards/inbox.tsx"]);
    assert_eq!(was["assets/a.svg"], now["assets/a.svg"]);
    ok(&engine, "read_design", json!({ "path": "designs/road-map-copy" })).await;
    // From the page of all files too, each copy has a title of its own.
    let (status, made) = post(&engine, "home/copy", json!({ "path": "designs/a" })).await;
    assert_eq!((status, &made["path"]), (200, &json!("designs/road-map-copy-3")), "{made}");
    assert!(titles(&engine).await.contains(&"Road map copy 3".into()));
    assert_ne!(copy("designs/none").await.0, 200);
    assert_ne!(copy("../a").await.0, 200);
}

#[tokio::test]
async fn what_is_deleted_comes_back_whole() {
    let (dir, engine) = project().await;
    a_design_and_a_board(&dir, &engine).await;
    // Windows does not move a folder while something in it is watched, such as an open exploration.
    ok(&engine, "save_exploration", json!({ "path": "designs/a", "name": "Calm" })).await;
    ok(&engine, "read_design", json!({ "path": "designs/a/explorations/calm" })).await;
    let deleted = || async {
        let (_, _, body) = send(&engine, "GET /api/design/deleted", None).await;
        serde_json::from_str::<Vec<Value>>(&body).unwrap()
    };
    for (path, title, kind) in [("designs/a", "Plan", "design"), ("boards/b", "Ideas", "board")] {
        let was = tree(&dir.path().join(path));
        let (status, gone) = post(&engine, "delete", json!({ "path": path })).await;
        assert_eq!((status, &gone["title"], &gone["kind"]), (200, &json!(title), &json!(kind)));
        assert!(!dir.path().join(path).exists());
        assert_eq!(files(&engine).await.len(), 1);
        assert_eq!(deleted().await, std::slice::from_ref(&gone));
        // It is still open in the engine, which must not bring it back by itself.
        let (tool, args) = match kind {
            "design" => ("read_design", json!({ "path": path })),
            _ => ("add_items", json!({ "path": path, "items": [{ "text": "Late" }] })),
        };
        assert!(support::call(&engine, tool, args).await["isError"] == true);
        assert!(!dir.path().join(path).exists());

        let back = post(&engine, "put-back", json!({ "id": gone["id"] })).await;
        assert_eq!(back, (200, json!({ "path": path })));
        assert_eq!(tree(&dir.path().join(path)), was);
        assert_eq!(deleted().await, Vec::<Value>::new());
        assert_eq!(titles(&engine).await, ["Ideas", "Plan"]);
    }
    // It goes on as before.
    ok(&engine, "add_artboard", json!({ "path": "designs/a", "artboards": [{ "name": "Two" }] }))
        .await;
    let read = ok(&engine, "read_design", json!({ "path": "designs/a" })).await;
    assert_eq!(read["artboards"].as_array().unwrap().len(), 2);

    // It follows its files again.
    let file = dir.path().join("designs/a/canvas.json");
    let text = std::fs::read_to_string(&file).unwrap().replace("\"Plan\"", "\"Trip\"");
    std::fs::write(&file, text).unwrap();
    for _ in 0..100 {
        let read = ok(&engine, "read_design", json!({ "path": "designs/a" })).await;
        if read["title"] == "Trip" {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert_eq!(ok(&engine, "read_design", json!({ "path": "designs/a" })).await["title"], "Trip");

    // Nothing new takes the place of one that may be open somewhere.
    let (_, gone) = post(&engine, "delete", json!({ "path": "designs/a" })).await;
    let again = support::call(&engine, "open_design", json!({ "path": "designs/a" })).await;
    assert_eq!(again["isError"], true, "{again}");
    assert_eq!(post(&engine, "new", json!({ "title": "A" })).await.1["path"], "designs/a-2");
    let read = ok(&engine, "read_design", json!({ "path": "designs/a-2" })).await;
    assert_eq!(read["artboards"], json!([]));
    // The same for a board.
    let (_, board) = post(&engine, "delete", json!({ "path": "boards/b" })).await;
    let again = support::call(&engine, "open_board", json!({ "path": "boards/b" })).await;
    assert_eq!(again["isError"], true, "{again}");
    post(&engine, "put-back", json!({ "id": board["id"] })).await;
    // With something else in its place, both stay.
    std::fs::create_dir_all(dir.path().join("designs/a")).unwrap();
    std::fs::copy(dir.path().join("designs/a-2/canvas.json"), &file).unwrap();
    let (_, back) = post(&engine, "put-back", json!({ "id": gone["id"] })).await;
    assert_eq!(back["path"], "designs/trip");
    assert_eq!(titles(&engine).await, ["A", "A", "Ideas", "Trip"]);
    for id in ["", "..", "../designs", "1"] {
        assert_ne!(post(&engine, "put-back", json!({ "id": id })).await.0, 200);
    }
    assert_ne!(post(&engine, "delete", json!({ "path": "designs" })).await.0, 200);
}

#[tokio::test]
async fn what_else_is_in_the_folder_stays_there() {
    let (dir, engine) = project().await;
    ok(&engine, "open_board", json!({ "path": "work", "title": "Work" })).await;
    ok(&engine, "open_design", json!({ "path": "work/app", "title": "App" })).await;
    std::fs::write(dir.path().join("work/notes.md"), "Mine").unwrap();
    std::fs::write(dir.path().join("work/app/notes.md"), "Mine").unwrap();
    let (_, gone) = post(&engine, "delete", json!({ "path": "work" })).await;
    assert_eq!(titles(&engine).await, ["App"]);
    assert!(dir.path().join("work/notes.md").exists());
    let (_, back) = post(&engine, "put-back", json!({ "id": gone["id"] })).await;
    assert_eq!(back["path"], "work");
    assert_eq!(titles(&engine).await, ["App", "Work"]);

    // One that is damaged can go too.
    std::fs::write(dir.path().join("work/app/canvas.json"), "{").unwrap();
    let (status, gone) = post(&engine, "delete", json!({ "path": "work/app" })).await;
    assert_eq!((status, &gone["title"]), (200, &json!("work/app")));
    assert!(dir.path().join("work/app/notes.md").exists());
    let (_, back) = post(&engine, "put-back", json!({ "id": gone["id"] })).await;
    assert_eq!(back["path"], "work/app");
}

#[tokio::test]
async fn claude_is_asked_to_repair_what_cannot_be_opened_until_it_can() {
    let (dir, engine) = project().await;
    let put = |path: &str, text: &str| {
        let file = dir.path().join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    };
    let standing = async |query: &str| {
        let (status, _, body) =
            send(&engine, &format!("GET /api/design/standing?path={query}"), None).await;
        assert_eq!(status, 200, "{body}");
        serde_json::from_str::<Value>(&body).unwrap()
    };
    put("designs/torn/canvas.json", "{");
    put("designs/newer/canvas.json", r#"{"version":99,"title":"N"}"#);
    put("boards/torn/board.jsonl", "<<<<<<< ours\n");
    assert_eq!(standing("designs/none").await, json!({ "state": "missing" }));
    assert_eq!(standing("../out").await, json!({ "state": "missing" }));
    assert_eq!(standing("boards/torn/&board=true").await, json!({ "state": "missing" }));
    // The file to repair can be the code of an artboard.
    put(
        "designs/code/canvas.json",
        r#"{"version":1,"title":"C","artboards":[{"id":"a","name":"A","x":0,"y":0,"width":9,"height":9}]}"#,
    );
    std::fs::create_dir_all(dir.path().join("designs/code/artboards")).unwrap();
    std::fs::write(dir.path().join("designs/code/artboards/a.tsx"), [0xff, 0xfe]).unwrap();
    assert_eq!(standing("designs/code").await["state"], "broken");
    assert_eq!(post(&engine, "repair", json!({ "path": "designs/code" })).await.0, 200);
    let given = ok(&engine, "get_feedback", json!({})).await;
    assert_eq!(given["repairs"][0]["file"], "designs/code/artboards/a.tsx");
    std::fs::remove_dir_all(dir.path().join("designs/code")).unwrap();
    // A link to a board that is a design now leads to no board.
    assert_eq!(standing("designs/torn&board=true").await, json!({ "state": "missing" }));
    let torn = standing("designs/torn").await;
    assert_eq!(torn["why"], "Its file canvas.json is damaged.");
    assert_eq!((&torn["state"], &torn["asked"]), (&json!("broken"), &json!(false)));
    let board = standing("boards/torn&board=true").await;
    assert!(board["why"].as_str().unwrap().contains("git merge"), "{board}");

    // Nothing is said of repairs until someone asks.
    assert_eq!(ok(&engine, "get_feedback", json!({})).await.get("repairs"), None);
    let ask = async |path: &str| post(&engine, "repair", json!({ "path": path })).await;
    assert_eq!(ask("designs/newer").await.0, 409);
    assert_eq!(ask("designs/none").await.0, 409);
    assert_eq!(ask("designs/torn").await, (200, json!({})));
    assert_eq!(ask("boards/torn").await.0, 200);
    assert_eq!(standing("designs/torn").await["asked"], true);
    let one = |list: &[Value]| {
        list.iter().find(|one| one["path"] == "designs/torn").unwrap()["asked"].clone()
    };
    assert_eq!(one(&files(&engine).await), true);

    let wait = json!({ "path": "designs/torn", "timeout_sec": 1 });
    let given = ok(&engine, "await_requests", wait.clone()).await;
    assert_eq!(given["timed_out"], false);
    assert_eq!(given["repairs"][0]["file"], "designs/torn/canvas.json");
    let problem = given["repairs"][0]["problem"].as_str().unwrap();
    assert!(problem.starts_with("canvas.json is not valid"), "{problem}");
    assert_eq!(given["repairs"].as_array().unwrap().len(), 1, "the other is elsewhere");
    assert_eq!(ok(&engine, "await_requests", wait.clone()).await["timed_out"], true, "given once");
    ask("designs/torn").await;
    assert_eq!(ok(&engine, "await_requests", wait).await["timed_out"], false, "asked again");
    let all = ok(&engine, "get_feedback", json!({})).await;
    assert_eq!(all["repairs"].as_array().unwrap().len(), 2);

    put("designs/torn/canvas.json", r#"{"version":1,"title":"Whole","artboards":[]}"#);
    assert_eq!(standing("designs/torn").await, json!({ "state": "open" }));
    std::fs::remove_dir_all(dir.path().join("boards/torn")).unwrap();
    assert_eq!(ok(&engine, "get_feedback", json!({})).await.get("repairs"), None);
    // Broken once more, nobody has asked yet.
    put("boards/torn/board.jsonl", "{");
    assert_eq!(standing("boards/torn&board=true").await["asked"], false);
}
