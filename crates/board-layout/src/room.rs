//! Where everything on a board is and what it is in, taken once. Items are moved here and written
//! back at the end, so what is in a section never changes halfway because something has moved.

use std::collections::{BTreeMap, BTreeSet};

use design_model::{Board, End, Item, ItemKind, Rect, Route};

use crate::groups::cells;
use crate::text::SIZE;
use crate::{GAP, LayoutError, PAD, TITLE, WIDE_GAP, fit_text};

/// New places by item id.
pub(crate) type Places = BTreeMap<String, Rect>;

/// The places of a board. The end of an arrow that is on no item has a place of its own here, named
/// `<arrow>>from` or `<arrow>>to`, which no item id can be.
#[derive(Debug, Default)]
pub(crate) struct Plan {
    rects: Places,
    /// What each thing is in: a section, or the item that a sticker or a stroke sits on.
    parent: BTreeMap<String, String>,
    sections: BTreeSet<String>,
    /// How large loose words are set.
    words: BTreeMap<String, f64>,
}

fn free_ends(arrow: &Item) -> impl Iterator<Item = (String, Rect)> {
    let ends = [("from", &arrow.from), ("to", &arrow.to)];
    ends.into_iter().filter(|_| arrow.is_arrow()).filter_map(|(name, end)| match end {
        Some(End { item: None, x: Some(x), y: Some(y), .. }) => {
            Some((format!("{}>{name}", arrow.id), Rect::new(*x, *y, 0.0, 0.0)))
        }
        _ => None,
    })
}

fn rides(kind: &ItemKind) -> bool {
    matches!(kind, ItemKind::Sticker | ItemKind::Stroke)
}

impl Plan {
    pub(crate) fn of(board: &Board) -> Self {
        Self::some(board, |_| true)
    }

    /// The places of the items that `take` says, as if there were no others.
    fn some(board: &Board, take: impl Fn(&str) -> bool) -> Self {
        let mut plan = Self::default();
        let area = |r: &Rect| r.width * r.height;
        let (mut sections, mut hosts) = (Vec::new(), Vec::new());
        for item in board.items.values().filter(|i| take(&i.id)) {
            plan.rects.extend(free_ends(item));
            let Some(rect) = item.rect() else { continue };
            plan.rects.insert(item.id.clone(), rect);
            plan.hear(item);
            if item.is_section() {
                plan.sections.insert(item.id.clone());
                sections.push((item.id.as_str(), rect));
            } else if !rides(&item.kind) {
                hosts.push((item.id.as_str(), rect));
            }
        }
        // The smallest first, as in `Board::sections`.
        sections.sort_by(|(_, a), (_, b)| area(a).total_cmp(&area(b)));
        hosts.sort_by(|(_, a), (_, b)| area(a).total_cmp(&area(b)));
        let mut parent = BTreeMap::new();
        for (id, rect) in &plan.rects {
            let host = || {
                let on = hosts.iter().find(|(_, host)| host.has(rect.center()));
                // A sticker is often put on a corner.
                on.or_else(|| hosts.iter().find(|(_, host)| host.meets(rect)))
            };
            let is_section = plan.sections.contains(id);
            let holds = |(_, s): &&(&str, Rect)| {
                s.has(rect.center()) && (!is_section || area(s) > area(rect))
            };
            let on = board.items.get(id).filter(|i| rides(&i.kind)).and_then(|_| host());
            if let Some((up, _)) = on.or_else(|| sections.iter().find(holds)) {
                parent.insert(id.clone(), up.to_string());
            }
        }
        plan.parent = parent;
        plan
    }

    /// Keep how large the words of an item are, when it is words alone.
    fn hear(&mut self, item: &Item) {
        if item.kind == ItemKind::Text {
            self.words.insert(item.id.clone(), item.words_size().unwrap_or(SIZE));
        }
    }

