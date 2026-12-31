//! Charts along a category axis: columns, bars, lines, areas and their mixtures.

mod arrows;
mod extras;
mod ways;

use std::fmt::Write;

use canvas_values::CellValue;
use canvas_values::files::{AxisSide, ChartKind, SeriesKind};
use canvas_values::numfmt::NumberFormat;

use crate::axes::{PAD, hidden, title};
use crate::scale::{STEPS, Scale, Want};
use crate::spec::{Ends, joined};
use crate::svg::{hex, n};
use crate::taken::By;
use ways::Outer;

use crate::waterfall::{self, Step, Value};
use crate::{Area, Canvas, Side, Spot, SpotValue, number, share, show, sign_colors, text, unknown};

/// Columns get no wider than this, however few there are.
const WIDEST: f64 = 56.0;
/// Space between marks that would touch.
const GAP: f64 = 2.0;
/// Places to rest on; with more points than this, only some of them get one.
const MOST_SPOTS: usize = 1_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Column,
    Line,
    Area,
}

/// What the height of a before and after stands for at least, as a part of its largest number.
const LEAST_CHANGE: f64 = 0.1;

/// One mark's two ends on the value axis.
#[derive(Clone, Copy, Debug)]
struct Reach {
    from: f64,
    to: f64,
    /// The part of the whole, in a 100% stack.
    share: Option<f64>,
}

/// Room between a mark and the label above it.
const LABEL_GAP: f64 = 5.0;

/// Where everything lies. A bar chart is the same plot on its side.
struct Layout {
    plot: Area,
    /// How far to the right a label may go.
    end: f64,
    sideways: bool,
    scales: [Scale; 2],
    /// The middle of each category, along the category axis.
    middles: Vec<f64>,
    band: f64,
    /// Where the names at the ends of lines begin.
    margin: f64,
    /// How far they can go.
    far: f64,
    /// How wide everything is that the names take their share of.
    whole: f64,
    /// Everything that belongs to the plot and its edges, for callouts.
    room: Area,
    /// Where the rows of the arrows begin.
    arrows: f64,
}

impl Layout {
    /// A point from its places along the two axes.
    fn at(&self, along: f64, value: f64) -> (f64, f64) {
        if self.sideways { (value, along) } else { (along, value) }
    }

    /// A value's place, or the end of the axis for one that lies past it.
    fn value(&self, side: usize, value: f64) -> f64 {
        self.place(self.scales[side].at(value).clamp(0.0, 1.0))
    }

    /// A value's place even past the ends, where a line goes on until it is cut.
    fn beyond(&self, side: usize, value: f64) -> f64 {
        self.place(self.scales[side].at(value).clamp(-1e4, 1e4))
    }

    fn place(&self, at: f64) -> f64 {
        if self.sideways {
            self.plot.left + at * self.plot.width()
        } else {
            self.plot.bottom - at * self.plot.height()
        }
    }
}

