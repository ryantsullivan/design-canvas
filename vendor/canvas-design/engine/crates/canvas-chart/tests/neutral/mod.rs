//! A made-up kit to draw with: the neutral colours and a chart style with a palette of its own.

use std::collections::BTreeMap;

use canvas_chart::{ChartStyle, Look, Theme};
use canvas_values::Rgb;

#[derive(serde::Deserialize)]
struct Kit {
    font: String,
    charts: ChartStyle,
    light: BTreeMap<String, String>,
    dark: BTreeMap<String, String>,
}

pub fn look(theme: Theme) -> Look {
    let kit: Kit = serde_json::from_str(include_str!("kit.json")).unwrap();
    let colors = if theme == Theme::Dark { kit.dark } else { kit.light };
    let colors: BTreeMap<String, Rgb> =
        colors.into_iter().map(|(name, hex)| (name, hex.parse().unwrap())).collect();
    Look::new(&kit.charts, &kit.font, &colors, theme)
}
