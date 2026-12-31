//! Where callouts go in the picture: beside their point, further off with a short line, shorter, or as a dot.

use crate::{Callout, Hidden, Why};

/// A rectangle, by its edges.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

type Spot = (f64, f64);

impl Area {
    pub fn width(&self) -> f64 {
        self.right - self.left
    }

    pub fn height(&self) -> f64 {
        self.bottom - self.top
    }

    fn around((x, y): Spot, by: f64) -> Self {
        Self { left: x - by, top: y - by, right: x + by, bottom: y + by }
    }

    /// Two that only touch do not overlap.
    pub fn overlaps(&self, other: &Self) -> bool {
        self.left < other.right
            && other.left < self.right
            && self.top < other.bottom
            && other.top < self.bottom
    }

    fn holds(&self, other: &Self) -> bool {
        // Sums of decimals can come out a hair beside the edge.
        const HAIR: f64 = 1e-6;
        self.left <= other.left + HAIR
            && self.top <= other.top + HAIR
            && other.right <= self.right + HAIR
            && other.bottom <= self.bottom + HAIR
    }

    /// The nearest place in it.
    fn nearest(&self, (x, y): Spot) -> Spot {
        (x.max(self.left).min(self.right), y.max(self.top).min(self.bottom))
    }

    /// Whether a line runs through it.
    fn is_crossed(&self, (from, to): (Spot, Spot)) -> bool {
        let (mut start, mut end) = (0.0_f64, 1.0_f64);
        let sides = [
            (from.0, to.0 - from.0, self.left, self.right),
            (from.1, to.1 - from.1, self.top, self.bottom),
        ];
        for (at, by, least, most) in sides {
            if by == 0.0 {
                if at <= least || at >= most {
                    return false;
                }
                continue;
            }
            let (a, b) = ((least - at) / by, (most - at) / by);
            start = start.max(a.min(b));
            end = end.min(a.max(b));
        }
        start < end
    }
}

/// The picture that callouts are placed in. All sizes are in its own unit.
pub struct Scene<'a> {
    /// Where callouts may be.
    pub room: Area,
    /// What they keep clear of: bars, labels and the legend.
    pub taken: &'a [Area],
    /// The size of their words, and how wide words are at that size.
    pub size: f64,
    pub width: &'a dyn Fn(&str) -> f64,
    /// Whether bars lie on their side, so the room is beside a point and not above it.
    pub is_sideways: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Form {
    /// All that it says.
    Full,
    /// The number alone.
    Short,
    /// A dot on the point, which opens to all that it says.
    Dot,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Placed {
    /// Which of the callouts it is, by its place in the list.
    pub callout: usize,
    pub form: Form,
    /// The words on their lines. None for a dot.
    pub lines: Vec<String>,
    pub area: Area,
    /// A short line from the point to the words, where they are further off.
    pub line: Option<(Spot, Spot)>,
}

/// Lines of words at most.
const MOST_LINES: usize = 3;
/// How high a line is, how much room is around the words, how far they are from their point, and how large half a dot
/// is. All as shares of the size of the words.
const LINE: f64 = 1.3;
const AROUND: f64 = 0.35;
const NEAR: f64 = 0.5;
const DOT: f64 = 0.35;
/// How far off words can be, with a line.
const FAR: [f64; 3] = [2.0, 3.5, 5.5];

/// The words on at most three lines, if all of them fit.
fn wrap(text: &str, room: f64, width: &dyn Fn(&str) -> f64) -> Option<Vec<String>> {
    let mut lines: Vec<String> = Vec::new();
    for word in text.split_whitespace() {
        if width(word) > room {
            return None;
        }
        match lines.last_mut().map(|line| (format!("{line} {word}"), line)) {
            Some((longer, line)) if width(&longer) <= room => *line = longer,
            _ => lines.push(word.to_string()),
        }
    }
    (!lines.is_empty() && lines.len() <= MOST_LINES).then_some(lines)
}

/// What the callouts placed so far leave for the next.
struct Free<'a> {
    scene: &'a Scene<'a>,
    spots: &'a [Option<Spot>],
    out: Vec<Placed>,
}