    /// Write the places back.
    pub(crate) fn write(self, board: &mut Board) {
        for (id, rect) in self.rects {
            if let Some((arrow, end)) = id.split_once('>') {
                let Some(arrow) = board.items.get_mut(arrow) else { continue };
                let end = if end == "from" { &mut arrow.from } else { &mut arrow.to };
                if let Some(end) = end {
                    (end.x, end.y) = (Some(rect.x), Some(rect.y));
                }
            } else if let Some(item) = board.items.get_mut(&id) {
                item.set_rect(rect);
            }
        }
    }

    /// Whether the first of some items, as large as `rects`, is words that go over the others: a line or two,
    /// wider than each of them, and larger than other words.
    pub(crate) fn headed(&self, ids: &[String], rects: &[Rect]) -> bool {
        let ([first, ids @ ..], [head, rects @ ..]) = (ids, rects) else { return false };
        let Some(size) = self.words.get(first) else { return false };
        let under = |(id, rect): (&String, &Rect)| {
            rect.width < head.width && self.words.get(id).is_none_or(|other| other < size)
        };
        !ids.is_empty() && head.height < size * 3.5 && ids.iter().zip(rects).all(under)
    }

    pub(crate) fn rect(&self, id: &str) -> Rect {
        self.rects.get(id).copied().unwrap_or_default()
    }

    pub(crate) fn is_section(&self, id: &str) -> bool {
        self.sections.contains(id)
    }

