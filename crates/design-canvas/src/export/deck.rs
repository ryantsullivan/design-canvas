//! Slides for deck-canvas: a deck folder with the files it reads, in which words are text, plain boxes
//! are shapes and the rest lies there as pictures. Lengths are inches on its page.

use std::collections::BTreeMap;

use canvas_look::{Align, Area, Is, Look, Part, Rgba};
use serde_json::{Value, json};

use super::Made;
use super::slides::{
    Cuts, From, Slide, arrange, edges, hyphened, indented, is_apart, is_back, lines, over, spare,
    title, upright,
};

/// The page of a deck.
const PAGE: (f64, f64) = (13.333, 7.5);
/// The pack every deck-canvas has.
const PACK: &str = "neutral";

/// How an artboard lies on the page.
#[derive(Clone, Copy)]
struct Fit {
    scale: f64,
    left: f64,
    top: f64,
}

fn round(n: f64, to: f64) -> f64 {
    (n * to).round() / to
}

impl Fit {
    fn new((width, height): (f64, f64)) -> Self {
        let scale = (PAGE.0 / width).min(PAGE.1 / height);
        let room = |page: f64, side: f64| (page - side * scale) / 2.0;
        Self { scale, left: room(PAGE.0, width), top: room(PAGE.1, height) }
    }

    fn place(&self, [x, y, w, h]: Area) -> Value {
        let long = |pixels: f32| f64::from(pixels) * self.scale;
        json!({
            "x": round(self.left + long(x), 1000.0),
            "y": round(self.top + long(y), 1000.0),
            "w": round(long(w), 1000.0),
            "h": round(long(h), 1000.0),
        })
    }

    /// The size of letters in points.
    fn points(&self, pixels: f32) -> f64 {
        round(f64::from(pixels) * self.scale * 72.0, 10.0)
    }
}

fn hex([r, g, b, _]: Rgba) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// Text as it stands in a deck, where some signs are markup.
fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        if matches!(c, '*' | '[' | '{') && out.ends_with(c) {
            // A sign that is not seen keeps the two apart.
            out.push('\u{2060}');
        }
        out.push(if matches!(c, '\n' | '\r' | '\t') { ' ' } else { c });
    }
    out
}

/// The shape a box is there, when it has one. Its corners are as round as a deck has them.
fn shape(part: &Part, look: &Look) -> Option<&'static str> {
    let short = part.area[2].min(part.area[3]);
    let long = part.area[2].max(part.area[3]);
    let round = look.radius / short.max(1.0);
    let clear = |rgba: Rgba| rgba[3] < 255;
    let shows = look.fill[3] > 0 || look.border.is_some();
    if look.gradient.is_some()
        || (look.fill[3] > 0 && clear(look.fill))
        || look.border.is_some_and(|(_, rgba)| clear(rgba))
        || look.sides.iter().flatten().flatten().any(|(_, rgba)| clear(*rgba))
        // It may be all that sets the box off from what is under it.
        || (look.shadow.is_some() && look.border.is_none())
        || (!shows && look.sides.is_none())
    {
        return None;
    }
    match round {
        ..0.08 => Some("rect"),
        ..0.3 => Some("roundRect"),
        _ if round > 0.49 && long - short < 1.0 => Some("ellipse"),
        _ => None,
    }
}

