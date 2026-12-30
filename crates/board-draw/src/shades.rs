//! The colours of a board in each theme. Only words with nothing behind them
//! differ. `look.json` has them, and a test of the page holds it to the
//! page's own.

use std::collections::BTreeMap;
use std::sync::LazyLock;

use design_model::{Item, ItemKind};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct Shade {
    /// A note or a shape.
    pub fill: String,
    /// Around it, and an arrow or a stroke of that colour.
    pub edge: String,
    /// The words on it.
    pub ink: String,
    /// Behind a section.
    pub wash: String,
    /// Words of that colour with nothing of their own behind them.
    pub words: String,
}

/// What a board is drawn with in one theme.
#[derive(Debug, Deserialize)]
pub struct Look {
    pub paper: String,
    pub ink: String,
    pub muted: String,
    /// An arrow of no colour.
    pub line: String,
    shades: BTreeMap<String, Shade>,
}

#[derive(Deserialize)]
struct Themes {
    light: Look,
    dark: Look,
}

static THEMES: LazyLock<Themes> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../look.json")).expect("the tests read the colours")
});

impl Look {
    pub fn new(dark: bool) -> &'static Self {
        if dark { &THEMES.dark } else { &THEMES.light }
    }

    /// The shade of an item: of its colour, or of the one its kind has when it names none.
    pub fn of(&self, item: &Item) -> &Shade {
        let usual = if item.kind == ItemKind::Note { "yellow" } else { "white" };
        let named = self.shades.get(item.color.as_deref().unwrap_or(usual));
        named.unwrap_or(self.white())
    }

    pub fn white(&self) -> &Shade {
        &self.shades["white"]
    }

    /// The shade of an item that has a colour of its own.
    pub fn own(&self, item: &Item) -> Option<&Shade> {
        self.shades.get(item.color.as_deref()?).filter(|_| item.color.as_deref() != Some("white"))
    }
}
