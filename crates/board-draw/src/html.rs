//! A board as HTML, for the renderer that draws artboards: each item in a place of its own, from the
//! back to the front, as the page's `paint.ts` draws them.

use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::ops::Range;

use design_model::{Board, Heads, Item, ItemKind, Rect, Route, Shape};

use board_layout::{cut_at, line_of, lines as row_count, widest, words_height};

use crate::label::Spot;
use crate::letters::{LINE, SIZE, size_of};
use crate::route::{Line, Point, area, in_order, lines};
use crate::shades::Look;
use crate::shapes::{Lies, lies, outline, room};
use crate::stickers::sticker;

/// The height of the line with the owner and the dates, and of an arrow's head.
const FOOT: f64 = 24.0;
const HEAD: f64 = 11.0;
/// The size of the words of an arrow.
const LABEL_SIZE: f64 = 14.0;
/// The room around what is on the board.
const MARGIN: f64 = 40.0;
/// About how wide a letter of a section's title is, for each pixel of its size.
const LETTER: f64 = 0.56;

/// The words are set as the page sets them: `Inter` is the font the renderer has.
const STYLES: &str = "\
* { margin: 0; box-sizing: border-box }
.b { position: relative; overflow: hidden; font: 400 16px/24px 'Inter Variable', 'Inter', sans-serif }
.b div, .b svg, .b img { position: absolute }
.w { display: flex; flex-direction: column }
.b .w > div { position: static; flex-shrink: 0; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere }
.c > div { margin: auto 0; text-align: center; width: 100% }
.f { font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.t { font-weight: 600; line-height: 28px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.l { display: flex; align-items: center; justify-content: center }
.b .l > div { position: static; max-width: 180px; font-size: 14px; text-align: center; white-space: pre-wrap; overflow-wrap: anywhere }
";

/// A board, or a part of it, that is ready to be drawn.
pub struct Drawn {
    pub html: String,
    pub css: &'static str,
    /// The place on the board that it shows.
    pub area: Rect,
    /// The pictures in it, as they are named on the board: `assets/plan.png`.
    pub images: BTreeSet<String>,
    /// Whether there are videos in it, which stand there as a box with their description.
    pub videos: bool,
}

fn safe(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Where the first web address in some words is, which the page shows can be opened.
fn link_in(text: &str) -> Option<Range<usize>> {
    let lower = text.to_ascii_lowercase();
    let at = [lower.find("https://"), lower.find("http://")].into_iter().flatten().min()?;
    let ends = |c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"');
    let link = text[at..].split(ends).next().unwrap_or_default();
    let link = link.trim_end_matches(['.', ',', ';', ':', '!', '?', '\'', '’', '”', ')', ']']);
    let host = !(link.ends_with('/') && link.matches('/').count() == 2);
    host.then(|| at..at + link.len())
}

/// Words with the first web address in them as a link, and with those of `bold` bold. Those from `cut` on are left
/// out, with a sign that there are more.
fn styled(text: &str, bold: &[Range<usize>], cut: Option<usize>) -> String {
    let shown = cut.unwrap_or(text.len());
    let link = link_in(text);
    let mut ends: Vec<usize> =
        bold.iter().chain(&link).flat_map(|range| [range.start, range.end]).collect();
    ends.extend([0, shown]);
    ends.retain(|end| *end <= shown);
    ends.sort_unstable();
    ends.dedup();
    let mut out = String::new();
    for piece in ends.windows(2) {
        let words = safe(&text[piece[0]..piece[1]]);
        let led = link.as_ref().filter(|range| range.contains(&piece[0]));
        let mut style = String::new();
        if led.is_some() {
            style += "color:inherit;text-decoration:underline";
        }
        if bold.iter().any(|range| range.contains(&piece[0])) {
            style += if style.is_empty() { "font-weight:600" } else { ";font-weight:600" };
        }
        if let Some(range) = led {
            let to = safe(&text[range.clone()]);
            let _ = write!(out, "<a href=\"{to}\" style=\"{style}\">{words}</a>");
        } else if style.is_empty() {
            out += &words;
        } else {
            let _ = write!(out, "<span style=\"{style}\">{words}</span>");
        }
    }
    if cut.is_some() {
        out.push('…');
    }
    out
}

/// A length, no finer than can be seen.
fn px(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}

fn place(r: &Rect) -> String {
    let [x, y, w, h] = [r.x, r.y, r.width, r.height].map(px);
    format!("left:{x}px;top:{y}px;width:{w}px;height:{h}px")
}

const MONTHS: [&str; 12] =
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/// A day in short, such as `Jan 11`. What is no day stays as it is.
pub fn day(date: &str) -> String {
    let mut parts = date.split('-').skip(1).map(|part| part.parse::<usize>().ok());
    match (parts.next().flatten(), parts.next().flatten()) {
        (Some(month @ 1..=12), Some(day)) => format!("{} {day}", MONTHS[month - 1]),
        _ => date.to_string(),
    }
}

/// Who does an item and when, in one line.
pub fn foot(item: &Item) -> String {
    let when = item.date.as_deref().map(|from| match item.until.as_deref() {
        Some(until) => format!("{} to {}", day(from), day(until)),
        None => day(from),
    });
    let owner = item.owner.clone().filter(|owner| !owner.is_empty());
    owner.into_iter().chain(when).collect::<Vec<_>>().join(", ")
}

/// Whether `text` reads from right to left, which its first letter says.
fn is_rtl(text: &str) -> bool {
    let first = text.chars().find(|c| c.is_alphabetic());
    first.is_some_and(|c| {
        matches!(c, '\u{590}'..='\u{8ff}' | '\u{fb1d}'..='\u{fdff}' | '\u{fe70}'..='\u{fefc}'
            | '\u{10800}'..='\u{10fff}' | '\u{1e800}'..='\u{1efff}')
    })
}

/// The style for the way `text` reads. From left to right is as usual.
fn reads(text: &str) -> &'static str {
    if is_rtl(text) { ";direction:rtl" } else { "" }
}

/// The room for the words of an item, and how much of its height the owner and the dates leave them.
pub(crate) fn free(item: &Item, b: &Rect) -> (Rect, f64) {
    let inside = room(item, b);
    let foots = item.kind != ItemKind::Text && !foot(item).is_empty();
    (inside, inside.height - if foots { FOOT } else { 0.0 })
}

/// Draws the items of a board one after another, at places that begin at the corner of the picture.
struct Pen<'a> {
    look: &'static Look,
    /// The corner of the picture on the board.
    corner: Point,
    out: String,
    images: BTreeSet<String>,
    videos: bool,
    /// The sections so far, larger ones first, for what is behind the words on arrows.
    washes: Vec<(Rect, &'a str)>,
    /// The sections, notes and shapes so far, which are light in dark too.
    fills: Vec<(&'a Item, Rect)>,
}

impl<'a> Pen<'a> {
    fn at(&self, r: &Rect) -> Rect {
        Rect::new(r.x - self.corner.0, r.y - self.corner.1, r.width, r.height)
    }

    fn dark(&self) -> bool {
        !std::ptr::eq(self.look, Look::new(false))
    }

    /// Where something without a fill lies: on what is light, on the board, or on both.
    fn lying(&self, b: &Rect) -> Lies {
        lies(b, &self.fills)
    }

    fn div(&mut self, class: &str, style: &str, inside: &str) {
        let class = if class.is_empty() { String::new() } else { format!(" class=\"{class}\"") };
        let _ = write!(self.out, "<div{class} style=\"{style}\">{inside}</div>");
    }

    /// The words of an item, as many lines as there is room for, and who does it and when.
    fn words(&mut self, item: &Item, text: &str, b: &Rect, ink: &str) {
        let loose = item.kind == ItemKind::Text;
        let foot = if loose { String::new() } else { foot(item) };
        let (inside, free) = free(item, b);
        if !text.trim().is_empty() {
            let class = if item.kind == ItemKind::Shape { "w c" } else { "w" };
            // What does not fit is not drawn over what is below.
            let size = size_of(item, text, b, (inside.width, free));
            let line = line_of(size);
            let count = ((free + line / 2.0) / line).floor().max(1.0);
            let cut =
                if loose { None } else { cut_at(item, text, size, inside.width, count as usize) };
            let most = if loose { String::new() } else { format!("max-height:{}px", count * line) };
            let mut set = reads(text).to_string();
            if size != SIZE {
                let _ = write!(set, ";font-size:{size}px;line-height:{line}px");
            }
            if item.is_bold() {
                set += ";font-weight:600";
            }
            let at = Rect { height: free.max(0.0), ..inside };
            let words =
                format!("<div style=\"{most}{set}\">{}</div>", styled(text, &item.bold_in(), cut));
            self.div(class, &format!("{};color:{ink}", place(&at)), &words);
        }
        if !foot.is_empty() {
            let at = Rect::new(inside.x, inside.bottom() - LINE + 4.0, inside.width, LINE);
            let align = if item.kind == ItemKind::Shape { ";text-align:center" } else { "" };
            let reads = reads(text);
            self.div("f", &format!("{};color:{ink}{align}{reads}", place(&at)), &safe(&foot));
        }
    }

    /// Shapes in a drawing of their own, which covers `b`.
    fn svg(&mut self, b: &Rect, inside: &str) {
        let [w, h] = [b.width, b.height].map(px);
        let _ = write!(
            self.out,
            "<svg xmlns=\"http://www.w3.org/2000/svg\" style=\"{}\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\">{inside}</svg>",
            place(b)
        );
    }

    /// A box with a line around it that lies half in and half out, as on the page.
    fn boxed(&mut self, b: &Rect, round: f64, fill: &str, (wide, edge): (f64, &str)) {
        let half = wide / 2.0;
        let round = round + half;
        let style = format!(
            "{};background:{fill};border:{wide}px solid {edge};border-radius:{round}px",
            place(&b.grown(half))
        );
        self.div("", &style, "");
    }

    fn item(&mut self, item: &'a Item, b: &Rect) {
        let shade = self.look.of(item);
        match &item.kind {
            ItemKind::Arrow => {}
            ItemKind::Section => {
                self.washes.push((*b, &shade.wash));
                self.fills.push((item, *b));
                self.boxed(b, 12.0, &shade.wash, (1.0, &format!("{}80", shade.edge)));
                self.title(item, b, false);
            }
            ItemKind::Text => {
                let lying = self.lying(b);
                if lying == Lies::Across && self.dark() {
                    // No colour can be read on both, so the board shows behind these words.
                    let style = format!("{};background:{}", place(b), self.look.paper);
                    self.div("", &style, "");
                }
                let look = if lying == Lies::On { Look::new(false) } else { self.look };
                self.words(item, &item.text, b, &look.of(item).words);
            }
            ItemKind::Stroke => {
                let plain = match self.lying(b) {
                    Lies::On => &Look::new(false).white().words,
                    Lies::Across if self.dark() => &self.look.line,
                    _ => &self.look.white().words,
                };
                let ink = self.look.own(item).map_or(plain, |shade| &shade.edge);
                let points = item.points.iter();
                let points = points.map(|dot| format!("{} {}", px(dot.0 + 4.0), px(dot.1 + 4.0)));
                let points: Vec<String> = points.collect();
                // A tap leaves a dot.
                let points = match &points[..] {
                    [] => return,
                    [one] => format!("{one} {one}"),
                    _ => points.join(" "),
                };
                let line = format!(
                    "<polyline points=\"{points}\" fill=\"none\" stroke=\"{ink}\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"
                );
                self.svg(&b.grown(4.0), &line);
            }
            ItemKind::Sticker => {
                let name = item.sticker.as_deref().unwrap_or_default();
                let side = b.width.min(b.height) * 0.85;
                let (x, y) = b.center();
                match sticker(name) {
                    Some(shapes) => {
                        let _ = write!(
                            self.out,
                            "<svg xmlns=\"http://www.w3.org/2000/svg\" style=\"{}\" width=\"{side}\" height=\"{side}\" viewBox=\"0 0 24 24\">{shapes}</svg>",
                            place(&Rect::new(x - side / 2.0, y - side / 2.0, side, side))
                        );
                    }
                    None => {
                        let style = format!(
                            "{};line-height:{}px;font-size:12px;text-align:center;white-space:nowrap;color:{}",
                            place(b),
                            px(b.height),
                            self.look.ink
                        );
                        self.div("", &style, &safe(name));
                    }
                }
            }
            ItemKind::Image if item.src.is_some() => {
                let src = item.src.clone().unwrap_or_default();
                let _ = write!(
                    self.out,
                    "<img src=\"../{}\" alt=\"{}\" style=\"{};object-fit:contain\">",
                    safe(&src),
                    safe(item.alt.as_deref().unwrap_or_default()),
                    place(b)
                );
                self.images.insert(src);
            }
            ItemKind::Image | ItemKind::Video => {
                self.videos |= item.kind == ItemKind::Video;
                self.boxed(b, 0.0, &shade.wash, (1.0, &shade.edge));
                let says = item.alt.as_deref().filter(|alt| !alt.is_empty());
                let says = says.or(item.src.as_deref()).unwrap_or_default();
                self.words(item, says, b, &Look::new(false).muted);
            }
            _ => {
                self.fills.push((item, *b));
                self.outlined(item, b, (&shade.fill, &shade.edge));
                self.words(item, &item.text, b, &shade.ink);
            }
        }
    }

    /// The title of a section, on a ground of its own where something covers it.
    fn title(&mut self, item: &Item, b: &Rect, covered: bool) {
        let title = item.text.trim();
        if title.is_empty() {
            return;
        }
        let shade = self.look.of(item);
        let wide = (b.width - 80.0).max(1.0);
        let at = Rect::new(b.x + 40.0, b.y + 20.0, wide, 28.0);
        let style = format!("{};font-size:20px;color:{}{}", place(&at), shade.ink, reads(title));
        let words = if covered {
            format!("<span style=\"background:{}\">{}</span>", shade.wash, safe(title))
        } else {
            safe(title)
        };
        self.div("t", &style, &words);
    }

    /// A note, a shape, or what a later version calls something else.
    fn outlined(&mut self, item: &Item, b: &Rect, (fill, edge): (&str, &str)) {
        if item.kind == ItemKind::Note {
            let style = format!(
                "{};background:{fill};border:1px solid {edge}80;border-radius:3px;box-shadow:1.5px 4px 0 rgba(0,0,0,0.12)",
                place(b)
            );
            return self.div("", &style, "");
        }
        let shape = item.shape.as_ref().filter(|_| item.kind == ItemKind::Shape);
        let around = b.grown(2.0);
        let (w, h) = (b.width, b.height);
        let path = match shape {
            Some(Shape::Rounded) => {
                return self.boxed(b, (h / 2.0).min(24.0), fill, (1.5, edge));
            }
            None | Some(Shape::Rectangle | Shape::Other(_)) => {
                return self.boxed(b, 4.0, fill, (1.5, edge));
            }
            Some(Shape::Ellipse) => {
                let [x, y] = [w / 2.0, h / 2.0].map(px);
                format!(
                    "M2 {} a{x} {y} 0 1 1 {} 0 a{x} {y} 0 1 1 {} 0Z",
                    y + 2.0,
                    2.0 * x,
                    -2.0 * x
                )
            }
            Some(Shape::Cylinder) => {
                let lid = px((h * 0.12).min(24.0));
                let [x, side, right, low] = [w / 2.0, h - 2.0 * lid, w + 2.0, lid + 2.0].map(px);
                let w = px(w);
                format!(
                    "M2 {low}a{x} {lid} 0 0 1 {w} 0v{side}a{x} {lid} 0 0 1 -{w} 0ZM{right} {low}a{x} {lid} 0 0 1 -{w} 0"
                )
            }
            Some(_) => {
                let points = outline(item, &Rect::new(2.0, 2.0, w, h));
                let points = points.iter().map(|p| format!("{} {}", px(p.0), px(p.1)));
                format!("M{}Z", points.collect::<Vec<_>>().join("L"))
            }
        };
        let line = format!(
            "<path d=\"{path}\" fill=\"{fill}\" stroke=\"{edge}\" stroke-width=\"1.5\" stroke-linejoin=\"round\"/>"
        );
        self.svg(&around, &line);
    }

    /// An arrow as shapes, at its place in the picture.
    fn arrow(&self, item: &Item, path: &[Point]) -> String {
        let path: Vec<Point> =
            path.iter().map(|p| (p.0 - self.corner.0, p.1 - self.corner.1)).collect();
        let ink = self.look.own(item).map_or(&self.look.line, |shade| &shade.edge);
        let dash = if item.dashed { " stroke-dasharray=\"8 6\"" } else { "" };
        let mut out = format!(
            "<path d=\"{}\" fill=\"none\" stroke=\"{ink}\" stroke-width=\"2\"{dash}/>",
            rounded(&path, item.route != Route::Curved)
        );
        let last = path.len() - 1;
        if item.heads != Heads::None {
            out += &head(path[last], path[last - 1], ink);
        }
        if item.heads == Heads::Both {
            out += &head(path[0], path[1], ink);
        }
        out
    }

    fn label(&mut self, item: &Item, Spot { at, room, .. }: &Spot) {
        let behind = self
            .washes
            .iter()
            .rev()
            .find(|(b, _)| b.has((at.0 - self.corner.0, at.1 - self.corner.1)));
        let light = Look::new(false);
        let (behind, ink) = behind
            .map_or((self.look.paper.as_str(), &self.look.ink), |(_, wash)| (*wash, &light.ink));
        let high = 20.0 * LINE;
        let around = Rect::new(at.0 - room, at.1 - high / 2.0, 2.0 * room, high);
        // One ground for all lines, since the arrow would show beside a shorter one.
        let text = item.text.trim();
        let by = SIZE / LABEL_SIZE;
        let (w, h) =
            (widest(text, room * by) / by + 12.0, row_count(text, room * by) as f64 * LINE);
        let ground = Rect::new(at.0 - w / 2.0, at.1 - h / 2.0, w, h);
        let ground = format!("{};background:{behind};border-radius:6px", place(&self.at(&ground)));
        self.div("", &ground, "");
        let words = format!(
            "<div style=\"max-width:{}px;color:{}{}\"><span style=\"background:{behind};padding:4px 0\">{}</span></div>",
            px(*room),
            ink,
            reads(&item.text),
            safe(text)
        );
        let style = place(&self.at(&around));
        self.div("l", &style, &words);
    }
}

/// A line with round corners where it turns, unless it is a curve already.
fn rounded(path: &[Point], round: bool) -> String {
    let mut out = format!("M{} {}", px(path[0].0), px(path[0].1));
    for three in path.windows(3) {
        let [a, b, c] = [three[0], three[1], three[2]];
        let (before, after) = ((b.0 - a.0).hypot(b.1 - a.1), (c.0 - b.0).hypot(c.1 - b.1));
        let r = if round { (before / 2.0).min(after / 2.0).min(10.0) } else { 0.0 };
        if r < 0.5 {
            let _ = write!(out, "L{} {}", px(b.0), px(b.1));
            continue;
        }
        let to = |p: Point, long: f64| (b.0 + (p.0 - b.0) * r / long, b.1 + (p.1 - b.1) * r / long);
        let (from, on) = (to(a, before), to(c, after));
        let _ = write!(
            out,
            "L{} {}Q{} {} {} {}",
            px(from.0),
            px(from.1),
            px(b.0),
            px(b.1),
            px(on.0),
            px(on.1)
        );
    }
    let last = path[path.len() - 1];
    let _ = write!(out, "L{} {}", px(last.0), px(last.1));
    out
}

fn head(tip: Point, from: Point, ink: &str) -> String {
    let turn = (tip.1 - from.1).atan2(tip.0 - from.0);
    let at = |by: f64| {
        let (x, y) = (tip.0 - HEAD * (turn + by).cos(), tip.1 - HEAD * (turn + by).sin());
        format!("{} {}", px(x), px(y))
    };
    format!("<path d=\"M{} {}L{}L{}Z\" fill=\"{ink}\"/>", px(tip.0), px(tip.1), at(0.45), at(-0.45))
}

/// The ids of what goes along with a section: itself, what lies in it and the arrows between those.
pub fn within<'a>(board: &'a Board, section: &'a str) -> BTreeSet<&'a str> {
    let sections = board.sections();
    let up = |id: &str| std::iter::successors(sections.get(id), |id| sections.get(*id));
    let mut ids: BTreeSet<&str> =
        sections.keys().copied().filter(|id| up(id).any(|on| *on == section)).collect();
    ids.insert(section);
    let area = board.items.get(section).and_then(area);
    let ends = |arrow: &&Item| {
        [&arrow.from, &arrow.to].into_iter().all(|end| match end {
            Some(end) => match (&end.item, end.x, end.y) {
                (Some(on), ..) => ids.contains(on.as_str()),
                (None, Some(x), Some(y)) => area.is_some_and(|area| area.has((x, y))),
                _ => false,
            },
            None => false,
        })
    };
    let arrows = board.items.values().filter(|item| item.is_arrow()).filter(ends);
    let arrows: Vec<&str> = arrows.map(|arrow| arrow.id.as_str()).collect();
    ids.extend(arrows);
    ids
}

/// What an item covers. Loose text runs on below its box when that is too low for it.
fn reach(item: &Item, b: &Rect) -> Rect {
    if item.kind != ItemKind::Text {
        return *b;
    }
    let high = words_height(item, item.text.trim_end(), room(item, b).width);
    Rect { height: b.height.max(high), ..*b }
}

/// A board, or only one `section` of it. None when there is nothing to see.
pub fn draw(board: &Board, section: Option<&str>, dark: bool) -> Option<Drawn> {
    let look = Look::new(dark);
    let shown = section.map(|section| within(board, section));
    let shows = |item: &&Item| shown.as_ref().is_none_or(|ids| ids.contains(item.id.as_str()));
    let items: Vec<&Item> = in_order(board).into_iter().filter(shows).collect();
    // An arrow in a section still goes around what is on the rest of the board.
    let lines = lines(board);
    let paths: Vec<(&Item, &Line)> =
        items.iter().filter_map(|item| Some((*item, lines.get(item.id.as_str())?))).collect();

    let boxes = items.iter().filter_map(|item| Some(reach(item, &area(item)?)));
    let turns = paths.iter().flat_map(|(_, line)| line.path.iter());
    let turns = turns.map(|p| Rect::new(p.0, p.1, 0.0, 0.0).grown(HEAD / 2.0));
    let labels = paths.iter().filter_map(|(_, line)| Some(line.words?.area));
    let all = Rect::around(boxes.chain(turns).chain(labels))?.grown(MARGIN);
    let corner = (all.x.floor(), all.y.floor());
    let area_shown = Rect::new(
        corner.0,
        corner.1,
        (all.right() - corner.0).ceil(),
        (all.bottom() - corner.1).ceil(),
    );

    let mut pen = Pen {
        look,
        corner,
        out: String::new(),
        images: BTreeSet::new(),
        videos: false,
        washes: Vec::new(),
        fills: Vec::new(),
    };
    let whole = pen.at(&area_shown);
    // All arrows lie between the sections and the rest, so one drawing has them all.
    let mut arrows =
        Some(paths.iter().map(|(item, line)| pen.arrow(item, &line.path)).collect::<String>());
    for item in &items {
        if !item.is_section()
            && let Some(arrows) = arrows.take().filter(|arrows| !arrows.is_empty())
        {
            pen.svg(&whole, &arrows);
        }
        if let Some(b) = area(item) {
            let b = pen.at(&b);
            pen.item(item, &b);
        }
    }
    // A picture or an empty shape on the title of a section leaves it to be read. Over words, the title
    // would hide those in its turn.
    for section in items.iter().filter(|item| item.is_section()) {
        let Some(b) = area(section) else { continue };
        let needs = section.text.trim().chars().count() as f64 * LETTER * 20.0;
        let wide = needs.min(b.width - 80.0).max(1.0);
        let left = if is_rtl(&section.text) { b.right() - 40.0 - wide } else { b.x + 40.0 };
        let title = Rect::new(left, b.y + 20.0, wide, 28.0);
        let over: Vec<_> = items
            .iter()
            .filter(|item| {
                [ItemKind::Note, ItemKind::Shape, ItemKind::Image, ItemKind::Video]
                    .contains(&item.kind)
                    && area(item).is_some_and(|c| {
                        c.x < title.right()
                            && title.x < c.right()
                            && c.y < title.bottom()
                            && title.y < c.bottom()
                    })
            })
            .collect();
        let covered = !over.is_empty() && over.iter().all(|item| item.text.trim().is_empty());
        if covered {
            pen.title(section, &pen.at(&b), true);
        }
    }
    // Words on lines come last, so that no other line runs through them.
    for (item, line) in &paths {
        if let Some(spot) = &line.words {
            pen.label(item, spot);
        }
    }
    let (w, h) = (area_shown.width, area_shown.height);
    let html = format!(
        "<div class=\"b\" style=\"width:{w}px;height:{h}px;background:{}\">{}</div>",
        look.paper, pen.out
    );
    Some(Drawn { html, css: STYLES, area: area_shown, images: pen.images, videos: pen.videos })
}

#[cfg(test)]
mod tests {
    use design_model::Board;

    use super::{day, draw, styled, within};

    fn board(items: &str) -> Board {
        let head = r#"{"type":"board","version":1,"title":"A board"}"#;
        Board::read(format!("{head}\n{}", items.trim()).as_bytes()).unwrap()
    }

    #[test]
    fn a_section_brings_what_is_in_it_and_the_arrows_between_that() {
        let board = board(
            r#"
{"id":"big","type":"section","x":0,"y":0,"width":900,"height":900}
{"id":"small","type":"section","x":50,"y":50,"width":400,"height":400}
{"id":"in","type":"note","x":100,"y":100,"width":100,"height":100}
{"id":"by","type":"note","x":600,"y":600,"width":100,"height":100}
{"id":"out","type":"note","x":1200,"y":0,"width":100,"height":100}
{"id":"to-by","type":"arrow","from":{"item":"in"},"to":{"item":"by"}}
{"id":"to-out","type":"arrow","from":{"item":"in"},"to":{"item":"out"}}
{"id":"to-place","type":"arrow","from":{"item":"in"},"to":{"x":300,"y":300}}
"#,
        );
        let ids = |section| within(&board, section).into_iter().collect::<Vec<_>>();
        assert_eq!(ids("big"), ["big", "by", "in", "small", "to-by", "to-place"]);
        assert_eq!(ids("small"), ["in", "small", "to-place"]);
    }

    #[test]
    fn words_of_a_person_are_never_markup() {
        let board = board(
            r#"
{"id":"a","type":"note","x":0,"y":0,"width":100,"height":100,"text":"<script>\"&","owner":"<b>","date":"2026-03-09"}
{"id":"b","type":"image","x":200,"y":0,"width":100,"height":100,"src":"assets/a\"b.png","alt":"\" onerror=\"x"}
{"id":"c","type":"sticker","x":400,"y":0,"sticker":"<i>"}
{"id":"d","type":"arrow","from":{"item":"a"},"to":{"item":"b"},"text":"</div>"}
"#,
        );
        let html = draw(&board, None, false).unwrap().html;
        for bad in ["<script>", "<b>", "<i>", "a\"b", "\" onerror"] {
            assert!(!html.contains(bad), "{bad} in {html}");
        }
        assert!(html.contains("&lt;/div&gt;") && html.contains("&lt;b&gt;, Mar 9"));
    }

    #[test]
    fn loose_text_that_is_longer_than_its_box_is_all_in_the_picture() {
        let text = r#"{"id":"a","type":"text","x":0,"y":0,"width":200,"height":40,"text":"1\n2\n3\n4\n5\n6\n7\n8\n9\n10"}"#;
        let area = draw(&board(text), None, false).unwrap().area;
        assert!(area.bottom() >= 10.0 * super::LINE, "{area:?}");
        // These letters are twice as wide, so 11 of them fill a line.
        let wide = text.replace(r"1\n2\n3\n4\n5\n6\n7\n8\n9\n10", &"字".repeat(220));
        let area = draw(&board(&wide), None, false).unwrap().area;
        assert!(area.bottom() >= 20.0 * super::LINE, "{area:?}");
    }

    #[test]
    fn an_arrow_stops_the_same_way_before_all_lines_of_its_words() {
        let html = draw(
            &board(
                r#"
{"id":"a","type":"shape","x":0,"y":0,"width":160,"height":80}
{"id":"b","type":"shape","x":360,"y":0,"width":160,"height":80}
{"id":"c","type":"arrow","from":{"item":"a"},"to":{"item":"b"},"text":"only when the owner has said yes on the phone"}
"#,
            ),
            None,
            false,
        );
        let html = html.unwrap().html;
        let ground = html
            .split("<div")
            .find(|one| one.contains(";background:") && one.contains("radius:6px\"></div>"));
        let of = |name: &str| -> f64 {
            let rest = ground.unwrap().split(name).nth(1).unwrap();
            rest[..rest.find("px").unwrap()].parse().unwrap()
        };
        // As wide as the longer line and no wider, and as high as both.
        assert!((150.0..190.0).contains(&of("width:")), "{ground:?}");
        assert_eq!(of("height:"), 2.0 * super::LINE);
    }

    #[test]
    fn an_empty_board_has_nothing_to_see() {
        assert!(draw(&board(""), None, false).is_none());
    }

    #[test]
    fn a_day_that_is_none_stays_as_it_is() {
        assert_eq!(day("2026-01-11"), "Jan 11");
        assert_eq!(day("2026-13-01"), "2026-13-01");
        assert_eq!(day("soon"), "soon");
    }

    #[test]
    fn a_link_and_bold_words_can_be_the_same() {
        let text = "See https://a.example/b now";
        assert_eq!(
            styled(text, &[0..3, 4..11], None),
            "<span style=\"font-weight:600\">See</span> \
             <a href=\"https://a.example/b\" style=\"color:inherit;text-decoration:underline;font-weight:600\">https:/</a>\
             <a href=\"https://a.example/b\" style=\"color:inherit;text-decoration:underline\">/a.example/b</a> now"
        );
        assert_eq!(styled("a < b", &[], None), "a &lt; b");
        assert_eq!(
            styled("one two", std::slice::from_ref(&(0..7)), Some(3)),
            "<span style=\"font-weight:600\">one</span>…"
        );
    }
}
