//! A board as wireframes made of the kit: a screen for each section, or for each step of a flow, with
//! the arrows between them as links to play.

use std::collections::{BTreeMap, BTreeSet};

use design_model::{Heads, Item, ItemKind, Rect, Shape, free_name};

use crate::outline::{Outline, end, line, name, rows, start};

/// The size of a screen on a computer and on a phone, and the space between two of them.
const DESKTOP: (f64, f64) = (1280.0, 800.0);
const PHONE: (f64, f64) = (390.0, 844.0);
const GAP: (f64, f64) = (80.0, 100.0);
/// The longest line of code, and the highest shape that is a button.
const WIDE: usize = 100;
const BUTTON: f64 = 90.0;

/// What on the board is a screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Screens {
    /// A section, with what is in it as a sketch of what the screen shows.
    Sections,
    /// A shape or a note that arrows join.
    Steps,
}

/// An artboard to make.
pub struct Screen {
    pub id: String,
    pub name: String,
    pub at: Rect,
    pub source: String,
}

pub struct Link {
    pub from: String,
    /// The `data-dc-id` of the element that is clicked.
    pub element: String,
    pub to: String,
}

pub struct Wireframes {
    pub by: Screens,
    pub screens: Vec<Screen>,
    pub links: Vec<Link>,
    /// What of the board is on no screen, in words.
    pub left_out: Vec<String>,
}

/// Words between two tags.
fn text(words: &str) -> String {
    let words = line(words);
    if words.contains(['{', '}', '<', '>', '&']) {
        format!("{{{}}}", serde_json::Value::from(words))
    } else {
        words
    }
}

/// An attribute with words in it.
fn says(name: &str, words: &str) -> String {
    let words = line(words);
    if words.contains(['"', '&', '\\', '{']) {
        format!(" {name}={{{}}}", serde_json::Value::from(words))
    } else {
        format!(" {name}=\"{words}\"")
    }
}

/// Where something leads to, each with what is said on the way there. One with no screen leads back to its own.
#[derive(Clone, Debug, Default, PartialEq)]
struct Ways {
    /// The decision it is about, which can ask the same as another one. Empty for what answers nothing.
    id: String,
    /// The decision before it, when it follows from an answer to that.
    after: String,
    /// What a decision on the way asks, which the ways are the answers to.
    asks: String,
    to: Vec<(String, Option<String>)>,
}

/// All of these as they stand on a screen: each question once, and each way that answers none once, unless a
/// question leads there too.
fn joined(all: Vec<Ways>) -> Vec<Ways> {
    let mut out = vec![Ways::default()];
    for ways in all {
        match out.iter_mut().find(|known| known.id == ways.id) {
            Some(known) => known.to.extend(ways.to),
            None => out.push(ways),
        }
    }
    let answers: BTreeSet<_> =
        out[1..].iter().flat_map(|ways| &ways.to).map(|(_, to)| to.clone()).collect();
    out[0].to.retain(|(_, to)| to.is_some() && !answers.contains(to));
    for ways in &mut out {
        let (plain, mut seen) = (ways.id.is_empty(), BTreeSet::new());
        // Two answers can lead to the same place. What answers nothing leads there once.
        ways.to.retain(|(says, to)| {
            let says = if plain { String::new() } else { says.clone() };
            seen.insert((says, to.clone()))
        });
    }
    // A question stays for its own answers, and for the questions that follow from it.
    let mut stays: BTreeSet<String> = BTreeSet::new();
    let leads = |ways: &Ways| ways.to.iter().any(|(_, to)| to.is_some());
    for ways in out.iter().filter(|ways| leads(ways)) {
        let mut at = Some(ways);
        while let Some(ways) = at.filter(|ways| stays.insert(ways.id.clone())) {
            at = out.iter().find(|known| known.id == ways.after && !known.id.is_empty());
        }
    }
    out.retain(|ways| stays.contains(&ways.id));
    out
}

/// The code of one screen, while it is written.
struct Code {
    lines: Vec<String>,
    deep: usize,
    /// The components it uses.
    uses: BTreeSet<&'static str>,
    notes: usize,
    links: Vec<(String, String)>,
    /// Where things on the screen lead besides the first place, which one click cannot.
    more: Vec<Ways>,
}

impl Code {
    fn new(heading: &str) -> Self {
        let mut code = Self {
            lines: vec![],
            deep: 2,
            uses: BTreeSet::new(),
            notes: 0,
            links: vec![],
            more: vec![],
        };
        code.open("Screen", "");
        code.open("Stack", " gap={5} padding={6}");
        code.leaf("Heading", " level={1} size=\"h3\"", Some(heading));
        code
    }

    fn put(&mut self, code: &str) {
        self.lines.push(format!("{}{code}", "  ".repeat(self.deep)));
    }

    fn open(&mut self, tag: &'static str, with: &str) {
        self.uses.insert(tag);
        self.put(&format!("<{tag}{with}>"));
        self.deep += 1;
    }

    fn close(&mut self, tag: &str) {
        self.deep -= 1;
        self.put(&format!("</{tag}>"));
    }