    /// What a thing is in, from the inside out.
    pub(crate) fn around<'a>(&'a self, id: &str) -> impl Iterator<Item = &'a str> + use<'a> {
        let up = |id: &str| self.parent.get(id).map(String::as_str);
        std::iter::successors(up(id), move |id| up(id))
    }

    /// The section a thing is in.
    pub(crate) fn section(&self, id: &str) -> Option<&str> {
        self.around(id).find(|up| self.is_section(up))
    }

    /// The items directly in a section, or directly on the board.
    pub(crate) fn children(&self, section: Option<&str>) -> impl Iterator<Item = &String> {
        let own = move |id: &&String| self.parent.get(*id).map(String::as_str) == section;
        self.rects.keys().filter(own).filter(|id| !id.contains('>'))
    }

    /// Add a section, which has nothing in it yet.
    pub(crate) fn add_section(&mut self, id: &str) {
        self.rects.insert(id.into(), Rect::default());
        self.sections.insert(id.into());
        self.parent.remove(id);
    }

    pub(crate) fn set_parent(&mut self, id: &str, to: Option<&str>) {
        match to {
            Some(to) => self.parent.insert(id.into(), to.into()),
            None => self.parent.remove(id),
        };
    }

    /// Take a thing away. What was in it is in what was around it.
    pub(crate) fn remove(&mut self, id: &str) {
        self.rects.remove(id);
        self.sections.remove(id);
        let up = self.parent.remove(id);
        let inside = self.parent.iter().filter(|(_, p)| *p == id).map(|(id, _)| id.clone());
        for child in inside.collect::<Vec<_>>() {
            self.set_parent(&child, up.as_deref());
        }
    }

    /// The items to arrange among `ids`, in their order: those that are not in another one of them,
    /// and do not merely sit on one.
    pub(crate) fn scope(&self, board: &Board, ids: &[String]) -> Result<Vec<String>, LayoutError> {
        if let Some(gone) = ids.iter().find(|id| !board.items.contains_key(*id)) {
            return Err(LayoutError::NoItem(gone.clone()));
        }
        let given: BTreeSet<&str> = ids.iter().map(String::as_str).collect();
        let mut seen = BTreeSet::new();
        let top = ids.iter().filter(|id| {
            self.rects.contains_key(*id)
                && !self.around(id).any(|up| given.contains(up))
                && seen.insert(id.as_str())
        });
        let top: Vec<String> = top.cloned().collect();
        if top.is_empty() { Err(LayoutError::Nothing) } else { Ok(top) }
    }

    /// As [`Plan::scope`], but for one section alone it is what is in it.
    pub(crate) fn contents(
        &self,
        board: &Board,
        ids: &[String],
    ) -> Result<Vec<String>, LayoutError> {
        let mut top = self.scope(board, ids)?;
        while let [one] = &top[..]
            && self.children(Some(one)).next().is_some()
            && self.is_section(one)
        {
            top = self.children(Some(one)).cloned().collect();
        }
        Ok(top)
    }

    /// The smallest section that all of `ids` are in.
    pub(crate) fn common(&self, ids: &[String]) -> Option<String> {
        let sections = self.around(ids.first()?).filter(|up| self.is_section(up));
        let mut sections =
            sections.filter(|s| ids.iter().all(|id| self.around(id).any(|u| u == *s)));
        sections.next().map(String::from)
    }

    /// The area that `ids` take up.
    pub(crate) fn area<'a>(&self, ids: impl IntoIterator<Item = &'a String>) -> Option<Rect> {
        Rect::around(
            ids.into_iter().filter_map(|id| self.rects.get(id)).copied().collect::<Vec<_>>(),
        )
    }

    /// Put `units` into `section`, or on the board, where the area `was` is. `places` has their new
    /// places, measured from anywhere, and may have places for things inside them. The section
    /// grows, and what is in the way moves over.
    pub(crate) fn put(
        &mut self,
        units: &[String],
        section: Option<&str>,
        was: Rect,
        places: &Places,
    ) {
        let (mut x, mut y) = (was.x, was.y);
        if let Some(section) = section {
            let home = self.rect(section);
            (x, y) = (x.max(home.x + PAD), y.max(home.y + PAD + TITLE));
        }
        self.put_at(units, section, was, (x, y), places);
    }

    /// As [`Plan::put`], with the top left corner of the units exactly at `corner`.
    fn put_at(
        &mut self,
        units: &[String],
        section: Option<&str>,
        was: Rect,
        (x, y): (f64, f64),
        places: &Places,
    ) {
        let Some(new) = Rect::around(units.iter().filter_map(|id| places.get(id)).copied()) else {
            return;
        };
        for id in units {
            self.set_parent(id, section);
        }
        let mut to = Rect::new(x, y, new.width, new.height);
        let block: BTreeSet<&str> = units.iter().map(String::as_str).collect();
        self.make_room(section, &block, was, to);
        // Whatever is still in the way was among the items, so the items go below it.
        let others: Vec<Rect> = self
            .children(section)
            .filter(|id| !block.contains(id.as_str()))
            .map(|id| self.rect(id))
            .collect();
        while let Some(hit) = others.iter().find(|r| r.meets(&to)) {
            to.y = hit.bottom() + GAP;
        }
        let at = |rect: &Rect| Rect { x: rect.x - new.x + to.x, y: rect.y - new.y + to.y, ..*rect };
        let mut moved = Places::new();
        for (id, rect) in &self.rects {
            if let Some(place) = places.get(id) {
                moved.insert(id.clone(), at(place));
            } else if let Some(with) = self.around(id).find(|up| places.contains_key(*up)) {
                let (from, to) = (self.rect(with), at(&places[with]));
                let (x, y) = (rect.x + to.x - from.x, rect.y + to.y - from.y);
                moved.insert(id.clone(), Rect { x, y, ..*rect });
            }
        }
        self.rects.extend(moved);
        self.grow(section);
    }

    /// Make a section, and those around it, large enough for what is in them.
    fn grow(&mut self, section: Option<&str>) {
        let mut next = section.map(String::from);
        while let Some(section) = next {
            let was = self.rect(&section);
            let mut to = was;
            if let Some(inside) = self.area(self.children(Some(&section))) {
                // A section drawn close around its notes stays that close.
                let edge = (inside.x - was.x).clamp(0.0, PAD);
                to.width = to.width.max(inside.right() + edge - was.x);
                to.height = to.height.max(inside.bottom() + edge - was.y);
            }
            next = self.section(&section).map(String::from);
            self.make_room(next.as_deref(), &BTreeSet::from([section.as_str()]), was, to);
            self.rects.insert(section, to);
        }
    }

    /// Move what is to the right of or below `from`, in the same section, over by as much as `to`
    /// reaches further. All of it moves by the same, so nothing that was apart meets.
    fn make_room(&mut self, section: Option<&str>, but: &BTreeSet<&str>, from: Rect, to: Rect) {
        let right = (to.right() - from.right()).max(0.0);
        let down = (to.bottom() - from.bottom()).max(0.0);
        if right == 0.0 && down == 0.0 {
            return;
        }
        let mut by: BTreeMap<String, (f64, f64)> = BTreeMap::new();
        for (id, rect) in &self.rects {
            if self.parent.get(id).map(String::as_str) == section && !but.contains(id.as_str()) {
                let dx = if rect.x >= from.right() { right } else { 0.0 };
                let dy = if rect.y >= from.bottom() { down } else { 0.0 };
                by.insert(id.clone(), (dx, dy));
            }
        }
        // What is in a section or sits on an item moves as that does.
        let mut moved = Places::new();
        for (id, rect) in &self.rects {
            let outermost = by.get(id).or_else(|| self.around(id).find_map(|up| by.get(up)));
            if let Some((dx, dy)) = outermost {
                moved.insert(id.clone(), Rect { x: rect.x + dx, y: rect.y + dy, ..*rect });
            }
        }
        self.rects.extend(moved);
    }
}

