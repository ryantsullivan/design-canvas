//! What a board says, in the order somebody reads it. A section is a part of its own, arrows between
//! items make steps, dates make a plan, and the rest is read row by row.

use std::collections::{BTreeMap, BTreeSet};

use design_model::{Board, Heads, Item, ItemKind, Rect};

/// The field that marks the lanes and headings that a timeline layout made.
const TIMELINE: &str = "timeline";
/// What a part is called that has what is in no section.
const LOOSE: &str = "Also on the board";
/// The longest an item is called by its words.
const NAME: usize = 60;

pub struct Outline<'a> {
    pub board: &'a Board,
    /// The parts in reading order, each before the ones in it. What is in no section comes last.
    pub parts: Vec<Part<'a>>,
    /// How often each sticker is on an item.
    reactions: BTreeMap<&'a str, BTreeMap<&'a str, usize>>,
    /// The part each item is in, by its place in `parts`.
    of: BTreeMap<&'a str, usize>,
}

#[derive(Default)]
pub struct Part<'a> {
    /// The section, or none for what is in no section.
    pub section: Option<&'a Item>,
    pub title: String,
    /// How many sections it is in.
    pub depth: usize,
    /// What arrows lead through.
    pub steps: Vec<Steps<'a>>,
    /// What has a date and is no step, the earliest first. Only when there are several.
    pub dated: Vec<&'a Item>,
    /// Everything else in reading order, and last the arrows with words that join no two items.
    pub rest: Vec<&'a Item>,
    /// How many strokes are in it, which no words can say.
    pub strokes: usize,
}

/// Items that arrows join, each before the ones it leads to as far as that goes.
pub struct Steps<'a> {
    pub items: Vec<&'a Item>,
    pub arrows: Vec<&'a Item>,
}

impl<'a> Steps<'a> {
    /// The arrows that lead on from a step.
    pub fn from(&self, id: &str) -> impl Iterator<Item = &'a Item> {
        self.arrows.iter().copied().filter(move |arrow| start(arrow) == Some(id))
    }

    /// Whether each step only leads to the next, with nothing said on the way.
    pub fn is_line(&self) -> bool {
        self.arrows.len() + 1 == self.items.len()
            && self.items.windows(2).all(|two| {
                self.from(&two[0].id).any(|arrow| {
                    end(arrow) == Some(&two[1].id)
                        && arrow.heads == Heads::End
                        && arrow.text.trim().is_empty()
                })
            })
    }
}

impl Part<'_> {
    pub fn is_empty(&self) -> bool {
        self.steps.is_empty() && self.dated.is_empty() && self.rest.is_empty()
    }
}

/// The item an arrow starts on, and the one it ends on.
pub(crate) fn start(arrow: &Item) -> Option<&str> {
    arrow.from.as_ref()?.item.as_deref()
}

pub(crate) fn end(arrow: &Item) -> Option<&str> {
    arrow.to.as_ref()?.item.as_deref()
}

/// Text in one line.
pub(crate) fn line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// What to call an item where only a few words fit.
pub(crate) fn name(item: &Item) -> String {
    let words = [item.text.as_str(), item.alt.as_deref().unwrap_or_default()];
    let Some(words) = words.iter().map(|words| line(words)).find(|words| !words.is_empty()) else {
        return format!("Untitled {}", item.kind.name());
    };
    if words.chars().count() <= NAME {
        return words;
    }
    let short: String = words.chars().take(NAME).collect();
    let whole = short.rsplit_once(' ').map_or(short.as_str(), |(whole, _)| whole);
    format!("{}…", whole.trim_end_matches([',', '.', ':', ';']))
}

/// Items in the rows they are in, as somebody reads them: from the top, and each row from the left.
pub(crate) fn rows<'a>(items: impl IntoIterator<Item = &'a Item>) -> Vec<Vec<&'a Item>> {
    let mut placed: Vec<(Rect, &Item)> =
        items.into_iter().filter_map(|item| Some((item.rect()?, item))).collect();
    placed.sort_by(|(a, _), (b, _)| a.y.total_cmp(&b.y).then(a.x.total_cmp(&b.x)));
    let mut rows: Vec<Vec<(Rect, &Item)>> = Vec::new();
    for (rect, item) in placed {
        match rows.last_mut() {
            // Beside the first of the row, though maybe a little lower.
            Some(row) if rect.y < row[0].0.center().1 => row.push((rect, item)),
            _ => rows.push(vec![(rect, item)]),
        }
    }
    let across = |mut row: Vec<(Rect, &'a Item)>| {
        row.sort_by(|(a, _), (b, _)| a.x.total_cmp(&b.x));
        row.into_iter().map(|(_, item)| item).collect()
    };
    rows.into_iter().map(across).collect()
}

