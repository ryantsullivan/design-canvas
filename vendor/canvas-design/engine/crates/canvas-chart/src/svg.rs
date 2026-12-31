//! Writes SVG, with every number short and every text escaped.

use std::fmt::Write;

use canvas_values::style::Rgb;

#[derive(Default)]
pub struct Svg {
    out: String,
    /// Labels, written after every mark so none covers them.
    labels: String,
}

/// A coordinate, to a hundredth of a pixel.
pub fn n(value: f64) -> String {
    format!("{}", (value * 100.0).round() / 100.0 + 0.0)
}

pub fn hex(color: Rgb) -> String {
    color.to_string()
}

pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\t' | '\n' | '\r' => out.push(' '),
            // XML has no way to write these.
            c if c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}') => {}
            c => out.push(c),
        }
    }
    out
}

impl Svg {
    pub fn raw(&mut self, markup: &str) {
        self.out.push_str(markup);
    }

    /// Opens a group for the marks of one entry, so the page can bring it forward.
    pub fn open(&mut self, entry: usize) {
        let _ = write!(self.out, r#"<g data-entry="{entry}">"#);
    }

    pub fn close(&mut self) {
        self.out.push_str("</g>");
    }

    pub fn line(&mut self, from: (f64, f64), to: (f64, f64), color: Rgb) {
        let _ = write!(
            self.out,
            r#"<path d="M{} {}L{} {}" stroke="{color}" stroke-width="1"/>"#,
            n(from.0),
            n(from.1),
            n(to.0),
            n(to.1)
        );
    }

    pub fn dot(&mut self, x: f64, y: f64, radius: f64, fill: Rgb, ring: Rgb) {
        let _ = write!(
            self.out,
            r#"<circle cx="{}" cy="{}" r="{}" fill="{fill}" stroke="{ring}" stroke-width="2" paint-order="stroke"/>"#,
            n(x),
            n(y),
            n(radius)
        );
    }

    /// A round that others can be seen through.
    pub fn bubble(&mut self, x: f64, y: f64, radius: f64, color: Rgb) {
        let _ = write!(
            self.out,
            r#"<circle cx="{}" cy="{}" r="{}" fill="{color}" fill-opacity="0.45" stroke="{color}" stroke-width="1.5"/>"#,
            n(x),
            n(y),
            n(radius)
        );
    }

    pub fn dashes(&mut self, from: (f64, f64), to: (f64, f64), color: Rgb) {
        let _ = write!(
            self.out,
            r#"<path d="M{} {}L{} {}" stroke="{color}" stroke-width="1.5" stroke-dasharray="5 4"/>"#,
            n(from.0),
            n(from.1),
            n(to.0),
            n(to.1)
        );
    }

    /// A short thick line, with a line of the surface around it so that it shows on any bar.
    pub fn tick(&mut self, from: (f64, f64), to: (f64, f64), color: Rgb, around: Rgb) {
        for (color, width) in [(around, 6.0), (color, 3.0)] {
            let _ = write!(
                self.out,
                r#"<path d="M{} {}L{} {}" stroke="{color}" stroke-width="{width}"/>"#,
                n(from.0),
                n(from.1),
                n(to.0),
                n(to.1)
            );
        }
    }

    /// A thin line above the marks, from a point to the words about it.
    pub fn leader(&mut self, from: (f64, f64), to: (f64, f64), color: Rgb) {
        let _ = write!(
            self.labels,
            r#"<path d="M{} {}L{} {}" stroke="{color}" stroke-width="1"/>"#,
            n(from.0),
            n(from.1),
            n(to.0),
            n(to.1)
        );
    }

    /// The line of an arrow and its head, above the marks.
    pub fn arrow(&mut self, id: &str, line: &str, head: &str, color: Rgb) {
        let _ = write!(
            self.labels,
            r#"<g data-callout="{}"><path d="{line}" stroke="{color}" stroke-width="1.25" stroke-linejoin="round"/><path d="{head}" fill="{color}"/></g>"#,
            escape(id)
        );
    }

    /// The point that a callout is about, above the marks.
    pub fn pin(&mut self, id: &str, at: (f64, f64), radius: f64, color: Rgb, around: Rgb) {
        let _ = write!(
            self.labels,
            r#"<circle data-callout="{}" cx="{}" cy="{}" r="{}" fill="{color}" stroke="{around}" stroke-width="2" paint-order="stroke"/>"#,
            escape(id),
            n(at.0),
            n(at.1),
            n(radius)
        );
    }

    pub fn text(&mut self, x: f64, y: f64, anchor: &str, color: Rgb, text: &str) {
        if !text.is_empty() {
            let _ = write!(
                self.labels,
                r#"<text x="{}" y="{}" text-anchor="{anchor}" fill="{color}">{}</text>"#,
                n(x),
                n(y),
                escape(text)
            );
        }
    }

    /// Words that go up and end at a point.
    pub fn upright(&mut self, x: f64, y: f64, color: Rgb, text: &str) {
        let (x, y) = (n(x), n(y));
        let _ = write!(
            self.labels,
            r#"<text transform="translate({x} {y})rotate(-90)" text-anchor="end" fill="{color}">{}</text>"#,
            escape(text)
        );
    }

    /// A patch behind a label, over the marks.
    pub fn plate(&mut self, x: f64, y: f64, width: f64, height: f64, color: Rgb) {
        let _ = write!(
            self.labels,
            r#"<rect x="{}" y="{}" width="{}" height="{}" rx="3" fill="{color}"/>"#,
            n(x),
            n(y),
            n(width),
            n(height)
        );
    }

    /// Text in a size of its own.
    #[allow(clippy::too_many_arguments)]
    pub fn styled(
        &mut self,
        x: f64,
        y: f64,
        anchor: &str,
        color: Rgb,
        text: &str,
        size: f64,
        bold: bool,
    ) {
        let weight = if bold { 600 } else { 400 };
        let _ = write!(
            self.labels,
            r#"<text x="{}" y="{}" text-anchor="{anchor}" fill="{color}" font-size="{}" font-weight="{weight}">{}</text>"#,
            n(x),
            n(y),
            n(size),
            escape(text)
        );
    }

    pub fn finish(self, width: f64, height: f64, font: &str, size: f64, alt: &str) -> String {
        let font = font.replace(['\'', '"', '\\'], "");
        format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="{0}" height="{1}" viewBox="0 0 {0} {1}" role="img" aria-label="{2}" font-family="{3}" font-size="{4}" fill="none">{5}{6}</svg>"#,
            n(width),
            n(height),
            escape(alt),
            escape(&format!("'{font}', 'Inter Variable', Inter, sans-serif")),
            n(size),
            self.out,
            self.labels
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_from_cells_cannot_become_markup() {
        assert_eq!(escape("<b a=\"1\">&\u{0}\n"), "&lt;b a=&quot;1&quot;&gt;&amp; ");
        assert_eq!((n(-0.001), n(12.3456)), ("0".to_string(), "12.35".to_string()));
    }
}
