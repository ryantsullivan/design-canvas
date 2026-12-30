//! Pictures without what a camera or a program noted in them, such as the place a photo was taken.
//! What is shown stays byte for byte the same.

use image::metadata::Orientation;

use crate::Kind;

/// The picture without its notes, or nothing when it is too damaged to tell where they are.
pub(crate) fn without_notes(kind: Kind, bytes: &[u8]) -> Option<Vec<u8>> {
    match kind {
        Kind::Jpeg => jpeg(bytes),
        Kind::Png => png(bytes),
        Kind::Webp => webp(bytes),
        Kind::Gif => gif(bytes),
        _ => None,
    }
}

/// The parts of a JPEG up to the end of its first picture. Phones put more pictures after that one, each
/// with notes of its own. Of the parts for programs, only those that change the colours stay.
fn jpeg(bytes: &[u8]) -> Option<Vec<u8>> {
    let (mut out, mut at) = (bytes.get(..2)?.to_vec(), 2);
    let mut shown = false;
    while let Some(&[start, mark]) = bytes.get(at..at + 2) {
        // Some programs leave a few bytes between the parts, which readers pass over.
        if start != 0xff || mark == 0 {
            at += 1;
            continue;
        }
        if mark == 0xd9 {
            out.extend([0xff, mark]);
            return Some(out);
        }
        // A byte that only fills, or a mark without anything in it.
        if matches!(mark, 0xff | 0x01 | 0xd0..=0xd8) {
            at += if mark == 0xff { 1 } else { 2 };
            continue;
        }
        let long = bytes.get(at + 2..at + 4).and_then(|b| b.first_chunk());
        let long = long.map_or(usize::MAX, |b| usize::from(u16::from_be_bytes(*b)));
        let mut end = at.saturating_add(2).saturating_add(long);
        // It stops halfway. What came before is what there is of the picture.
        let Some(part) = bytes.get(at..end) else { break };
        // After the head of a scan comes the picture, up to a mark that is not part of it.
        if mark == 0xda {
            shown = true;
            let is_mark = |w: &[u8]| w[0] == 0xff && !matches!(w[1], 0 | 0xd0..=0xd7);
            let rest = &bytes[end..];
            end += rest.windows(2).position(is_mark).unwrap_or(rest.len());
        }
        let keep = match mark {
            0xe0 | 0xee => true,
            0xe2 => part.get(4..15) == Some(b"ICC_PROFILE"),
            0xe1..=0xef | 0xfe => false,
            _ => true,
        };
        if keep {
            out.extend_from_slice(&bytes[at..end]);
        }
        at = end;
    }
    shown.then_some(out)
}

/// How a PNG is to be turned. It can say so after the picture itself.
pub(crate) fn png_turned(bytes: &[u8]) -> Option<Orientation> {
    let mut at = 8;
    while let Some(head) = bytes.get(at..at + 8) {
        let long = u32::from_be_bytes(*head.first_chunk()?) as usize;
        let end = at.checked_add(long)?.checked_add(12)?;
        if &head[4..] == b"eXIf" {
            return Orientation::from_exif_chunk(bytes.get(at + 8..end - 4)?);
        }
        at = end;
    }
    None
}

fn png(bytes: &[u8]) -> Option<Vec<u8>> {
    let (mut out, mut at) = (bytes.get(..8)?.to_vec(), 8);
    while let Some(head) = bytes.get(at..at + 8) {
        let long = u32::from_be_bytes(*head.first_chunk()?) as usize;
        let end = at.checked_add(long)?.checked_add(12)?.min(bytes.len());
        if !matches!(&head[4..], b"eXIf" | b"tEXt" | b"zTXt" | b"iTXt" | b"tIME") {
            out.extend_from_slice(&bytes[at..end]);
        }
        at = end;
        if &head[4..] == b"IEND" {
            break;
        }
    }
    Some(out)
}

