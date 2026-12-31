//! What a chart is, without its numbers and without where they come from. Each canvas makes one from its own file.

use std::collections::BTreeMap;

use canvas_chart_callouts::Callout;
use canvas_values::Color;
use canvas_values::files::{Axes, AxisSide, ChartKind, Legend, SeriesKind, Way};
use serde::{Deserialize, Serialize};

use crate::compares::Compare;
use crate::scale::Short;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartSpec {
    #[serde(rename = "type")]
    pub kind: ChartKind,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub subtitle: Option<String>,
    /// How each series is drawn, in the order of those in `ChartData`.
    pub series: Vec<SeriesSpec>,
    #[serde(default)]
    pub axes: Option<Axes>,
    #[serde(default)]
    pub legend: Option<Legend>,
    #[serde(default)]
    pub source: Option<String>,
    /// What a screen reader says. Without it, the title.
    #[serde(default)]
    pub alt: Option<String>,
    #[serde(skip)]
    pub more: More,
}

/// What only the shared settings can ask for (`file.rs`). A chart from anywhere else has none of it, and looks as it
/// always did.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct More {
    pub ends: Ends,
    pub lines: Vec<RuleLine>,
    /// Their points are places in the data that is drawn.
    pub callouts: Vec<Callout>,
    /// Arrows from one point to another.
    pub compares: Vec<Compare>,
    /// The sum of each stack, above it.
    pub totals: bool,
    /// Categories that stand for all others together, which step back.
    pub rest: Vec<usize>,
    /// The whole of a doughnut, in its middle.
    pub center: bool,
    /// What the labels of a pie say. Without it, the share.
    pub says: Vec<Says>,
    /// How each value axis writes its numbers.
    pub short: [Option<Short>; 2],
    /// What the numbers of a scatter and of bubbles are called: across, up and the size.
    pub names: Option<[String; 3]>,
    /// The values come from no cells, so a note about them does not speak of any.
    pub is_plain: bool,
    /// What the targets are called.
    pub target: String,
    /// Dots in place of bars.
    pub dots: bool,
    /// The first of two series goes the other way.
    pub mirror: bool,
    /// What each value axis has to hold beside its own values, so that several charts have one scale.
    pub spans: [Option<(f64, f64)>; 2],
    /// Where the value axis begins and ends, whatever its values and its own settings say.
    pub scale: Option<(f64, f64)>,
}

/// The least and the greatest of two spans together.
pub(crate) fn joined(one: Option<(f64, f64)>, other: Option<(f64, f64)>) -> Option<(f64, f64)> {
    match (one, other) {
        (Some(a), Some(b)) => Some((a.0.min(b.0), a.1.max(b.1))),
        (one, other) => one.or(other),
    }
}

/// The way from one point of a line to the next.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Curve {
    #[default]
    Straight,
    Smooth,
    /// Each value is level, as wide as its place.
    Steps,
}

/// Which ends of lines have the name of their series.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Ends {
    #[default]
    None,
    Right,
    /// Before and after: the values at both ends, and the names at the right one.
    Both,
}

/// A line across the plot at a value.
#[derive(Clone, Debug, PartialEq)]
pub struct RuleLine {
    pub at: f64,
    /// Which value axis it is on.
    pub side: usize,
    pub text: String,
    /// What it says where there is little room: its number.
    pub short: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Says {
    Value,
    Share,
    Name,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SeriesSpec {
    /// Combo charts only.
    #[serde(rename = "as")]
    pub drawn_as: Option<SeriesKind>,
    pub axis: Option<AxisSide>,
    pub color: Option<Color>,
    pub labels: bool,
    /// The points to stand out, counted from 1.
    pub highlight: Vec<u32>,
    /// The colours of a pie's slices that have one of their own, by their place from 1.
    pub slices: BTreeMap<u32, Color>,
    /// The direction that is good. A waterfall takes up unless it says down, as for costs. Columns and bars
    /// that say it are coloured as good on one side of zero and as bad on the other.
    pub good: Option<Way>,
    /// Only these points have a label, by their place from 0.
    #[serde(skip)]
    pub labels_at: Option<Vec<usize>>,
    #[serde(skip)]
    pub dashed: bool,
    #[serde(skip)]
    pub curve: Curve,
}
