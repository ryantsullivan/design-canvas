//! Where a new artboard goes when nobody says.

use crate::{Artboard, ArtboardKind, Manifest, is_new_id};

/// The longest side of a picture's card on the canvas, and the size of the card of a document.
pub const PICTURE_CARD: f64 = 360.0;
pub const DOCUMENT_CARD: (f64, f64) = (280.0, 88.0);

/// The space between two artboards, wide enough for the label above each.
pub const GAP: f64 = 80.0;
/// The space below one, where the names of the next row stand: they keep their size there until far out.
const BELOW: f64 = 120.0;

/// How long a row of artboards gets before the next one starts below: five desktop screens, or ten phones.
const ROW: f64 = 5.0 * (1440.0 + GAP);
const IN_ROW: usize = 10;

impl Manifest {
    /// The place for a new artboard of this size, clear of every other. A screen or a visual goes at
    /// the end of the newest row, or starts a new one below everything when that row is full. A variant goes
    /// at the end of the row beside the artboard it belongs to, and a state below it.
    pub fn free_place(
        &self,
        kind: &ArtboardKind,
        of: Option<&str>,
        width: f64,
        height: f64,
    ) -> (f64, f64) {
        let source = of.and_then(|id| self.artboard(id));
        if let (ArtboardKind::Variant, Some(source)) = (kind, source) {
            return self.variant_place(source, width, height);
        }
        let main = |a: &&Artboard| !matches!(a.kind, ArtboardKind::State | ArtboardKind::Variant);
        let (mut x, y) = match (kind, source) {
            (ArtboardKind::State, Some(s)) => (s.x, s.y + s.height + BELOW),
            (_, Some(s)) => (s.x + s.width + GAP, s.y),
            _ => match self.artboards.iter().rfind(main).or(self.artboards.last()) {
                Some(last) => (last.x + last.width + GAP, last.y),
                None => (0.0, 0.0),
            },
        };
        let across = self.clear_across(x, y, width, height);
        if let (ArtboardKind::State, Some(s)) = (kind, source) {
            // With another row of screens below, further down is nearer than at the end of that one.
            let down = self.clear_down(x, y, width, height);
            return if down - s.y < across - s.x { (x, down) } else { (across, y) };
        }
        x = across;
        // What belongs to another one stays beside it.
        match (source, self.row_at(y)) {
            (None, Some((left, count))) if count >= IN_ROW || x + width - left > ROW => {
                (left, self.bottom() + BELOW)
            }
            _ => (x, y),
        }
    }

    /// The place for one of which only the left or the top is said. `free` is where it would go by itself.
    pub fn free_with(
        &self,
        (x, y): (Option<f64>, Option<f64>),
        free: (f64, f64),
        width: f64,
        height: f64,
    ) -> (f64, f64) {
        match (x, y) {
            (Some(x), Some(y)) => (x, y),
            (Some(x), None) => (x, self.clear_down(x, free.1, width, height)),
            (None, Some(y)) => (self.clear_across(free.0, y, width, height), y),
            (None, None) => free,
        }
    }

    /// To the right of `x`, past whatever is in the way.
    fn clear_across(&self, mut x: f64, y: f64, width: f64, height: f64) -> f64 {
        while let Some((left, _, w, _)) = self.in_the_way(x, y, width, height) {
            x = left + w + GAP;
        }
        x
    }

    /// Below `y`, past whatever is in the way.
    fn clear_down(&self, x: f64, mut y: f64, width: f64, height: f64) -> f64 {
        while let Some((_, top, _, h)) = self.in_the_way(x, y, width, height) {
            y = top + h + BELOW;
        }
        y
    }

    /// Where the row of artboards at a height begins, and how many are in it. None where there are none.
    fn row_at(&self, y: f64) -> Option<(f64, usize)> {
        let row = || self.artboards.iter().filter(|a| (a.y - y).abs() < 1.0);
        Some((row().map(|a| a.x).reduce(f64::min)?, row().count()))
    }

    /// Where the lowest thing on the canvas ends.
    fn bottom(&self) -> f64 {
        let artboards = self.artboards.iter().map(|a| a.y + a.height);
        let references = self.references.iter().map(|r| r.y + r.height);
        artboards.chain(references).fold(f64::MIN, f64::max)
    }

