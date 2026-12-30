//! Reading CSS colours, and the contrast between two of them.

/// A colour as sRGB from 0 to 1, with its opacity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Color {
    pub r: f64,
    pub g: f64,
    pub b: f64,
    pub a: f64,
}

impl Color {
    /// Read a CSS colour: a name, a hex, or any function but `color()` in a space other than `srgb`
    /// and `display-p3`. One that code or a variable decides is `None`.
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim().to_ascii_lowercase();
        if let Some(hex) = text.strip_prefix('#') {
            return Self::hex(hex);
        }
        let Some((name, rest)) = text.split_once('(') else {
            return match name_hex(&text) {
                Some(hex) => Self::hex(hex),
                None if text == "transparent" => Some(Self { r: 0., g: 0., b: 0., a: 0. }),
                None => None,
            };
        };
        let parts: Vec<&str> = rest
            .strip_suffix(')')?
            .split([' ', ',', '/', '\t', '\n'])
            .filter(|p| !p.is_empty())
            .collect();
        let parts = match (name, &parts[..]) {
            ("color", ["srgb" | "display-p3", parts @ ..]) => parts,
            ("color", _) => return None,
            (_, parts) => parts,
        };
        let [x, y, z, alpha @ ..] = parts else { return None };
        let a = match alpha {
            [] => 1.0,
            [a] => scaled(a, 1.0)?,
            _ => return None,
        };
        let (r, g, b) = match name {
            "rgb" | "rgba" => {
                let part = |p: &str| match p.strip_suffix('%') {
                    Some(_) => scaled(p, 1.0),
                    None => Some(scaled(p, 1.0)? / 255.0),
                };
                (part(x)?, part(y)?, part(z)?)
            }
            "hsl" | "hsla" => {
                let of = |p: &str| p.trim_end_matches('%').parse::<f64>().ok().map(|n| n / 100.0);
                hsl(degrees(x)?, of(y)?, of(z)?)
            }
            "oklch" => {
                let (l, c, h) = (scaled(x, 1.0)?, scaled(y, 0.4)?, degrees(z)?.to_radians());
                from_oklab(l, c * h.cos(), c * h.sin())
            }
            "oklab" => from_oklab(scaled(x, 1.0)?, scaled(y, 0.4)?, scaled(z, 0.4)?),
            "lab" => from_lab(scaled(x, 100.0)?, scaled(y, 125.0)?, scaled(z, 125.0)?),
            "lch" => {
                let (l, c, h) = (scaled(x, 100.0)?, scaled(y, 150.0)?, degrees(z)?.to_radians());
                from_lab(l, c * h.cos(), c * h.sin())
            }
            "hwb" => {
                let of = |p: &str| p.trim_end_matches('%').parse::<f64>().ok().map(|n| n / 100.0);
                let (white, black) = (of(y)?, of(z)?);
                let (r, g, b) = hsl(degrees(x)?, 1.0, 0.5);
                match white + black {
                    sum if sum >= 1.0 => (white / sum, white / sum, white / sum),
                    sum => {
                        (r * (1.0 - sum) + white, g * (1.0 - sum) + white, b * (1.0 - sum) + white)
                    }
                }
            }
            "color" if rest.starts_with("display-p3") => {
                let of = |p: &str| Some(linear(scaled(p, 1.0)?));
                let (r, g, b) = (of(x)?, of(y)?, of(z)?);
                (
                    shown(1.2249401763 * r - 0.2249401763 * g),
                    shown(-0.0420569547 * r + 1.0420569547 * g),
                    shown(-0.0196375546 * r - 0.0786360456 * g + 1.0982736001 * b),
                )
            }
            "color" => (scaled(x, 1.0)?, scaled(y, 1.0)?, scaled(z, 1.0)?),
            _ => return None,
        };
        let in_range = |n: f64| n.clamp(0.0, 1.0);
        let all = [r, g, b, a];
        all.iter().all(|n| n.is_finite()).then(|| Self {
            r: in_range(r),
            g: in_range(g),
            b: in_range(b),
            a: in_range(a),
        })
    }

    fn hex(hex: &str) -> Option<Self> {
        if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let digits: Vec<f64> = hex.chars().filter_map(|c| c.to_digit(16)).map(f64::from).collect();
        let part = |i: usize| match digits.len() {
            3 | 4 => digits.get(i).map(|d| d / 15.0),
            _ => digits.get(2 * i..2 * i + 2).map(|d| (d[0] * 16.0 + d[1]) / 255.0),
        };
        matches!(digits.len(), 3 | 4 | 6 | 8).then_some(())?;
        Some(Self { r: part(0)?, g: part(1)?, b: part(2)?, a: part(3).unwrap_or(1.0) })
    }

    /// This colour drawn on top of another.
    pub fn over(self, under: Self) -> Self {
        let mix = |top: f64, below: f64| top * self.a + below * (1.0 - self.a);
        let (r, g, b) = (mix(self.r, under.r), mix(self.g, under.g), mix(self.b, under.b));
        Self { r, g, b, a: self.a + under.a * (1.0 - self.a) }
    }

    fn luminance(self) -> f64 {
        0.2126 * linear(self.r) + 0.7152 * linear(self.g) + 0.0722 * linear(self.b)
    }

    /// How different two colours look, from 0 for the same to about 1 for black and white.
    pub fn distance(self, other: Self) -> f64 {
        let (a, b) = (self.oklab(), other.oklab());
        // What sets a gray apart from a color counts for more than how light the two are.
        let weights = [1.0, 2.0, 2.0];
        let parts = a.iter().zip(b).zip(weights);
        let sum: f64 = parts.map(|((x, y), by)| ((x - y) * by).powi(2)).sum();
        (sum + (self.a - other.a).powi(2)).sqrt()
    }

    fn oklab(self) -> [f64; 3] {
        let (r, g, b) = (linear(self.r), linear(self.g), linear(self.b));
        let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b).cbrt();
        let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
        let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
        [
            0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
        ]
    }
}

