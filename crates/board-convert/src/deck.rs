//! A board as slides for deck-canvas: a cover and then each section on slides of its own. Steps are
//! shapes with connectors, dates are a table and notes are points, all of them to be edited there.
//! Lengths are inches on its page.

use std::collections::{BTreeMap, BTreeSet};

use board_draw::Look;
use design_model::{Heads, Item, ItemKind, Rect, Route, Shape};
use serde_json::{Value, json};

use crate::doc::when;
use crate::outline::{Outline, Part, end, line, name, start};

/// The room under the title.
const MAIN: Rect = Rect { x: 0.6, y: 1.55, width: 12.13, height: 5.2 };
/// The size of words in points, and how high a line of them is.
const BODY: f64 = 14.0;
const LINE: f64 = 1.2;
/// The sizes words in shapes can have, as a deck calls them, the largest that fits first. Smaller ones cannot be read.
const SIZES: [(&str, f64); 5] =
    [("lede", 16.0), ("body", 14.0), ("body-sm", 12.0), ("chart", 11.0), ("small", 9.0)];
/// The size of words on a connector.
const LABEL: (&str, f64) = ("chart", 11.0);
/// How wide a letter is about, for its size. A little more than it is, so that nothing runs over.
const LETTER: f64 = 0.56;
/// The space between a shape and its words.
const INSET: f64 = 0.1;
/// The most lines on a slide with points, and the most pictures on one.
const POINTS: usize = 18;
const PICTURES: usize = 4;

/// One slide, as `slides/<id>.json` has it.
pub struct Slide {
    pub id: String,
    pub layout: &'static str,
    pub elements: Vec<Value>,
    /// What the speaker says.
    pub notes: Option<String>,
}

/// A picture in the deck's `assets/`: its name there and its size.
pub type Picture = (String, (f64, f64));

fn inches(points: f64) -> f64 {
    points / 72.0
}

/// How many lines words take at a size, in a width.
fn rows(text: &str, width: f64, points: f64) -> usize {
    let most = (width / inches(points * LETTER)).floor().max(1.0) as usize;
    let mut rows = 0;
    for line in text.lines() {
        let (mut left, mut in_line) = (0, 0);
        for word in line.split_whitespace() {
            let letters = word.chars().count();
            let more = if in_line == 0 { letters } else { in_line + 1 + letters };
            if more <= most {
                in_line = more;
            } else {
                left += usize::from(in_line > 0) + (letters - 1) / most;
                in_line = (letters - 1) % most + 1;
            }
        }
        rows += left + 1;
    }
    rows
}

/// Text as it stands in a deck, where some signs are markup.
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in line(text).chars() {
        if matches!(c, '*' | '[' | '{') && out.ends_with(c) {
            // A sign that is not seen keeps the two apart.
            out.push('\u{2060}');
        }
        out.push(c);
    }
    if out.starts_with("- ") { format!("\u{2060}{out}") } else { out }
}

fn place(r: &Rect) -> Value {
    let [x, y, w, h] = [r.x, r.y, r.width, r.height].map(|n| (n * 1000.0).round() / 1000.0);
    json!({ "x": x, "y": y, "w": w, "h": h })
}

/// The shape a step has there, and the part of its sides that its words can use.
fn shape(item: &Item) -> (&'static str, f64, f64) {
    match item.shape.as_ref().filter(|_| item.kind == ItemKind::Shape) {
        Some(Shape::Ellipse) => ("ellipse", 0.7, 0.7),
        Some(Shape::Diamond) => ("diamond", 0.5, 0.5),
        Some(Shape::Triangle) => ("triangle", 0.5, 0.5),
        // The others have no shape of their own there.
        Some(Shape::Rounded | Shape::Hexagon | Shape::Cylinder) => ("roundRect", 0.95, 0.9),
        _ => ("rect", 1.0, 1.0),
    }
}

/// The words of a step, with who does it and when under them.
fn words(outline: &Outline, item: &Item) -> String {
    let words = if item.src.is_some() { name(item) } else { item.text.clone() };
    let each = words.lines().map(plain).chain([plain(&outline.aside(item))]);
    each.filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n")
}

