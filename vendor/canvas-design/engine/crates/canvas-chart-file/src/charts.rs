//! Every chart a person can pick, and the kinds of drawing they come down to.

use serde_json::Value;

use crate::file::{Fields, get, set};
use crate::settings::Office;

macro_rules! kinds {
    ($($(#[$meta:meta])* $kind:ident $word:literal $label:literal,)*) => {
        /// A way to draw. Many charts are one of these with a setting or two: a histogram is columns.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        pub enum Kind { $($(#[$meta])* $kind),* }

        impl Kind {
            pub const ALL: &'static [Kind] = &[$(Kind::$kind),*];
            /// The word for each in a file, and what a menu calls it.
            pub const WORDS: &'static [(&'static str, &'static str)] = &[$(($word, $label)),*];

            pub fn word(self) -> &'static str {
                match self { $(Kind::$kind => $word),* }
            }

            pub fn from_word(word: &str) -> Option<Self> {
                match word { $($word => Some(Kind::$kind),)* _ => None }
            }
        }
    };
}

kinds! {
    Column "column" "Columns",
    Bar "bar" "Bars",
    Line "line" "Line",
    Area "area" "Area",
    Combo "combo" "Columns and a line",
    Pie "pie" "Pie",
    Doughnut "doughnut" "Doughnut",
    Waterfall "waterfall" "Waterfall",
    Funnel "funnel" "Funnel",
    Scatter "scatter" "Scatter",
    Bubble "bubble" "Bubbles",
    Table "table" "Table",
    CrossTab "cross-tab" "Cross-tab",
    HeatTable "heat-table" "Heat table",
    BigNumber "number" "Big number",
    // The eight new ones.
    Timeline "timeline" "Timeline",
    Mekko "mekko" "Mekko",
    Treemap "treemap" "Treemap",
    ShadedMap "shaded-map" "Shaded map",
    DotMap "dot-map" "Dot map",
    BoxPlot "box" "Box plot",
    Breakdown "breakdown" "Breakdown",
    Flow "flow" "Flow",
}

impl Kind {
    /// Whether it says something with a chart of its own in an Office file. The others are drawn as shapes there, or
    /// are tables.
    pub fn is_office_chart(self) -> bool {
        !matches!(
            self,
            Self::Table
                | Self::CrossTab
                | Self::HeatTable
                | Self::BigNumber
                | Self::Timeline
                | Self::Mekko
                | Self::Treemap
                | Self::ShadedMap
                | Self::DotMap
                | Self::Breakdown
                | Self::Flow
        )
    }
}

/// What a field does in a chart. Where it comes from is up to the canvas: a range of cells, a column of a slide's
/// rows, or a word in the sentence of a widget. So none of this is in the chart file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Field {
    /// Along the axis: months, shops, or the rows of a table.
    Category,
    Value,
    /// One color for each: the series, or the columns of a cross-tab.
    Series,
    Size,
    Width,
    Label,
    /// One small chart for each.
    Each,
    /// Stacks that stand together.
    Group,
    Target,
    /// How the big number changed: a number of its own, worked out by the canvas and never here.
    Change,
    Low,
    High,
    /// The two numbers of a scatter.
    Across,
    Up,
    Start,
    End,
    From,
    To,
    Place,
}

impl Field {
    pub const ALL: &'static [Field] = &[
        Field::Category,
        Field::Value,
        Field::Series,
        Field::Size,
        Field::Width,
        Field::Label,
        Field::Each,
        Field::Group,
        Field::Target,
        Field::Change,
        Field::Low,
        Field::High,
        Field::Across,
        Field::Up,
        Field::Start,
        Field::End,
        Field::From,
        Field::To,
        Field::Place,
    ];

    pub fn word(self) -> &'static str {
        match self {
            Self::Category => "category",
            Self::Value => "value",
            Self::Series => "series",
            Self::Size => "size",
            Self::Width => "width",
            Self::Label => "label",
            Self::Each => "each",
            Self::Group => "group",
            Self::Target => "target",
            Self::Change => "change",
            Self::Low => "low",
            Self::High => "high",
            Self::Across => "across",
            Self::Up => "up",
            Self::Start => "start",
            Self::End => "end",
            Self::From => "from",
            Self::To => "to",
            Self::Place => "place",
        }
    }
}