    fn leaf(&mut self, tag: &'static str, with: &str, words: Option<&str>) {
        self.uses.insert(tag);
        let Some(words) = words.map(text).filter(|words| !words.is_empty()) else {
            return self.put(&format!("<{tag}{with} />"));
        };
        let whole = format!("<{tag}{with}>{words}</{tag}>");
        if 2 * self.deep + whole.chars().count() <= WIDE {
            return self.put(&whole);
        }
        self.open(tag, with);
        self.put(&words);
        self.close(tag);
    }

    fn note(&mut self, with: &str, words: &str) {
        self.notes += 1;
        let with = format!(" number={{{}}}{with}", self.notes);
        self.leaf("Annotation", &with, Some(words));
    }

    /// The `data-dc-id` of something that leads to `to`.
    fn leads(&mut self, to: &str) -> String {
        let taken = |id: &str| self.links.iter().all(|(element, _)| element != id);
        let id = free_name(&format!("to-{to}"), "to", taken);
        self.links.push((id.clone(), to.into()));
        format!(" data-dc-id=\"{id}\"")
    }

    /// Rows of buttons that lead on, each under what it answers. The first of all is the main one.
    fn buttons(&mut self, all: &[Ways]) {
        let mut kind = "";
        for Ways { asks, to, .. } in all {
            if !asks.is_empty() {
                self.open("Stack", " gap={3}");
                self.leaf("Text", " weight=\"medium\"", Some(asks));
            }
            if !to.is_empty() {
                self.open("Row", " gap={2} wrap");
            }
            for (says, to) in to {
                let leads = to.as_deref().map(|to| self.leads(to)).unwrap_or_default();
                self.leaf("Button", &format!("{kind}{leads}"), Some(says));
                kind = " variant=\"secondary\"";
            }
            if !to.is_empty() {
                self.close("Row");
            }
            if !asks.is_empty() {
                self.close("Stack");
            }
        }
    }

    fn done(mut self, id: &str) -> (String, Vec<(String, String)>) {
        self.close("Stack");
        self.close("Screen");
        let mut words = id.split('-').filter(|word| !word.is_empty());
        let mut component = String::from("Screen");
        words.by_ref().for_each(|word| {
            component.push_str(&word[..1].to_uppercase());
            component.push_str(&word[1..]);
        });
        let uses: Vec<&str> = self.uses.into_iter().collect();
        let mut import = format!("import {{ {} }} from '@kit';", uses.join(", "));
        if import.len() > WIDE {
            import = format!("import {{\n  {},\n}} from '@kit';", uses.join(",\n  "));
        }
        let body = self.lines.join("\n");
        let source = format!(
            "{import}\n\nexport default function {component}() {{\n  return (\n{body}\n  );\n}}\n"
        );
        (source, self.links)
    }
}

struct Plan<'o, 'a> {
    outline: &'o Outline<'a>,
    /// The screen that each item is, or is on.
    on: BTreeMap<&'a str, String>,
    /// What lies in each section and in no smaller one, in no order.
    held: BTreeMap<&'a str, Vec<&'a Item>>,
}

