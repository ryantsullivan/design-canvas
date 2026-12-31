//! Boards: `board.jsonl`, a free-form whiteboard with one item on each line. The first line is the
//! board itself and the rest are its items by id, so a diff shows the items that changed and nothing
//! else.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::manifest::{default_kit, short, short_some, whole_some};
use crate::{Author, EditMode, Extra, ID_RULE, ReadError, SIDE, is_plain_id, read_day};

/// The newest `board.jsonl` version this code reads and writes.
pub const BOARD_VERSION: u32 = 1;

/// The most items a board is made for. It opens with more, and says so.
pub const MAX_ITEMS: usize = 3000;

/// The colour names an item can have. Each theme draws them in its own shades.
pub const COLORS: [&str; 10] =
    ["yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "grey", "white"];

/// The sizes that the words of an item can have.
pub const FONT_SIZES: std::ops::RangeInclusive<f64> = 8.0..=512.0;

/// A whole board.
#[derive(Clone, Debug, PartialEq)]
pub struct Board {
    pub head: BoardHead,
    pub items: BTreeMap<String, Item>,
}

/// The first line of the file: the board itself.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardHead {
    /// Always `board`, which tells this line from an item.
    #[serde(rename = "type")]
    pub kind: BoardTag,
    pub version: u32,
    pub title: String,
    /// The id of the kit whose colours and type it is drawn with.
    #[serde(default = "default_kit")]
    pub kit: String,
    /// How Claude's changes land.
    #[serde(default)]
    pub mode: EditMode,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BoardTag {
    #[default]
    Board,
}

/// Some of the words of an item, and which of the places they are in.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct BoldWords {
    pub words: String,
    /// From 1, which is also the usual.
    #[serde(default = "first", skip_serializing_if = "is_first")]
    pub nth: u32,
}

fn first() -> u32 {
    1
}

fn is_first(nth: &u32) -> bool {
    *nth == 1
}

impl BoldWords {
    /// Where they are in `text`, without the spaces at their ends.
    fn place_in(&self, text: &str) -> Option<Range<usize>> {
        let step = self.words.chars().next()?.len_utf8();
        let mut at = text.find(&self.words)?;
        for _ in 1..self.nth {
            at += step + text[at + step..].find(&self.words)?;
        }
        let words = self.words.trim_start();
        let start = at + self.words.len() - words.len();
        (!words.is_empty()).then(|| start..start + words.trim_end().len())
    }
}

/// One thing on a board. Which fields it uses depends on its type, and the others are left out.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: ItemKind,
    /// The top left corner, in CSS pixels. Everything but an arrow has a place and a size.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub y: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub height: Option<f64>,
    /// The words in it, the title of a section or the label of an arrow.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub text: String,
    /// One of [`COLORS`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// For a note, a shape or a text: how large its words are, in CSS pixels. When missing, those of a
    /// note are as large as it has room for, and the others are 16.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub font_size: Option<f64>,
    /// For the same: whether its words are bold.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bold: bool,
    /// When not all of them are: those that are bold.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bold_words: Vec<BoldWords>,
    /// For a shape: its outline.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<Shape>,
    /// For an arrow: where it starts and ends.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<End>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<End>,
    #[serde(default, skip_serializing_if = "Route::is_default")]
    pub route: Route,
    #[serde(default, skip_serializing_if = "Heads::is_default")]
    pub heads: Heads,
    /// For an arrow: drawn dashed.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub dashed: bool,
    /// For an image or a video: its file, `assets/<name>` in the board's folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub src: Option<String>,
    /// For an image or a video: what it shows, in words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
    /// For a stroke: its points, measured from its top left corner.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub points: Vec<Dot>,
    /// For a sticker: which one, such as `thumbs-up`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sticker: Option<String>,
    /// Who does it, on a plan.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    /// When it starts or is due, as `YYYY-MM-DD`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    /// When it ends, for one that takes more than a day.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until: Option<String>,
    /// Items with a higher one are drawn over the others of their layer. 0 when missing. Never
    /// rounded, since one between two others can be any fraction.
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "whole_some")]
    pub z: Option<f64>,
    /// Items with the same one are picked and moved together on the page.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Whether a person locked it, so that nothing changes it until they unlock it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// `claude` on an item that Claude made and nobody has rewritten since.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
    #[serde(flatten)]
    pub extra: Extra,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ItemKind {
    /// A sticky note.
    #[default]
    Note,
    Shape,
    Text,
    Arrow,
    /// A titled area. What lies in it belongs to it, see [`Board::sections`].
    Section,
    Image,
    Video,
    /// Freehand drawing.
    Stroke,
    /// A small reaction.
    Sticker,
    /// A type from a newer version, kept as it is.
    #[serde(untagged)]
    Other(String),
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Shape {
    #[default]
    Rectangle,
    /// With round corners.
    Rounded,
    Ellipse,
    Diamond,
    Triangle,
    Parallelogram,
    Hexagon,
    /// A store of data.
    Cylinder,
    #[serde(untagged)]
    Other(String),
}

/// One end of an arrow: on an item, which it then follows, or at a place on the board.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct End {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item: Option<String>,
    /// The side of the item it stays on. The nearest one when missing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side: Option<ItemSide>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none", serialize_with = "short_some")]
    pub y: Option<f64>,
    #[serde(flatten)]
    pub extra: Extra,
}

