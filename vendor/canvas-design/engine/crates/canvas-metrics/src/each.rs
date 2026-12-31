//! A metric for each customer, or for each value of any field, and then one number of all of them, as in
//! `AVERAGE(revenue BY Orders[Customer])`.
//!
//! The field joins the groups of the question without being shown: only what stands inside is divided by it. So
//! everything inside is worked out as if the question had asked for one row for each customer, and is then taken
//! together for each row that is shown.

use std::cell::RefCell;

use crate::adding::add_up;
use crate::compile::{Cell, Condition, Leaf, Row};
use crate::engine::{Asking, Found};
use crate::number::Number;
use crate::ops;
use crate::question::Value;
use crate::schema::Field;
use crate::syntax::Aggregate;
use crate::table::{Col, Map};

/// One number of what a cell is for each value of some fields.
#[derive(Clone, Debug)]
pub(crate) struct Each {
    /// Its place in the list of all of them.
    pub id: usize,
    pub what: Aggregate,
    pub part: Option<Number>,
    /// The groups that are not shown, by their places.
    pub by: Vec<usize>,
    /// The groups that divided the number before those joined them.
    pub scope: Vec<bool>,
    /// Nothing when only the values themselves are counted.
    pub of: Option<Cell>,
    /// Which of the values count.
    pub only: Vec<Cell>,
    /// The rows that say which values there are.
    pub there: Vec<usize>,
}

impl Each {
    pub fn cells(&self) -> impl Iterator<Item = &Cell> {
        self.of.iter().chain(&self.only)
    }

    pub fn leaves(&self, each: &mut dyn FnMut(usize)) {
        self.cells().for_each(|cell| cell.leaves(each));
        self.there.iter().for_each(|i| each(*i));
    }
}

/// Where a number is worked out: a code for each group that is no stretch of time, and one of all periods.
#[derive(Clone)]
pub(crate) struct Place {
    pub codes: Vec<u32>,
    pub period: u32,
}

/// Which values some rows have, by the groups around them.
struct Source {
    /// Its groups that are no stretches of time and stand around.
    around: Vec<usize>,
    /// The number of its period, of those groups and the values alone.
    period_of: Vec<u32>,
    values: Map<Vec<u32>, Vec<Vec<u32>>>,
}

/// The period around each period, and some period for each different one in it.
type Inside = (Vec<u32>, Map<u32, Vec<u32>>);

/// What is looked up again for every row of the answer.
pub(crate) struct Listed {
    /// The fields that are no stretches of time.
    steady: Vec<usize>,
    /// Some period for each different one inside a period around. `None` when no field is a stretch of time.
    inside: Option<Inside>,
    sources: Vec<Source>,
}

pub(crate) struct Working<'a, 'b> {
    asking: &'a Asking<'b>,
    leaves: &'a [Leaf],
    found: &'a [Found],
    /// The groups of each leaf that are no stretches of time.
    steady: Vec<Vec<usize>>,
    listed: Vec<Option<Listed>>,
    /// Where a leaf's key is put together, as there are many to look up.
    key: RefCell<Vec<u32>>,
}

impl<'a, 'b> Working<'a, 'b> {
    pub fn new(
        asking: &'a Asking<'b>,
        leaves: &'a [Leaf],
        found: &'a [Found],
        cells: &[&Cell],
        count: usize,
    ) -> Working<'a, 'b> {
        let mut listed: Vec<Option<Listed>> = Vec::new();
        listed.resize_with(count, || None);
        for cell in cells {
            cell.eaches(&mut |each| listed[each.id] = Some(list(asking, leaves, found, each)));
        }
        let steady = leaves.iter().map(|leaf| asking.steady_groups(&leaf.keep)).collect();
        Working { asking, leaves, found, steady, listed, key: RefCell::default() }
    }

    pub fn value(&self, cell: &Cell, at: &Place) -> Value {
        cell.value(&|i| self.leaf(i, at), &|each| self.each(each, at))
    }

    fn leaf(&self, i: usize, at: &Place) -> Value {
        let (found, leaf) = (&self.found[i], &self.leaves[i]);
        if let Some(why) = found.why {
            return Value::Error(why);
        }
        let mut own = self.key.borrow_mut();
        own.clear();
        own.extend(self.steady[i].iter().map(|group| at.codes[*group]));
        own.push(found.period_of.as_ref().map_or(at.period, |of| of[at.period as usize]));
        found.values.get(&*own).cloned().unwrap_or_else(|| match leaf.what {
            // Nothing was counted.
            Aggregate::Count | Aggregate::CountUnique
                if own.last().is_none_or(|period| !found.unknown.contains(period)) =>
            {
                Value::Number(Number::ZERO)
            }
            _ => Value::Blank,
        })
    }

    /// Goes to the places of all values that have rows here and that count.
    pub fn places(
        &self,
        each: &Each,
        at: &Place,
        visit: &mut dyn FnMut(&Place),
    ) -> std::result::Result<(), Value> {
        let Some(listed) = &self.listed[each.id] else { return Ok(()) };
        let mut why = None;
        each.leaves(&mut |i| why = why.or(self.found[i].why));
        if let Some(why) = why {
            return Err(Value::Error(why));
        }
        let own = [at.period];
        let periods = match &listed.inside {
            None => &own[..],
            Some((around, inside)) => {
                inside.get(&around[at.period as usize]).map_or(&[][..], |all| all)
            }
        };
        let mut place = at.clone();
        for period in periods {
            let mut seen: std::collections::HashSet<&Vec<u32>> = std::collections::HashSet::new();
            for source in &listed.sources {
                let mut key: Vec<u32> = source.around.iter().map(|i| at.codes[*i]).collect();
                key.push(source.period_of[*period as usize]);
                for values in source.values.get(&key).into_iter().flatten() {
                    if listed.sources.len() > 1 && !seen.insert(values) {
                        continue;
                    }
                    place.period = *period;
                    for (group, code) in listed.steady.iter().zip(values) {
                        place.codes[*group] = *code;
                    }
                    let mut counts = true;
                    for only in &each.only {
                        let found = self.value(only, &place);
                        if matches!(found, Value::Error(_)) {
                            return Err(found);
                        }
                        counts &= ops::truth(&found);
                    }
                    if counts {
                        visit(&place);
                    }
                }
            }
        }
        Ok(())
    }