/// How what is in a section is spaced, so that what comes next lines up with it: the space at the
/// edges, and between things beside and below each other. No more than what the layout itself leaves,
/// so that a section drawn close around a few notes keeps its own look.
struct Spacing {
    edge: f64,
    beside: f64,
    below: f64,
}

impl Spacing {
    fn of(home: &Rect, held: &[Rect]) -> Self {
        let near = |spaces: &mut dyn Iterator<Item = f64>| {
            spaces.filter(|by| *by >= 1.0).min_by(f64::total_cmp).map(|by| by.min(GAP))
        };
        let pairs = || held.iter().flat_map(|a| held.iter().map(move |b| (a, b)));
        let row = |(a, b): &(&Rect, &Rect)| a.y < b.bottom() && b.y < a.bottom();
        let column = |(a, b): &(&Rect, &Rect)| a.x < b.right() && b.x < a.right();
        let edge = held.iter().map(|r| r.x - home.x).min_by(f64::total_cmp).unwrap_or(PAD);
        let across = |(a, b): (&Rect, &Rect)| b.x - a.right();
        let down = |(a, b): (&Rect, &Rect)| b.y - a.bottom();
        // Things of one size say it before a line of words that stands close above them, unless something
        // stands between the two.
        let alike = |(a, b): &(&Rect, &Rect)| {
            // From where the nearer one ends to where the other begins, or as far as both reach.
            let gap = |ends: f64, begins: f64| (ends.min(begins), ends.max(begins));
            let (left, right) = gap(a.right().min(b.right()), a.x.max(b.x));
            let (top, bottom) = gap(a.bottom().min(b.bottom()), a.y.max(b.y));
            // What is on one of them, or around it, is not between them.
            let between = |c: &Rect| {
                let meets = c.x < right && left < c.right() && c.y < bottom && top < c.bottom();
                meets && ![a, b].iter().any(|one| one.holds(c) || c.holds(one))
            };
            (a.width, a.height) == (b.width, b.height) && !held.iter().any(between)
        };
        let beside = near(&mut pairs().filter(row).filter(alike).map(across));
        let below = near(&mut pairs().filter(column).filter(alike).map(down));
        let beside = beside.or_else(|| near(&mut pairs().filter(row).map(across)));
        let below = below.or_else(|| near(&mut pairs().filter(column).map(down)));
        // One row alone says how far the next one is from it too, and so does one column.
        Self {
            edge: edge.clamp(0.0, PAD),
            beside: beside.or(below).unwrap_or(GAP),
            below: below.or(beside).unwrap_or(GAP),
        }
    }
}