/// The WCAG contrast ratio, from 1 to 21, of what is drawn in `front` on an opaque `back`.
pub fn contrast(front: Color, back: Color) -> f64 {
    let (a, b) = (front.over(back).luminance(), back.luminance());
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

/// A number, or a percentage of `whole`.
fn scaled(text: &str, whole: f64) -> Option<f64> {
    match text.strip_suffix('%') {
        Some(n) => Some(n.parse::<f64>().ok()? / 100.0 * whole),
        None if text == "none" => Some(0.0),
        None => text.parse().ok(),
    }
}

fn degrees(text: &str) -> Option<f64> {
    if let Some(n) = text.strip_suffix("turn") {
        return Some(n.parse::<f64>().ok()? * 360.0);
    }
    scaled(text.strip_suffix("deg").unwrap_or(text), 360.0)
}

fn linear(c: f64) -> f64 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

/// The other way from [`linear`].
fn shown(c: f64) -> f64 {
    if c <= 0.0031308 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 }
}

fn hsl(h: f64, s: f64, l: f64) -> (f64, f64, f64) {
    let part = |n: f64| {
        let k = (n + h / 30.0).rem_euclid(12.0);
        l - s * l.min(1.0 - l) * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0)
    };
    (part(0.0), part(8.0), part(4.0))
}

/// CIE Lab, whose white is D50, by way of XYZ.
fn from_lab(l: f64, a: f64, b: f64) -> (f64, f64, f64) {
    let y = (l + 16.0) / 116.0;
    let part = |n: f64| match n.powi(3) {
        cube if cube > 216.0 / 24389.0 => cube,
        _ => (116.0 * n - 16.0) * 27.0 / 24389.0,
    };
    let (x, y, z) =
        (part(y + a / 500.0) * 0.9642956764, part(y), part(y - b / 200.0) * 0.8251046025);
    (
        shown(3.1341358529 * x - 1.6173863321 * y - 0.4906619460 * z),
        shown(-0.9787954765 * x + 1.9162543774 * y + 0.0334427312 * z),
        shown(0.0719553930 * x - 0.2289767598 * y + 1.4053860351 * z),
    )
}

fn from_oklab(l: f64, a: f64, b: f64) -> (f64, f64, f64) {
    let x = (l + 0.3963377774 * a + 0.2158037573 * b).powi(3);
    let y = (l - 0.1055613458 * a - 0.0638541728 * b).powi(3);
    let z = (l - 0.0894841775 * a - 1.2914855480 * b).powi(3);
    (
        shown(4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z),
        shown(-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z),
        shown(-0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z),
    )
}