impl<'a> Plan<'_, 'a> {
    /// The arrows that lead on from an item, each with the item it leads to.
    fn arrows(&self, from: &str) -> Vec<(&'a Item, &'a Item)> {
        let items = &self.outline.board.items;
        let to = |arrow: &'a Item| match arrow.heads {
            Heads::None => None,
            Heads::Both if end(arrow) == Some(from) => start(arrow),
            _ if start(arrow) == Some(from) => end(arrow),
            _ => None,
        };
        let arrows = items.values().filter(|item| item.is_arrow());
        arrows.filter_map(|arrow| Some((arrow, items.get(to(arrow)?)?))).collect()
    }

    /// Where an item leads. What leads to something that is no screen leads to each of its ends, and a
    /// decision on the way is a question. Back to its own screen is nowhere, but still an answer.
    fn out(&self, id: &str) -> Vec<Ways> {
        let mut out = vec![Ways::default()];
        self.beyond(id, 0, self.on.get(id), &mut Vec::new(), &mut out);
        joined(out)
    }

    /// Put the ways on from `id` with the question at `at`.
    fn beyond(
        &self,
        id: &str,
        at: usize,
        own: Option<&String>,
        passed: &mut Vec<&'a str>,
        out: &mut Vec<Ways>,
    ) {
        for (arrow, to) in self.arrows(id) {
            let said = capital(&line(&arrow.text));
            match self.on.get(&*to.id) {
                Some(screen) if own != Some(screen) => {
                    let says = if said.is_empty() { capital(&name(to)) } else { said };
                    out[at].to.push((says, Some(screen.clone())));
                }
                Some(_) if !said.is_empty() => out[at].to.push((said, None)),
                None if !passed.contains(&&*to.id) => {
                    passed.push(&to.id);
                    let asks = line(&to.text);
                    let mut next = at;
                    if is_decision(to) && !asks.is_empty() {
                        // A question after another one says which answer it is about.
                        let asks = match said.is_empty() || out[at].asks.is_empty() {
                            true => asks,
                            false => format!("{said}: {asks}"),
                        };
                        next = out.len();
                        let (id, after) = (to.id.clone(), out[at].id.clone());
                        out.push(Ways { id, after, asks, to: vec![] });
                    }
                    self.beyond(&to.id, next, own, passed, out);
                }
                _ => {}
            }
        }
    }

    /// What is in a section, row by row.
    fn section(&self, code: &mut Code, section: &str) {
        let items = self.held.get(section).cloned().unwrap_or_default();
        for row in rows(items.into_iter().filter(|item| {
            !matches!(item.kind, ItemKind::Stroke | ItemKind::Sticker)
                && !item.is_arrow()
                && !self.is_blank(item)
        })) {
            if row.len() == 1 {
                self.item(code, row[0]);
                continue;
            }
            let buttons = row.iter().all(|item| is_button(item));
            let tag = if buttons { "Row" } else { "Grid" };
            let with = if buttons {
                " gap={2} wrap".to_string()
            } else {
                format!(" columns={{{}}} gap={{4}}", row.len())
            };
            code.open(tag, &with);
            row.iter().for_each(|item| self.item(code, item));
            code.close(tag);
        }
    }

    /// A note or a text that nobody wrote in or put a name, a date or a sticker on, which would be a number with nothing beside it. A blank
    /// shape is a sketch of something, and stays.
    fn is_blank(&self, item: &Item) -> bool {
        matches!(item.kind, ItemKind::Note | ItemKind::Text)
            && line(&item.text).is_empty()
            && self.outline.aside(item).is_empty()
            && self.out(&item.id).is_empty()
    }

    fn item(&self, code: &mut Code, item: &Item) {
        let mut ways = self.out(&item.id);
        let first = ways.iter().flat_map(|ways| &ways.to).find_map(|(_, to)| to.as_deref());
        let leads = first.map(|to| code.leads(to)).unwrap_or_default();
        // Its own click is one of the ways, but a question has all of its answers.
        if let Some(plain) = ways.first_mut().filter(|ways| ways.asks.is_empty()) {
            plain.to.remove(0);
        }
        code.more.extend(ways);
        let rect = item.rect().unwrap_or(Rect::new(0.0, 0.0, 1.0, 1.0));
        let high = format!(" height=\"{}rem\"", (rect.height / 16.0).round().clamp(3.0, 24.0));
        match &item.kind {
            ItemKind::Section => {
                code.open("Card", &leads);
                if !line(&item.text).is_empty() {
                    code.open("CardHeader", "");
                    code.leaf("CardTitle", "", Some(&item.text));
                    code.close("CardHeader");
                }
                code.open("CardContent", "");
                code.open("Stack", " gap={3}");
                self.section(code, &item.id);
                code.close("Stack");
                code.close("CardContent");
                code.close("Card");
            }
            ItemKind::Text => code.leaf("Text", &leads, Some(&item.text)),
            ItemKind::Note => {
                let aside = self.outline.aside(item);
                let aside = if aside.is_empty() { aside } else { format!(" ({aside})") };
                code.note(&leads, &format!("{}{aside}", line(&item.text)));
            }
            ItemKind::Image | ItemKind::Video => {
                let with = format!("{}{high}{leads}", says("label", &name(item)));
                code.leaf("Placeholder", &with, None);
            }
            _ if is_button(item) => code.leaf("Button", &leads, Some(&item.text)),
            _ if line(&item.text).is_empty() => {
                code.leaf("Placeholder", &format!("{high}{leads}"), None);
            }
            _ => {
                code.leaf("Block", &format!("{}{high}{leads}", says("label", &item.text)), None);
            }
        }
    }
}

/// A low shape with round corners and words is a button.
fn is_button(item: &Item) -> bool {
    let round = matches!(item.shape, Some(Shape::Rounded | Shape::Ellipse));
    let low = item.rect().is_some_and(|rect| rect.height <= BUTTON);
    item.kind == ItemKind::Shape && round && low && !line(&item.text).is_empty()
}

fn is_decision(item: &Item) -> bool {
    item.shape == Some(Shape::Diamond)
}

fn capital(words: &str) -> String {
    let mut letters = words.chars();
    letters.next().map(|c| c.to_uppercase().chain(letters).collect()).unwrap_or_default()
}

/// Where each screen goes: in rows, as they are on the board.
fn places(all: &[Vec<&Item>], size: impl Fn(&Item) -> (f64, f64)) -> BTreeMap<String, Rect> {
    let mut out = BTreeMap::new();
    let mut y = 0.0;
    for row in all {
        let (mut x, mut high) = (0.0, 0.0f64);
        for item in row {
            let (w, h) = size(item);
            out.insert(item.id.clone(), Rect::new(x, y, w, h));
            x += w + GAP.0;
            high = high.max(h);
        }
        y += high + GAP.1;
    }
    out
}

