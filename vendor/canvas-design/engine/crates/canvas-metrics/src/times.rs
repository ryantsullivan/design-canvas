//! Which days a number is for, after the words that move them: an earlier year, the last 28 days, a filter.

use crate::calendar::{Calendar, Day, Unit, civil};
use crate::compile::Step;
use crate::question::Unworkable;
use crate::syntax::{Earlier, Window};

/// Days from the first to before the second.
pub(crate) type Run = (Day, Day);

#[derive(Clone, Copy)]
struct Moving {
    from: Day,
    /// Where the period ends.
    to: Day,
    /// Where it ends for now, when it is not over.
    now: Day,
}

pub(crate) struct Moved {
    pub runs: Vec<Run>,
    /// The period was not over, and an earlier one was cut as short.
    pub cut: bool,
    /// A window would begin before the data.
    pub short: bool,
}

pub(crate) struct Times<'a> {
    pub calendar: &'a Calendar,
    /// The shortest period that the answer is divided into.
    pub each: Option<Unit>,
    /// Whether anything says which days: a period of the answer, or a filter.
    pub bounded: bool,
    /// Only the last day counts.
    pub at_end: bool,
    pub as_of: Day,
    /// The first day of the table.
    pub first: Day,
}

impl Times<'_> {
    /// `last` is the last day of a table.
    /// Whether a condition of the calendar holds is asked by `within`, by the place of its step.
    pub fn follow(
        &self,
        runs: &[Run],
        steps: &[Step],
        within: &dyn Fn(usize, Day) -> bool,
        last: &dyn Fn(usize) -> Option<Day>,
    ) -> Result<Moved, Unworkable> {
        let mut now: Vec<Moving> = runs
            .iter()
            .filter(|(from, _)| *from <= self.as_of)
            .map(|(from, to)| Moving { from: *from, to: *to, now: (*to).min(self.as_of + 1) })
            .collect();
        let (mut cut, mut short) = (false, false);
        let mut bounded = self.bounded;
        for (i, step) in steps.iter().enumerate() {
            match step {
                Step::Back(earlier) => {
                    if !bounded {
                        // What runs up to a day needs no period: it goes back from the last day there is.
                        let runs_up = self.at_end
                            || steps[i + 1..].iter().any(|step| matches!(step, Step::Over(_)));
                        if !runs_up || *earlier == Earlier::Previous {
                            return Err(Unworkable::NeedsPeriod);
                        }
                        bounded = true;
                        let end = now.iter().map(|m| m.now).max();
                        now = end
                            .map(|end| Moving { from: end - 1, to: end, now: end })
                            .into_iter()
                            .collect();
                    }
                    cut |= now.iter().any(|m| m.now < m.to);
                    now = match earlier {
                        Earlier::Ago { n, unit } => self.back(&now, *unit, *n),
                        Earlier::Previous => self.previous(&now),
                    };
                }
                Step::Over(window) => {
                    bounded = true;
                    let Some(end) = now.iter().map(|m| m.now).max() else { continue };
                    let from = match window {
                        Window::Last { n, unit } => self.calendar.earlier(end, *unit, *n),
                        Window::ToDate { unit } => self.calendar.start(end - 1, *unit),
                        Window::AllToDate => self.first.min(end),
                    };
                    short |= matches!(window, Window::Last { .. }) && from < self.first;
                    now = vec![Moving { from, to: end, now: end }];
                }
                Step::UpTo(table) => {
                    let Some(last) = last(*table) else { continue };
                    now.retain(|m| m.from <= last);
                    now.iter_mut().for_each(|m| m.now = m.now.min(last + 1));
                }
                Step::Within(_) => {
                    bounded = true;
                    let mut kept: Vec<Moving> = Vec::new();
                    for m in now {
                        // Before the first day there are no rows, so nothing is lost there.
                        let mut open = false;
                        for day in m.from.max(self.first)..m.to {
                            if !within(i, day) {
                                open = false;
                                continue;
                            }
                            let to = day + 1;
                            match kept.last_mut() {
                                Some(last) if open => {
                                    last.to = to;
                                    last.now = to.min(m.now);
                                }
                                _ => kept.push(Moving { from: day, to, now: to.min(m.now) }),
                            }
                            open = true;
                        }
                    }
                    now = kept;
                }
            }
        }
        // They are nearly always in order already, so each goes to the end.
        let mut runs: Vec<Run> = Vec::with_capacity(now.len());
        for run in now.iter().map(|m| (m.from, m.now)).filter(|(from, to)| from < to) {
            runs.insert(runs.partition_point(|other| *other <= run), run);
        }
        let mut joined: Vec<Run> = Vec::with_capacity(runs.len());
        for (from, to) in runs {
            match joined.last_mut() {
                Some(last) if from <= last.1 => last.1 = last.1.max(to),
                _ => joined.push((from, to)),
            }
        }
        Ok(Moved { runs: joined, cut, short })
    }

    fn back(&self, now: &[Moving], unit: Unit, n: i32) -> Vec<Moving> {
        let c = self.calendar;
        now.iter()
            .filter_map(|m| {
                let length = m.to - m.from;
                let keep =
                    |from: Day| Moving { from, to: from + length, now: from + m.now - m.from };
                let whole_week = length == 7 && c.start(m.from, Unit::Week) == m.from;
                if self.each == Some(Unit::Week) || whole_week {
                    // A week is compared with a week, so that both have the same weekdays.
                    let start = c.start(m.from, Unit::Week);
                    let there = match unit {
                        Unit::Year => c.week_years_earlier(start, n)?,
                        Unit::Quarter => start - 91 * n,
                        Unit::Month => start - 28 * n,
                        Unit::Week => start - 7 * n,
                        Unit::Day => start - n,
                    };
                    return Some(keep(there + m.from - start));
                }
                let from = c.earlier(m.from, unit, n);
                if length <= 7 || matches!(unit, Unit::Day | Unit::Week) {
                    // The day after the end of a year of 52 weeks belongs to the next one.
                    let gone = c.pattern.is_some() && unit == Unit::Year && {
                        c.start(from, Unit::Year)
                            != c.start(c.earlier(c.start(m.from, unit), unit, n), unit)
                    };
                    return (!gone).then(|| keep(from));
                }
                let end = |day: Day| {
                    // The end of a month stays the end of a month, however long that one is.
                    if c.pattern.is_some() || civil(day).2 == 1 {
                        c.earlier(day, unit, n)
                    } else {
                        c.earlier(day - 1, unit, n) + 1
                    }
                };
                Some(Moving { from, to: end(m.to), now: end(m.now) })
            })
            .filter(|m| m.from < m.to)
            .collect()
    }

    fn previous(&self, now: &[Moving]) -> Vec<Moving> {
        if let Some(unit) = self.each {
            return self.back(now, unit, 1);
        }
        let (Some(first), Some(last)) = (now.first(), now.last()) else { return Vec::new() };
        let (from, to) = (first.from, last.to);
        let c = self.calendar;
        for unit in [Unit::Year, Unit::Quarter, Unit::Month] {
            if c.start(from, unit) != from || c.start(to, unit) != to {
                continue;
            }
            let (mut n, mut day) = (0, from);
            while day < to {
                day = c.end(day, unit);
                n += 1;
            }
            return self.back(now, unit, n);
        }
        let length = to - from;
        now.iter()
            .map(|m| Moving { from: m.from - length, to: m.to - length, now: m.now - length })
            .collect()
    }
}
