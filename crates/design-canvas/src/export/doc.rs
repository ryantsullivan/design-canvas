//! An artboard in a doc of doc-canvas: a picture beside the doc, and a link to the artboard.

use board_convert::address;
use design_model::{Artboard, artboard_file};
use serde_json::{Value, json};

/// Where the files of the doc at `to` are, beside it, as doc-canvas has them.
pub(super) fn assets(to: &str) -> String {
    format!("{}.canvas/assets", to.strip_suffix(".md").unwrap_or(to))
}

/// What the picture of an artboard is called. Designs in other folders can go into the same doc.
pub(super) fn file(path: &str, artboard: &str, dark: bool) -> String {
    let theme = if dark { ".dark" } else { "" };
    format!("{}.{artboard}{theme}.png", path.replace('/', "."))
}

/// What to put in the doc at `to` for an artboard of the design in `path`, whose file is `file`.
pub(super) fn block(to: &str, path: &str, board: &Artboard, file: &str) -> Value {
    let (folder, doc) = to.rsplit_once('/').unwrap_or(("", to));
    let src = address(&format!("{}/{file}", assets(doc)));
    let up = "../".repeat(folder.split('/').filter(|part| !part.is_empty()).count());
    let source = address(&format!("{up}{path}/{}", artboard_file(&board.id)));
    let name: String = board.name.chars().filter(|c| !r#"[]"\*_`<>{}"#.contains(*c)).collect();
    let markdown = format!("![{name}]({src})\n\nDesign: [{name}]({source})");
    json!({ "artboard": board.id, "markdown": markdown })
}