/// Where the screen of each step goes: after the one that leads to it, with other ways on in rows below. Each
/// flow has rows of its own.
fn in_order(ids: &[String], links: &[Link], (w, h): (f64, f64)) -> Vec<Rect> {
    let at = |id: &str| ids.iter().position(|one| one == id);
    let mut next: Vec<Vec<usize>> = vec![vec![]; ids.len()];
    let mut led = vec![false; ids.len()];
    for link in links {
        if let (Some(from), Some(to)) = (at(&link.from), at(&link.to))
            && !next[from].contains(&to)
        {
            next[from].push(to);
            led[to] = true;
        }
    }
    // Those that nothing leads to come first, and then what is only in a circle.
    let mut firsts: Vec<usize> = (0..ids.len()).filter(|n| !led[*n]).collect();
    firsts.extend((0..ids.len()).filter(|n| led[*n]));
    // All in an order in which each comes before those it leads to, but for the ways back.
    let (mut order, mut place) = (Vec::new(), vec![usize::MAX; ids.len()]);
    for first in &firsts {
        let mut seen = vec![(*first, 0)];
        if place[*first] != usize::MAX {
            continue;
        }
        place[*first] = 0;
        while let Some((n, way)) = seen.last_mut() {
            match next[*n].get(*way) {
                Some(to) => {
                    *way += 1;
                    if place[*to] == usize::MAX {
                        place[*to] = 0;
                        seen.push((*to, 0));
                    }
                }
                None => {
                    order.push(*n);
                    seen.pop();
                }
            }
        }
    }
    order.reverse();
    for (n, one) in order.iter().enumerate() {
        place[*one] = n;
    }
    let mut column = vec![0; ids.len()];
    let mut before = vec![None; ids.len()];
    for from in &order {
        for to in next[*from].iter().filter(|to| place[**to] > place[*from]) {
            if column[*to] <= column[*from] {
                column[*to] = column[*from] + 1;
                before[*to] = Some(*from);
            }
        }
    }
    let mut row = vec![0; ids.len()];
    let mut free = 0;
    for first in firsts.into_iter().filter(|n| before[*n].is_none()) {
        // The first way on stays in the row, and each other one begins the next that is free.
        let mut left = vec![(first, None)];
        while let Some((n, beside)) = left.pop() {
            row[n] = beside.unwrap_or(free);
            free = free.max(row[n] + 1);
            let on: Vec<usize> =
                next[n].iter().copied().filter(|to| before[*to] == Some(n)).collect();
            for (way, to) in on.into_iter().enumerate().rev() {
                left.push((to, (way == 0).then_some(row[n])));
            }
        }
    }
    let at = |n: usize| (column[n] as f64 * (w + GAP.0), row[n] as f64 * (h + GAP.1));
    (0..ids.len()).map(at).map(|(x, y)| Rect::new(x, y, w, h)).collect()
}