impl Canvas<'_> {
    pub(crate) fn kind(&self, series: usize) -> Kind {
        match self.spec.kind {
            ChartKind::Line => Kind::Line,
            ChartKind::Area | ChartKind::AreaStacked | ChartKind::AreaStacked100 => Kind::Area,
            ChartKind::Combo => match self.spec.series.get(series).and_then(|s| s.drawn_as) {
                Some(SeriesKind::Line) => Kind::Line,
                Some(SeriesKind::Area) => Kind::Area,
                _ => Kind::Column,
            },
            _ => Kind::Column,
        }
    }

    fn stacked(&self) -> bool {
        self.percent()
            || matches!(
                self.spec.kind,
                ChartKind::ColumnStacked | ChartKind::BarStacked | ChartKind::AreaStacked
            )
    }

    fn percent(&self) -> bool {
        matches!(
            self.spec.kind,
            ChartKind::ColumnStacked100 | ChartKind::BarStacked100 | ChartKind::AreaStacked100
        )
    }

    fn sideways(&self) -> bool {
        matches!(self.spec.kind, ChartKind::Bar | ChartKind::BarStacked | ChartKind::BarStacked100)
    }

    /// Which value axis a series is measured on. Bars, stacks and waterfalls have only one.
    fn side(&self, series: usize) -> usize {
        let second = self.spec.series[series].axis == Some(AxisSide::Secondary);
        usize::from(second && !self.sideways() && !self.stacked() && !self.is_waterfall())
    }

    /// Each series' marks, by category; nothing where there is no number to draw.
    fn reaches(&mut self, count: usize) -> Vec<Vec<Option<Reach>>> {
        let series = self.spec.series.len();
        let mut out = vec![vec![None; count]; series];
        if self.is_waterfall() {
            let levels = self.levels(count);
            let reach = |(from, to)| Reach { from, to, share: None };
            out[0] = levels.into_iter().map(|level| level.map(reach)).collect();
            return out;
        }
        if !self.stacked() {
            for (s, marks) in out.iter_mut().enumerate() {
                for (c, mark) in marks.iter_mut().enumerate() {
                    let way = if self.goes_back(s) { -1.0 } else { 1.0 };
                    let from = if self.has_lows(s) { self.low(s, c) } else { Some(0.0) };
                    *mark = from.zip(self.number(s, c)).map(|(from, to)| Reach {
                        from,
                        to: to * way,
                        share: None,
                    });
                }
            }
            return out;
        }
        let is_area = matches!(self.spec.kind, ChartKind::AreaStacked | ChartKind::AreaStacked100);
        let mut broken = 0;
        #[allow(clippy::needless_range_loop)] // `c` is the second index
        for c in 0..count {
            // Without one of its parts a stack would show a total that is not true.
            if (0..series).any(|s| unknown(self.value(s, c))) {
                broken += 1;
                continue;
            }
            let values: Vec<f64> = (0..series).map(|s| self.number(s, c).unwrap_or(0.0)).collect();
            let whole: f64 = values.iter().map(|v| v.abs()).sum();
            if self.percent() && whole == 0.0 {
                continue;
            }
            let (mut up, mut down) = (0.0, 0.0);
            for (s, value) in values.into_iter().enumerate() {
                let size = if self.percent() { value / whole } else { value };
                // Bands of an area chart touch, so they pile up in one pile whatever their sign.
                let pile = if size < 0.0 && !is_area { &mut down } else { &mut up };
                let from = *pile;
                *pile += size;
                // A blank part of an area chart is a band that narrows to nothing and comes back.
                if self.number(s, c).is_some() || is_area {
                    let share = self.percent().then_some(size);
                    out[s][c] = Some(Reach { from, to: *pile, share });
                }
            }
        }
        if broken > 0 {
            let stacks =
                if broken == 1 { "1 stack is".into() } else { format!("{broken} stacks are") };
            self.out.notes.push(format!("{stacks} left out, because a part is not a number."));
        }
        out
    }

    /// The dates along the axis, when lines should keep them their true distance apart.
    fn dates(&self, count: usize) -> Option<Vec<f64>> {
        let lines = (0..self.spec.series.len()).all(|s| self.kind(s) != Kind::Column);
        if !lines || count < 2 {
            return None;
        }
        let dates: Option<Vec<f64>> =
            (0..count).map(|c| self.data.categories.get(c).filter(|k| k.date)?.number).collect();
        dates.filter(|d| {
            d.iter().all(|d| d.is_finite())
                && (d.windows(2).all(|p| p[0] < p[1]) || d.windows(2).all(|p| p[0] > p[1]))
        })
    }

    /// The least and the greatest value on a side.
    fn span(&self, side: usize, marks: &[Vec<Option<Reach>>]) -> Option<(f64, f64)> {
        let on: Vec<usize> = (0..marks.len()).filter(|&s| self.side(s) == side).collect();
        let ends = on.iter().flat_map(|&s| &marks[s]).flatten();
        let span = ends.fold(None, |span: Option<(f64, f64)>, reach| {
            let (lo, hi) = span.unwrap_or((reach.to, reach.to));
            // A step of a waterfall can begin past where any ends.
            let has_from = self.is_waterfall() || on.iter().any(|&s| self.has_lows(s));
            let from = if has_from { reach.from } else { reach.to };
            Some((lo.min(reach.to).min(from), hi.max(reach.to).max(from)))
        });
        // Lines and targets are in sight too.
        let lines = self.spec.more.lines.iter().filter(|line| line.side == side).map(|l| l.at);
        let targets = on.iter().filter_map(|&s| self.data.series.get(s));
        let targets = targets.flat_map(|s| &s.targets).filter_map(number);
        lines.chain(targets).fold(span, |span, at| joined(span, Some((at, at))))
    }

    fn scale(&self, side: usize, marks: &[Vec<Option<Reach>>], steps: usize) -> Option<Scale> {
        self.scale_in(self.spec.more.scale.filter(|_| side == 0), side, marks, steps)
    }

    /// The scale of a side, or the part of it between two given ends.
    fn scale_in(
        &self,
        ends: Option<(f64, f64)>,
        side: usize,
        marks: &[Vec<Option<Reach>>],
        steps: usize,
    ) -> Option<Scale> {
        let on: Vec<usize> = (0..marks.len()).filter(|&s| self.side(s) == side).collect();
        let first = *on.first()?;
        let axes = self.spec.axes.as_ref();
        let axis =
            axes.and_then(|a| if side == 0 { a.value.as_ref() } else { a.secondary.as_ref() });
        let is_apart = self.spec.more.dots && marks.len() > 1;
        let grown = self.stacked()
            || !is_apart && on.iter().any(|&s| self.kind(s) != Kind::Line && !self.has_lows(s));
        let span = joined(self.span(side, marks), self.spec.more.spans[side]);
        // Without an axis to read, a change from 33.8% to 33.9% would climb as steeply as one to 90%.
        let span = match span {
            Some((lo, hi)) if self.spec.more.ends == Ends::Both => {
                let more = (lo.abs().max(hi.abs()) * LEAST_CHANGE - (hi - lo)).max(0.0) / 2.0;
                Some((lo - more, hi + more))
            }
            span => span,
        };
        let format = if self.percent() {
            let named = axis.and_then(|a| a.format.as_ref());
            self.axis_format(named, Some("0%"))
        } else {
            let cells = self.data.series.get(first).and_then(|s| s.format.as_deref());
            self.axis_format(axis.and_then(|a| a.format.as_ref()), cells)
        };
        let mirror = self.spec.more.mirror;
        // Both sides are as long, so that their bars can be compared. One end is the other as well.
        let max = axis.and_then(|a| match mirror {
            true => a.max.or(a.min).map(f64::abs),
            false => a.max,
        });
        let span = span.filter(|_| mirror).map_or(span, |(lo, hi)| {
            let most = lo.abs().max(hi.abs());
            Some((-most, most))
        });
        let want = Want {
            span: if self.percent() {
                span.map(|(lo, hi)| {
                    (if lo < 0.0 { -1.0 } else { 0.0 }, if hi > 0.0 { 1.0 } else { 0.0 })
                })
            } else {
                span
            },
            zero: grown,
            dots: false,
            min: if mirror { max.map(|max| -max) } else { axis.and_then(|a| a.min) },
            max,
            steps,
        };
        let want = match ends {
            Some((min, max)) if !mirror => Want { min: Some(min), max: Some(max), ..want },
            _ => want,
        };
        let mut scale = Scale::shown(want, format.as_ref(), self.spec.more.short[side].as_ref());
        if mirror {
            for label in &mut scale.labels {
                *label = label.trim_start_matches(['-', '\u{2212}']).to_string();
            }
        }
        Some(scale)
    }

    /// Draws the chart. Returns false when its labels leave no room for the plot.
    pub(crate) fn plot(&mut self, area: Area) -> bool {
        let count = self.count();
        let marks = self.reaches(count);
        self.out.spans = [0, 1].map(|side| self.span(side, &marks));
        self.out.scale = self.scale_in(None, 0, &marks, STEPS).map(|own| (own.min, own.max));
        if marks.iter().flatten().all(Option::is_none) {
            let numbers = (0..marks.len()).any(|s| (0..count).any(|c| self.number(s, c).is_some()));
            self.nothing(
                area,
                if !numbers {
                    "None of these cells hold a number to draw."
                } else if self.out.notes.is_empty() {
                    "The parts come to nothing, so there is nothing to divide."
                } else {
                    "Every stack has a part that is not a number."
                },
            );
            return true;
        }
        let layout = self.lay_out(area, count, &marks);
        if !layout.plot.is_enough() {
            return false;
        }
        // Marks past an end the person set are cut there, with room for a line along the edge.
        let edge = self.look.line_width;
        let plot = Area {
            left: layout.plot.left - edge,
            top: layout.plot.top - edge,
            right: layout.plot.right + edge,
            bottom: layout.plot.bottom + edge,
        };
        self.svg.raw(&format!(
            r#"<svg x="{0}" y="{1}" width="{2}" height="{3}" viewBox="{0} {1} {2} {3}">"#,
            n(plot.left),
            n(plot.top),
            n(plot.width()),
            n(plot.height())
        ));
        self.stems(&marks, &layout);
        for kind in [Kind::Area, Kind::Column, Kind::Line] {
            // The first series lies on top where washes overlap.
            let mut order: Vec<usize> =
                (0..marks.len()).filter(|&s| self.kind(s) == kind).collect();
            if kind == Kind::Area && !self.stacked() {
                order.reverse();
            }
            for s in order {
                self.svg.open(s);
                if self.spec.more.dots {
                    self.dots_alone(s, &marks[s], &layout);
                } else if kind == Kind::Column {
                    self.columns(s, &marks, &layout);
                } else {
                    self.curve(s, &marks[s], &layout, kind == Kind::Area);
                }
                self.svg.close();
            }
        }
        self.svg.raw("</svg>");
        self.base_line(&layout);
        self.targets(&layout);
        self.rule_lines(&layout);
        if self.is_waterfall() {
            self.levels_between(&marks[0], &layout);
        }
        for (s, marks) in marks.iter().enumerate() {
            if self.kind(s) != Kind::Column {
                self.dots(s, marks, &layout);
            }
        }
        self.note_cut(&marks, &layout);
        if self.spec.series.iter().any(|s| s.labels) && !self.stacked() && !layout.sideways {
            self.take_marks(&marks, &layout);
        }
        let mut room = Room::default();
        for s in 0..marks.len() {
            if self.spec.series[s].labels {
                self.value_labels(s, &marks, &layout, &mut room);
            }
        }
        if let Some(note) = room.note() {
            self.out.notes.push(note.into());
        }
        if self.spec.more.totals && self.stacked() && !self.percent() {
            self.stack_totals(&marks, &layout);
        }
        self.names_at_ends(&marks, &layout);
        self.spots(&marks, &layout);
        self.keep_clear_of_lines(&marks, &layout);
        self.arrows(&layout);
        self.callouts(layout.room, layout.sideways);
        true
    }

    /// Says how many values lie past an end that the person set.
    fn note_cut(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        let cut = |s: usize| {
            let scale = &layout.scales[self.side(s)];
            marks[s].iter().flatten().filter(|r| !scale.holds(r.to)).count()
        };
        self.note_past((0..marks.len()).map(cut).sum());
    }

    /// The bars that stand together, where all of them do.
    fn groups(&self, count: usize) -> Vec<Group> {
        let mut all: Vec<Group> = Vec::new();
        for at in 0..count {
            let Some((name, _)) = self.data.categories.get(at).and_then(|one| one.parts.as_ref())
            else {
                return Vec::new();
            };
            match all.last_mut().filter(|last| last.name == *name) {
                Some(last) => last.to = at + 1,
                None => all.push(Group { name: name.clone(), from: at, to: at + 1 }),
            }
        }
        all
    }

    /// Where the ranges of a histogram meet, counted in bars from the left, with the number there. A bar that is no
    /// range has its name in its middle.
    fn edges(&self, count: usize) -> Vec<(f64, String)> {
        let own: Vec<_> = self.data.categories.iter().take(count).collect();
        let is_histogram = own.iter().any(|one| one.edges.is_some());
        if !is_histogram || (0..self.data.series.len()).any(|s| self.kind(s) != Kind::Column) {
            return Vec::new();
        }
        let mut out: Vec<(f64, String)> = Vec::new();
        for (at, one) in own.iter().enumerate() {
            let Some([start, end]) = &one.edges else {
                out.push((at as f64 + 0.5, one.text.clone()));
                continue;
            };
            // Two ranges that meet share an edge. An open one says so there: `<$0`, `$500+`.
            if let Some(start) = start {
                let after = at.checked_sub(1).and_then(|n| own[n].edges.as_ref());
                if !after.is_some_and(|[start, _]| start.is_none()) || end.is_none() {
                    out.pop_if(|(last, _)| *last == at as f64);
                    out.push((at as f64, start.clone()));
                }
            }
            out.extend(end.iter().map(|end| (at as f64 + 1.0, end.clone())));
        }
        out
    }

    /// The axes, and what is left for the plot between them.
    fn lay_out(&mut self, mut area: Area, count: usize, marks: &[Vec<Option<Reach>>]) -> Layout {
        let axes = self.spec.axes.clone();
        let (value, second, category) = match &axes {
            Some(a) => (a.value.as_ref(), a.secondary.as_ref(), a.category.as_ref()),
            None => (None, None, None),
        };
        let size = self.look.size;
        let sideways = self.sideways();
        let (start, end) = (area.left, area.right);
        let whole = area;
        let groups = self.groups(count);
        let own = |c: usize| self.data.categories.get(c).and_then(|one| one.parts.clone());
        let names: Vec<String> = (0..count)
            .map(|c| {
                own(c).filter(|_| !groups.is_empty()).map_or_else(|| self.category(c), |own| own.1)
            })
            .collect();
        let more = &self.spec.more;
        if sideways {
            self.titles(&mut area, title(category), None);
            area.right -= self.arrow_rows(&area, count);
            let arrows = area.right;
            self.title_below(&mut area, title(value));
            if !hidden(value) {
                area.bottom -= size * 1.25 + PAD;
            }
            // The words of each line stand in a row of their own.
            area.top += more.lines.len() as f64 * size * 1.4;
            if !more.callouts.is_empty() {
                area.right -= (size * 9.0).min(area.width() * 0.25);
            } else if more.totals {
                area.right -= size * 3.0;
            }
            if !hidden(category) {
                area.left += self.widest(&names).min(area.width() * 0.35) + PAD;
                if !groups.is_empty() {
                    let most = groups.iter().map(|one| text::width(&one.name, size, false));
                    area.left += most.fold(0.0, f64::max).min(area.width() * 0.3) + PAD;
                }
            }
            let scale = self.along(area.width() * 0.9, |steps| {
                self.scale(0, marks, steps).expect("a chart has a series")
            });
            // The first and last value labels are centred on the ends of the axis.
            if !hidden(value) {
                area.left = area.left.max(start + self.widest(&scale.labels[..1]) / 2.0);
            }
            area.right -= if hidden(value) {
                size * 0.5
            } else {
                self.widest(&scale.labels[scale.labels.len() - 1..]) / 2.0
            };
            self.posts(area, &scale, !hidden(value));
            let (band, middles) = in_groups(&groups, count, area.top, area.height());
            if !hidden(category) {
                let every = (size * 1.25 / band).ceil().max(1.0) as usize;
                let room = area.left - PAD - start;
                let own = if groups.is_empty() { 0.0 } else { self.widest(&names).min(room) };
                for one in &groups {
                    let middle = (middles[one.from] + middles[one.to - 1]) / 2.0;
                    let name = text::shorten(&one.name, size, false, room - own - PAD);
                    self.svg.text(start, middle + size * 0.35, "start", self.look.title.0, &name);
                }
                for c in (0..count).step_by(every) {
                    let name = text::shorten(&names[c], size, false, room);
                    self.svg.text(
                        area.left - PAD,
                        middles[c] + size * 0.35,
                        "end",
                        self.look.text,
                        &name,
                    );
                }
            }
            let scales = [scale.clone(), scale];
            let room = Area { left: area.left, bottom: area.bottom, ..whole };
            if !hidden(category) {
                self.stands(
                    Side::Category,
                    Area { right: area.left, bottom: area.bottom, ..whole },
                );
            }
            if !hidden(value) {
                self.stands(Side::Value, Area { left: area.left, top: area.bottom, ..whole });
            }
            return Layout {
                plot: area,
                end,
                sideways,
                scales,
                middles,
                band,
                margin: end,
                far: end,
                whole: whole.width(),
                room,
                arrows,
            };
        }

        let has_second = (0..marks.len()).any(|s| self.side(s) == 1);
        let has_first = (0..marks.len()).any(|s| self.side(s) == 0);
        let above = area.top;
        self.titles(
            &mut area,
            title(value).filter(|_| has_first),
            title(second).filter(|_| has_second),
        );
        let arrows = area.top;
        let deep = self.arrow_rows(&area, count);
        if !self.stacked() && self.spec.series.iter().any(|s| s.labels) {
            // Room for the label of a mark that reaches the top.
            area.top = area.top.max(above + size + LABEL_GAP);
        }
        if more.totals {
            area.top = area.top.max(above + size + LABEL_GAP);
        }
        if !more.callouts.is_empty() {
            area.top += size * 2.4;
        }
        area.top += deep;
        let wide = area.width();
        let (before, after) = self.room_for_names(count, marks, wide);
        area.left += before;
        area.right -= after;
        let margin = area.right + PAD;
        self.title_below(&mut area, title(category));
        let steps = (((area.height() - size * 1.6) / 36.0) as usize).clamp(2, 8);
        let first_scale = self.scale(0, marks, steps);
        let second_scale = self.scale(1, marks, steps);
        if let Some(scale) = first_scale.as_ref().filter(|_| !hidden(value)) {
            area.left += self.widest(&scale.labels) + PAD;
        }
        if let Some(scale) = second_scale.as_ref().filter(|_| !hidden(second)) {
            area.right -= self.widest(&scale.labels) + PAD;
        }
        let dates = self.dates(count);
        // Lines and washes run from edge to edge; columns need half a band on each side.
        let place = |area: &Area| match &dates {
            Some(dates) => {
                let (first, last) = (dates[0], dates[count - 1]);
                let along = |d: &f64| area.left + (d - first) / (last - first) * area.width();
                (dates.iter().map(along).collect(), area.width() / (count - 1) as f64)
            }
            None if self.spec.more.ends == Ends::Both && count > 1 => {
                let band = area.width() / (count - 1) as f64;
                ((0..count).map(|c| area.left + band * c as f64).collect(), band)
            }
            None => {
                let (band, middles) = in_groups(&groups, count, area.left, area.width());
                (middles, band)
            }
        };
        let (middles, band): (Vec<f64>, f64);
        if hidden(category) {
            (middles, band) = place(&area);
            // The lowest value label is centred on the lower edge.
            let labelled = first_scale.is_some() && !hidden(value)
                || second_scale.is_some() && !hidden(second);
            area.bottom -= if labelled { size * 0.5 } else { 1.0 };
        } else if !groups.is_empty() {
            (middles, band) = place(&area);
            let limit = band - PAD / 2.0;
            let wrapped: Vec<Vec<String>> =
                names.iter().map(|name| text::wrap(name, size, false, limit, 2)).collect();
            let fits = |line: &String| text::width(line, size, false) <= limit + 0.5;
            let is_whole = |(name, lines): (&String, &Vec<String>)| {
                lines.iter().all(fits) && lines.join(" ") == *name
            };
            // Names that are too wide for their bars stand upright, while that leaves the bars most of the height.
            let tall = self.widest(&names);
            let is_upright = !names.iter().zip(&wrapped).all(is_whole);
            let has_room = band >= size * 1.1 && tall <= area.height() * 0.4;
            let deep = match is_upright {
                false => wrapped.iter().map(Vec::len).max().unwrap_or(1) as f64 * size * 1.25,
                true if has_room => tall + size * 0.4,
                // Half of a name would be no name, so either all of them stand there or none.
                true => {
                    self.out.notes.push("Wider, this chart names each bar.".into());
                    0.0
                }
            };
            area.bottom -= size * 1.2 + deep + PAD;
            let below = area.bottom + PAD;
            for (c, own) in wrapped.iter().enumerate().filter(|_| deep > 0.0) {
                if is_upright {
                    let x = middles[c] + size * 0.35;
                    self.svg.upright(x, below, self.look.text, &names[c]);
                    continue;
                }
                for (row, words) in own.iter().enumerate() {
                    let y = below + size * (0.9 + row as f64 * 1.25);
                    self.svg.text(middles[c], y, "middle", self.look.text, words);
                }
            }
            let mut taken = f64::MIN;
            for one in &groups {
                let (from, to) = (middles[one.from] - band / 2.0, middles[one.to - 1] + band / 2.0);
                let name =
                    text::shorten(&one.name, size, false, (to - from).max(area.width() * 0.3));
                let half = text::width(&name, size, false) / 2.0;
                let middle = within((from + to) / 2.0, half, start, end);
                if middle - half >= taken + size * 0.5 {
                    taken = middle + half;
                    let y = below + deep + size * 0.9;
                    self.svg.text(middle, y, "middle", self.look.title.0, &name);
                }
            }
        } else if let edges @ [_, ..] = &self.edges(count)[..] {
            area.bottom -= size * 1.2 + PAD;
            (middles, band) = place(&area);
            let half = |name: &str| text::width(name, size, false) / 2.0;
            let shown = |every: usize| {
                let own = edges.iter().step_by(every);
                own.map(|(at, name)| {
                    (within(area.left + band * at, half(name), start, whole.right), name)
                })
            };
            let clear = |every: &usize| {
                let own: Vec<(f64, &String)> = shown(*every).collect();
                let apart = |pair: &[(f64, &String)]| {
                    pair[1].0 - pair[0].0 >= half(pair[0].1) + half(pair[1].1) + size * 0.7
                };
                own.windows(2).all(apart)
            };
            // Steps that people count in.
            let every = [1, 2, 4, 5, 10, 20, 50, 100, 200, 500].into_iter().find(clear);
            let mut names: Vec<(f64, &String)> = shown(every.unwrap_or(1000)).collect();
            // Without its name, an open range at the end would look like the others.
            let last = self.data.categories[..count].iter().rposition(|one| {
                one.edges.as_ref().is_some_and(|[start, end]| start.is_some() && end.is_none())
            });
            let open = last.and_then(|last| edges.iter().find(|(at, _)| *at == last as f64));
            if let Some((at, name)) = open {
                let x = within(area.left + band * at, half(name), start, whole.right);
                names.retain(|(other, own)| {
                    (x - other).abs() >= half(name) + half(own) + size * 0.7
                });
                names.push((x, name));
            }
            for (x, name) in names {
                let y = area.bottom + PAD + size * 0.9;
                self.svg.text(x, y, "middle", self.look.text, name);
            }
        } else {
            if dates.is_some() {
                // The end labels are centred on the ends of the axis.
                let half = |name: &String| text::width(name, size, false) / 2.0;
                let left = half(&names[0]).min(area.width() * 0.2);
                area.left = area.left.max(area.left - PAD * 2.0 + left);
                area.right -= half(&names[count - 1]).min(area.width() * 0.2);
            }
            (middles, band) = place(&area);
            // One long name leaves room for the others.
            let most = (area.width() * 0.4).max(band);
            let full = names;
            // Where they are all about as long, there are fewer of them and none is cut.
            let most = match self.spec.more.is_plain {
                true => {
                    let mut wide: Vec<f64> =
                        full.iter().map(|name| text::width(name, size, false)).collect();
                    wide.sort_by(f64::total_cmp);
                    most.max((wide[count / 2] * 1.2).min(area.width() * 0.7))
                }
                false => most,
            };
            // A year that is cut makes every year look alike, so then some names are left out and none is cut.
            let cuts_a_number = |name: &String| {
                let own = text::wrap(name, size, false, band - PAD, 2).join(" ");
                let words = own.split_whitespace().zip(name.split_whitespace());
                let mut cut = words.filter(|(shown, word)| shown != word).map(|(_, word)| word);
                cut.any(|word| word.contains(|c: char| c.is_ascii_digit()))
            };
            let names: Vec<String> =
                full.iter().map(|name| text::shorten(name, size, false, most)).collect();
            let widest = self.widest(&names);
            // The outermost labels stay inside the picture.
            let stand = |c: usize, name: &str| {
                within(middles[c], text::width(name, size, false) / 2.0, start, end)
            };
            let lines: Vec<(usize, Vec<String>)> = if dates.is_none()
                && band >= 44.0
                && widest > band - PAD
                && !full.iter().any(cuts_a_number)
            {
                let wrap = |c: usize| text::wrap(&full[c], size, false, band - PAD, 2);
                let mut lines: Vec<_> = (0..count).map(|c| (c, wrap(c))).collect();
                // Labels of the same make, such as `Jun 2026` and `Jul 2026`, all take two lines
                // when one has to.
                if full.iter().all(|name| name.split_whitespace().count() == 2) {
                    for (c, own) in lines.iter_mut().filter(|(_, own)| own.len() == 1) {
                        *own = full[*c].split_whitespace().map(str::to_string).collect();
                    }
                }
                lines
            } else {
                // Every second label, or every fifth: as many as stand clear of each other.
                let mut every = 1;
                let clear = |every: usize| {
                    let shown: Vec<usize> = (0..count).step_by(every).collect();
                    shown.windows(2).all(|pair| {
                        let widths = text::width(&names[pair[0]], size, false)
                            + text::width(&names[pair[1]], size, false);
                        stand(pair[1], &names[pair[1]]) - stand(pair[0], &names[pair[0]])
                            >= widths / 2.0 + size * 0.7
                    })
                };
                while every < count && !clear(every) {
                    every += 1;
                }
                let mut shown: Vec<usize> = (0..count).step_by(every).collect();
                if dates.is_some() && every > 1 {
                    // Dates that lie unevenly are taken one by one.
                    shown = Vec::new();
                    let mut taken = f64::MIN;
                    for (c, name) in names.iter().enumerate() {
                        let half = text::width(name, size, false) / 2.0;
                        if stand(c, name) - half >= taken + size * 0.7 {
                            taken = stand(c, name) + half;
                            shown.push(c);
                        }
                    }
                }
                shown.into_iter().map(|c| (c, vec![names[c].clone()])).collect()
            };
            let deep = lines.iter().map(|(_, l)| l.len()).max().unwrap_or(1) as f64;
            area.bottom -= size * (1.2 + (deep - 1.0) * 1.25) + PAD;
            for (c, lines) in lines {
                for (at, line) in lines.iter().enumerate() {
                    let y = area.bottom + PAD + size * (0.9 + at as f64 * 1.25);
                    self.svg.text(stand(c, line), y, "middle", self.look.text, line);
                }
            }
        }
        if let Some(scale) = &first_scale {
            self.rungs(area, scale, !hidden(value), false);
        }
        if let Some(scale) = &second_scale {
            if first_scale.is_none() {
                self.rungs(area, scale, false, false);
            }
            self.rungs(area, scale, !hidden(second), true);
        }
        let second_scale_shown = second_scale.is_some() && !hidden(second);
        let either = first_scale.clone().or(second_scale.clone()).expect("a chart has a series");
        let scales = [first_scale.unwrap_or(either.clone()), second_scale.unwrap_or(either)];
        // The second axis' labels stand between the plot and the end.
        let end = if second_scale_shown { area.right } else { end };
        let far = end;
        let end = if after > 0.0 { end.min(margin - PAD) } else { end };
        let room = Area { left: area.left, right: end, top: whole.top, bottom: area.bottom };
        if after > 0.0 && self.spec.more.ends != Ends::None {
            self.stands(Side::Legend, Area { left: margin - PAD, right: far, ..area });
        }
        for (part, axis, is_there, left, right) in [
            (Side::Value, value, has_first, whole.left + before, area.left),
            (Side::Second, second, has_second, area.right, margin - PAD),
        ] {
            if !is_there {
                continue;
            }
            if !hidden(axis) {
                // The outermost numbers stand half beside the plot.
                let half = size * 0.6;
                let (top, bottom) = ((area.top - half).max(whole.top), area.bottom + half);
                let bottom = bottom.min(whole.bottom);
                self.stands(part, Area { left, right, top, bottom });
            }
            // Its title stands above the plot.
            if let Some(words) = title(axis) {
                let wide = text::width(words, size, false).min(whole.width() * 0.48);
                let (left, right) = match part {
                    Side::Value => (whole.left, whole.left + wide),
                    _ => (whole.right - wide, whole.right),
                };
                let bottom = whole.top + size * 1.4;
                self.stands(part, Area { left, right, bottom, ..whole });
            }
        }
        let below = Area { left: area.left, right: area.right, top: area.bottom, ..whole };
        if !hidden(category) {
            self.stands(Side::Category, below);
        }
        Layout {
            plot: area,
            end,
            sideways,
            scales,
            middles,
            band,
            margin,
            far,
            whole: wide,
            room,
            arrows,
        }
    }

    /// A value in words. A step up of a waterfall says so with its sign, as does a column that is
    /// coloured by its own.
    fn words(&self, series: usize, at: usize, format: Option<&NumberFormat>) -> String {
        if self.has_lows(series) {
            return self.both_ends(series, at, |value| show(format, value));
        }
        self.signed(series, at, show(format, self.value(series, at)))
    }

    fn signed(&self, series: usize, at: usize, words: String) -> String {
        let is_more = self.number(series, at).is_some_and(|n| n > 0.0);
        let is_signed = match self.is_waterfall() {
            true => self.step(at) == Step::Up,
            false => sign_colors(self.spec, self.look, series).is_some(),
        };
        if is_signed && is_more && !words.starts_with('+') { format!("+{words}") } else { words }
    }

    /// Where each bar of a waterfall begins and ends. After a step that is not a number nobody knows the
    /// level, until the next total says it again.
    fn levels(&mut self, count: usize) -> Vec<Option<(f64, f64)>> {
        let totals = self.data.series.first().map(|s| s.totals.clone()).unwrap_or_default();
        let read = |at| match self.value(0, at) {
            value if unknown(value) => Value::Unknown,
            value => number(value).map_or(Value::Blank, Value::Known),
        };
        let values: Vec<Value> = (0..count).map(read).collect();
        let found = waterfall::levels(&values, &totals);
        if found.lost > 0 {
            let steps = match found.lost {
                1 => "1 step is".to_string(),
                n => format!("{n} steps are"),
            };
            self.out.notes.push(format!(
                "{steps} left out, because one before it is not a number and the level is not known."
            ));
        }
        if let Some((at, level)) = found.apart {
            let format = self.format(0);
            let level = show(format.as_ref(), &CellValue::Number(level));
            let own = show(format.as_ref(), self.value(0, at));
            self.out.notes.push(format!(
                "The steps before {} come to {level}, and its cell says {own}.",
                self.category(at)
            ));
        }
        found.levels
    }

    /// The thin lines from where one bar of a waterfall ends to where the next one begins.
    fn levels_between(&mut self, marks: &[Option<Reach>], layout: &Layout) {
        let (_, each) = self.slot(0, layout);
        let half = (each - if each > 6.0 { GAP } else { 0.0 }).max(0.75) / 2.0;
        for (c, pair) in marks.windows(2).enumerate() {
            let [Some(one), Some(_)] = pair else { continue };
            if !layout.scales[0].holds(one.to) {
                continue;
            }
            let y = layout.value(0, one.to);
            let (from, to) = (layout.middles[c] + half, layout.middles[c + 1] - half);
            self.svg.line((from, y), (to, y), self.look.axis);
        }
    }

    /// The line that marks grow from.
    fn base_line(&mut self, layout: &Layout) {
        let side = usize::from((0..self.spec.series.len()).all(|s| self.side(s) == 1));
        let at = layout.value(side, layout.scales[side].base());
        let (start, end) = if layout.sideways {
            (layout.plot.top, layout.plot.bottom)
        } else {
            (layout.plot.left, layout.plot.right)
        };
        self.svg.line(layout.at(start, at), layout.at(end, at), self.look.axis);
    }

    /// A column's place across its band: the offset of its middle from the band's, and its width.
    fn slot(&self, series: usize, layout: &Layout) -> (f64, f64) {
        let columns: Vec<usize> =
            (0..self.spec.series.len()).filter(|&s| self.kind(s) == Kind::Column).collect();
        let is_one = self.stacked() || self.spec.more.dots || self.spec.more.mirror;
        let beside = if is_one { 1 } else { columns.len().max(1) };
        let at = if is_one { 0 } else { columns.iter().position(|&s| s == series).unwrap_or(0) };
        let each = (layout.band / (beside as f64 + self.look.gap)).min(WIDEST);
        ((at as f64 - (beside as f64 - 1.0) / 2.0) * each, each)
    }

    fn columns(&mut self, series: usize, all: &[Vec<Option<Reach>>], layout: &Layout) {
        let side = self.side(series);
        let base = layout.scales[side].base();
        let (offset, each) = self.slot(series, layout);
        // The space between neighbours comes out of the columns, unless they are only hairlines.
        let gap = if each > 6.0 { GAP } else { 0.0 };
        let width = (each - gap).max(0.75);
        for (c, reach) in all[series].iter().enumerate() {
            let Some(reach) = reach else { continue };
            let has_from = self.stacked() || self.is_waterfall() || self.has_lows(series);
            let grows_from = if has_from { reach.from } else { base };
            let from = layout.value(side, grows_from);
            let to = layout.value(side, reach.to);
            let length = (to - from).abs();
            if length < 0.05 {
                continue;
            }
            let middle = layout.middles[c] + offset;
            // Only the outer end is round, and in a stack only the last one's.
            let outer = !self.stacked()
                || !(series + 1..all.len()).any(|s| {
                    all[s][c].is_some_and(|r| {
                        r.to != r.from && (r.to < r.from) == (reach.to < reach.from)
                    })
                });
            // A step of a waterfall ends in a line to the next one, which a round corner would miss.
            let radius =
                if outer && !self.is_waterfall() { 4f64.min(width / 2.0).min(length) } else { 0.0 };
            // A stack's parts part where they meet, not at the base.
            let inner =
                if self.stacked() && reach.from != 0.0 && length > gap * 2.0 { gap } else { 0.0 };
            let way = (to - from).signum();
            let (from, near, far) = (from + inner * way, to - radius * way, to);
            let (a, b) = (middle - width / 2.0, middle + width / 2.0);
            let point = |along, value| {
                let (x, y) = layout.at(along, value);
                format!("{} {}", n(x), n(y))
            };
            let color = self.point_color(series, c);
            if !self.spec.more.callouts.is_empty() {
                let (p, q) = (layout.at(a, from), layout.at(b, to));
                self.solid.push(Area {
                    left: p.0.min(q.0),
                    right: p.0.max(q.0),
                    top: p.1.min(q.1),
                    bottom: p.1.max(q.1),
                });
            }
            // Both ends say something, so both are round.
            if self.has_lows(series) {
                let (p, q) = (layout.at(a, from), layout.at(b, to));
                self.svg.raw(&format!(
                    r#"<rect data-at="{c}" x="{}" y="{}" width="{}" height="{}" rx="{}" fill="{color}"/>"#,
                    n(p.0.min(q.0)),
                    n(p.1.min(q.1)),
                    n((p.0 - q.0).abs()),
                    n((p.1 - q.1).abs()),
                    n(radius)
                ));
                continue;
            }
            self.svg.raw(&format!(
                r#"<path data-at="{c}" d="M{}L{}Q{} {}L{}Q{} {}L{}Z" fill="{color}"/>"#,
                point(a, from),
                point(a, near),
                point(a, far),
                point(a + radius, far),
                point(b - radius, far),
                point(b, far),
                point(b, near),
                point(b, from)
            ));
        }
    }

    /// A line, and for an area the fill below it, broken where there is no number.
    fn curve(&mut self, series: usize, marks: &[Option<Reach>], layout: &Layout, filled: bool) {
        let side = self.side(series);
        let color = self.color(series);
        let base = layout.scales[side].base();
        let runs = runs(marks);
        let path = |points: &mut dyn Iterator<Item = (f64, f64)>| {
            let mut out = String::new();
            for (x, y) in points {
                let _ = write!(out, "{}{} {}", if out.is_empty() { 'M' } else { 'L' }, n(x), n(y));
            }
            out
        };
        let reach = |c: usize| marks[c].expect("a run holds only points with a mark");
        let curve = self.spec.series[series].curve;
        let ends = (layout.plot.left, layout.plot.right);
        for run in runs.iter().filter(|run| !run.is_empty()) {
            let tops = |c: &usize| layout.at(layout.middles[*c], layout.beyond(side, reach(*c).to));
            if run.len() == 1 && !filled {
                continue;
            }
            if filled {
                let stacked = self.stacked();
                let from = |c: &usize| if stacked { reach(*c).from } else { base };
                let lower = |c: &usize| layout.at(layout.middles[*c], layout.beyond(side, from(c)));
                let above = ways::along(run.iter().map(tops).collect(), curve, ends);
                let below = ways::along(run.iter().map(lower).collect(), curve, ends);
                let outline = path(&mut above.into_iter().chain(below.into_iter().rev()));
                let strength = if stacked { 0.75 } else { 0.14 };
                self.svg.raw(&format!(
                    r#"<path d="{outline}Z" fill="{color}" fill-opacity="{strength}"/>"#
                ));
            }
            let line = ways::along(run.iter().map(tops).collect(), curve, ends);
            let line = path(&mut line.into_iter());
            // Between the bands of a stack the line is the space that separates them.
            let stroke = if filled && self.stacked() { self.look.surface } else { color };
            self.svg.raw(&format!(
                r#"<path d="{line}" stroke="{stroke}" stroke-width="{}" stroke-linejoin="round" stroke-linecap="round"{}/>"#,
                n(self.look.line_width),
                if self.spec.series[series].dashed { r#" stroke-dasharray="6 5""# } else { "" }
            ));
        }
    }

    /// Points that need a mark of their own: one with no neighbour, which has no line, and one that
    /// stands out.
    fn dots(&mut self, series: usize, marks: &[Option<Reach>], layout: &Layout) {
        let side = self.side(series);
        let is_end =
            |c: usize| self.spec.more.ends == Ends::Both && (c == 0 || c + 1 == marks.len());
        let lit =
            |c: usize| is_end(c) || self.spec.series[series].highlight.contains(&(c as u32 + 1));
        let alone: Vec<usize> = runs(marks).iter().filter(|r| r.len() == 1).map(|r| r[0]).collect();
        let dots: Vec<(usize, f64, bool)> = (0..marks.len())
            .filter(|c| lit(*c) || alone.contains(c))
            .filter_map(|c| Some((c, marks[c]?.to, lit(c))))
            .filter(|(_, to, _)| layout.scales[side].holds(*to))
            .collect();
        if dots.is_empty() {
            return;
        }
        self.svg.open(series);
        for (c, to, lit) in dots {
            let (x, y) = layout.at(layout.middles[c], layout.value(side, to));
            let fill =
                if lit && !is_end(c) { self.point_color(series, c) } else { self.color(series) };
            self.svg.dot(x, y, 4.0, fill, self.look.surface);
        }
        self.svg.close();
    }

    /// Notes where the marks of an upright, unstacked chart stand, for labels to keep clear of.
    fn take_marks(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        for (s, marks) in marks.iter().enumerate() {
            let side = self.side(s);
            if self.kind(s) == Kind::Column {
                let (offset, each) = self.slot(s, layout);
                let base = layout.value(side, layout.scales[side].base());
                for (c, reach) in marks.iter().enumerate() {
                    let Some(reach) = reach else { continue };
                    let base = if self.is_waterfall() || self.has_lows(s) {
                        layout.value(side, reach.from)
                    } else {
                        base
                    };
                    let (middle, to) = (layout.middles[c] + offset, layout.value(side, reach.to));
                    let (left, right) = (middle - each / 2.0, middle + each / 2.0);
                    let (top, bottom) = (base.min(to), base.max(to));
                    self.taken.take(By::Column(s, c), Area { left, right, top, bottom });
                }
                continue;
            }
            // A line is taken piece by piece, each a small box.
            const PIECE: f64 = 12.0;
            let point =
                |c: usize| (layout.middles[c], layout.value(side, marks[c].expect("in a run").to));
            for run in runs(marks) {
                let ends = run.iter().zip(run.iter().skip(1).chain(run.last()));
                for (&from, &to) in ends {
                    let ((x0, y0), (x1, y1)) = (point(from), point(to));
                    let pieces = ((x1 - x0).abs().max((y1 - y0).abs()) / PIECE).ceil().max(1.0);
                    for piece in 0..pieces as usize {
                        let at = |part: f64| (x0 + (x1 - x0) * part, y0 + (y1 - y0) * part);
                        let (a, b) = (at(piece as f64 / pieces), at((piece as f64 + 1.0) / pieces));
                        let place = Area {
                            left: a.0.min(b.0) - 1.0,
                            right: a.0.max(b.0) + 1.0,
                            top: a.1.min(b.1) - 1.0,
                            bottom: a.1.max(b.1) + 1.0,
                        };
                        self.taken.take(By::Line(s), place);
                    }
                }
            }
        }
    }

    /// A label that would lie on another mark or label is left out: the pointer and the table still
    /// have its value.
    fn value_labels(
        &mut self,
        series: usize,
        marks_of: &[Vec<Option<Reach>>],
        layout: &Layout,
        found: &mut Room,
    ) {
        let marks = &marks_of[series];
        let size = self.look.size;
        let side = self.side(series);
        let kind = self.kind(series);
        let (offset, each) =
            if kind == Kind::Column { self.slot(series, layout) } else { (0.0, layout.band) };
        for (c, reach) in marks.iter().enumerate() {
            let Some(reach) = reach else { continue };
            if self.spec.series[series].labels_at.as_ref().is_some_and(|at| !at.contains(&c)) {
                continue;
            }
            let label = match reach.share {
                Some(part) => share(part, 1.0),
                None if self.has_lows(series) => {
                    self.both_ends(series, c, |value| self.label(series, value))
                }
                None => self.signed(series, c, self.label(series, self.value(series, c))),
            };
            let wide = text::width(&label, size, false);
            let along = layout.middles[c] + offset;
            // A mark that is cut does not end where its label would stand.
            if !layout.scales[side].holds(reach.to) {
                continue;
            }
            let to = layout.value(side, reach.to);
            if self.stacked() {
                // Inside its own part, or not at all: the pointer and the table still have it.
                let from = layout.value(side, reach.from);
                let (across, length) = ((from + to) / 2.0, (to - from).abs());
                let (room, depth) = if layout.sideways { (length, each) } else { (each, length) };
                if wide + 6.0 > room || size + 4.0 > depth {
                    // A part of nothing has no room at any size.
                    if kind == Kind::Column && length > 0.0 {
                        let is_thin =
                            if layout.sideways { size + 4.0 > each } else { wide + 6.0 > each };
                        found.none(is_thin, layout.sideways);
                    }
                    continue;
                }
                let (x, y) = layout.at(along, across);
                // The bands of an area end at its first and last point, with no room beside them.
                if kind == Kind::Area && (c == 0 || c + 1 == marks.len()) {
                    continue;
                }
                let fill = match kind {
                    Kind::Area => crate::mix(self.color(series), self.look.surface, 0.25),
                    _ => self.point_color(series, c),
                };
                found.is_shown = true;
                self.write_label(x, y + size * 0.35, "middle", ink(fill), &label);
            } else if layout.sideways {
                if size > each + 2.0 {
                    found.none(true, true);
                    continue;
                }
                let side_of_dots = self.outer(marks_of, series, c);
                if side_of_dots == Some(Outer::Between) {
                    continue;
                }
                let back = match side_of_dots {
                    Some(outer) => outer == Outer::Least,
                    None => reach.to < layout.scales[side].base(),
                };
                let to = match self.spec.more.dots {
                    true => to + if back { -ways::DOT } else { ways::DOT },
                    false => to,
                };
                let (left, right) = (to - PAD - wide, to + PAD + wide);
                if !self.spec.more.callouts.is_empty() || !self.spec.more.compares.is_empty() {
                    let (left, right) = if back { (left, to) } else { (to, right) };
                    let half = size * 0.6;
                    self.solid.push(Area { left, right, top: along - half, bottom: along + half });
                }
                let crossed = |line: &crate::RuleLine| {
                    let at = layout.value(line.side, line.at);
                    left - 2.0 < at && at < right + 2.0
                };
                if self.spec.more.lines.iter().any(crossed) && !back && right <= layout.end {
                    let (x, y) = (to + PAD - 2.0, along - size * 0.7);
                    self.svg.plate(x, y, wide + 4.0, size * 1.4, self.look.surface);
                }
                if back && left > layout.plot.left {
                    self.write_label(to - PAD, along + size * 0.35, "end", self.look.text, &label);
                } else if self.spec.more.dots && (back || right > layout.end) {
                    continue;
                } else if !back && right <= layout.end {
                    self.write_label(
                        to + PAD,
                        along + size * 0.35,
                        "start",
                        self.look.text,
                        &label,
                    );
                } else if (to - layout.value(side, layout.scales[side].base())).abs()
                    > wide + PAD * 2.0
                {
                    let color = ink(self.point_color(series, c));
                    let (x, anchor) = if back { (to + PAD, "start") } else { (to - PAD, "end") };
                    self.write_label(x, along + size * 0.35, anchor, color, &label);
                }
            } else {
                let base = layout.scales[side].base();
                let start =
                    if self.is_waterfall() || self.has_lows(series) { reach.from } else { base };
                let below = reach.to < start;
                let dot = if self.spec.more.dots { ways::DOT } else { 0.0 };
                let (above_it, below_it) = (to - LABEL_GAP - dot, to + size + 3.0 + dot);
                let column = kind == Kind::Column;
                let mut color = self.look.text;
                let y = if !below {
                    above_it.max(size)
                } else if below_it <= layout.plot.bottom {
                    below_it
                } else if column {
                    // No room before the names below: inside the column's end, if that is deep enough.
                    if to - layout.value(side, start) < size * 1.6 || wide > each {
                        continue;
                    }
                    color = ink(self.point_color(series, c));
                    above_it
                } else {
                    above_it
                };
                let half = wide / 2.0;
                let along = within(along, half, layout.plot.left, layout.end);
                let own = Area {
                    left: along - half,
                    right: along + half,
                    top: y - size,
                    bottom: y + 2.0,
                };
                if self.taken.hits(own, |by| match by {
                    By::Label => true,
                    By::Line(s) => s != series,
                    By::Column(s, at) => column && (s, at) != (series, c),
                }) {
                    continue;
                }
                if !column && self.taken.hits(own, |by| matches!(by, By::Column(..))) {
                    // A line's label in front of a column gets the surface behind it.
                    self.svg.plate(
                        own.left - 3.0,
                        own.top,
                        wide + 6.0,
                        size + 3.0,
                        self.look.surface,
                    );
                }
                self.taken.take(By::Label, own);
                self.solid.push(own);
                self.write_label(along, y, "middle", color, &label);
            }
        }
    }

    fn spots(&mut self, marks: &[Vec<Option<Reach>>], layout: &Layout) {
        let count = layout.middles.len();
        let formats: Vec<Option<NumberFormat>> = (0..marks.len()).map(|s| self.format(s)).collect();
        let slots: Vec<f64> = (0..marks.len())
            .map(|s| if self.kind(s) == Kind::Column { self.slot(s, layout).0 } else { 0.0 })
            .collect();
        let shown: Vec<usize> = (0..count).step_by(count.div_ceil(MOST_SPOTS)).collect();
        let (start, end) = if layout.sideways {
            (layout.plot.top, layout.plot.bottom)
        } else {
            (layout.plot.left, layout.plot.right)
        };
        for (at, &c) in shown.iter().enumerate() {
            let middle = layout.middles[c];
            // Halfway to each neighbour.
            let from = if at == 0 { start } else { (layout.middles[shown[at - 1]] + middle) / 2.0 };
            let to = shown.get(at + 1).map_or(end, |&next| (layout.middles[next] + middle) / 2.0);
            let values =
                (0..marks.len()).filter(|&s| *self.value(s, c) != CellValue::Blank).map(|s| {
                    let reach = marks[s][c];
                    SpotValue {
                        entry: if self.is_waterfall() { self.step(c) as usize } else { s },
                        text: self.words(s, c, formats[s].as_ref()),
                        share: reach.and_then(|r| r.share).map(|part| share(part, 1.0)),
                        at: reach.map(|r| {
                            layout.at(middle + slots[s], layout.value(self.side(s), r.to))
                        }),
                        color: sign_colors(self.spec, self.look, s)
                            .filter(|_| self.number(s, c).is_some_and(|n| n < 0.0))
                            .map(|(_, below)| hex(below)),
                        name: None,
                    }
                });
            let mut values: Vec<SpotValue> = values.collect();
            for s in 0..marks.len() {
                let target = self.data.series.get(s).and_then(|series| series.targets.get(c));
                if let Some(target) = target.filter(|target| **target != CellValue::Blank) {
                    let at = number(target)
                        .map(|n| layout.at(middle + slots[s], layout.value(self.side(s), n)));
                    values.push(SpotValue {
                        entry: marks.len(),
                        text: show(formats[s].as_ref(), target),
                        at,
                        ..SpotValue::default()
                    });
                }
            }
            let mut spot = Spot { label: self.category(c), index: c, values, ..Spot::default() };
            if layout.sideways {
                (spot.x, spot.width) = (layout.plot.left, layout.plot.width());
                (spot.y, spot.height) = (from, to - from);
            } else {
                (spot.x, spot.width) = (from, to - from);
                (spot.y, spot.height) = (layout.plot.top, layout.plot.height());
            }
            self.out.spots.push(spot);
        }
        self.out.nearest = true;
        self.out.skipped = count - shown.len();
    }
}

