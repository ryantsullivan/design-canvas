//! How charts look where the chart itself does not say. A brand kit has it.

use canvas_values::Color;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    /// Also the theme of every export.
    Light,
    Dark,
}

impl Theme {
    pub const ALL: [Theme; 2] = [Theme::Light, Theme::Dark];
}

/// How charts look where the chart itself does not say.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartStyle {
    /// Series colours, in order.
    pub palette: Vec<Color>,
    /// A point that stands out, and the others beside it.
    pub highlight: Color,
    pub muted: Color,
    /// Labels, axis titles and the legend.
    pub text: Color,
    pub title: TitleStyle,
    /// The category axis line.
    pub axis: Color,
    /// `None` draws no gridlines.
    pub gridlines: Option<Color>,
    /// Text size in points.
    pub size: f64,
    /// Points.
    pub line_width: f64,
    /// The gap between groups of columns, as a percentage of a column's width, as in Excel.
    pub gap: u16,
    pub legend: Legend,
    /// Above this many series, audit suggests splitting the chart.
    pub max_series: u16,
}

impl Default for ChartStyle {
    /// For a kit that says nothing of charts: its colours by the names that every kit has.
    fn default() -> Self {
        let token = Color::token;
        Self {
            palette: (1..=6).map(|n| token(&format!("chart-{n}"))).collect(),
            highlight: token("accent"),
            muted: token("border-strong"),
            text: token("text-muted"),
            title: TitleStyle { bold: true, size: 12.0, color: token("text") },
            axis: token("border-strong"),
            gridlines: Some(token("border")),
            size: 9.0,
            line_width: 2.0,
            gap: 60,
            legend: Legend::Bottom,
            max_series: 6,
        }
    }
}

/// How a chart's title is written.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TitleStyle {
    pub bold: bool,
    /// In points.
    pub size: f64,
    pub color: Color,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Legend {
    None,
    Top,
    Right,
    Bottom,
}