impl End {
    pub fn on(item: &str) -> Self {
        Self { item: Some(item.into()), ..Self::default() }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ItemSide {
    Top,
    Right,
    Bottom,
    Left,
    #[serde(untagged)]
    Other(String),
}

/// How an arrow runs between its ends.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Route {
    /// In right angles, around the items in its way.
    #[default]
    Elbow,
    Straight,
    Curved,
    #[serde(untagged)]
    Other(String),
}

impl Route {
    fn is_default(&self) -> bool {
        *self == Self::default()
    }
}

/// Which ends of an arrow have a head.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Heads {
    #[default]
    End,
    Both,
    None,
    #[serde(untagged)]
    Other(String),
}

impl Heads {
    fn is_default(&self) -> bool {
        *self == Self::default()
    }
}

/// One point of a stroke, written as `[x, y]`.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Dot(
    #[serde(serialize_with = "short")] pub f64,
    #[serde(serialize_with = "short")] pub f64,
);

/// An area of a board.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    #[serde(serialize_with = "short")]
    pub x: f64,
    #[serde(serialize_with = "short")]
    pub y: f64,
    #[serde(serialize_with = "short")]
    pub width: f64,
    #[serde(serialize_with = "short")]
    pub height: f64,
}

impl Rect {
    pub fn new(x: f64, y: f64, width: f64, height: f64) -> Self {
        Self { x, y, width, height }
    }

    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    pub fn center(&self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }

    pub fn has(&self, (x, y): (f64, f64)) -> bool {
        (self.x..=self.right()).contains(&x) && (self.y..=self.bottom()).contains(&y)
    }

    /// Whether `other` lies wholly in this one.
    pub fn holds(&self, other: &Rect) -> bool {
        self.has((other.x, other.y)) && self.has((other.right(), other.bottom()))
    }

    /// Whether the two share more than an edge.
    pub fn meets(&self, other: &Rect) -> bool {
        self.x < other.right()
            && other.x < self.right()
            && self.y < other.bottom()
            && other.y < self.bottom()
    }

    /// The smallest area with both in it.
    pub fn with(&self, other: &Rect) -> Rect {
        let (x, y) = (self.x.min(other.x), self.y.min(other.y));
        let (right, bottom) = (self.right().max(other.right()), self.bottom().max(other.bottom()));
        Rect::new(x, y, right - x, bottom - y)
    }

    /// This area with `by` more on each side.
    pub fn grown(&self, by: f64) -> Rect {
        Rect::new(self.x - by, self.y - by, self.width + 2.0 * by, self.height + 2.0 * by)
    }

