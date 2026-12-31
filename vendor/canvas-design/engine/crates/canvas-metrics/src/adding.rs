//! The adding up: one pass over the rows of a table, into one cell for each group.

use crate::number::Number;
use crate::ops;
use crate::question::{Unworkable, Value};
use crate::syntax::Aggregate;
use crate::table::{Col, Data, NONE};

/// Stands for a row that does not count.
pub(crate) const OUT: u32 = NONE;

enum Sums {
    /// Only how many are filled in.
    Count,
    Exact(Vec<i128>, u8),
    /// With what rounding loses, after Neumaier.
    Float(Vec<(f64, f64)>),
    LeastExact(Vec<i64>),
    LeastFloat(Vec<f64>),
    /// Mean, and sum of squares around it, after Welford.
    Spread(Vec<(f64, f64)>),
    AllExact(Vec<Vec<i64>>, u8),
    AllFloat(Vec<Vec<f64>>),
    /// The different values, by their numbers below the last part.
    Different(Vec<Vec<u32>>, usize),
}

pub(crate) struct Added {
    what: Aggregate,
    part: Number,
    /// How many are filled in, by cell.
    pub filled: Vec<u32>,
    sums: Sums,
    bad: Vec<(u32, Unworkable)>,
    /// What a value of `LeastExact` stands for.
    sample: Data,
    /// Running sums over the cells in an order, so a stretch of them takes two steps.
    running: Option<(Vec<i128>, Vec<u64>)>,
}

fn plus((sum, lost): (f64, f64), x: f64) -> (f64, f64) {
    let total = sum + x;
    let lost = lost + if sum.abs() >= x.abs() { (sum - total) + x } else { (x - total) + sum };
    (total, lost)
}

pub(crate) fn add_up(
    what: Aggregate,
    part: Option<Number>,
    column: &Col,
    codes: Option<(&[u32], usize)>,
    cells: &[u32],
    count: usize,
) -> Added {
    let mut filled = vec![0u32; count];
    let blanks = &column.blank;
    let most = what == Aggregate::Max;
    /// Runs over the rows that count and are filled in.
    macro_rules! each {
        ($v:expr, |$cell:ident, $x:ident| $body:expr) => {
            if blanks.is_empty() {
                for (cell, x) in cells.iter().zip($v) {
                    if *cell != OUT {
                        let ($cell, $x) = (*cell as usize, *x);
                        filled[$cell] += 1;
                        $body;
                    }
                }
            } else {
                for ((cell, x), blank) in cells.iter().zip($v).zip(blanks) {
                    if *cell != OUT && !*blank {
                        let ($cell, $x) = (*cell as usize, *x);
                        filled[$cell] += 1;
                        $body;
                    }
                }
            }
        };
    }
    let as_floats = || -> Vec<f64> {
        match &column.data {
            Data::Exact(v, scale) => {
                v.iter().map(|x| Number::exact((*x).into(), *scale).to_f64()).collect()
            }
            Data::Float(v) => v.clone(),
            _ => vec![0.0; column.len()],
        }
    };
    let sums = match what {
        Aggregate::Count => {
            match &column.data {
                Data::Text(v, _) => {
                    for (cell, code) in cells.iter().zip(v) {
                        if *cell != OUT && *code != NONE {
                            filled[*cell as usize] += 1;
                        }
                    }
                }
                _ => {
                    for (i, cell) in cells.iter().enumerate() {
                        if *cell != OUT && !column.is_blank(i) {
                            filled[*cell as usize] += 1;
                        }
                    }
                }
            }
            Sums::Count
        }
        Aggregate::CountUnique => {
            let mut all = vec![Vec::new(); count];
            let (codes, different) = codes.unwrap_or((&[], 0));
            for (cell, code) in cells.iter().zip(codes) {
                if *cell != OUT && *code != NONE {
                    filled[*cell as usize] += 1;
                    all[*cell as usize].push(*code);
                }
            }
            Sums::Different(all, different)
        }
        Aggregate::Sum | Aggregate::Average | Aggregate::Last | Aggregate::First => {
            match &column.data {
                Data::Exact(v, scale) => {
                    let mut sums = vec![0i128; count];
                    each!(v, |cell, x| sums[cell] += i128::from(x));
                    Sums::Exact(sums, *scale)
                }
                _ => {
                    let v = as_floats();
                    let mut sums = vec![(0.0, 0.0); count];
                    each!(&v, |cell, x| sums[cell] = plus(sums[cell], x));
                    Sums::Float(sums)
                }
            }
        }
        Aggregate::Min | Aggregate::Max => match &column.data {
            Data::Exact(v, _) | Data::Time(v) => {
                let mut out = vec![if most { i64::MIN } else { i64::MAX }; count];
                each!(v, |cell, x| {
                    out[cell] = if most { out[cell].max(x) } else { out[cell].min(x) };
                });
                Sums::LeastExact(out)
            }
            Data::Day(v) => {
                let mut out = vec![if most { i32::MIN } else { i32::MAX }; count];
                each!(v, |cell, x| {
                    out[cell] = if most { out[cell].max(x) } else { out[cell].min(x) };
                });
                Sums::LeastExact(out.into_iter().map(i64::from).collect())
            }
            Data::Float(v) => {
                let start = if most { f64::NEG_INFINITY } else { f64::INFINITY };
                let mut out = vec![start; count];
                each!(v, |cell, x| {
                    out[cell] = if most { out[cell].max(x) } else { out[cell].min(x) };
                });
                Sums::LeastFloat(out)
            }
            _ => Sums::Count,
        },
        Aggregate::Stdev => {
            let v = as_floats();
            let mut spread = vec![(0.0, 0.0); count];
            each!(&v, |cell, x| {
                let (mean, squares) = spread[cell];
                let off = x - mean;
                let mean = mean + off / f64::from(filled[cell]);
                spread[cell] = (mean, squares + off * (x - mean));
            });
            Sums::Spread(spread)
        }
        Aggregate::Median | Aggregate::Percentile => match &column.data {
            Data::Exact(v, scale) => {
                let mut all = vec![Vec::new(); count];
                each!(v, |cell, x| all[cell].push(x));
                Sums::AllExact(all, *scale)
            }
            _ => {
                let v = as_floats();
                let mut all = vec![Vec::new(); count];
                each!(&v, |cell, x| all[cell].push(x));
                Sums::AllFloat(all)
            }
        },
    };
    let mut bad: Vec<(u32, Unworkable)> = column
        .bad
        .iter()
        .filter_map(|(row, why)| {
            Some((cells[*row as usize], *why)).filter(|(cell, _)| *cell != OUT)
        })
        .collect();
    crate::ops::put_in_order(&mut bad, |a, b| a.0.cmp(&b.0));
    bad.dedup_by_key(|(cell, _)| *cell);
    let sample = match &column.data {
        Data::Exact(_, scale) => Data::Exact(Vec::new(), *scale),
        Data::Day(_) => Data::Day(Vec::new()),
        Data::Time(_) => Data::Time(Vec::new()),
        _ => Data::Float(Vec::new()),
    };
    let part = part.unwrap_or(Number::exact(5, 1));
    Added { what, part, filled, sums, bad, sample, running: None }
}

