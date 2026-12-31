//! Clock times and lengths of time that a file has as text: `07:45`, `1:05.32`, `7:45 pm`, `2 h 10`.

use crate::number::Number;

pub(crate) struct Clock {
    pub seconds: Number,
    /// The hour of the day, for what is a time of the day. Buses after midnight can have 25.
    pub hour: Option<i64>,
}

/// `None` when it is not certain what the text says, such as `0745` or `7:5`.
pub(crate) fn read(text: &str) -> Option<Clock> {
    let text = text.trim().to_lowercase().replace(',', ".");
    let (negative, text) = match text.strip_prefix(['-', '−']) {
        Some(rest) => (true, rest.trim_start()),
        None => (false, &text[..]),
    };
    let half = |ends: [&str; 2]| ends.iter().find_map(|end| text.strip_suffix(end));
    let (text, noon) = match (half(["am", "a.m."]), half(["pm", "p.m."])) {
        (Some(rest), _) => (rest.trim_end(), Some(0)),
        (_, Some(rest)) => (rest.trim_end(), Some(12)),
        _ => (text, None),
    };
    let mut clock = if text.contains(':') || noon.is_some() {
        with_colons(text, noon)?
    } else if text.ends_with(|c: char| c.is_ascii_digit()) && !text.contains(char::is_alphabetic) {
        // Seconds alone, beside others such as `1:05.32`. A whole number could be anything.
        let seconds = Number::parse(text).filter(|_| text.contains('.'))?;
        Clock { seconds, hour: None }
    } else {
        Clock { seconds: with_units(text)?, hour: None }
    };
    if negative {
        clock = Clock { seconds: clock.seconds.neg(), hour: None };
    }
    Some(clock)
}

fn whole(text: &str, most: i64) -> Option<i64> {
    let digits = !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    digits.then(|| text.parse().ok()).flatten().filter(|n| *n <= most)
}

fn seconds(whole: i64) -> Number {
    Number::whole(whole.into())
}

fn with_colons(text: &str, noon: Option<i64>) -> Option<Clock> {
    let parts: Vec<&str> = text.split(':').collect();
    let first = whole(parts[0], 9_999)?;
    let two = |part: &str| if part.len() == 2 { whole(part, 59) } else { None };
    let (hour, rest) = match (&parts[1..], noon) {
        ([], Some(_)) => (first, seconds(0)),
        ([minutes], _) if !minutes.contains('.') => (first, seconds(two(minutes)? * 60)),
        ([last], None) => {
            two(last.split('.').next()?)?;
            let seconds = seconds(first * 60).add(Number::parse(last)?);
            return Some(Clock { seconds, hour: None });
        }
        ([minutes, last], _) => {
            two(last.split('.').next()?)?;
            (first, seconds(two(minutes)? * 60).add(Number::parse(last)?))
        }
        _ => return None,
    };
    let hour = match noon {
        Some(noon) => (1..=12).contains(&hour).then_some(hour % 12 + noon)?,
        None => hour,
    };
    Some(Clock { seconds: seconds(hour * 3600).add(rest), hour: Some(hour) })
}

/// `2 h 10 min`, `2h10`, `45 min`, `1.5 hours`.
fn with_units(text: &str) -> Option<Number> {
    let mut sum = Number::ZERO;
    let mut last = i64::MAX;
    let mut rest = text;
    while !rest.is_empty() {
        let end = rest.find(|c: char| !c.is_ascii_digit() && c != '.').unwrap_or(rest.len());
        let n = Number::parse(&rest[..end])?;
        rest = rest[end..].trim_start();
        let end = rest.find(|c: char| !c.is_alphabetic()).unwrap_or(rest.len());
        let unit = match &rest[..end] {
            "h" | "hr" | "hrs" | "hour" | "hours" => 3600,
            "m" | "min" | "mins" | "minute" | "minutes" => 60,
            "s" | "sec" | "secs" | "second" | "seconds" => 1,
            // The minutes of `2 h 10`.
            "" if last == 3600 && rest.is_empty() => 60,
            _ => return None,
        };
        if unit >= last {
            return None;
        }
        last = unit;
        sum = sum.add(n.mul(seconds(unit)));
        rest = rest[end..].trim_start_matches(['.', ' ']);
    }
    (last < i64::MAX).then_some(sum)
}

#[cfg(test)]
mod tests {
    #[test]
    fn clocks_and_lengths() {
        for (text, seconds, hour) in [
            ("07:45", "27900", Some(7)),
            ("07:45:10", "27910", Some(7)),
            ("25:10:00", "90600", Some(25)),
            ("1:05.32", "65.32", None),
            ("1:05,32", "65.32", None),
            ("58.90", "58.9", None),
            ("1:02:03.5", "3723.5", Some(1)),
            ("12:05 am", "300", Some(0)),
            ("7:45PM", "71100", Some(19)),
            ("12 p.m.", "43200", Some(12)),
            ("2 h 10", "7800", None),
            ("2h10m", "7800", None),
            ("1.5 hours", "5400", None),
            ("45 min.", "2700", None),
            ("-0:30", "-1800", None),
        ] {
            let clock = super::read(text).unwrap_or_else(|| panic!("{text}"));
            assert_eq!((clock.seconds.to_string().as_str(), clock.hour), (seconds, hour), "{text}");
        }
        for text in [
            "",
            "0745",
            "45",
            "7:5",
            "7:60",
            "13:00 pm",
            "late",
            "10 min 2 h",
            "7:45:1",
            "h",
            "1:2:3:4",
            "-",
        ] {
            assert!(super::read(text).is_none(), "{text}");
        }
    }
}