/// The first place in a section, row by row, where `block` fits as things are: in line with what is
/// there, as far from it as that is from each other, and on no arrow. `held` is what is in the section
/// and `taken` is everything it must keep off.
fn gap_in(
    home: &Rect,
    block: &Rect,
    held: &[Rect],
    taken: &[Rect],
    arrows: &[Line],
) -> Option<Rect> {
    let held: Vec<Rect> = held.iter().filter(|r| home.holds(r)).copied().collect();
    let by = Spacing::of(home, &held);
    let (left, top) = first_place(home, &held, block);
    let sorted = |mut all: Vec<f64>| {
        all.sort_by(f64::total_cmp);
        all.dedup();
        all
    };
    let xs = held.iter().flat_map(|r| [r.x, r.right() + by.beside]);
    let ys = held.iter().flat_map(|r| [r.y, r.bottom() + by.below]);
    let xs = sorted([left].into_iter().chain(xs).collect());
    let ys = sorted([top].into_iter().chain(ys).collect());
    let fits = |to: &Rect| {
        let near = Rect::new(
            to.x - by.beside + 1.0,
            to.y - by.below + 1.0,
            to.width + 2.0 * (by.beside - 1.0),
            to.height + 2.0 * (by.below - 1.0),
        );
        to.x >= left
            && to.y >= top
            && to.right() <= home.right() - by.edge
            && to.bottom() <= home.bottom() - by.edge
            && !taken.iter().any(|r| r.meets(&near))
            && !arrows.iter().any(|line| line.crosses(to))
    };
    ys.iter().flat_map(|y| xs.iter().map(|x| Rect { x: *x, y: *y, ..*block })).find(fits)
}

/// Where the first thing in a section goes: in line with what lies wholly in it, or else below its title.
/// Room before the first of those counts when `block` fits there.
fn first_place(home: &Rect, held: &[Rect], block: &Rect) -> (f64, f64) {
    let first = |edges: &mut dyn Iterator<Item = f64>, or: f64, size: f64| {
        let at = edges.min_by(f64::total_cmp);
        at.map_or(or, |at| if at - or < size { at } else { or })
    };
    let within = || held.iter().filter(|r| home.holds(r));
    (
        first(&mut within().map(|r| r.x), home.x + PAD, block.width),
        first(&mut within().map(|r| r.y), home.y + PAD + TITLE, block.height),
    )
}

/// About where an arrow runs between the middles of two items: its corners.
struct Line(Vec<(f64, f64)>);

impl Line {
    fn crosses(&self, area: &Rect) -> bool {
        self.0.windows(2).any(|part| {
            let ((x, y), (dx, dy)) = (part[0], (part[1].0 - part[0].0, part[1].1 - part[0].1));
            // The part of the way, from 0 to 1, on which it is between two sides.
            let between = |from: f64, by: f64, low: f64, high: f64| {
                if by == 0.0 {
                    return if low < from && from < high { (0.0, 1.0) } else { (1.0, 0.0) };
                }
                let (a, b) = ((low - from) / by, (high - from) / by);
                (a.min(b), a.max(b))
            };
            let (a, b) = between(x, dx, area.x, area.right());
            let (c, d) = between(y, dy, area.y, area.bottom());
            a.max(c).max(0.0) < b.min(d).min(1.0)
        })
    }
}

fn arrows_of(board: &Board, plan: &Plan) -> Vec<Line> {
    let middle = |end: &Option<End>| Some(plan.rects.get(end.as_ref()?.item.as_ref()?)?.center());
    let between = |item: &Item| {
        let (from, to) = (middle(&item.from)?, middle(&item.to)?);
        if item.route != Route::Elbow {
            return Some(Line(vec![from, to]));
        }
        // It turns halfway, along the side on which the two are further apart.
        let (x, y) = ((from.0 + to.0) / 2.0, (from.1 + to.1) / 2.0);
        let turns = if (to.0 - from.0).abs() > (to.1 - from.1).abs() {
            [(x, from.1), (x, to.1)]
        } else {
            [(from.0, y), (to.0, y)]
        };
        Some(Line(vec![from, turns[0], turns[1], to]))
    };
    board.items.values().filter(|item| item.is_arrow()).filter_map(between).collect()
}

