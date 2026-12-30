//! A PDF with a page for each artboard. What shows is drawn as shapes, so it stays sharp and needs no
//! fonts. Over it lie the same words, unseen, so that they can be searched and copied, and the links.

use std::collections::{BTreeMap, HashMap};

use canvas_look::{Is, Picture, Run};
use pdf_writer::types::{ActionType, AnnotationType, TextRenderingMode, UnicodeCmap};
use pdf_writer::writers::Destination;
use pdf_writer::{Chunk, Content, Finish, Name, Pdf, Rect, Ref, Str, TextStr};
use svg2pdf::{ConversionOptions, usvg};

use super::slides::is_leftward;

/// Points in a CSS pixel.
const POINT: f32 = 0.75;
/// The longest side a page may have, in points.
const SIDE: f32 = 14_400.0;
/// How wide each unseen letter is, in thousandths of its size.
const LETTER: f32 = 500.0;
/// How much sharper than the screen effects are that have no shapes, such as a blur.
const EFFECTS: f32 = 2.0;

pub(super) struct Page<'a> {
    pub name: &'a str,
    /// Drawn with its parts and shapes.
    pub picture: &'a Picture,
    /// Pixels of the picture for each CSS pixel, which are fewer when it would be too large.
    pub scale: f32,
    pub links: Vec<Link>,
}

/// Where a link leads.
#[derive(Clone, PartialEq)]
pub(super) enum To {
    /// The page with this number, from 0.
    Page(usize),
    /// An address on the web, of a mail or of a phone.
    Address(String),
}

/// A place on a page that leads to another, or to an address.
pub(super) struct Link {
    /// Left, top, width and height, in CSS pixels.
    pub area: [f32; 4],
    pub to: To,
    /// The element it is on, when it is not the whole page.
    pub element: Option<String>,
}

/// The codes of the letters in the unseen fonts, each of which has at most 255.
#[derive(Default)]
struct Letters(BTreeMap<char, usize>);

impl Letters {
    fn new(pages: &[Page]) -> Self {
        let runs = pages.iter().flat_map(|page| runs(page.picture));
        let mut all: BTreeMap<char, usize> =
            runs.flat_map(|run| run.text.chars()).map(|letter| (letter, 0)).collect();
        for (at, code) in all.values_mut().enumerate() {
            *code = at;
        }
        Self(all)
    }

    /// The number of the font and the code in it.
    fn code(&self, letter: char) -> (usize, u8) {
        let at = self.0.get(&letter).copied().unwrap_or_default();
        (at / 255, (at % 255) as u8 + 1)
    }

    /// The letters of each font, in the order of their codes.
    fn fonts(&self) -> Vec<Vec<char>> {
        let all: Vec<char> = self.0.keys().copied().collect();
        all.chunks(255).map(<[char]>::to_vec).collect()
    }
}

fn runs(picture: &Picture) -> impl Iterator<Item = &Run> {
    picture.parts.iter().flat_map(|part| match &part.is {
        // Letters on a slant would be marked somewhere else than they are.
        Is::Text { runs, .. } if !part.turned => runs.as_slice(),
        _ => &[],
    })
}

