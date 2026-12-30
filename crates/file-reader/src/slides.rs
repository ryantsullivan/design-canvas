//! PowerPoint files.

use roxmltree::{Document, Node};

use crate::Contents;
use crate::archive::{Archive, Links, Pictures, attribute, child, find, link_id};
use crate::markdown::{block, table};

const MAIN: &str = "ppt/presentation.xml";

pub(crate) fn read(bytes: Vec<u8>) -> Result<Contents, String> {
    let archive = Archive::open(bytes)?;
    let text = archive.text(MAIN).ok_or("The PowerPoint file has no slides in it.")?;
    let xml =
        Document::parse(&text).map_err(|e| format!("The PowerPoint file is damaged: {e}."))?;
    let links = archive.links(MAIN);
    let slides: Vec<&str> = find(xml.root(), "sldIdLst")
        .into_iter()
        .flat_map(|list| list.children())
        .filter_map(|n| Some(links.get(link_id(n, "id")?)?.to.as_str()))
        .collect();
    let (mut out, mut pictures, mut unread) = (String::new(), Pictures::default(), vec![]);
    for (at, part) in slides.iter().enumerate() {
        let text = archive.text(part).unwrap_or_default();
        let Ok(xml) = Document::parse(&text) else {
            unread.push(format!("Slide {} is damaged and was left out.", at + 1));
            continue;
        };
        let root = xml.root_element();
        let mut slide = Slide {
            archive: &archive,
            links: archive.links(part),
            pictures: &mut pictures,
            title: String::new(),
            body: String::new(),
        };
        if let Some(tree) = find(root, "spTree") {
            slide.shapes(tree);
        }
        slide.notes();
        let Slide { title, body, .. } = slide;
        let hidden = if attribute(root, "show") == Some("0") { " (hidden)" } else { "" };
        let title = if title.is_empty() { title } else { format!(": {title}") };
        block(&mut out, &format!("## Slide {}{hidden}{title}", at + 1));
        block(&mut out, &body);
    }
    unread.extend(pictures.notes());
    Ok(Contents {
        text: Some(out),
        parts: Some(slides.len()),
        pictures: pictures.taken,
        notes: unread,
        ..Default::default()
    })
}

struct Slide<'a> {
    archive: &'a Archive<Vec<u8>>,
    links: Links,
    pictures: &'a mut Pictures,
    title: String,
    body: String,
}

impl Slide<'_> {
    fn shapes(&mut self, node: Node) {
        for one in node.children().filter(Node::is_element) {
            match one.tag_name().name() {
                "sp" | "cxnSp" => self.shape(one),
                "pic" => self.picture(one),
                "graphicFrame" => self.graphic(one),
                "grpSp" => self.shapes(one),
                // What newer programs show, and not what stands in for it in old ones.
                "AlternateContent" => {
                    if let Some(new) = child(one, "Choice") {
                        self.shapes(new);
                    }
                }
                _ => {}
            }
        }
    }

    fn shape(&mut self, node: Node) {
        let Some(body) = child(node, "txBody") else { return };
        let place = find(node, "ph");
        let what = place.and_then(|ph| attribute(ph, "type"));
        if matches!(what, Some("title" | "ctrTitle")) && self.title.is_empty() {
            self.title = lines(body, false).replace('\n', " ");
            return;
        }
        // The date, the footer and the number are the same on every slide.
        if matches!(what, Some("dt" | "ftr" | "sldNum")) {
            return;
        }
        // The body of a layout is a list, and a box somebody drew is a text.
        let listed = place.is_some() && matches!(what, None | Some("body" | "obj"));
        block(&mut self.body, &lines(body, listed));
    }

    fn picture(&mut self, node: Node) {
        let id = find(node, "blip").and_then(|blip| link_id(blip, "embed"));
        let Some(link) = id.and_then(|id| self.links.get(id)).filter(|link| !link.outside) else {
            return;
        };
        let words = find(node, "cNvPr").and_then(|n| attribute(n, "descr")).unwrap_or_default();
        if let Some(shown) = self.pictures.show(self.archive, &link.to, words) {
            block(&mut self.body, &shown);
        }
    }

    fn graphic(&mut self, node: Node) {
        if let Some(rows) = find(node, "tbl") {
            let rows = rows.children().filter(|n| n.tag_name().name() == "tr");
            let cells = |row: Node| {
                let cells = row.children().filter(|n| n.tag_name().name() == "tc");
                cells
                    .map(|c| child(c, "txBody").map(|b| lines(b, false)).unwrap_or_default())
                    .collect()
            };
            block(&mut self.body, &table(&rows.map(cells).collect::<Vec<Vec<String>>>()));
            return;
        }
        let drawn = |name, id| {
            let linked = find(node, name).and_then(|n| self.links.get(link_id(n, id)?))?;
            self.archive.text(&linked.to)
        };
        let text = if let Some(text) = drawn("chart", "id") {
            Document::parse(&text).ok().map(|xml| chart(xml.root()))
        } else if let Some(text) = drawn("relIds", "dm") {
            // A drawing made of a list.
            Document::parse(&text).ok().map(|xml| {
                let points = xml.descendants().filter(|n| n.tag_name().name() == "pt");
                let words = points.filter_map(|p| child(p, "t")).map(|t| lines(t, false));
                let words = words.filter(|t| !t.is_empty()).map(|t| format!("- {t}"));
                words.collect::<Vec<_>>().join("\n")
            })
        } else {
            None
        };
        block(&mut self.body, &text.unwrap_or_default());
    }

    fn notes(&mut self) {
        let part = self.links.values().find(|link| link.what == "notesSlide").map(|l| &l.to);
        let Some(text) = part.and_then(|part| self.archive.text(part)) else { return };
        let Ok(xml) = Document::parse(&text) else { return };
        let is_body = |node: &Node| {
            node.tag_name().name() == "sp"
                && find(*node, "ph").is_some_and(|ph| attribute(ph, "type") == Some("body"))
        };
        let body = xml.descendants().find(is_body).and_then(|node| child(node, "txBody"));
        let said = body.map(|body| lines(body, false)).unwrap_or_default();
        if !said.is_empty() {
            block(&mut self.body, &format!("Notes: {said}"));
        }
    }
}