impl Added {
    /// Prepares for `stretches` over cells in this order.
    pub fn run_along(&mut self, order: &[u32]) {
        let sums = match (&self.sums, self.what) {
            (Sums::Exact(sums, _), _) => Some(sums),
            (Sums::Count, _) => None,
            _ => return,
        };
        let mut running = (vec![0i128], vec![0u64]);
        for (i, cell) in order.iter().enumerate() {
            let cell = *cell as usize;
            running.0.push(running.0[i] + sums.map_or(0, |s| s[cell]));
            running.1.push(running.1[i] + u64::from(self.filled[cell]));
        }
        self.running = Some(running);
    }

    fn problem(&self, cell: u32) -> Option<Unworkable> {
        let at = self.bad.binary_search_by_key(&cell, |(cell, _)| *cell).ok()?;
        Some(self.bad[at].1)
    }

    /// The value for some stretches of `order` together. They do not overlap.
    pub fn stretches(&self, order: &[u32], stretches: &[(usize, usize)]) -> Value {
        if let Some((sums, filled)) = self.running.as_ref().filter(|_| self.bad.is_empty()) {
            let (mut sum, mut n) = (0, 0);
            for (from, to) in stretches {
                sum += sums[*to] - sums[*from];
                n += filled[*to] - filled[*from];
            }
            return self.sum_value(sum, n);
        }
        let cells: Vec<u32> =
            stretches.iter().flat_map(|(from, to)| order[*from..*to].iter().copied()).collect();
        self.value(&cells)
    }

    fn sum_value(&self, sum: i128, n: u64) -> Value {
        let scale = if let Sums::Exact(_, scale) = self.sums { scale } else { 0 };
        let sum = Number::exact(sum, scale);
        match self.what {
            Aggregate::Count => Value::Number(Number::whole(n.into())),
            _ if n == 0 => Value::Blank,
            Aggregate::Average => {
                sum.div(Number::whole(n.into())).map_or(Value::Blank, Value::Number)
            }
            _ => Value::Number(sum),
        }
    }

