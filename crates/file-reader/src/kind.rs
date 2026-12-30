//! What a file is, going by what is in it and not by its name.

use serde::{Deserialize, Serialize};

use crate::archive::Archive;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Png,
    Jpeg,
    Gif,
    Webp,
    Avif,
    Svg,
    Mp4,
    Webm,
    Mp3,
    Wav,
    Pdf,
    Word,
    Slides,
    Sheet,
    /// Plain text, Markdown or CSV, by its name.
    Text,
}

impl Kind {
    pub fn is_picture(self) -> bool {
        matches!(self, Self::Png | Self::Jpeg | Self::Gif | Self::Webp | Self::Avif | Self::Svg)
    }

    pub fn is_video(self) -> bool {
        matches!(self, Self::Mp4 | Self::Webm)
    }

    pub fn is_sound(self) -> bool {
        matches!(self, Self::Mp3 | Self::Wav)
    }

    /// The ending of such a file's name. Text keeps the one it has.
    pub fn ending(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Gif => "gif",
            Self::Webp => "webp",
            Self::Avif => "avif",
            Self::Svg => "svg",
            Self::Mp4 => "mp4",
            Self::Webm => "webm",
            Self::Mp3 => "mp3",
            Self::Wav => "wav",
            Self::Pdf => "pdf",
            Self::Word => "docx",
            Self::Slides => "pptx",
            Self::Sheet => "xlsx",
            Self::Text => "txt",
        }
    }
}

/// What the file is, or why it cannot be used.
pub fn kind_of(name: &str, bytes: &[u8]) -> Result<Kind, String> {
    let has = |at: usize, what: &[u8]| bytes.get(at..at + what.len()) == Some(what);
    let ending = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    if bytes.is_empty() {
        return Err("The file is empty.".into());
    }
    if has(0, b"\x89PNG\r\n\x1a\n") {
        return Ok(Kind::Png);
    }
    if has(0, b"\xff\xd8\xff") {
        return Ok(Kind::Jpeg);
    }
    if has(0, b"GIF8") {
        return Ok(Kind::Gif);
    }
    if has(0, b"RIFF") {
        match bytes.get(8..12) {
            Some(b"WEBP") => return Ok(Kind::Webp),
            Some(b"WAVE") => return Ok(Kind::Wav),
            _ => {}
        }
    }
    if has(4, b"ftyp") {
        // The first name says what it is, and the others what else can play it.
        let long = bytes.first_chunk().map_or(0, |b| u32::from_be_bytes(*b) as usize).min(256);
        let others = bytes.get(16..long).unwrap_or_default();
        let plays = |brand: &[u8]| {
            matches!(brand, b"avc1" | b"dash" | b"M4V " | b"M4VH" | b"M4VP" | b"MSNV" | b"f4v ")
                || [&b"iso"[..], b"mp4", b"3gp"].iter().any(|start| brand.starts_with(start))
        };
        return match bytes.get(8..12) {
            Some(b"avif" | b"avis") => Ok(Kind::Avif),
            Some(b"heic" | b"heix" | b"hevc" | b"hevx" | b"mif1" | b"msf1" | b"heim" | b"heis") => {
                Err("HEIC photos cannot be read here. Save it as a JPEG first.".into())
            }
            Some(b"qt  ") => {
                Err("QuickTime films do not play in every browser. Save it as an MP4 first.".into())
            }
            Some(b"M4A " | b"M4B " | b"M4P ") => {
                Err("M4A sound cannot be used here. Save it as an MP3 or WAV first.".into())
            }
            Some(b"crx ") => Err("Raw photos cannot be read here. Save it as a JPEG first.".into()),
            Some(first) if plays(first) || others.as_chunks::<4>().0.iter().any(|b| plays(b)) => {
                Ok(Kind::Mp4)
            }
            _ => Err("This kind of film cannot be used here. Save it as an MP4 first.".into()),
        };
    }
    if has(0, b"\x1a\x45\xdf\xa3") {
        let start = &bytes[..bytes.len().min(256)];
        return match start.windows(4).any(|w| w == b"webm") {
            true => Ok(Kind::Webm),
            false => {
                Err("Matroska films do not play in every browser. Save it as an MP4 or WebM first."
                    .into())
            }
        };
    }
    if has(0, b"ID3") || (ending == "mp3" && bytes[0] == 0xff) {
        return Ok(Kind::Mp3);
    }
    // The mark can come after a few bytes of something else.
    if bytes[..bytes.len().min(1024)].windows(5).any(|w| w == b"%PDF-") {
        return Ok(Kind::Pdf);
    }
    if has(0, b"PK\x03\x04") {
        let archive = Archive::open(bytes)?;
        let kinds = [
            ("word/document.xml", Kind::Word),
            ("ppt/presentation.xml", Kind::Slides),
            ("xl/workbook.xml", Kind::Sheet),
        ];
        let found = kinds.into_iter().find(|(part, _)| archive.has(part)).map(|(_, kind)| kind);
        return found.ok_or_else(|| match ending.as_str() {
            "xlsb" => "Excel’s binary format cannot be read here. Save it as .xlsx first.".into(),
            _ => "This is an archive. Add the files in it one at a time.".into(),
        });
    }
    if has(0, b"\xd0\xcf\x11\xe0") {
        return Err("This Office file is in an older format or has a password. Save it as .docx, .pptx or .xlsx without one first.".into());
    }
    let start = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_lowercase();
    if start.contains("<svg") && (ending == "svg" || start.trim_start().starts_with('<')) {
        return Ok(Kind::Svg);
    }
    match ending.as_str() {
        "txt" | "md" | "markdown" | "csv" | "tsv" => Ok(Kind::Text),
        _ => Err("This kind of file cannot be used here. Pictures, films, PDF, Word, PowerPoint, Excel, Markdown, CSV and text files can.".into()),
    }
}
