//! How large an item has to be for its words. The page measures them in its own type, so this goes by how wide
//! each of its letters is, and is a little generous.

use design_model::{Item, ItemKind, Rect, Shape};

use crate::letters::{LETTERS, letter_width};

/// The height of a line, at the size boards are set in.
const LINE: f64 = 24.0;
/// The size boards are set in.
pub(crate) const SIZE: f64 = 16.0;
/// The widest word for which a shape gets wider.
const WHOLE: f64 = 240.0;
/// So much wider a line would have to be for its words to be on the next one for certain.
const SURE: f64 = 1.15;
/// The longest line that is easy to read, in heights of its letters.
const EASY: f64 = 30.0;
/// The space between the words and the edge of a note or a shape, on each side.
const INSET: f64 = 16.0;

/// The height of a line of words of a size.
pub fn line_of(size: f64) -> f64 {
    if size == SIZE { LINE } else { (size * 27.0 / 20.0).round() }
}

/// How high the words of an item are in lines of this width, at the size they are set to.
pub fn words_height(item: &Item, text: &str, width: f64) -> f64 {
    let size = item.words_size().unwrap_or(SIZE);
    lines(text, width * SIZE / size / heavy(item)) as f64 * line_of(size)
}

/// Whether the words of a note got smaller to stay in it, and `now` still has room for its words that way. Then
/// the note has the size that somebody wants it to have.
pub fn stays_small(was: &Item, now: &Item) -> bool {
    let fits = |item: &Item, size: f64| {
        let Some(rect) = item.rect() else { return false };
        let set = Item { font_size: Some(size), ..item.clone() };
        let foot = if item.owner.is_some() || item.date.is_some() { LINE } else { 0.0 };
        words_height(&set, &item.text, rect.width - 2.0 * INSET) + foot + 2.0 * INSET <= rect.height
    };
    let own = |item: &Item| item.kind == ItemKind::Note && item.words_size().is_none();
    own(was) && own(now) && !fits(was, SIZE) && fits(now, LETTERS.sizes[0])
}

/// Give an item the height its words need, and a longer text a wider item first. It never gets
/// smaller.
pub fn fit_text(item: &mut Item) {
    let Some(rect) = item.rect() else { return };
    // How much of the item's width and height there is for words.
    let (across, down): (f64, f64) = match (&item.kind, &item.shape) {
        (ItemKind::Note, _) => (1.0, 1.0),
        (ItemKind::Text, _) => (1.0, 1.0),
        (ItemKind::Shape, Some(Shape::Diamond | Shape::Triangle)) => (0.5, 0.5),
        (ItemKind::Shape, Some(Shape::Ellipse)) => (0.7, 0.7),
        (ItemKind::Shape, Some(Shape::Parallelogram | Shape::Hexagon)) => (0.75, 1.0),
        (ItemKind::Shape, Some(Shape::Cylinder)) => (1.0, 0.7),
        (ItemKind::Shape, _) => (1.0, 1.0),
        _ => return,
    };
    let inset = if item.kind == ItemKind::Text { 0.0 } else { 2.0 * INSET };
    // The owner and the date have a line of their own.
    let more = if item.owner.is_some() || item.date.is_some() { LINE } else { 0.0 };
    let height =
        |width: f64| (words_height(item, &item.text, width * across - inset) + more + inset) / down;
    let mut to = rect;
    // A word in a shape, or one that was given a size, does not break, unless it is as long as a web address.
    if item.kind == ItemKind::Shape || item.words_size().is_some() {
        let size = item.words_size().unwrap_or(SIZE);
        let most = if item.words_size().is_some() { f64::MAX } else { WHOLE };
        let words = item.text.split_whitespace().map(width).filter(|w| *w <= most);
        let longest = words.fold(0.0, f64::max);
        let need = (longest * size / SIZE * heavy(item) + inset) / across;
        to.width = to.width.max(need.ceil()).min(20_000.0);
    }
    // Up to twice as wide, while it would be taller than it is wide.
    while height(to.width) > to.height.max(to.width) && to.width < rect.width * 2.0 {
        to.width += 40.0;
    }
    to.height = to.height.max(height(to.width).ceil()).min(20_000.0);
    // A shape stays in line with what is above and below it.
    if item.kind == ItemKind::Shape {
        to.x -= ((to.width - rect.width) / 2.0).round();
    }
    if to != rect {
        item.set_rect(to);
    }
}

