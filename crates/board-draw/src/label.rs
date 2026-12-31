//! Where the words of an arrow stand: on its line where enough of that still shows on both sides of them, and
//! beside it otherwise. They keep off items and other lines. The page does the same in `label.ts`.

use design_model::Rect;

use crate::route::{FEW, Point, Run};

/// The widest a line of an arrow's words gets.
pub(crate) const LABEL: f64 = 180.0;
/// What is around them on their ground.
const PAD: f64 = 12.0;
const LINE: f64 = 24.0;
/// How much of a line shows at least before and after the words on it.
const SHOWN: f64 = 16.0;
/// How far words are from the line that they stand beside.
const BESIDE: f64 = 4.0;
/// The narrowest that words are set, to go between two items.
const NARROW: f64 = 48.0;

/// Where the words of an arrow go.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spot {
    /// The middle of them.
    pub at: Point,
    /// How wide their lines may get.
    pub room: f64,
    /// About what they take up.
    pub area: Rect,
    /// How much is wrong with the place; 0 for a good one.
    pub(crate) wrong: usize,
}

/// Whether words between two items lie over what is in one of them, further than its margin goes.
pub(crate) fn is_over(words: &Rect, ends: [Rect; 2]) -> bool {
    ends.iter().any(|end| words.meets(&end.grown(-PAD)))
}

/// About how large words are in lines of this width. None when a word of theirs is wider than that.
fn sized(said: &str, room: f64) -> Option<(f64, f64)> {
    // Letters from here on are mostly as wide as they are high.
    let wide = |letter: char| if letter >= '\u{2e80}' { 14.0 } else { 8.0 };
    let (mut w, mut lines) = (0.0_f64, 0.0);
    for line in said.split('\n') {
        let mut used = 0.0;
        lines += 1.0;
        for word in line.split(' ').filter(|word| !word.is_empty()) {
            let long: f64 = word.chars().map(wide).sum();
            if long > room && room < LABEL {
                return None;
            }
            if used > 0.0 && used + 8.0 + long > room {
                lines += 1.0;
                used = 0.0;
            }
            // One that is wider than any line breaks.
            lines += (long / LABEL).ceil() - 1.0;
            used += if used > 0.0 { 8.0 } else { 0.0 } + long.min(LABEL);
            w = w.max(used);
        }
    }
    Some((w + PAD, lines * LINE))
}

fn long((a, b): Run) -> f64 {
    (b.0 - a.0).hypot(b.1 - a.1)
}

/// The middle of a line, by the way along it, with the piece that it is on.
fn middle_of(own: &[Run]) -> (Point, usize) {
    let mut left = own.iter().map(|run| long(*run)).sum::<f64>() / 2.0;
    for (i, &(a, b)) in own.iter().enumerate() {
        let length = long((a, b));
        if left <= length {
            let t = if length > 0.0 { left / length } else { 0.0 };
            return ((a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t), i);
        }
        left -= length;
    }
    (own[0].0, 0)
}

/// Whether a piece of a line goes through a box.
fn crosses((a, b): Run, area: &Rect) -> bool {
    let (mut from, mut to) = (0.0_f64, 1.0_f64);
    let axes = [(a.0, b.0 - a.0, area.x, area.right()), (a.1, b.1 - a.1, area.y, area.bottom())];
    for (p, d, low, high) in axes {
        if d.abs() < 0.01 {
            if p <= low || p >= high {
                return false;
            }
            continue;
        }
        let (s, t) = ((low - p) / d, (high - p) / d);
        from = from.max(s.min(t));
        to = to.min(s.max(t));
    }
    from < to
}

struct Piece {
    run: Run,
    /// Where on it the words may go.
    at: Vec<Point>,
    i: usize,
}

/// The place with the least wrong so far.
struct Search<'a> {
    own: &'a [Run],
    is_curve: bool,
    things: &'a [Rect],
    lines: &'a [Run],
    words: &'a [Rect],
    best: Option<Spot>,
    least: usize,
}

