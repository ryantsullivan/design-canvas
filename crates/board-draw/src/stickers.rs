//! The stickers the page offers, as shapes, so that they look the same on every computer and in every
//! picture. Each fills a square of 24. The page reads the same file.

use std::collections::BTreeMap;
use std::sync::LazyLock;

#[derive(serde::Deserialize)]
struct Sticker {
    name: String,
    shapes: String,
}

static STICKERS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
    let all: Vec<Sticker> =
        serde_json::from_str(include_str!("../stickers.json")).expect("the stickers are JSON");
    all.into_iter().map(|s| (s.name, s.shapes)).collect()
});

pub(crate) fn sticker(name: &str) -> Option<&'static str> {
    STICKERS.get(name).map(String::as_str)
}