    fn each(&self, each: &Each, at: &Place) -> Value {
        let (mut count, mut values) = (0, Vec::new());
        let went = self.places(each, at, &mut |place| {
            count += 1;
            values.extend(each.of.iter().map(|of| self.value(of, place)));
        });
        if let Err(why) = went {
            return why;
        }
        if each.of.is_none() {
            return Value::Number(Number::whole(count));
        }
        let cells = vec![0; values.len()];
        match Col::from_values(values) {
            Ok(column) => add_up(each.what, each.part, &column, None, &cells, 1).value(&[0]),
            Err(_) => Value::Blank,
        }
    }

    /// The same as a condition on rows, for showing those behind a number.
    pub fn condition(&self, each: &Each, at: &Place) -> Option<Condition> {
        let [group] = each.by[..] else { return None };
        let mut values = Vec::new();
        self.places(each, at, &mut |place| values.push(self.asking.value_at(group, place, 0)))
            .ok()?;
        Some(picked(self.asking.groups[group], values))
    }
}

/// A field that has one of these values, as an answer shows them.
pub(crate) fn picked(field: Field, values: Vec<Value>) -> Condition {
    let plain = |value| match value {
        Value::Period { from, .. } => Value::Date(from),
        Value::Step { name, .. } => Value::Text(name),
        value => value,
    };
    let values = values.into_iter().map(plain).collect();
    Condition { is: Row::In(Box::new(Row::Field(field)), values), fields: vec![field] }
}

fn list(asking: &Asking, leaves: &[Leaf], found: &[Found], each: &Each) -> Listed {
    let is_steady = |group: &usize| !asking.is_stretch(*group);
    let (steady, timed): (Vec<usize>, Vec<usize>) = each.by.iter().partition(|i| is_steady(i));
    let stands = |i: usize| each.scope.get(i).is_some_and(|own| *own);
    let within = |i: usize| stands(i) || each.by.contains(&i);
    let mut inside = None;
    if !timed.is_empty() {
        let (around, own) = (asking.numbers(&stands), asking.numbers(&within));
        let mut seen = std::collections::HashSet::new();
        let mut all: Map<u32, Vec<u32>> = Map::default();
        // The last one is for rows without a date, which are in no period.
        for period in 0..own.len() - 1 {
            if seen.insert(own[period]) {
                all.entry(around[period]).or_default().push(period as u32);
            }
        }
        inside = Some((around, all));
    }
    let mut own: Vec<usize> = Vec::new();
    for i in &each.there {
        if !own.contains(i) {
            own.push(*i);
        }
    }
    let source = |leaf: usize| {
        let keep = &leaves[leaf].keep;
        let period_of = asking.numbers(&|i| keep[i] && within(i));
        // The number that each period of the leaf itself has among those.
        let mut among: Vec<u32> = vec![0; period_of.len()];
        for (period, number) in period_of.iter().enumerate() {
            let own = found[leaf].period_of.as_ref().map_or(period as u32, |of| of[period]);
            if own as usize >= among.len() {
                among.resize(own as usize + 1, 0);
            }
            among[own as usize] = *number;
        }
        let kept = asking.steady_groups(keep);
        let around: Vec<usize> = kept.iter().copied().filter(|i| stands(*i)).collect();
        let place = |group: &usize| kept.iter().position(|i| i == group).unwrap_or(0);
        let blank: Vec<(usize, u32)> =
            steady.iter().map(|group| (place(group), asking.blank_of(*group))).collect();
        let heads: Vec<usize> = around.iter().map(place).collect();
        // What another one inside is divided by gives the same value more than once.
        let twice = (0..keep.len()).any(|i| keep[i] && !within(i));
        let mut values: Map<Vec<u32>, Vec<Vec<u32>>> = Map::default();
        let mut seen = std::collections::HashSet::new();
        for key in found[leaf].values.keys() {
            // Nobody knows whose a row without a value is.
            if blank.iter().any(|(at, blank)| key[*at] == *blank) {
                continue;
            }
            let mut head: Vec<u32> = heads.iter().map(|at| key[*at]).collect();
            head.push(among[key[kept.len()] as usize]);
            let own: Vec<u32> = blank.iter().map(|(at, _)| key[*at]).collect();
            if !twice || seen.insert((head.clone(), own.clone())) {
                values.entry(head).or_default().push(own);
            }
        }
        // Always in one order, as sums of fractions can differ in their last digits.
        values.values_mut().for_each(|all| ops::put_in_order(all, Ord::cmp));
        Source { around, period_of, values }
    };
    let sources = own.into_iter().map(source).collect();
    Listed { steady, inside, sources }
}

/// The rows that have a value in each of these fields.
pub(crate) fn filled(field: Field) -> Condition {
    let blank = Row::In(Box::new(Row::Field(field)), vec![Value::Blank]);
    Condition { is: Row::Not(Box::new(blank)), fields: vec![field] }
}
