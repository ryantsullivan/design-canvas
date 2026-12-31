//! An artboard on its way to a slide: which parts are words, shapes and pictures, and the pictures.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::fmt::Write as _;

use canvas_look::{Area, Gradient, Is, Look, Part, Picture, Rgba, Run};
use canvas_tsx::Setting;
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::pdf::Link;
use crate::look::Only;
use crate::raster::Raster;

/// How much sharper than the screen the pictures of an artboard are: twice, or as much as can be drawn.
pub(super) fn sharp((width, height): (f64, f64)) -> f64 {
    // A little under what the renderer draws at most, on a side and in all.
    (16_000.0 / width.max(height)).min((60e6 / (width * height)).sqrt()).min(2.0)
}

pub(super) struct Slide<'a> {
    pub name: &'a str,
    pub size: (f64, f64),
    /// With its parts. Every picture is [`sharp`] times as large as the artboard.
    pub picture: &'a Picture,
    /// The same without its words, and with nothing but its images and icons, where it [`needs`] them.
    pub wordless: Option<&'a Picture>,
    pub images: Option<&'a Picture>,
    pub links: Vec<Link>,
    pub nesting: Nesting,
    pub notes: Option<&'a str>,
}

/// A picture that can be cut into pieces.
struct Pixels {
    rgba: Vec<u8>,
    width: usize,
    height: usize,
    /// How many pixels there are for each of the artboard.
    sharp: f32,
}

impl Pixels {
    fn read(png: &[u8], size: (f64, f64)) -> Result<Self, String> {
        let Raster { rgba, width, height } = Raster::read(png)?;
        // What the picture was asked at. Its width is in whole pixels, so that would be a little off.
        let sharp = sharp(size) as f32;
        Ok(Self { rgba, width, height, sharp })
    }

    /// The part of it in `area`, as a PNG, and the area that has: whole pixels, and none outside.
    /// Nothing when there is nothing to see in it.
    fn cut(&self, [x, y, w, h]: Area) -> Option<(Vec<u8>, Area)> {
        let sharp = self.sharp;
        let edge = |at: f32, most: usize| (at * sharp).clamp(0.0, most as f32) as usize;
        let (left, top) = (edge(x + 0.01, self.width), edge(y + 0.01, self.height));
        let right = edge((x + w) + 0.99 / sharp, self.width);
        let bottom = edge((y + h) + 0.99 / sharp, self.height);
        if right <= left || bottom <= top {
            return None;
        }
        let rows = (top..bottom).map(|row| {
            let from = (row * self.width + left) * 4;
            &self.rgba[from..from + (right - left) * 4]
        });
        let cut: Vec<u8> = rows.flatten().copied().collect();
        if cut.as_chunks::<4>().0.iter().all(|pixel| pixel[3] == 0) {
            return None;
        }
        let out = Raster { rgba: cut, width: right - left, height: bottom - top }.png().ok()?;
        let place = [left, top, right - left, bottom - top].map(|n| n as f32 / sharp);
        Some((out, place))
    }

    /// The colour that most of `area` has, or white when there is nothing.
    fn most(&self, [x, y, w, h]: Area) -> Rgba {
        let edge = |at: f32, most: usize| (at * self.sharp).clamp(0.0, most as f32) as usize;
        let (left, right) = (edge(x, self.width), edge(x + w, self.width));
        let mut counts: HashMap<Rgba, usize> = HashMap::new();
        for row in edge(y, self.height)..edge(y + h, self.height) {
            let row = &self.rgba[row * self.width * 4..][left * 4..right * 4];
            for pixel in row.as_chunks::<4>().0 {
                *counts.entry(*pixel).or_default() += 1;
            }
        }
        // The same one each time, whatever order they are counted in.
        let most = counts.into_iter().max_by_key(|&(pixel, n)| (n, pixel));
        most.map_or([255; 4], |(pixel, _)| pixel)
    }
}

/// One line of a block of text.
pub(super) struct Line<'a> {
    pub runs: Vec<&'a Run>,
    /// How many empty lines follow it.
    pub empty: usize,
    /// The design ends it here, and it was not only full.
    pub ends: bool,
}