    pub fn around(all: impl IntoIterator<Item = Rect>) -> Option<Rect> {
        all.into_iter().reduce(|a, b| a.with(&b))
    }
}

impl ItemKind {
    /// The size of a new one when nobody says.
    pub fn size(&self) -> (f64, f64) {
        match self {
            Self::Note => (200.0, 200.0),
            Self::Shape | Self::Other(_) => (200.0, 100.0),
            Self::Text => (320.0, 40.0),
            Self::Section => (720.0, 480.0),
            Self::Image | Self::Video => (400.0, 300.0),
            Self::Stroke => (100.0, 100.0),
            Self::Sticker => (56.0, 56.0),
            Self::Arrow => (0.0, 0.0),
        }
    }

    pub fn name(&self) -> &str {
        match self {
            Self::Note => "note",
            Self::Shape => "shape",
            Self::Text => "text",
            Self::Arrow => "arrow",
            Self::Section => "section",
            Self::Image => "image",
            Self::Video => "video",
            Self::Stroke => "stroke",
            Self::Sticker => "sticker",
            Self::Other(name) => name,
        }
    }
}

impl Item {
    pub fn new(id: &str, kind: ItemKind) -> Self {
        Self { id: id.into(), kind, ..Self::default() }
    }

    /// Where it is. An arrow has no place of its own.
    pub fn rect(&self) -> Option<Rect> {
        if self.kind == ItemKind::Arrow {
            return None;
        }
        let (width, height) = self.kind.size();
        Some(Rect::new(
            self.x.unwrap_or(0.0),
            self.y.unwrap_or(0.0),
            self.width.unwrap_or(width),
            self.height.unwrap_or(height),
        ))
    }

    pub fn set_rect(&mut self, to: Rect) {
        (self.x, self.y) = (Some(to.x), Some(to.y));
        (self.width, self.height) = (Some(to.width), Some(to.height));
    }

    pub fn is_arrow(&self) -> bool {
        self.kind == ItemKind::Arrow
    }

    pub fn is_section(&self) -> bool {
        self.kind == ItemKind::Section
    }

    /// The size its words are set to, when it has one.
    pub fn words_size(&self) -> Option<f64> {
        let words = matches!(self.kind, ItemKind::Note | ItemKind::Shape | ItemKind::Text);
        self.font_size.filter(|size| words && FONT_SIZES.contains(size))
    }

    /// Whether its words are bold.
    pub fn is_bold(&self) -> bool {
        self.bold && matches!(self.kind, ItemKind::Note | ItemKind::Shape | ItemKind::Text)
    }

    /// The letters that are bold in one that is not bold as a whole, in order, as bytes of its words.
    /// Those with only spaces between them are one. `canvas/src/board/bolds.ts` finds the same.
    pub fn bold_in(&self) -> Vec<Range<usize>> {
        if self.bold || !matches!(self.kind, ItemKind::Note | ItemKind::Shape | ItemKind::Text) {
            return Vec::new();
        }
        let text = self.text.as_str();
        let mut found: Vec<_> =
            self.bold_words.iter().filter_map(|one| one.place_in(text)).collect();
        found.sort_by_key(|range| range.start);
        let mut out: Vec<Range<usize>> = Vec::new();
        for range in found {
            match out.last_mut() {
                Some(last)
                    if range.start <= last.end || text[last.end..range.start].trim().is_empty() =>
                {
                    last.end = last.end.max(range.end);
                }
                _ => out.push(range),
            }
        }
        out
    }

    /// Whether it can have this size. A level stroke has no height, and an upright one no width.
    pub fn fits(&self, width: f64, height: f64) -> bool {
        let least = if self.kind == ItemKind::Stroke { 0.0 } else { *SIDE.start() };
        [width, height].iter().all(|side| (least..=*SIDE.end()).contains(side))
    }

    /// Whether two arrows are between the same two items, whichever way each goes.
    pub fn is_twin(&self, other: &Item) -> bool {
        let ends = |one: &Item| {
            let [from, to] = [&one.from, &one.to].map(|end| end.as_ref()?.item.clone());
            from.zip(to).filter(|_| one.is_arrow())
        };
        let (Some((from, to)), Some((s, t))) = (ends(self), ends(other)) else { return false };
        self.id != other.id && ((from == s && to == t) || (from == t && to == s))
    }