/// Whether the values that somebody asked for found room on their bars.
#[derive(Default)]
struct Room {
    is_shown: bool,
    is_too_narrow: bool,
    is_too_low: bool,
}

impl Room {
    /// A value that is left out: because its bar is too thin for it, or because of the bar's length.
    fn none(&mut self, is_thin: bool, sideways: bool) {
        // Bars that lie down get thicker as the chart gets taller.
        let narrow = is_thin != sideways;
        self.is_too_narrow |= narrow;
        self.is_too_low |= !narrow;
    }

    /// What to say where not one of them is there. A few are seen to be missing.
    fn note(&self) -> Option<&'static str> {
        match self {
            Self { is_shown: true, .. } => None,
            Self { is_too_narrow: true, .. } => Some("Wider, this chart shows its values."),
            Self { is_too_low: true, .. } => Some("Taller, this chart shows its values."),
            _ => None,
        }
    }
}

/// Bars that stand together, under one name.
struct Group {
    name: String,
    from: usize,
    to: usize,
}

/// The room between two groups, as a share of that of a bar.
const APART: f64 = 0.6;

/// How wide the place of a bar is, and the middle of each, along an axis from `start`.
fn in_groups(groups: &[Group], count: usize, start: f64, length: f64) -> (f64, Vec<f64>) {
    let band = length / (count as f64 + groups.len().saturating_sub(1) as f64 * APART);
    let before = |c: usize| groups.iter().skip(1).filter(|one| one.from <= c).count() as f64;
    let middle = |c: usize| start + band * (c as f64 + 0.5 + before(c) * APART);
    (band, (0..count).map(middle).collect())
}

/// The stretches of points that follow each other without a gap.
fn runs(marks: &[Option<Reach>]) -> Vec<Vec<usize>> {
    let mut runs: Vec<Vec<usize>> = vec![Vec::new()];
    for (c, mark) in marks.iter().enumerate() {
        match mark {
            Some(_) => runs.last_mut().expect("never empty").push(c),
            None => runs.push(Vec::new()),
        }
    }
    runs.retain(|run| !run.is_empty());
    runs
}

/// The middle for something `half` as wide on each side, moved to lie between two ends if it fits.
fn within(middle: f64, half: f64, start: f64, end: f64) -> f64 {
    if half * 2.0 > end - start {
        (start + end) / 2.0
    } else {
        middle.clamp(start + half, end - half)
    }
}

/// Text on a fill: near black or white, whichever reads better.
pub fn ink(fill: canvas_values::style::Rgb) -> canvas_values::style::Rgb {
    use canvas_values::style::Rgb;
    let (dark, light) = (Rgb(31, 30, 28), Rgb(255, 255, 255));
    let contrast = canvas_values::color::contrast;
    if contrast(dark, fill) > contrast(light, fill) { dark } else { light }
}