/// Which of `left` begins the circle that all the others wait for: the one that something read before leads
/// to, as the question that a correction goes back to, or else the first one read.
fn into_circle(left: &[usize], leads: &[(usize, usize)]) -> usize {
    let there: BTreeSet<usize> = left.iter().copied().collect();
    let walk = |start: usize, seen: &mut BTreeSet<usize>, back: bool| {
        let mut open = vec![start];
        while let Some(at) = open.pop() {
            if seen.insert(at) {
                let ways = leads.iter().map(|(a, b)| if back { (*b, *a) } else { (*a, *b) });
                open.extend(ways.filter(|(a, b)| *a == at && there.contains(b)).map(|(_, b)| b));
            }
        }
    };
    // The last one that none before it leads to is in a circle that nothing outside it leads to.
    let mut seen = BTreeSet::new();
    let mut last = left[0];
    for n in left.iter().rev() {
        if !seen.contains(n) {
            last = *n;
            walk(*n, &mut seen, false);
        }
    }
    let mut circle = BTreeSet::new();
    walk(last, &mut circle, true);
    let led = |n: usize| leads.iter().any(|(a, b)| *b == n && !there.contains(a));
    let begins = circle.iter().copied().find(|n| led(*n)).or(circle.first().copied());
    left.iter().position(|n| Some(*n) == begins).unwrap_or(0)
}

/// Whether the words of an item are what it is there for.
fn speaks(item: &Item) -> bool {
    matches!(item.kind, ItemKind::Note | ItemKind::Shape | ItemKind::Text | ItemKind::Other(_))
}

fn is_lane(item: &Item) -> bool {
    item.extra.contains_key(TIMELINE)
}

impl<'a> Outline<'a> {
    /// The outline of a board, or of one section of it with what is in that.
    pub fn new(board: &'a Board, only: Option<&str>) -> Self {
        let sections = board.sections();
        // A lane of a timeline is not a part, so what is in it belongs to what the timeline is in.
        // Unless it is the one that is asked for.
        let is_part = |up: &Item| !is_lane(up) || only == Some(&*up.id);
        let part_of = |id: &str| {
            let ups =
                std::iter::successors(sections.get(id).copied(), |up| sections.get(up).copied());
            ups.filter_map(|up| board.items.get(up)).find(|up| is_part(up)).map(|up| &*up.id)
        };
        let mut held: BTreeMap<Option<&str>, Vec<&Item>> = BTreeMap::new();
        for item in board.items.values() {
            // The headings of a timeline only say what the dates say.
            if !item.is_arrow() && !is_lane(item) {
                held.entry(part_of(&item.id)).or_default().push(item);
            }
        }
        let mut out =
            Self { board, parts: Vec::new(), reactions: BTreeMap::new(), of: BTreeMap::new() };
        match only.and_then(|id| board.items.get(id)) {
            Some(section) => out.put(section, 0, &held),
            None => {
                let top = held.get(&None).cloned().unwrap_or_default();
                let (parts, loose): (Vec<&Item>, Vec<&Item>) =
                    top.into_iter().partition(|item| item.is_section());
                for section in rows(parts).into_iter().flatten() {
                    out.put(section, 0, &held);
                }
                let planned = board.items.values().any(is_lane)
                    && loose.iter().any(|item| item.date.is_some());
                let title = match (out.parts.is_empty(), planned) {
                    (_, true) => "Timeline",
                    (true, false) => "",
                    (false, false) => LOOSE,
                };
                let part = out.part(Part { title: title.into(), ..Part::default() }, loose);
                if !part.is_empty() || part.strokes > 0 {
                    out.add(part);
                }
            }
        }
        out.keep_words(only);
        out
    }

    /// Put arrows that have words but do not join two items with what they are at, or else with what is
    /// in no section. Of one section they are those that show in its picture.
    fn keep_words(&mut self, only: Option<&str>) {
        let board = self.board;
        let shown =
            only.and_then(|id| board.items.get(id)).map(|s| board_draw::within(board, &s.id));
        let shows = |id: &str| shown.as_ref().is_none_or(|shown| shown.contains(id));
        let steps = self.parts.iter().flat_map(|part| &part.steps);
        let told: BTreeSet<&str> =
            steps.flat_map(|steps| &steps.arrows).map(|arrow| &*arrow.id).collect();
        let arrows =
            board.items.values().filter(|item| item.is_arrow() && !told.contains(&*item.id));
        for arrow in arrows.filter(|arrow| !line(&arrow.text).is_empty() && shows(&arrow.id)) {
            let ends = [start(arrow), end(arrow)].map(|end| end.and_then(|id| self.part_of(id)));
            if matches!(ends, [Some(from), Some(to)] if from != to) {
                continue;
            }
            let free = [&arrow.from, &arrow.to].into_iter().flatten();
            let free = free.filter_map(|end| Some((end.x?, end.y?)));
            // The last part around it is the innermost.
            let around = |at: (f64, f64)| {
                self.parts.iter().rposition(|part| {
                    part.section.and_then(Item::rect).is_some_and(|rect| rect.has(at))
                })
            };
            let at = ends.into_iter().flatten().next().or_else(|| free.filter_map(around).next());
            let at = match at {
                Some(at) => at,
                None => match self.parts.iter().position(|part| part.section.is_none()) {
                    Some(at) => at,
                    None => {
                        let title = if self.parts.is_empty() { "" } else { LOOSE };
                        self.parts.push(Part { title: title.into(), ..Part::default() });
                        self.parts.len() - 1
                    }
                },
            };
            self.of.insert(&arrow.id, at);
            self.parts[at].rest.push(arrow);
        }
    }