/// The hex value of a CSS colour name.
fn name_hex(name: &str) -> Option<&'static str> {
    NAMES.binary_search_by_key(&name, |(n, _)| n).ok().map(|i| NAMES[i].1)
}

#[rustfmt::skip]
const NAMES: [(&str, &str); 148] = [
    ("aliceblue", "f0f8ff"), ("antiquewhite", "faebd7"), ("aqua", "00ffff"),
    ("aquamarine", "7fffd4"), ("azure", "f0ffff"), ("beige", "f5f5dc"), ("bisque", "ffe4c4"),
    ("black", "000000"), ("blanchedalmond", "ffebcd"), ("blue", "0000ff"), ("blueviolet", "8a2be2"),
    ("brown", "a52a2a"), ("burlywood", "deb887"), ("cadetblue", "5f9ea0"), ("chartreuse", "7fff00"),
    ("chocolate", "d2691e"), ("coral", "ff7f50"), ("cornflowerblue", "6495ed"),
    ("cornsilk", "fff8dc"), ("crimson", "dc143c"), ("cyan", "00ffff"), ("darkblue", "00008b"),
    ("darkcyan", "008b8b"), ("darkgoldenrod", "b8860b"), ("darkgray", "a9a9a9"),
    ("darkgreen", "006400"), ("darkgrey", "a9a9a9"), ("darkkhaki", "bdb76b"),
    ("darkmagenta", "8b008b"), ("darkolivegreen", "556b2f"), ("darkorange", "ff8c00"),
    ("darkorchid", "9932cc"), ("darkred", "8b0000"), ("darksalmon", "e9967a"),
    ("darkseagreen", "8fbc8f"), ("darkslateblue", "483d8b"), ("darkslategray", "2f4f4f"),
    ("darkslategrey", "2f4f4f"), ("darkturquoise", "00ced1"), ("darkviolet", "9400d3"),
    ("deeppink", "ff1493"), ("deepskyblue", "00bfff"), ("dimgray", "696969"), ("dimgrey", "696969"),
    ("dodgerblue", "1e90ff"), ("firebrick", "b22222"), ("floralwhite", "fffaf0"),
    ("forestgreen", "228b22"), ("fuchsia", "ff00ff"), ("gainsboro", "dcdcdc"),
    ("ghostwhite", "f8f8ff"), ("gold", "ffd700"), ("goldenrod", "daa520"), ("gray", "808080"),
    ("green", "008000"), ("greenyellow", "adff2f"), ("grey", "808080"), ("honeydew", "f0fff0"),
    ("hotpink", "ff69b4"), ("indianred", "cd5c5c"), ("indigo", "4b0082"), ("ivory", "fffff0"),
    ("khaki", "f0e68c"), ("lavender", "e6e6fa"), ("lavenderblush", "fff0f5"),
    ("lawngreen", "7cfc00"), ("lemonchiffon", "fffacd"), ("lightblue", "add8e6"),
    ("lightcoral", "f08080"), ("lightcyan", "e0ffff"), ("lightgoldenrodyellow", "fafad2"),
    ("lightgray", "d3d3d3"), ("lightgreen", "90ee90"), ("lightgrey", "d3d3d3"),
    ("lightpink", "ffb6c1"), ("lightsalmon", "ffa07a"), ("lightseagreen", "20b2aa"),
    ("lightskyblue", "87cefa"), ("lightslategray", "778899"), ("lightslategrey", "778899"),
    ("lightsteelblue", "b0c4de"), ("lightyellow", "ffffe0"), ("lime", "00ff00"),
    ("limegreen", "32cd32"), ("linen", "faf0e6"), ("magenta", "ff00ff"), ("maroon", "800000"),
    ("mediumaquamarine", "66cdaa"), ("mediumblue", "0000cd"), ("mediumorchid", "ba55d3"),
    ("mediumpurple", "9370db"), ("mediumseagreen", "3cb371"), ("mediumslateblue", "7b68ee"),
    ("mediumspringgreen", "00fa9a"), ("mediumturquoise", "48d1cc"), ("mediumvioletred", "c71585"),
    ("midnightblue", "191970"), ("mintcream", "f5fffa"), ("mistyrose", "ffe4e1"),
    ("moccasin", "ffe4b5"), ("navajowhite", "ffdead"), ("navy", "000080"), ("oldlace", "fdf5e6"),
    ("olive", "808000"), ("olivedrab", "6b8e23"), ("orange", "ffa500"), ("orangered", "ff4500"),
    ("orchid", "da70d6"), ("palegoldenrod", "eee8aa"), ("palegreen", "98fb98"),
    ("paleturquoise", "afeeee"), ("palevioletred", "db7093"), ("papayawhip", "ffefd5"),
    ("peachpuff", "ffdab9"), ("peru", "cd853f"), ("pink", "ffc0cb"), ("plum", "dda0dd"),
    ("powderblue", "b0e0e6"), ("purple", "800080"), ("rebeccapurple", "663399"), ("red", "ff0000"),
    ("rosybrown", "bc8f8f"), ("royalblue", "4169e1"), ("saddlebrown", "8b4513"),
    ("salmon", "fa8072"), ("sandybrown", "f4a460"), ("seagreen", "2e8b57"), ("seashell", "fff5ee"),
    ("sienna", "a0522d"), ("silver", "c0c0c0"), ("skyblue", "87ceeb"), ("slateblue", "6a5acd"),
    ("slategray", "708090"), ("slategrey", "708090"), ("snow", "fffafa"), ("springgreen", "00ff7f"),
    ("steelblue", "4682b4"), ("tan", "d2b48c"), ("teal", "008080"), ("thistle", "d8bfd8"),
    ("tomato", "ff6347"), ("turquoise", "40e0d0"), ("violet", "ee82ee"), ("wheat", "f5deb3"),
    ("white", "ffffff"), ("whitesmoke", "f5f5f5"), ("yellow", "ffff00"), ("yellowgreen", "9acd32"),
];

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(text: &str) -> String {
        let c = Color::parse(text).unwrap_or_else(|| panic!("{text}"));
        let byte = |n: f64| (n * 255.0).round() as u8;
        format!("{:02x}{:02x}{:02x}/{}", byte(c.r), byte(c.g), byte(c.b), (c.a * 100.0).round())
    }

    #[test]
    fn every_way_to_write_a_colour_is_read() {
        assert!(NAMES.is_sorted_by_key(|(n, _)| n));
        for (text, expected) in [
            ("#f80", "ff8800/100"),
            ("#FF880080", "ff8800/50"),
            ("rgb(255, 136, 0)", "ff8800/100"),
            ("rgb(100% 0% 0% / 25%)", "ff0000/25"),
            ("rgba(0,0,0,.5)", "000000/50"),
            ("hsl(120deg 100% 25%)", "008000/100"),
            ("hsl(0.5turn, 100%, 50%)", "00ffff/100"),
            ("oklch(62.796% 0.25768 29.234)", "ff0000/100"),
            ("oklab(62.796% 0.22486 0.12585)", "ff0000/100"),
            ("color(srgb 1 0.5333 0 / 0.3)", "ff8800/30"),
            ("lab(54.29 80.805 69.891)", "ff0000/100"),
            ("lab(100% 0 0)", "ffffff/100"),
            ("lch(54.29 106.84 40.858)", "ff0000/100"),
            ("hwb(120 0% 50%)", "008000/100"),
            ("hwb(0 60% 60% / 0.5)", "808080/50"),
            ("color(display-p3 0.9175 0.2003 0.1386)", "ff0000/100"),
            ("RebeccaPurple", "663399/100"),
            ("transparent", "000000/0"),
        ] {
            assert_eq!(hex(text), expected, "{text}");
        }
        for text in [
            "#12",
            "#ggg",
            "rgb(1 2)",
            "rgb(var(--x))",
            "color(xyz 1 1 1)",
            "var(--color-text)",
            "tomatoes",
        ] {
            assert_eq!(Color::parse(text), None, "{text}");
        }
    }

    #[test]
    fn contrast_is_the_wcag_ratio() {
        let of = |a, b| contrast(Color::parse(a).unwrap(), Color::parse(b).unwrap());
        assert!((of("#000", "#fff") - 21.0).abs() < 1e-9);
        assert!((of("#777", "#fff") - 4.48).abs() < 0.01);
        // Half-clear black on white is grey.
        assert!((of("rgb(0 0 0 / 0.5)", "#fff") - of("#808080", "#fff")).abs() < 0.05);
    }
}
