//! The files of a design: `canvas.json`, which places artboards on the canvas, and one TSX file per
//! artboard, with comments and suggestions in files of their own beside them. `docs/FORMAT.md` is the
//! contract. A board is a whiteboard of its own, in a `board.jsonl`. Pure Rust with no I/O or async, so it also builds to WebAssembly.
//!
//! Reading is strict about what would lose work (a newer version, ids that repeat or cannot name a
//! file) and lenient about the rest: fields and values this version does not know are kept as they
//! are, and [`Manifest::problems`] says what is wrong in plain sentences.

mod board;
mod comments;
mod days;
mod manifest;
mod place;
mod review;
mod suggestions;

pub use board::*;
pub use comments::*;
pub use days::*;
pub use manifest::*;
pub use place::*;
pub use review::*;
pub use suggestions::*;