/// The steps of a part as shapes that lie as they do on the board, or none when their words could not
/// be read at the size that takes.
fn steps(outline: &Outline, part: &Part, images: &BTreeMap<String, String>) -> Option<Vec<Value>> {
    let items: Vec<(&Item, Rect)> = part
        .steps
        .iter()
        .flat_map(|steps| &steps.items)
        .filter_map(|item| Some((*item, item.rect()?)))
        .collect();
    let all = Rect::around(items.iter().map(|(_, rect)| *rect))?;
    // Words of 16 pixels are at most 16 points.
    let scale = (MAIN.width / all.width).min(MAIN.height / all.height).min(1.0 / 72.0);
    let left = MAIN.x + (MAIN.width - all.width * scale) / 2.0;
    let top = MAIN.y + (MAIN.height - all.height * scale) / 2.0;
    let boxed = |r: &Rect| {
        let (x, y) = ((r.x - all.x) * scale, (r.y - all.y) * scale);
        Rect::new(left + x, top + y, r.width * scale, r.height * scale)
    };
    let fits = |(_, points): &(&str, f64)| {
        // A picture shows itself and not its words.
        items.iter().filter(|(item, _)| item.kind != ItemKind::Image).all(|(item, rect)| {
            let (_, wide, high) = shape(item);
            let room = boxed(rect);
            let (w, h) = (room.width * wide - 2.0 * INSET, room.height * high - 2.0 * INSET);
            let text = words(outline, item);
            let longest = text.split_whitespace().map(|word| word.chars().count()).max();
            longest.unwrap_or(0) as f64 * inches(points * LETTER) <= w
                && rows(&text, w, *points) as f64 * inches(points * LINE) <= h
        })
    };
    let (size, _) = SIZES.into_iter().find(fits)?;
    let look = Look::new(false);
    // An id is at most 64 letters there, and the title has one already.
    let mut taken = BTreeSet::from(["e-title".to_string()]);
    let mut free = |item: &str, more: &str| {
        let base: String = item.chars().take(48).collect();
        let mut all = std::iter::once(format!("e-{base}{more}"))
            .chain((2..).map(|n| format!("e-{base}-{n}{more}")));
        let id = all.find(|id| !taken.contains(id)).unwrap_or_default();
        taken.insert(id.clone());
        id
    };
    let ids: BTreeMap<&str, String> =
        items.iter().map(|(item, _)| (&*item.id, free(&item.id, ""))).collect();
    let mut out = Vec::new();
    let mut labels = Vec::new();
    for arrow in part.steps.iter().flat_map(|steps| &steps.arrows) {
        let at = |id: Option<&str>| items.iter().find(|(item, _)| Some(&*item.id) == id);
        let Some(((from, a), (to, b))) = at(start(arrow)).zip(at(end(arrow))) else { continue };
        let mut style = json!({ "color": look.own(arrow).map_or("structure", |own| &own.edge) });
        if arrow.dashed {
            style["dash"] = json!("dash");
        }
        if arrow.route == Route::Straight {
            style["route"] = json!("straight");
        }
        let heads = match arrow.heads {
            Heads::Both => "both",
            Heads::None => "none",
            _ => "end",
        };
        out.push(json!({ "id": free(&arrow.id, ""), "type": "connector",
            "from": { "element": ids[&*from.id] }, "to": { "element": ids[&*to.id] },
            "arrow": heads, "style": style }));
        if !arrow.text.trim().is_empty() {
            labels.push(label(arrow, &boxed(a), &boxed(b), &free(&arrow.id, "-label")));
        }
    }
    for (item, rect) in &items {
        if let Some(file) = image(item, images) {
            out.push(json!({ "id": ids[&*item.id], "box": place(&boxed(rect)), "type": "image",
                "src": format!("assets/{file}"), "alt": name(item) }));
            continue;
        }
        let shade = look.own(item).or((item.kind == ItemKind::Note).then(|| look.of(item)));
        // Only the fill keeps the board's colour, since the deck's pack has the others.
        let (fill, line) = match item.kind {
            ItemKind::Text => ("none", "none"),
            _ => (shade.map_or("background", |shade| &shade.fill), "structure"),
        };
        out.push(json!({ "id": ids[&*item.id], "name": name(item), "box": place(&boxed(rect)),
            "type": "shape", "shape": shape(item).0, "text": words(outline, item),
            "style": { "fill": fill, "line": line, "color": "text", "size": size,
                "align": "center", "anchor": "middle" } }));
    }
    out.extend(labels);
    Some(out)
}

