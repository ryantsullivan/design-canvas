//! The names that each canvas has for its kinds today, for files from before.

use crate::charts::Kind::{self, *};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Canvas {
    Sheet,
    Deck,
    Doc,
}

/// What an old name is now: a kind, and the stacking that was part of its name.
pub const OLD_KINDS: &[(Canvas, &str, Kind, Option<&str>)] = &[
    (Canvas::Sheet, "column", Column, None),
    (Canvas::Sheet, "column-stacked", Column, Some("stacked")),
    (Canvas::Sheet, "column-stacked-100", Column, Some("share")),
    (Canvas::Sheet, "bar", Bar, None),
    (Canvas::Sheet, "bar-stacked", Bar, Some("stacked")),
    (Canvas::Sheet, "bar-stacked-100", Bar, Some("share")),
    (Canvas::Sheet, "line", Line, None),
    (Canvas::Sheet, "area", Area, None),
    (Canvas::Sheet, "area-stacked", Area, Some("stacked")),
    (Canvas::Sheet, "combo", Combo, None),
    (Canvas::Sheet, "scatter", Scatter, None),
    (Canvas::Sheet, "pie", Pie, None),
    (Canvas::Sheet, "doughnut", Doughnut, None),
    (Canvas::Sheet, "waterfall", Waterfall, None),
    (Canvas::Deck, "column", Column, None),
    (Canvas::Deck, "bar", Bar, None),
    (Canvas::Deck, "stackedColumn", Column, Some("stacked")),
    (Canvas::Deck, "stackedBar", Bar, Some("stacked")),
    (Canvas::Deck, "percentColumn", Column, Some("share")),
    (Canvas::Deck, "percentBar", Bar, Some("share")),
    (Canvas::Deck, "line", Line, None),
    (Canvas::Deck, "area", Area, None),
    (Canvas::Deck, "combo", Combo, None),
    (Canvas::Deck, "scatter", Scatter, None),
    (Canvas::Deck, "bubble", Bubble, None),
    (Canvas::Deck, "pie", Pie, None),
    (Canvas::Deck, "doughnut", Doughnut, None),
    (Canvas::Deck, "waterfall", Waterfall, None),
    (Canvas::Deck, "funnel", Funnel, None),
    // Documents choose columns or bars by the length of the names, unless `orientation` says which.
    (Canvas::Doc, "bar", Column, None),
    (Canvas::Doc, "stacked-bar", Column, Some("stacked")),
    (Canvas::Doc, "line", Line, None),
    (Canvas::Doc, "area", Area, None),
    (Canvas::Doc, "scatter", Scatter, None),
    (Canvas::Doc, "pie", Pie, None),
];

/// The kind and the stacking of an old name.
pub fn from_old_kind(canvas: Canvas, name: &str) -> Option<(Kind, Option<&'static str>)> {
    let mut all = OLD_KINDS.iter();
    all.find(|(of, old, ..)| *of == canvas && *old == name)
        .map(|(_, _, kind, stack)| (*kind, *stack))
}
