//! What stands on a plot beside its marks: targets, lines at a value, names at the ends of lines, and sums of stacks.

use canvas_values::CellValue;

use super::{Kind, LABEL_GAP, Layout, Reach, runs, within};
use crate::axes::PAD;
use crate::spec::Ends;
use crate::taken::By;
use crate::{Area, Canvas, number, text};

/// The radius of the dot before a name, in the color of its line.
const DOT: f64 = 3.0;

/// Words beside the plot, at the height of what they are about.
struct Beside {
    side: usize,
    at: f64,
    words: String,
    /// The series that they name, where there are several.
    of: Option<usize>,
}

impl Beside {
    /// The room that its dot takes.
    fn dot(&self) -> f64 {
        if self.of.is_some() { DOT * 2.0 + 5.0 } else { 0.0 }
    }
}

/// The most of a plot's width that the names at the ends of lines take.
const NAMES: f64 = 0.35;

impl Canvas<'_> {
    /// A mark across each bar where it should end.
    pub(super) fn targets(&mut self, layout: &Layout) {
        for s in 0..self.spec.series.len() {
            if self.kind(s) != Kind::Column || self.stacked() {
                continue;
            }
            let targets = self.data.series.get(s).map(|one| one.targets.clone());
            let (offset, each) = self.slot(s, layout);
            for (c, target) in targets.unwrap_or_default().iter().enumerate() {
                let Some(target) = number(target).filter(|_| c < layout.middles.len()) else {
                    continue;
                };
                let side = self.side(s);
                if !layout.scales[side].holds(target) {
                    continue;
                }
                let (middle, at) = (layout.middles[c] + offset, layout.value(side, target));
                let half = (each * 0.62).max(4.0);
                let (from, to) = (layout.at(middle - half, at), layout.at(middle + half, at));
                self.svg.tick(from, to, self.look.title.0, self.look.surface);
                self.solid.push(Area {
                    left: from.0.min(to.0) - 2.0,
                    right: from.0.max(to.0) + 2.0,
                    top: from.1.min(to.1) - 2.0,
                    bottom: from.1.max(to.1) + 2.0,
                });
            }
        }
    }

    pub(super) fn rule_lines(&mut self, layout: &Layout) {
        let size = self.look.size;
        let lines = &self.spec.more.lines;
        for (row, line) in lines.iter().enumerate() {
            if !layout.scales[line.side].holds(line.at) {
                continue;
            }
            let at = layout.value(line.side, line.at);
            let (start, end) = match layout.sideways {
                true => (layout.plot.top - 3.0, layout.plot.bottom),
                false => (layout.plot.left, layout.plot.right),
            };
            self.svg.dashes(layout.at(start, at), layout.at(end, at), self.look.title.0);
            if layout.sideways {
                // The first line has the row that is nearest to the plot.
                let y = layout.plot.top - size * (0.5 + 1.4 * row as f64);
                let room = layout.end - layout.plot.left;
                let words = text::shorten(&line.text, size, false, room);
                let half = text::width(&words, size, false) / 2.0;
                let x = within(at, half, layout.plot.left, layout.end);
                self.svg.text(x, y, "middle", self.look.title.0, &words);
            }
        }
    }

    /// What stands right of the plot at the height of its line: the names of series, and the words of lines.
    fn beside(&self, marks: &[Vec<Option<Reach>>], width: f64) -> Vec<Beside> {
        let more = &self.spec.more;
        let marks_count = marks.len();
        let mut out = Vec::new();
        if more.ends != Ends::None {
            for (s, marks) in marks.iter().enumerate() {
                let Some((at, last)) =
                    marks.iter().enumerate().rev().find_map(|(at, mark)| Some((at, (*mark)?)))
                else {
                    continue;
                };
                let name = self.series_name(s);
                let words = match more.ends {
                    // A long name gives way, and never the number.
                    Ends::Both => {
                        let value = self.label(s, self.value(s, at));
                        let size = self.look.size;
                        let room = width * NAMES - text::width(&format!(" {value}"), size, false);
                        format!("{} {value}", text::shorten(&name, size, false, room))
                    }
                    _ => name,
                };
                let middle = if self.stacked() { (last.from + last.to) / 2.0 } else { last.to };
                // Names that lie close together would not say whose they are without its color.
                let of = (marks_count > 1).then_some(s);
                out.push(Beside { side: self.side(s), at: middle, words, of });
            }
        }
        let room = width * NAMES;
        out.extend(more.lines.iter().map(|line| {
            let is_short = text::width(&line.text, self.look.size, false) > room;
            let words = if is_short { &line.short } else { &line.text }.clone();
            Beside { side: line.side, at: line.at, words, of: None }
        }));
        out
    }

    /// The first value of each series, for before and after.
    fn before(&self, marks: &[Vec<Option<Reach>>]) -> Vec<Beside> {
        if self.spec.more.ends != Ends::Both {
            return Vec::new();
        }
        let first = |(s, marks): (usize, &Vec<Option<Reach>>)| {
            let at = marks.first().copied()??.to;
            Some(Beside {
                side: self.side(s),
                at,
                words: self.label(s, self.value(s, 0)),
                of: None,
            })
        };
        marks.iter().enumerate().filter_map(first).collect()
    }

    /// The room that the words beside the plot take, before and after it.
    pub(super) fn room_for_names(
        &self,
        count: usize,
        marks: &[Vec<Option<Reach>>],
        width: f64,
    ) -> (f64, f64) {
        let room = |words: Vec<Beside>| {
            let each = words.iter().map(|one| {
                text::width(&one.words, self.look.size, false).min(width * NAMES) + one.dot()
            });
            each.reduce(f64::max).map_or(0.0, |wide| wide + PAD * 1.5)
        };
        if count == 0 {
            (0.0, 0.0)
        } else {
            (room(self.before(marks)), room(self.beside(marks, width)))
        }
    }

    /// Writes them, each as near to the end of its line as the others let it.
    pub(super) fn names_at_ends(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        if layout.sideways {
            return;
        }
        let size = self.look.size;
        for (words, x, anchor, room) in [
            (self.beside(marks, layout.whole), layout.margin, "start", layout.far - layout.margin),
            (self.before(marks), layout.plot.left - PAD, "end", layout.plot.left - PAD),
        ] {
            let mut words: Vec<(f64, Beside)> = words
                .into_iter()
                .filter(|one| layout.scales[one.side].holds(one.at))
                .map(|one| (layout.value(one.side, one.at), one))
                .collect();
            words.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut ys: Vec<f64> = words.iter().map(|(y, _)| *y).collect();
            apart(&mut ys, size * 1.25, layout.plot.top, layout.plot.bottom);
            for (y, (_, one)) in ys.into_iter().zip(words) {
                let words = text::shorten(&one.words, size, false, room - one.dot());
                if let Some(s) = one.of {
                    let color = self.color(s);
                    self.svg.dot(x + DOT, y, DOT, color, color);
                }
                self.svg.text(x + one.dot(), y + size * 0.35, anchor, self.look.text, &words);
            }
        }
    }

    pub(super) fn stack_totals(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        let size = self.look.size;
        for c in 0..layout.middles.len() {
            let parts: Vec<Reach> = marks.iter().filter_map(|one| one[c]).collect();
            let Some(top) = parts.iter().map(|part| part.to).reduce(f64::max) else { continue };
            let sum: f64 = parts.iter().map(|part| part.to - part.from).sum();
            if !layout.scales[0].holds(top) {
                continue;
            }
            let words = self.label(0, &CellValue::Number(sum));
            let wide = text::width(&words, size, false);
            let at = layout.value(0, top.max(0.0));
            let middle = layout.middles[c];
            let place = match layout.sideways {
                true => Area {
                    left: at + PAD,
                    right: at + PAD + wide,
                    top: middle - size * 0.6,
                    bottom: middle + size * 0.6,
                },
                false => Area {
                    left: middle - wide / 2.0,
                    right: middle + wide / 2.0,
                    top: at - LABEL_GAP - size,
                    bottom: at - LABEL_GAP,
                },
            };
            if self.taken.hits(place, |by| by == By::Label)
                || place.right > layout.end
                || !layout.sideways && wide > layout.band * 1.25
            {
                continue;
            }
            self.taken.take(By::Label, place);
            self.solid.push(place);
            let y = if layout.sideways { middle + size * 0.35 } else { place.bottom };
            let x = (place.left + place.right) / 2.0;
            self.write_label(x, y, "middle", self.look.title.0, &words);
        }
    }

    /// Words of a callout do not lie on a line either.
    pub(super) fn keep_clear_of_lines(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        if self.spec.more.callouts.is_empty() {
            return;
        }
        const PIECE: f64 = 6.0;
        for (s, marks) in marks.iter().enumerate() {
            if self.kind(s) == Kind::Column {
                continue;
            }
            let side = self.side(s);
            let point = |c: usize| marks[c].map(|m| (layout.middles[c], layout.value(side, m.to)));
            for run in runs(marks) {
                for pair in run.windows(2) {
                    let (Some(a), Some(b)) = (point(pair[0]), point(pair[1])) else { continue };
                    let pieces = ((b.0 - a.0).abs().max((b.1 - a.1).abs()) / PIECE).ceil();
                    let pieces = pieces.max(1.0);
                    let at = |part: f64| (a.0 + (b.0 - a.0) * part, a.1 + (b.1 - a.1) * part);
                    for piece in 0..pieces as usize {
                        let (p, q) = (at(piece as f64 / pieces), at((piece as f64 + 1.0) / pieces));
                        self.solid.push(Area {
                            left: p.0.min(q.0),
                            right: p.0.max(q.0),
                            top: p.1.min(q.1) - 1.0,
                            bottom: p.1.max(q.1) + 1.0,
                        });
                    }
                }
            }
        }
        for line in &self.spec.more.lines {
            if layout.sideways {
                break;
            }
            let y = layout.value(line.side, line.at);
            let (left, right) = (layout.plot.left, layout.plot.right);
            self.solid.push(Area { left, right, top: y - 1.0, bottom: y + 1.0 });
        }
    }
}

/// Moves places that are in order as little as it takes for each to be `gap` from the next, between two ends.
fn apart(ys: &mut [f64], gap: f64, top: f64, bottom: f64) {
    for at in 1..ys.len() {
        ys[at] = ys[at].max(ys[at - 1] + gap);
    }
    let mut most = bottom;
    for y in ys.iter_mut().rev() {
        *y = y.min(most);
        most = *y - gap;
    }
    let mut least = top;
    for y in ys.iter_mut() {
        *y = y.max(least);
        least = *y + gap;
    }
}

#[cfg(test)]
mod tests {
    use super::apart;

    #[test]
    fn names_make_room_for_each_other() {
        let of = |mut ys: Vec<f64>| {
            apart(&mut ys, 10.0, 0.0, 100.0);
            ys
        };
        assert_eq!(of(vec![10.0, 50.0]), [10.0, 50.0]);
        assert_eq!(of(vec![50.0, 52.0, 53.0]), [50.0, 60.0, 70.0]);
        assert_eq!(of(vec![95.0, 97.0, 99.0]), [80.0, 90.0, 100.0]);
    }
}