/// What the picture that an item is is called in the deck.
fn image<'a>(item: &Item, images: &'a BTreeMap<String, String>) -> Option<&'a String> {
    let src = item.src.as_deref().filter(|_| item.kind == ItemKind::Image);
    src.and_then(|src| images.get(src))
}

/// Steps as points with a number each, for when they are too many to draw. Each says which come after
/// it, unless that is only the next one.
fn listed(outline: &Outline, part: &Part) -> Vec<String> {
    let mut out = Vec::new();
    for steps in &part.steps {
        let first = out.len() + 1;
        let is_line = steps.is_line();
        for (n, item) in steps.items.iter().enumerate() {
            let to = steps.from(&item.id).filter(|_| !is_line).filter_map(|arrow| {
                let at = steps.items.iter().position(|to| Some(&*to.id) == end(arrow))?;
                let says = plain(&arrow.text);
                let says = if says.is_empty() { says } else { format!(" ({says})") };
                Some(format!("{}{says}", first + at))
            });
            let to = to.collect::<Vec<_>>().join(", ");
            let to = if to.is_empty() { to } else { format!(" → {to}") };
            let words = words(outline, item).replace('\n', " · ");
            out.push(format!("{}. {words}{to}", first + n));
        }
    }
    out
}

/// The words on an arrow, in the middle of the line that a deck draws between two boxes.
fn label(arrow: &Item, a: &Rect, b: &Rect, id: &str) -> Value {
    let across = (b.x - a.right()).max(a.x - b.right());
    let down = (b.y - a.bottom()).max(a.y - b.bottom());
    let middle = if across >= down {
        let (from, to) = if b.center().0 >= a.center().0 { (a, b) } else { (b, a) };
        ((from.right() + to.x) / 2.0, (a.center().1 + b.center().1) / 2.0)
    } else {
        let (from, to) = if b.center().1 >= a.center().1 { (a, b) } else { (b, a) };
        ((a.center().0 + b.center().0) / 2.0, (from.bottom() + to.y) / 2.0)
    };
    let text = plain(&arrow.text);
    // Between two shapes beside each other it has only the gap, and a line of either shows on.
    let most = if across >= down { (across - 0.3).max(0.6) } else { 2.0 };
    let longest = text.split(' ').map(|word| word.chars().count()).max().unwrap_or(0);
    let long = |letters: usize| letters as f64 * inches(LABEL.1 * LETTER) + 0.05;
    let wide = long(text.chars().count()).min(most.max(long(longest)));
    let high = rows(&text, wide, LABEL.1) as f64 * inches(LABEL.1 * LINE) + 2.0 * INSET;
    let wide = wide + 2.0 * INSET;
    // Between two that are level it stands on the line, which is too short to have it in the middle.
    let level = across >= down && (a.center().1 - b.center().1).abs() < 0.05;
    let up = if level { high } else { high / 2.0 };
    let at = Rect::new(middle.0 - wide / 2.0, middle.1 - up, wide, high);
    json!({ "id": id, "name": text, "box": place(&at), "type": "shape",
        "shape": "rect", "text": text, "style": { "fill": "background", "color": "text",
            "size": LABEL.0, "align": "center", "anchor": "middle" } })
}

