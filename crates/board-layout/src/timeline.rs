//! A plan as a timeline: time runs to the right in columns, and each owner has a lane.

use std::collections::{BTreeMap, BTreeSet};

use design_model::{Board, Item, ItemKind, Rect, date_of, read_day};
use serde_json::Value;

use crate::room::{Places, Plan};
use crate::{GAP, LayoutError, PAD, TITLE, fit_text, section_around};

/// How much time one column stands for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scale {
    Day,
    Week,
    Month,
    Quarter,
    Year,
}

/// What a timeline was made of.
#[derive(Clone, Debug, PartialEq)]
pub struct Timeline {
    pub scale: Scale,
    /// The lane of each owner, in order. The items nobody owns are in the last one.
    pub lanes: Vec<String>,
    /// The items without a date, which are in a column of their own at the end.
    pub undated: Vec<String>,
    /// What went of an earlier timeline of these items, with the arrows bound to it.
    pub removed: Vec<String>,
}

/// The most columns a timeline is given. A longer time gets a coarser scale.
const COLUMNS: i64 = 16;
/// The field that marks what a timeline made, so the next one replaces it.
pub const MADE: &str = "timeline";
const HEADING: f64 = 32.0;

/// The most years on one. A longer time is nearly always a mistyped date.
const YEARS: i64 = 40;