    /// The words of an item in one line, and for an arrow also what it is at.
    pub(crate) fn words(&self, item: &Item) -> String {
        let words = line(&item.text);
        let on = |id: Option<&str>| id.and_then(|id| self.board.items.get(id)).map(name);
        match (item.is_arrow(), on(start(item)), on(end(item))) {
            (true, Some(from), _) => format!("From {from}: {words}"),
            (true, None, Some(to)) => format!("To {to}: {words}"),
            _ => words,
        }
    }

    /// Where the arrows from an item lead that leave its part of the board, in words.
    pub(crate) fn leads(&self, item: &Item) -> Vec<String> {
        let out = self.out(&item.id).into_iter();
        let each = out.map(|(arrow, to, part)| {
            let to = match (to.is_section(), part.title.is_empty()) {
                (true, _) => part.title.clone(),
                (false, true) => name(to),
                (false, false) => format!("{}, in {}", name(to), part.title),
            };
            match line(&arrow.text) {
                says if says.is_empty() => format!("Leads to {to}"),
                says => format!("{says}: leads to {to}"),
            }
        });
        each.collect()
    }

    fn put(
        &mut self,
        section: &'a Item,
        depth: usize,
        held: &BTreeMap<Option<&str>, Vec<&'a Item>>,
    ) {
        let inside = held.get(&Some(section.id.as_str())).cloned().unwrap_or_default();
        let (parts, own): (Vec<&Item>, Vec<&Item>) =
            inside.into_iter().partition(|item| item.is_section());
        let title = match line(&section.text) {
            title if title.is_empty() => format!("Section {}", self.parts.len() + 1),
            title => title,
        };
        let part = self.part(Part { section: Some(section), title, depth, ..Part::default() }, own);
        self.add(part);
        for section in rows(parts).into_iter().flatten() {
            self.put(section, depth + 1, held);
        }
    }

    fn add(&mut self, part: Part<'a>) {
        let at = self.parts.len();
        let steps = part.steps.iter().flat_map(|steps| &steps.items);
        for item in steps.chain(&part.dated).chain(&part.rest).chain(&part.section) {
            self.of.insert(&item.id, at);
        }
        self.parts.push(part);
    }

