//! Value axes: round steps, and labels that tell them apart.

use canvas_values::CellValue;
use canvas_values::numfmt::NumberFormat;

/// A value axis: its ends, and the values that get a label.
#[derive(Clone, Debug, PartialEq)]
pub struct Scale {
    pub min: f64,
    pub max: f64,
    pub ticks: Vec<f64>,
    pub labels: Vec<String>,
}

/// So many steps go by no size, for ends that several charts share.
pub const STEPS: usize = 5;

/// Large numbers in few letters: 1.5 million with `$` before is `$1.5M`.
#[derive(Clone, Debug, PartialEq)]
pub struct Short {
    pub before: String,
    pub after: String,
    /// For a share, a hundredth. Otherwise the unit is one for all of an axis, or that of each number.
    pub unit: Option<f64>,
}

/// The units that numbers are shortened to.
pub const UNITS: [(f64, &str); 4] = [(1e9, "B"), (1e6, "M"), (1e3, "K"), (1.0, "")];

/// The unit of an axis that ends there. Thousands of no more than ten thousand are as clear in full.
fn unit_for(most: f64) -> (f64, &'static str) {
    let fits = |one: &&(f64, &str)| most >= one.0 * if one.0 == 1e3 { 10.0 } else { 1.0 };
    UNITS.iter().find(fits).copied().unwrap_or(UNITS[3])
}

impl Short {
    /// A number on an axis that ends at `most`.
    fn on_axis(&self, value: f64, step: f64, most: f64) -> String {
        let (unit, letter) = match self.unit {
            Some(unit) => {
                let letter = UNITS.iter().find(|one| one.0 == unit).map_or("", |one| one.1);
                (unit, letter)
            }
            None => unit_for(most),
        };
        // Zero is the same in every unit.
        if value.abs() < step * 1e-6 && unit >= 1.0 {
            return format!("{}0{}", self.before, self.after);
        }
        let text = axis_label(None, value.abs() / unit, step / unit);
        let sign = if value < 0.0 && text.contains(|c| matches!(c, '1'..='9')) { "-" } else { "" };
        format!("{sign}{}{text}{letter}{}", self.before, self.after)
    }

    /// A number by itself, in three digits: `$2.48M`, `$910K`, `$640`.
    pub fn alone(&self, value: f64) -> String {
        let size = value.abs();
        // From where rounding would write a thousand of the smaller unit.
        let (unit, letter) =
            UNITS.into_iter().find(|one| size >= one.0 * 0.9995).unwrap_or(UNITS[3]);
        let shown = size / unit;
        let places = match shown {
            _ if unit == 1.0 => 0,
            n if n >= 99.95 => 0,
            n if n >= 9.995 => 1,
            _ => 2,
        };
        let text = format!("{shown:.places$}");
        let text = match text.contains('.') {
            true => text.trim_end_matches('0').trim_end_matches('.'),
            false => &text,
        };
        let sign = if value < 0.0 && text != "0" { "-" } else { "" };
        format!("{sign}{}{text}{letter}{}", self.before, self.after)
    }
}

/// What an axis is asked to hold.
#[derive(Clone, Copy, Debug)]
pub struct Want {
    /// The least and greatest value drawn on it, if any.
    pub span: Option<(f64, f64)>,
    /// Marks grow from zero, so it is always in sight.
    pub zero: bool,
    /// An axis of dots alone follows them sooner than one of lines, whose steepness says how much changes.
    pub dots: bool,
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// About how many steps there is room for.
    pub steps: usize,
}

impl Scale {
    #[cfg(test)]
    pub fn new(want: Want, format: Option<&NumberFormat>) -> Self {
        Self::shown(want, format, None)
    }

