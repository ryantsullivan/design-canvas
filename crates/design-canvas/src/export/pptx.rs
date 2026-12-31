//! A PowerPoint file with a slide for each artboard. Words are text and plain boxes are shapes, so both
//! can be edited there. What a slide has no shape for lies on it as a picture.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::io::{Cursor, Write as _};

use canvas_engine::embed::xml_escape;
use canvas_look::{Align, Area, Gradient, Is, Look, Part, Rgba, Run, Shadow};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::pdf::{Link, To};
use super::slides::{
    Called, Cuts, From, Slide, alike, arrange, edges, hyphened, indented, is_apart, is_back,
    leftward, lines, pitch, reached, spare, title, upright,
};

/// How many of a slide's units a CSS pixel has, and the largest slide there may be.
const PIXEL: f64 = 9525.0;
const SIDE: f64 = 51_206_400.0;

/// What was written, and the fonts that somebody who opens it needs.
pub(super) struct Deck {
    pub bytes: Vec<u8>,
    pub fonts: BTreeSet<String>,
}

/// Where all of a part is drawn: words can go on past the block that they are in.
fn drawn_in(part: &Part) -> Area {
    let Is::Text { runs, .. } = &part.is else { return part.area };
    runs.iter().map(|run| run.area).fold(part.area, |[x, y, w, h], [left, top, wide, high]| {
        let (from, up) = (x.min(left), y.min(top));
        [from, up, (x + w).max(left + wide) - from, (y + h).max(top + high) - up]
    })
}

/// How an artboard lies on the slides, which all have the size of the largest.
#[derive(Clone, Copy)]
struct Fit {
    scale: f64,
    left: f64,
    top: f64,
}

impl Fit {
    fn new((width, height): (f64, f64), slide: (f64, f64)) -> Self {
        let scale = (slide.0 / (width * PIXEL)).min(slide.1 / (height * PIXEL));
        let room = |slide: f64, side: f64| (slide - side * PIXEL * scale) / 2.0;
        Self { scale, left: room(slide.0, width), top: room(slide.1, height) }
    }

    /// The room beside an artboard that something on it goes on into. PowerPoint cuts nothing off there.
    fn beside(&self, size: (f64, f64), parts: &[(Part, From)]) -> Vec<Area> {
        let (w, h) = (size.0 as f32, size.1 as f32);
        let room = |side: f64| (side / PIXEL / self.scale) as f32;
        let (across, down) = (room(self.left), room(self.top));
        // A picture is a piece of what shows.
        let drawn = parts.iter().filter(|(_, from)| !matches!(from, From::Picture(_)));
        let drawn: Vec<Area> = drawn.map(|(part, _)| reached(part, drawn_in(part))).collect();
        let over = |past: &dyn Fn(&Area) -> f32| drawn.iter().any(|area| past(area) > 0.5);
        let sides = [
            (across, over(&|a| -a[0]), [-across, 0.0, across, h]),
            (across, over(&|a| a[0] + a[2] - w), [w, 0.0, across, h]),
            (down, over(&|a| -a[1]), [0.0, -down, w, down]),
            (down, over(&|a| a[1] + a[3] - h), [0.0, h, w, down]),
        ];
        sides
            .into_iter()
            .filter(|(room, over, _)| *room > 0.5 && *over)
            .map(|(_, _, area)| area)
            .collect()
    }

    fn long(&self, pixels: f32) -> i64 {
        (f64::from(pixels) * PIXEL * self.scale).round() as i64
    }

    /// Hundredths of a point.
    fn points(&self, pixels: f32) -> i64 {
        (f64::from(pixels) * 75.0 * self.scale).round() as i64
    }

    fn place(&self, [x, y, w, h]: Area) -> String {
        let at = |pixels: f32, room: f64| self.long(pixels) + room.round() as i64;
        format!(
            r#"<a:xfrm><a:off x="{}" y="{}"/><a:ext cx="{}" cy="{}"/></a:xfrm>"#,
            at(x, self.left),
            at(y, self.top),
            self.long(w).max(0),
            self.long(h).max(0)
        )
    }
}