    /// The value for some cells together.
    pub fn value(&self, cells: &[u32]) -> Value {
        if !self.bad.is_empty()
            && let Some(why) = cells.iter().find_map(|cell| self.problem(*cell))
        {
            return Value::Error(why);
        }
        let n: u64 = cells.iter().map(|cell| u64::from(self.filled[*cell as usize])).sum();
        if n == 0 && !matches!(self.what, Aggregate::Count | Aggregate::CountUnique) {
            return Value::Blank;
        }
        let own = cells.iter().map(|cell| *cell as usize);
        match &self.sums {
            Sums::Count => self.sum_value(0, n),
            Sums::Exact(sums, _) => self.sum_value(own.map(|cell| sums[cell]).sum(), n),
            Sums::Float(sums) => {
                let mut total = (0.0, 0.0);
                for cell in own {
                    total = plus(plus(total, sums[cell].0), sums[cell].1);
                }
                let sum = total.0 + total.1;
                let average = self.what == Aggregate::Average;
                Value::Number(Number::Float(if average { sum / n as f64 } else { sum }))
            }
            Sums::LeastExact(least) => {
                let each = own.filter(|cell| self.filled[*cell] > 0).map(|cell| least[cell]);
                let found = if self.what == Aggregate::Max { each.max() } else { each.min() };
                let Some(x) = found else { return Value::Blank };
                match &self.sample {
                    Data::Exact(_, scale) => Value::Number(Number::exact(x.into(), *scale)),
                    Data::Day(_) => Value::Date(x as i32),
                    _ => Value::Time(x),
                }
            }
            Sums::LeastFloat(least) => {
                let each = own.filter(|cell| self.filled[*cell] > 0).map(|cell| least[cell]);
                let max = self.what == Aggregate::Max;
                let found = each.reduce(|a, b| if max { a.max(b) } else { a.min(b) });
                found.map_or(Value::Blank, |x| Value::Number(Number::Float(x)))
            }
            Sums::Spread(spread) => {
                let (mut count, mut mean, mut squares) = (0.0, 0.0, 0.0);
                for cell in own.filter(|cell| self.filled[*cell] > 0) {
                    let (more, (its, own)) = (f64::from(self.filled[cell]), spread[cell]);
                    let off = its - mean;
                    let total = count + more;
                    squares += own + off * off * count * more / total;
                    mean += off * more / total;
                    count = total;
                }
                // One value has no spread.
                if count < 2.0 {
                    return Value::Blank;
                }
                Value::Number(Number::Float((squares / (count - 1.0)).sqrt()))
            }
            Sums::AllExact(all, scale) => {
                let mut v: Vec<i64> = own.flat_map(|cell| all[cell].iter().copied()).collect();
                v.sort_unstable();
                self.at_part(v.len(), |i| Number::exact(v[i].into(), *scale))
            }
            Sums::AllFloat(all) => {
                let mut v: Vec<f64> = own.flat_map(|cell| all[cell].iter().copied()).collect();
                ops::sort_floats(&mut v);
                self.at_part(v.len(), |i| Number::Float(v[i]))
            }
            Sums::Different(all, different) => {
                // A bit for each value there is, or a list where there are few.
                let found = if n as usize > different / 32 {
                    let mut seen = vec![0u64; different / 64 + 1];
                    for code in own.flat_map(|cell| &all[cell]) {
                        seen[*code as usize / 64] |= 1 << (code % 64);
                    }
                    seen.iter().map(|bits| u64::from(bits.count_ones())).sum()
                } else {
                    // As `i64`, which is sorted elsewhere too. Only which are the same matters.
                    let mut codes: Vec<i64> = own
                        .flat_map(|cell| all[cell].iter().map(|code| i64::from(*code)))
                        .collect();
                    codes.sort_unstable();
                    codes.dedup();
                    codes.len() as u64
                };
                Value::Number(Number::whole(found.into()))
            }
        }
    }

    /// Between the two values nearest to a part of the way, as `PERCENTILE` in a spreadsheet does it.
    fn at_part(&self, count: usize, sorted: impl Fn(usize) -> Number) -> Value {
        if count == 0 {
            return Value::Blank;
        }
        let place = self.part.mul(Number::whole(count as i128 - 1));
        let below = (place.to_f64().floor() as usize).min(count - 1);
        let past = place.sub(Number::whole(below as i128));
        let low = sorted(below);
        if past.is_zero() || below + 1 == count {
            return Value::Number(low);
        }
        Value::Number(low.add(sorted(below + 1).sub(low).mul(past)))
    }
}
