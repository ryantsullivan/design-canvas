//! Items side by side: in a grid, and in a titled section for each theme.

use std::collections::BTreeSet;

use design_model::{Board, Item, ItemKind, Rect};

use crate::graph::arrange;
use crate::room::{Places, Plan};
use crate::timeline::{MADE, clear_empty};
use crate::{GAP, LayoutError, PAD, TITLE, WIDE_GAP, section_around};

/// Items that share a theme.
#[derive(Clone, Debug, PartialEq)]
pub struct Group {
    pub title: String,
    pub color: Option<String>,
    pub items: Vec<String>,
}

/// What became of the sections when items were grouped.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Grouped {
    /// The section of each group, in the order of the groups.
    pub sections: Vec<String>,
    /// What was left with nothing in it, and went: sections, and the headings of a timeline.
    pub removed: Vec<String>,
}

/// Lay items out in rows, in the order given. Without `columns`, about as wide as a screen. For one
/// section, what is in it.
pub fn grid(board: &mut Board, ids: &[String], columns: Option<usize>) -> Result<(), LayoutError> {
    let plan = Plan::of(board);
    let top = plan.contents(board, ids)?;
    let places = cells(&plan, &top, columns);
    arrange(board, plan, &top, &places);
    Ok(())
}

/// Places in rows for items, from the origin on.
pub(crate) fn cells(plan: &Plan, ids: &[String], columns: Option<usize>) -> Places {
    let rects: Vec<Rect> = ids.iter().map(|id| plan.rect(id)).collect();
    ids.iter().cloned().zip(in_cells(&rects, columns)).collect()
}

/// The same for what is as large as `rects`.
pub(crate) fn in_cells(rects: &[Rect], columns: Option<usize>) -> Vec<Rect> {
    // A low, wide one before the others is their heading, and stands above them.
    if let ([head, rest @ ..], None) = (rects, columns)
        && !rest.is_empty()
        && rest.iter().all(|r| r.width < head.width && r.height > head.height * 2.0)
    {
        let down = head.height + GAP;
        let below = in_cells(rest, None).into_iter().map(|r| Rect { y: r.y + down, ..r });
        return std::iter::once(Rect { x: 0.0, y: 0.0, ..*head }).chain(below).collect();
    }
    let widest = rects.iter().map(|r| r.width).fold(0.0, f64::max) + GAP;
    let height = rects.iter().map(|r| r.height + GAP).sum::<f64>() / rects.len().max(1) as f64;
    let count = columns.unwrap_or_else(|| {
        let count = (rects.len() as f64 * height * 1.5 / widest).sqrt().round() as usize;
        // Three or fewer read best in one row.
        if rects.len() <= 3 { rects.len() } else { count.max(2) }
    });
    let mut out = Vec::new();
    let mut y = 0.0;
    for row in rects.chunks(count.max(1)) {
        let place = |(n, rect): (usize, &Rect)| Rect { x: n as f64 * widest, y, ..*rect };
        out.extend(row.iter().enumerate().map(place));
        y += row.iter().map(|r| r.height).fold(0.0, f64::max) + GAP;
    }
    out
}

/// The corners of sections in rows that are no wider than `limit`, unless one alone is.
pub(crate) fn in_rows(sizes: &[(f64, f64)], limit: f64) -> Vec<(f64, f64)> {
    let limit = sizes.iter().map(|(width, _)| *width).fold(limit, f64::max);
    let (mut x, mut y, mut tall) = (0.0, 0.0, 0.0_f64);
    let place = |(width, height): &(f64, f64)| {
        if x > 0.0 && x + width > limit {
            (x, y, tall) = (0.0, y + tall + WIDE_GAP, 0.0);
        }
        let at = (x, y);
        x += width + WIDE_GAP;
        tall = tall.max(*height);
        at
    };
    sizes.iter().map(place).collect()
}