/// When it is drawn for the first time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    /// At least one canvas draws it already.
    Today,
    First,
    Round,
    Later,
    Slides,
}

/// When a chart would say something wrong. It is then left out of the small pictures, with the reason.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Misleads {
    /// The values are not parts of one whole, such as averages.
    NotParts,
    BelowZero,
    /// More categories, or parts, than this.
    Past(u32),
    /// More series than this.
    PastSeries(u32),
    /// The categories have no order, so a line between them says nothing.
    NoOrder,
    /// Fewer numbers behind it than this.
    Under(u32),
    /// Not exactly two moments or groups to set side by side.
    NotTwo,
}

impl Misleads {
    pub fn reason(self) -> String {
        match self {
            Self::NotParts => "The values are not parts of one whole.".into(),
            Self::BelowZero => "Some values are below zero.".into(),
            Self::Past(most) => format!("There are more than {most} parts to compare."),
            Self::PastSeries(most) => format!("There are more than {most} series."),
            Self::NoOrder => "The categories have no order of their own.".into(),
            Self::Under(least) => format!("There are fewer than {least} numbers."),
            Self::NotTwo => "There are not exactly two to compare.".into(),
        }
    }
}

/// A chart to pick: a kind, the settings that make it this one, and the fields it takes.
#[derive(Clone, Copy, Debug)]
pub struct Chart {
    pub id: &'static str,
    pub label: &'static str,
    /// The first is the one it starts as.
    pub kinds: &'static [Kind],
    /// Settings with their values as JSON.
    pub sets: &'static [(&'static str, &'static str)],
    pub needs: &'static [Field],
    pub may: &'static [Field],
    /// The question it answers.
    pub fits: &'static str,
    pub misleads: &'static [Misleads],
    pub words: &'static str,
    pub stage: Stage,
    /// Its place among the 21 to add, most needed first. None for the 19 of today.
    pub added: Option<u8>,
}

impl Chart {
    /// What it becomes in an Office file: a chart that can be changed there, or a picture made of shapes.
    pub fn office(&self) -> Office {
        if self.kinds[0].is_office_chart() { Office::Same } else { Office::InPicture }
    }

    /// Its settings, to lie under those of the file where a sentence names the chart.
    pub fn base(&self) -> Fields {
        let mut base = Fields::new();
        for (key, json) in self.sets {
            let value = serde_json::from_str(json).expect("the list has valid values");
            set(&mut base, &Fields::new(), key, value).expect("the list has known settings");
        }
        base
    }

    fn is(&self, kind: Kind, chart: &Fields, fields: &[Field]) -> bool {
        self.kinds.contains(&kind)
            && self.needs.iter().all(|field| fields.contains(field))
            && self.sets.iter().all(|(key, json)| {
                let wanted = serde_json::from_str::<Value>(json).ok();
                match key.strip_suffix(".*") {
                    Some(map) => get(chart, map)
                        .and_then(Value::as_object)
                        .is_some_and(|all| all.values().any(|one| Some(one) == wanted.as_ref())),
                    None => get(chart, key) == wanted.as_ref(),
                }
            })
    }
}

/// Which chart this is, for the small picture that is marked as chosen. The one that says most about it wins. One small
/// chart for each is on top of another chart, so it is never the answer.
pub fn which(kind: Kind, chart: &Fields, fields: &[Field]) -> Option<&'static Chart> {
    let found = CHARTS.iter().filter(|one| one.id != "small-charts" && one.is(kind, chart, fields));
    // Of two that say as much, the first in the list.
    found.rev().max_by_key(|one| (one.sets.len(), one.needs.len()))
}

