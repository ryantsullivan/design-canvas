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

/// How many lines words take in a width. None when a word would have to be broken.
pub fn lines_in(text: &str, room: f64) -> Option<usize> {
    let mut lines = 0;
    for line in text.split('\n') {
        lines += 1;
        let (mut used, mut gap, mut word) = (0.0, 0.0, 0.0);
        for letter in line.chars().chain([' ']) {
            if !matches!(letter, ' ' | '\t' | '\r') {
                word += letter_width(letter);
                continue;
            }
            if word > room {
                return None;
            }
            if word > 0.0 {
                let more = used + gap + word;
                let next = used > 0.0 && more > room;
                lines += usize::from(next);
                used = if next { word } else { more };
                (gap, word) = (0.0, 0.0);
            }
            gap += letter_width(' ');
        }
    }
    Some(lines)
}
