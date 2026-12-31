//! Numbers that add up. A whole number or a decimal is kept exactly, so money adds up to the cent. Only a
//! division, or a value that fits nowhere else, becomes a binary fraction.

use std::cmp::Ordering;
use std::fmt;

/// The most decimals an exact number keeps.
const MOST: u8 = 18;

#[derive(Clone, Copy, Debug)]
pub enum Number {
    /// `digits` divided by ten to the power of `scale`.
    Exact {
        digits: i128,
        scale: u8,
    },
    Float(f64),
}

pub(crate) fn ten(power: u8) -> i128 {
    10i128.pow(u32::from(power))
}

// Not the operators, so that nobody expects them to be plain: a division can have no answer.
#[allow(clippy::should_implement_trait)]
impl Number {
    pub const ZERO: Number = Number::whole(0);

    pub const fn whole(n: i128) -> Number {
        Number::Exact { digits: n, scale: 0 }
    }

    pub const fn exact(digits: i128, scale: u8) -> Number {
        Number::Exact { digits, scale }
    }

    /// The decimal that a person would write for this fraction, when it has few enough digits.
    pub fn from_f64(x: f64) -> Number {
        if x == x.trunc() && x.abs() < 9e15 {
            return Number::whole(x as i128);
        }
        // The shortest text that reads back as the same value.
        Number::parse(&x.to_string()).unwrap_or(Number::Float(x))
    }

    pub fn parse(text: &str) -> Option<Number> {
        let (negative, rest) = match text.strip_prefix('-') {
            Some(rest) => (true, rest),
            None => (false, text),
        };
        let (whole, part) = rest.split_once('.').unwrap_or((rest, ""));
        let part = part.trim_end_matches('0');
        let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
        if (whole.is_empty() && part.is_empty()) || !digits(whole) || !digits(part) {
            return None;
        }
        if whole.len() + part.len() > 36 || part.len() > usize::from(MOST) {
            return rest.parse().ok().map(|x: f64| Number::Float(if negative { -x } else { x }));
        }
        let n: i128 = format!("0{whole}{part}").parse().ok()?;
        Some(Number::exact(if negative { -n } else { n }, part.len() as u8))
    }

    pub fn to_f64(self) -> f64 {
        match self {
            Number::Float(x) => x,
            Number::Exact { digits, scale } => {
                // Both are exact as fractions, so this rounds once.
                if digits.unsigned_abs() < 1 << 53 {
                    digits as f64 / ten(scale) as f64
                } else {
                    format!("{digits}e-{scale}").parse().unwrap_or(f64::NAN)
                }
            }
        }
    }

    /// Both on the same scale, if that fits.
    fn aligned(self, other: Number) -> Option<(i128, i128, u8)> {
        let (Number::Exact { digits: a, scale: s }, Number::Exact { digits: b, scale: t }) =
            (self, other)
        else {
            return None;
        };
        let scale = s.max(t);
        Some((a.checked_mul(ten(scale - s))?, b.checked_mul(ten(scale - t))?, scale))
    }

    pub fn add(self, other: Number) -> Number {
        self.aligned(other)
            .and_then(|(a, b, scale)| Some(Number::exact(a.checked_add(b)?, scale)))
            .unwrap_or_else(|| Number::Float(self.to_f64() + other.to_f64()))
    }

    pub fn neg(self) -> Number {
        match self {
            Number::Exact { digits, scale } => Number::exact(-digits, scale),
            Number::Float(x) => Number::Float(-x),
        }
    }

    pub fn sub(self, other: Number) -> Number {
        self.add(other.neg())
    }

    pub fn mul(self, other: Number) -> Number {
        let exact = || {
            let (Number::Exact { digits: a, scale: s }, Number::Exact { digits: b, scale: t }) =
                (self.short(), other.short())
            else {
                return None;
            };
            (s + t <= MOST).then_some(())?;
            Some(Number::exact(a.checked_mul(b)?, s + t))
        };
        exact().unwrap_or_else(|| Number::Float(self.to_f64() * other.to_f64()))
    }