    /// Whether nothing is in a place, or too near to it.
    pub fn is_free(&self, x: f64, y: f64, width: f64, height: f64) -> bool {
        self.in_the_way(x, y, width, height).is_none()
    }

    /// The place and size of an artboard or a reference that something here would touch.
    fn in_the_way(&self, x: f64, y: f64, width: f64, height: f64) -> Option<(f64, f64, f64, f64)> {
        let artboards = self.artboards.iter().map(|a| (a.x, a.y, a.width, a.height));
        let references = self.references.iter().map(|r| (r.x, r.y, r.width, r.height));
        artboards.chain(references).find(|(left, top, w, h)| {
            x < left + w + GAP
                && *left < x + width + GAP
                && y < top + h + GAP
                && *top < y + height + GAP
        })
    }

    /// The place for a new reference: in a column to the left of the artboards, under the ones there.
    pub fn free_reference_place(&self, height: f64) -> (f64, f64) {
        let left = self.artboards.iter().map(|a| a.x).reduce(f64::min).unwrap_or(0.0);
        let top = self.artboards.iter().map(|a| a.y).reduce(f64::min).unwrap_or(0.0);
        let (x, mut y) = (left - GAP - PICTURE_CARD, top);
        let between = GAP / 2.0;
        for _ in &self.references {
            let hit = self.references.iter().find(|r| {
                x < r.x + r.width
                    && r.x < x + PICTURE_CARD
                    && y < r.y + r.height + between
                    && r.y < y + height + between
            });
            match hit {
                Some(r) => y = r.y + r.height + between,
                None => break,
            }
        }
        (x, y)
    }

    /// Variants stay together, to compare them side by side: when something else is where the next
    /// one goes, a new row starts below, in line with the artboard they belong to.
    fn variant_place(&self, source: &Artboard, width: f64, height: f64) -> (f64, f64) {
        let last = self.variants_of(&source.id).last().unwrap_or(source);
        let (x, y) = (last.x + last.width + GAP, last.y);
        if self.in_the_way(x, y, width, height).is_none() {
            return (x, y);
        }
        let mut y = last.y.max(source.y) + GAP;
        while let Some((_, top, _, h)) = self.in_the_way(source.x, y, width, height) {
            y = top + h + GAP;
        }
        (source.x, y)
    }

    /// An artboard id made from a name, that no artboard has yet and that is not in `taken`.
    pub fn free_id(&self, name: &str, taken: &[String]) -> String {
        free_name(name, "artboard", |id| {
            self.artboard(id).is_none() && !taken.iter().any(|t| t == id)
        })
    }
}

/// An id made from `name`, or from `without` when that has no letters to use, that `is_free`.
pub fn free_name(name: &str, without: &str, is_free: impl Fn(&str) -> bool) -> String {
    let mut base = String::new();
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            base.push(c.to_ascii_lowercase());
        } else if !base.is_empty() && !base.ends_with('-') {
            base.push('-');
        }
    }
    base.truncate(48);
    let base = match base.trim_end_matches('-') {
        "" => without,
        base => base,
    };
    std::iter::once(base.to_string())
        .chain((2..).map(|n| format!("{base}-{n}")))
        .find(|id| is_new_id(id) && is_free(id))
        .expect("the numbers do not run out")
}

/// The code of an artboard that has nothing on it yet.
pub fn empty_source(id: &str) -> String {
    let mut name: String = id
        .split('-')
        .map(|part| {
            let mut chars = part.chars();
            chars
                .next()
                .map(|c| c.to_ascii_uppercase())
                .into_iter()
                .chain(chars)
                .collect::<String>()
        })
        .collect();
    if !name.starts_with(|c: char| c.is_ascii_alphabetic()) {
        name.insert_str(0, "Artboard");
    }
    format!("export default function {name}() {{\n  return <div data-dc-id=\"root\" />;\n}}\n")
}

/// Whether nobody has drawn on this code yet. A copy of an empty artboard keeps the first one's name.
pub fn is_empty_source(source: &str) -> bool {
    let named = source.trim().strip_prefix("export default function ");
    named.and_then(|s| s.split_once('(')).is_some_and(|(name, _)| {
        source.trim()
            == format!(
                "export default function {name}() {{\n  return <div data-dc-id=\"root\" />;\n}}"
            )
    })
}
