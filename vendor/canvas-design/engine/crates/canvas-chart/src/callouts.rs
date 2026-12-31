//! Draws the callouts, whose points and words `canvas-chart-callouts` finds.

use canvas_chart_callouts::{Area as Box, Form, Scene, Why, place};
use canvas_values::files::ChartKind;
use serde::Serialize;

use crate::{Area, Canvas, text};

/// A callout on the picture.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Placed {
    pub id: String,
    /// All that it says, also when there is only room for its number or a dot.
    pub text: String,
    /// Whether all of it is on the picture.
    pub full: bool,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Which category it is about.
    pub index: usize,
}

/// A callout that is not on the picture, with the reason as a sentence.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Hidden {
    pub id: String,
    pub why: String,
}

impl Canvas<'_> {
    /// Where the point of a callout is.
    pub(crate) fn tip(
        &self,
        category: usize,
        series: Option<usize>,
        is_sideways: bool,
    ) -> Option<(f64, f64)> {
        if let Some(tip) = self.tips.get(category) {
            return *tip;
        }
        let spots = self.out.spots.iter().filter(|spot| spot.index == category);
        let values = spots.flat_map(|spot| &spot.values);
        let is_own = |entry: usize| match series {
            _ if self.is_waterfall() || self.spec.kind == ChartKind::Funnel => true,
            Some(series) => entry == series,
            None => entry < self.spec.series.len(),
        };
        // The whole of a stack ends where its last part does.
        let ends = values.filter(|value| is_own(value.entry)).filter_map(|value| value.at);
        match is_sideways {
            true => ends.reduce(|a, b| if b.0 > a.0 { b } else { a }),
            false => ends.reduce(|a, b| if b.1 < a.1 { b } else { a }),
        }
    }

    pub(crate) fn callouts(&mut self, room: Area, is_sideways: bool) {
        let callouts = &self.spec.more.callouts;
        if callouts.is_empty() {
            return;
        }
        let tips: Vec<Option<(f64, f64)>> = callouts
            .iter()
            .map(|one| self.tip(one.found.category, one.found.series, is_sideways))
            .collect();
        let size = self.look.size;
        let plain = |a: &Area| Box { left: a.left, top: a.top, right: a.right, bottom: a.bottom };
        let taken: Vec<Box> = self.solid.iter().map(plain).collect();
        let scene = Scene {
            room: plain(&room),
            taken: &taken,
            size,
            width: &|words| text::width(words, size, true),
            is_sideways,
        };
        let (placed, hidden) = place(callouts, &tips, &scene);
        self.out.hidden.extend(
            hidden.into_iter().map(|one| Hidden { why: Why::message(&one.why), id: one.id }),
        );
        let (ink, surface) = (self.look.title.0, self.look.surface);
        for one in placed {
            let callout = &callouts[one.callout];
            let Some(tip) = tips[one.callout] else { continue };
            let area = one.area;
            if let Some((from, to)) = one.line {
                self.svg.leader(from, to, self.look.text);
            }
            if one.form == Form::Dot {
                let middle = ((area.left + area.right) / 2.0, (area.top + area.bottom) / 2.0);
                self.svg.pin(&callout.id, middle, size * 0.32, ink, surface);
            } else {
                self.svg.pin(&callout.id, tip, 2.5, ink, surface);
                self.svg.plate(area.left, area.top, area.width(), area.height(), surface);
                let middle = (area.left + area.right) / 2.0;
                for (at, line) in one.lines.iter().enumerate() {
                    let y = area.top + size * (0.35 + 1.3 * at as f64 + 0.98);
                    self.svg.styled(middle, y, "middle", ink, line, size, true);
                }
            }
            self.out.callouts.push(Placed {
                id: callout.id.clone(),
                text: callout.text.clone(),
                full: one.form == Form::Full,
                x: area.left,
                y: area.top,
                width: area.width(),
                height: area.height(),
                index: callout.found.category,
            });
        }
    }
}
