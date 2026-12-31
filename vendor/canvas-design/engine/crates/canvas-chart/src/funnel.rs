//! A funnel: how many are left at each stage, and which part of the first that is.

use canvas_values::CellValue;

use crate::axes::PAD;
use crate::plot::ink;
use crate::svg::n;
use crate::{Area, Canvas, Spot, SpotValue, share, show, text, unknown};

impl Canvas<'_> {
    /// Returns false when its words leave no room for the bars.
    pub(crate) fn funnel(&mut self, area: Area) -> bool {
        let count = self.count();
        let size = self.look.size;
        let format = self.format(0);
        let words: Vec<String> =
            (0..count).map(|c| show(format.as_ref(), self.value(0, c))).collect();
        let most = (0..count).filter_map(|c| self.number(0, c)).fold(0.0, f64::max);
        let is_below = (0..count).any(|c| self.number(0, c).is_some_and(|n| n < 0.0));
        if is_below || most <= 0.0 {
            let why = match is_below {
                true => "A stage is below zero, which a funnel cannot show.",
                false => "The stages come to nothing, so there is nothing to draw.",
            };
            self.nothing(area, why);
            return true;
        }
        let is_bare = self.spec.axes.as_ref().and_then(|axes| axes.category.as_ref());
        let is_bare = is_bare.is_some_and(|axis| axis.hidden);
        let names: Vec<String> = (0..count).map(|c| self.category(c)).collect();
        let (mut left, mut right) = (area.left, area.right);
        if !is_bare {
            left += self.widest(&names).min(area.width() * 0.35) + PAD * 1.5;
            right -= text::width("100%", size, false) + PAD * 1.5;
        }
        let plot = Area { left, right, ..area };
        let band = plot.height() / count as f64;
        if !is_bare && (!plot.is_enough() || band < size * 1.2) {
            return false;
        }
        let first = self.number(0, 0).filter(|n| *n > 0.0);
        let height = (band - 3.0).max(band * 0.7).min(56.0);
        self.svg.open(0);
        for c in 0..count {
            let middle = plot.top + band * (c as f64 + 0.5);
            let value = self.number(0, c);
            let part = value.zip(first).map(|(n, first)| share(n, first));
            let wide = value.map(|n| n / most * plot.width());
            let x = (plot.left + plot.right) / 2.0;
            if let Some(wide) = wide {
                let fill = self.point_color(0, c);
                let wide = wide.max(1.0);
                self.svg.raw(&format!(
                    r#"<rect data-at="{c}" x="{}" y="{}" width="{}" height="{}" rx="3" fill="{fill}"/>"#,
                    n(x - wide / 2.0),
                    n(middle - height / 2.0),
                    n(wide),
                    n(height)
                ));
                let label = self.label(0, self.value(0, c));
                let own = text::width(&label, size, false);
                if size + 2.0 <= height && own <= plot.width() {
                    if own + PAD * 2.0 <= wide {
                        self.write_label(x, middle + size * 0.35, "middle", ink(fill), &label);
                    } else if x + wide / 2.0 + PAD + own <= plot.right {
                        let x = x + wide / 2.0 + PAD;
                        self.write_label(x, middle + size * 0.35, "start", self.look.text, &label);
                    }
                }
                self.solid.push(Area {
                    left: x - wide / 2.0,
                    right: x + wide / 2.0,
                    top: middle - height / 2.0,
                    bottom: middle + height / 2.0,
                });
            }
            if !is_bare {
                let name = text::shorten(&names[c], size, false, left - PAD * 1.5 - area.left);
                let y = middle + size * 0.35;
                self.svg.text(left - PAD * 1.5, y, "end", self.look.text, &name);
                if let Some(part) = &part {
                    self.svg.text(area.right, y, "end", self.look.text, part);
                }
            }
            let at = wide.map(|wide| (x + wide / 2.0, middle));
            let has_value = *self.value(0, c) != CellValue::Blank;
            self.out.spots.push(Spot {
                x: plot.left,
                y: middle - band / 2.0,
                width: plot.width(),
                height: band,
                label: names[c].clone(),
                index: c,
                values: has_value
                    .then(|| SpotValue {
                        text: words[c].clone(),
                        share: part,
                        at,
                        ..SpotValue::default()
                    })
                    .into_iter()
                    .collect(),
                made: false,
            });
        }
        self.svg.close();
        self.out.nearest = true;
        let is_unknown = (0..count).any(|c| unknown(self.value(0, c)));
        if first.is_none() && !is_unknown {
            self.out.notes.push("The first stage is empty, so there are no shares.".into());
        }
        self.callouts(Area { right: area.right, ..plot }, true);
        true
    }
}