/// Lay items out by `date` in columns and by `owner` in lanes. One that also has an `until` is as
/// wide as the time it takes. Items of an earlier timeline take the rest of that one along, so it is
/// laid out again as a whole. `new_id` names a new item by its words.
pub fn timeline(
    board: &mut Board,
    ids: &[String],
    mut new_id: impl FnMut(&Board, &str) -> String,
) -> Result<Timeline, LayoutError> {
    let mut plan = Plan::of(board);
    // What is on the timeline is the items themselves, whichever sections they are in now.
    if let Some(gone) = ids.iter().find(|id| !board.items.contains_key(*id)) {
        return Err(LayoutError::NoItem(gone.clone()));
    }
    let made = |id: &str| board.items.get(id).and_then(|i| i.extra.get(MADE));
    let entry = |id: &String| match board.items[id].kind {
        ItemKind::Arrow | ItemKind::Section | ItemKind::Sticker | ItemKind::Stroke => false,
        ItemKind::Text => made(id).is_none() && board.items[id].date.is_some(),
        _ => made(id).is_none(),
    };
    let inside = |ids: &[String]| -> Vec<String> {
        let mut out: Vec<String> = ids.to_vec();
        for id in board.items.keys() {
            if !out.contains(id) && plan.around(id).any(|up| ids.iter().any(|id| id == up)) {
                out.push(id.clone());
            }
        }
        out.retain(entry);
        out
    };
    let mut given = inside(ids);
    let lanes = given.iter().filter_map(|id| plan.around(id).find_map(made));
    let marks: Vec<Value> = lanes.cloned().collect();
    let earlier: Vec<String> = {
        let made = |i: &&Item| i.extra.get(MADE).is_some_and(|mark| marks.contains(mark));
        board.items.values().filter(made).map(|i| i.id.clone()).collect()
    };
    given.extend(inside(&earlier).into_iter().filter(|id| !given.contains(id)).collect::<Vec<_>>());
    let top = plan.scope(board, &given)?;

    let dates = |id: &String| {
        let item = &board.items[id];
        let start = read_day(item.date.as_deref()?)?;
        let end = item.until.as_deref().and_then(read_day).unwrap_or(start);
        Some((start, end.max(start)))
    };
    let dated: BTreeMap<&String, (i64, i64)> =
        top.iter().filter_map(|id| Some((id, dates(id)?))).collect();
    let first = dated.values().map(|(start, _)| *start).min().ok_or(LayoutError::NoDates)?;
    let last = dated.values().map(|(_, end)| *end).max().unwrap_or(first);
    let scale = [Scale::Day, Scale::Week, Scale::Month, Scale::Quarter, Scale::Year]
        .into_iter()
        .find(|scale| scale.column(last) - scale.column(first) < COLUMNS)
        .unwrap_or(Scale::Year);
    let start = scale.column(first);
    let columns = scale.column(last) - start + 1;
    if columns > COLUMNS.max(YEARS) {
        let day = |day| {
            let (year, month, day) = date_of(day);
            format!("{year:04}-{month:02}-{day:02}")
        };
        return Err(LayoutError::TooLong(day(first), day(last)));
    }

    // One that was stretched over its time on an earlier timeline is not that wide by itself.
    let size = |id: &String| {
        let (item, mut rect) = (&board.items[id], plan.rect(id));
        let (width, _) = item.kind.size();
        let is_words = matches!(item.kind, ItemKind::Note | ItemKind::Shape | ItemKind::Text);
        if is_words && (item.until.is_some() || rect.width > 2.0 * width) {
            let mut item = Item { width: Some(width), ..item.clone() };
            fit_text(&mut item);
            rect = item.rect().unwrap_or(rect);
        }
        rect
    };

    let owner = |id: &String| {
        let owner = board.items[id].owner.as_deref().unwrap_or_default().trim();
        (owner.is_empty(), owner.to_lowercase(), owner.to_string())
    };
    let mut lanes: BTreeMap<(bool, String), (String, Vec<&String>)> = BTreeMap::new();
    for id in &top {
        let (none, key, name) = owner(id);
        let lane = lanes.entry((none, key)).or_insert((name.clone(), vec![]));
        // `Dana` and `dana` are one person, and the first of the two looks better.
        lane.0 = name.min(std::mem::take(&mut lane.0));
        lane.1.push(id);
    }
    let long =
        |id: &String| dated.get(id).is_some_and(|(a, b)| scale.column(*a) != scale.column(*b));
    let short = top.iter().filter(|id| !long(id)).map(|id| size(id).width);
    let column = short.fold(160.0, f64::max) + GAP;

    let mut places = Places::new();
    let mut frames: Vec<(String, Rect, Vec<String>)> = Vec::new();
    let undated: Vec<String> = top.iter().filter(|id| !dated.contains_key(id)).cloned().collect();
    let width = (columns + i64::from(!undated.is_empty())) as f64 * column - GAP;
    let mut y = HEADING + GAP / 2.0 + PAD + TITLE;
    for (name, mut ids) in lanes.into_values() {
        ids.sort_by_key(|id| dated.get(id).copied().unwrap_or((i64::MAX, 0)));
        // Each goes in the first row that is free from its column on.
        let mut rows: Vec<(f64, f64)> = Vec::new();
        let mut at: Vec<(&String, usize, Rect)> = Vec::new();
        for id in ids {
            let mut rect = size(id);
            let from = match dated.get(id) {
                Some((a, b)) => {
                    let (a, b) = (scale.column(*a) - start, scale.column(*b) - start);
                    if b > a {
                        rect.width = (b - a + 1) as f64 * column - GAP;
                    }
                    a
                }
                None => columns,
            };
            rect.x = from as f64 * column;
            let row = rows.iter().position(|(end, _)| *end <= rect.x).unwrap_or(rows.len());
            if row == rows.len() {
                rows.push((0.0, 0.0));
            }
            rows[row] = (rect.right() + GAP, rows[row].1.max(rect.height));
            at.push((id, row, rect));
        }
        let tops: Vec<f64> = rows
            .iter()
            .scan(y, |y, (_, height)| {
                let top = *y;
                *y += height + GAP;
                Some(top)
            })
            .collect();
        let inside = at.iter().map(|(id, ..)| id.to_string()).collect();
        for (id, row, rect) in at {
            places.insert(id.clone(), Rect { y: tops[row], ..rect });
        }
        let height = rows.iter().map(|(_, h)| h + GAP).sum::<f64>() - GAP;
        frames.push((name, section_around(Rect::new(0.0, y, width, height)), inside));
        y += height + 2.0 * PAD + TITLE + GAP;
    }

    // The earlier one goes, but for the lanes and headings that this one has too.
    let mut units: Vec<String> = Vec::new();
    let was = plan.area(top.iter().chain(&earlier)).unwrap_or_default();
    for id in &earlier {
        plan.remove(id);
    }
    let section = plan.common(&top);
    let mark = marks.into_iter().next();
    let mut mark = mark.and_then(|mark| mark.as_str().map(String::from));
    let mut add = |board: &mut Board, kind: ItemKind, words: &str, name: &str| {
        let same = |i: &&Item| {
            earlier.contains(&i.id) && i.kind == kind && i.text == words && !units.contains(&i.id)
        };
        let id = board.items.values().find(same).map(|i| i.id.clone());
        let id = id.unwrap_or_else(|| {
            let mut item = Item::new(&new_id(board, name), kind);
            item.text = words.into();
            let id = item.id.clone();
            board.items.insert(id.clone(), item);
            id
        });
        // All that one timeline makes has the name of its first part, unless another has it.
        let taken = |mark: &str| {
            let mut marks = board.items.values().filter_map(|i| i.extra.get(MADE));
            marks.any(|m| m.as_str() == Some(mark))
        };
        let mark = mark.get_or_insert_with(|| {
            let more = (2..).map(|n| format!("{id}-{n}"));
            std::iter::once(id.clone()).chain(more).find(|m| !taken(m)).expect("one is free")
        });
        let mark = Value::from(mark.as_str());
        if let Some(item) = board.items.get_mut(&id) {
            item.extra.insert(MADE.into(), mark);
        }
        units.push(id.clone());
        id
    };
    let mut lanes: Vec<(String, Vec<String>)> = Vec::new();
    for (name, rect, inside) in frames {
        let title = if name.is_empty() { "No owner" } else { &name };
        let id = add(board, ItemKind::Section, title, &format!("lane {title}"));
        places.insert(id.clone(), rect);
        lanes.push((id, inside));
    }
    let heading = |n: i64| Rect::new(n as f64 * column, 0.0, column - GAP, HEADING);
    for n in 0..columns {
        let words = scale.name(start + n, n == 0);
        let id = add(board, ItemKind::Text, &words, &format!("when {words}"));
        places.insert(id, heading(n));
    }
    if !undated.is_empty() {
        let id = add(board, ItemKind::Text, "No date", "when no date");
        places.insert(id, heading(columns));
    }
    for id in &units {
        plan.add_section(id);
    }
    for (lane, inside) in &lanes {
        for id in inside {
            plan.set_parent(id, Some(lane));
        }
    }
    let removed: Vec<String> = earlier.iter().filter(|id| !units.contains(id)).cloned().collect();
    let removed = board.remove(&removed);
    plan.put(&units, section.as_deref(), was, &places);
    plan.write(board);
    let lanes = lanes.into_iter().map(|(id, _)| id).collect();
    Ok(Timeline { scale, lanes, undated, removed })
}