/// Put new items, whose places are measured from each other, clear of everything: in `section` in the
/// first free place or else below what it has, or beside or below the rest of the board.
pub fn place_new(board: &mut Board, new: &[String], section: Option<&str>) {
    let is_new = |id: &str| new.iter().any(|n| n == id);
    let fresh = Plan::some(board, is_new);
    let mut plan = Plan::some(board, |id| !is_new(id));
    // An arrow that is on nothing counts by its ends, so it finds a clear place too.
    let units: Vec<String> =
        fresh.rects.keys().filter(|id| !fresh.parent.contains_key(*id)).cloned().collect();
    let Some(block) = fresh.area(&units) else { return };
    let section = section.filter(|s| plan.is_section(s));
    let there = plan.area(plan.children(section));
    let gap = section.and_then(|id| {
        let held: Vec<Rect> = plan.children(section).map(|id| plan.rect(id)).collect();
        gap_in(&plan.rect(id), &block, &held, &held, &arrows_of(board, &plan))
    });
    let (x, y) = match (section.map(|s| plan.rect(s)), there) {
        _ if let Some(gap) = gap => (gap.x, gap.y),
        (Some(home), None) => (home.x + PAD, home.y + PAD + TITLE),
        (Some(home), Some(there)) => {
            let held: Vec<Rect> = plan.children(section).map(|id| plan.rect(id)).collect();
            (first_place(&home, &held, &block).0, there.bottom() + Spacing::of(&home, &held).below)
        }
        (None, None) => (0.0, 0.0),
        // Toward a board that is about as wide as a screen.
        (None, Some(all)) if all.width > all.height * 1.6 => (all.x, all.bottom() + WIDE_GAP),
        (None, Some(all)) => (all.right() + WIDE_GAP, all.y),
    };
    let places: Places = units.iter().map(|id| (id.clone(), fresh.rect(id))).collect();
    plan.rects.extend(fresh.rects);
    plan.parent.extend(fresh.parent);
    plan.sections.extend(fresh.sections);
    // Nothing is to the right of or below that place yet, so nothing has to move for it.
    plan.put_at(&units, section, Rect { x, y, ..block }, (x, y), &places);
    plan.write(board);
}

/// What moves when `ids` do: the items themselves, what is in them and what sits on them.
fn with_contents(plan: &Plan, ids: &[String]) -> Vec<String> {
    let moves = |id: &&String| {
        ids.contains(*id) || plan.around(id).any(|up| ids.iter().any(|given| given == up))
    };
    // An arrow with a free end among them goes too.
    let name = |id: &String| id.split('>').next().unwrap_or(id).to_string();
    plan.rects.keys().filter(moves).map(name).collect()
}

/// Move an item to a place, with what is in it and what sits on it.
pub fn move_to(board: &mut Board, id: &str, x: f64, y: f64) {
    let mut plan = Plan::of(board);
    let from = plan.rect(id);
    let (dx, dy) = (x - from.x, y - from.y);
    let moves: Vec<String> = plan
        .rects
        .keys()
        .filter(|other| *other == id || plan.around(other).any(|up| up == id))
        .cloned()
        .collect();
    for id in moves {
        if let Some(rect) = plan.rects.get_mut(&id) {
            (rect.x, rect.y) = (rect.x + dx, rect.y + dy);
        }
    }
    plan.write(board);
}

/// Move items into a section, or out onto the board, clear of what is there.
pub fn move_into(board: &mut Board, ids: &[String], section: Option<&str>) {
    let all = with_contents(&Plan::of(board), ids);
    place_new(board, &all, section);
}

/// Give an item the size its words need now, and make room for it.
pub fn refit(board: &mut Board, id: &str) {
    let Some(item) = board.items.get(id) else { return };
    let mut item = item.clone();
    let Some(was) = item.rect() else { return };
    fit_text(&mut item);
    let Some(mut to) = item.rect().filter(|to| *to != was) else { return };
    let mut plan = Plan::of(board);
    let (section, block) = (plan.section(id).map(String::from), BTreeSet::from([id]));
    // Room is made on the right and below. With something close on its left, it stays where it begins.
    let close = GAP / 2.0;
    let left = Rect { x: to.x - close, width: was.x - to.x + close, ..was };
    let is_taken = |(other, rect): (&String, &Rect)| {
        other != id && plan.section(other) == section.as_deref() && rect.meets(&left)
    };
    let crosses = section.as_deref().is_some_and(|home| to.x < plan.rect(home).x);
    if to.x < was.x && (crosses || plan.rects.iter().any(is_taken)) {
        to.x = was.x;
    }
    plan.make_room(section.as_deref(), &block, was, to);
    plan.rects.insert(id.into(), to);
    plan.grow(section.as_deref());
    plan.write(board);
}

