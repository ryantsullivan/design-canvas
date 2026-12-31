//! What a board looks like, worked out with no page open. The canvas page draws boards itself, in
//! `canvas/src/board/`, and this follows it: `route.rs` is its `route.ts`,
//! `label.rs` its `label.ts`, `shapes.rs` its `shapes.ts`,
//! `letters.rs` its `letters.ts` and `html.rs` its `paint.ts`. A test on each side holds the two to the same
//! lines, colours and sizes of words.

mod html;
mod label;
mod letters;
mod route;
mod shades;
mod shapes;
mod stickers;

pub use html::{Drawn, day, draw, foot, within};
pub use label::Spot;
pub use route::{Line, Point, lines};
pub use shades::{Look, Shade};