/// The words of one block in the markup of a deck, and their place and style. They are in `colour`.
fn words(part: &Part, fit: Fit, colour: Rgba) -> (Area, String, Value) {
    let Is::Text { align, runs } = &part.is else { unreachable!("only text has words") };
    let [mut x, y, mut w, h] = part.area;
    let lines = lines(runs);
    let (y, h) = upright(&lines, (y, h));
    let several = lines.len() > 1;
    if let [line] = &lines[..] {
        (x, w) = line.extent();
    }
    // One line would wrap there when its letters come out wider.
    let more = if several { spare(&lines, w) } else { w * 0.2 + 4.0 };
    let size = runs.iter().map(|run| run.size).fold(0.0, f32::max);
    // Lines there are 1.2 times as high as the letters, and a design may have them closer.
    let rows = lines.len() + lines.iter().map(|line| line.empty).sum::<usize>();
    let high = h.max(size * 1.3 * rows as f32);
    let y = y - (high - h) / 2.0;
    let (align, left) = match align {
        Align::Center => ("center", more / 2.0),
        Align::Right => ("right", more),
        _ => ("left", 0.0),
    };
    let mut text = String::new();
    let mut bold = false;
    for (at, line) in lines.iter().enumerate() {
        let mut row = String::new();
        for (n, run) in line.runs.iter().enumerate() {
            let heavy = run.weight >= 600.0;
            let words = if n == 0 { plain(&indented(&run.text)) } else { plain(&run.text) };
            if n > 0 && is_apart(line.runs[n - 1], run) {
                row.push(' ');
            }
            if words.trim().is_empty() {
                row.push_str(&words);
                continue;
            }
            if heavy != bold {
                // The space goes outside, so that the words are what is marked.
                let lead = words.len() - words.trim_start().len();
                if bold {
                    let kept = row.trim_end().len();
                    row.insert_str(kept, "**");
                    row.push_str(&words);
                } else {
                    row.push_str(&words[..lead]);
                    row.push_str("**");
                    row.push_str(&words[lead..]);
                }
                bold = heavy;
            } else {
                row.push_str(&words);
            }
        }
        let last = at + 1 == lines.len();
        if line.ends && bold {
            row.truncate(row.trim_end().len());
            row.push_str("**");
            bold = false;
        }
        let spaced = row.ends_with(' ') || !hyphened(&row);
        let row = row.trim_matches(' ');
        if row.starts_with("- ") {
            text.push('\u{2060}');
        }
        text.push_str(row);
        if !last && line.ends {
            text.push_str(&"\n".repeat(1 + line.empty));
        } else if !last && spaced {
            text.push(' ');
        }
    }
    let style = json!({
        "color": hex(colour),
        "size": fit.points(size),
        "align": align,
        "anchor": "middle",
    });
    ([x - left, y, w + more, high], text, style)
}

/// The elements of one slide, and the pictures they show.
fn slide(slide: &Slide, media: &mut BTreeMap<String, Vec<u8>>) -> Result<Vec<Value>, String> {
    let fit = Fit::new(slide.size);
    let mut cuts = Cuts::new(slide);
    // A box that a deck has no shape for is a picture there.
    let odd = |part: &Part| matches!(&part.is, Is::Box(look) if shape(part, look).is_none());
    let parts = arrange(&slide.picture.parts, slide.size, odd, |words| cuts.shows(words))?;
    let title = title(&parts, &slide.nesting);
    let mut elements: Vec<Value> = Vec::new();
    for (at, (part, from)) in parts.iter().enumerate() {
        let id = format!("e-{}", elements.len() + 1);
        let called = slide.nesting.called(part);
        let name = called.name.as_str();
        match (*from, &part.is) {
            (From::Picture(only), _) => {
                if let Some((file, bytes, area)) = cuts.cut(only, part)? {
                    elements.push(json!({
                        "id": id, "name": name, "box": fit.place(area), "type": "image",
                        "src": format!("assets/{file}"), "alt": called.alt.clone().unwrap_or_default(),
                    }));
                    media.insert(file, bytes);
                }
            }
            (_, Is::Text { runs, .. }) => {
                let Some(run) = runs.iter().find(|run| run.colour[3] > 0) else { continue };
                let colour = match run.colour {
                    [.., 255] => run.colour,
                    // A deck has no words that can be seen through.
                    faded => over(faded, cuts.behind(part.shown)?),
                };
                let (area, text, style) = words(part, fit, colour);
                let mut element = json!({ "id": id, "name": name, "box": fit.place(area),
                    "type": "text", "text": text, "style": style });
                // A title is always bold there.
                if title == Some(at) && runs.iter().all(|run| run.weight >= 600.0) {
                    element["id"] = json!("e-title");
                    element["zone"] = json!("title");
                }
                elements.push(element);
            }
            (_, Is::Box(look)) if is_back(part, look, slide.size) => {
                // The page there is white, and a slide of another shape has room beside it.
                if look.fill != [255; 4] || !elements.is_empty() {
                    elements.push(
                        json!({ "id": id, "name": name, "type": "shape", "shape": "rect",
                        "box": { "x": 0, "y": 0, "w": PAGE.0, "h": PAGE.1 },
                        "style": { "fill": hex(look.fill) } }),
                    );
                }
            }
            (_, Is::Box(look)) => {
                let Some(shape) = shape(part, look) else { continue };
                if look.fill[3] > 0 || look.border.is_some() {
                    let fill = if look.fill[3] > 0 { hex(look.fill) } else { "none".into() };
                    let mut style = json!({ "fill": fill });
                    if let Some((_, rgba)) = look.border {
                        style["line"] = json!(hex(rgba));
                    }
                    elements.push(json!({ "id": id, "name": name, "box": fit.place(part.shown),
                        "type": "shape", "shape": shape, "style": style }));
                }
                for (area, rgba) in edges(part, look) {
                    elements.push(json!({ "id": format!("e-{}", elements.len() + 1),
                        "name": format!("{name}, line"), "box": fit.place(area), "type": "shape",
                        "shape": "rect", "style": { "fill": hex(rgba) } }));
                }
            }
            (_, Is::Picture) => unreachable!("an image is always a picture"),
        }
    }
    Ok(elements)
}

