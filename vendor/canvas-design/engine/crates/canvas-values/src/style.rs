//! Colours as files write them, and the number formats that have a name.

use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Serialize};

/// A colour with a fixed value.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Rgb(pub u8, pub u8, pub u8);

impl Rgb {
    /// The colour some way from this one to another.
    pub fn toward(self, to: Rgb, part: f64) -> Rgb {
        let mix =
            |a: u8, b: u8| (f64::from(a) + (f64::from(b) - f64::from(a)) * part).round() as u8;
        Rgb(mix(self.0, to.0), mix(self.1, to.1), mix(self.2, to.2))
    }
}

impl fmt::Display for Rgb {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

impl FromStr for Rgb {
    type Err = ();

    /// Reads `#rrggbb`.
    fn from_str(text: &str) -> Result<Self, ()> {
        let hex = text.strip_prefix('#').ok_or(())?;
        if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(());
        }
        let n = u32::from_str_radix(hex, 16).map_err(|_| ())?;
        Ok(Rgb((n >> 16) as u8, (n >> 8) as u8, n as u8))
    }
}

/// A color that a choice of a list shows on. Each is one tint in the light theme and another in the dark
/// one, and the text's own color reads well on all of them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Hue {
    Gray,
    Red,
    Orange,
    Yellow,
    Green,
    Teal,
    Blue,
    Purple,
    Pink,
}

impl Hue {
    pub const ALL: [Hue; 9] = [
        Hue::Gray,
        Hue::Red,
        Hue::Orange,
        Hue::Yellow,
        Hue::Green,
        Hue::Teal,
        Hue::Blue,
        Hue::Purple,
        Hue::Pink,
    ];

    /// The tint on a surface. `HUES` in `grid/src/marks.ts` has the same colors.
    pub fn on(self, surface: Rgb) -> Rgb {
        let base = match self {
            Hue::Gray => Rgb(107, 114, 128),
            Hue::Red => Rgb(239, 68, 68),
            Hue::Orange => Rgb(249, 115, 22),
            Hue::Yellow => Rgb(234, 179, 8),
            Hue::Green => Rgb(34, 160, 80),
            Hue::Teal => Rgb(13, 160, 170),
            Hue::Blue => Rgb(59, 110, 246),
            Hue::Purple => Rgb(139, 80, 240),
            Hue::Pink => Rgb(236, 72, 153),
        };
        surface.toward(base, 0.28)
    }
}

/// A colour as the files write it: the name of a kit token, such as `accent`, which follows the kit
/// and the theme, or a fixed `#rrggbb`.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub enum Color {
    Token(String),
    Fixed(Rgb),
}

impl Color {
    pub fn token(name: &str) -> Self {
        Color::Token(name.to_string())
    }
}

impl TryFrom<String> for Color {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        if let Ok(rgb) = text.parse() {
            return Ok(Color::Fixed(rgb));
        }
        let named = text.starts_with(|c: char| c.is_ascii_lowercase())
            && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if named {
            Ok(Color::Token(text))
        } else {
            Err(format!(
                "`{text}` is not a color: use a kit token name, such as accent, or #rrggbb"
            ))
        }
    }
}

impl From<Color> for String {
    fn from(color: Color) -> String {
        color.to_string()
    }
}

impl fmt::Display for Color {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Color::Token(name) => f.write_str(name),
            Color::Fixed(rgb) => rgb.fmt(f),
        }
    }
}

/// The number formats every workbook can name after `fmt:`, with their Excel codes. A kit can give
/// a name another code, and a workbook's `styles.json` has the last word.
pub const BUILTIN_FORMATS: [(&str, &str); 14] = [
    ("general", "General"),
    ("integer", "#,##0"),
    ("decimal1", "#,##0.0"),
    ("decimal2", "#,##0.00"),
    ("percent0", "0%"),
    ("percent1", "0.0%"),
    ("multiple", "0.0\"x\""),
    ("currency0", "$#,##0"),
    ("currency2", "$#,##0.00"),
    ("date", "yyyy-mm-dd"),
    ("month", "mmm yyyy"),
    ("year", "0"),
    ("datetime", "yyyy-mm-dd hh:mm"),
    ("text", "@"),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours_are_token_names_or_hex() {
        let read = |text: &str| serde_json::from_value::<Color>(text.into());
        assert_eq!(read("accent-soft").unwrap(), Color::token("accent-soft"));
        assert_eq!(read("#2B5a87").unwrap(), Color::Fixed(Rgb(0x2b, 0x5a, 0x87)));
        assert_eq!(read("#2B5a87").unwrap().to_string(), "#2b5a87");
        for bad in ["", "Accent", "#fff", "rgb(0,0,0)", "#+12345", "3d"] {
            assert!(read(bad).is_err(), "{bad}");
        }
    }
}