/// The parts that a deck shows as a picture, by their places: what is drawn by hand, and steps that
/// are too many for one slide.
pub fn pictured(outline: &Outline) -> Vec<usize> {
    let needs = |part: &Part| {
        part.strokes > 0
            || (!part.steps.is_empty() && steps(outline, part, &BTreeMap::new()).is_none())
    };
    let parts = outline.parts.iter().enumerate();
    parts.filter(|(_, part)| needs(part)).map(|(at, _)| at).collect()
}

/// A point in as many pieces as it takes for each to fit a slide.
fn pieces(point: &str) -> Vec<String> {
    let mark = if point.starts_with("- ") { "- " } else { "" };
    let mut out = vec![String::new()];
    for word in point.split(' ') {
        let now = out.last_mut().expect("there is one from the start");
        let more = if now.is_empty() { word.to_string() } else { format!("{now} {word}") };
        if now.is_empty() || rows(&more, MAIN.width - 0.3, BODY) <= POINTS {
            *now = more;
        } else {
            out.push(format!("{mark}{word}"));
        }
    }
    out
}

/// What a deck cannot show of a part and the speaker is told: where arrows lead that leave it, and what
/// is stuck on pictures among its steps.
fn told(outline: &Outline, part: &Part) -> Vec<String> {
    let steps = part.steps.iter().flat_map(|steps| &steps.items);
    let votes = steps.clone().filter(|item| item.kind == ItemKind::Image).filter_map(|item| {
        let aside = outline.aside(item);
        (!aside.is_empty()).then(|| format!("- {}: {aside}", name(item)))
    });
    let all = steps.chain(&part.dated).chain(&part.rest);
    let to = all.flat_map(|item| {
        let to = outline.leads(item).into_iter();
        to.map(|to| format!("- {}. {to}", name(item)))
    });
    let own = part.section.into_iter().flat_map(|section| outline.leads(section));
    votes.chain(to).chain(own.map(|to| format!("- {to}"))).collect()
}

/// Whether something of the board is only in what the speaker is told.
pub fn tells(outline: &Outline) -> bool {
    outline.parts.iter().any(|part| !told(outline, part).is_empty())
}

struct Deck<'o> {
    slides: Vec<Slide>,
    images: &'o BTreeMap<String, String>,
}

