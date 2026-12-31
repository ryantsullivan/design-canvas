//! Links on which a row can belong to many rows of another table, such as an order whose customer has two tags.
//!
//! Such a row counts once under each tag, and once in a total. So before anything is added up, the rows of a table are
//! listed once for each different group that they are in: twice with the same tag is once. All filters on the other
//! table are about one and the same row of it.

use std::sync::Arc;

use crate::compile::Condition;
use crate::error::{Code, Result, fail};
use crate::ops;
use crate::question::{Unworkable, Value};
use crate::ranges::Cut;
use crate::rows::{Kept, work_out};
use crate::schema::{Field, Schema, Several};
use crate::table::{Map, NONE};

/// A group of a question, with the numbers of its values.
#[derive(Clone, Debug)]
pub(crate) struct Group {
    pub field: (usize, usize),
    pub cut: Cut,
    /// How many values it has. A blank comes after them.
    pub size: u32,
    /// What a top five makes of each.
    pub renamed: Option<Arc<Vec<u32>>>,
}

impl Group {
    /// `NONE` for what a top five leaves out.
    fn code(&self, code: u32) -> u32 {
        let code = code.min(self.size);
        self.renamed.as_ref().map_or(code, |renamed| renamed[code as usize])
    }
}

/// The rows of a table that count, in their order, once for each group that they are in.
#[derive(Default)]
pub(crate) struct Spread {
    pub rows: Vec<u32>,
    /// For each group the number of its value in each of those.
    pub codes: Vec<Vec<u32>>,
    pub bad: Option<Unworkable>,
}

/// What a link to many is needed for.
struct Branch {
    /// The links to one row before it.
    before: Vec<usize>,
    way: usize,
    conditions: Vec<Arc<Condition>>,
    /// By their places.
    groups: Vec<usize>,
}

/// More than this takes a page seconds, and more memory than it has.
const MOST: usize = 30_000_000;

impl Schema {
    fn several(&self, way: usize) -> Option<&Several> {
        self.ways[way].several.as_ref()
    }

    /// The way to a field, up to and with the first link on it that leads to many rows.
    fn to_many(&self, table: usize, field: Field) -> Result<Option<Vec<usize>>> {
        let Field::Own(to, _) = field else { return Ok(None) };
        let mut path = self.path(table, to)?;
        let at = path.iter().position(|way| self.several(*way).is_some());
        Ok(at.map(|at| {
            path.truncate(at + 1);
            path
        }))
    }

    pub fn is_many(&self, table: usize, field: Field) -> Result<bool> {
        Ok(self.to_many(table, field)?.is_some())
    }
}

fn branch(all: &mut Vec<Branch>, mut path: Vec<usize>) -> Option<&mut Branch> {
    let way = path.pop()?;
    let at = all.iter().position(|b| b.way == way).unwrap_or(all.len());
    if at == all.len() {
        all.push(Branch { before: path, way, conditions: Vec::new(), groups: Vec::new() });
    }
    all.get_mut(at)
}

pub(crate) fn spread(
    kept: &mut Kept,
    s: &Schema,
    table: usize,
    conditions: &[Arc<Condition>],
    groups: &[Group],
) -> Result<Spread> {
    let mut out = Spread::default();
    let mut branches = Vec::new();
    let mut counts = vec![true; s.tables[table].rows];
    for condition in conditions {
        let mut ways = Vec::new();
        for field in &condition.fields {
            let way = s.to_many(table, *field)?;
            if !ways.contains(&way) {
                ways.push(way);
            }
        }
        if ways.len() > 1 {
            let names: Vec<String> =
                condition.fields.iter().map(|field| s.name(*field).to_string()).collect();
            let message = format!(
                "A filter mixes {}, which a link from many to many brings together. Make two filters of it.",
                names.join(" and ")
            );
            return fail(Code::Unsupported, message);
        }
        match ways.pop().flatten() {
            Some(path) => {
                if let Some(own) = branch(&mut branches, path) {
                    own.conditions.push(condition.clone());
                }
            }
            None => {
                let mask = kept.mask(s, table, condition)?;
                out.bad = out.bad.or(mask.bad);
                counts.iter_mut().zip(&mask.rows).for_each(|(row, own)| *row &= own);
            }
        }
    }
    let mut codes: Vec<Vec<u32>> = vec![Vec::new(); groups.len()];
    for (i, group) in groups.iter().enumerate() {
        let (t, c) = group.field;
        if let Some(path) = s.to_many(table, Field::Own(t, c))? {
            if let Some(own) = branch(&mut branches, path) {
                own.groups.push(i);
            }
            continue;
        }
        let own = kept.codes(s, table, group.field, group.cut)?;
        codes[i] = own.codes.iter().map(|code| group.code(*code)).collect();
        counts.iter_mut().zip(&codes[i]).for_each(|(row, code)| *row &= *code != NONE);
    }
    out.rows = (0..).zip(&counts).filter(|(_, counts)| **counts).map(|(row, _)| row).collect();
    for own in codes.iter_mut().filter(|own| !own.is_empty()) {
        *own = out.rows.iter().map(|row| own[*row as usize]).collect();
    }
    for branch in &branches {
        follow(kept, s, groups, branch, &mut out, &mut codes)?;
    }
    out.codes = codes;
    Ok(out)
}

