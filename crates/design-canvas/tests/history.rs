//! The versions of a design in git: which there are, what each one touched, and reading them.

mod support;

use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use canvas_engine::Engine;
use serde_json::{Value, json};
use support::{call, ok, send};

const PIXEL: &str = r#"<svg xmlns="http://www.w3.org/2000/svg"/>"#;

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "user.name=Ada", "-c", "user.email=ada@studio.example"])
        .args(["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main"])
        .args(args)
        .current_dir(root)
        .output()
        .unwrap();
    assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap().trim().to_string()
}

fn write(root: &Path, name: &str, text: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, text).unwrap();
}

fn code(says: &str) -> String {
    format!("export default function Board() {{\n  return <h1>{says}</h1>;\n}}\n")
}

fn canvas(boards: &[(&str, f64)]) -> String {
    let boards: Vec<_> = boards
        .iter()
        .map(|(id, x)| json!({ "id": id, "name": id.to_uppercase(), "x": x, "y": 0, "width": 400, "height": 300 }))
        .collect();
    json!({ "version": 1, "title": "Approvals", "artboards": boards }).to_string()
}

fn commit(root: &Path, subject: &str) -> String {
    git(root, &["add", "-A", "."]);
    git(root, &["commit", "-q", "-m", subject]);
    git(root, &["rev-parse", "HEAD"])
}

/// A repository with the project in a folder of it, and a design with a few versions.
struct Made {
    dir: tempfile::TempDir,
    versions: Vec<String>,
}

fn made() -> Made {
    let dir = tempfile::tempdir().unwrap();
    git(dir.path(), &["init", "-q", "."]);
    let root = dir.path().join("app");
    write(&root, "old/canvas.json", &canvas(&[("list", 0.0)]));
    write(&root, "old/artboards/list.tsx", &code("One"));
    write(&root, ".gitignore", ".kit\n.web\n.design-canvas\n");
    let mut versions = vec![commit(&root, "Start the approvals")];
    write(&root, "old/artboards/list.tsx", &code("Two"));
    versions.push(commit(&root, "Say it better"));
    git(&root, &["mv", "old", "d"]);
    versions.push(commit(&root, "Move the design"));
    let shows = "export default function Board() {\n  return <img src=\"../assets/a.svg\" alt=\"\" />;\n}\n";
    write(&root, "d/canvas.json", &canvas(&[("list", 900.0), ("detail", 0.0)]));
    write(&root, "d/artboards/detail.tsx", shows);
    write(&root, "d/assets/a.svg", PIXEL);
    versions.push(commit(&root, "Add the detail"));
    write(&root, "d/assets/a.svg", &PIXEL.replace("svg\"/", "svg\" width=\"9\"/"));
    versions.push(commit(&root, "Draw it wider"));
    write(&root, "d/canvas.json", &canvas(&[("detail", 0.0)]));
    std::fs::remove_file(root.join("d/artboards/list.tsx")).unwrap();
    versions.push(commit(&root, "Drop the list"));
    write(&root, "notes.txt", "Nothing of the design");
    commit(&root, "Something else");
    Made { dir, versions }
}

async fn started(root: &Path) -> Arc<Engine> {
    let engine = support::engine(root);
    canvas_engine::hub::start(&engine).await.unwrap();
    engine
}

async fn get(engine: &Arc<Engine>, route: &str) -> (u16, Value) {
    let (status, _, body) = send(engine, &format!("GET /api/design/{route}"), None).await;
    (status, serde_json::from_str(&body).unwrap_or(Value::String(body)))
}

fn said(list: &Value) -> Vec<String> {
    let one =
        |t: &Value| format!("{} {}", t["id"].as_str().unwrap(), t["change"].as_str().unwrap());
    list.as_array().unwrap().iter().map(one).collect()
}