    pub fn shown(want: Want, format: Option<&NumberFormat>, short: Option<&Short>) -> Self {
        let (mut lo, mut hi) = want.span.unwrap_or((0.0, 1.0));
        // Close values far from zero would read as a flat line, so such an axis starts nearer to
        // them. For lines this is Excel's own rule. Between dots it is the pattern that counts, so only
        // those that come near zero have it in sight.
        let from_zero = want.zero || lo <= 0.0 && hi >= 0.0 || {
            let (near, far) = (lo.abs().min(hi.abs()), lo.abs().max(hi.abs()));
            far - near > far * if want.dots { 2.0 / 3.0 } else { 1.0 / 6.0 }
        };
        if from_zero {
            (lo, hi) = (lo.min(0.0), hi.max(0.0));
        }
        // Values this close are one value; the steps between them would be lost to rounding.
        if hi - lo <= lo.abs().max(hi.abs()) * 1e-12 || hi - lo < 1e-300 {
            let around = if lo == 0.0 { 1.0 } else { lo.abs() * 0.1 };
            (lo, hi) = if from_zero { (lo, lo + around) } else { (lo - around, hi + around) };
        }
        // Ends the person set hold, unless they leave nothing between them.
        let usable = |end: Option<f64>| end.filter(|e| e.abs() <= crate::LARGEST);
        let want = Want { min: usable(want.min), max: usable(want.max), ..want };
        let given = (want.min.unwrap_or(lo), want.max.unwrap_or(hi));
        let (fixed_min, fixed_max) =
            if given.0 < given.1 { (want.min, want.max) } else { (None, None) };
        (lo, hi) = (fixed_min.unwrap_or(lo), fixed_max.unwrap_or(hi));

        let axis = |steps: usize, show: &dyn Fn(f64, f64) -> String| {
            let step = round_step((hi - lo) / steps as f64);
            let min = fixed_min.unwrap_or_else(|| (lo / step + 1e-9).floor() * step);
            let max = fixed_max.unwrap_or_else(|| (hi / step - 1e-9).ceil() * step);
            let first = (min / step - 1e-9).ceil();
            let count = ((max / step + 1e-9).floor() - first + 1.0).clamp(0.0, 50.0) as usize;
            // Counted from zero each time, so no error builds up.
            let ticks: Vec<f64> = (0..count).map(|i| (first + i as f64) * step + 0.0).collect();
            let labels: Vec<String> = ticks.iter().map(|&t| show(t, step)).collect();
            let apart = count > 1 && labels.windows(2).all(|pair| pair[0] != pair[1]);
            (Self { min, max, ticks, labels }, apart, is_exact(step, show))
        };
        // A format with too few decimals would write 2.5 as 3, or one label twice. A little more or
        // less often than asked, there is mostly a step it can write.
        let wanted = want.steps.max(1);
        let tries = || (wanted..wanted + 3).chain((1..wanted).rev());
        let own = |value: f64, step: f64| match short {
            Some(short) => {
                // Where the axis ends, which is a whole step.
                let most = (lo.abs().max(hi.abs()) / step - 1e-9).ceil() * step;
                short.on_axis(value, step, most)
            }
            None => axis_label(format, value, step),
        };
        for steps in tries() {
            let (scale, apart, exact) = axis(steps, &own);
            if apart && exact {
                return scale;
            }
        }
        // If not, the axis says what the numbers are and not how the cells show them. A date stays a
        // date, which names the month or the year that a value is in.
        let percent = format.is_some_and(NumberFormat::is_percent);
        let plain = |value: f64, step: f64| match percent {
            true => format!("{}%", axis_label(None, value * 100.0, step * 100.0)),
            false => axis_label(None, value, step),
        };
        let dates = format.is_some_and(NumberFormat::is_date);
        let show: &dyn Fn(f64, f64) -> String = if dates { &own } else { &plain };
        let found = tries().map(|steps| axis(steps, show)).find(|(_, apart, _)| *apart);
        found.map(|(scale, ..)| scale).unwrap_or_else(|| {
            let (min, max) = (fixed_min.unwrap_or(lo), fixed_max.unwrap_or(hi));
            let labels = vec![show(min, max - min), show(max, max - min)];
            Self { min, max, ticks: vec![min, max], labels }
        })
    }

    /// Whether a value lies between the ends.
    pub fn holds(&self, value: f64) -> bool {
        (-1e-9..=1.0 + 1e-9).contains(&self.at(value))
    }