impl Line<'_> {
    fn middle(&self) -> f32 {
        let largest = self.runs.iter().max_by(|a, b| a.size.total_cmp(&b.size));
        largest.map_or(0.0, |run| run.area[1] + run.area[3] / 2.0)
    }

    /// Where it starts and how wide it is.
    pub fn extent(&self) -> (f32, f32) {
        let start = self.runs.iter().map(|run| run.area[0]).fold(f32::MAX, f32::min);
        let ends = self.runs.iter().map(|run| run.area[0] + run.area[2]);
        (start, ends.fold(f32::MIN, f32::max) - start)
    }
}

/// The runs of a block, line by line.
pub(super) fn lines(runs: &[Run]) -> Vec<Line<'_>> {
    let each = runs.chunk_by(|a, b| a.row.line == b.row.line);
    let mut lines: Vec<Line> =
        each.map(|on| Line { runs: on.iter().collect(), empty: 0, ends: true }).collect();
    for at in 1..lines.len() {
        let (row, last) = (lines[at].runs[0].row, lines[at - 1].runs[0].row);
        // A line that is hidden takes its place all the same.
        let hidden = row.line - last.line - 1;
        lines[at - 1].empty = row.breaks.saturating_sub(1) + hidden;
        lines[at - 1].ends = row.breaks > 0 || hidden > 0;
    }
    lines
}

/// How far lines are apart, counting the empty ones, when there are several.
pub(super) fn pitch(lines: &[Line]) -> Option<f32> {
    let [first, .., last] = lines else { return None };
    let rows = lines.len() - 1 + lines.iter().map(|line| line.empty).sum::<usize>();
    Some((last.middle() - first.middle()) / rows as f32)
}

/// The top and height of the lines themselves, in a block that may be higher than they need.
pub(super) fn upright(lines: &[Line], (top, height): (f32, f32)) -> (f32, f32) {
    let [first, .., last] = lines else {
        let Some(line) = lines.first() else { return (top, height) };
        let runs = line.runs.iter().map(|run| (run.area[1], run.area[1] + run.area[3]));
        let (above, below) =
            runs.fold((f32::MAX, f32::MIN), |(t, b), (from, to)| (t.min(from), b.max(to)));
        return if height > below - above + 1.0 { (above, below - above) } else { (top, height) };
    };
    let rows = 1 + lines[..lines.len() - 1].iter().map(|line| line.empty + 1).sum::<usize>();
    let high = pitch(lines).unwrap_or_default() * rows as f32;
    if height <= high + 1.0 {
        return (top, height);
    }
    ((first.middle() + last.middle() - high) / 2.0, high)
}

/// Whether there is room between two runs of a line that no space of theirs accounts for, as around the sign between
/// the parts of a breadcrumb. In a text that goes on, they would run into each other.
pub(super) fn is_apart(before: &Run, next: &Run) -> bool {
    let (one, other) = (before.text.as_str(), next.text.as_str());
    // Signs stand on another side of words that run from right to left than they are read on.
    if one.chars().chain(other.chars()).any(is_leftward) {
        return false;
    }
    let holds = |text: &str| !text.chars().any(char::is_alphanumeric);
    // Between words it can be the padding of some that are marked, as code is.
    let least = if holds(one) || holds(other) { 0.15 } else { 0.5 };
    let room = next.area[0] - before.area[0] - before.area[2] - before.spacing.abs();
    room > next.size * least
        && !one.ends_with(|c: char| c.is_whitespace() || "([{\"'“‘«".contains(c))
        && !other.starts_with(|c: char| c.is_whitespace() || ".,;:!?)]}%\"'”’»…".contains(c))
}

/// The words a line starts with. Spaces that the design keeps, as code has them, become ones that a
/// slide keeps too.
pub(super) fn indented(text: &str) -> String {
    let words = text.trim_start();
    let before = &text[..text.len() - words.len()];
    // One space is only what was between two words.
    if before.len() < 2 && before != "\t" {
        return words.into();
    }
    let wide: usize = before.chars().map(|c| if c == '\t' { 4 } else { 1 }).sum();
    "\u{a0}".repeat(wide) + words
}

/// About how wide the first word of a line is.
fn first_word(next: &[&Run]) -> f32 {
    let first = next[0];
    let letters = first.text.chars().count().max(1) as f32;
    let word = first.text.trim_start().split(char::is_whitespace).next().unwrap_or_default();
    first.area[2] / letters * word.chars().count() as f32
}

