//! Scatter charts: two value axes, and a dot for each pair of numbers.

use canvas_values::CellValue;
use canvas_values::files::ChartKind;

use crate::axes::{PAD, hidden, title};
use crate::scale::{Scale, Want};
use crate::spec::{Says, joined};
use crate::taken::By;
use crate::{Area, Canvas, MOST_POINTS, Side, Spot, SpotValue, number, show, text};

const RADIUS: f64 = 4.5;
/// The largest bubble, as a share of the smaller side of the plot.
const LARGEST: f64 = 0.09;

impl Canvas<'_> {
    /// Draws the chart. Returns false when its labels leave no room for the plot.
    pub(crate) fn scatter(&mut self, mut area: Area) -> bool {
        // Every pair that can be drawn: its series, its place in the ranges, and the two numbers.
        let mut dots: Vec<(usize, usize, f64, f64)> = Vec::new();
        let mut lost = 0;
        for (s, series) in self.data.series.iter().enumerate().take(self.spec.series.len()) {
            for (at, y) in series.values.iter().enumerate().take(MOST_POINTS) {
                // Without x values the points are numbered, as Excel does.
                let x = if series.x.is_empty() {
                    Some((at + 1) as f64)
                } else {
                    series.x.get(at).and_then(number)
                };
                match (x, number(y)) {
                    (Some(x), Some(y)) => dots.push((s, at, x, y)),
                    (None, Some(_)) => lost += 1,
                    _ => {}
                }
            }
        }
        if lost > 0 {
            let points =
                if lost == 1 { "1 point has".into() } else { format!("{lost} points have") };
            self.out.notes.push(format!("{points} no number along the bottom, not drawn."));
        }
        if dots.is_empty() {
            self.nothing(area, "There are no pairs of numbers to draw yet.");
            return true;
        }
        let axes = self.spec.axes.clone();
        let (bottom, left) =
            axes.as_ref().map_or((None, None), |a| (a.category.as_ref(), a.value.as_ref()));
        let size = self.look.size;
        let (start, end, whole) = (area.left, area.right, area);
        self.titles(&mut area, title(left), None);
        self.title_below(&mut area, title(bottom));
        if !hidden(bottom) {
            area.bottom -= size + PAD;
        }
        let is_bubble = self.spec.kind == ChartKind::Bubble;
        let first = &self.data.series[dots[0].0];
        let span = |pick: fn(&(usize, usize, f64, f64)) -> f64| {
            let values = dots.iter().map(pick);
            let (lo, hi) = values.fold((f64::MAX, f64::MIN), |(lo, hi), v| (lo.min(v), hi.max(v)));
            // Room for all of a bubble that is the first or the last one.
            let room = if is_bubble { (hi - lo) * LARGEST } else { 0.0 };
            let least = if lo >= 0.0 { 0.0 } else { f64::MIN };
            ((lo - room).max(least), hi + room)
        };
        let own = [span(|d| d.3), span(|d| d.2)];
        self.out.spans = own.map(Some);
        let [ups, acrosses] = [0, 1].map(|at| joined(Some(own[at]), self.spec.more.spans[at]));
        let scale = |axis: Option<&canvas_values::files::Axis>,
                     cells: Option<&str>,
                     span,
                     steps: usize,
                     short: Option<&crate::Short>| {
            let format = self.axis_format(axis.and_then(|a| a.format.as_ref()), cells);
            let want = Want {
                span,
                zero: false,
                dots: true,
                min: axis.and_then(|a| a.min),
                max: axis.and_then(|a| a.max),
                steps,
            };
            Scale::shown(want, format.as_ref(), short)
        };
        let short = self.spec.more.short[0].as_ref();
        let own = scale(left, first.format.as_deref(), ups, crate::scale::STEPS, short);
        let shared = self.spec.more.scale.zip(left).map(|((min, max), axis)| {
            canvas_values::files::Axis { min: Some(min), max: Some(max), ..axis.clone() }
        });
        let steps = ((area.height() / 44.0) as usize).clamp(2, 8);
        let up = scale(shared.as_ref().or(left), first.format.as_deref(), ups, steps, short);
        if !hidden(left) {
            area.left += self.widest(&up.labels) + PAD;
        }
        let along = self.along(area.width() * 0.9, |steps| {
            scale(
                bottom,
                first.x_format.as_deref(),
                acrosses,
                steps,
                self.spec.more.short[1].as_ref(),
            )
        });
        self.out.scale = Some((own.min, own.max));
        if !hidden(bottom) {
            area.left = area.left.max(start + self.widest(&along.labels[..1]) / 2.0);
        }
        let last = if hidden(bottom) { &[] } else { &along.labels[along.labels.len() - 1..] };
        area.right -= (self.widest(last) / 2.0).max(RADIUS);
        if !area.is_enough() {
            return false;
        }
        if !hidden(left) {
            let (top, bottom) = (area.top - size * 0.6, area.bottom + size * 0.6);
            let (top, bottom) = (top.max(whole.top), bottom.min(whole.bottom));
            self.stands(Side::Value, Area { left: start, right: area.left, top, bottom });
        }
        if let Some(words) = title(left) {
            let right = start + text::width(words, size, false).min(end - start);
            let bottom = whole.top + size * 1.4;
            self.stands(Side::Value, Area { left: start, right, bottom, ..whole });
        }
        if !hidden(bottom) || title(bottom).is_some() {
            self.stands(Side::Category, Area { left: area.left, top: area.bottom, ..whole });
        }
        self.rungs(area, &up, !hidden(left), false);
        self.posts(area, &along, !hidden(bottom));
        self.svg.line((area.left, area.bottom), (area.right, area.bottom), self.look.axis);

        let size_of = |s: usize, at: usize| self.data.series[s].sizes.get(at).and_then(number);
        let largest = dots.iter().filter_map(|d| size_of(d.0, d.1)).fold(0.0, f64::max);
        let most = (area.width().min(area.height()) * LARGEST).max(RADIUS * 2.0);
        // The area says how large it is, so that twice as much looks like twice as much.
        let radius_of = |s: usize, at: usize| match size_of(s, at).filter(|_| is_bubble) {
            Some(n) if largest > 0.0 => (n.max(0.0) / largest).sqrt() * most,
            _ => RADIUS,
        };
        if is_bubble {
            // The small ones lie on top, where they can be met.
            dots.sort_by(|a, b| radius_of(b.0, b.1).total_cmp(&radius_of(a.0, a.1)));
            let before = dots.len();
            dots.retain(|d| size_of(d.0, d.1).is_some_and(|n| n >= 0.0));
            let lost = before - dots.len();
            if lost > 0 {
                let bubbles =
                    if lost == 1 { "1 bubble has".into() } else { format!("{lost} bubbles have") };
                self.out.notes.push(format!("{bubbles} no size, or one below zero, not drawn."));
            }
        }
        let mut past = 0;
        let mut labels = Vec::new();
        let formats: Vec<_> = (0..self.data.series.len())
            .map(|s| {
                (self.format(s), self.data.series[s].x_format.as_deref().and_then(crate::parse))
            })
            .collect();
        for (s, (format, across_format)) in formats.iter().enumerate().take(self.spec.series.len())
        {
            self.svg.open(s);
            for &(_, at, x, y) in dots.iter().filter(|d| d.0 == s) {
                if !along.holds(x) || !up.holds(y) {
                    past += 1;
                    continue;
                }
                let (px, py) = (
                    area.left + along.at(x) * area.width(),
                    area.bottom - up.at(y) * area.height(),
                );
                let radius = radius_of(s, at);
                let color = self.point_color(s, at);
                if is_bubble {
                    self.svg.bubble(px, py, radius, color);
                } else {
                    self.svg.dot(px, py, radius, color, self.look.surface);
                }
                let dot = Area {
                    left: px - radius,
                    right: px + radius,
                    top: py - radius,
                    bottom: py + radius,
                };
                self.solid.push(dot);
                self.taken.take(By::Line(s), dot);
                let name = |axis, or: &str| title(axis).unwrap_or(or).to_string();
                let across = show(across_format.as_ref(), &CellValue::Number(x));
                let text = show(format.as_ref(), &CellValue::Number(y));
                let is_wanted =
                    |at| self.spec.series[s].labels_at.as_ref().is_none_or(|all| all.contains(&at));
                if self.spec.series[s].labels && is_wanted(at) {
                    let name = self.data.categories.get(at).filter(|c| !c.text.is_empty());
                    let says_name = self.spec.more.says.contains(&Says::Name);
                    let label = name.filter(|_| says_name).map_or(&text, |c| &c.text);
                    labels.push((s, px, py, label.clone(), radius));
                }
                let named = self.data.categories.get(at).filter(|c| !c.text.is_empty());
                self.out.spots.push(Spot {
                    // A target that a finger can meet.
                    x: px - 12.0,
                    y: py - 12.0,
                    width: 24.0,
                    height: 24.0,
                    label: match named {
                        Some(category) => category.text.clone(),
                        None => format!("{}: {across}", name(bottom, "Across")),
                    },
                    index: at,
                    values: match &self.spec.more.names {
                        None => {
                            let at = Some((px, py));
                            vec![SpotValue { entry: s, text, at, ..SpotValue::default() }]
                        }
                        Some([bottom, left, size]) => {
                            let named = |name: &String, text, at| SpotValue {
                                entry: s,
                                text,
                                at,
                                name: Some(name.clone()),
                                ..SpotValue::default()
                            };
                            let mut all = vec![
                                named(bottom, across, Some((px, py))),
                                named(left, text, None),
                            ];
                            let own = &self.data.series[s];
                            if let Some(value) = own.sizes.get(at) {
                                let format = own.size_format.as_deref().and_then(crate::parse);
                                all.push(named(size, show(format.as_ref(), value), None));
                            }
                            all
                        }
                    },
                    made: false,
                });
            }
            self.svg.close();
        }
        // A label that would lie on another point or label is left out.
        for (s, px, py, label, radius) in labels {
            let wide = text::width(&label, size, false);
            let beside = |left: f64| {
                let (top, bottom) = (py - size * 0.6, py + size * 0.5);
                Area { left, right: left + wide, top, bottom }
            };
            let places = [beside(px + radius + 3.5), beside(px - radius - 3.5 - wide)];
            let free = |place: &&Area| {
                place.left >= area.left && place.right <= end && !self.taken.hits(**place, |_| true)
            };
            let Some(&place) = places.iter().find(free) else { continue };
            self.taken.take(By::Label, place);
            self.solid.push(place);
            self.svg.open(s);
            self.write_label(place.left, py + size * 0.35, "start", self.look.text, &label);
            self.svg.close();
        }
        self.note_past(past);
        self.out.nearest = true;
        self.callouts(Area { left: area.left, right: end, ..area }, false);
        true
    }
}
