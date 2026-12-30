//! A real engine with the design module, for the tests.
#![allow(dead_code)]

use std::path::Path;
use std::sync::Arc;

use canvas_engine::kits::KitSearch;
use canvas_engine::{Engine, EngineConfig, Fonts};
use design_canvas::DesignModule;
use design_canvas::bring::Bringer;
use design_canvas::kit::Kits;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

/// A kit with one component, as the starter kit has it once built.
const KIT: [(&str, &str); 7] = [
    (
        "kit.json",
        r#"{"canvasKit":1,"id":"starter","label":"Starter","version":"1.0.0","tokens":{"base":"base.json"},
        "fonts":[{"family":"A","file":"fonts/a.woff2","weight":400,"style":"normal"}],"components":
        {"import":"@kit","catalog":"components/catalog.json","module":"dist/kit.js","styles":"dist/kit.css"}}"#,
    ),
    (
        "components/catalog.json",
        r#"{"components":[{"name":"Text","props":{"size":{"type":"enum"}}}]}"#,
    ),
    ("base.json", r#"{"font":{"sans":{"$value":["A","serif"]}}}"#),
    ("dist/kit.js", "export const Text = 'p';"),
    ("dist/kit.css", "@font-face{font-family:A;src:url(../fonts/a.woff2)}"),
    ("dist/components.css", ".text{color:var(--color-text)}"),
    ("fonts/a.woff2", "font"),
];

/// The page of an export, with nothing but the places for a title and a design.
const COPY: &str = "<title>%TITLE%</title><script>%DATA%</script>";

/// Make a link at `to`. On Windows a link to a folder is of another kind, and making one takes an administrator
/// or developer mode.
pub fn link(from: impl AsRef<Path>, to: impl AsRef<Path>) {
    let (from, to) = (from.as_ref(), to.as_ref());
    #[cfg(unix)]
    std::os::unix::fs::symlink(from, to).unwrap();
    #[cfg(windows)]
    if to.parent().unwrap().join(from).is_dir() {
        std::os::windows::fs::symlink_dir(from, to).unwrap();
    } else {
        std::os::windows::fs::symlink_file(from, to).unwrap();
    }
}

/// Take a link away, and not what it leads to.
pub fn unlink(link: &Path) {
    #[cfg(unix)]
    let folder = false;
    // Asked of the link, since what it leads to can be gone.
    #[cfg(windows)]
    let folder = {
        use std::os::windows::fs::FileTypeExt;
        std::fs::symlink_metadata(link).unwrap().file_type().is_symlink_dir()
    };
    if folder { std::fs::remove_dir(link) } else { std::fs::remove_file(link) }.unwrap();
}

/// Write the kit into `folder`.
pub fn starter_kit(folder: &Path) {
    for (name, text) in KIT {
        let file = folder.join(name);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }
}

/// The kits of a project whose starter kit is in `.kit`.
pub fn kits(root: &Path) -> Kits {
    let search = KitSearch { root: Some(root.to_path_buf()), ..Default::default() };
    Kits { starter: Some(root.join(".kit")), search }
}

pub fn engine(root: &Path) -> Arc<Engine> {
    starter_kit(&root.join(".kit"));
    for (page, html) in [("frame", "<p>frame</p>"), ("copy", COPY), ("review", COPY)] {
        let web = root.join(".web").join(page);
        std::fs::create_dir_all(&web).unwrap();
        std::fs::write(web.join(format!("{page}.html")), html).unwrap();
    }
    let mut config = EngineConfig::from_env("design-canvas-test", "0.0.0", "test", 0);
    config.root = root.to_path_buf();
    config.state_dir = root.join(".design-canvas");
    config.web_dir = Some(root.join(".web"));
    let program = program();
    let reader = file_reader::Reader { program: program.clone(), ..Default::default() };
    let module = DesignModule::new(config.root.clone(), config.state_dir.clone(), kits(root))
        .with_page(config.web_dir.clone())
        // The test program can neither draw nor read files, so the engine's own does.
        .drawn_by(program)
        .reading_with(Bringer::new(reader));
    Engine::new(config, module.modules(), Fonts::new()).unwrap()
}

/// The engine's own program. CI builds the tests for Windows on Linux, so there it is somewhere else.
pub fn program() -> std::path::PathBuf {
    std::env::var_os("DESIGN_CANVAS_ENGINE")
        .unwrap_or_else(|| env!("CARGO_BIN_EXE_design-canvas-engine").into())
        .into()
}

pub async fn call(engine: &Arc<Engine>, name: &str, args: Value) -> Value {
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": { "name": name, "arguments": args } });
    canvas_engine::mcp::handle(engine, message).await.unwrap()["result"].clone()
}

pub async fn ok(engine: &Arc<Engine>, name: &str, args: Value) -> Value {
    let result = call(engine, name, args).await;
    assert_eq!(result["isError"], false, "{name}: {result}");
    result["structuredContent"].clone()
}

/// The status, the headers in lowercase and the body.
pub async fn send(
    engine: &Arc<Engine>,
    request: &str,
    body: Option<Value>,
) -> (u16, String, String) {
    let port = engine.addr().unwrap().port();
    let body = body.map(|b| b.to_string()).unwrap_or_default();
    let head = format!(
        "{request} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: http://127.0.0.1:{port}\r\nX-Canvas-Token: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        engine.token(),
        body.len(),
    );
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(head.as_bytes()).await.unwrap();
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer).await.unwrap();
    let answer = String::from_utf8_lossy(&answer).into_owned();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    (status, head.to_lowercase(), body.to_string())
}

/// Send a file, as the page does with one that was dropped on it.
pub async fn upload(engine: &Arc<Engine>, route: &str, file: &[u8]) -> (u16, Value) {
    let port = engine.addr().unwrap().port();
    let head = format!(
        "POST /api/design/{route} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: http://127.0.0.1:{port}\r\nX-Canvas-Token: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        engine.token(),
        file.len(),
    );
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(head.as_bytes()).await.unwrap();
    // One that is refused for its size is not read to its end.
    let _ = stream.write_all(file).await;
    let mut answer = Vec::new();
    let _ = stream.read_to_end(&mut answer).await;
    let answer = String::from_utf8_lossy(&answer).into_owned();
    let (head, body) = answer.split_once("\r\n\r\n").unwrap();
    let status = head.split(' ').nth(1).unwrap().parse().unwrap();
    (status, serde_json::from_str(body).unwrap_or(Value::String(body.into())))
}

pub async fn post(engine: &Arc<Engine>, route: &str, body: Value) -> (u16, Value) {
    let (status, _, body) = send(engine, &format!("POST /api/design/{route}"), Some(body)).await;
    (status, serde_json::from_str(&body).unwrap_or(Value::String(body)))
}

/// Make the design `d`, where Claude's changes are made at once.
pub fn direct_design(root: &Path) {
    std::fs::create_dir_all(root.join("d")).unwrap();
    let canvas = r#"{"version":1,"title":"D","mode":"direct","artboards":[]}"#;
    std::fs::write(root.join("d/canvas.json"), canvas).unwrap();
}
