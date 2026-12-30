//! Pictures: upright, no larger than they need to be, and without what a camera noted about them.

use std::io::Cursor;

use image::codecs::gif::GifDecoder;
use image::codecs::jpeg::{JpegDecoder, JpegEncoder};
use image::codecs::png::{PngDecoder, PngEncoder};
use image::codecs::webp::WebPDecoder;
use image::imageops::FilterType;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageResult};

use crate::clean::{png_turned, without_notes};
use crate::{Contents, Kind};

const DAMAGED: &str = "The picture is damaged and cannot be read.";
const QUALITY: u8 = 88;
const UPRIGHT: Orientation = Orientation::NoTransforms;

struct Decoded {
    image: DynamicImage,
    profile: Option<Vec<u8>>,
}

fn decode(mut decoder: impl ImageDecoder) -> ImageResult<Decoded> {
    let profile = decoder.icc_profile()?;
    Ok(Decoded { image: DynamicImage::from_decoder(decoder)?, profile })
}

/// Make a picture ready: upright, and its longest side at most `side`. One that is so already keeps its
/// bytes, but for what a camera wrote into them.
pub(crate) fn fit(kind: Kind, bytes: &[u8], side: u32) -> Result<Contents, String> {
    let broken = |_| DAMAGED.to_string();
    let read = Cursor::new(bytes);
    let (size, moves, turned) = match kind {
        Kind::Png => {
            let decoder = PngDecoder::new(read).map_err(broken)?;
            (decoder.dimensions(), false, png_turned(bytes).unwrap_or(UPRIGHT))
        }
        Kind::Gif => (GifDecoder::new(read).map_err(broken)?.dimensions(), true, UPRIGHT),
        Kind::Webp => {
            let mut decoder = WebPDecoder::new(read).map_err(broken)?;
            let turned = decoder.orientation().unwrap_or(UPRIGHT);
            (decoder.dimensions(), decoder.has_animation(), turned)
        }
        _ => {
            let mut decoder = JpegDecoder::new(read).map_err(broken)?;
            (decoder.dimensions(), false, decoder.orientation().map_err(broken)?)
        }
    };
    if moves || (turned == UPRIGHT && size.0.max(size.1) <= side) {
        match without_notes(kind, bytes) {
            Some(file) => {
                let file = (file != bytes).then_some(file);
                return Ok(Contents { size: Some(size), file, ..Default::default() });
            }
            None if moves => return Err(DAMAGED.into()),
            // Made anew from what it shows, it has none either.
            None => {}
        }
    }
    let read = Cursor::new(bytes);
    let decoded = match kind {
        Kind::Png => PngDecoder::new(read).and_then(decode),
        Kind::Webp => WebPDecoder::new(read).and_then(decode),
        _ => JpegDecoder::new(read).and_then(decode),
    };
    let Decoded { mut image, profile } = decoded.map_err(broken)?;
    if image.width().max(image.height()) > side {
        image = image.resize(side, side, FilterType::Lanczos3);
    }
    image.apply_orientation(turned);
    let mut out = Vec::new();
    // A drawing or a screenshot stays sharp, and a photo stays small.
    let ending = if kind == Kind::Png || image.color().has_alpha() {
        write(PngEncoder::new(&mut out), &image, profile)
    } else {
        let image = DynamicImage::from(image.to_rgb8());
        write(JpegEncoder::new_with_quality(&mut out, QUALITY), &image, profile)
    }
    .map_err(broken)
    .map(|()| if out.starts_with(b"\x89PNG") { "png" } else { "jpg" })?;
    let size = Some((image.width(), image.height()));
    Ok(Contents { size, file: Some(out), ending: ending.into(), ..Default::default() })
}

fn write(
    mut encoder: impl ImageEncoder,
    image: &DynamicImage,
    profile: Option<Vec<u8>>,
) -> ImageResult<()> {
    if let Some(profile) = profile {
        // A picture without its profile only looks a little paler.
        let _ = encoder.set_icc_profile(profile);
    }
    image.write_with_encoder(encoder)
}

/// The size an SVG gives itself, when it does.
pub(crate) fn svg_size(bytes: &[u8]) -> Result<Option<(u32, u32)>, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "The SVG is not UTF-8 text.")?;
    let options = roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() };
    let xml = roxmltree::Document::parse_with_options(text.trim_start_matches('\u{feff}'), options)
        .map_err(|e| format!("The SVG is damaged: {e}."))?;
    let root = xml.root_element();
    if root.tag_name().name() != "svg" {
        return Err("This is not an SVG picture.".into());
    }
    let side = |name| {
        let text: &str = root.attribute(name)?;
        text.trim().trim_end_matches("px").parse::<f64>().ok()
    };
    let drawn = side("width").zip(side("height")).or_else(|| {
        let mut box_ = root.attribute("viewBox")?.split([' ', ',']).filter(|n| !n.is_empty());
        box_.nth(1)?;
        Some((box_.next()?.parse().ok()?, box_.next()?.parse().ok()?))
    });
    let whole = |(w, h): (f64, f64)| (w.round() as u32, h.round() as u32);
    Ok(drawn.map(whole).filter(|(w, h)| *w > 0 && *h > 0))
}
