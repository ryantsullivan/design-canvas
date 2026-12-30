//! Word files.

use std::collections::HashMap;

use roxmltree::{Document, Node};

use crate::Contents;
use crate::archive::{Archive, Links, Pictures, attribute, child, find, link_id};
use crate::markdown::{block, table};

const MAIN: &str = "word/document.xml";

struct Word {
    archive: Archive<Vec<u8>>,
    links: Links,
    /// The level of the headings among the styles.
    headings: HashMap<String, usize>,
    /// Whether a list counts, by its id and level.
    counts: HashMap<(String, String), bool>,
    /// The styles that make a paragraph part of a list, with the list.
    listed: HashMap<String, String>,
    pictures: Pictures,
}

pub(crate) fn read(bytes: Vec<u8>) -> Result<Contents, String> {
    let archive = Archive::open(bytes)?;
    let text = archive.text(MAIN).ok_or("The Word file has no text in it.")?;
    let xml = Document::parse(&text).map_err(|e| format!("The Word file is damaged: {e}."))?;
    let (headings, listed) = styles(&archive);
    let counts = numbering(&archive);
    let links = archive.links(MAIN);
    let mut word = Word { archive, links, headings, counts, listed, pictures: Pictures::default() };
    let mut out = String::new();
    if let Some(body) = find(xml.root(), "body") {
        word.blocks(body, &mut out);
    }
    let notes = word.pictures.notes();
    Ok(Contents { text: Some(out), pictures: word.pictures.taken, notes, ..Default::default() })
}

fn styles(archive: &Archive<Vec<u8>>) -> (HashMap<String, usize>, HashMap<String, String>) {
    let (mut headings, mut listed) = (HashMap::new(), HashMap::new());
    let text = archive.text("word/styles.xml").unwrap_or_default();
    let Ok(xml) = Document::parse(&text) else { return (headings, listed) };
    for style in xml.root_element().children().filter(|n| n.tag_name().name() == "style") {
        let Some(id) = attribute(style, "styleId") else { continue };
        let value = |name| find(style, name).and_then(|n| attribute(n, "val"));
        let name = value("name").unwrap_or_default().to_lowercase();
        let level = match name.strip_prefix("heading ") {
            Some(level) => level.parse().ok(),
            None if name == "title" => Some(1),
            None => value("outlineLvl").and_then(|n| n.parse::<usize>().ok()).map(|n| n + 1),
        };
        if let Some(level) = level.filter(|level| (1..=9).contains(level)) {
            headings.insert(id.to_string(), level.min(6));
        }
        if let Some(list) = value("numId") {
            listed.insert(id.to_string(), list.to_string());
        }
    }
    (headings, listed)
}

fn numbering(archive: &Archive<Vec<u8>>) -> HashMap<(String, String), bool> {
    let mut out = HashMap::new();
    let text = archive.text("word/numbering.xml").unwrap_or_default();
    let Ok(xml) = Document::parse(&text) else { return out };
    let named = |name: &'static str| {
        xml.root_element().children().filter(move |n| n.tag_name().name() == name)
    };
    for list in named("num") {
        let of = child(list, "abstractNumId").and_then(|n| attribute(n, "val"));
        let Some((id, of)) = attribute(list, "numId").zip(of) else { continue };
        let Some(shape) = named("abstractNum").find(|n| attribute(*n, "abstractNumId") == Some(of))
        else {
            continue;
        };
        for level in shape.children().filter(|n| n.tag_name().name() == "lvl") {
            let format = child(level, "numFmt").and_then(|n| attribute(n, "val"));
            let at = attribute(level, "ilvl").unwrap_or("0");
            let counts = !matches!(format, Some("bullet" | "none") | None);
            out.insert((id.to_string(), at.to_string()), counts);
        }
    }
    out
}

impl Word {
    /// The paragraphs and tables in `node`, also those in a control around them.
    fn blocks(&mut self, node: Node, out: &mut String) {
        for one in node.children().filter(Node::is_element) {
            match one.tag_name().name() {
                "p" => self.paragraph(one, out),
                "tbl" => self.table(one, out),
                name if WRAPS.contains(&name) => self.blocks(one, out),
                _ => {}
            }
        }
    }

