//! The zip archive that a Word, PowerPoint or Excel file is, and the XML in it.

use std::cell::RefCell;
use std::collections::HashMap;
use std::io::{Cursor, Read};

use roxmltree::{Document, Node};

use crate::clean::avif_has_notes;
use crate::{Contents, INNER_SIDE, Kind, MAX_PICTURE_BYTES, MAX_PICTURES, kind_of, picture};

/// The most that one part of an archive may unpack to, in bytes.
const MAX_PART: u64 = 128 << 20;

pub(crate) struct Archive<B: AsRef<[u8]>>(RefCell<zip::ZipArchive<Cursor<B>>>);

/// What a part points at, by the id it uses for it.
pub(crate) type Links = HashMap<String, Link>;

pub(crate) struct Link {
    /// The last word of its type, such as `image` or `notesSlide`.
    pub(crate) what: String,
    /// The part, or an address outside the file.
    pub(crate) to: String,
    pub(crate) outside: bool,
}

impl<B: AsRef<[u8]>> Archive<B> {
    pub(crate) fn open(bytes: B) -> Result<Self, String> {
        let archive = zip::ZipArchive::new(Cursor::new(bytes))
            .map_err(|_| "The file is damaged: it cannot be unpacked.")?;
        Ok(Self(RefCell::new(archive)))
    }

    pub(crate) fn has(&self, part: &str) -> bool {
        self.0.borrow().index_for_name(part).is_some()
    }

    pub(crate) fn bytes(&self, part: &str) -> Option<Vec<u8>> {
        let mut archive = self.0.borrow_mut();
        let file = archive.by_name(part).ok()?;
        let mut out = Vec::new();
        file.take(MAX_PART + 1).read_to_end(&mut out).ok()?;
        (out.len() as u64 <= MAX_PART).then_some(out)
    }

    pub(crate) fn text(&self, part: &str) -> Option<String> {
        let bytes = self.bytes(part)?;
        let wide = |from: fn([u8; 2]) -> u16| {
            let units = bytes[2..].as_chunks::<2>().0.iter().map(|b| from(*b));
            char::decode_utf16(units).map(|c| c.unwrap_or('\u{fffd}')).collect()
        };
        Some(match bytes.get(..2) {
            Some([0xff, 0xfe]) => wide(u16::from_le_bytes),
            Some([0xfe, 0xff]) => wide(u16::from_be_bytes),
            _ => String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string(),
        })
    }

    /// What `part` points at.
    pub(crate) fn links(&self, part: &str) -> Links {
        let (folder, name) = part.rsplit_once('/').unwrap_or(("", part));
        let Some(text) = self.text(&format!("{folder}/_rels/{name}.rels")) else {
            return Links::new();
        };
        let Ok(xml) = Document::parse(&text) else { return Links::new() };
        let link = |node: Node| {
            let to = node.attribute("Target")?;
            let outside = node.attribute("TargetMode") == Some("External");
            let link = Link {
                what: node.attribute("Type")?.rsplit('/').next()?.into(),
                to: if outside { to.into() } else { beside(folder, to) },
                outside,
            };
            Some((node.attribute("Id")?.to_string(), link))
        };
        xml.root_element().children().filter(|n| n.is_element()).filter_map(link).collect()
    }
}

/// `to` as a part of the archive, where a part in `folder` names it.
fn beside(folder: &str, to: &str) -> String {
    let mut parts: Vec<&str> = match to.strip_prefix('/') {
        Some(_) => vec![],
        None => folder.split('/').filter(|p| !p.is_empty()).collect(),
    };
    for part in to.split('/') {
        match part {
            "" | "." => {}
            ".." => drop(parts.pop()),
            part => parts.push(part),
        }
    }
    parts.join("/")
}

/// The first element below `node` with this name, whatever its namespace.
pub(crate) fn find<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.descendants().skip(1).find(|n| n.tag_name().name() == name)
}

/// The first element straight inside `node` with this name.
pub(crate) fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children().find(|n| n.tag_name().name() == name)
}

/// An attribute by its name without a namespace: `val`, `embed`, `id`.
pub(crate) fn attribute<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    node.attributes().find(|a| a.name() == name).map(|a| a.value())
}

/// An attribute that names a part, such as `r:id`. Beside it can be an `id` of another kind.
pub(crate) fn link_id<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    let linked = |a: &roxmltree::Attribute| {
        a.name() == name && a.namespace().is_some_and(|n| n.ends_with("/relationships"))
    };
    node.attributes().find(linked).map(|a| a.value())
}

/// The pictures of a document, taken out as its text names them.
#[derive(Default)]
pub(crate) struct Pictures {
    names: HashMap<String, Option<String>>,
    pub(crate) taken: Vec<(String, Vec<u8>)>,
    size: usize,
    unreadable: usize,
    left: usize,
}

impl Pictures {
    /// The Markdown for the picture in `part`, or nothing when it cannot be shown or is a mere dot.
    pub(crate) fn show<B: AsRef<[u8]>>(
        &mut self,
        archive: &Archive<B>,
        part: &str,
        words: &str,
    ) -> Option<String> {
        let name = match self.names.get(part) {
            Some(name) => name.clone(),
            None => {
                let name = self.take(archive, part);
                self.names.insert(part.into(), name.clone());
                name
            }
        }?;
        let words = words.replace(['\n', '\r', '[', ']'], " ");
        Some(format!("![{}]({name})", words.trim()))
    }

    fn take<B: AsRef<[u8]>>(&mut self, archive: &Archive<B>, part: &str) -> Option<String> {
        if self.taken.len() == MAX_PICTURES {
            self.left += 1;
            return None;
        }
        let bytes = archive.bytes(part)?;
        let read = kind_of(part, &bytes).ok().filter(|kind| kind.is_picture()).and_then(|kind| {
            let read = match kind {
                Kind::Svg => {
                    Contents { size: picture::svg_size(&bytes).ok()?, ..Default::default() }
                }
                Kind::Avif if avif_has_notes(&bytes) => return None,
                Kind::Avif => Contents::default(),
                _ => picture::fit(kind, &bytes, INNER_SIDE).ok()?,
            };
            Some((kind, read))
        });
        let Some((kind, read)) = read else {
            self.unreadable += 1;
            return None;
        };
        if read.size.is_some_and(|(w, h)| w.max(h) < 24) {
            return None;
        }
        let file = read.file.unwrap_or(bytes);
        if self.size + file.len() > MAX_PICTURE_BYTES {
            self.left += 1;
            return None;
        }
        self.size += file.len();
        let ending = if read.ending.is_empty() { kind.ending() } else { &read.ending };
        let name = format!("pictures/{}.{ending}", self.taken.len() + 1);
        self.taken.push((name.clone(), file));
        Some(name)
    }

    /// What could not be taken, as sentences.
    pub(crate) fn notes(&self) -> Vec<String> {
        let mut out = vec![];
        let are = |n: usize| if n == 1 { "picture in it is" } else { "pictures in it are" };
        if self.unreadable > 0 {
            let n = self.unreadable;
            out.push(format!("{n} {} in a format that cannot be shown here.", are(n)));
        }
        if self.left > 0 {
            out.push(format!("{} more {} left out.", self.left, are(self.left)));
        }
        out
    }
}
