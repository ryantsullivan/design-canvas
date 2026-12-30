//! A board as something else: what it says, part by part in the order somebody reads it, and that as
//! a doc for doc-canvas, as slides for deck-canvas or as wireframes. Nothing here reads or writes.

mod deck;
mod doc;
mod outline;
mod wireframes;

pub use deck::{Picture, Slide, pictured, slides, tells};
pub use doc::{Around, address, doc};
pub use outline::{Outline, Part, Steps};
pub use wireframes::{Link, Screen, Screens, Wireframes, wireframes};

/// A board with these items, for the tests.
#[cfg(test)]
fn made_up(items: &str) -> design_model::Board {
    let head = r#"{"type":"board","version":1,"title":"Refunds"}"#;
    design_model::Board::read(format!("{head}\n{}", items.trim()).as_bytes()).unwrap()
}