/// Put new items, whose places are measured from each other, at a place, or below it where that is
/// clear. Nothing else moves.
pub fn place_at(board: &mut Board, new: &[String], x: f64, y: f64) {
    let is_new = |id: &str| new.iter().any(|n| n == id);
    let mut fresh = Plan::some(board, is_new);
    let there = Plan::some(board, |id| !is_new(id));
    let Some(block) = fresh.area(fresh.rects.keys()) else { return };
    let mut to = Rect { x, y, ..block };
    // Inside a section is a clear place, and across its edge is not.
    let hits = |to: &Rect| {
        let mut rects = there.rects.iter();
        rects.find(|(id, r)| r.meets(to) && !(there.is_section(id) && r.holds(to))).map(|(_, r)| *r)
    };
    while let Some(hit) = hits(&to) {
        to.y = hit.bottom() + GAP;
    }
    for rect in fresh.rects.values_mut() {
        (rect.x, rect.y) = (rect.x + to.x - block.x, rect.y + to.y - block.y);
    }
    fresh.write(board);
}

/// Put new items, whose places are measured from each other, in `section` where nothing has to move
/// for them: in a gap there, or else below or beside what it has when it can grow that way over
/// nothing. When it cannot, they go below the section. The section is the only thing that changes, and
/// only in size.
pub fn place_quietly(board: &mut Board, new: &[String], section: &str) {
    let is_new = |id: &str| new.iter().any(|n| n == id);
    let mut fresh = Plan::some(board, is_new);
    let plan = Plan::some(board, |id| !is_new(id));
    let Some(block) = fresh.area(fresh.rects.keys()) else { return };
    let home = plan.rect(section);
    let around: BTreeSet<&str> =
        std::iter::once(section).chain(plan.around(section).filter(|up| *up != section)).collect();
    let taken: Vec<Rect> = plan
        .rects
        .iter()
        .filter(|(id, _)| !id.contains('>') && !around.contains(id.as_str()))
        .map(|(_, r)| *r)
        .collect();
    let held: Vec<Rect> = taken.iter().filter(|r| r.meets(&home)).copied().collect();
    let (left, top) = (home.x + PAD, home.y + PAD + TITLE);
    let at = |x: f64, y: f64| Rect { x, y, ..block };
    let clear = |to: &Rect, by: f64| !taken.iter().any(|r| r.grown(by).meets(to));

    let gap = || gap_in(&home, &block, &held, &taken, &arrows_of(board, &plan));
    // As large as the section gets, when that is over nothing else and still in what it is in.
    let opened = |to: &Rect| {
        let now = home.with(&to.grown(PAD));
        let over = taken.iter().any(|r| r.meets(&now) && !r.meets(&home));
        let held = plan.around(section).all(|up| plan.rect(up).holds(&now));
        (clear(to, 0.0) && !over && held).then_some(now)
    };
    let grows = || {
        let inside = Rect::around(held.iter().copied())?;
        let below = at(inside.x.max(left), inside.bottom().max(top - GAP) + GAP);
        let beside = at(inside.right().max(left - GAP) + GAP, inside.y.max(top));
        [below, beside].into_iter().find_map(|to| Some((to, opened(&to)?)))
    };
    let found = gap().map(|to| (to, home)).or_else(|| {
        // An empty section that is too small only has to grow.
        let to = at(left, top);
        if held.is_empty() { Some((to, opened(&to)?)) } else { grows() }
    });
    // Below it, a place in another section is none: the items would be in that one.
    let below = || {
        let mut to = at(home.x, home.bottom() + GAP);
        let hits = |to: &Rect| {
            let mut rects = plan.rects.iter();
            let hit = |(id, r): &(&String, &Rect)| {
                r.meets(to) && !(around.contains(id.as_str()) && r.holds(to))
            };
            rects.find(hit).map(|(_, r)| *r)
        };
        while let Some(hit) = hits(&to) {
            to.y = hit.bottom() + GAP;
        }
        to
    };
    let (to, home) = found.unwrap_or_else(|| (below(), home));
    for rect in fresh.rects.values_mut() {
        (rect.x, rect.y) = (rect.x + to.x - block.x, rect.y + to.y - block.y);
    }
    fresh.write(board);
    if let Some(section) = board.items.get_mut(section) {
        section.set_rect(home);
    }
}