use Field::*;
use Kind::*;
use Misleads::*;

/// Kinds that can be split into small charts.
const SPLIT: &[Kind] = &[
    Column, Bar, Line, Area, Combo, Pie, Doughnut, Waterfall, Funnel, Scatter, Bubble, BigNumber,
    HeatTable, BoxPlot, ShadedMap, DotMap, Treemap, Mekko,
];

const fn chart(
    id: &'static str,
    label: &'static str,
    kinds: &'static [Kind],
    sets: &'static [(&'static str, &'static str)],
    needs: &'static [Field],
    may: &'static [Field],
) -> Chart {
    Chart {
        id,
        label,
        kinds,
        sets,
        needs,
        may,
        fits: "",
        misleads: &[],
        words: "",
        stage: Stage::Today,
        added: None,
    }
}

impl Chart {
    const fn fits(mut self, fits: &'static str) -> Self {
        self.fits = fits;
        self
    }

    const fn not(mut self, misleads: &'static [Misleads]) -> Self {
        self.misleads = misleads;
        self
    }

    const fn words(mut self, words: &'static str) -> Self {
        self.words = words;
        self
    }

    const fn added(mut self, added: u8, stage: Stage) -> Self {
        self.added = Some(added);
        self.stage = stage;
        self
    }
}