#[tokio::test]
async fn the_versions_say_what_each_commit_touched() {
    let Made { dir, versions } = made();
    let root = dir.path().join("app");
    let engine = started(&root).await;
    let before = git(&root, &["status", "--porcelain"]);
    let (status, found) = get(&engine, "history?design=d").await;
    assert_eq!(status, 200, "{found}");
    let list = found["versions"].as_array().unwrap();
    let ids: Vec<_> = list.iter().map(|v| v["id"].as_str().unwrap()).collect();
    assert_eq!(ids, versions.iter().rev().map(String::as_str).collect::<Vec<_>>());
    assert_eq!((&list[0]["subject"], &list[0]["author"]), (&json!("Drop the list"), &json!("Ada")));
    let touched: Vec<_> = list.iter().map(|v| said(&v["artboards"]).join(", ")).collect();
    assert_eq!(
        touched,
        ["list removed", "detail changed", "detail added", "", "list changed", "list added"]
    );
    assert_eq!((&found["more"], &found["shallow"]), (&json!(false), &json!(false)));
    assert_eq!(found["now"], json!([]));

    let (_, some) = get(&engine, "history?design=d&limit=2").await;
    assert_eq!((some["versions"].as_array().unwrap().len(), &some["more"]), (2, &json!(true)));

    // What is on the canvas and not committed.
    let detail = json!({ "path": "d", "artboard": "detail", "name": "Request", "mode": "direct" });
    ok(&engine, "update_artboard", detail).await;
    assert_eq!(said(&get(&engine, "history?design=d").await.1["now"]), ["detail changed"]);
    assert_eq!(before, "");
    assert_eq!(git(&root, &["status", "--porcelain"]), "M app/d/canvas.json");
}

#[tokio::test]
async fn a_version_is_read_whole_from_where_the_design_was_then() {
    let Made { dir, versions } = made();
    let engine = started(&dir.path().join("app")).await;
    let (status, first) = get(&engine, &format!("version?design=d&id={}", versions[0])).await;
    assert_eq!(status, 200, "{first}");
    assert_eq!(first["artboards"][0]["board"]["name"], "LIST");
    assert_eq!(first["artboards"][0]["source"], code("One"));
    let (_, kit) = get(&engine, &format!("kit?design=d&version={}", versions[0])).await;
    assert_eq!(kit["id"], "starter");

    // Code whose picture is gone by now still runs.
    let gone =
        "import a from \"../assets/gone.svg\";\nexport default () => <img src={a} alt=\"\" />;\n";
    let mut body = json!({ "design": "d", "artboard": "detail", "source": gone });
    assert_eq!(support::post(&engine, "compile", body.clone()).await.1["code"], "");
    body["version"] = json!(versions[3]);
    assert_ne!(support::post(&engine, "compile", body).await.1["code"], "");

    let asset = |id: &str, src: &str| format!("version/asset?design=d&id={id}&src={src}");
    let (status, _, svg) =
        send(&engine, &format!("GET /api/design/{}", asset(&versions[3], "assets/a.svg")), None)
            .await;
    assert_eq!((status, svg.as_str()), (200, PIXEL));
    for (id, src) in [
        (versions[0].as_str(), "assets/a.svg"),
        (versions[3].as_str(), "canvas.json"),
        (versions[3].as_str(), "assets/../canvas.json"),
        ("HEAD", "assets/a.svg"),
        ("--output=x", "assets/a.svg"),
    ] {
        assert_eq!(get(&engine, &asset(id, src)).await.0, 404, "{id} {src}");
    }
    for id in ["main", "HEAD~1", &versions[0][..12], &"0".repeat(40)] {
        assert_eq!(get(&engine, &format!("version?design=d&id={id}")).await.0, 404, "{id}");
    }
}

#[tokio::test]
async fn claude_reads_the_history_of_an_artboard_and_its_code_then() {
    let Made { dir, versions } = made();
    let engine = started(&dir.path().join("app")).await;
    let list = json!({ "path": "d", "artboard": "list" });
    let found = ok(&engine, "read_history", list.clone()).await;
    let subjects: Vec<_> =
        found["versions"].as_array().unwrap().iter().map(|v| &v["subject"]).collect();
    assert_eq!(subjects, ["Drop the list", "Say it better", "Start the approvals"]);
    let then = json!({ "path": "d", "artboard": "list", "version": versions[1] });
    assert_eq!(ok(&engine, "read_history", then).await["source"], code("Two"));
    let all = ok(&engine, "read_history", json!({ "path": "d", "version": versions[3] })).await;
    assert_eq!(all["artboards"].as_array().unwrap().len(), 2);
    let gone = json!({ "path": "d", "artboard": "list", "version": versions[5] });
    assert_eq!(call(&engine, "read_history", gone).await["isError"], true);
}