/// Make words that have no edge as wide as their longest line, so that a heading stays on one. A line that would
/// be long to read wraps.
pub fn widen_text(item: &mut Item) {
    let Some(rect) = item.rect().filter(|_| item.kind == ItemKind::Text) else { return };
    let size = item.words_size().unwrap_or(SIZE);
    let longest = item.text.lines().map(width).fold(0.0, f64::max) * heavy(item);
    if longest <= EASY * SIZE {
        let need = (longest * size / SIZE).ceil() + 1.0;
        item.set_rect(Rect { width: rect.width.max(need), ..rect });
    }
}

/// The size of an arrow's label.
pub(crate) fn label_size(text: &str) -> Option<(f64, f64)> {
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    let width = text.lines().map(width).fold(0.0, f64::max).min(180.0);
    Some((width + 16.0, lines(text, 180.0) as f64 * LINE))
}

/// How much wider the words of an item are than usual ones, when any of them is bold.
fn heavy(item: &Item) -> f64 {
    if item.is_bold() || !item.bold_in().is_empty() { LETTERS.bold } else { 1.0 }
}

/// How wide words are at the size boards are set in, and no less than on the page.
fn width(text: &str) -> f64 {
    text.chars().map(letter_width).sum::<f64>() * SIZE / LETTERS.fills
}

/// How many lines `text` takes when its words wrap at `room`.
pub fn lines(text: &str, room: f64) -> usize {
    text.lines().map(|line| pieces(line, room).len()).sum()
}

/// About how wide the longest line of `text` is when its words wrap at `room`.
pub fn widest(text: &str, room: f64) -> f64 {
    let of = |line: &str| {
        let mut starts = pieces(line, room);
        starts.push(line.len());
        let long = starts.windows(2).map(|two| width(line[two[0]..two[1]].trim()));
        long.fold(0.0, f64::max)
    };
    text.lines().map(of).fold(0.0, f64::max) * LETTERS.fills / 1000.0
}

/// Where each line begins that a line of `text` breaks into. A word longer than a line breaks.
fn pieces(text: &str, room: f64) -> Vec<usize> {
    let space = width(" ");
    let mut starts = vec![0];
    let mut used = 0.0;
    for word in text.split_whitespace() {
        let at = word.as_ptr() as usize - text.as_ptr() as usize;
        let whole = width(word);
        if used > 0.0 && used + space + whole > room {
            starts.push(at);
            used = 0.0;
        }
        if used > 0.0 {
            used += space;
        }
        if whole <= room {
            used += whole;
            continue;
        }
        for (i, letter) in word.char_indices() {
            let wide = letter_width(letter) * SIZE / LETTERS.fills;
            if used > 0.0 && used + wide > room {
                starts.push(at + i);
                used = 0.0;
            }
            used += wide;
        }
    }
    starts
}

/// How much of the words of an item `most` lines of this width hold, with room for a sign that there is more.
/// None when all of them fit.
pub fn cut_at(item: &Item, text: &str, size: f64, width: f64, most: usize) -> Option<usize> {
    let room = width * SIZE / size / heavy(item);
    // The widths here are generous, and words that the page has room for are never cut.
    if lines(text, room * SURE) <= most {
        return None;
    }
    let starts: Vec<usize> = text
        .split('\n')
        .flat_map(|line| {
            let from = line.as_ptr() as usize - text.as_ptr() as usize;
            pieces(line, room).into_iter().map(move |at| from + at)
        })
        .collect();
    let end = *starts.get(most).filter(|at| !text[**at..].trim().is_empty())?;
    let last = text[starts[most - 1]..end].trim_end();
    let free = room - self::width("…");
    let mut used = 0.0;
    let over = last.char_indices().find(|(_, letter)| {
        used += letter_width(*letter) * SIZE / LETTERS.fills;
        used > free
    });
    let kept = over.map_or(last, |(at, _)| last[..at].trim_end());
    Some(starts[most - 1] + kept.len())
}