impl Deck<'_> {
    fn add(&mut self, from: &str, layout: &'static str, title: &str, mut elements: Vec<Value>) {
        let id = design_model::free_name(from, "slide", |id| {
            self.slides.iter().all(|slide| slide.id != format!("s-{id}"))
        });
        elements.insert(
            0,
            json!({ "id": "e-title", "zone": "title", "type": "text", "text": plain(title) }),
        );
        self.slides.push(Slide { id: format!("s-{id}"), layout, elements, notes: None });
    }

    /// Add to what the speaker says at a slide.
    fn tell(&mut self, at: usize, told: &[String]) {
        if let Some(slide) = self.slides.get_mut(at).filter(|_| !told.is_empty()) {
            let told = format!("Also on the board:\n\n{}", told.join("\n"));
            let had = slide.notes.take().map(|had| format!("{had}\n\n")).unwrap_or_default();
            slide.notes = Some(had + &told);
        }
    }

    /// Pictures side by side in `room`, each as large as it can be.
    fn pictures(&self, items: &[(&str, &str, (f64, f64))], room: Rect) -> Vec<Value> {
        let across = if items.len() > 1 && room.width > room.height { 2 } else { 1 };
        let down = items.len().div_ceil(across);
        let gap = 0.3;
        let w = (room.width - gap * (across as f64 - 1.0)) / across as f64;
        let h = (room.height - gap * (down as f64 - 1.0)) / down as f64;
        let each = items.iter().enumerate().map(|(n, (file, alt, size))| {
            let scale = (w / size.0.max(1.0)).min(h / size.1.max(1.0));
            let (wide, high) = (size.0 * scale, size.1 * scale);
            let (col, row) = ((n % across) as f64, (n / across) as f64);
            let x = room.x + col * (w + gap) + (w - wide) / 2.0;
            let y = room.y + row * (h + gap) + (h - high) / 2.0;
            json!({ "id": format!("e-picture-{}", n + 1), "box": place(&Rect::new(x, y, wide, high)),
                "type": "image", "src": format!("assets/{file}"), "alt": alt })
        });
        each.collect()
    }

    fn part(&mut self, outline: &Outline, part: &Part, title: &str, drawn: Option<&Picture>) {
        let from = part.section.map_or(title, |section| &section.id);
        let before = self.slides.len();
        let mut points: Vec<String> = Vec::new();
        // The items that may be pictures to show by themselves.
        let mut pictured: Vec<&Item> = Vec::new();
        if let Some((file, size)) = drawn {
            let alt = format!("{title}, as it is drawn on the board");
            let picture = self.pictures(&[(file, &alt, *size)], MAIN);
            self.add(from, "title-only", title, picture);
            let said = part.steps.iter().flat_map(|steps| &steps.items);
            let said: Vec<String> = said.map(|item| format!("- {}", name(item))).collect();
            if !said.is_empty() {
                self.slides[before].notes = Some(format!("The steps:\n\n{}", said.join("\n")));
            }
        } else if let Some(steps) = steps(outline, part, self.images) {
            self.add(from, "title-only", title, steps);
        } else {
            points = listed(outline, part).iter().flat_map(|step| pieces(step)).collect();
            pictured.extend(part.steps.iter().flat_map(|steps| &steps.items));
        }
        for rows in plan(outline, &part.dated) {
            let widths = json!([0.18, 0.62, 0.2]);
            let table = json!({ "id": "e-plan", "zone": "main", "type": "table", "rows": rows, "widths": widths });
            self.add(from, "table", title, vec![table]);
        }

        pictured.extend(&part.rest);
        let pictures = pictured.iter().filter_map(|item| {
            let rect = item.rect()?;
            Some((image(item, self.images)?.clone(), name(item), (rect.width, rect.height)))
        });
        let pictures: Vec<_> = pictures.collect();
        for item in &part.rest {
            // What a picture is called shows only when there is something said about it.
            if image(item, self.images).is_some() && outline.aside(item).is_empty() {
                continue;
            }
            let words = if item.src.is_some() { name(item) } else { outline.words(item) };
            let aside = outline.aside(item);
            let words = if aside.is_empty() { words } else { format!("{words} ({aside})") };
            let mark = if item.kind == ItemKind::Text { "" } else { "- " };
            points.extend(pieces(&format!("{mark}{}", plain(&words))));
        }
        let pictures: Vec<_> = pictures.iter().map(|(f, a, size)| (&**f, &**a, *size)).collect();
        let half = Rect { width: 5.9, ..MAIN };
        let taken = |points: &[String], wide: f64| -> usize {
            points.iter().map(|point| rows(point, wide - 0.3, BODY)).sum()
        };
        let text = |points: &[String]| json!({ "id": "e-points", "zone": "main", "type": "text", "text": points.join("\n") });
        let mut shown = false;
        if !points.is_empty()
            && (1..=2).contains(&pictures.len())
            && taken(&points, half.width) <= POINTS
        {
            let mut beside = text(&points);
            beside["box"] = place(&half);
            let room = Rect { x: half.right() + 0.33, ..half };
            let mut elements = vec![beside];
            elements.extend(self.pictures(&pictures, room));
            self.add(from, "title-only", title, elements);
            points.clear();
            shown = true;
        }
        let mut left = &points[..];
        while !left.is_empty() {
            let fits = (1..=left.len()).take_while(|n| taken(&left[..*n], MAIN.width) <= POINTS);
            let (now, then) = left.split_at(fits.last().unwrap_or(1));
            self.add(from, "title-only", title, vec![text(now)]);
            left = then;
        }
        for some in pictures.chunks(PICTURES).filter(|_| !shown) {
            let elements = self.pictures(some, MAIN);
            self.add(from, "title-only", title, elements);
        }
        self.tell(before, &told(outline, part));
        // Several slides of one section are told apart by a number.
        for (n, slide) in self.slides[before..].iter_mut().enumerate().skip(1) {
            slide.elements[0]["text"] = json!(format!("{} ({})", plain(title), n + 1));
        }
    }
}