    /// The items an arrow is bound to.
    pub fn bound(&self) -> impl Iterator<Item = &String> {
        let ends = [&self.from, &self.to].into_iter().flatten().filter(|_| self.is_arrow());
        ends.filter_map(|end| end.item.as_ref())
    }

    /// Write out the place and size of one that came without, as one written by hand may.
    fn settle(&mut self) {
        if let Some(rect) = self.rect().filter(|_| !matches!(self.kind, ItemKind::Other(_))) {
            self.set_rect(rect);
        }
    }
}

impl Board {
    pub fn new(title: &str) -> Self {
        let head = BoardHead {
            kind: BoardTag::Board,
            version: BOARD_VERSION,
            title: title.into(),
            kit: default_kit(),
            mode: EditMode::default(),
            extra: Extra::new(),
        };
        Self { head, items: BTreeMap::new() }
    }

    /// Read `board.jsonl`. The lines can come in any order, as a merge or a hand edit may leave them.
    pub fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        let text = std::str::from_utf8(bytes)
            .map_err(|_| ReadError::Invalid("it is not UTF-8 text".into()))?;
        let invalid = |n: usize, e: serde_json::Error| {
            // The place in the message is within the line, so only its reason is of use.
            let why = e.to_string();
            let why = why.split(" at line ").next().unwrap_or_default();
            ReadError::Invalid(format!("line {}: {why}", n + 1))
        };
        let lines = text.lines().enumerate().filter(|(_, line)| !line.trim().is_empty());
        let lines = lines.map(|(n, line)| {
            serde_json::from_str::<Value>(line).map(|value| (n, value)).map_err(|e| invalid(n, e))
        });
        let is_head = |(_, value): &(usize, Value)| value["type"] == "board";
        let (heads, rest): (Vec<_>, Vec<_>) =
            lines.collect::<Result<Vec<_>, _>>()?.into_iter().partition(is_head);
        // Before the items, since a newer version may have others.
        let newer = heads.iter().filter_map(|(_, head)| head["version"].as_u64());
        if let Some(found) = newer.max().filter(|v| *v > u64::from(BOARD_VERSION)) {
            return Err(ReadError::Newer { found, known: BOARD_VERSION });
        }
        let [(n, head)] = <[_; 1]>::try_from(heads).map_err(|heads| {
            ReadError::Broken(match heads.len() {
                0 => "no line has the type `board`".into(),
                n => format!("{n} lines have the type `board`"),
            })
        })?;
        let head = serde_json::from_value(head).map_err(|e| invalid(n, e))?;
        let mut items = BTreeMap::new();
        for (n, value) in rest {
            let mut item: Item = serde_json::from_value(value).map_err(|e| invalid(n, e))?;
            check_id(&item.id)?;
            item.settle();
            let id = item.id.clone();
            if items.insert(id.clone(), item).is_some() {
                return Err(ReadError::Broken(format!("two items have the id `{id}`")));
            }
        }
        Ok(Self { head, items })
    }

    /// The file as it is written: the board, then its items by id, one on each line.
    pub fn to_file(&self) -> Vec<u8> {
        let mut out = serde_json::to_vec(&self.head).expect("a board is always JSON");
        out.push(b'\n');
        for item in self.items.values() {
            serde_json::to_writer(&mut out, item).expect("an item is always JSON");
            out.push(b'\n');
        }
        out
    }

    /// The section each item is in, for those that are in one: the smallest that holds its middle.
    /// A section is only in a larger one, so sections nest without going round.
    pub fn sections(&self) -> BTreeMap<&str, &str> {
        let area = |r: &Rect| r.width * r.height;
        let mut sections: Vec<(&str, Rect)> = self
            .items
            .values()
            .filter(|i| i.is_section())
            .filter_map(|i| Some((i.id.as_str(), i.rect()?)))
            .collect();
        sections.sort_by(|(_, a), (_, b)| area(a).total_cmp(&area(b)));
        let of = |item: &Item| {
            let rect = item.rect()?;
            let holds = |(_, s): &&(&str, Rect)| {
                s.has(rect.center()) && (!item.is_section() || area(s) > area(&rect))
            };
            sections.iter().find(holds).map(|(id, _)| *id)
        };
        self.items.values().filter_map(|i| Some((i.id.as_str(), of(i)?))).collect()
    }

    /// The items in an area: those whose middle is in it, the sections that lie wholly in it, and the
    /// arrows with both ends in it.
    pub fn in_area(&self, area: &Rect) -> BTreeSet<&str> {
        let inside = |item: &Item| {
            let rect = item.rect()?;
            Some(if item.is_section() { area.holds(&rect) } else { area.has(rect.center()) })
        };
        let mut out: BTreeSet<&str> =
            self.items.values().filter(|i| inside(i) == Some(true)).map(|i| &*i.id).collect();
        let arrows = self.items.values().filter(|i| i.is_arrow());
        let ends_in = |end: &Option<End>| match end {
            Some(End { item: Some(on), .. }) => out.contains(on.as_str()),
            Some(End { x: Some(x), y: Some(y), .. }) => area.has((*x, *y)),
            _ => false,
        };
        let arrows: Vec<&str> =
            arrows.filter(|a| ends_in(&a.from) && ends_in(&a.to)).map(|a| &*a.id).collect();
        out.extend(arrows);
        out
    }

    /// Take items away, with the arrows bound to them, and give the ids of all that went.
    pub fn remove(&mut self, ids: &[String]) -> Vec<String> {
        let goes = |item: &Item| ids.contains(&item.id) || item.bound().any(|id| ids.contains(id));
        let gone: Vec<String> =
            self.items.values().filter(|i| goes(i)).map(|i| i.id.clone()).collect();
        for id in &gone {
            self.items.remove(id);
        }
        gone
    }

    /// What is wrong but does not stop the board from opening, as plain sentences.
    pub fn problems(&self) -> Vec<String> {
        let mut out = Vec::new();
        if self.items.len() > MAX_ITEMS {
            out.push(format!(
                "The board has {} items, and it is made for up to {MAX_ITEMS}, so it may be slow.",
                self.items.len()
            ));
        }
        for item in self.items.values() {
            let id = &item.id;
            if let Some(Rect { width, height, .. }) = item.rect()
                && !item.fits(width, height)
            {
                out.push(format!(
                    "Item `{id}` is {width} by {height}; each side must be between 1 and 20,000 pixels."
                ));
            }
            if let ItemKind::Other(kind) = &item.kind {
                out.push(format!("Item `{id}` has the type `{kind}`, which is not known here."));
            }
            if let Some(color) = item.color.as_ref().filter(|c| !COLORS.contains(&c.as_str())) {
                out.push(format!(
                    "Item `{id}` has the color `{color}`, which is not one there is."
                ));
            }
            if let Some(size) = item.font_size.filter(|size| !FONT_SIZES.contains(size)) {
                out.push(format!(
                    "Item `{id}` has the `fontSize` {size}; it must be between 8 and 512 pixels."
                ));
            }
            for date in [&item.date, &item.until].into_iter().flatten() {
                if read_day(date).is_none() {
                    out.push(format!(
                        "Item `{id}` has the date `{date}`; write a day as `2027-01-31`."
                    ));
                }
            }
            if matches!(item.kind, ItemKind::Image | ItemKind::Video) {
                match &item.src {
                    None => {
                        out.push(format!("Item `{id}` has no `src`, so there is nothing to show."));
                    }
                    Some(src) if !is_asset(src) => out.push(format!(
                        "Item `{id}` has the `src` `{src}`, which is not a file in `assets/`."
                    )),
                    _ => {}
                }
            }
            if item.is_arrow() {
                for (name, end) in [("from", &item.from), ("to", &item.to)] {
                    match end {
                        Some(End { item: Some(on), .. }) => match self.items.get(on) {
                            None => out.push(format!(
                                "Arrow `{id}` is bound to `{on}`, which is not on the board."
                            )),
                            Some(on) if on.is_arrow() => {
                                out.push(format!("Arrow `{id}` is bound to another arrow."));
                            }
                            _ => {}
                        },
                        Some(End { x: Some(_), y: Some(_), .. }) => {}
                        _ => out.push(format!("Arrow `{id}` has no place in its `{name}`.")),
                    }
                }
            }
        }
        out
    }
}