/// The 40 charts: the 19 that some canvas draws today, then the 21 to add.
#[rustfmt::skip]
pub const CHARTS: &[Chart] = &[
    chart("columns", "Columns", &[Column], &[], &[Category, Value], &[Series, Each, Label])
        .fits("How do a few things, or a few moments, compare?").not(&[Past(30), PastSeries(4)])
        .words("column chart, vertical bars, bar chart"),
    chart("bars", "Bars", &[Bar], &[], &[Category, Value], &[Series, Each, Label])
        .fits("Which is the largest, among things with long names?").not(&[Past(40), PastSeries(4)])
        .words("bar chart, horizontal bars, ranking"),
    chart("stacked", "Stacked columns or bars", &[Column, Bar], &[("stack", "\"stacked\"")], &[Category, Value, Series], &[Each])
        .fits("What does each total consist of?").not(&[NotParts, BelowZero, PastSeries(6)])
        .words("stacked bar, composition"),
    chart("stacked-share", "Stacks to 100%", &[Column, Bar], &[("stack", "\"share\"")], &[Category, Value, Series], &[Each])
        .fits("How does the mix differ?").not(&[NotParts, BelowZero, PastSeries(6)])
        .words("100% stacked, percent stacked, mix, share"),
    chart("line", "Line", &[Line], &[], &[Category, Value], &[Series, Each])
        .fits("How does it change over time?").not(&[NoOrder, PastSeries(7)])
        .words("line chart, trend, time series"),
    chart("area", "Area", &[Area], &[], &[Category, Value], &[Series, Each])
        .fits("How does one amount grow and shrink over time?").not(&[NoOrder, PastSeries(2)])
        .words("area chart, filled line"),
    chart("stacked-area", "Stacked area", &[Area], &[("stack", "\"stacked\"")], &[Category, Value, Series], &[Each])
        .fits("How do a total and its parts change over time?").not(&[NoOrder, NotParts, BelowZero, PastSeries(6)])
        .words("stacked area, layers"),
    chart("combo", "Columns and a line", &[Combo], &[], &[Category, Value], &[Series, Each])
        .fits("How do an amount and a rate move together?").not(&[NoOrder, PastSeries(4)])
        .words("combo, dual axis, bar and line, two axes"),
    chart("pie", "Pie", &[Pie], &[], &[Category, Value], &[Each])
        .fits("How much of the whole is one part?").not(&[NotParts, BelowZero, Past(6)])
        .words("pie chart, share, slices"),
    chart("doughnut", "Doughnut", &[Doughnut], &[], &[Category, Value], &[Each])
        .fits("How much of the whole is one part, with the total in the middle?").not(&[NotParts, BelowZero, Past(6)])
        .words("donut, ring"),
    chart("waterfall", "Waterfall", &[Waterfall], &[], &[Category, Value], &[Each])
        .fits("Which steps lead from one number to another?").not(&[NotParts, Past(20)])
        .words("bridge, cascade, walk, profit and loss"),
    chart("funnel", "Funnel", &[Funnel], &[], &[Category, Value], &[Each])
        .fits("Where do people drop out along the way?").not(&[NoOrder, BelowZero, Past(10)])
        .words("conversion, stages, pipeline, steps"),
    chart("scatter", "Scatter", &[Scatter], &[], &[Across, Up], &[Series, Label, Each])
        .fits("Do two numbers go together?").not(&[Under(5)])
        .words("scatter plot, correlation, xy, dots"),
    chart("bubbles", "Bubbles", &[Bubble], &[], &[Across, Up, Size], &[Series, Label, Each])
        .fits("Do two numbers go together, and how large is each?").not(&[Past(60)])
        .words("bubble chart, portfolio, matrix"),
    chart("table", "Table", &[Table], &[], &[Category, Value], &[])
        .fits("What are the exact numbers?").words("grid, list, rows, text table"),
    chart("cross-tab", "Cross-tab", &[CrossTab], &[], &[Category, Series, Value], &[])
        .fits("What are the exact numbers, by two things at once?").words("matrix, pivot, crosstab"),
    chart("heat-table", "Heat table", &[HeatTable], &[], &[Category, Series, Value], &[Each])
        .fits("Where in a large table is it high or low?").words("heat map, highlight table, heatmap"),
    chart("cell-trends", "Trends in cells", &[Table], &[("cells.*", "\"trend\"")], &[Category, Value], &[])
        .fits("Which way is each row going?").not(&[NoOrder]).words("sparklines, mini charts, trend column"),
    chart("number", "Big number", &[BigNumber], &[], &[Value], &[Category, Target, Change, Each])
        .fits("How much is it now?").words("kpi, card, metric, scorecard, single value, change from last year, growth"),

    chart("small-charts", "One small chart each", SPLIT, &[], &[Each], &[])
        .fits("Does the same picture hold for each shop?").not(&[Past(24)])
        .words("small multiples, trellis, facets, panels, one for each").added(1, Stage::Round),
    chart("target", "Bars with a target", &[Bar, Column], &[], &[Category, Value, Target], &[Each])
        .fits("Did each reach its target?").not(&[Past(30)])
        .words("bullet, goal, plan and actual, against target").added(2, Stage::First),
    chart("timeline", "Timeline", &[Timeline], &[], &[Category, Start], &[End, Series, Label])
        .fits("What happens when, and what comes after it?").words("gantt, schedule, roadmap, project plan").added(3, Stage::Slides),
    chart("mekko", "Mekko", &[Mekko], &[], &[Category, Series, Value], &[Width])
        .fits("How large is each market, and who has which share of it?").not(&[NotParts, BelowZero, Past(12), PastSeries(8)])
        .words("marimekko, market map, mosaic, variable width").added(4, Stage::Slides),
    chart("histogram", "Histogram", &[Column], &[], &[Across], &[Each])
        .fits("How are the values spread?").not(&[Under(20)])
        .words("distribution, bins, frequency, spread").added(5, Stage::Round),
    chart("slope", "Before and after", &[Line], &[("category.only", "\"ends\""), ("labels.show", "\"ends\"")], &[Category, Value, Series], &[Each])
        .fits("What changed between two moments?").not(&[NoOrder, PastSeries(12)])
        .words("slopegraph, slope chart, change, then and now").added(6, Stage::First),
    chart("range-bars", "Range bars", &[Bar, Column], &[], &[Category, Low, High], &[Series, Each])
        .fits("From where to where does each go?").not(&[Past(30)])
        .words("football field, floating bars, low to high, min to max").added(7, Stage::Round),
    chart("back-to-back", "Back to back", &[Bar], &[("bars.mirror", "true")], &[Category, Value, Series], &[Each])
        .fits("How do two groups differ, row by row?").not(&[NotTwo, BelowZero, Past(40)])
        .words("tornado, butterfly, population pyramid, mirror").added(8, Stage::Round),
    chart("pareto", "Pareto", &[Column], &[("sort", "\"down\""), ("running", "\"share\"")], &[Category, Value], &[Each])
        .fits("Which few causes make most of it?").not(&[NotParts, BelowZero])
        .words("80/20, cumulative, vital few").added(9, Stage::Round),
    chart("area-share", "Area to 100%", &[Area], &[("stack", "\"share\"")], &[Category, Value, Series], &[Each])
        .fits("How does the mix change over time?").not(&[NoOrder, NotParts, BelowZero, PastSeries(6)])
        .words("100% area, share over time, mix").added(10, Stage::Round),
    chart("dots", "Dots", &[Bar, Column], &[("bars.draw", "\"dots\"")], &[Category, Value], &[Series, Each])
        .fits("How far apart are last year and this year, row by row?").not(&[Past(40), PastSeries(4)])
        .words("dot plot, dumbbell, lollipop, connected dots").added(11, Stage::Round),
    chart("stacks-in-groups", "Stacks in groups", &[Column, Bar], &[("stack", "\"stacked\"")], &[Category, Value, Series, Group], &[Each])
        .fits("How do plan and actual compare, part by part?").not(&[NotParts, BelowZero, Past(12), PastSeries(6)])
        .words("clustered stacked, grouped stacks").added(12, Stage::Round),
    chart("treemap", "Treemap", &[Treemap], &[], &[Category, Value], &[Group, Series, Each])
        .fits("What makes up the total, when there are many parts?").not(&[NotParts, BelowZero])
        .words("tree map, blocks, hierarchy").added(13, Stage::Later),
    chart("shaded-map", "Shaded map", &[ShadedMap], &[], &[Place, Value], &[Each])
        .fits("Where is the rate high or low?").words("choropleth, filled map, states, countries").added(14, Stage::Later),
    chart("dot-map", "Dot map", &[DotMap], &[], &[Place], &[Size, Series, Label, Each])
        .fits("Where are they, and how large?").not(&[BelowZero])
        .words("symbol map, bubble map, locations, points on a map").added(15, Stage::Later),
    chart("box", "Box plot", &[BoxPlot], &[], &[Category, Value], &[Series, Each])
        .fits("How do teams differ in spread, not only in the middle?").not(&[Under(20)])
        .words("box and whisker, quartiles, spread, outliers").added(16, Stage::Later),
    chart("breakdown", "Breakdown", &[Breakdown], &[], &[Value], &[Category])
        .fits("What is behind this number, one branch at a time?").not(&[NotParts])
        .words("decomposition tree, drill down, driver tree").added(17, Stage::Later),
    chart("rank", "Rank over time", &[Line], &[("rank", "true")], &[Category, Value, Series], &[Each])
        .fits("Who led, and when did that change?").not(&[NoOrder, PastSeries(12)])
        .words("bump chart, ribbon, position").added(18, Stage::Later),
    chart("steps", "Steps", &[Line], &[("curve.*", "\"steps\"")], &[Category, Value], &[Series, Each])
        .fits("When did a price or a level jump?").not(&[NoOrder, PastSeries(5)])
        .words("step line, stepped, price changes").added(19, Stage::Later),
    chart("flow", "Flow", &[Flow], &[], &[From, To, Value], &[Series])
        .fits("What goes from where to where?").not(&[BelowZero, Past(40)])
        .words("sankey, path, journey, streams").added(20, Stage::Later),
    chart("calendar", "Calendar", &[HeatTable], &[("table.layout", "\"weeks\"")], &[Category, Value], &[Each])
        .fits("Which days stand out in a year?").words("calendar heat map, year of days, daily").added(21, Stage::Later),
];