/// Take away what is left of the timelines with these marks that have no items any more.
pub(crate) fn clear_empty(board: &mut Board, plan: &mut Plan, marks: Vec<Value>) -> Vec<String> {
    let mut gone = Vec::new();
    for mark in marks {
        let made: Vec<String> = {
            let made = board.items.values().filter(|i| i.extra.get(MADE) == Some(&mark));
            made.map(|i| i.id.clone()).collect()
        };
        let empty = |id: &String| plan.children(Some(id)).all(|child| made.contains(child));
        if made.iter().all(empty) {
            // An arrow to one means somebody made it part of a drawing.
            let bound: BTreeSet<&String> = board.items.values().flat_map(|i| i.bound()).collect();
            let made: Vec<String> = made.iter().filter(|id| !bound.contains(id)).cloned().collect();
            gone.extend(board.remove(&made));
        }
    }
    for id in &gone {
        plan.remove(id);
    }
    gone
}

const MONTHS: [&str; 12] =
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

impl Scale {
    /// The column a day is in, counted from any fixed point.
    fn column(self, day: i64) -> i64 {
        let (year, month, _) = date_of(day);
        match self {
            Self::Day => day,
            // Weeks start on a Monday, and day 0 was a Thursday.
            Self::Week => (day + 3).div_euclid(7),
            Self::Month => year * 12 + month - 1,
            Self::Quarter => year * 4 + (month - 1) / 3,
            Self::Year => year,
        }
    }

    /// The heading of a column. The year is said once, and again when it changes.
    fn name(self, column: i64, first: bool) -> String {
        let of_day = |day: i64| {
            let (year, month, d) = date_of(day);
            let said = first || date_of(day - if self == Self::Week { 7 } else { 1 }).0 != year;
            let name = format!("{} {d}", MONTHS[month as usize - 1]);
            if said { format!("{name}, {year}") } else { name }
        };
        match self {
            Self::Day => of_day(column),
            Self::Week => format!("Week of {}", of_day(column * 7 - 3)),
            Self::Month => {
                let (year, month) = (column.div_euclid(12), column.rem_euclid(12));
                let name = MONTHS[month as usize];
                if first || month == 0 { format!("{name} {year}") } else { name.into() }
            }
            Self::Quarter => format!("Q{} {}", column.rem_euclid(4) + 1, column.div_euclid(4)),
            Self::Year => column.to_string(),
        }
    }

    /// The word for one column.
    pub fn unit(self) -> &'static str {
        match self {
            Self::Day => "day",
            Self::Week => "week",
            Self::Month => "month",
            Self::Quarter => "quarter",
            Self::Year => "year",
        }
    }
}