/// Whether a line that ends in `text` goes on in the next with no space between them, as at a hyphen.
pub(super) fn hyphened(text: &str) -> bool {
    let mut back = text.chars().rev();
    matches!(back.next(), Some('-' | '\u{2010}' | '\u{2013}' | '\u{2014}'))
        && back.next().is_some_and(|before| !before.is_whitespace())
}

fn covers(area: Area, (width, height): (f64, f64)) -> bool {
    let [x, y, w, h] = area.map(f64::from);
    x < 0.5 && y < 0.5 && x + w > width - 0.5 && y + h > height - 0.5
}

pub(super) fn alike(a: Area, b: Area) -> bool {
    a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1.0)
}

/// Where a part of a slide comes from.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum From {
    Text,
    Shape,
    /// A shape whose shadow is in the picture under it already.
    Shadowless,
    /// A piece of a picture of the artboard: of all of it, or of what is named.
    Picture(Only),
}

fn alone(part: &Part, size: (f64, f64)) -> From {
    let look = match &part.is {
        Is::Text { .. } if part.turned => return From::Picture(Only::All),
        Is::Text { .. } => return From::Text,
        Is::Picture => return From::Picture(Only::Images),
        Is::Box(look) => look,
    };
    // What the edge of the slide cuts off is not seen when it is shown.
    let [x, y, w, h] = part.area;
    let (l, t) = (x.max(0.0), y.max(0.0));
    let (r, b) = ((x + w).min(size.0 as f32), (y + h).min(size.1 as f32));
    let whole = part.shown == part.area || alike(part.shown, [l, t, r - l, b - t]);
    let odd = look.more
        || part.turned
        || !(whole || is_plain(look))
        || (look.sides.is_some() && look.radius > 0.0)
        // It would be the shadow of the line around it.
        || (look.shadow.is_some() && look.fill[3] < 255 && look.gradient.is_none());
    if odd { From::Picture(Only::Wordless) } else { From::Shape }
}

fn meet([x, y, w, h]: Area, [left, top, wide, high]: Area) -> bool {
    x < left + wide && left < x + w && y < top + high && top < y + h
}

/// Whether what is under a part shows through it.
fn sheer(part: &Part) -> bool {
    let clear = |rgba: Rgba| (1..255).contains(&rgba[3]);
    match &part.is {
        Is::Picture => part.opacity < 1.0,
        Is::Text { .. } => false,
        Is::Box(look) => {
            let sides = look.sides.iter().flatten().flatten().chain(&look.border);
            let stops = look.gradient.iter().flat_map(|gradient| &gradient.stops);
            clear(look.fill)
                || sides.map(|(_, rgba)| *rgba).any(clear)
                || stops.map(|(_, rgba)| *rgba).any(clear)
        }
    }
}

/// A colour with another one over it.
pub(super) fn over([r, g, b, a]: Rgba, back: Rgba) -> Rgba {
    let mix = |top: u8, under: u8| {
        let (top, under, a) = (u32::from(top), u32::from(under), u32::from(a));
        ((top * a + under * (255 - a) + 127) / 255) as u8
    };
    [mix(r, back[0]), mix(g, back[1]), mix(b, back[2]), 255]
}

/// The area a part is cut from, with the shadows and outline around it.
fn around(part: &Part) -> Area {
    reached(part, part.shown)
}

/// `area` of a part with the shadows and outline around it.
pub(super) fn reached(part: &Part, [x, y, w, h]: Area) -> Area {
    let far = if let Is::Box(look) = &part.is { look.reach } else { 0.0 };
    [x - far, y - far, w + 2.0 * far, h + 2.0 * far]
}

/// Whether nothing under a box shows through it.
fn solid(part: &Part) -> bool {
    let Is::Box(look) = &part.is else { return false };
    let full = |gradient: &Gradient| gradient.stops.iter().all(|(_, rgba)| rgba[3] == 255);
    !part.turned && (look.fill[3] == 255 || look.gradient.as_ref().is_some_and(full))
}

/// What two areas have in common.
fn common([x, y, w, h]: Area, [left, top, wide, high]: Area) -> Area {
    let (l, t) = (x.max(left), y.max(top));
    [l, t, (x + w).min(left + wide) - l, (y + h).min(top + high) - t]
}

