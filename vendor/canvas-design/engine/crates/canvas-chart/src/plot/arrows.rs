//! Arrows for a difference or a growth. Each goes up from the end of one bar, along a row of its own above the plot, and
//! down to the other bar. On bars that lie, the rows stand to the right of the plot.

use super::{Layout, within};
use crate::axes::PAD;
use crate::callouts::{Hidden, Placed};
use crate::svg::n;
use crate::{Area, Canvas, text};

/// More rows than this leave no room for what they are about.
const MOST: usize = 3;
/// The most of a plot that they take.
const PART: f64 = 0.45;
const HEAD: f64 = 4.0;

impl Canvas<'_> {
    /// How deep a row is: that of words over a line, or of words after one that stands.
    fn row(&self) -> f64 {
        let size = self.look.size;
        let widest = self.spec.more.compares.iter().map(|one| text::width(&one.text, size, true));
        if self.sideways() { widest.fold(0.0, f64::max) + PAD * 2.0 } else { size * 1.9 }
    }

    /// Gives each arrow a row, and says how much of the picture they take. Two that lie beside each other share one.
    pub(super) fn arrow_rows(&mut self, area: &Area, count: usize) -> f64 {
        let compares = &self.spec.more.compares;
        let sideways = self.sideways();
        let (along, across) = match sideways {
            true => (area.height(), area.width()),
            false => (area.width(), area.height()),
        };
        let row = self.row();
        let fits = ((across * PART / row) as usize).min(MOST);
        let mut rows: Vec<Vec<(f64, f64)>> = Vec::new();
        self.rows = Vec::new();
        for one in compares {
            let at = |c: usize| (c as f64 + 0.5) * along / count.max(1) as f64;
            let (a, b) = (at(one.from.0.min(one.to.0)), at(one.from.0.max(one.to.0)));
            let half = match sideways {
                true => self.look.size * 0.7,
                false => text::width(&one.text, self.look.size, true) / 2.0,
            };
            let middle = (a + b) / 2.0;
            let own = (a.min(middle - half), b.max(middle + half));
            let is_free = |row: &Vec<(f64, f64)>| {
                row.iter().all(|(from, to)| own.1 <= *from + 0.5 || *to <= own.0 + 0.5)
            };
            let found = rows.iter().position(is_free);
            if let Some(at) = found.or((rows.len() < fits).then_some(rows.len())) {
                if at == rows.len() {
                    rows.push(Vec::new());
                }
                rows[at].push(own);
                self.rows.push(Some(at));
            } else {
                self.rows.push(None);
                let why = match fits < MOST {
                    true => "The chart is too small for this arrow.",
                    false => "There are more arrows than this chart has room for.",
                };
                self.out.hidden.push(Hidden { id: one.id.clone(), why: why.into() });
            }
        }
        // An arrow down to the highest bar needs some length of its own.
        let room = if rows.is_empty() || sideways { 0.0 } else { self.look.size * 0.8 };
        rows.len() as f64 * row + room
    }

    /// Where a leg of an arrow stops: at the end of its mark, or at the number that stands there.
    fn stop(&self, tip: (f64, f64), sideways: bool) -> f64 {
        let size = self.look.size;
        let near = self.solid.iter().filter(|one| match sideways {
            true => {
                one.top <= tip.1 && tip.1 <= one.bottom && (tip.0..tip.0 + size).contains(&one.left)
            }
            false => {
                one.left <= tip.0
                    && tip.0 <= one.right
                    && (tip.1 - size..tip.1 + 1.0).contains(&one.bottom)
            }
        });
        match sideways {
            true => near.map(|one| one.right).fold(tip.0, f64::max) + 4.0,
            false => near.map(|one| one.top).fold(tip.1, f64::min) - 4.0,
        }
    }

    pub(super) fn arrows(&mut self, layout: &Layout) {
        let (size, row, sideways) = (self.look.size, self.row(), layout.sideways);
        for (at, one) in self.spec.more.compares.iter().enumerate() {
            let Some(place) = self.rows.get(at).copied().flatten() else { continue };
            let tip = |end: (usize, Option<usize>)| self.tip(end.0, end.1, sideways);
            let (Some(from), Some(to)) = (tip(one.from), tip(one.to)) else {
                let why = "The point is outside of the axis.".into();
                self.out.hidden.push(Hidden { id: one.id.clone(), why });
                continue;
            };
            let (a, b) = (self.stop(from, sideways), self.stop(to, sideways));
            let (ink, line) = (self.look.title.0, self.look.text);
            let wide = text::width(&one.text, size, true);
            let (path, head, area) = if sideways {
                let x = layout.arrows + place as f64 * row + PAD / 2.0;
                let path = format!("M{} {}H{}V{}H{}", n(a), n(from.1), n(x), n(to.1), n(b + HEAD));
                let head = format!(
                    "M{} {}l{} {}v{}Z",
                    n(b),
                    n(to.1),
                    n(HEAD * 1.5),
                    n(-HEAD),
                    n(HEAD * 2.0)
                );
                let (left, middle) = (x + PAD, (from.1 + to.1) / 2.0);
                let (top, bottom) = (middle - size * 0.7, middle + size * 0.7);
                (path, head, Area { left, right: left + wide, top, bottom })
            } else {
                let y = layout.arrows + (place as f64 + 1.0) * row - size * 0.4;
                // Two arrows on one bar stand beside each other on it.
                let apart = if from.0 < to.0 { 2.5 } else { -2.5 };
                let (left, right) = (from.0 + apart, to.0 - apart);
                let path = format!("M{} {}V{}H{}V{}", n(left), n(a), n(y), n(right), n(b - HEAD));
                let head = format!(
                    "M{} {}l{} {}h{}Z",
                    n(right),
                    n(b),
                    n(-HEAD),
                    n(-HEAD * 1.5),
                    n(HEAD * 2.0)
                );
                let middle = (from.0 + to.0) / 2.0;
                let middle = within(middle, wide / 2.0, layout.room.left, layout.end);
                let (top, bottom) = (y - size * 1.3, y - size * 0.1);
                (
                    path,
                    head,
                    Area { left: middle - wide / 2.0, right: middle + wide / 2.0, top, bottom },
                )
            };
            self.svg.arrow(&one.id, &path, &head, line);
            let y = area.bottom - if sideways { size * 0.35 } else { size * 0.2 };
            self.svg.styled(
                (area.left + area.right) / 2.0,
                y,
                "middle",
                ink,
                &one.text,
                size,
                true,
            );
            self.solid.push(area);
            self.out.callouts.push(Placed {
                id: one.id.clone(),
                text: one.text.clone(),
                full: true,
                x: area.left,
                y: area.top,
                width: area.width(),
                height: area.height(),
                index: one.to.0,
            });
        }
    }
}