/// The board of `outline` as wireframes. `by` says what is a screen and `phone` how large one is, or
/// the board does when they are missing.
pub fn wireframes(outline: &Outline, by: Option<Screens>, phone: Option<bool>) -> Wireframes {
    let board = outline.board;
    let sections = || outline.parts.iter().filter_map(|part| part.section.map(|s| (part.depth, s)));
    let mut tops: Vec<&Item> =
        sections().filter(|(depth, _)| *depth == 0).map(|(_, s)| s).collect();
    let inner: Vec<&Item> = sections().filter(|(depth, _)| *depth == 1).map(|(_, s)| s).collect();
    if tops.len() == 1 && inner.len() > 1 {
        // One section around all of them is the flow, and those in it are its screens.
        tops = inner;
    }
    let steps: Vec<&Item> =
        outline.parts.iter().flat_map(|part| &part.steps).flat_map(|s| &s.items).copied().collect();
    // Sections that arrows join are screens, and arrows inside of one are a flow of their own.
    let within = board.sections();
    let top = |id: Option<&str>| {
        let mut ups = std::iter::successors(id, |up| within.get(up).copied());
        ups.find_map(|up| tops.iter().position(|top| top.id == up))
    };
    let mut arrows = board.items.values().filter(|item| item.is_arrow());
    let sections_lead = arrows
        .any(|arrow| matches!((top(start(arrow)), top(end(arrow))), (Some(a), Some(b)) if a != b));
    let by = by.unwrap_or(if sections_lead || steps.is_empty() {
        Screens::Sections
    } else {
        Screens::Steps
    });

    let mut left_out = Vec::new();
    let mut told: BTreeSet<&str> = BTreeSet::new();
    let screens: Vec<&Item> = match by {
        Screens::Sections => tops,
        Screens::Steps => {
            // Arrows also join what is in different sections, which is a step then too.
            let mut steps = steps;
            for arrow in board.items.values().filter(|item| item.is_arrow()) {
                let ends = [start(arrow), end(arrow)].map(|id| {
                    let item = id.and_then(|id| board.items.get(id))?;
                    (outline.part_of(&item.id).is_some() && !item.is_section()).then_some(item)
                });
                if let [Some(from), Some(to)] = ends
                    && from.id != to.id
                {
                    for item in [from, to] {
                        if !steps.iter().any(|step| step.id == item.id) {
                            steps.push(item);
                        }
                    }
                }
            }
            let leads_on = |item: &Item| {
                let mut arrows = board
                    .items
                    .values()
                    .filter(|item| item.is_arrow() && item.heads != Heads::None)
                    .map(|arrow| (arrow.heads == Heads::Both, start(arrow), end(arrow)));
                let id = Some(&*item.id);
                let on = arrows.clone().any(|(both, from, to)| from == id || (both && to == id));
                on && arrows.any(|(both, from, to)| to == id || (both && from == id))
            };
            let is_store = |item: &Item| item.shape == Some(Shape::Cylinder);
            let is_screen =
                |item: &&Item| !(is_store(item) || (is_decision(item) && leads_on(item)));
            let (screens, others): (Vec<&Item>, Vec<&Item>) =
                steps.into_iter().partition(is_screen);
            for item in others {
                told.insert(&item.id);
                left_out.push(if is_store(item) {
                    format!("“{}” is a store of data, so it is no screen.", name(item))
                } else {
                    format!("“{}” is a decision, so it is a question with buttons on the screen before it.", name(item))
                });
            }
            screens
        }
    };

    let mut ids: Vec<String> = Vec::new();
    let mut on: BTreeMap<&str, String> = BTreeMap::new();
    for screen in &screens {
        let id = free_name(&name(screen), "screen", |id| !ids.iter().any(|taken| taken == id));
        on.insert(&screen.id, id.clone());
        ids.push(id);
    }
    let mut held: BTreeMap<&str, Vec<&Item>> = BTreeMap::new();
    for (id, section) in &within {
        held.entry(section).or_default().extend(board.items.get(*id));
        if by == Screens::Sections {
            let up = std::iter::successors(Some(*section), |up| within.get(up).copied());
            let screen = up.filter_map(|up| on.get(up)).next().cloned();
            on.extend(screen.map(|screen| (*id, screen)));
        }
    }
    let plan = Plan { outline, on, held };
    let size = |item: &Item| {
        let high = |rect: Rect| rect.height > 1.2 * rect.width;
        let phone = phone.unwrap_or_else(|| item.is_section() && item.rect().is_some_and(high));
        if phone { PHONE } else { DESKTOP }
    };
    let places = places(&rows(screens.iter().copied()), size);

    let mut out = Wireframes { by, screens: Vec::new(), links: Vec::new(), left_out };
    for (screen, id) in screens.iter().zip(ids) {
        let title = match by {
            Screens::Sections => {
                let part = outline.part_of(&screen.id).map(|at| &outline.parts[at]);
                part.map_or_else(|| name(screen), |part| part.title.clone())
            }
            Screens::Steps => name(screen),
        };
        let mut code = Code::new(&title);
        if by == Screens::Sections {
            plan.section(&mut code, &screen.id);
        } else {
            code.leaf("TextLines", " lines={2}", None);
            code.leaf("Block", " label=\"What this screen shows\" height=\"20rem\"", None);
            let aside = outline.aside(screen);
            if !aside.is_empty() {
                code.note("", &aside);
            }
        }
        let mut ways = plan.out(&screen.id);
        ways.append(&mut code.more);
        code.buttons(&joined(ways));
        let (source, links) = code.done(&id);
        out.links.extend(links.into_iter().map(|(element, to)| Link {
            from: id.clone(),
            element,
            to,
        }));
        out.screens.push(Screen { at: places[&screen.id], name: title, source, id });
    }
    if let (Screens::Steps, Some(first)) = (by, screens.first()) {
        let ids: Vec<String> = out.screens.iter().map(|screen| screen.id.clone()).collect();
        let places = in_order(&ids, &out.links, size(first));
        out.screens.iter_mut().zip(places).for_each(|(screen, at)| screen.at = at);
    }
    let (mut loose, mut drawn, mut words) = (0, 0, 0);
    for item in board.items.values().filter(|item| outline.part_of(&item.id).is_some()) {
        let on = plan.on.contains_key(&*item.id);
        if item.is_arrow() {
            words += 1;
        } else {
            loose += usize::from(!on && !told.contains(&*item.id) && !item.is_section());
        }
    }
    for part in &outline.parts {
        drawn += part.strokes;
    }
    if loose > 0 {
        let why = match by {
            Screens::Steps => "no arrow joins it to a step",
            Screens::Sections => "it is in no section",
        };
        out.left_out.push(if loose == 1 {
            format!("1 item is on no screen, because {why}.")
        } else {
            format!(
                "{loose} items are on no screen, because {}.",
                why.replace("it is", "they are").replace("joins it", "joins them")
            )
        });
    }
    let bare = board.items.values().filter(|item| item.is_arrow() && item.heads == Heads::None);
    let bare = bare.filter(|line| {
        let ends = [start(line), end(line)].map(|id| id.and_then(|id| plan.on.get(id)));
        matches!(ends, [Some(from), Some(to)] if from != to)
    });
    if bare.count() > 0 {
        out.left_out.push("A line with no head joins two screens but is no link.".into());
    }
    if words > 0 {
        out.left_out.push("The words on arrows that join no two items are left out.".into());
    }
    if drawn > 0 {
        out.left_out.push("Drawings by hand are left out.".into());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made_up;

    #[test]
    fn a_flow_becomes_screens_with_buttons_and_a_decision_is_none() {
        let board = made_up(
            r#"
{"id":"ask","type":"shape","x":0,"y":0,"width":200,"height":100,"text":"Ask {now}"}
{"id":"check","type":"shape","x":300,"y":0,"width":200,"height":100,"text":"Right?","shape":"diamond"}
{"id":"pay","type":"shape","x":600,"y":0,"width":200,"height":100,"text":"Pay"}
{"id":"fix","type":"shape","x":300,"y":300,"width":200,"height":100,"text":"Fix"}
{"id":"by","type":"note","x":900,"y":300,"width":200,"height":200,"text":"By the way"}
{"id":"a1","type":"arrow","from":{"item":"ask"},"to":{"item":"check"}}
{"id":"a2","type":"arrow","from":{"item":"check"},"to":{"item":"pay"},"text":"yes"}
{"id":"a3","type":"arrow","from":{"item":"check"},"to":{"item":"fix"}}
{"id":"a4","type":"arrow","from":{"item":"fix"},"to":{"item":"ask"}}
"#,
        );
        let out = wireframes(&Outline::new(&board, None), None, None);
        assert_eq!(out.by, Screens::Steps);
        let ids: Vec<&str> = out.screens.iter().map(|screen| &*screen.id).collect();
        assert_eq!(ids, ["ask-now", "pay", "fix"]);
        let links: Vec<[&str; 3]> =
            out.links.iter().map(|link| [&*link.from, &*link.element, &*link.to]).collect();
        let wanted = [
            ["ask-now", "to-pay", "pay"],
            ["ask-now", "to-fix", "fix"],
            ["fix", "to-ask-now", "ask-now"],
        ];
        assert_eq!(links, wanted);
        let code = &out.screens[0].source;
        assert!(code.contains(r#"<Button data-dc-id="to-pay">Yes</Button>"#), "{code}");
        assert!(code.contains(r#">{"Ask {now}"}<"#), "{code}");
        // What is asked stands above its answers.
        let asks = code.find("<Text weight=\"medium\">Right?</Text>").unwrap();
        assert!(asks < code.find("<Row").unwrap(), "{code}");
        // The other way on is after the screen too, and not under it.
        let at: Vec<_> = out.screens.iter().map(|screen| (screen.at.x, screen.at.y)).collect();
        assert_eq!(at, [(0.0, 0.0), (1360.0, 0.0), (1360.0, 900.0)]);
        assert_eq!(out.left_out.len(), 2, "{:?}", out.left_out);
    }

    fn links(items: &str) -> Vec<String> {
        let board = made_up(items);
        let made = wireframes(&Outline::new(&board, None), None, None);
        made.links.iter().map(|link| format!("{} to {}", link.from, link.to)).collect()
    }

    #[test]
    fn a_way_goes_on_past_what_is_no_screen_and_never_back_to_its_own() {
        let made = links(
            r#"
{"id":"code","type":"shape","x":0,"y":0,"width":200,"height":100,"text":"Code"}
{"id":"right","type":"shape","x":300,"y":0,"width":200,"height":100,"text":"Right?","shape":"diamond"}
{"id":"store","type":"shape","x":600,"y":0,"width":200,"height":100,"text":"Orders","shape":"cylinder"}
{"id":"done","type":"shape","x":900,"y":0,"width":200,"height":100,"text":"Done"}
{"id":"a1","type":"arrow","from":{"item":"code"},"to":{"item":"right"}}
{"id":"a2","type":"arrow","from":{"item":"right"},"to":{"item":"code"},"text":"no"}
{"id":"a3","type":"arrow","from":{"item":"right"},"to":{"item":"store"}}
{"id":"a4","type":"arrow","from":{"item":"store"},"to":{"item":"done"}}
"#,
        );
        assert_eq!(made, ["code to done"]);
    }

    #[test]
    fn each_question_has_all_of_its_answers() {
        let board = made_up(
            r#"
{"id":"ask","type":"shape","x":0,"y":0,"width":200,"height":100,"text":"Ask"}
{"id":"back","type":"shape","x":0,"y":300,"width":200,"height":100,"text":"Seeds back?","shape":"diamond"}
{"id":"new","type":"shape","x":0,"y":600,"width":200,"height":100,"text":"New here?","shape":"diamond"}
{"id":"give","type":"shape","x":300,"y":300,"width":200,"height":100,"text":"Give"}
{"id":"note","type":"shape","x":300,"y":600,"width":200,"height":100,"text":"Make a note"}
{"id":"a1","type":"arrow","from":{"item":"ask"},"to":{"item":"back"}}
{"id":"a2","type":"arrow","from":{"item":"back"},"to":{"item":"give"},"text":"yes"}
{"id":"a3","type":"arrow","from":{"item":"back"},"to":{"item":"new"},"text":"no"}
{"id":"a4","type":"arrow","from":{"item":"new"},"to":{"item":"give"},"text":"yes"}
{"id":"a5","type":"arrow","from":{"item":"new"},"to":{"item":"note"},"text":"no"}
{"id":"a6","type":"arrow","from":{"item":"note"},"to":{"item":"give"}}
{"id":"a7","type":"arrow","from":{"item":"new"},"to":{"item":"ask"},"text":"not sure"}
"#,
        );
        let out = wireframes(&Outline::new(&board, None), None, None);
        let words = |code: &str| -> Vec<String> {
            let lines = code.lines().map(str::trim);
            let lines = lines.filter(|l| l.starts_with("<Text ") || l.starts_with("<Button"));
            lines.map(|l| l.split(['<', '>']).nth(2).unwrap().to_string()).collect()
        };
        let asked = &out.screens[0];
        let wanted = ["Seeds back?", "Yes", "No: New here?", "Yes", "No", "Not sure"];
        assert_eq!(words(&asked.source), wanted, "{}", asked.source);
        // The one that leads to another comes before it, however it is reached besides.
        let column = |id: &str| out.screens.iter().find(|s| s.id == id).unwrap().at.x;
        assert!(column("ask") < column("make-a-note"));
        assert!(column("make-a-note") < column("give"));
    }

    #[test]
    fn no_question_and_no_answer_is_lost_among_others() {
        let shape = |id: &str, text: &str, x: i32, more: &str| {
            format!(
                r#"{{"id":"{id}","type":"shape","x":{x},"y":0,"width":200,"height":100,"text":"{text}"{more}}}"#
            )
        };
        let asks = |id: &str, text: &str, x: i32| shape(id, text, x, r#","shape":"diamond""#);
        let to = |from: &str, to: &str, text: &str| {
            format!(
                r#"{{"id":"{from}-{to}-{}","type":"arrow","from":{{"item":"{from}"}},"to":{{"item":"{to}"}},"text":"{text}"}}"#,
                text.replace(' ', "-")
            )
        };
        let words = |lines: &[String]| -> Vec<String> {
            let board = made_up(&lines.join("\n"));
            let out = wireframes(&Outline::new(&board, None), None, None);
            let lines = out.screens[0].source.lines().map(str::trim);
            let lines = lines.filter(|l| l.starts_with("<Text ") || l.starts_with("<Button"));
            lines.map(|l| l.split(['<', '>']).nth(2).unwrap().to_string()).collect()
        };
        // Two answers that lead to the same screen.
        let made = words(&[
            shape("pay", "Pay", 0, ""),
            asks("paid", "Paid?", 300),
            shape("done", "Done", 600, ""),
            shape("remind", "Remind", 900, ""),
            to("pay", "paid", ""),
            to("paid", "done", "yes"),
            to("paid", "remind", "no"),
            to("paid", "remind", "partly"),
        ]);
        assert_eq!(made, ["Paid?", "Yes", "No", "Partly"]);
        // Two decisions in the same words, and one whose answers all lead to other questions.
        let made = words(&[
            shape("start", "Start", 0, ""),
            asks("member", "Member?", 300),
            asks("card", "Valid?", 600),
            asks("join", "Valid?", 900),
            shape("in", "Come in", 1200, ""),
            shape("desk", "Desk", 1500, ""),
            to("start", "member", ""),
            to("member", "card", "yes"),
            to("member", "join", "no"),
            to("card", "in", "yes"),
            to("join", "desk", "yes"),
        ]);
        assert_eq!(made, ["Member?", "Yes: Valid?", "Yes", "No: Valid?", "Yes"]);
    }

    #[test]
    fn a_way_has_the_direction_of_its_heads() {
        let made = |heads: &str| {
            links(&format!(
                r#"
{{"id":"a","type":"shape","x":0,"y":0,"width":200,"height":100,"text":"List"}}
{{"id":"b","type":"shape","x":300,"y":0,"width":200,"height":100,"text":"Detail"}}
{{"id":"c","type":"arrow","from":{{"item":"a"}},"to":{{"item":"b"}},"heads":"{heads}"}}
"#
            ))
        };
        assert_eq!(made("both"), ["list to detail", "detail to list"]);
        assert!(made("none").is_empty());
    }

    #[test]
    fn a_section_inside_the_only_one_leaves_the_steps_as_screens() {
        let board = made_up(
            r#"
{"id":"all","type":"section","x":0,"y":0,"width":1200,"height":900,"text":"Checkout"}
{"id":"a","type":"shape","x":50,"y":100,"width":200,"height":100,"text":"Cart"}
{"id":"b","type":"shape","x":400,"y":100,"width":200,"height":100,"text":"Pay"}
{"id":"alone","type":"shape","x":50,"y":600,"width":200,"height":100,"text":"Do we ask?","shape":"diamond"}
{"id":"in","type":"section","x":700,"y":400,"width":400,"height":400,"text":"Errors"}
{"id":"n","type":"note","x":750,"y":480,"width":200,"height":200,"text":"Card refused"}
{"id":"a1","type":"arrow","from":{"item":"a"},"to":{"item":"b"}}
{"id":"a2","type":"arrow","from":{"item":"b"},"to":{"item":"n"}}
{"id":"a3","type":"arrow","from":{"item":"b"},"to":{"x":600,"y":700},"text":"needs a sign-off"}
"#,
        );
        let out = wireframes(&Outline::new(&board, None), None, None);
        assert_eq!((out.by, out.screens.len()), (Screens::Steps, 3));
        let left = out.left_out.join(" ");
        assert!(
            left.contains("1 item is on no screen") && left.contains("words on arrows"),
            "{left}"
        );
    }

    #[test]
    fn a_note_nobody_wrote_in_is_left_out_unless_it_leads_on() {
        let board = made_up(
            r#"
{"id":"well","type":"section","x":0,"y":0,"width":800,"height":600,"text":"Went well"}
{"id":"a","type":"note","x":50,"y":100,"width":200,"height":200,"text":"Quick answers"}
{"id":"b","type":"note","x":300,"y":100,"width":200,"height":200}
{"id":"c","type":"note","x":550,"y":100,"width":200,"height":200,"text":" "}
{"id":"o","type":"note","x":50,"y":350,"width":200,"height":40,"owner":"Dana"}
{"id":"t","type":"text","x":50,"y":400,"width":200,"height":40}
{"id":"box","type":"shape","x":300,"y":400,"width":200,"height":150}
{"id":"next","type":"section","x":900,"y":0,"width":800,"height":600,"text":"To try"}
{"id":"d","type":"note","x":950,"y":100,"width":200,"height":200}
{"id":"a1","type":"arrow","from":{"item":"d"},"to":{"item":"well"}}
"#,
        );
        let made = wireframes(&Outline::new(&board, None), None, None);
        let well = &made.screens[0].source;
        assert_eq!(well.matches("<Annotation").count(), 2, "{well}");
        assert!(well.contains("(Dana)"), "{well}");
        assert!(!well.contains("<Text") && !well.contains("<Grid"), "{well}");
        assert!(well.contains("<Placeholder"), "{well}");
        assert_eq!(made.screens[1].source.matches("<Annotation").count(), 1);
        assert_eq!(made.links.len(), 1);
    }

    #[test]
    fn something_that_leads_to_two_screens_reaches_both() {
        let made = links(
            r#"
{"id":"form","type":"section","x":0,"y":0,"width":400,"height":800,"text":"Form"}
{"id":"send","type":"shape","x":40,"y":600,"width":150,"height":60,"text":"Send","shape":"rounded"}
{"id":"ok","type":"shape","x":500,"y":600,"width":100,"height":60,"text":"Ok?","shape":"diamond"}
{"id":"yes","type":"section","x":700,"y":0,"width":400,"height":800,"text":"Sent"}
{"id":"no","type":"section","x":1200,"y":0,"width":400,"height":800,"text":"Failed"}
{"id":"a0","type":"arrow","from":{"item":"send"},"to":{"item":"ok"}}
{"id":"a1","type":"arrow","from":{"item":"ok"},"to":{"item":"yes"}}
{"id":"a2","type":"arrow","from":{"item":"ok"},"to":{"item":"no"}}
{"id":"a3","type":"arrow","from":{"item":"form"},"to":{"item":"yes"}}
"#,
        );
        assert_eq!(made, ["form to sent", "form to sent", "form to failed"]);
    }

    #[test]
    fn sections_that_arrows_join_become_screens_with_what_is_in_them() {
        let board = made_up(
            r#"
{"id":"in","type":"section","x":0,"y":0,"width":400,"height":800,"text":"Sign in"}
{"id":"logo","type":"image","x":40,"y":80,"width":320,"height":160,"src":"assets/logo.png","alt":"The \"logo\""}
{"id":"go","type":"shape","x":40,"y":600,"width":150,"height":60,"text":"Go","shape":"rounded"}
{"id":"no","type":"shape","x":210,"y":600,"width":150,"height":60,"text":"Not now","shape":"rounded"}
{"id":"why","type":"note","x":40,"y":300,"width":200,"height":200,"text":"Keep them signed in"}
{"id":"home","type":"section","x":600,"y":0,"width":400,"height":800,"text":"Home"}
{"id":"list","type":"section","x":640,"y":200,"width":320,"height":400,"text":"What is new"}
{"id":"row","type":"shape","x":660,"y":300,"width":280,"height":100,"text":"One row"}
{"id":"a1","type":"arrow","from":{"item":"go"},"to":{"item":"row"}}
"#,
        );
        let out = wireframes(&Outline::new(&board, None), None, None);
        assert_eq!(out.by, Screens::Sections);
        assert_eq!(out.screens.len(), 2);
        assert_eq!((out.screens[1].at.x, out.screens[1].at.width), (470.0, 390.0));
        let link = &out.links[0];
        assert_eq!((&*link.from, &*link.element, &*link.to), ("sign-in", "to-home", "home"));
        let code = &out.screens[0].source;
        assert!(
            code.contains(r#"<Placeholder label={"The \"logo\""} height="10rem" />"#),
            "{code}"
        );
        assert!(code.contains(r#"<Button data-dc-id="to-home">Go</Button>"#), "{code}");
        assert!(code.contains("<Annotation number={1}>Keep them signed in</Annotation>"), "{code}");
        assert!(out.screens[1].source.contains("<CardTitle>What is new</CardTitle>"));
        assert!(out.left_out.is_empty(), "{:?}", out.left_out);
    }
}