/// The parts of a slide in the order they go on it, and where each comes from. `odd` says which boxes a
/// slide has no shape for, besides those that none has, and `shows` whether words are to be seen in the
/// artboard.
pub(super) fn arrange(
    parts: &[Part],
    size: (f64, f64),
    odd: impl Fn(&Part) -> bool,
    mut shows: impl FnMut(&Part) -> Result<bool, String>,
) -> Result<Vec<(Part, From)>, String> {
    let piece = From::Picture(Only::Wordless);
    let mut found: Vec<(Part, From)> = Vec::new();
    for part in parts {
        let mut from = alone(part, size);
        if from == From::Shape && odd(part) {
            from = piece;
        }
        let under: Vec<_> =
            found.iter().filter(|(under, _)| meet(under.shown, part.shown)).collect();
        // The drawing with images alone would show the one under it around this one.
        let images = matches!(part.is, Is::Picture)
            && under.iter().any(|(under, _)| matches!(under.is, Is::Picture));
        // A piece without words shows all that lies on it already, so what lets it through would come
        // out too strong when it is added.
        let twice = sheer(part) && under.iter().any(|(_, from)| *from == piece);
        let shadow = matches!(&part.is, Is::Box(look) if look.shadow.is_some());
        // Its shadow only shows in a piece when nothing else lies between them.
        let on = under.iter().rfind(|(_, from)| *from != From::Text);
        if images || twice {
            from = piece;
        } else if from == From::Shape
            && shadow
            && on.is_some_and(|(under, from)| *from == piece && within(part.shown, under.shown))
        {
            from = From::Shadowless;
        }
        let mut raised = Vec::new();
        if let (true, Is::Box(look)) = (from == piece, &part.is) {
            // The piece would hide the words under it, so those that show go on top of it, in the
            // colour that they have through this box.
            let area = around(part);
            let mut kept = Vec::new();
            let boxes: Vec<(usize, Area)> = found
                .iter()
                .enumerate()
                .filter(|(_, (one, _))| solid(one))
                .map(|(at, (one, _))| (at, one.shown))
                .collect();
            for (at, (mut one, from)) in found.into_iter().enumerate() {
                let seen = common(one.shown, area);
                let hidden = (solid(part) && within(one.shown, part.shown))
                    || boxes.iter().any(|(over, shown)| *over > at && within(seen, *shown));
                if from != From::Text || !meet(one.shown, area) || hidden || !shows(&one)? {
                    kept.push((one, from));
                    continue;
                }
                if let (Is::Text { runs, .. }, true) = (&mut one.is, look.fill[3] < 255) {
                    for run in runs {
                        let [r, g, b, _] = over(look.fill, run.colour);
                        run.colour = [r, g, b, run.colour[3]];
                    }
                }
                raised.push((one, from));
            }
            found = kept;
        }
        let mut top = part.clone();
        let covers = solid(part) && raised.iter().any(|(one, _)| meet(one.shown, part.shown));
        found.push((part.clone(), from));
        found.append(&mut raised);
        if let (true, Is::Box(look)) = (covers, &mut top.is) {
            // They show in its shadow, and not on the box itself.
            look.reach = 0.0;
            found.push((top, from));
        }
    }
    Ok(found)
}

/// Whether all of an area is in another one.
pub(super) fn within([x, y, w, h]: Area, [left, top, wide, high]: Area) -> bool {
    let near = 1.0;
    x > left - near && y > top - near && x + w < left + wide + near && y + h < top + high + near
}

/// Which element of an artboard's code is in which, by id, and what each is called.
#[derive(Default)]
pub(super) struct Nesting(HashMap<String, String>, HashMap<String, Called>);

/// What people call an element, and what a picture of it says to somebody who cannot see it.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Called {
    pub name: String,
    /// None for what only decorates, such as an icon beside its word.
    pub alt: Option<String>,
    /// Whether its code gives it those words, or says that there are none.
    given: bool,
    /// Whether it is the heading of the first level, which is what the artboard is about.
    first: bool,
}