/// The paragraphs of a text, each on a line, as a list when it is `listed`.
fn lines(body: Node, listed: bool) -> String {
    let mut out: Vec<String> = Vec::new();
    for paragraph in body.children().filter(|n| n.tag_name().name() == "p") {
        let mut line = String::new();
        for one in paragraph.descendants() {
            match one.tag_name().name() {
                "t" => line.push_str(one.text().unwrap_or_default()),
                "br" => line.push(' '),
                _ => {}
            }
        }
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let level = child(paragraph, "pPr").and_then(|p| attribute(p, "lvl")?.parse().ok());
        out.push(match listed {
            true => format!("{}- {line}", "  ".repeat(level.unwrap_or(0).min(8))),
            false => line.to_string(),
        });
    }
    out.join("\n")
}

/// The numbers of a chart as a table: a row for each category and a column for each series.
fn chart(node: Node) -> String {
    let words = |node: Node| {
        let texts = node.descendants().filter(|n| matches!(n.tag_name().name(), "t" | "v"));
        texts.filter_map(|n| n.text()).collect::<String>()
    };
    let values = |node: Option<Node>| -> Vec<(usize, String)> {
        let points = node.into_iter().flat_map(|n| n.descendants());
        points
            .filter(|n| n.tag_name().name() == "pt")
            .filter_map(|p| Some((attribute(p, "idx")?.parse().ok()?, words(child(p, "v")?))))
            .filter(|(at, _)| *at < 1000)
            .collect()
    };
    let title = find(node, "chart").and_then(|c| child(c, "title")).map(words).unwrap_or_default();
    let mut rows: Vec<Vec<String>> = vec![vec![String::new()]];
    let series = node.descendants().filter(|n| n.tag_name().name() == "ser");
    for (at, one) in series.enumerate() {
        rows[0].push(child(one, "tx").map(words).unwrap_or_default());
        let names = values(child(one, "cat").or(child(one, "xVal")));
        let numbers = values(child(one, "val").or(child(one, "yVal")));
        for (into, list) in [(0, names), (at + 1, numbers)] {
            for (row, value) in list {
                let wanted = row + 2;
                if rows.len() < wanted {
                    rows.resize(wanted, vec![]);
                }
                let row = &mut rows[row + 1];
                if row.len() <= into {
                    row.resize(into + 1, String::new());
                }
                row[into] = value;
            }
        }
    }
    let mut out = String::new();
    block(&mut out, &format!("Chart{}{title}", if title.is_empty() { "" } else { ": " }));
    if rows.len() > 1 {
        block(&mut out, &table(&rows));
    }
    out
}