    /// Where a value lies, from 0 at the start of the axis to 1 at its end.
    pub fn at(&self, value: f64) -> f64 {
        (value - self.min) / (self.max - self.min)
    }

    /// Where marks grow from: zero, or the end nearest to it.
    pub fn base(&self) -> f64 {
        0f64.clamp(self.min, self.max)
    }
}

/// Whether a format writes steps of this size in full: 2.5 needs a decimal, and 250 does not.
fn is_exact(step: f64, show: &dyn Fn(f64, f64) -> String) -> bool {
    let power = step.log10().floor() as i32;
    // Not zero itself, which some formats write as a dash.
    let zero = show(step * 1e-9, step);
    // The least power of ten that the format can tell from nothing.
    let least = (power - 2..=power + 1).map(|p| 10f64.powi(p)).find(|p| show(*p, step) != zero);
    least.is_some_and(|least| {
        let parts = step / least;
        (parts - parts.round()).abs() < 1e-6 && parts > 0.5
    })
}

/// The least of 1, 2, 2.5 and 5 times a power of ten that is no smaller.
fn round_step(raw: f64) -> f64 {
    let power = 10f64.powf(raw.log10().floor());
    [1.0, 2.0, 2.5, 5.0]
        .into_iter()
        .map(|m| m * power)
        .find(|step| *step >= raw * (1.0 - 1e-9))
        .unwrap_or(10.0 * power)
}