/// Lists the rows once for each different group that the rows behind one link bring.
fn follow(
    kept: &mut Kept,
    s: &Schema,
    groups: &[Group],
    branch: &Branch,
    out: &mut Spread,
    codes: &mut [Vec<u32>],
) -> Result<()> {
    let Some(several) = s.several(branch.way) else { return Ok(()) };
    let to = s.ways[branch.way].to;
    let own: Vec<Group> = branch.groups.iter().map(|i| groups[*i].clone()).collect();
    let there = spread(kept, s, to, &branch.conditions, &own)?;
    out.bad = out.bad.or(there.bad);

    // Each different set of values gets a number.
    let mut seen: Map<Vec<u32>, u32> = Map::default();
    let mut sets: Vec<Vec<u32>> = Vec::new();
    let mut set = |values: Vec<u32>| {
        *seen.entry(values).or_insert_with_key(|values| {
            sets.push(values.clone());
            sets.len() as u32 - 1
        })
    };
    let there_of: Vec<u32> = (0..there.rows.len())
        .map(|i| set(there.codes.iter().map(|codes| codes[i]).collect()))
        .collect();
    // Without a row there, all that is there is blank.
    let mut blank = Vec::new();
    let blanks: Vec<u32> = own.iter().map(|group| group.code(NONE)).collect();
    let holds = |condition: &Arc<Condition>| {
        ops::truth(&work_out(&condition.is, &s.model.calendar, &|_| Value::Blank))
    };
    if !blanks.contains(&NONE) && branch.conditions.iter().all(holds) {
        blank.push(set(blanks));
    }
    // Where the entries of each row there begin.
    let mut first = vec![0u32; s.tables[to].rows + 1];
    for row in &there.rows {
        first[*row as usize + 1] += 1;
    }
    for i in 1..first.len() {
        first[i] += first[i - 1];
    }
    let mut begins = vec![0u32];
    let mut all: Vec<u32> = Vec::new();
    // For which key each set was last taken, as once is enough.
    let mut taken = vec![NONE; sets.len()];
    for (key, ends) in (0..).zip(several.start.windows(2)) {
        for row in &several.rows[ends[0] as usize..ends[1] as usize] {
            for set in &there_of[first[*row as usize] as usize..first[*row as usize + 1] as usize] {
                if std::mem::replace(&mut taken[*set as usize], key) != key {
                    all.push(*set);
                }
            }
        }
        if ends[0] == ends[1] {
            all.extend(&blank);
        }
        begins.push(all.len() as u32);
    }

    let key = |row: u32| {
        let mut row = row;
        for way in &branch.before {
            row = s.ways[*way].rows.get(row as usize).copied().unwrap_or(NONE);
        }
        several.key.get(row as usize).copied().unwrap_or(NONE)
    };
    let mut from: Vec<u32> = Vec::new();
    let mut brought: Vec<u32> = Vec::new();
    for (i, row) in (0..).zip(&out.rows) {
        let own = match key(*row) {
            NONE => &blank[..],
            key => &all[begins[key as usize] as usize..begins[key as usize + 1] as usize],
        };
        from.extend(own.iter().map(|_| i));
        brought.extend(own);
        if from.len() > MOST {
            let message = format!(
                "The rows of {} belong to too many groups of {}. Link the two by a field that repeats less, or ask for fewer groups.",
                s.tables[s.ways[branch.way].from].name, s.tables[to].name
            );
            return fail(Code::Unsupported, message);
        }
    }
    let gather = |v: &[u32]| -> Vec<u32> { from.iter().map(|i| v[*i as usize]).collect() };
    out.rows = gather(&out.rows);
    for codes in codes.iter_mut().filter(|codes| !codes.is_empty()) {
        *codes = gather(codes);
    }
    for (at, group) in branch.groups.iter().enumerate() {
        codes[*group] = brought.iter().map(|set| sets[*set as usize][at]).collect();
    }
    Ok(())
}

/// Which of these groups some row that counts is in more than once. The rows of one stand side by side.
pub(crate) fn twice(
    rows: &[u32],
    codes: &[Arc<Vec<u32>>],
    counts: impl Fn(usize) -> bool,
) -> Vec<usize> {
    let mut found = vec![false; codes.len()];
    let mut last: Option<usize> = None;
    for i in (0..rows.len()).filter(|i| counts(*i)) {
        if let Some(last) = last.filter(|last| rows[*last] == rows[i]) {
            found
                .iter_mut()
                .zip(codes)
                .for_each(|(found, codes)| *found |= codes[last] != codes[i]);
        }
        last = Some(i);
    }
    (0..codes.len()).filter(|i| found[*i]).collect()
}