impl Search<'_> {
    /// Whether nothing is wrong with this place. The first with the least wrong is taken.
    fn tries(&mut self, at: Point, (w, h): (f64, f64), room: f64, i: usize, hides: bool) -> bool {
        let area = Rect::new(at.0 - w / 2.0, at.1 - h / 2.0, w, h);
        let turns = self.own.iter().enumerate().filter(|(k, _)| !self.is_curve && *k != i);
        let through = self.lines.iter().chain(turns.map(|(_, run)| run));
        let through = through.filter(|run| crosses(**run, &area)).count();
        let through = through + self.words.iter().filter(|other| other.meets(&area)).count();
        let met = self.things.iter().filter(|thing| thing.meets(&area)).count();
        let wrong = if hides { 5 } else { 0 } + 3 * through + 2 * met;
        if wrong < self.least {
            self.least = wrong;
            self.best = Some(Spot { at, room, area, wrong });
        }
        wrong == 0
    }
}

/// Where the words of an arrow go on or beside its line. `things` are the items on the board, and `lines` and
/// `words` the pieces of the other lines that are found already and where the words of those stand.
pub(crate) fn place_words(
    text: &str,
    path: &[Point],
    things: &[Rect],
    lines: &[Run],
    words: &[Rect],
) -> Option<Spot> {
    let said = text.trim();
    if said.is_empty() || path.len() < 2 {
        return None;
    }
    let usual = sized(said, LABEL)?;
    let own: Vec<Run> = path.windows(2).map(|two| (two[0], two[1])).collect();
    let (half, on) = middle_of(&own);
    let is_curve = path.len() >= FEW;
    let pieces: Vec<Piece> = if is_curve {
        // As if it was straight where its middle is.
        let (a, b) = own[on];
        let all: f64 = own.iter().map(|run| long(*run)).sum();
        let short = if long((a, b)) > 0.0 { long((a, b)) } else { 1.0 };
        let by = ((b.0 - a.0) / short * (all / 2.0), (b.1 - a.1) / short * (all / 2.0));
        let run = ((half.0 - by.0, half.1 - by.1), (half.0 + by.0, half.1 + by.1));
        vec![Piece { run, at: vec![half], i: on }]
    } else {
        let piece = |(i, &(a, b)): (usize, &Run)| {
            let middle = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
            Piece { run: (a, b), at: if i == on { vec![half, middle] } else { vec![middle] }, i }
        };
        let mut pieces: Vec<Piece> = own.iter().enumerate().map(piece).collect();
        // The one with the middle of the line first, and then the longest.
        pieces.sort_by(|a, b| {
            (b.i == on).cmp(&(a.i == on)).then_with(|| long(b.run).total_cmp(&long(a.run)))
        });
        pieces
    };

    let mut search =
        Search { own: &own, is_curve, things, lines, words, best: None, least: usize::MAX };
    for Piece { run: (a, b), at, i } in &pieces {
        let length = if long((*a, *b)) > 0.0 { long((*a, *b)) } else { 1.0 };
        let (ux, uy) = ((b.0 - a.0).abs() / length, (b.1 - a.1).abs() / length);
        let along = |size: f64, u: f64| if u > 0.001 { size / u } else { f64::INFINITY };
        let covers = along(usual.0, ux).min(along(usual.1, uy));
        for p in at {
            let near = long((*p, *a)).min(long((*p, *b)));
            if search.tries(*p, usual, LABEL, *i, near - covers / 2.0 < SHOWN) {
                return search.best;
            }
        }
    }
    for is_narrow in [false, true] {
        for Piece { run: (a, b), at, i } in &pieces {
            let (dx, dy) = ((b.0 - a.0).abs(), (b.1 - a.1).abs());
            let p = at[at.len() - 1];
            let room = if is_narrow { (dx.max(dy) - PAD - 2.0 * BESIDE).floor() } else { LABEL };
            if is_narrow && (dx < dy || room < NARROW || room >= usual.0 - PAD) {
                continue;
            }
            let size = if is_narrow { sized(said, room) } else { Some(usual) };
            let Some((w, h)) = size else { continue };
            let flat = dx >= dy;
            let ways = if flat {
                let off = h / 2.0 + BESIDE + if dx > 0.0 { w / 2.0 * (dy / dx) } else { 0.0 };
                [(0.0, -off), (0.0, off)]
            } else {
                let off = w / 2.0 + BESIDE + h / 2.0 * (dx / dy);
                [(off, 0.0), (-off, 0.0)]
            };
            for (x, y) in ways {
                if search.tries((p.0 + x, p.1 + y), (w, h), room, *i, false) {
                    return search.best;
                }
            }
        }
    }
    search.best
}
