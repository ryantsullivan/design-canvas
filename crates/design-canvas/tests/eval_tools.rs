//! The eval suite answers for the engine from a copy of its tool list, and the skills may name only
//! tools on that copy. This keeps the copy the same as what the engine lists, so a skill cannot offer
//! what the engine does not have. After changing a tool, run
//! `UPDATE_EVAL_TOOLS=1 cargo test -p design-canvas --test eval_tools` and commit the file.

mod support;

use std::path::Path;

use serde_json::{Value, json};
use support::engine;

#[tokio::test]
async fn the_evals_have_the_tools_the_engine_lists() {
    let dir = tempfile::tempdir().unwrap();
    let engine = engine(dir.path());
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
    let answer = canvas_engine::mcp::handle(&engine, message).await.unwrap();
    let real = json!({ "tools": answer["result"]["tools"] });
    assert!(real["tools"].as_array().is_some_and(|t| !t.is_empty()));

    let file = Path::new(&std::env::var_os("CARGO_MANIFEST_DIR").unwrap())
        .join("../../evals/mocks/engine/_tools.json");
    if std::env::var_os("UPDATE_EVAL_TOOLS").is_some() {
        std::fs::write(&file, serde_json::to_string_pretty(&real).unwrap() + "\n").unwrap();
    }
    let copy: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert!(
        copy == real,
        "evals/mocks/engine/_tools.json is out of date; see the top of this test"
    );
}