#[tokio::test]
async fn a_merge_shows_only_what_it_made_itself() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    git(root, &["init", "-q", "."]);
    write(root, ".gitignore", ".kit\n.web\n.design-canvas\n");
    write(root, "d/canvas.json", &canvas(&[("a", 0.0), ("b", 500.0)]));
    write(root, "d/artboards/a.tsx", &code("A"));
    write(root, "d/artboards/b.tsx", &code("B"));
    commit(root, "Start");
    git(root, &["checkout", "-q", "-b", "other"]);
    write(root, "d/artboards/a.tsx", &code("Theirs"));
    write(root, "d/artboards/b.tsx", &code("Theirs"));
    commit(root, "Theirs");
    git(root, &["checkout", "-q", "main"]);
    write(root, "d/artboards/a.tsx", &code("Ours"));
    commit(root, "Ours");
    git(root, &["merge", "-q", "--no-commit", "-X", "ours", "other"]);
    write(root, "d/artboards/a.tsx", &code("Both"));
    commit(root, "Bring them together");
    let found = get(&started(root).await, "history?design=d").await.1;
    let merge = &found["versions"][0];
    assert_eq!(merge["subject"], "Bring them together");
    assert_eq!(said(&merge["artboards"]), ["a changed"]);
}

#[tokio::test]
async fn a_project_without_history_says_why() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    write(root, "d/canvas.json", &canvas(&[("a", 0.0)]));
    write(root, "d/artboards/a.tsx", &code("A"));
    let engine = started(root).await;
    let (status, found) = get(&engine, "history?design=d").await;
    assert_eq!(status, 200);
    assert!(found["problem"].as_str().unwrap().contains("does not keep a history yet"), "{found}");
    git(root, &["init", "-q", "."]);
    let found = get(&engine, "history?design=d").await.1;
    assert_eq!((&found["versions"], &found["problem"]), (&json!([]), &Value::Null));
    assert_eq!(said(&found["now"]), ["a added"]);

    // A file nobody can read is told of, and the versions around it are still there.
    write(root, "d/canvas.json", "<<<<<<< ours");
    commit(root, "Break it");
    write(root, "d/canvas.json", &canvas(&[("a", 0.0)]));
    commit(root, "Mend it");
    let found = get(&engine, "history?design=d").await.1;
    assert_eq!(found["versions"].as_array().unwrap().len(), 2);
    assert!(found["versions"][1]["problem"].is_string(), "{found}");
}

#[tokio::test]
async fn an_artboard_comes_back_from_a_version_with_its_files() {
    let Made { dir, versions } = made();
    let root = dir.path().join("app");
    std::fs::remove_file(root.join("d/assets/a.svg")).unwrap();
    let engine = started(&root).await;
    let back = |board: &str, at: usize| json!({ "path": "d", "version": versions[at], "artboards": [board], "reason": "It read better." });
    // One that is there now waits for the person.
    ok(&engine, "set_review_state", json!({ "path": "d", "state": "in-review" })).await;
    let out = ok(&engine, "bring_back", back("detail", 3)).await;
    assert_eq!(out["version"], versions[3]);
    assert_eq!(std::fs::read_to_string(root.join("d/assets/a.svg")).unwrap(), PIXEL);
    let out = ok(&engine, "bring_back", back("list", 1)).await;
    assert!(out["added"][0]["suggestion"].is_string(), "{out}");
    let args = json!({ "path": "d", "suggestion": out["added"][0]["suggestion"], "accept": true });
    ok(&engine, "resolve_suggestion", args).await;
    assert_eq!(std::fs::read_to_string(root.join("d/artboards/list.tsx")).unwrap(), code("Two"));

    let way = json!({ "design": "d", "version": versions[4], "artboards": ["detail"] });
    let (status, way) = support::post(&engine, "make-way", way).await;
    assert_eq!((status, &way["files_changed"]), (200, &json!(["assets/a.svg"])), "{way}");
    for wrong in [
        json!({ "path": "d", "version": versions[3] }),
        json!({ "path": "d", "artboards": ["list"] }),
        json!({ "path": "d", "version": versions[0], "artboards": ["detail"] }),
    ] {
        assert_eq!(call(&engine, "bring_back", wrong.clone()).await["isError"], true, "{wrong}");
    }
}

