//! How wide the letters of the board's font are, as in the page's `letters.ts`. Both go by `letters.json`, which
//! the page's own test writes.

use std::sync::LazyLock;

use serde::Deserialize;

#[derive(Deserialize)]
pub struct Letters {
    /// The sizes that the words of a note can have.
    pub sizes: Vec<f64>,
    /// The words of a note are at most this share of its shorter side.
    pub share: f64,
    /// What a line may take of its width, in thousandths, as pairs of letters can be a little wider than each alone.
    pub fills: f64,
    /// How much wider bold words are.
    pub bold: f64,
    widths: Widths,
}

/// In thousandths of the size of the words.
#[derive(Deserialize)]
struct Widths {
    ascii: Vec<f64>,
    cyrillic: Vec<f64>,
    other: f64,
    marks: f64,
    full: f64,
    emoji: f64,
}

pub static LETTERS: LazyLock<Letters> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../letters.json")).expect("letters.json is as written")
});

pub(crate) fn letter_width(letter: char) -> f64 {
    let of = &LETTERS.widths;
    match letter as u32 {
        code @ 0x20..0x7f => of.ascii[code as usize - 0x20],
        code @ 0x410..0x450 => of.cyrillic[code as usize - 0x410],
        0x2013 | 0x2018..0x2020 => of.marks,
        code if code < 0x1100 => of.other,
        code if code < 0x10000 => of.full,
        _ => of.emoji,
    }
}

/// Whether a line may end after `last`, with `before` ahead of it and `next` following: at a hyphen, a dash, a
/// question mark and three dots inside what has no space, as in the field on the page.
fn ends_after(before: Option<char>, last: char, next: char) -> bool {
    if next == '—' {
        return last.is_alphanumeric();
    }
    if !next.is_alphanumeric() {
        return false;
    }
    match last {
        // A minus belongs to its number.
        '-' | '‐' => !next.is_numeric() || before.is_some_and(char::is_alphanumeric),
        '–' => before.is_some_and(|c| !c.is_whitespace()),
        _ => matches!(last, '—' | '?' | '…'),
    }
}

/// How many lines words take in a width. A word longer than a line breaks if it `breaks`. None when one would have
/// to and may not.
pub fn lines_in(text: &str, room: f64, breaks: bool) -> Option<usize> {
    broken(text, room, breaks).map(|(lines, _)| lines)
}

/// About how wide the longest line of some words is, when they are of this size and wrap at `room`.
pub fn widest(text: &str, room: f64, size: f64) -> f64 {
    broken(text, room * 1000.0 / size, true).map_or(room, |(_, wide)| wide * size / 1000.0)
}

/// How many lines words take in a width, and how much of it the longest one fills.
fn broken(text: &str, room: f64, breaks: bool) -> Option<(usize, f64)> {
    let (mut lines, mut longest) = (0, 0.0_f64);
    for line in text.split('\n') {
        lines += 1;
        let (mut used, mut gap, mut word) = (0.0, 0.0, 0.0);
        let mut letters = Vec::new();
        let mut before = None;
        let mut all = line.chars().chain([' ']).peekable();
        while let Some(letter) = all.next() {
            let is_space = matches!(letter, ' ' | '\t' | '\r');
            if !is_space {
                letters.push(letter_width(letter));
                word += letter_width(letter);
                let ends = all.peek().is_some_and(|next| ends_after(before, letter, *next));
                before = Some(letter);
                if !ends {
                    continue;
                }
            } else {
                before = Some(letter);
            }
            if word > room {
                if !breaks {
                    return None;
                }
                lines += usize::from(used > 0.0);
                (used, gap, word) = (0.0, 0.0, 0.0);
                for wide in &letters {
                    if used > 0.0 && used + wide > room {
                        lines += 1;
                        used = 0.0;
                    }
                    used += wide;
                    longest = longest.max(used);
                }
            }
            letters.clear();
            if word > 0.0 {
                let more = used + gap + word;
                let next = used > 0.0 && more > room;
                lines += usize::from(next);
                used = if next { word } else { more };
                longest = longest.max(used);
                (gap, word) = (0.0, 0.0);
            }
            if is_space {
                gap += letter_width(' ');
            }
        }
    }
    Some((lines, longest))
}
