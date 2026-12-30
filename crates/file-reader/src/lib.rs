//! What a person brings into a design, made ready to use: photos turned upright and made smaller, and
//! PDF, Word, PowerPoint and Excel files as Markdown with their pictures beside it.
//!
//! Such a file can come from anywhere, so it is read in a process of its own with a limit to its time
//! and memory ([`Reader`]). That process is the same program, started again, which is why a program
//! that uses this calls [`run_if_child`] first in its `main`.

use serde::{Deserialize, Serialize};

mod archive;
mod child;
mod clean;
mod kind;
// The limits of the renderer, which reads files that can come from anywhere too.
#[path = "../../../vendor/canvas-design/engine/crates/canvas-look/src/limit.rs"]
mod limit;
mod markdown;
mod pdf;
mod picture;
mod sheet;
mod slides;
mod word;

pub use child::{Reader, run_if_child};
pub use kind::{Kind, kind_of};

/// The longest side of a picture that is brought in, in pixels: enough for a full screen at twice the
/// density of an artboard.
pub const PICTURE_SIDE: u32 = 2560;

/// The longest side of a picture from inside a document.
const INNER_SIDE: u32 = 1600;

/// The most pictures taken out of one document.
const MAX_PICTURES: usize = 60;

/// The most that those pictures may take together, in bytes.
const MAX_PICTURE_BYTES: usize = 48 << 20;

/// The most Markdown made of one document, in bytes.
const MAX_TEXT: usize = 512 << 10;

/// What a file turned out to hold.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Contents {
    /// The size of a picture in pixels, where it is known.
    pub size: Option<(u32, u32)>,
    /// What the file is as it should be kept, when that is not as it came.
    #[serde(skip)]
    pub file: Option<Vec<u8>>,
    /// The ending for the name of that file.
    pub ending: String,
    /// The words of a document, as Markdown.
    #[serde(skip)]
    pub text: Option<String>,
    /// How many pages, slides or sheets it has.
    pub parts: Option<usize>,
    /// The pictures in a document, by the name the Markdown has for them.
    #[serde(skip)]
    pub pictures: Vec<(String, Vec<u8>)>,
    /// What was left out or could not be read, as sentences.
    pub notes: Vec<String>,
}

/// Read a file. Use [`Reader`] for one that somebody else made: this can take long, and end the process.
pub fn read(kind: Kind, bytes: Vec<u8>) -> Result<Contents, String> {
    let ending = kind.ending().to_string();
    let mut out = match kind {
        Kind::Png | Kind::Jpeg | Kind::Gif | Kind::Webp => {
            picture::fit(kind, &bytes, PICTURE_SIDE)?
        }
        Kind::Svg => Contents { size: picture::svg_size(&bytes)?, ..Default::default() },
        Kind::Pdf => pdf::read(&bytes)?,
        Kind::Word => word::read(bytes)?,
        Kind::Slides => slides::read(bytes)?,
        Kind::Sheet => sheet::read(bytes)?,
        Kind::Text => Contents { text: Some(plain_text(&bytes)?), ..Default::default() },
        Kind::Avif if clean::avif_has_notes(&bytes) => {
            return Err("This AVIF picture has details from a camera or a program in it, which cannot be taken out here. Save it as a JPEG or PNG first.".into());
        }
        Kind::Avif | Kind::Mp4 | Kind::Webm | Kind::Mp3 | Kind::Wav => Contents::default(),
    };
    if out.ending.is_empty() {
        out.ending = ending;
    }
    if let Some(text) = &mut out.text
        && text.len() > MAX_TEXT
    {
        let end = (0..=MAX_TEXT).rev().find(|at| text.is_char_boundary(*at)).unwrap_or(0);
        text.truncate(end);
        out.notes.push("Only the first 512 KB of its text are here.".into());
    }
    Ok(out)
}

fn plain_text(bytes: &[u8]) -> Result<String, String> {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    String::from_utf8(bytes.to_vec())
        .map_err(|_| "This text is not UTF-8. Save it as UTF-8.".into())
}