    fn paragraph(&mut self, node: Node, out: &mut String) {
        let (mut line, mut boxes) = (String::new(), String::new());
        self.words(node, &mut line, &mut boxes);
        let line = line.trim();
        let look = child(node, "pPr");
        let style = look.and_then(|p| child(p, "pStyle")).and_then(|s| attribute(s, "val"));
        let own = look.and_then(|p| child(p, "numPr"));
        let of_list = |name| own.and_then(|n| child(n, name)).and_then(|n| attribute(n, "val"));
        let list = of_list("numId").or_else(|| self.listed.get(style?).map(String::as_str));
        if line.is_empty() {
            // Nothing to say, but for what floats beside it.
        } else if let Some(level) = style.and_then(|s| self.headings.get(s)) {
            block(out, &format!("{} {}", "#".repeat(*level), line.replace('\n', " ")));
        } else if let Some(list) = list.filter(|id| *id != "0") {
            let level = of_list("ilvl").unwrap_or("0");
            let counts = self.counts.get(&(list.to_string(), level.to_string())) == Some(&true);
            let depth = level.parse::<usize>().unwrap_or(0).min(8);
            let mark = if counts { "1." } else { "-" };
            let indent = "  ".repeat(depth);
            let line = line.replace('\n', " ");
            let last = out.lines().last().unwrap_or_default().trim_start();
            let goes_on = last.starts_with("- ") || last.starts_with("1. ");
            out.push_str(if out.is_empty() || !goes_on { "" } else { "\n" });
            if goes_on {
                out.push_str(&format!("{indent}{mark} {line}"));
            } else {
                block(out, &format!("{indent}{mark} {line}"));
            }
        } else {
            block(out, line);
        }
        block(out, &boxes);
    }

    /// The words of a paragraph with its pictures in their places, and apart from them what is in the
    /// text boxes on it.
    fn words(&mut self, node: Node, line: &mut String, boxes: &mut String) {
        for one in node.children().filter(Node::is_element) {
            match one.tag_name().name() {
                "t" => line.push_str(one.text().unwrap_or_default()),
                "tab" => line.push(' '),
                "br" | "cr" => line.push('\n'),
                "noBreakHyphen" => line.push('-'),
                // What was taken out, how it looks, and the same drawing for an old Word.
                "del" | "moveFrom" | "pPr" | "rPr" | "Fallback" | "instrText" => {}
                "txbxContent" => self.blocks(one, boxes),
                "blip" | "imagedata" => {
                    let id = link_id(one, "embed").or_else(|| link_id(one, "id"));
                    let Some(link) = id.and_then(|id| self.links.get(id)) else { continue };
                    if link.outside {
                        continue;
                    }
                    let around = one.ancestors().find_map(|n| {
                        child(n, "docPr")
                            .filter(|_| matches!(n.tag_name().name(), "inline" | "anchor"))
                    });
                    let words = around.and_then(|n| attribute(n, "descr")).unwrap_or_default();
                    if let Some(shown) = self.pictures.show(&self.archive, &link.to, words) {
                        line.push_str(&shown);
                    }
                }
                _ => self.words(one, line, boxes),
            }
        }
    }

    fn table(&mut self, node: Node, out: &mut String) {
        let mut rows = Vec::new();
        for row in inside(node, "tr") {
            let mut cells = Vec::new();
            for cell in inside(row, "tc") {
                let mut text = String::new();
                self.blocks(cell, &mut text);
                cells.push(text);
                let span = child(cell, "tcPr").and_then(|p| child(p, "gridSpan"));
                let span = span.and_then(|n| attribute(n, "val")?.parse::<usize>().ok());
                cells.extend((1..span.unwrap_or(1).min(64)).map(|_| String::new()));
            }
            rows.push(cells);
        }
        match &rows[..] {
            // A box around some text, drawn as a table.
            [only] if only.len() == 1 => block(out, &only[0]),
            rows => block(out, &table(rows)),
        }
    }
}

/// What Word puts around paragraphs, rows and cells without changing where they stand.
const WRAPS: [&str; 4] = ["sdt", "sdtContent", "customXml", "ins"];

/// The rows of a table or the cells of a row, also those in a content control.
fn inside<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Vec<Node<'a, 'i>> {
    let mut out = Vec::new();
    for one in node.children().filter(Node::is_element) {
        match one.tag_name().name() {
            found if found == name => out.push(one),
            wrap if WRAPS.contains(&wrap) => out.extend(inside(one, name)),
            _ => {}
        }
    }
    out
}
