//! What a chart shows, as the canvas knows it: after filters, grouping, order and the top few.

use canvas_chart_file::{Fields, Kind, get};

/// One value of a chart.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Value {
    Known(f64),
    /// Nothing is there.
    #[default]
    Blank,
    /// An error or a text, which could be any number.
    Unknown,
}

impl Value {
    pub fn known(self) -> Option<f64> {
        match self {
            Self::Known(n) => Some(n),
            _ => None,
        }
    }

    /// Worked out from two values: an error if one is, and blank if one is.
    pub(crate) fn with(self, other: Self, sum: impl Fn(f64, f64) -> f64) -> Self {
        match (self, other) {
            (Self::Unknown, _) | (_, Self::Unknown) => Self::Unknown,
            (Self::Blank, _) | (_, Self::Blank) => Self::Blank,
            (Self::Known(a), Self::Known(b)) => Self::Known(sum(a, b)).sound(),
        }
    }

    /// What is no number, such as a division by zero, is not known.
    pub(crate) fn sound(self) -> Self {
        match self {
            Self::Known(n) if !n.is_finite() => Self::Unknown,
            value => value,
        }
    }
}

impl From<f64> for Value {
    fn from(n: f64) -> Self {
        Self::Known(n)
    }
}

/// A point along the axis.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Category {
    /// The value itself, as a file names it: `2026-04`.
    pub name: String,
    /// As the chart writes it: `April`.
    pub text: String,
    /// Its place in time, or in another order that means something, counted so that neighbours differ by one. April is
    /// then one more than March, also when the chart is sorted by size, and a month that is missing leaves a gap.
    /// Without it nothing rises or drops, since the step from one shop to the next says nothing.
    pub order: Option<i64>,
    /// The one that stands for the rest. No rule picks it, since it is many things at once.
    pub is_rest: bool,
    /// A period that is not over yet, for a number that adds up over time, such as revenue. It would be the lowest, the
    /// biggest drop and below its target each time a month begins, so those rules pass over it.
    pub is_partial: bool,
    /// Where the bars stand in groups: the name of the group, and that of the bar in it. `text` has both.
    pub parts: Option<(String, String)>,
    /// Where a range of numbers begins and ends, in words. An open one has only one of them.
    pub edges: Option<[Option<String>; 2]>,
    /// The day that it begins, as year, month and day, for growth that is counted in years.
    pub day: Option<[i32; 3]>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Series {
    /// As a file names it, and as the chart writes it.
    pub name: String,
    pub text: String,
    /// One for each category. Those that are missing are blank.
    pub values: Vec<Value>,
    pub targets: Vec<Value>,
}

/// How the values of a chart stand to each other.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Shape {
    /// Each on its own.
    #[default]
    Plain,
    /// Parts of one whole, as in a pie.
    Parts,
    /// Series on top of each other.
    Stacked,
    /// The same, to 100%. What is seen is the share, so a rule goes by the share.
    Share,
    /// Steps from one total to the next. What is seen is the level that each step ends at.
    Waterfall,
}

impl Shape {
    /// `chart` with its base under it.
    pub fn of(kind: Kind, chart: &Fields) -> Self {
        let stack = get(chart, "stack").and_then(|stack| stack.as_str());
        match (kind, stack) {
            (Kind::Waterfall, _) => Self::Waterfall,
            (Kind::Pie | Kind::Doughnut, _) => Self::Parts,
            (
                Kind::Column | Kind::Bar | Kind::Area | Kind::Combo | Kind::Mekko,
                Some("stacked"),
            ) => Self::Stacked,
            (Kind::Column | Kind::Bar | Kind::Area | Kind::Combo | Kind::Mekko, Some("share"))
            | (Kind::Mekko, None) => Self::Share,
            _ => Self::Plain,
        }
    }
}

/// What a chart shows now. The canvas makes it from its cells, its rows or the answer to its question.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Data {
    pub shape: Shape,
    /// The fields that the categories and the series come from, such as `Month` and `Shop`.
    pub category_field: Option<String>,
    pub series_field: Option<String>,
    /// As the chart shows them, in its order.
    pub categories: Vec<Category>,
    pub series: Vec<Series>,
    /// Targets of the whole, for a stack or a single series.
    pub targets: Vec<Value>,
    /// Which bars of a waterfall are totals, by their place from 0.
    pub totals: Vec<usize>,
    /// Fields that a filter leaves one value of, with that value. A callout on April at Old Mill then stays when the
    /// chart no longer has a line for each shop but shows only Old Mill.
    pub only: Vec<(String, String)>,
}

/// One series, or the whole of a stack, worked out as it is seen.
pub(crate) struct Run {
    /// The number itself. On a waterfall it is the level.
    pub values: Vec<Value>,
    /// What is seen, which rules compare.
    pub heights: Vec<Value>,
    pub shares: Vec<Option<f64>>,
    /// The step to each from the one before, and what it starts from.
    pub changes: Vec<Value>,
    pub before: Vec<Option<usize>>,
    pub from: Vec<Value>,
    pub targets: Vec<Value>,
}