pub(super) fn write(title: &str, pages: &[Page]) -> Result<Vec<u8>, String> {
    let mut next = Ref::new(1);
    let (catalog, tree, info, outline) = (next.bump(), next.bump(), next.bump(), next.bump());
    let ids: Vec<Ref> = pages.iter().map(|_| next.bump()).collect();
    let marks: Vec<Ref> = pages.iter().map(|_| next.bump()).collect();
    let letters = Letters::new(pages);
    let fonts: Vec<(Ref, String)> =
        (0..letters.fonts().len()).map(|n| (next.bump(), format!("F{n}"))).collect();

    let mut pdf = Pdf::new();
    pdf.catalog(catalog).pages(tree).outlines(outline);
    pdf.pages(tree).kids(ids.iter().copied()).count(ids.len() as i32);
    pdf.document_info(info).title(TextStr(title)).creator(TextStr("design-canvas"));
    let heights: Vec<f32> = pages.iter().map(|page| size(page).1).collect();

    for (n, page) in pages.iter().enumerate() {
        let (width, height, points) = size(page);
        let drawn = next.bump();
        let drawn = draw(page, &mut pdf, &mut next).map(|made| made.unwrap_or(drawn))?;
        let text = next.bump();
        pdf.stream(text, &content(page, (width, height, points), &letters, &fonts));

        let mut links = Vec::new();
        for Link { area: [x, y, w, h], to, .. } in &page.links {
            let id = next.bump();
            let mut link = pdf.annotation(id);
            link.subtype(AnnotationType::Link).border(0.0, 0.0, 0.0, None);
            let (left, top) = (x * points, height - y * points);
            link.rect(Rect::new(left, top - h * points, left + w * points, top));
            match to {
                To::Page(to) => whole(
                    link.action().action_type(ActionType::GoTo).destination(),
                    ids[*to],
                    heights[*to],
                ),
                To::Address(to) => {
                    link.action().action_type(ActionType::Uri).uri(Str(to.as_bytes()));
                }
            }
            links.push(id);
        }

        let mut out = pdf.page(ids[n]);
        out.parent(tree).media_box(Rect::new(0.0, 0.0, width, height)).contents(text);
        out.annotations(links);
        let mut resources = out.resources();
        resources.x_objects().pair(Name(b"Drawn"), drawn);
        let mut named = resources.fonts();
        for (id, name) in &fonts {
            named.pair(Name(name.as_bytes()), *id);
        }
    }

    for (n, page) in pages.iter().enumerate() {
        let mut mark = pdf.outline_item(marks[n]);
        mark.parent(outline).title(TextStr(page.name));
        if n > 0 {
            mark.prev(marks[n - 1]);
        }
        if let Some(after) = marks.get(n + 1) {
            mark.next(*after);
        }
        whole(mark.dest(), ids[n], heights[n]);
    }
    if let (Some(first), Some(last)) = (marks.first(), marks.last()) {
        pdf.outline(outline).first(*first).last(*last).count(marks.len() as i32);
    }
    for ((id, _), letters) in fonts.iter().zip(letters.fonts()) {
        unseen(&mut pdf, *id, &letters, &mut next);
    }
    Ok(pdf.finish())
}

/// The top of a page, at the size the reader has now.
fn whole(to: Destination, page: Ref, height: f32) {
    to.page(page).xyz(0.0, height, None);
}

/// The width and height of a page in points, and the points in a CSS pixel.
fn size(page: &Page) -> (f32, f32, f32) {
    let [width, height] = [page.picture.width, page.picture.height].map(|n| n as f32 / page.scale);
    let points = POINT.min(SIDE / width.max(height));
    (width * points, height * points, points)
}

/// Put what the page shows into the file. Gives its name there.
fn draw(page: &Page, pdf: &mut Pdf, next: &mut Ref) -> Result<Option<Ref>, String> {
    let failed = |why: String| format!("`{}` could not be written as shapes: {why}", page.name);
    let svg = page.picture.svg.as_deref().unwrap_or_default();
    let tree = usvg::Tree::from_str(svg, &usvg::Options::default());
    let tree = tree.map_err(|e| failed(e.to_string()))?;
    let how = ConversionOptions { raster_scale: EFFECTS, embed_text: false, ..Default::default() };
    let (chunk, id): (Chunk, Ref) =
        svg2pdf::to_chunk(&tree, how).map_err(|e| failed(e.to_string()))?;
    let mut names = HashMap::new();
    let chunk = chunk.renumber(|old| *names.entry(old).or_insert_with(|| next.bump()));
    pdf.extend(&chunk);
    Ok(names.get(&id).copied())
}

fn content(
    page: &Page,
    (width, height, points): (f32, f32, f32),
    letters: &Letters,
    fonts: &[(Ref, String)],
) -> Vec<u8> {
    let mut out = Content::new();
    out.save_state();
    out.transform([width, 0.0, 0.0, height, 0.0, 0.0]);
    out.x_object(Name(b"Drawn"));
    out.restore_state();
    out.begin_text();
    out.set_text_rendering_mode(TextRenderingMode::Invisible);
    for run in runs(page.picture) {
        let count = run.text.chars().count() as f32;
        let [x, y, w, h] = run.area.map(|length| length * points);
        let size = run.size * points;
        if count == 0.0 || w <= 0.0 || size <= 0.0 {
            continue;
        }
        // Every letter is as wide as the others, and together they are as wide as the run.
        out.set_horizontal_scaling(100.0 * w / (count * size * LETTER / 1000.0));
        out.set_text_matrix([1.0, 0.0, 0.0, 1.0, x, height - y - h / 2.0 - size * 0.35]);
        let mut codes: Vec<(usize, Vec<u8>)> = Vec::new();
        for letter in as_placed(&run.text) {
            let (font, code) = letters.code(letter);
            match codes.last_mut().filter(|(last, _)| *last == font) {
                Some((_, codes)) => codes.push(code),
                None => codes.push((font, vec![code])),
            }
        }
        for (font, codes) in codes {
            out.set_font(Name(fonts[font].1.as_bytes()), size);
            out.show(Str(&codes));
        }
    }
    out.end_text();
    out.finish().to_vec()
}