/// Let the section of an item grow for the size it has now, when that is over nothing else.
pub fn grow_quietly(board: &mut Board, id: &str) {
    let plan = Plan::of(board);
    let (Some(section), item) = (plan.section(id), plan.rect(id)) else { return };
    let home = plan.rect(section);
    // One that lies across the edge at the top or on the left was put there.
    if home.holds(&item) || item.x < home.x || item.y < home.y {
        return;
    }
    let needs = |from: f64, end: f64, size: f64| {
        if end > from + size { end + PAD - from } else { size }
    };
    let to = Rect {
        width: needs(home.x, item.right(), home.width),
        height: needs(home.y, item.bottom(), home.height),
        ..home
    };
    let around: Vec<&str> = plan.around(section).collect();
    let free = plan.rects.iter().filter(|(other, _)| !other.contains('>')).all(|(other, r)| {
        let other = other.as_str();
        if around.contains(&other) {
            return !plan.is_section(other) || r.holds(&to);
        }
        other == section || other == id || r.meets(&home) || !r.meets(&to)
    });
    if let Some(section) = board.items.get_mut(section).filter(|_| free) {
        section.set_rect(to);
    }
}

/// Move items into a section where nothing else has to move for them, see [`place_quietly`].
pub fn slip_into(board: &mut Board, ids: &[String], section: &str) {
    let all = with_contents(&Plan::of(board), ids);
    place_quietly(board, &all, section);
}

/// Give new items places measured from each other: rows of items, and around those of a section the
/// section. `inside` has the items of each section, and `None` those on the board itself.
pub fn pack(board: &mut Board, inside: &BTreeMap<Option<String>, Vec<String>>) {
    let mut places = Places::new();
    pack_in(board, inside, None, &mut places);
    for (id, rect) in places {
        if let Some(item) = board.items.get_mut(&id) {
            item.set_rect(rect);
        }
    }
}

/// The places of what is in a section, from its top left corner on, and the size the section needs.
fn pack_in(
    board: &Board,
    inside: &BTreeMap<Option<String>, Vec<String>>,
    section: Option<&String>,
    out: &mut Places,
) -> Option<(f64, f64)> {
    let ids = inside.get(&section.cloned()).filter(|ids| !ids.is_empty())?;
    let mut plan = Plan::default();
    let mut nested = Vec::new();
    for id in ids {
        let item = board.items.get(id)?;
        plan.hear(item);
        let mut rect = item.rect().unwrap_or_default();
        let mut own = Places::new();
        if let Some((width, height)) = pack_in(board, inside, Some(id), &mut own) {
            (rect.width, rect.height) = (width, height);
        }
        plan.rects.insert(id.clone(), rect);
        nested.push((id, own));
    }
    let cells = cells(&plan, ids, None);
    let (left, top) = if section.is_some() { (PAD, PAD + TITLE) } else { (0.0, 0.0) };
    for (id, own) in nested {
        let at = Rect { x: cells[id].x + left, y: cells[id].y + top, ..cells[id] };
        out.extend(own.into_iter().map(|(id, r)| (id, Rect { x: r.x + at.x, y: r.y + at.y, ..r })));
        out.insert(id.clone(), at);
    }
    let all = Rect::around(cells.into_values())?;
    Some((all.width + 2.0 * PAD, all.height + 2.0 * PAD + TITLE))
}