    /// `None` when `other` is zero.
    pub fn div(self, other: Number) -> Option<Number> {
        if other.is_zero() {
            return None;
        }
        Some(Number::Float(match self.aligned(other) {
            Some((a, b, _)) => a as f64 / b as f64,
            None => self.to_f64() / other.to_f64(),
        }))
    }

    pub fn is_zero(self) -> bool {
        match self {
            Number::Exact { digits, .. } => digits == 0,
            Number::Float(x) => x == 0.0,
        }
    }

    pub fn abs(self) -> Number {
        if self.compare(Number::ZERO) == Ordering::Less { self.neg() } else { self }
    }

    pub fn compare(self, other: Number) -> Ordering {
        match self.aligned(other) {
            Some((a, b, _)) => a.cmp(&b),
            None => self.to_f64().total_cmp(&(other.to_f64() + 0.0)),
        }
    }

    /// To so many decimals, halves away from zero, as a spreadsheet does.
    pub fn round(self, places: u8) -> Number {
        let me = match self {
            Number::Float(x) => Number::from_f64(x),
            exact => exact,
        };
        match me {
            Number::Exact { digits, scale } if scale > places => {
                let unit = ten(scale - places);
                let half = if digits < 0 { -unit / 2 } else { unit / 2 };
                Number::exact((digits + half) / unit, places)
            }
            Number::Float(x) if x.abs() < 1e15 && x.is_finite() => {
                // Too many digits to be exact, so it is no tidy half either.
                let unit = ten(places) as f64;
                let scaled = (x.abs() * unit + 0.5).floor();
                Number::Float(scaled.copysign(x) / unit)
            }
            other => other,
        }
    }

    /// Without zeros at the end.
    fn short(self) -> Number {
        match self {
            Number::Exact { mut digits, mut scale } => {
                while scale > 0 && digits % 10 == 0 {
                    digits /= 10;
                    scale -= 1;
                }
                Number::exact(digits, scale)
            }
            float => float,
        }
    }
}

impl PartialEq for Number {
    fn eq(&self, other: &Number) -> bool {
        self.compare(*other) == Ordering::Equal
    }
}

impl fmt::Display for Number {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self.short() {
            Number::Exact { digits, scale: 0 } => write!(f, "{digits}"),
            Number::Exact { digits, scale } => {
                let width = usize::from(scale) + 1;
                let text = format!("{:0width$}", digits.unsigned_abs());
                let (whole, part) = text.split_at(text.len() - usize::from(scale));
                write!(f, "{}{whole}.{part}", if digits < 0 { "-" } else { "" })
            }
            Number::Float(x) => write!(f, "{x}"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(text: &str) -> Number {
        Number::parse(text).unwrap()
    }

    #[test]
    fn cents_add_up() {
        let mut sum = Number::ZERO;
        for _ in 0..1000 {
            sum = sum.add(n("0.10"));
        }
        assert_eq!(sum.to_string(), "100");
        assert_eq!(n("0.1").add(n("0.2")).to_f64(), 0.3);
        assert_eq!(n("19.99").mul(n("3")).to_string(), "59.97");
        assert_eq!(Number::from_f64(-19.99).to_string(), "-19.99");
    }

    #[test]
    fn rounds_as_a_spreadsheet_does() {
        assert_eq!(n("1.005").round(2).to_string(), "1.01");
        assert_eq!(Number::Float(1.005).round(2).to_string(), "1.01");
        assert_eq!(n("-2.5").round(0).to_string(), "-3");
        assert_eq!(Number::Float(1.0 / 3.0).round(2).to_string(), "0.33");
        assert_eq!(n("12").div(n("0")), None);
    }

    #[test]
    fn large_numbers_stay_right() {
        let big = n("123456789012345678.91");
        assert_eq!(big.add(n("0.09")).to_string(), "123456789012345679");
        assert_eq!(big.to_f64(), 123_456_789_012_345_678.91_f64);
        assert!(matches!(big.mul(big).mul(big), Number::Float(_)));
    }
}