impl Called {
    /// `title` is that of a drawing, which stands in it.
    fn of(e: &canvas_tsx::Element, title: Option<&str>) -> Self {
        let given = |prop: &str| match e.props.get(prop) {
            Some(Setting::Value(Value::String(said))) => Some(said.trim()),
            _ => None,
        };
        let own = given("data-name").filter(|name| !name.is_empty());
        let name = own.map_or_else(|| in_words(&e.name), String::from);
        let hidden = matches!(e.props.get("aria-hidden"), Some(Setting::Value(v)) if v == true || v == "true");
        let said = ["alt", "aria-label", "title", "label"].into_iter().find_map(given);
        let said = said.or(title);
        // An icon of a kit is hidden as long as it has no label.
        let given = hidden || said.is_some() || e.name.ends_with("Icon");
        let alt = said.filter(|said| !hidden && !said.is_empty()).map(String::from);
        let level = match e.props.get("level") {
            Some(Setting::Value(v)) => v.as_f64().or_else(|| v.as_str()?.parse().ok()),
            _ => None,
        };
        let first = e.name == "h1" || (e.name.ends_with("Heading") && level == Some(1.0));
        Self { name, alt, given, first }
    }
}

/// `SidebarHeader` as `Sidebar header`, and a tag as what it makes.
fn in_words(name: &str) -> String {
    let tag = match name {
        "a" => "Link",
        "img" => "Image",
        "svg" | "canvas" => "Drawing",
        "p" | "span" | "b" | "strong" | "em" | "i" | "small" => "Text",
        "hr" => "Line",
        "ul" | "ol" => "List",
        "li" => "List item",
        "nav" => "Navigation",
        "div" => "Box",
        "td" | "th" => "Table cell",
        "tr" => "Table row",
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "Heading",
        _ => "",
    };
    if !tag.is_empty() {
        return tag.into();
    }
    let mut words = String::new();
    for letter in name.chars() {
        if letter.is_uppercase() && words.ends_with(|c: char| c.is_lowercase() || c.is_numeric()) {
            words.push(' ');
        }
        match letter {
            '.' | '_' | '-' => words.push(' '),
            _ if words.is_empty() => words.extend(letter.to_uppercase()),
            _ => words.extend(letter.to_lowercase()),
        }
    }
    words
}

impl Nesting {
    pub fn of(id: &str, source: &str) -> Self {
        let found = crate::code::outline(id, source).unwrap_or_default();
        let title = |id: &str| {
            let mut inside = found.iter().filter(|e| e.parent.as_deref() == Some(id));
            inside.find(|e| e.name == "title")?.texts.first().map(|text| text.trim())
        };
        let called = found.iter().map(|e| (e.id.clone(), Called::of(e, title(&e.id)))).collect();
        Self(found.into_iter().filter_map(|e| Some((e.id, e.parent?))).collect(), called)
    }

    /// What the element of a part is called, and what a picture of the part says. Words that are drawn, such as
    /// turned ones, are said, and an image of which nothing is known is said to be what it is.
    pub fn called(&self, part: &Part) -> Called {
        let known = part.element.as_deref().and_then(|id| self.1.get(id.split('~').next()?));
        let mut called = known.cloned().unwrap_or_else(|| Called {
            name: "Shape".into(),
            alt: None,
            given: true,
            first: false,
        });
        match &part.is {
            Is::Text { runs, .. } => {
                let words = runs.iter().map(|run| run.text.trim()).collect::<Vec<_>>().join(" ");
                called.alt = Some(words);
            }
            Is::Picture if !called.given => called.alt = Some(called.name.clone()),
            _ => {}
        }
        called
    }

    /// An element and all that it is in, from the inside out.
    fn path<'a>(&'a self, id: &'a str) -> impl Iterator<Item = &'a str> {
        std::iter::successors(Some(id), |id| self.0.get(*id).map(String::as_str))
    }

    fn holds(&self, outer: &str, inner: &str) -> bool {
        self.path(inner).any(|id| id == outer)
    }

    /// Whether a part belongs to what has the link. Nothing says what is in what across components,
    /// so there the place has to do.
    pub fn has(&self, link: &Link, part: &Part) -> bool {
        let (Some(from), Some(own)) = (&link.element, &part.element) else {
            return link.element.is_none() && within(part.shown, link.area);
        };
        let one = self.path(from).last() == self.path(own).last();
        within(part.shown, link.area) && (!one || self.holds(from, own))
    }