/// Whether `src` is a plain path into the folder's assets, such as `assets/team.jpg`.
pub fn is_asset(src: &str) -> bool {
    let plain = |part: &str| !part.is_empty() && !part.starts_with('.') && !part.contains('\\');
    src.starts_with("assets/") && src.split('/').all(plain)
}

fn check_id(id: &str) -> Result<(), ReadError> {
    match is_plain_id(id) {
        true => Ok(()),
        false => Err(ReadError::Broken(format!("the item id `{id}` must be {ID_RULE}"))),
    }
}

/// A section as it is once an item that is suggested is in it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Home {
    /// The id of the section.
    pub id: String,
    #[serde(flatten)]
    pub rect: Rect,
}

impl Home {
    /// Give the section the size it needs for `item`, when that is still to go there. A section that was
    /// moved since stays as it is, and so does one that would now grow over something else.
    pub fn open(&self, board: &mut Board, item: &str) {
        let place = |id: &str| board.items.get(id).filter(|i| !i.is_arrow()).and_then(Item::rect);
        let (Some(now), Some(new)) = (place(&self.id), place(item)) else { return };
        if (now.x, now.y) != (self.rect.x, self.rect.y) || !self.rect.holds(&new) {
            return;
        }
        let width = now.width.max(self.rect.width);
        let to = Rect { width, height: now.height.max(self.rect.height), ..now };
        let in_the_way = |other: &Item| {
            let Some(rect) = place(&other.id) else { return false };
            if other.id == self.id || other.id == item || new.holds(&rect) {
                return false;
            }
            match other.is_section() && rect.holds(&now) {
                true => !rect.holds(&to),
                false => rect.meets(&to) && !rect.meets(&now),
            }
        };
        if board.items.values().any(in_the_way) {
            return;
        }
        if let Some(section) = board.items.get_mut(&self.id).filter(|i| i.is_section() && !i.locked)
        {
            section.set_rect(to);
        }
    }
}