impl Free<'_> {
    fn takes(&self, area: Area, line: Option<(Spot, Spot)>, own: Spot) -> bool {
        let dot = self.scene.size * DOT;
        // Every point stays in sight, and has room for a dot.
        let mut others = self.spots.iter().flatten().filter(|spot| **spot != own);
        self.scene.room.holds(&area)
            && !self.scene.taken.iter().any(|taken| taken.overlaps(&area))
            && !others.any(|spot| {
                let spot = Area::around(*spot, dot);
                spot.overlaps(&area) || line.is_some_and(|line| spot.is_crossed(line))
            })
            && !self.out.iter().any(|other| {
                other.area.overlaps(&area)
                    || line.is_some_and(|line| other.area.is_crossed(line))
                    || other.line.is_some_and(|line| area.is_crossed(line))
            })
    }

    /// The places around a point for words of this size, best first.
    fn words(
        &self,
        at: Spot,
        (w, h): (f64, f64),
        is_low: bool,
    ) -> Option<(Area, Option<(Spot, Spot)>)> {
        const ABOVE: [(f64, f64); 3] = [(0.0, -1.0), (1.0, -1.0), (-1.0, -1.0)];
        const BELOW: [(f64, f64); 3] = [(0.0, 1.0), (1.0, 1.0), (-1.0, 1.0)];
        const BESIDE: [(f64, f64); 2] = [(1.0, 0.0), (-1.0, 0.0)];
        let (first, last) = if is_low { (BELOW, ABOVE) } else { (ABOVE, BELOW) };
        let sides: Vec<(f64, f64)> = match self.scene.is_sideways {
            true => [&BESIDE[..], &first, &last].concat(),
            false => [&first[..], &BESIDE, &last].concat(),
        };
        let size = self.scene.size;
        for (off, has_line) in [(NEAR, false)].into_iter().chain(FAR.map(|far| (far, true))) {
            let off = off * size;
            for (x, y) in &sides {
                let middle = (at.0 + x * (off + w / 2.0), at.1 + y * (off + h / 2.0));
                // Near the edge of the picture, words above a point move in as far as they must.
                let slide = |middle: f64, half: f64, least: f64, most: f64, is_free: bool| {
                    if is_free && most - least >= 2.0 * half {
                        middle.max(least + half).min(most - half)
                    } else {
                        middle
                    }
                };
                let room = &self.scene.room;
                let middle = (
                    slide(middle.0, w / 2.0, room.left, room.right, *x == 0.0),
                    slide(middle.1, h / 2.0, room.top, room.bottom, *y == 0.0),
                );
                let area = Area {
                    left: middle.0 - w / 2.0,
                    top: middle.1 - h / 2.0,
                    right: middle.0 + w / 2.0,
                    bottom: middle.1 + h / 2.0,
                };
                let line = has_line.then(|| (at, area.nearest(at)));
                if self.takes(area, line, at) {
                    return Some((area, line));
                }
            }
        }
        None
    }

    /// A dot always has a place. One whose point has a dot already lies beside it.
    fn dot(&self, at: Spot) -> Area {
        let half = self.scene.size * DOT;
        let is_free = |area: &Area| {
            self.scene.room.holds(area) && !self.out.iter().any(|other| other.area.overlaps(area))
        };
        let beside = [0.0, 1.0, -1.0, 2.0, -2.0, 3.0, -3.0, 4.0, -4.0];
        let mut places = beside.into_iter().flat_map(|n| {
            let by = n * half * 2.2;
            [Area::around((at.0 + by, at.1), half), Area::around((at.0, at.1 + by), half)]
        });
        places.find(is_free).unwrap_or(Area::around(at, half))
    }
}

/// Gives each callout its place. `spots` has the place of each one's point, in the same order, and nothing for a point
/// that is not drawn. The most important ones choose first, and the result is in the order of the callouts.
pub fn place(
    callouts: &[Callout],
    spots: &[Option<(f64, f64)>],
    scene: &Scene,
) -> (Vec<Placed>, Vec<Hidden>) {
    let in_sight = |at: usize| {
        let spot = spots.get(at).copied().flatten()?;
        scene.room.holds(&Area::around(spot, 0.0)).then_some(spot)
    };
    let seen: Vec<Option<Spot>> = (0..callouts.len()).map(in_sight).collect();
    let mut hidden = Vec::new();
    for (callout, _) in callouts.iter().zip(&seen).filter(|(_, spot)| spot.is_none()) {
        let ids = std::iter::once(&callout.id).chain(&callout.also);
        hidden.extend(ids.map(|id| Hidden { id: id.clone(), why: Why::OutOfSight }));
    }

    let mut order: Vec<usize> = (0..callouts.len()).collect();
    order.sort_by_key(|at| callouts[*at].rank);
    let mut free = Free { scene, spots: &seen, out: Vec::new() };
    let around = 2.0 * AROUND * scene.size;
    for at in order {
        let Some(spot) = seen[at] else { continue };
        let callout = &callouts[at];
        // Words that would cover much of a small chart give way to the number.
        let full =
            wrap(&callout.text, (16.0 * scene.size).min(scene.room.width() * 0.4), scene.width)
                .filter(|lines| {
                    lines.len() as f64 * LINE * scene.size + around <= scene.room.height() / 3.0
                });
        let short = wrap(&callout.short, scene.room.width() * 0.6, scene.width)
            .filter(|lines| lines.len() == 1);
        let mut placed = None;
        for (form, lines) in [(Form::Full, full), (Form::Short, short)] {
            let Some(lines) = lines else { continue };
            let width = lines.iter().map(|line| (scene.width)(line)).fold(0.0, f64::max) + around;
            let height = lines.len() as f64 * LINE * scene.size + around;
            if let Some((area, line)) = free.words(spot, (width, height), callout.is_low) {
                placed = Some(Placed { callout: at, form, lines, area, line });
                break;
            }
        }
        let placed = placed.unwrap_or_else(|| Placed {
            callout: at,
            form: Form::Dot,
            lines: Vec::new(),
            area: free.dot(spot),
            line: None,
        });
        free.out.push(placed);
    }
    let mut out = free.out;
    out.sort_by_key(|placed| placed.callout);
    (out, hidden)
}