/// A copy of the project in `app`, made with these options.
fn copy(made: &Made, options: &[&str]) -> tempfile::TempDir {
    let to = tempfile::tempdir().unwrap();
    let from = format!("file://{}", made.dir.path().display());
    git(made.dir.path(), &["config", "uploadpack.allowFilter", "true"]);
    let mut args = vec!["clone", "-q"];
    args.extend(options);
    args.extend([from.as_str(), "."]);
    git(to.path(), &args);
    to
}

#[tokio::test]
async fn a_copy_with_only_the_newest_commits_says_where_it_begins() {
    let made = made();
    let to = copy(&made, &["--depth", "1"]);
    let engine = started(&to.path().join("app")).await;
    let found = get(&engine, "history?design=d").await.1;
    assert_eq!(found["shallow"], true);
    let [only] = &found["versions"].as_array().unwrap()[..] else { panic!("{found}") };
    assert_eq!((&only["oldest_here"], &only["artboards"]), (&json!(true), &json!([])));
    assert_eq!(found["now"], json!([]));
    assert_eq!(
        get(&engine, &format!("version?design=d&id={}", only["id"].as_str().unwrap())).await.0,
        200
    );
}

#[tokio::test]
async fn a_copy_without_old_files_lists_the_versions_and_fetches_nothing() {
    let made = made();
    let to = copy(&made, &["--filter=blob:none"]);
    let engine = started(&to.path().join("app")).await;
    let (status, found) = get(&engine, "history?design=d").await;
    assert_eq!(status, 200, "{found}");
    let list = found["versions"].as_array().unwrap();
    assert_eq!(list.len(), 6);
    assert_eq!(list[0]["problem"], Value::Null, "{found}");
    assert!(list[5]["problem"].as_str().unwrap().contains("not in this copy"), "{found}");
    let old = format!("version?design=d&id={}", made.versions[0]);
    let (status, why) = get(&engine, &old).await;
    assert!(
        status == 404 && why["message"].as_str().unwrap().contains("not in this copy"),
        "{why}"
    );
}

#[tokio::test]
async fn a_picture_counts_before_it_is_committed_too() {
    let Made { dir, versions } = made();
    let root = dir.path().join("app");
    // Neither the person's own settings nor the folder the project is in change what is read.
    git(&root, &["config", "diff.relative", "true"]);
    write(&root, "d/assets/a.svg", PIXEL);
    let engine = started(&root).await;
    let found = get(&engine, "history?design=d").await.1;
    assert_eq!(said(&found["now"]), ["detail changed"]);
    assert_eq!(said(&found["versions"][1]["artboards"]), ["detail changed"]);
    let then = |at: usize| format!("version?design=d&id={}", versions[at]);
    let files = |v: Value| v["files"]["detail"].as_str().unwrap().to_string();
    assert_eq!(files(found), files(get(&engine, &then(3)).await.1));
    assert_ne!(files(get(&engine, &then(4)).await.1), files(get(&engine, &then(3)).await.1));
}

#[tokio::test]
async fn a_picture_kept_outside_git_is_known_by_its_content() {
    let Made { dir, .. } = made();
    let root = dir.path().join("app");
    let sum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"; // "hello"
    let note = format!("version https://git-lfs.github.com/spec/v1\noid sha256:{sum}\nsize 5\n");
    write(&root, "d/assets/a.svg", &note);
    let id = commit(&root, "Keep the picture elsewhere");
    write(&root, "d/assets/a.svg", "hello");
    let engine = started(&root).await;
    assert_eq!(get(&engine, "history?design=d").await.1["now"], json!([]));
    let way = json!({ "design": "d", "version": id, "artboards": ["detail"] });
    let ways = || support::post(&engine, "make-way", way.clone());
    let out = ways().await.1;
    assert_eq!((&out["files_changed"], &out["files_missing"]), (&json!([]), &json!([])));
    write(&root, "d/assets/a.svg", "other");
    assert_eq!(ways().await.1["files_changed"], json!(["assets/a.svg"]));
    std::fs::remove_file(root.join("d/assets/a.svg")).unwrap();
    assert_eq!(ways().await.1["files_missing"], json!(["assets/a.svg"]));
}