/// Put items into a titled section for each group. A section with a group's title is used again, and
/// one that is left empty goes. `new_id` names a new section by its title.
pub fn themes(
    board: &mut Board,
    groups: &[Group],
    mut new_id: impl FnMut(&Board, &str) -> String,
) -> Result<Grouped, LayoutError> {
    let mut plan = Plan::of(board);
    let mut seen = BTreeSet::new();
    let all: Vec<String> = groups.iter().flat_map(|g| g.items.clone()).collect();
    if let Some(twice) = all.iter().find(|id| !seen.insert(id.as_str())) {
        return Err(LayoutError::Twice(twice.clone()));
    }
    // An item goes with its section when that is given too, in whichever group.
    let units = plan.scope(board, &all)?;
    let section = plan.common(&units);
    // The sections the items come from, but for the one around all of them, which stays around the
    // groups.
    let from: BTreeSet<String> = {
        let from = units.iter().filter_map(|id| plan.section(id));
        from.filter(|s| Some(*s) != section.as_deref()).map(String::from).collect()
    };
    let was = plan.area(units.iter().chain(&from)).unwrap_or_default();

    let marks = from.iter().filter_map(|id| board.items[id].extra.get(MADE).cloned()).collect();

    let same = |a: &str, b: &str| a.trim().to_lowercase() == b.trim().to_lowercase();
    let mut out = Grouped::default();
    let mut blocks: Vec<(String, Rect, Places)> = Vec::new();
    for group in groups {
        let ids: Vec<String> =
            units.iter().filter(|id| group.items.contains(id)).cloned().collect();
        // One that holds something else, or everything, stays where it is.
        let free = |i: &&Item| {
            i.is_section()
                && same(&i.text, &group.title)
                && !out.sections.contains(&i.id)
                && !units.contains(&i.id)
                && !plan.around(&i.id).any(|up| units.iter().any(|unit| unit == up))
                && Some(&i.id) != section.as_ref()
                && !plan.children(Some(&i.id)).any(|id| !units.contains(id))
        };
        let there = board.items.values().find(free).map(|i| i.id.clone());
        let id = there.unwrap_or_else(|| {
            let id = new_id(board, &group.title);
            let mut section = Item::new(&id, ItemKind::Section);
            section.text = group.title.trim().into();
            board.items.insert(id.clone(), section);
            plan.add_section(&id);
            id
        });
        if let Some(section) = board.items.get_mut(&id) {
            // A lane of a timeline is a theme from here on.
            section.extra.shift_remove(MADE);
            section.color = group.color.clone().or(section.color.take());
        }
        let places = cells(&plan, &ids, None);
        let least = Rect::new(0.0, 0.0, 200.0, 200.0);
        let rect = section_around(Rect::around(places.values().copied()).unwrap_or(least));
        out.sections.push(id.clone());
        blocks.push((id, rect, places));
    }

    // Rows of sections, about as wide as a screen.
    let sizes: Vec<(f64, f64)> = blocks.iter().map(|(_, r, _)| (r.width, r.height)).collect();
    let area: f64 = sizes.iter().map(|(w, h)| (w + WIDE_GAP) * (h + WIDE_GAP)).sum();
    let corners = in_rows(&sizes, (area * 1.6).sqrt());
    let mut places = Places::new();
    for ((id, rect, inside), (x, y)) in blocks.into_iter().zip(corners) {
        for (item, place) in inside {
            plan.set_parent(&item, Some(&id));
            let (dx, dy) = (x + PAD, y + PAD + TITLE);
            places.insert(item, Rect { x: place.x + dx, y: place.y + dy, ..place });
        }
        places.insert(id, Rect { x, y, ..rect });
    }

    // An arrow to a section means somebody made it part of a drawing.
    let bound: BTreeSet<&String> = board.items.values().flat_map(|i| i.bound()).collect();
    let empty = |id: &&String| {
        !out.sections.contains(id)
            && plan.children(Some(id)).next().is_none()
            && !bound.contains(id)
    };
    out.removed = from.iter().filter(empty).cloned().collect();
    for id in &out.removed {
        plan.remove(id);
        board.items.remove(id);
    }
    out.removed.extend(clear_empty(board, &mut plan, marks));
    plan.put(&out.sections, section.as_deref(), was, &places);
    plan.write(board);
    Ok(out)
}