    /// Sort what is in a part by what it is.
    fn part(&mut self, mut part: Part<'a>, items: Vec<&'a Item>) -> Part<'a> {
        part.strokes = items.iter().filter(|item| item.kind == ItemKind::Stroke).count();
        let stickers = items.iter().filter(|item| item.kind == ItemKind::Sticker);
        let kept: Vec<&Item> = items
            .iter()
            .copied()
            .filter(|item| !matches!(item.kind, ItemKind::Stroke | ItemKind::Sticker))
            .filter(|item| !(speaks(item) && line(&item.text).is_empty()) || self.is_joined(item))
            .collect();
        for sticker in stickers {
            let Some((rect, name)) = sticker.rect().zip(sticker.sticker.as_deref()) else {
                continue;
            };
            // The one it is on, or whose edge it is stuck to.
            let on = kept
                .iter()
                .rev()
                .find(|item| item.rect().is_some_and(|under| under.grown(4.0).has(rect.center())));
            if let Some(on) = on {
                *self.reactions.entry(&on.id).or_default().entry(name).or_default() += 1;
            }
        }
        let read: Vec<&Item> = rows(kept).into_iter().flatten().collect();
        part.steps = self.steps(&read);
        let steps: BTreeSet<&str> =
            part.steps.iter().flat_map(|steps| &steps.items).map(|item| &*item.id).collect();
        part.rest = read.into_iter().filter(|item| !steps.contains(&*item.id)).collect();
        let is_dated = |item: &&Item| speaks(item) && item.date.is_some();
        if part.rest.iter().copied().filter(|item| is_dated(item)).count() > 1 {
            (part.dated, part.rest) = part.rest.into_iter().partition(is_dated);
            part.dated.sort_by(|a, b| a.date.cmp(&b.date).then(a.until.cmp(&b.until)));
        }
        part
    }

    fn is_joined(&self, item: &Item) -> bool {
        self.board.items.values().any(|arrow| arrow.bound().any(|on| *on == item.id))
    }

    /// The items of `read` that arrows join, as many times as they are apart from each other.
    fn steps(&self, read: &[&'a Item]) -> Vec<Steps<'a>> {
        let at: BTreeMap<&str, usize> =
            read.iter().enumerate().map(|(n, item)| (&*item.id, n)).collect();
        let ends = |arrow: &Item| {
            let ends = (at.get(start(arrow)?).copied()?, at.get(end(arrow)?).copied()?);
            (ends.0 != ends.1).then_some(ends)
        };
        let arrows: Vec<(&Item, (usize, usize))> = self
            .board
            .items
            .values()
            .filter(|item| item.is_arrow())
            .filter_map(|arrow| Some((arrow, ends(arrow)?)))
            .collect();
        // Everything that is joined gets the number of the first of them.
        let mut group: Vec<usize> = (0..read.len()).collect();
        for (_, (a, b)) in &arrows {
            let (a, b) = (group[*a], group[*b]);
            group.iter_mut().filter(|g| **g == a.max(b)).for_each(|g| *g = a.min(b));
        }
        let mut firsts: Vec<usize> = arrows.iter().map(|(_, (a, _))| group[*a]).collect();
        firsts.sort_unstable();
        firsts.dedup();
        let each = firsts.into_iter().map(|first| {
            let mut left: Vec<usize> = (0..read.len()).filter(|n| group[*n] == first).collect();
            let arrows: Vec<_> =
                arrows.iter().filter(|(_, (from, _))| group[*from] == first).collect();
            let mut items = Vec::new();
            while !left.is_empty() {
                // One that nothing left leads to, or else one of the circle that all the others wait for.
                let waits = |n: usize| {
                    let to = arrows.iter().filter(|(arrow, _)| arrow.heads != Heads::None);
                    to.into_iter().any(|(_, (from, to))| *to == n && left.contains(from))
                };
                let next = left.iter().position(|n| !waits(*n)).unwrap_or_else(|| {
                    let leads: Vec<(usize, usize)> = arrows
                        .iter()
                        .filter(|(arrow, _)| arrow.heads != Heads::None)
                        .map(|(_, ends)| *ends)
                        .collect();
                    into_circle(&left, &leads)
                });
                items.push(read[left.remove(next)]);
            }
            Steps { items, arrows: arrows.into_iter().map(|(arrow, _)| *arrow).collect() }
        });
        each.collect()
    }

    /// The arrows that lead from an item, or from a section, into another part.
    pub(crate) fn out(&self, id: &str) -> Vec<(&'a Item, &'a Item, &Part<'a>)> {
        let from = self.of.get(id);
        let arrows = self.board.items.values().filter(|item| item.is_arrow());
        let arrows = arrows.filter(|arrow| start(arrow) == Some(id));
        let to = arrows.filter_map(|arrow| {
            let to = self.board.items.get(end(arrow)?)?;
            let part = self.of.get(&*to.id).filter(|part| Some(*part) != from)?;
            Some((arrow, to, &self.parts[*part]))
        });
        to.collect()
    }

    /// The parts that a doc shows as a picture too, by their places: what is drawn by hand, and steps
    /// that lead more than one way.
    pub fn pictured(&self) -> Vec<usize> {
        let needs = |part: &Part| part.strokes > 0 || part.steps.iter().any(|s| !s.is_line());
        let parts = self.parts.iter().enumerate();
        parts.filter(|(_, part)| needs(part)).map(|(at, _)| at).collect()
    }

    /// The place of the part that an item is in.
    pub(crate) fn part_of(&self, id: &str) -> Option<usize> {
        self.of.get(id).copied()
    }

    /// The stickers on an item in words, such as `2 thumbs up, 1 star`.
    pub(crate) fn said(&self, item: &Item) -> String {
        let stickers = self.reactions.get(&*item.id).into_iter().flatten();
        let each = stickers.map(|(name, n)| format!("{n} {}", line(&name.replace('-', " "))));
        each.collect::<Vec<_>>().join(", ")
    }

    /// Who does an item, when, and the stickers on it, in one line.
    pub(crate) fn aside(&self, item: &Item) -> String {
        let owner = item.owner.clone().unwrap_or_default();
        let parts = [owner, crate::doc::when(item), self.said(item)];
        parts.into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join(" · ")
    }
}