fn file(name: String, value: &Value) -> Made {
    let mut text = serde_json::to_string_pretty(value).unwrap_or_default();
    text.push('\n');
    Made { name, bytes: text.into_bytes() }
}

/// What a deck is made of: each slide's id, layout and elements, and its speaker notes.
type Slides<'a> = Vec<(String, &'static str, Vec<Value>, Option<&'a str>)>;

fn deck(title: &str, slides: Slides) -> Vec<Made> {
    let ids: Vec<&String> = slides.iter().map(|(id, ..)| id).collect();
    let pack = json!({ "name": PACK });
    let head = json!({ "version": 1, "title": title, "pack": pack, "slides": ids });
    let mut made = vec![file("deck.json".into(), &head)];
    for (id, layout, elements, notes) in &slides {
        let slide = json!({ "id": id, "layout": layout, "elements": elements });
        made.push(file(format!("slides/{id}.json"), &slide));
        if let Some(notes) = notes {
            let notes = format!("{}\n", notes.trim_end());
            made.push(Made { name: format!("notes/{id}.md"), bytes: notes.into_bytes() });
        }
    }
    made
}

/// The id of an artboard's slide, which has no more than 64 characters.
fn slide_id(artboard: &str) -> String {
    if artboard.len() > 62 { artboard.into() } else { format!("s-{artboard}") }
}

/// The files of a deck with an artboard on each slide. `ids` are those of the artboards.
pub(super) fn write(name: &str, ids: &[&str], slides: &[Slide]) -> Result<Vec<Made>, String> {
    let mut media = BTreeMap::new();
    let mut all = Vec::new();
    for (id, one) in ids.iter().zip(slides) {
        let elements = slide(one, &mut media)?;
        let titled = elements.iter().any(|element| element["zone"] == "title");
        let layout = if titled { "title-only" } else { "blank" };
        all.push((slide_id(id), layout, elements, one.notes));
    }
    let mut made = deck(name, all);
    let media = media.into_iter();
    made.extend(media.map(|(name, bytes)| Made { name: format!("assets/{name}"), bytes }));
    Ok(made)
}

/// The files of a deck whose slides are laid out already.
pub(super) fn laid_out(title: &str, slides: &[board_convert::Slide]) -> Vec<Made> {
    let slides = slides.iter().map(|slide| {
        (slide.id.clone(), slide.layout, slide.elements.clone(), slide.notes.as_deref())
    });
    deck(title, slides.collect())
}

/// The same with each artboard as one live block, which shows the design in `path` as it is.
pub(super) fn live(
    name: &str,
    path: &str,
    boards: &[(&str, (f64, f64))],
    notes: &BTreeMap<String, String>,
) -> Vec<Made> {
    let slides = boards.iter().map(|(id, size)| {
        let fit = Fit::new(*size);
        let whole = fit.place([0.0, 0.0, size.0 as f32, size.1 as f32]);
        let block = json!({ "id": "e-design", "box": whole, "type": "embed", "kind": crate::module::KIND,
            "src": path, "view": id });
        (slide_id(id), "blank", vec![block], notes.get(*id).map(String::as_str))
    });
    deck(name, slides.collect())
}