/// The letters of a run from left to right. Whatever reads the file turns those of a script that is
/// read the other way around again.
fn as_placed(text: &str) -> Vec<char> {
    let letters: Vec<char> = text.chars().collect();
    if !letters.iter().any(|c| is_leftward(*c)) {
        return letters;
    }
    // Numbers and words of other scripts in between are not turned.
    let stays = |c: char| c.is_alphanumeric() && !is_leftward(c);
    let mut out = Vec::with_capacity(letters.len());
    let mut end = letters.len();
    while end > 0 {
        let mut start = end - 1;
        if stays(letters[start]) {
            while start > 0 {
                // With what is in a number, such as a point, or between two such words.
                let Some(before) = letters[..start].iter().rposition(|c| c.is_alphanumeric())
                else {
                    break;
                };
                let (a, b) = (letters[before], letters[start]);
                let between = &letters[before + 1..start];
                let number =
                    between.len() < 2 && between.iter().all(|c| ".,:/\u{66b}\u{66c}".contains(*c));
                let words = a.is_alphabetic() && b.is_alphabetic();
                if !stays(a)
                    || !(between.is_empty() || words || a.is_numeric() && b.is_numeric() && number)
                {
                    break;
                }
                start = before;
            }
        }
        out.extend_from_slice(&letters[start..end]);
        end = start;
    }
    out
}

/// A font whose letters draw nothing, with the text that each stands for.
fn unseen(pdf: &mut Pdf, id: Ref, letters: &[char], next: &mut Ref) {
    let (empty, map) = (next.bump(), next.bump());
    let last = letters.len() as u8;
    let mut font = pdf.type3_font(id);
    font.bbox(Rect::new(0.0, 0.0, LETTER, 1000.0));
    font.matrix([0.001, 0.0, 0.0, 0.001, 0.0, 0.0]);
    font.first_char(1).last_char(last).widths(letters.iter().map(|_| LETTER));
    font.char_procs().pair(Name(b"e"), empty);
    font.encoding_custom().differences().consecutive(1, letters.iter().map(|_| Name(b"e")));
    font.to_unicode(map);
    font.finish();

    let mut nothing = Content::new();
    nothing.start_color_glyph(LETTER);
    pdf.stream(empty, &nothing.finish());

    let system = pdf_writer::types::SystemInfo {
        registry: Str(b"Adobe"),
        ordering: Str(b"UCS"),
        supplement: 0,
    };
    let mut texts = UnicodeCmap::new(Name(b"Letters"), system);
    for (n, letter) in letters.iter().enumerate() {
        texts.pair(n as u8 + 1, *letter);
    }
    pdf.cmap(map, &texts.finish());
}

#[cfg(test)]
mod tests {
    use super::as_placed;

    #[test]
    fn letters_lie_in_the_file_as_they_do_on_the_page() {
        let placed = |text: &str| as_placed(text).into_iter().collect::<String>();
        assert_eq!(placed("Plain 24"), "Plain 24");
        assert_eq!(placed("\u{5d0}\u{5d1} \u{5d2}."), ".\u{5d2} \u{5d1}\u{5d0}");
        assert_eq!(placed("\u{5d0}\u{5d1} 24"), "24 \u{5d1}\u{5d0}");
        assert_eq!(placed("\u{5d0} 3.14."), ".3.14 \u{5d0}");
        assert_eq!(placed("\u{5d0} on time \u{5d1}"), "\u{5d1} on time \u{5d0}");
        assert_eq!(placed("\u{662}\u{660}"), "\u{662}\u{660}");
        assert_eq!(placed("\u{639} \u{662}\u{660}"), "\u{662}\u{660} \u{639}");
    }
}
