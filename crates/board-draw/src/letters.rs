//! How large the words of a sticky note are, as in the page's `letters.ts`: as large as there is room
//! for. Both go by the widths in `letters.json` of `board-layout`, which the page's own test writes.

use board_layout::{LETTERS, line_of, lines_in};
use design_model::{Item, ItemKind, Rect};

/// The size and the height of a line that words on a board have when nothing else is said.
pub(crate) const SIZE: f64 = 16.0;
pub(crate) const LINE: f64 = 24.0;

/// The size of the words `text` of an item that covers `b` and has `room` for them.
pub(crate) fn size_of(item: &Item, text: &str, b: &Rect, (wide, high): (f64, f64)) -> f64 {
    if let Some(size) = item.words_size() {
        return size;
    }
    if item.kind != ItemKind::Note || text.trim().is_empty() {
        return SIZE;
    }
    let side = b.width.min(b.height);
    let bold = item.is_bold() || !item.bold_in().is_empty();
    let fits = |size: &&f64| {
        let size = **size;
        // A note that was made as large as its words need at the usual size keeps that.
        let fills = if size == SIZE { 1000.0 } else { LETTERS.fills };
        let fills = if bold { fills / LETTERS.bold } else { fills };
        let lines = lines_in(text, wide * fills / size, size <= SIZE);
        (size <= SIZE || size * LETTERS.share <= side)
            && lines.is_some_and(|lines| lines as f64 * line_of(size) <= high)
    };
    LETTERS.sizes.iter().take_while(fits).last().or(LETTERS.sizes.first()).copied().unwrap_or(SIZE)
}

#[cfg(test)]
mod tests {
    use design_model::Board;
    use serde_json::Value;

    use crate::html::free;
    use crate::route::area;

    /// `sizes.json` has made-up notes with the size the page gives their words:
    /// `canvas/test/board-draw.test.ts` writes and checks it.
    #[test]
    fn words_are_as_large_as_on_the_page() {
        let known: Vec<(Value, f64)> =
            serde_json::from_str(include_str!("../tests/sizes.json")).unwrap();
        for (item, size) in &known {
            let file = format!("{{\"type\":\"board\",\"version\":1,\"title\":\"\"}}\n{item}\n");
            let board = Board::read(file.as_bytes()).unwrap();
            let item = board.items.values().next().unwrap();
            let b = area(item).unwrap();
            let (inside, high) = free(item, &b);
            let own = super::size_of(item, &item.text, &b, (inside.width, high));
            assert_eq!(own, *size, "{item:?}");
        }
        assert!(known.iter().any(|(_, size)| *size > 40.0));
    }
}