/// A change to one item of a board that waits for the person, `suggestions/<id>.json`. Its id is the
/// name of its file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSuggestion {
    pub version: u32,
    pub author: Author,
    /// RFC 3339, in UTC.
    pub created_at: String,
    /// Why, in a sentence for the person.
    pub reason: String,
    /// The same for suggestions that belong together.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch: Option<String>,
    /// The id of the item it changes, adds or removes.
    pub item: String,
    /// The item it was made for. None when it adds one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<Item>,
    /// The item as suggested. None when it removes it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<Item>,
    /// The section it goes in, when that has to grow to hold it. It grows once this is accepted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub section: Option<Home>,
    #[serde(flatten)]
    pub extra: Extra,
}

impl ItemSuggestion {
    /// Read `suggestions/<id>.json`.
    pub fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        let mut read: Self = crate::read_versioned(bytes, crate::SUGGESTIONS_VERSION)?;
        check_id(&read.item)?;
        // Whatever the two sides say, they are the item it is about.
        for side in [&mut read.before, &mut read.after].into_iter().flatten() {
            side.id.clone_from(&read.item);
            side.settle();
        }
        Ok(read)
    }

    /// The file as it is written.
    pub fn to_file(&self) -> Vec<u8> {
        crate::to_file(self)
    }

    /// What it does to its item: `add`, `remove` or `change`.
    pub fn kind(&self) -> &'static str {
        match (&self.before, &self.after) {
            (None, _) => "add",
            (_, None) => "remove",
            _ => "change",
        }
    }
}