/// Items with dates as the rows of tables that each fit a slide.
fn plan(outline: &Outline, items: &[&Item]) -> Vec<Vec<[String; 3]>> {
    let mut tables: Vec<Vec<[String; 3]>> = Vec::new();
    let mut room = 0.0;
    for item in items {
        let said = outline.said(item);
        let said = if said.is_empty() { said } else { format!(" ({said})") };
        let what = plain(&format!("{}{said}", line(&item.text)));
        let who = plain(item.owner.as_deref().unwrap_or_default());
        let when = when(item);
        let lines = rows(&what, 7.3, BODY).max(rows(&who, 2.2, BODY)).max(rows(&when, 2.0, BODY));
        let lines = lines.max(1);
        let high = lines as f64 * inches(BODY * LINE) + 0.14;
        if room < high {
            tables.push(vec![["When", "What", "Who"].map(String::from)]);
            room = MAIN.height - 0.4;
        }
        room -= high;
        if let Some(table) = tables.last_mut() {
            table.push([plain(&when), what, who]);
        }
    }
    tables
}

/// The board of `outline` as slides. `images` has what the pictures on the board are called in the
/// deck, and `drawn` the pictures of the parts that [`pictured`] names.
pub fn slides(
    outline: &Outline,
    title: &str,
    images: &BTreeMap<String, String>,
    drawn: &BTreeMap<usize, Picture>,
) -> Vec<Slide> {
    let mut deck = Deck { slides: Vec::new(), images };
    let parts: Vec<String> =
        outline.parts.iter().filter(|p| p.section.is_some()).map(|p| p.title.clone()).collect();
    let mut cover = Vec::new();
    if parts.len() > 1 {
        let more = parts.len().saturating_sub(4);
        let mut says = parts[..parts.len() - more].join(", ");
        if more > 0 {
            says += &format!(" and {more} more");
        }
        cover.push(json!({ "id": "e-lede", "zone": "lede", "type": "text", "text": plain(&says) }));
    }
    deck.add("cover", "cover", title, cover);
    for (at, part) in outline.parts.iter().enumerate() {
        let named = if part.title.is_empty() { title } else { &part.title };
        let holds = outline.parts.get(at + 1).is_some_and(|next| next.depth > part.depth);
        if part.is_empty() && !drawn.contains_key(&at) {
            let told = told(outline, part);
            if holds || !told.is_empty() {
                let from = part.section.map_or(named, |section| &section.id);
                deck.add(from, "divider", named, Vec::new());
                deck.tell(deck.slides.len() - 1, &told);
            }
            continue;
        }
        deck.part(outline, part, named, drawn.get(&at));
    }
    deck.slides
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made_up;

    fn made(items: &str) -> Vec<Slide> {
        let board = made_up(items);
        let images = [("assets/form.png".to_string(), "refunds.form.png".to_string())].into();
        slides(&Outline::new(&board, None), "Refunds", &images, &BTreeMap::new())
    }

    fn note(n: usize, more: &str) -> String {
        let (x, y) = (300 * (n % 4), 300 * (n / 4) + 100);
        format!(r#"{{"id":"n{n}","type":"note","x":{x},"y":{y},"width":200,"height":200{more}}}"#)
    }

    #[test]
    fn steps_are_shapes_and_connectors_that_can_be_edited() {
        let out = made(
            r#"
{"id":"how","type":"section","x":0,"y":0,"width":900,"height":300,"text":"How it goes"}
{"id":"ask","type":"shape","x":50,"y":100,"width":200,"height":100,"text":"Ask **now**"}
{"id":"check","type":"shape","x":500,"y":80,"width":220,"height":140,"text":"Right?","shape":"diamond","color":"yellow"}
{"id":"a1","type":"arrow","from":{"item":"ask"},"to":{"item":"check"},"text":"at once","dashed":true}
"#,
        );
        let ids: Vec<&str> = out.iter().map(|slide| &*slide.id).collect();
        assert_eq!(ids, ["s-cover", "s-how"]);
        let all = &out[1].elements;
        let find = |id: &str| all.iter().find(|e| e["id"] == id).unwrap();
        assert_eq!(find("e-title")["text"], "How it goes");
        assert_eq!(find("e-a1")["from"]["element"], "e-ask");
        assert_eq!(find("e-a1")["style"]["dash"], "dash");
        assert_eq!(find("e-check")["shape"], "diamond");
        // Two signs of its markup in a row are kept apart, so the words stay as they are.
        assert!(!find("e-ask")["text"].as_str().unwrap().contains("**"));
        // The label stands on the line between the two, and in the gap.
        let side = |id: &str, key: &str| find(id)["box"][key].as_f64().unwrap();
        let (label, ask, check) = ("e-a1-label", "e-ask", "e-check");
        assert!(side(label, "x") >= side(ask, "x") + side(ask, "w"));
        assert!(side(label, "x") + side(label, "w") <= side(check, "x"));
        for element in all.iter().filter(|e| e["box"].is_object()) {
            let side = |key: &str| element["box"][key].as_f64().unwrap();
            assert!(side("x") >= 0.59 && side("x") + side("w") <= 12.74, "{element}");
            assert!(side("y") >= 1.54 && side("y") + side("h") <= 6.76, "{element}");
        }
    }

    #[test]
    fn many_notes_and_dates_go_on_several_slides_and_none_is_lost() {
        let notes: Vec<String> =
            (0..40).map(|n| note(n, &format!(r#","text":"Note {n}""#))).collect();
        let out = made(&notes.join("\n"));
        assert_eq!(out.len(), 4);
        assert_eq!(out[2].elements[0]["text"], "Refunds (2)");
        let words: String = out[1..]
            .iter()
            .map(|s| format!("{}\n", s.elements[1]["text"].as_str().unwrap()))
            .collect();
        assert_eq!(words.lines().count(), 40);

        let dated = |n| note(n, &format!(r#","text":"Do {n}","date":"2027-01-{:02}""#, n + 1));
        let plan: Vec<String> = (0..20).map(dated).collect();
        let out = made(&plan.join("\n"));
        assert_eq!(out[1].layout, "table");
        let rows = |slide: &Slide| slide.elements[1]["rows"].as_array().unwrap().len() - 1;
        assert_eq!(out[1..].iter().map(rows).sum::<usize>(), 20);
        assert_eq!(out[1].elements[1]["rows"][1], json!(["Jan 1, 2027", "Do 0", ""]));
    }

    #[test]
    fn steps_that_are_too_many_and_have_no_picture_are_points() {
        let arrow = |n: usize| {
            let on = n + 1;
            format!(
                r#"{{"id":"a{n}","type":"arrow","from":{{"item":"n{n}"}},"to":{{"item":"n{on}"}}}}"#
            )
        };
        let notes = (0..100).map(|n| note(n, &format!(r#","text":"Say it once {n}""#)));
        let items: Vec<String> = notes.chain((0..99).map(arrow)).collect();
        let out = made(&items.join("\n"));
        let all: Vec<&str> = out
            .iter()
            .flat_map(|slide| &slide.elements)
            .filter(|e| e["id"] == "e-points")
            .flat_map(|e| e["text"].as_str().unwrap().lines())
            .collect();
        assert_eq!((all.len(), all[99]), (100, "100. Say it once 99"));
    }

    #[test]
    fn a_picture_that_arrows_join_is_a_picture() {
        let out = made(
            r#"
{"id":"a","type":"image","x":0,"y":0,"width":300,"height":200,"src":"assets/form.png","alt":"The form"}
{"id":"b","type":"shape","x":500,"y":0,"width":200,"height":100,"text":"Send"}
{"id":"c","type":"arrow","from":{"item":"a"},"to":{"item":"b"}}
"#,
        );
        let form = out[1].elements.iter().find(|e| e["id"] == "e-a").unwrap();
        assert_eq!(
            (&form["type"], &form["src"]),
            (&json!("image"), &json!("assets/refunds.form.png"))
        );
    }

    #[test]
    fn no_id_is_there_twice_and_arrows_between_sections_are_said() {
        let long = "x".repeat(64);
        let out = made(&format!(
            r#"
{{"id":"s","type":"section","x":0,"y":0,"width":900,"height":300,"text":"Order"}}
{{"id":"title","type":"shape","x":50,"y":100,"width":200,"height":100,"text":"Ask"}}
{{"id":"{long}","type":"shape","x":500,"y":100,"width":200,"height":100,"text":"Get"}}
{{"id":"a1","type":"arrow","from":{{"item":"title"}},"to":{{"item":"{long}"}}}}
{{"id":"r","type":"section","x":0,"y":400,"width":900,"height":300,"text":"Refund"}}
{{"id":"back","type":"note","x":50,"y":460,"width":200,"height":200,"text":"Send it back"}}
{{"id":"a2","type":"arrow","from":{{"item":"{long}"}},"to":{{"item":"back"}},"text":"if late"}}
"#
        ));
        let ids: Vec<&str> = out[1].elements.iter().filter_map(|e| e["id"].as_str()).collect();
        let each: BTreeSet<&&str> = ids.iter().collect();
        assert_eq!(each.len(), ids.len(), "{ids:?}");
        assert!(ids.iter().all(|id| id.len() <= 64), "{ids:?}");
        let notes = out[1].notes.as_deref().unwrap();
        assert!(notes.contains("- Get. if late: leads to Send it back, in Refund"), "{notes}");
    }

    #[test]
    fn an_arrow_from_a_section_with_nothing_in_it_is_said_too() {
        let out = made(
            r#"
{"id":"a","type":"section","x":0,"y":0,"width":400,"height":300,"text":"First"}
{"id":"b","type":"section","x":600,"y":0,"width":400,"height":300,"text":"Then"}
{"id":"n","type":"note","x":650,"y":50,"width":200,"height":200,"text":"Say it"}
{"id":"c","type":"arrow","from":{"item":"a"},"to":{"item":"b"},"text":"after a week"}
"#,
        );
        assert!(out[1].notes.as_deref().unwrap().contains("after a week: leads to Then"));
    }

    #[test]
    fn a_text_that_is_too_long_for_a_slide_goes_on_on_the_next() {
        let words = "word ".repeat(1200);
        let items = format!(
            r#"{{"id":"t","type":"text","x":0,"y":0,"width":900,"height":900,"text":"{words}"}}"#
        );
        let out = made(&items);
        let points = out.iter().flat_map(|s| &s.elements).filter(|e| e["id"] == "e-points");
        let texts: Vec<&str> = points.map(|e| e["text"].as_str().unwrap()).collect();
        assert!(texts.len() > 1);
        assert!(texts.iter().all(|text| rows(text, MAIN.width - 0.3, BODY) <= POINTS));
        assert_eq!(texts.iter().map(|text| text.split(' ').count()).sum::<usize>(), 1200);
    }

    #[test]
    fn what_cannot_be_read_as_shapes_is_a_picture() {
        let mut items: Vec<String> =
            (0..120).map(|n| note(n, &format!(r#","text":"Step {n}""#))).collect();
        items.extend((1..120).map(|n| {
            format!(
                r#"{{"id":"a{n}","type":"arrow","from":{{"item":"n{}"}},"to":{{"item":"n{n}"}}}}"#,
                n - 1
            )
        }));
        let board = made_up(&items.join("\n"));
        let outline = Outline::new(&board, None);
        assert_eq!(pictured(&outline), [0]);
        let drawn = [(0, ("all.png".to_string(), (1100.0, 9100.0)))].into();
        let out = slides(&outline, "Refunds", &BTreeMap::new(), &drawn);
        assert_eq!(out[1].elements[1]["src"], "assets/all.png");
        assert!(out[1].notes.as_ref().unwrap().contains("- Step 119"));
    }
}