    /// Whether one link is on something inside what has the other.
    pub fn is_inside(&self, inner: &Link, outer: &Link) -> bool {
        let (Some(inner_id), Some(outer_id)) = (&inner.element, &outer.element) else {
            return false;
        };
        inner_id != outer_id && self.holds(outer_id, inner_id) && within(inner.area, outer.area)
    }

    /// Whether a part belongs to something around what has the link, and lies over some of it.
    pub fn is_around(&self, link: &Link, part: &Part) -> bool {
        let meets = meet(part.shown, link.area);
        let Some(from) = &link.element else { return false };
        meets && part.element.as_ref().is_none_or(|own| own != from && self.holds(own, from))
    }
}

/// Whether a box still looks the same when some of it is cut off along a straight line.
pub(super) fn is_plain(look: &Look) -> bool {
    look.border.is_none() && look.radius == 0.0 && look.gradient.is_none() && look.shadow.is_none()
}

/// Whether a slide needs a picture of what `only` names.
pub(super) fn needs(picture: &Picture, size: (f64, f64), only: Only) -> bool {
    // Which words are raised changes nothing about the pictures.
    let found = arrange(&picture.parts, size, |_| false, |_| Ok(false)).unwrap_or_default();
    found.iter().any(|(_, from)| *from == From::Picture(only))
}

/// The pictures on one slide, cut from the drawings of its artboard.
pub(super) struct Cuts<'a> {
    slide: &'a Slide<'a>,
    kept: HashMap<Only, Pixels>,
}

impl<'a> Cuts<'a> {
    pub fn new(slide: &'a Slide<'a>) -> Self {
        Self { slide, kept: HashMap::new() }
    }

    fn pixels(&mut self, only: Only) -> Result<&Pixels, String> {
        Ok(match self.kept.entry(only) {
            Entry::Occupied(there) => there.into_mut(),
            Entry::Vacant(free) => {
                let drawn = match only {
                    Only::All => Some(self.slide.picture),
                    Only::Wordless => self.slide.wordless,
                    Only::Images => self.slide.images,
                };
                let drawn = drawn.ok_or("A picture is missing.")?;
                free.insert(Pixels::read(&drawn.png, self.slide.size)?)
            }
        })
    }

    /// The colour that most of `area` has in the artboard: behind words, what they stand on.
    pub fn behind(&mut self, area: Area) -> Result<Rgba, String> {
        Ok(self.pixels(Only::All)?.most(area))
    }

    /// Whether words show in the artboard. Nothing changes without them when something covers them.
    pub fn shows(&mut self, words: &Part) -> Result<bool, String> {
        let with = self.pixels(Only::All)?.cut(words.shown);
        let without = self.pixels(Only::Wordless)?.cut(words.shown);
        Ok(with != without)
    }

    /// What `part` looks like in the drawing of `only`: a name that says what is in it, the PNG and
    /// where it lies. Nothing when there is nothing to see.
    pub fn cut(
        &mut self,
        only: Only,
        part: &Part,
    ) -> Result<Option<(String, Vec<u8>, Area)>, String> {
        Ok(self.pixels(only)?.cut(around(part)).map(|(bytes, area)| {
            let hash = Sha256::digest(&bytes)[..8].iter().fold(String::new(), |mut all, byte| {
                let _ = write!(all, "{byte:02x}");
                all
            });
            (format!("{hash}.png"), bytes, area)
        }))
    }
}

/// Whether text runs from right to left. In a line that has such words, what is read first is then on the
/// right of what is read last. One that has only a word goes by its letters.
pub(super) fn leftward(runs: &[Run]) -> bool {
    let shown = |run: &&Run| !run.text.trim().is_empty();
    let line = lines(runs).into_iter().find(|line| {
        line.runs.iter().copied().filter(shown).count() > 1
            && line.runs.iter().any(|run| run.text.chars().any(is_leftward))
    });
    if let Some(line) = line {
        let mut shown = line.runs.iter().copied().filter(shown);
        if let (Some(first), Some(last)) = (shown.next(), shown.next_back()) {
            return first.area[0] > last.area[0];
        }
    }
    let first = runs.iter().flat_map(|run| run.text.chars()).find(|c| c.is_alphabetic());
    first.is_some_and(is_leftward)
}