#[tokio::test]
async fn a_commit_that_took_the_design_away_says_so() {
    let Made { dir, .. } = made();
    let root = dir.path().join("app");
    git(&root, &["rm", "-rq", "d"]);
    commit(&root, "Drop the design");
    git(&root, &["checkout", "-q", "HEAD~1", "--", "d"]);
    commit(&root, "Bring it back");
    let found = get(&started(&root).await, "history?design=d").await.1;
    let subjects: Vec<_> =
        found["versions"].as_array().unwrap()[..2].iter().map(|v| &v["subject"]).collect();
    assert_eq!(subjects, ["Bring it back", "Drop the design"]);
    assert_eq!(found["versions"][1]["problem"], "It took the design away.");
}

#[tokio::test]
async fn a_version_shows_without_an_old_picture_that_is_not_here() {
    let Made { dir, versions } = made();
    let root = dir.path().join("app");
    // As in a copy whose old files were left out: all but the first picture is here.
    let hash = git(&root, &["rev-parse", &format!("{}:app/d/assets/a.svg", versions[3])]);
    let head = git(&root, &["rev-parse", "HEAD:app/d/assets/a.svg"]);
    assert_ne!(hash, head);
    let old = dir.path().join(format!(".git/objects/{}/{}", &hash[..2], &hash[2..]));
    // Git writes it read-only, and Windows can keep such a file. Under another name it is as good as gone.
    std::fs::rename(&old, old.with_extension("away")).unwrap();
    git(&root, &["config", "remote.origin.url", "file:///nowhere"]);
    git(&root, &["config", "remote.origin.promisor", "true"]);
    let engine = started(&root).await;
    let list = get(&engine, "history?design=d").await.1;
    assert!(list["versions"].as_array().unwrap().iter().all(|v| v["problem"].is_null()), "{list}");
    let (status, then) = get(&engine, &format!("version?design=d&id={}", versions[3])).await;
    assert_eq!(status, 200, "{then}");
    let way = json!({ "design": "d", "version": versions[3], "artboards": ["detail"] });
    std::fs::remove_file(root.join("d/assets/a.svg")).unwrap();
    let out = support::post(&engine, "make-way", way).await.1;
    assert_eq!(out["files_missing"], json!(["assets/a.svg"]), "{out}");
}

#[tokio::test]
async fn a_version_that_cannot_be_read_says_only_what_is_known() {
    let Made { dir, .. } = made();
    let root = dir.path().join("app");
    let good = std::fs::read_to_string(root.join("d/canvas.json")).unwrap();
    write(&root, "d/canvas.json", &format!("<<<<<<< HEAD\n{good}"));
    write(&root, "d/artboards/list.tsx", &code("Broken"));
    commit(&root, "Break it");
    write(&root, "d/canvas.json", &good);
    let engine = started(&root).await;
    let found = get(&engine, "history?design=d").await.1;
    assert_eq!((&found["unknown"], &found["now"]), (&json!(true), &json!([])), "{found}");
    let broken = &found["versions"][0];
    assert_eq!(said(&broken["artboards"]), ["list changed"]);
    assert_eq!(broken["unsure"], true);
    let about = json!({ "path": "d", "artboard": "detail" });
    assert_eq!(ok(&engine, "read_history", about).await["versions"][0]["subject"], "Break it");
    assert!(broken["problem"].as_str().unwrap().contains("canvas.json"));
    commit(&root, "Mend it");
    let found = get(&engine, "history?design=d").await.1;
    assert_eq!((&found["unknown"], &found["now"]), (&Value::Null, &json!([])), "{found}");
}

#[tokio::test]
async fn how_lines_end_is_not_a_change() {
    let Made { dir, .. } = made();
    let root = dir.path().join("app");
    write(&root, ".gitattributes", "* text=auto\n");
    write(&root, "d/assets/a.svg", "<svg>\r\n</svg>\r\n");
    let id = commit(&root, "Keep plain lines");
    let engine = started(&root).await;
    assert_eq!(get(&engine, "history?design=d").await.1["now"], json!([]));
    let way = json!({ "design": "d", "version": id, "artboards": ["detail"] });
    assert_eq!(support::post(&engine, "make-way", way).await.1["files_changed"], json!([]));
}