fn colour([r, g, b, a]: Rgba) -> String {
    let alpha = match a {
        255 => String::new(),
        _ => format!(r#"<a:alpha val="{}"/>"#, u32::from(a) * 100_000 / 255),
    };
    format!(r#"<a:srgbClr val="{r:02X}{g:02X}{b:02X}">{alpha}</a:srgbClr>"#)
}

fn solid(rgba: Rgba) -> String {
    match rgba[3] {
        0 => "<a:noFill/>".into(),
        _ => format!("<a:solidFill>{}</a:solidFill>", colour(rgba)),
    }
}

/// An angle in the sixty-thousandths of a degree that a slide counts in, clockwise from the right.
fn angle(right: f32, down: f32) -> i64 {
    (f64::from(down).atan2(f64::from(right)).to_degrees().rem_euclid(360.0) * 60_000.0) as i64
        % 21_600_000
}

fn gradient(Gradient { to, stops }: &Gradient) -> String {
    let mut out = String::from(r#"<a:gradFill rotWithShape="1"><a:gsLst>"#);
    for (at, rgba) in stops {
        let _ = write!(out, r#"<a:gs pos="{}">{}</a:gs>"#, (at * 100_000.0) as u32, colour(*rgba));
    }
    let _ =
        write!(out, r#"</a:gsLst><a:lin ang="{}" scaled="0"/></a:gradFill>"#, angle(to[0], to[1]));
    out
}

/// The first family a font list names that is a real font, or a font that everybody has.
fn font(family: &str) -> (String, bool) {
    let first = family.split(',').next().unwrap_or_default();
    let name = first.trim().trim_matches(['"', '\'']);
    match name.to_ascii_lowercase().as_str() {
        "" | "sans-serif" | "system-ui" | "ui-sans-serif" | "-apple-system"
        | "blinkmacsystemfont" => ("Arial".into(), false),
        "serif" | "ui-serif" => ("Times New Roman".into(), false),
        "monospace" | "ui-monospace" => ("Courier New".into(), false),
        _ => (name.into(), true),
    }
}

/// The parts a slide needs: what kind each is, and where.
type Relations = Vec<(&'static str, String)>;

/// A fill that is not seen and can be clicked.
const UNSEEN: &str =
    r#"<a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:solidFill>"#;

struct Writer {
    fit: Fit,
    /// The size of the letters that most words on the slide have.
    usual: f32,
    /// What goes on the slide, in the order it is painted.
    shapes: String,
    /// The last number that a shape was given.
    id: u32,
    /// What the slide leads to and shows, as its relations file has it, by number from 1.
    relations: Relations,
}

impl Writer {
    fn next(&mut self) -> u32 {
        self.id += 1;
        self.id
    }

    fn relation(&mut self, kind: &'static str, target: String) -> usize {
        let one = (kind, target);
        let at = self.relations.iter().position(|r| *r == one).unwrap_or_else(|| {
            self.relations.push(one);
            self.relations.len() - 1
        });
        at + 1
    }

    /// `alt` is what it says to somebody who cannot see it, and none for what only decorates.
    fn head(&mut self, tag: &str, name: &str, alt: Option<&str>, link: Option<&To>, more: &str) {
        let id = self.next();
        let link = link.map(|to| match to {
            To::Page(to) => {
                let to = self.relation("slide", format!("slide{}.xml", to + 1));
                format!(r#"<a:hlinkClick r:id="rId{to}" action="ppaction://hlinksldjump"/>"#)
            }
            To::Address(to) => {
                let to = self.relation("hyperlink", xml_escape(to).to_string());
                format!(r#"<a:hlinkClick r:id="rId{to}"/>"#)
            }
        });
        let (name, descr) = (clean(name), clean(alt.unwrap_or_default()));
        let marked = if alt.is_none() { DECORATES } else { "" };
        let _ = write!(
            self.shapes,
            r#"<p:nv{tag}Pr><p:cNvPr id="{id}" name="{name}"{}>{}{marked}</p:cNvPr>{more}</p:nv{tag}Pr>"#,
            if descr.is_empty() { String::new() } else { format!(r#" descr="{descr}""#) },
            link.unwrap_or_default(),
        );
    }

    /// A shape with nothing in it.
    fn shape(&mut self, name: &str, area: Area, radius: f32, paint: &str, link: Option<&To>) {
        self.shapes.push_str("<p:sp>");
        self.head("Sp", name, Some(""), link, "<p:cNvSpPr/><p:nvPr/>");
        let short = area[2].min(area[3]).max(f32::EPSILON);
        let round = radius / short;
        let form = if round >= 0.495 && (area[2] - area[3]).abs() < 0.5 {
            r#"<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>"#.to_string()
        } else if radius > 0.0 {
            format!(
                r#"<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val {}"/></a:avLst></a:prstGeom>"#,
                (round.min(0.5) * 100_000.0) as u32
            )
        } else {
            r#"<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>"#.to_string()
        };
        let place = self.fit.place(area);
        let _ = write!(self.shapes, "<p:spPr>{place}{form}{paint}</p:spPr></p:sp>");
    }

    /// The outside shadow of a box, as the effect of its shape.
    fn shadow(&self, shadow: &Shadow, [_, _, w, h]: Area) -> String {
        let grown = |side: f32| ((side + 2.0 * shadow.spread) / side.max(1.0) * 100_000.0) as i64;
        format!(
            r#"<a:effectLst><a:outerShdw blurRad="{}" dist="{}" dir="{}" sx="{}" sy="{}" algn="ctr" rotWithShape="0">{}</a:outerShdw></a:effectLst>"#,
            self.fit.long(shadow.blur),
            self.fit.long(shadow.right.hypot(shadow.down)),
            angle(shadow.right, shadow.down),
            grown(w).max(0),
            grown(h).max(0),
            colour(shadow.colour),
        )
    }

    /// A box as shapes.
    fn boxed(&mut self, name: &str, part: &Part, look: &Look, link: Option<&To>) {
        // Cut on a straight edge, it is only a smaller box.
        let mut area = if look.border.is_none() && look.radius == 0.0 && look.gradient.is_none() {
            part.shown
        } else {
            part.area
        };
        let mut radius = look.radius;
        let mut paint = String::new();
        let mut line = String::from("<a:ln><a:noFill/></a:ln>");
        if let Some((width, rgba)) = look.border {
            // A border lies inside the box, and a line on both sides of its edge.
            area = [area[0] + width / 2.0, area[1] + width / 2.0, area[2] - width, area[3] - width];
            area = [area[0], area[1], area[2].max(0.0), area[3].max(0.0)];
            radius = (radius - width / 2.0).max(0.0);
            line = format!(r#"<a:ln w="{}">{}</a:ln>"#, self.fit.long(width), solid(rgba));
        }
        match &look.gradient {
            // One that lets the colour under it through needs that as a shape of its own.
            Some(over) if look.fill[3] > 0 && over.stops.iter().any(|(_, c)| c[3] < 255) => {
                let under = format!("{}<a:ln><a:noFill/></a:ln>", solid(look.fill));
                self.shape(name, area, radius, &under, None);
                paint.push_str(&gradient(over));
            }
            Some(over) => paint.push_str(&gradient(over)),
            // Without a fill, only its line could be clicked.
            None if link.is_some() && look.fill[3] == 0 => paint.push_str(UNSEEN),
            None => paint.push_str(&solid(look.fill)),
        }
        paint.push_str(&line);
        if let Some(shadow) = &look.shadow {
            paint.push_str(&self.shadow(shadow, area));
        }
        if look.fill[3] > 0 || look.border.is_some() || look.gradient.is_some() || link.is_some() {
            self.shape(name, area, radius, &paint, link);
        }
        for (area, rgba) in edges(part, look) {
            let paint = format!("{}<a:ln><a:noFill/></a:ln>", solid(rgba));
            self.shape(&format!("{name}, line"), area, 0.0, &paint, None);
        }
    }

    /// A link on what nobody sees.
    fn link(&mut self, link: &Link) {
        let paint = format!("{UNSEEN}<a:ln><a:noFill/></a:ln>");
        self.shape("Link", link.area, 0.0, &paint, Some(&link.to));
    }

    fn picture(&mut self, called: &Called, media: &str, area: Area, link: Option<&To>) {
        let image = self.relation("image", format!("../media/{media}"));
        self.shapes.push_str("<p:pic>");
        // Somebody who goes there has to know what it is.
        let alt = called.alt.as_deref().or(link.map(|_| called.name.as_str()));
        let lock = r#"<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/>"#;
        self.head("Pic", &called.name, alt, link, lock);
        let place = self.fit.place(area);
        let _ = write!(
            self.shapes,
            r#"<p:blipFill><a:blip r:embed="rId{image}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{place}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>"#
        );
    }

    fn style(&self, run: &Run, fonts: &mut BTreeSet<String>) -> String {
        let (face, own) = font(&run.family);
        if own {
            fonts.insert(face.clone());
        }
        let face = xml_escape(&face);
        let mut set =
            format!(r#"lang="en-US" sz="{}""#, self.fit.points(run.size).clamp(100, 400_000));
        for (on, name) in [
            (run.weight >= 600.0, r#" b="1""#),
            (run.italic, r#" i="1""#),
            (run.underline, r#" u="sng""#),
            (run.strike, r#" strike="sngStrike""#),
        ] {
            if on {
                set.push_str(name);
            }
        }
        if run.spacing != 0.0 {
            let _ = write!(set, r#" spc="{}""#, self.fit.points(run.spacing));
        }
        format!(
            r#"<a:rPr {set} dirty="0">{}<a:latin typeface="{face}"/><a:ea typeface="{face}"/><a:cs typeface="{face}"/></a:rPr>"#,
            solid(run.colour)
        )
    }

    fn text(
        &mut self,
        part: &Part,
        (align, runs): (Align, &[Run]),
        is_title: bool,
        link: Option<&To>,
        fonts: &mut BTreeSet<String>,
    ) {
        let [mut x, y, mut w, h] = part.area;
        let lines = lines(runs);
        let (y, h) = upright(&lines, (y, h));
        let several = lines.len() > 1;
        if let [line] = &lines[..] {
            // An icon beside the words is a picture of its own.
            (x, w) = line.extent();
        }
        // The letters may come out a little wider there, where the font is another one.
        // One line does not wrap, but some programs forget that for a title.
        let size = runs.iter().map(|run| run.size).fold(0.0, f32::max);
        // A heading keeps the lines it has here, since one more would lie on what is below it.
        let letters: usize = runs.iter().map(|run| run.text.chars().count()).sum();
        let stands_out = size >= self.usual * 1.4 || (is_title && letters <= 80);
        let headed =
            several && size >= HEADING && stands_out && lines.len() <= 6 && align != Align::Justify;
        let wraps = several && !headed;
        let spare = match (wraps, is_title) {
            (true, _) => spare(&lines, w),
            (false, true) => w * 0.15,
            (false, false) => 0.0,
        };
        let left = match align {
            Align::Center => spare / 2.0,
            Align::Right => spare,
            _ => 0.0,
        };
        // Lines a set distance apart sit at the bottom of their share of it, and in a browser in the
        // middle. Letters are about 1.2 times as high as their size.
        let pitch = pitch(&lines);
        let low = pitch.map_or(0.0, |pitch| (pitch - size * 1.2) / 2.0);
        let area = [x - left, y - low, w + spare, h];
        let name: String = runs.iter().map(|run| run.text.as_str()).collect::<String>();
        let name: String = name.trim().chars().take(60).collect();
        self.shapes.push_str("<p:sp>");
        let kind = if is_title {
            r#"<p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr>"#
        } else {
            r#"<p:cNvSpPr txBox="1"/><p:nvPr/>"#
        };
        self.head("Sp", &name, Some(""), link, kind);
        let wrap = if wraps { "square" } else { "none" };
        let place = self.fit.place(area);
        let how = match align {
            Align::Left => "l",
            Align::Center => "ctr",
            Align::Right => "r",
            Align::Justify => "just",
        };
        let turn = if leftward(runs) { r#" rtl="1""# } else { "" };
        let apart = match pitch.map(|pitch| self.fit.points(pitch).clamp(100, 158_400)) {
            Some(points) => format!(r#"<a:lnSpc><a:spcPts val="{points}"/></a:lnSpc>"#),
            None => r#"<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>"#.into(),
        };
        let _ = write!(
            self.shapes,
            r#"<p:spPr>{place}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="{wrap}" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="0" indent="0" algn="{how}"{turn}>{apart}<a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>"#
        );
        for (at, line) in lines.iter().enumerate() {
            for (n, run) in line.runs.iter().enumerate() {
                let mut text = if n == 0 { indented(&run.text) } else { run.text.clone() };
                text = text.replace(['\n', '\r', '\t'], " ");
                if n > 0 && is_apart(line.runs[n - 1], run) {
                    text.insert(0, ' ');
                }
                let last = n + 1 == line.runs.len();
                if last && (line.ends || headed) {
                    text.truncate(text.trim_end().len());
                } else if last && !text.ends_with(' ') && !hyphened(&text) {
                    text.push(' ');
                }
                let style = self.style(run, fonts);
                let _ = write!(self.shapes, "<a:r>{style}<a:t>{}</a:t></a:r>", clean(&text));
            }
            if (line.ends || headed) && at + 1 < lines.len() {
                self.shapes.push_str(&"<a:br/>".repeat(1 + line.empty));
            }
        }
        self.shapes.push_str("</a:p></p:txBody></p:sp>");
    }
}

/// The size of the letters that most words have.
fn usual(parts: &[(Part, From)]) -> f32 {
    let mut sizes: BTreeMap<u32, usize> = BTreeMap::new();
    for (part, _) in parts {
        let Is::Text { runs, .. } = &part.is else { continue };
        for run in runs {
            *sizes.entry(run.size.round() as u32).or_default() += run.text.chars().count();
        }
    }
    sizes.into_iter().max_by_key(|(_, letters)| *letters).map_or(0.0, |(size, _)| size as f32)
}

/// From what size of letters on, in pixels, a few lines of words can be a heading.
const HEADING: f32 = 24.0;

/// Text as it can be in XML, which has no place for some letters.
fn clean(text: &str) -> String {
    let kept =
        |c: &char| matches!(c, '\t' | '\n') || (*c >= ' ' && !matches!(c, '\u{fffe}' | '\u{ffff}'));
    xml_escape(&text.chars().filter(kept).collect::<String>())
}

/// What a slide is made of: its shapes, its background and its relations.
fn slide(
    slide: &Slide,
    fit: Fit,
    media: &mut BTreeMap<String, Vec<u8>>,
    fonts: &mut BTreeSet<String>,
) -> Result<(String, Relations), String> {
    // Number 1 is the group that all of it is in.
    let mut out = Writer { fit, usual: 0.0, shapes: String::new(), id: 1, relations: Vec::new() };
    out.relation("slideLayout", "../slideLayouts/slideLayout1.xml".into());
    let mut cuts = Cuts::new(slide);
    let arranged = arrange(&slide.picture.parts, slide.size, |_| false, |words| cuts.shows(words))?;
    let title = title(&arranged, &slide.nesting);
    out.usual = usual(&arranged);
    let parts: Vec<&Part> = arranged.iter().map(|(part, _)| part).collect();

    // One that no thing is as large as needs an unseen shape: under what the link holds, which has it
    // as well, but over the words around it.
    let nesting = &slide.nesting;
    let own = |link: &Link, part: &Part| {
        !matches!(part.is, Is::Text { .. })
            && alike(link.area, part.shown)
            && nesting.has(link, part)
    };
    let bare = slide.links.iter().filter(|link| !parts.iter().any(|part| own(link, part)));
    let bare = bare.map(|link| {
        let first = parts.iter().position(|part| nesting.has(link, part));
        let last = parts.iter().rposition(|part| nesting.is_around(link, part));
        let at = first.max(last.map(|at| at + 1)).unwrap_or(parts.len());
        (at, link)
    });
    let bare: Vec<(usize, &Link)> = bare.collect();
    let mut back = None;
    for at in 0..=parts.len() {
        for (_, link) in bare.iter().filter(|(before, _)| *before == at) {
            out.link(link);
            // What a smaller link in it is on can lie under it now.
            for inner in slide.links.iter().filter(|inner| nesting.is_inside(inner, link)) {
                if parts[..at].iter().any(|part| nesting.has(inner, part)) {
                    out.link(inner);
                }
            }
        }
        let Some((part, from)) = arranged.get(at) else { break };
        // A link goes on all that is in it, since a click reaches only what lies on top. The largest
        // come first.
        let link = slide.links.iter().rfind(|link| nesting.has(link, part));
        let link = link.map(|link| &link.to);
        let called = nesting.called(part);
        let name = called.name.as_str();
        match (*from, &part.is) {
            (From::Picture(only), _) => {
                if let Some((file, bytes, area)) = cuts.cut(only, part)? {
                    out.picture(&called, &file, area, link);
                    media.insert(file, bytes);
                }
            }
            (_, Is::Text { align, runs }) => {
                out.text(part, (*align, runs), title == Some(at), link, fonts);
            }
            (_, Is::Box(look)) => {
                if out.shapes.is_empty() && link.is_none() && is_back(part, look, slide.size) {
                    back = Some(look.fill);
                } else {
                    let mut look = look.clone();
                    if *from == From::Shadowless {
                        look.shadow = None;
                    }
                    out.boxed(name, part, &look, link);
                }
            }
            (_, Is::Picture) => unreachable!("an image is always a picture"),
        }
    }
    let back = back.unwrap_or([255; 4]);
    // A slide of another shape has room beside the artboard, where nothing of it shows.
    let paint = format!("{}<a:ln><a:noFill/></a:ln>", solid(back));
    for area in fit.beside(slide.size, &arranged) {
        out.shape("Beside the artboard", area, 0.0, &paint, None);
    }
    let xml = format!(
        r#"{XML}<p:sld {SPACES}><p:cSld name="{}"><p:bg><p:bgPr>{}<a:effectLst/></p:bgPr></p:bg><p:spTree>{GROUP}{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"#,
        clean(slide.name),
        solid(back),
        out.shapes
    );
    Ok((xml, out.relations))
}

/// That something only decorates, as PowerPoint has it, so that a screen reader passes over it.
const DECORATES: &str = r#"<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>"#;
const XML: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#;
const SPACES: &str = r#"xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main""#;
const GROUP: &str = r#"<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>"#;
const MAP: &str = r#"<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>"#;

fn relations(all: &[(&str, String)]) -> String {
    let kind = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let mut out = format!(
        r#"{XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#
    );
    for (at, (name, target)) in all.iter().enumerate() {
        let kind = match *name {
            "core-properties" => {
                "http://schemas.openxmlformats.org/package/2006/relationships/metadata".into()
            }
            _ => kind.to_string(),
        };
        let _ = write!(
            out,
            r#"<Relationship Id="rId{}" Type="{kind}/{name}" Target="{target}"{}/>"#,
            at + 1,
            if *name == "hyperlink" { r#" TargetMode="External""# } else { "" }
        );
    }
    out + "</Relationships>"
}

/// The colours and fonts a slide has for what somebody adds to it.
fn theme(face: &str) -> String {
    let face = xml_escape(face);
    let mut colours = String::new();
    for (name, value) in [
        ("dk1", "1F2328"),
        ("lt1", "FFFFFF"),
        ("dk2", "424A53"),
        ("lt2", "F3F4F6"),
        ("accent1", "2F5D8A"),
        ("accent2", "C2703D"),
        ("accent3", "3F7D58"),
        ("accent4", "8A5A9E"),
        ("accent5", "B08A2E"),
        ("accent6", "5B6B7A"),
        ("hlink", "2F5D8A"),
        ("folHlink", "8A5A9E"),
    ] {
        let _ = write!(colours, r#"<a:{name}><a:srgbClr val="{value}"/></a:{name}>"#);
    }
    let fonts = format!(r#"<a:latin typeface="{face}"/><a:ea typeface=""/><a:cs typeface=""/>"#);
    let fill = r#"<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>"#;
    let line = format!(r#"<a:ln w="9525">{fill}</a:ln>"#);
    let effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
    format!(
        r#"{XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Design"><a:themeElements><a:clrScheme name="Design">{colours}</a:clrScheme><a:fontScheme name="Design"><a:majorFont>{fonts}</a:majorFont><a:minorFont>{fonts}</a:minorFont></a:fontScheme><a:fmtScheme name="Design"><a:fillStyleLst>{fill}{fill}{fill}</a:fillStyleLst><a:lnStyleLst>{line}{line}{line}</a:lnStyleLst><a:effectStyleLst>{effect}{effect}{effect}</a:effectStyleLst><a:bgFillStyleLst>{fill}{fill}{fill}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>"#
    )
}

fn placeholder(id: u32, name: &str, kind: &str, [x, y, w, h]: [i64; 4]) -> String {
    format!(
        r#"<p:sp><p:nvSpPr><p:cNvPr id="{id}" name="{name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph {kind}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>"#
    )
}

fn notes_slide(notes: &str) -> String {
    let mut lines = String::new();
    for line in notes.lines() {
        let _ = write!(
            lines,
            r#"<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>{}</a:t></a:r></a:p>"#,
            clean(line)
        );
    }
    format!(
        r#"{XML}<p:notes {SPACES}><p:cSld><p:spTree>{GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>{lines}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>"#
    )
}

/// Write the file.
pub(super) fn write(title: &str, slides: &[Slide]) -> Result<Deck, String> {
    // The size that has the most room, and the first of those: on it a small one still shows as it is.
    let room = |slide: &Slide| slide.size.0 * slide.size.1;
    let largest = |a: f64, b: &Slide| a.max(room(b));
    let most = slides.iter().fold(0.0, largest);
    let largest = slides.iter().find(|slide| room(slide) >= most);
    let largest = largest.ok_or("There are no slides.")?.size;
    let shrink = (SIDE / (largest.0.max(largest.1) * PIXEL)).min(1.0);
    // Nor may a side be shorter than an inch.
    let side = |pixels: f64| (pixels * PIXEL * shrink).round().max(914_400.0);
    let size = (side(largest.0), side(largest.1));
    let (mut media, mut fonts) = (BTreeMap::new(), BTreeSet::new());
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut kinds = String::new();
    let mut file = |name: String, kind: &str, text: String| {
        if !kind.is_empty() {
            let _ = write!(
                kinds,
                r#"<Override PartName="/{name}" ContentType="application/vnd.openxmlformats-{kind}+xml"/>"#
            );
        }
        files.push((name, text.into_bytes()));
    };
    let show = "officedocument.presentationml";
    let with_notes = slides.iter().any(|slide| slide.notes.is_some());
    for (at, one) in slides.iter().enumerate() {
        let n = at + 1;
        let (xml, mut related) = slide(one, Fit::new(one.size, size), &mut media, &mut fonts)?;
        if let Some(notes) = one.notes {
            related.push(("notesSlide", format!("../notesSlides/notesSlide{n}.xml")));
            let name = format!("ppt/notesSlides/notesSlide{n}.xml");
            file(name, &format!("{show}.notesSlide"), notes_slide(notes));
            let back = [
                ("notesMaster", "../notesMasters/notesMaster1.xml".into()),
                ("slide", format!("../slides/slide{n}.xml")),
            ];
            let name = format!("ppt/notesSlides/_rels/notesSlide{n}.xml.rels");
            file(name, "", relations(&back));
        }
        file(format!("ppt/slides/slide{n}.xml"), &format!("{show}.slide"), xml);
        file(format!("ppt/slides/_rels/slide{n}.xml.rels"), "", relations(&related));
    }

    // What the slides have in common.
    let face = fonts.iter().next().map_or("Arial", String::as_str);
    let mut related = vec![
        ("slideMaster", "slideMasters/slideMaster1.xml".to_string()),
        ("theme", "theme/theme1.xml".to_string()),
    ];
    let mut list = String::new();
    for at in 0..slides.len() {
        related.push(("slide", format!("slides/slide{}.xml", at + 1)));
        let _ = write!(list, r#"<p:sldId id="{}" r:id="rId{}"/>"#, 256 + at, related.len());
    }
    let mut notes_list = String::new();
    if with_notes {
        related.push(("notesMaster", "notesMasters/notesMaster1.xml".into()));
        notes_list = format!(
            r#"<p:notesMasterIdLst><p:notesMasterId r:id="rId{}"/></p:notesMasterIdLst>"#,
            related.len()
        );
        let image = r#"<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>"#;
        let body = placeholder(
            3,
            "Notes",
            r#"type="body" idx="1""#,
            [685_800, 4_400_550, 5_486_400, 3_600_450],
        );
        let master = format!(
            r#"{XML}<p:notesMaster {SPACES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>{GROUP}{image}{body}</p:spTree></p:cSld>{MAP}</p:notesMaster>"#
        );
        file("ppt/notesMasters/notesMaster1.xml".into(), &format!("{show}.notesMaster"), master);
        let back = [("theme", "../theme/theme2.xml".to_string())];
        file("ppt/notesMasters/_rels/notesMaster1.xml.rels".into(), "", relations(&back));
        file("ppt/theme/theme2.xml".into(), "officedocument.theme", theme(face));
    }
    let (width, height) = (size.0 as i64, size.1 as i64);
    file(
        "ppt/presentation.xml".into(),
        &format!("{show}.presentation.main"),
        format!(
            r#"{XML}<p:presentation {SPACES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>{notes_list}<p:sldIdLst>{list}</p:sldIdLst><p:sldSz cx="{width}" cy="{height}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>"#
        ),
    );
    file("ppt/_rels/presentation.xml.rels".into(), "", relations(&related));
    file("ppt/theme/theme1.xml".into(), "officedocument.theme", theme(face));
    let head = placeholder(
        2,
        "Title",
        r#"type="title""#,
        [width / 20, height / 20, width * 9 / 10, height / 6],
    );
    let white = r#"<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>"#;
    let words = r#"<a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>"#;
    file(
        "ppt/slideMasters/slideMaster1.xml".into(),
        &format!("{show}.slideMaster"),
        format!(
            r#"{XML}<p:sldMaster {SPACES}><p:cSld>{white}<p:spTree>{GROUP}{head}</p:spTree></p:cSld>{MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>{words}</p:titleStyle><p:bodyStyle>{words}</p:bodyStyle><p:otherStyle>{words}</p:otherStyle></p:txStyles></p:sldMaster>"#
        ),
    );
    let of_master = [
        ("slideLayout", "../slideLayouts/slideLayout1.xml".to_string()),
        ("theme", "../theme/theme1.xml".to_string()),
    ];
    file("ppt/slideMasters/_rels/slideMaster1.xml.rels".into(), "", relations(&of_master));
    file(
        "ppt/slideLayouts/slideLayout1.xml".into(),
        &format!("{show}.slideLayout"),
        format!(
            r#"{XML}<p:sldLayout {SPACES} type="titleOnly" preserve="1"><p:cSld name="Design"><p:spTree>{GROUP}{head}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"#
        ),
    );
    let of_layout = [("slideMaster", "../slideMasters/slideMaster1.xml".to_string())];
    file("ppt/slideLayouts/_rels/slideLayout1.xml.rels".into(), "", relations(&of_layout));
    let core = format!(
        r#"{XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{}</dc:title></cp:coreProperties>"#,
        clean(title)
    );
    file("docProps/core.xml".into(), "", core);
    let root = [
        ("officeDocument", "ppt/presentation.xml".to_string()),
        ("core-properties", "docProps/core.xml".to_string()),
    ];
    file("_rels/.rels".into(), "", relations(&root));
    let kinds = format!(
        r#"{XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>{kinds}</Types>"#
    );
    // Some readers want this one first.
    files.insert(0, ("[Content_Types].xml".into(), kinds.into_bytes()));
    files.extend(media.into_iter().map(|(name, bytes)| (format!("ppt/media/{name}"), bytes)));
    let bytes = pack(&files).map_err(|e| format!("Could not make the PowerPoint file: {e}"))?;
    Ok(Deck { bytes, fonts })
}

/// The same slides always make the same bytes.
fn pack(files: &[(String, Vec<u8>)]) -> zip::result::ZipResult<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in files {
        let method = match name.ends_with(".png") {
            true => CompressionMethod::Stored,
            false => CompressionMethod::Deflated,
        };
        zip.start_file(name.as_str(), SimpleFileOptions::default().compression_method(method))?;
        zip.write_all(bytes)?;
    }
    Ok(zip.finish()?.into_inner())
}
