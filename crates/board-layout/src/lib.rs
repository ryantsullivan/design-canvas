//! Arranges the items of a board. Each function here moves the items it is given, and makes room for
//! them: what is to the right of or below them moves along, sections grow with what is in them, and
//! what sits on an item, such as a sticker, goes where the item goes. Nothing else changes.
//!
//! Pure Rust with no I/O, and the same board always gives the same result.

mod graph;
mod groups;
mod letters;
mod room;
mod text;
mod timeline;

use design_model::Rect;

pub use graph::{Direction, flow, tree};
pub use groups::{Group, Grouped, grid, themes};
pub use letters::{LETTERS, lines_in};
pub use room::{
    grow_quietly, move_into, move_to, pack, place_at, place_new, place_quietly, refit, slip_into,
};
pub use text::{cut_at, fit_text, line_of, lines, stays_small, widen_text, widest, words_height};
pub use timeline::{MADE, Scale, Timeline, timeline};

/// The space between items that belong together.
pub const GAP: f64 = 40.0;
/// The space between groups of items, and between new items and what is there.
pub const WIDE_GAP: f64 = 80.0;
/// The space inside a section's edge.
pub const PAD: f64 = 40.0;
/// The space for a section's title, above the space inside its edge.
pub const TITLE: f64 = 40.0;

/// Why items could not be arranged, as a sentence for Claude.
#[derive(Clone, Debug, PartialEq, thiserror::Error)]
pub enum LayoutError {
    #[error("There is nothing to arrange.")]
    Nothing,
    #[error("There is no item `{0}` on this board.")]
    NoItem(String),
    #[error("These items are not a tree: {0}. Use the `flow` layout for them.")]
    NotATree(&'static str),
    #[error("None of these items has a `date`, so there is no timeline to lay them out on.")]
    NoDates,
    #[error(
        "The dates run from {0} to {1}, which is too long for one timeline. Check them, or leave some items out."
    )]
    TooLong(String, String),
    #[error("`{0}` is in two groups. An item can be in one.")]
    Twice(String),
    #[error("The layout could not be worked out: {0}")]
    Failed(String),
}

/// The section around `inside`, with room for its title.
fn section_around(inside: Rect) -> Rect {
    let Rect { x, y, width, height } = inside.grown(PAD);
    Rect::new(x, y - TITLE, width, height + TITLE)
}
