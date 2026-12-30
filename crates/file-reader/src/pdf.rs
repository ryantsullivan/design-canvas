//! PDF files: their words by page, and the photos in them.

use std::panic::{AssertUnwindSafe, catch_unwind};

use pdf_extract::{Document, Object, PlainTextOutput, output_doc_page};

use crate::markdown::block;
use crate::{Contents, INNER_SIDE, Kind, MAX_PICTURE_BYTES, MAX_PICTURES, picture};

pub(crate) fn read(bytes: &[u8]) -> Result<Contents, String> {
    let document =
        Document::load_mem(bytes).map_err(|_| "The PDF is damaged and cannot be read.")?;
    if document.is_encrypted() {
        return Err("The PDF has a password. Save it without one first.".into());
    }
    let count = document.get_pages().len();
    let mut out = Contents { parts: Some(count), ..Default::default() };
    let (mut text, mut unread) = (String::new(), Vec::new());
    for at in 1..=count {
        let Some(page) = words(&document, at) else {
            unread.push(at.to_string());
            continue;
        };
        let lines: Vec<String> = page
            .lines()
            .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
            .collect();
        let page = lines.join("\n");
        if !page.trim().is_empty() {
            block(&mut text, &format!("## Page {at}"));
            block(&mut text, page.trim());
        }
    }
    if text.is_empty() {
        out.notes.push("No words could be read from this PDF. Look at its pages instead.".into());
    } else {
        out.text = Some(text);
        if !unread.is_empty() {
            let (some, more) = unread.split_at(unread.len().min(20));
            let more = if more.is_empty() { "" } else { " and more" };
            let pages = if unread.len() == 1 { "page" } else { "pages" };
            let some = some.join(", ");
            out.notes.push(format!("The words of {pages} {some}{more} could not be read."));
        }
    }
    photos(&document, &mut out);
    Ok(out)
}

/// The words of one page. It gives up on some that readers can show, by a panic too.
fn words(document: &Document, page: usize) -> Option<String> {
    let read = || {
        let mut out = String::new();
        let page = u32::try_from(page).ok()?;
        output_doc_page(document, &mut PlainTextOutput::new(&mut out), page).ok()?;
        Some(out)
    };
    catch_unwind(AssertUnwindSafe(read)).ok().flatten()
}

/// Take the photos out, which are JPEG files inside the PDF.
fn photos(document: &Document, out: &mut Contents) {
    let mut size = 0;
    for object in document.objects.values() {
        let Object::Stream(stream) = object else { continue };
        let is = |key: &[u8], name: &[u8]| {
            let named = |value: &Object| value.as_name().is_ok_and(|n| n == name);
            stream.dict.get(key).is_ok_and(|value| match value.as_array() {
                Ok(list) => list.len() == 1 && named(&list[0]),
                Err(_) => named(value),
            })
        };
        // One in the colours of a printer would come out wrong.
        if !is(b"Subtype", b"Image")
            || !is(b"Filter", b"DCTDecode")
            || is(b"ColorSpace", b"DeviceCMYK")
        {
            continue;
        }
        let Ok(read) = picture::fit(Kind::Jpeg, &stream.content, INNER_SIDE) else { continue };
        if read.size.is_some_and(|(w, h)| w.min(h) < 48) {
            continue;
        }
        let file = read.file.unwrap_or_else(|| stream.content.clone());
        size += file.len();
        let taken = out.pictures.len();
        if taken == MAX_PICTURES || size > MAX_PICTURE_BYTES {
            out.notes.push(format!("Only the first {taken} photos in it were taken out."));
            break;
        }
        out.pictures.push((format!("pictures/{}.jpg", taken + 1), file));
    }
}