#[tokio::test]
async fn a_picture_kept_outside_git_shows_from_disk_while_it_is_the_same() {
    let Made { dir, .. } = made();
    let root = dir.path().join("app");
    let sum = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"; // "hello"
    let note = format!("version https://git-lfs.github.com/spec/v1\noid sha256:{sum}\nsize 5\n");
    write(&root, "d/assets/a.svg", &note);
    let id = commit(&root, "Keep the picture elsewhere");
    let engine = started(&root).await;
    // Only the note is here, as in a copy made without the pictures.
    assert_eq!(get(&engine, "history?design=d").await.1["now"], json!([]));
    let file = format!("version/asset?design=d&id={id}&src=assets/a.svg");
    let way = json!({ "design": "d", "version": id, "artboards": ["detail"] });
    let way = support::post(&engine, "make-way", way).await.1;
    assert_eq!(way["files_missing"], json!(["assets/a.svg"]));
    let status = async || get(&engine, &file).await.0;
    assert_eq!(status().await, 404);
    write(&root, "d/assets/a.svg", "hello");
    assert_eq!(status().await, 200);
    write(&root, "d/assets/a.svg", "other");
    assert_eq!(status().await, 404);
}

fn board(notes: &[(&str, &str)], src: Option<&str>) -> String {
    let mut lines = vec![json!({ "type": "board", "version": 1, "title": "Plan" })];
    lines.extend(notes.iter().map(|(id, text)| {
        json!({ "type": "note", "id": id, "x": 0, "y": 0, "width": 200, "height": 200, "text": text })
    }));
    lines.extend(src.map(|src| {
        json!({ "type": "image", "id": "pic", "x": 300, "y": 0, "width": 40, "height": 40, "src": src, "text": "A dot" })
    }));
    lines.iter().map(|line| format!("{line}\n")).collect()
}

#[tokio::test]
async fn a_board_has_versions_with_a_picture_and_comes_back() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    git(&root, &["init", "-q", "."]);
    write(&root, ".gitignore", ".kit\n.web\n.design-canvas\n");
    write(&root, "b/board.jsonl", &board(&[("one", "Tea"), ("two", "Cake")], Some("assets/a.svg")));
    write(&root, "b/assets/a.svg", PIXEL);
    let first = commit(&root, "Start the plan");
    std::fs::remove_file(root.join("b/assets/a.svg")).unwrap();
    write(&root, "b/board.jsonl", &board(&[("one", "Coffee"), ("three", "Plates")], None));
    commit(&root, "Change our minds");
    git(&root, &["mv", "b", "plan"]);
    commit(&root, "Move it");
    let engine = started(&root).await;

    let (status, found) = get(&engine, "board/history?board=plan").await;
    assert_eq!(status, 200, "{found}");
    let list = found["versions"].as_array().unwrap();
    let about = |v: &Value| {
        let n = |key: &str| v["counts"][key].as_u64().unwrap();
        (v["subject"].as_str().unwrap().to_string(), n("added"), n("changed"), n("removed"))
    };
    assert_eq!(
        list.iter().map(about).collect::<Vec<_>>(),
        [
            ("Move it".to_string(), 0, 0, 0),
            ("Change our minds".to_string(), 1, 1, 2),
            ("Start the plan".to_string(), 3, 0, 0)
        ]
    );
    assert_eq!(
        found["now"],
        json!({ "added": 0, "changed": 0, "removed": 0, "renamed": false, "kit": false })
    );

    let (status, head, _) =
        send(&engine, &format!("GET /api/design/board/picture?board=plan&version={first}"), None)
            .await;
    assert!(status == 200 && head.contains("image/png"), "{head}");
    let (status, _, _) =
        send(&engine, "GET /api/design/board/picture?board=plan&large=true", None).await;
    assert_eq!(status, 200);

    let body = json!({ "board": "plan", "version": first });
    let (status, then) = support::post(&engine, "board/bring-back", body).await;
    assert_eq!(status, 200, "{then}");
    let ids: Vec<_> = then["items"].as_array().unwrap().iter().map(|i| &i["id"]).collect();
    assert_eq!(ids, ["one", "pic", "two"]);
    assert_eq!((&then["files_changed"], &then["files_missing"]), (&json!([]), &json!([])));
    assert_eq!(std::fs::read_to_string(root.join("plan/assets/a.svg")).unwrap(), PIXEL);

    let body = json!({ "board": "plan", "version": "0".repeat(40) });
    let (status, why) = support::post(&engine, "board/bring-back", body).await;
    assert_eq!(status, 404);
    assert!(why["message"].as_str().unwrap().contains("of this board"), "{why}");
}

