//! Other ways to draw the same marks: dots in place of bars, bars that go from one number to another, two that stand back
//! to back, and lines that bend or go in steps.

use canvas_values::CellValue;

use super::{Layout, Reach};
use crate::spec::Curve;
use crate::{Canvas, number};

/// The radius of a dot that stands in place of a bar.
pub(super) const DOT: f64 = 5.5;
/// A bend is drawn in pieces about this long.
const PIECE: f64 = 4.0;

/// Which of the dots of a row it is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Outer {
    Least,
    Greatest,
    Between,
}

impl Canvas<'_> {
    /// Whether the bars of a series go from one number to another.
    pub(super) fn has_lows(&self, series: usize) -> bool {
        !self.stacked() && self.data.series.get(series).is_some_and(|one| !one.lows.is_empty())
    }

    fn low_value(&self, series: usize, at: usize) -> &CellValue {
        self.data.series[series].lows.get(at).unwrap_or(&CellValue::Blank)
    }

    pub(super) fn low(&self, series: usize, at: usize) -> Option<f64> {
        number(self.low_value(series, at))
    }

    /// Both ends of such a bar in words.
    pub(super) fn both_ends(
        &self,
        series: usize,
        at: usize,
        show: impl Fn(&CellValue) -> String,
    ) -> String {
        format!("{} to {}", show(self.low_value(series, at)), show(self.value(series, at)))
    }

    /// Whether the bars of a series go to the left, back to back with the others.
    pub(super) fn goes_back(&self, series: usize) -> bool {
        self.spec.more.mirror && series == 0
    }

    /// The lines that dots stand on: from the axis to a dot alone, and from the first dot of a row to its last.
    pub(super) fn stems(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        if !self.spec.more.dots {
            return;
        }
        for (c, &middle) in layout.middles.iter().enumerate() {
            let known: Vec<f64> = (0..marks.len())
                .filter_map(|s| Some(layout.value(self.side(s), marks[s][c]?.to)))
                .collect();
            let base = layout.value(0, layout.scales[0].base());
            let rest = if marks.len() == 1 { vec![base] } else { Vec::new() };
            let all = || known.iter().chain(&rest).copied();
            let (Some(from), Some(to)) = (all().reduce(f64::min), all().reduce(f64::max)) else {
                continue;
            };
            if !known.is_empty() && to > from {
                self.svg.line(layout.at(middle, from), layout.at(middle, to), self.look.axis);
            }
        }
    }

    pub(super) fn dots_alone(&mut self, series: usize, marks: &[Option<Reach>], layout: &Layout) {
        let side = self.side(series);
        let most = (layout.band / 2.0 - 1.0).max(1.5);
        for (c, reach) in marks.iter().enumerate() {
            let Some(reach) = reach.filter(|one| layout.scales[side].holds(one.to)) else {
                continue;
            };
            let (x, y) = layout.at(layout.middles[c], layout.value(side, reach.to));
            let color = self.point_color(series, c);
            self.svg.dot(x, y, DOT.min(most), color, self.look.surface);
        }
    }

    /// Which dot of its row one is. Nothing for bars, and for a dot alone.
    pub(super) fn outer(
        &self,
        marks: &[Vec<Option<Reach>>],
        series: usize,
        at: usize,
    ) -> Option<Outer> {
        if !self.spec.more.dots || marks.len() < 2 {
            return None;
        }
        let own = marks[series][at]?.to;
        let others = || (0..marks.len()).filter(|s| *s != series).filter_map(|s| marks[s][at]);
        Some(if others().all(|one| one.to < own) {
            Outer::Greatest
        } else if others().all(|one| one.to > own) {
            Outer::Least
        } else {
            Outer::Between
        })
    }
}

/// The points that a line goes through on its way from one to the next, between two ends. A step is as wide as its place
/// along the axis, so that the last value is seen as well as the first.
pub(super) fn along(points: Vec<(f64, f64)>, curve: Curve, ends: (f64, f64)) -> Vec<(f64, f64)> {
    match curve {
        Curve::Straight => points,
        Curve::Smooth => smooth(&points),
        Curve::Steps if points.len() < 2 => points,
        Curve::Steps => {
            let half = |a: usize, b: usize| (points[b].0 - points[a].0) / 2.0;
            let last = points.len() - 1;
            let mut out = Vec::with_capacity(points.len() * 2);
            for (at, &(x, y)) in points.iter().enumerate() {
                let from = if at == 0 { x - half(0, 1) } else { x - half(at - 1, at) };
                let to = if at == last { x + half(last - 1, last) } else { x + half(at, at + 1) };
                out.push((from.clamp(ends.0, ends.1), y));
                out.push((to.clamp(ends.0, ends.1), y));
            }
            out
        }
    }
}

/// A line that bends and never goes past its points, so that it shows no peak that is not there (Fritsch and Carlson).
fn smooth(points: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let rises = |pair: &[(f64, f64)]| (pair[1].1 - pair[0].1) / (pair[1].0 - pair[0].0);
    if points.len() < 3 || points.windows(2).any(|pair| pair[1].0 <= pair[0].0) {
        return points.to_vec();
    }
    let rises: Vec<f64> = points.windows(2).map(rises).collect();
    let mut slopes = vec![rises[0]];
    for pair in rises.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        slopes.push(if a * b <= 0.0 { 0.0 } else { 2.0 * a * b / (a + b) });
    }
    slopes.push(rises[rises.len() - 1]);
    let mut out = vec![points[0]];
    for (at, pair) in points.windows(2).enumerate() {
        let (from, to) = (pair[0], pair[1]);
        let wide = to.0 - from.0;
        let pieces = (wide / PIECE).ceil().clamp(1.0, 24.0) as usize;
        for piece in 1..=pieces {
            let t = piece as f64 / pieces as f64;
            let (t2, t3) = (t * t, t * t * t);
            let y = (2.0 * t3 - 3.0 * t2 + 1.0) * from.1
                + (t3 - 2.0 * t2 + t) * wide * slopes[at]
                + (3.0 * t2 - 2.0 * t3) * to.1
                + (t3 - t2) * wide * slopes[at + 1];
            out.push((from.0 + wide * t, y));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_step_is_as_wide_as_its_place() {
        let points = vec![(10.0, 5.0), (20.0, 8.0), (30.0, 6.0)];
        assert_eq!(
            along(points, Curve::Steps, (5.0, 31.0)),
            [(5.0, 5.0), (15.0, 5.0), (15.0, 8.0), (25.0, 8.0), (25.0, 6.0), (31.0, 6.0)]
        );
    }

    #[test]
    fn a_bend_goes_through_its_points_and_never_past_them() {
        let points = vec![(0.0, 0.0), (20.0, 10.0), (40.0, 10.0), (60.0, 2.0)];
        let line = along(points.clone(), Curve::Smooth, (0.0, 60.0));
        assert!(points.iter().all(|point| line.contains(point)));
        assert!(line.iter().all(|(_, y)| (-1e-9..=10.0 + 1e-9).contains(y)));
    }
}