/// Writes axis values with a number format. `General` has no thousands separators, which long
/// numbers on an axis need.
pub fn axis_label(format: Option<&NumberFormat>, value: f64, step: f64) -> String {
    if let Some(format) = format {
        return format.show(&CellValue::Number(value)).text;
    }
    if value.abs().max(step) >= 1e15 || step < 1e-6 {
        return canvas_values::numfmt::general(value);
    }
    let places = (0..=9).find(|p| {
        let scaled = step * 10f64.powi(*p);
        (scaled - scaled.round()).abs() < 1e-6 * scaled
    });
    let zeros = "0".repeat(places.unwrap_or(9) as usize);
    let code = if zeros.is_empty() { "#,##0".to_string() } else { format!("#,##0.{zeros}") };
    match NumberFormat::parse(&code) {
        Ok(format) => format.show(&CellValue::Number(value)).text,
        Err(_) => canvas_values::numfmt::general(value),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn large_numbers_in_few_letters() {
        let money = Short { before: "$".into(), after: String::new(), unit: None };
        let alone = |n: f64| money.alone(n);
        assert_eq!(
            [2_480_000.0, -180_000.0, 65_000.0, 999_960.0, 640.0, -0.2, 1.5e9].map(alone),
            ["$2.48M", "-$180K", "$65K", "$1M", "$640", "$0", "$1.5B"]
        );
        let axis = |hi: f64| {
            let want = Want {
                span: Some((0.0, hi)),
                zero: true,
                dots: false,
                min: None,
                max: None,
                steps: 4,
            };
            Scale::shown(want, None, Some(&money)).labels
        };
        assert_eq!(axis(1_000_000.0), ["$0", "$0.25M", "$0.50M", "$0.75M", "$1.00M"]);
        assert_eq!(axis(40_000.0), ["$0", "$10K", "$20K", "$30K", "$40K"]);
        assert_eq!(axis(4_000.0), ["$0", "$1,000", "$2,000", "$3,000", "$4,000"]);
    }

    fn scale(span: (f64, f64), zero: bool) -> Scale {
        let want = Want { span: Some(span), zero, dots: false, min: None, max: None, steps: 5 };
        Scale::new(want, None)
    }

    #[test]
    fn steps_are_round_and_hold_the_values() {
        assert_eq!(
            scale((0.0, 1_904_000.0), true).labels,
            ["0", "500,000", "1,000,000", "1,500,000", "2,000,000"]
        );
        let around = scale((-30.0, 70.0), true);
        assert_eq!((around.min, around.max), (-40.0, 80.0));
        assert!(around.labels.contains(&"0".to_string()));
        assert_eq!(scale((0.1, 0.3), true).labels, ["0.0", "0.1", "0.2", "0.3"]);
    }

    #[test]
    fn close_values_far_from_zero_are_not_flattened_unless_marks_grow_from_it() {
        assert!(scale((980.0, 1010.0), false).min > 900.0);
        assert_eq!(scale((980.0, 1010.0), true).min, 0.0);
        assert_eq!(scale((-1010.0, -980.0), true).max, 0.0);
    }

    #[test]
    fn dots_that_keep_away_from_zero_fill_their_axis() {
        let axis = |span| {
            let want =
                Want { span: Some(span), zero: false, dots: true, min: None, max: None, steps: 5 };
            let scale = Scale::new(want, None);
            (scale.min, scale.max)
        };
        assert_eq!(axis((3.3, 4.7)), (3.0, 5.0));
        assert_eq!(axis((-41.0, -28.0)), (-45.0, -25.0));
        assert_eq!(axis((2.0, 9.0)).0, 0.0);
        assert_eq!(axis((-3.0, 9.0)).0, -5.0);
        assert_eq!(scale((3.3, 4.7), false).min, 0.0);
    }

    #[test]
    fn one_value_none_and_ends_that_cross_still_make_an_axis() {
        for span in [(5.0, 5.0), (0.0, 0.0), (-5.0, -5.0)] {
            let scale = scale(span, false);
            assert!(scale.min < scale.max && scale.ticks.len() > 1, "{scale:?}");
        }
        let want =
            Want { span: None, zero: true, dots: false, min: Some(9.0), max: Some(2.0), steps: 5 };
        let scale = Scale::new(want, None);
        assert_eq!((scale.min, scale.max), (0.0, 1.0));
    }

    #[test]
    fn a_label_is_never_rounded() {
        let whole = NumberFormat::parse("#,##0").unwrap();
        for steps in 2..=8 {
            for top in [3.0, 7.0, 10.0, 24.0, 99.0] {
                let want = Want {
                    span: Some((0.0, top)),
                    zero: true,
                    dots: false,
                    min: None,
                    max: None,
                    steps,
                };
                let scale = Scale::new(want, Some(&whole));
                for (tick, label) in scale.ticks.iter().zip(&scale.labels) {
                    assert_eq!(tick.to_string(), *label, "{scale:?}");
                }
            }
        }
    }

    #[test]
    fn labels_never_repeat() {
        let whole = NumberFormat::parse("$#,##0").unwrap();
        let want = Want {
            span: Some((0.0, 2.0)),
            zero: true,
            dots: false,
            min: None,
            max: None,
            steps: 5,
        };
        let scale = Scale::new(want, Some(&whole));
        assert_eq!(scale.labels, ["$0", "$1", "$2"]);
    }

    #[test]
    fn a_dash_for_zero_does_not_hide_rounding() {
        let format = NumberFormat::parse("#,##0;(#,##0);\"-\"").unwrap();
        let want = Want {
            span: Some((0.0, 10.0)),
            zero: true,
            dots: false,
            min: None,
            max: None,
            steps: 4,
        };
        assert_eq!(Scale::new(want, Some(&format)).labels, ["-", "2", "4", "6", "8", "10"]);
    }

    #[test]
    fn an_axis_finer_than_its_format_shows_the_numbers_themselves() {
        let whole = NumberFormat::parse("0").unwrap();
        let want = Want {
            span: Some((1.3, 1.7)),
            zero: false,
            dots: false,
            min: Some(1.2),
            max: Some(1.8),
            steps: 3,
        };
        let scale = Scale::new(want, Some(&whole));
        assert_eq!(scale.labels, ["1.2", "1.4", "1.6", "1.8"]);
        let percent = NumberFormat::parse("0%").unwrap();
        let want = Want {
            span: Some((0.0, 0.004)),
            zero: true,
            dots: false,
            min: None,
            max: None,
            steps: 4,
        };
        let labels = Scale::new(want, Some(&percent)).labels;
        assert_eq!(labels, ["0.0%", "0.1%", "0.2%", "0.3%", "0.4%"]);
    }
}
