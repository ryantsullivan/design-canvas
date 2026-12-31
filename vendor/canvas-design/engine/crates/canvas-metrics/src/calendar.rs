//! Days, and the calendar that says what a week, a month, a quarter and a year are. All arithmetic is in
//! whole days since 1 January 1970.

use serde::{Deserialize, Serialize};

pub type Day = i32;

/// Year, month and day of a day (after Howard Hinnant's `civil_from_days`).
pub fn civil(day: Day) -> (i32, u32, u32) {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i32::from(month <= 2);
    (year, month as u32, (doy - (153 * mp + 2) / 5 + 1) as u32)
}

pub fn day_of(year: i32, month: u32, day: u32) -> Day {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = (month as i32 + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day as i32 - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}

fn month_length(year: i32, month: u32) -> u32 {
    match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// `2026-06-30`, when there is such a day.
pub fn parse_day(text: &str) -> Option<Day> {
    let b = text.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let part = |from: usize, to: usize| -> Option<u32> {
        b[from..to]
            .iter()
            .try_fold(0, |n, c| c.is_ascii_digit().then(|| n * 10 + u32::from(c - b'0')))
    };
    let (y, m, d) = (part(0, 4)? as i32, part(5, 7)?, part(8, 10)?);
    ((1..=12).contains(&m) && d >= 1 && d <= month_length(y, m)).then(|| day_of(y, m, d))
}

pub fn write_day(day: Day) -> String {
    let (y, m, d) = civil(day);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Monday is 0.
pub fn weekday(day: Day) -> i32 {
    (day + 3).rem_euclid(7)
}

pub const WEEKDAYS: [&str; 7] =
    ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
pub const MONTHS: [&str; 12] =
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/// A length of time that has a beginning on the calendar.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Hash)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    Day,
    Week,
    Month,
    Quarter,
    Year,
}

/// A stretch of days with a name, such as a holiday season. It is written once for each year.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Season {
    pub name: String,
    #[serde(with = "crate::syntax::day_text")]
    pub from: Day,
    /// The last day, included.
    #[serde(with = "crate::syntax::day_text")]
    pub to: Day,
}

/// How many weeks the three months of a quarter have.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Pattern {
    #[serde(rename = "4-4-5")]
    P445,
    #[serde(rename = "4-5-4")]
    P454,
    #[serde(rename = "5-4-4")]
    P544,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Calendar {
    /// The month that the year begins with, from 1.
    pub first_month: u32,
    /// The day that a week begins with. Monday is 0.
    pub week_start: i32,
    /// Months of whole weeks. The year then begins on a week's first day.
    pub pattern: Option<Pattern>,
    /// With a pattern: the year begins with the week that has the first day of its month, instead of on the
    /// week's first day that is nearest to it.
    pub on_or_before: bool,
    /// A year that begins after January is named for the year it begins in, instead of the one it ends in.
    pub named_by_start: bool,
    pub seasons: Vec<Season>,
}

impl Default for Calendar {
    fn default() -> Self {
        Calendar {
            first_month: 1,
            week_start: 0,
            pattern: None,
            on_or_before: false,
            named_by_start: false,
            seasons: Vec::new(),
        }
    }
}

impl Calendar {
    /// The first day of the year that begins in or around the first month of `year`.
    fn year_start(&self, year: i32) -> Day {
        let first = day_of(year, self.first_month, 1);
        if self.pattern.is_none() {
            return first;
        }
        let before = first - (weekday(first) - self.week_start).rem_euclid(7);
        if self.on_or_before || first - before <= 3 { before } else { before + 7 }
    }

    fn year_index(&self, day: Day) -> i32 {
        let year = civil(day).0;
        if day < self.year_start(year) {
            year - 1
        } else if day >= self.year_start(year + 1) {
            year + 1
        } else {
            year
        }
    }

    /// Weeks from the start of the year to the start of each month, for a calendar of whole weeks.
    fn weeks_before(pattern: Pattern, month: i32) -> i32 {
        let [a, b] = match pattern {
            Pattern::P445 => [4, 8],
            Pattern::P454 => [4, 9],
            Pattern::P544 => [5, 9],
        };
        month / 3 * 13 + [0, a, b][(month % 3) as usize]
    }

    /// Months counted from the year 0, the first of each year being a multiple of twelve.
    fn month_index(&self, day: Day) -> i32 {
        let year = self.year_index(day);
        let within = match self.pattern {
            None => {
                let (y, m, _) = civil(day);
                (y - year) * 12 + m as i32 - self.first_month as i32
            }
            Some(pattern) => {
                let week = (day - self.year_start(year)) / 7;
                (1..12).rev().find(|m| Self::weeks_before(pattern, *m) <= week).unwrap_or(0)
            }
        };
        year * 12 + within
    }

    fn month_start(&self, index: i32) -> Day {
        let (year, within) = (index.div_euclid(12), index.rem_euclid(12));
        match self.pattern {
            None => {
                let months = self.first_month as i32 - 1 + within;
                day_of(year + months / 12, (months % 12) as u32 + 1, 1)
            }
            Some(pattern) => self.year_start(year) + 7 * Self::weeks_before(pattern, within),
        }
    }

    /// The first day of the period that has this day.
    pub fn start(&self, day: Day, unit: Unit) -> Day {
        match unit {
            Unit::Day => day,
            Unit::Week => day - (weekday(day) - self.week_start).rem_euclid(7),
            Unit::Month => self.month_start(self.month_index(day)),
            Unit::Quarter => self.month_start(self.month_index(day).div_euclid(3) * 3),
            Unit::Year => self.year_start(self.year_index(day)),
        }
    }

    /// The first day after the period that has this day.
    pub fn end(&self, day: Day, unit: Unit) -> Day {
        match unit {
            Unit::Day => day + 1,
            Unit::Week => self.start(day, unit) + 7,
            Unit::Month => self.month_start(self.month_index(day) + 1),
            Unit::Quarter => self.month_start((self.month_index(day).div_euclid(3) + 1) * 3),
            Unit::Year => self.year_start(self.year_index(day) + 1),
        }
    }

    /// The same place so many units earlier. The 31st of a month becomes the last day of a shorter one.
    pub fn earlier(&self, day: Day, unit: Unit, n: i32) -> Day {
        let months = match unit {
            Unit::Day => return day - n,
            Unit::Week => return day - 7 * n,
            Unit::Month => n,
            Unit::Quarter => 3 * n,
            Unit::Year => 12 * n,
        };
        if self.pattern.is_none() {
            let (y, m, d) = civil(day);
            let index = y * 12 + m as i32 - 1 - months;
            let (y, m) = (index.div_euclid(12), index.rem_euclid(12) as u32 + 1);
            return day_of(y, m, d.min(month_length(y, m)));
        }
        if unit == Unit::Year {
            let year = self.year_index(day);
            let start = self.year_start(year - n);
            return (start + day - self.year_start(year)).min(self.year_start(year - n + 1));
        }
        let index = self.month_index(day);
        let offset = day - self.month_start(index);
        (self.month_start(index - months) + offset).min(self.month_start(index - months + 1))
    }

    /// The same week in an earlier year. A 53rd week can have none.
    pub fn week_years_earlier(&self, start: Day, n: i32) -> Option<Day> {
        if self.pattern.is_none() {
            return Some(start - 364 * n);
        }
        let year = self.year_index(start);
        let there = self.year_start(year - n) + start - self.year_start(year);
        (there < self.year_start(year - n + 1)).then_some(there)
    }

    /// The number that a year goes by.
    pub fn year_number(&self, day: Day) -> i32 {
        self.year_index(day) + i32::from(self.first_month != 1 && !self.named_by_start)
    }

    fn fiscal(&self) -> bool {
        self.first_month != 1 || self.pattern.is_some()
    }

    /// The month of the year from 1, by the calendar's own first month, and its name.
    pub fn month_of_year(&self, day: Day) -> (i32, &'static str) {
        let n = self.month_index(day).rem_euclid(12);
        (n + 1, MONTHS[((self.first_month as i32 - 1 + n) % 12) as usize])
    }

    pub fn quarter_of_year(&self, day: Day) -> i32 {
        self.month_index(day).rem_euclid(12) / 3 + 1
    }

    pub fn season(&self, day: Day) -> Option<&str> {
        self.seasons.iter().find(|s| s.from <= day && day <= s.to).map(|s| s.name.as_str())
    }

    /// The name of the period that begins on this day.
    pub fn name(&self, start: Day, unit: Unit) -> String {
        let plain = |day| {
            let (y, m, d) = civil(day);
            format!("{d} {} {y}", MONTHS[m as usize - 1])
        };
        let year = || {
            let mark = if self.fiscal() { "FY" } else { "" };
            format!("{mark}{}", self.year_number(start))
        };
        match unit {
            Unit::Day => plain(start),
            Unit::Week => format!("Week of {}", plain(start)),
            Unit::Month if self.pattern.is_some() => {
                format!("{} {}", self.month_of_year(start).1, year())
            }
            Unit::Month => {
                let (y, m, _) = civil(start);
                format!("{} {y}", MONTHS[m as usize - 1])
            }
            Unit::Quarter => format!("Q{} {}", self.quarter_of_year(start), year()),
            Unit::Year => year(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(text: &str) -> Day {
        parse_day(text).unwrap()
    }

    #[test]
    fn days_read_and_write() {
        for day in (-200_000..200_000).step_by(37) {
            let (y, m, dd) = civil(day);
            assert_eq!(day_of(y, m, dd), day);
        }
        assert_eq!(d("1970-01-01"), 0);
        assert_eq!(write_day(d("2024-02-29")), "2024-02-29");
        assert_eq!(parse_day("2025-02-29"), None);
        assert_eq!(WEEKDAYS[weekday(d("2026-12-30")) as usize], "Wednesday");
    }

    #[test]
    fn a_fiscal_year_from_february() {
        let c = Calendar { first_month: 2, ..Calendar::default() };
        assert_eq!(write_day(c.start(d("2026-01-15"), Unit::Year)), "2025-02-01");
        assert_eq!(c.name(d("2025-02-01"), Unit::Year), "FY2026");
        assert_eq!(write_day(c.start(d("2026-01-15"), Unit::Quarter)), "2025-11-01");
        assert_eq!(c.name(d("2025-11-01"), Unit::Quarter), "Q4 FY2026");
        assert_eq!(c.month_of_year(d("2026-01-15")), (12, "Jan"));
    }

    #[test]
    fn a_calendar_of_whole_weeks() {
        // The 4-5-4 calendar that shops use: weeks from Sunday, the year from the Sunday nearest 1 February.
        let c = Calendar {
            first_month: 2,
            week_start: 6,
            pattern: Some(Pattern::P454),
            named_by_start: true,
            ..Calendar::default()
        };
        let starts: Vec<_> = (2022..=2026).map(|y| write_day(c.year_start(y))).collect();
        assert_eq!(starts, ["2022-01-30", "2023-01-29", "2024-02-04", "2025-02-02", "2026-02-01"]);
        // 2023 had 53 weeks. The last one has no match a year before.
        assert_eq!(c.week_years_earlier(d("2024-01-28"), 1), None);
        assert_eq!(write_day(c.start(d("2023-03-01"), Unit::Month)), "2023-02-26");
        assert_eq!(write_day(c.end(d("2023-03-01"), Unit::Month)), "2023-04-02");
        assert_eq!(write_day(c.end(d("2024-01-28"), Unit::Month)), "2024-02-04");
        assert_eq!(c.name(c.start(d("2023-03-01"), Unit::Month), Unit::Month), "Mar FY2023");
        assert_eq!(write_day(c.earlier(d("2024-02-04"), Unit::Year, 1)), "2023-01-29");
    }

    #[test]
    fn earlier_keeps_to_the_month() {
        let c = Calendar::default();
        assert_eq!(write_day(c.earlier(d("2024-02-29"), Unit::Year, 1)), "2023-02-28");
        assert_eq!(write_day(c.earlier(d("2026-03-31"), Unit::Month, 1)), "2026-02-28");
        assert_eq!(write_day(c.earlier(d("2026-01-01"), Unit::Quarter, 1)), "2025-10-01");
    }
}