fn webp(bytes: &[u8]) -> Option<Vec<u8>> {
    let (mut out, mut at) = (bytes.get(..12)?.to_vec(), 12);
    let mut exif = 0;
    let all = u32::from_le_bytes(*bytes.get(4..8)?.first_chunk()?) as usize;
    let bytes = &bytes[..bytes.len().min(all.checked_add(8)?)];
    while let Some(head) = bytes.get(at..at + 8) {
        let long = u32::from_le_bytes(*head.last_chunk()?) as usize;
        let end = at.checked_add(8)?.checked_add(long)?.checked_add(long % 2)?.min(bytes.len());
        let turned = match &head[..4] {
            b"EXIF" => bytes.get(at + 8..end).and_then(Orientation::from_exif_chunk),
            _ => None,
        };
        if let Some(turned) = turned.filter(|t| *t != Orientation::NoTransforms) {
            // Nothing but which way is up.
            out.extend(b"EXIF\x1a\0\0\0II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0");
            out.extend([turned.to_exif(), 0, 0, 0, 0, 0, 0, 0]);
            exif = 0b1000;
        } else if !matches!(&head[..4], b"EXIF" | b"XMP ") {
            out.extend_from_slice(&bytes[at..end]);
        }
        at = end;
    }
    // The first part says which others there are.
    if out.get(12..16) == Some(b"VP8X")
        && let Some(has) = out.get_mut(20)
    {
        *has = *has & !0b1100 | exif;
    }
    let long = u32::try_from(out.len() - 8).ok()?;
    out[4..8].copy_from_slice(&long.to_le_bytes());
    Some(out)
}

fn gif(bytes: &[u8]) -> Option<Vec<u8>> {
    let colors = |flags: u8| if flags & 0x80 == 0 { 0 } else { 3 << ((flags & 7) + 1) };
    // The end of a run of blocks, each of which says how long it is, up to an empty one.
    let run = |mut at: usize| {
        while let Some(long) = bytes.get(at).filter(|long| **long != 0) {
            at += 1 + usize::from(*long);
        }
        (at + 1).min(bytes.len())
    };
    let mut at = 13 + colors(*bytes.get(10)?);
    let mut out = bytes.get(..at)?.to_vec();
    loop {
        let (end, keep) = match bytes.get(at) {
            Some(0x21) => {
                let what = bytes.get(at + 1).copied().unwrap_or(0xfe);
                // Only how often a film repeats is of use to who shows it.
                let of_program = bytes.get(at + 3..at + 14);
                let repeats = matches!(of_program, Some(b"NETSCAPE2.0" | b"ANIMEXTS1.0"));
                (run(at + 2), what != 0xfe && (what != 0xff || repeats))
            }
            Some(0x2c) => (run(at + 11 + colors(bytes.get(at + 9).copied().unwrap_or(0))), true),
            // The end, or where it stops early.
            _ => {
                out.push(0x3b);
                return Some(out);
            }
        };
        if keep {
            out.extend_from_slice(&bytes[at..end]);
        }
        at = end;
    }
}

/// Whether an AVIF has notes. They are spread through the file, so they cannot simply be left out.
pub(crate) fn avif_has_notes(bytes: &[u8]) -> bool {
    let mut at = 0;
    while let Some(head) = bytes.get(at..at + 8) {
        let long = u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize;
        let end = match long {
            0 => bytes.len(),
            1 => match bytes.get(at + 8..at + 16).and_then(|b| b.first_chunk()) {
                Some(long) => at.saturating_add(u64::from_be_bytes(*long) as usize),
                None => return false,
            },
            long => at.saturating_add(long),
        }
        .min(bytes.len());
        if &head[4..] == b"meta" {
            let names = |w: &[u8]| w == b"Exif" || w == b"mime";
            return bytes[at..end].windows(4).any(names);
        }
        if end < at + 8 {
            return false;
        }
        at = end;
    }
    false
}