/// Whether a letter is of a script that is read from right to left. Its digits are read as others are.
pub(super) fn is_leftward(c: char) -> bool {
    !matches!(c, '\u{660}'..='\u{669}' | '\u{6f0}'..='\u{6f9}')
        && matches!(c, '\u{590}'..='\u{8ff}' | '\u{fb1d}'..='\u{fdff}' | '\u{fe70}'..='\u{fefe}'
            | '\u{10800}'..='\u{10fff}' | '\u{1e800}'..='\u{1efff}')
}

/// Which of `parts` says what the slide is about: the heading of the first level, or else the largest words. A
/// figure can be larger than any words, and is the title only of a slide that has nothing else.
pub(super) fn title(parts: &[(Part, From)], nesting: &Nesting) -> Option<usize> {
    let rank = |part: &Part| match &part.is {
        Is::Text { .. } if nesting.called(part).first => 2,
        Is::Text { runs, .. } if runs.iter().any(|r| r.text.contains(char::is_alphabetic)) => 1,
        _ => 0,
    };
    let size = |part: &Part| match &part.is {
        Is::Text { runs, .. } if !part.turned => {
            let seen = runs.iter().filter(|run| run.colour[3] > 0);
            seen.map(|run| run.size).fold(0.0, f32::max)
        }
        _ => 0.0,
    };
    let mut best: Option<(usize, (i32, f32))> = None;
    for (at, (part, _)) in parts.iter().enumerate() {
        let one = (rank(part), size(part));
        if one.1 > 0.0 && best.is_none_or(|(_, most)| one > most) {
            best = Some((at, one));
        }
    }
    best.map(|(at, _)| at)
}

/// Whether a box is all that lies behind the rest: one colour from edge to edge.
pub(super) fn is_back(part: &Part, look: &Look, size: (f64, f64)) -> bool {
    is_plain(look) && look.sides.is_none() && look.fill[3] == 255 && covers(part.shown, size)
}

/// The lines along the sides of a box, as far as they show.
pub(super) fn edges(part: &Part, look: &Look) -> Vec<(Area, Rgba)> {
    let [x, y, w, h] = part.shown;
    let [left, top, wide, high] = part.area;
    let mut found = Vec::new();
    for (at, side) in look.sides.iter().flatten().enumerate() {
        let Some((width, rgba)) = *side else { continue };
        let [sx, sy, sw, sh] = match at {
            0 => [left, top, wide, width],
            1 => [left + wide - width, top, width, high],
            2 => [left, top + high - width, wide, width],
            _ => [left, top, width, high],
        };
        let (l, t) = (sx.max(x), sy.max(y));
        let (r, b) = ((sx + sw).min(x + w), (sy + sh).min(y + h));
        if r > l && b > t {
            found.push(([l, t, r - l, b - t], rgba));
        }
    }
    found
}

/// How much wider a text box is than its lines, since the letters may come out wider there. Not so
/// much that the first word of a line fits on the one before, so it is less than nothing when the design
/// breaks its lines early to have them of one length.
pub(super) fn spare(lines: &[Line], width: f32) -> f32 {
    let room = lines.windows(2).filter(|two| !two[0].ends);
    let room = room.map(|two| two[0].extent().1 + first_word(&two[1].runs) * 0.9 - width);
    let widest = lines.iter().map(|line| line.extent().1).fold(0.0, f32::max);
    room.fold((width * 0.02).min(12.0), f32::min).max(widest - width + 0.5)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_element_has_a_name_and_a_picture_its_words() {
        let source = "export default () => <main><SidebarIcon /><img src={a} alt=\"Two boats\" /><img src={b} alt=\"\" /><img src={c} />
            <LineChart data-name=\"Visits\" /><svg aria-label=\"A star\" /><svg aria-hidden=\"true\" aria-label=\"No\" /><Icon label=\"Saved\" /></main>;";
        let found = crate::code::outline("a", source).unwrap();
        let called: Vec<_> = found.iter().skip(1).map(|e| Called::of(e, None)).collect();
        let called: Vec<_> = called.iter().map(|c| (c.name.as_str(), c.alt.as_deref())).collect();
        assert_eq!(
            called,
            [
                ("Sidebar icon", None),
                ("Image", Some("Two boats")),
                ("Image", None),
                ("Image", None),
                ("Visits", None),
                ("Drawing", Some("A star")),
                ("Drawing", None),
                ("Icon", Some("Saved")),
            ]
        );
    }
}