#[tokio::test]
async fn a_merge_of_a_board_counts_only_what_it_did_and_says_what_is_missing() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    git(&root, &["init", "-q", "."]);
    write(&root, ".gitignore", ".kit\n.web\n.design-canvas\nassets\n");
    let file = "b/board.jsonl";
    write(&root, file, &board(&[("a", "Tea"), ("m", "Cake"), ("z", "Plates")], None));
    commit(&root, "Start");
    git(&root, &["checkout", "-q", "-b", "side"]);
    write(&root, file, &board(&[("a", "Coffee"), ("m", "Cake"), ("z", "Plates")], None));
    commit(&root, "Coffee");
    git(&root, &["checkout", "-q", "main"]);
    write(&root, file, &board(&[("a", "Tea"), ("m", "Cake"), ("z", "Cups")], None));
    commit(&root, "Cups");
    git(&root, &["merge", "-q", "--no-commit", "--no-ff", "-s", "ours", "side"]);
    let merged = board(&[("a", "Coffee"), ("m", "Cake"), ("new", "Forks"), ("z", "Cups")], None);
    write(&root, file, &merged);
    commit(&root, "Both");
    // Its picture is not in git, and gone.
    write(&root, file, &board(&[("a", "Coffee")], Some("assets/a.svg")).replace("Plan", "Party"));
    let last = commit(&root, "Show it");
    let engine = started(&root).await;
    let (_, found) = get(&engine, "board/history?board=b").await;
    let of = |subject: &str| {
        let list = found["versions"].as_array().unwrap();
        list.iter().find(|v| v["subject"] == subject).unwrap()["counts"].clone()
    };
    assert_eq!((of("Both")["added"].as_u64(), of("Both")["changed"].as_u64()), (Some(1), Some(0)));
    assert_eq!(of("Show it")["renamed"], json!(true));
    let body = json!({ "board": "b", "version": last });
    let (_, then) = support::post(&engine, "board/bring-back", body).await;
    assert_eq!(then["files_missing"], json!(["assets/a.svg"]));
    assert_eq!(then["title"], json!("Party"));
}

#[tokio::test]
async fn a_comment_changes_no_artboard_and_a_link_does() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    git(&root, &["init", "-q", "."]);
    write(&root, ".gitignore", ".kit\n.web\n.design-canvas\n");
    write(&root, "d/canvas.json", &canvas(&[("list", 0.0), ("detail", 900.0)]));
    for id in ["list", "detail"] {
        write(&root, &format!("d/artboards/{id}.tsx"), &code("One"));
    }
    commit(&root, "Start");
    // What a comment writes into the code.
    let pinned = code("One").replace("<h1>", "<h1 data-dc-id=\"title\">");
    write(&root, "d/artboards/list.tsx", &pinned);
    let engine = started(&root).await;
    let now = |found: &(u16, Value)| said(&found.1["now"]);
    assert_eq!(now(&get(&engine, "history?design=d").await), Vec::<String>::new());
    commit(&root, "Say something");
    let mut design: Value =
        serde_json::from_str(&canvas(&[("list", 0.0), ("detail", 900.0)])).unwrap();
    design["flows"] =
        json!([{ "id": "f", "from": { "artboard": "list", "element": "title" }, "to": "detail" }]);
    write(&root, "d/canvas.json", &design.to_string());
    commit(&root, "Link it");
    write(&root, "d/artboards/list.tsx", &pinned.replace("One", "Two"));
    commit(&root, "Say it better");
    let engine = started(&root).await;
    let (_, found) = get(&engine, "history?design=d").await;
    let touched: Vec<_> = found["versions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| said(&v["artboards"]).join(", "))
        .collect();
    assert_eq!(touched, ["list changed", "list changed", "", "list added, detail added"]);
}