impl Data {
    fn value(&self, series: usize, at: usize) -> Value {
        let value = self.series.get(series).and_then(|series| series.values.get(at));
        value.copied().unwrap_or_default().sound()
    }

    /// The categories in their own order if each has a place in it, or else as the chart shows them. On a waterfall
    /// the bars build on each other, so there it is always the chart's.
    pub(crate) fn sequence(&self) -> Vec<usize> {
        let mut all: Vec<usize> = (0..self.categories.len()).collect();
        let is_ordered = self.categories.iter().all(|one| one.order.is_some() || one.is_rest);
        if is_ordered && self.shape != Shape::Waterfall {
            // What stands for the rest has no place in time and comes last.
            all.sort_by_key(|at| {
                (self.categories[*at].order.is_none(), self.categories[*at].order)
            });
        }
        all
    }

    /// The parts of a stack at a category, or nothing known if one is not: such a stack is not drawn.
    fn stack(&self, at: usize) -> Value {
        let mut sum = Value::Blank;
        for series in 0..self.series.len() {
            sum = match (sum, self.value(series, at)) {
                (_, Value::Unknown) => return Value::Unknown,
                (Value::Known(sum), Value::Known(n)) => Value::Known(sum + n).sound(),
                (sum, Value::Blank) => sum,
                (_, value) => value,
            };
        }
        sum
    }

    pub(crate) fn run(&self, series: Option<usize>) -> Run {
        let count = self.categories.len();
        if self.shape == Shape::Waterfall {
            return self.steps(series.unwrap_or(0));
        }
        let is_stack = matches!(self.shape, Shape::Stacked | Shape::Share);
        let values: Vec<Value> = (0..count)
            .map(|at| match series {
                Some(_) if is_stack && self.stack(at) == Value::Unknown => Value::Unknown,
                Some(series) => self.value(series, at),
                None => self.stack(at),
            })
            .collect();
        // Sizes and not sums, as the bars are drawn.
        let size =
            |all: &mut dyn Iterator<Item = Value>| all.filter_map(Value::known).map(f64::abs).sum();
        let whole: f64 = size(&mut values.iter().copied());
        let has_whole = !values.contains(&Value::Unknown);
        let shares: Vec<Option<f64>> = (0..count)
            .map(|at| {
                let whole: f64 = match self.shape {
                    Shape::Parts if has_whole => whole,
                    Shape::Stacked | Shape::Share if series.is_some() => {
                        size(&mut (0..self.series.len()).map(|one| self.value(one, at)))
                    }
                    _ => return None,
                };
                values[at].known().filter(|_| whole > 0.0).map(|n| n / whole)
            })
            .collect();
        let heights: Vec<Value> = match (self.shape, series) {
            (Shape::Share, Some(_)) => (values.iter().zip(&shares))
                .map(|(value, share)| match value {
                    Value::Unknown => Value::Unknown,
                    _ => share.map_or(Value::Blank, Value::Known),
                })
                .collect(),
            _ => values.clone(),
        };
        let mut before = vec![None; count];
        for pair in self.sequence().windows(2) {
            let order = |at: usize| self.categories[at].order;
            if order(pair[0]).zip(order(pair[1])).is_some_and(|(a, b)| a.checked_add(1) == Some(b))
            {
                before[pair[1]] = Some(pair[0]);
            }
        }
        let from: Vec<Value> =
            before.iter().map(|at| at.map_or(Value::Blank, |at| heights[at])).collect();
        let changes = (heights.iter().zip(&from)).map(|(to, from)| to.with(*from, |a, b| a - b));
        Run {
            changes: changes.collect(),
            targets: self.targets(series),
            values,
            heights,
            shares,
            before,
            from,
        }
    }

    fn targets(&self, series: Option<usize>) -> Vec<Value> {
        let own = series.and_then(|at| self.series.get(at)).map(|series| &series.targets);
        let own = own.filter(|targets| !targets.is_empty());
        // The target of the whole says nothing about one of several series.
        let is_whole = series.is_none() || self.series.len() == 1;
        let targets = own.or(is_whole.then_some(&self.targets));
        (0..self.categories.len())
            .map(|at| targets.and_then(|all| all.get(at)).copied().unwrap_or_default().sound())
            .collect()
    }

    /// On a waterfall a value is a step, unless it is a total.
    fn steps(&self, series: usize) -> Run {
        let count = self.categories.len();
        let (mut values, mut from, mut changes) = (Vec::new(), Vec::new(), Vec::new());
        let mut level = Value::Known(0.0);
        for at in 0..count {
            let value = self.value(series, at);
            if self.totals.contains(&at) {
                level = if value == Value::Blank { level } else { value };
                values.push(value);
                from.push(Value::Blank);
                changes.push(Value::Blank);
                continue;
            }
            from.push(level);
            changes.push(value);
            if value != Value::Blank {
                level = level.with(value, |level, step| level + step);
            }
            values.push(if value == Value::Blank { value } else { level });
        }
        Run {
            heights: values.clone(),
            values,
            shares: vec![None; count],
            changes,
            before: vec![None; count],
            from,
            targets: vec![Value::Blank; count],
        }
    }
}
