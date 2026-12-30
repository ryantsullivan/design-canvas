//! Artboards as pictures: a PNG of each, or one PDF of all.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use canvas_engine::ToolError;
use canvas_look::Picture;
use design_model::{Artboard, Trigger};

use super::pdf::{Link, Page, To};
use super::slides::{self, Nesting, Slide};
use super::{Made, called, deck, links, pdf, pptx};
use crate::live::Design;
use crate::look::{How, Only};
use crate::module::DesignModule;
use crate::tools::blocking;

/// The most pixels for each CSS pixel in a PNG.
pub(super) const SHARPEST: u64 = 3;
/// How many artboards of one export are drawn at a time.
const AT_ONCE: usize = 2;
/// Shapes can lie in groups in groups, and each takes some of the stack.
const STACK: usize = 256 << 20;

#[derive(Default)]
pub(super) struct Pictures {
    pub made: Vec<Made>,
    /// What a browser would show and these may not.
    pub missing: BTreeSet<String>,
    /// Errors that artboards threw and went on after, each with the name of its artboard.
    pub errors: Vec<String>,
    pub kit_problem: Option<String>,
    /// Fonts that whoever opens it needs.
    pub fonts: BTreeSet<String>,
}

/// The PDF with these pages, written where there is stack enough for it.
pub(super) fn bound(title: &str, pages: &[Page]) -> Result<Vec<u8>, String> {
    std::thread::scope(|scope| {
        let write = std::thread::Builder::new()
            .stack_size(STACK)
            .spawn_scoped(scope, || pdf::write(title, pages))
            .map_err(|e| e.to_string())?;
        write.join().unwrap_or_else(|_| Err("The PDF could not be written.".into()))
    })
}

/// An address as files take it. One with a letter that belongs in none makes PowerPoint refuse the file.
fn address(to: &str) -> String {
    let bytes = to.as_bytes();
    let hex = |at: usize| bytes.get(at).is_some_and(u8::is_ascii_hexdigit);
    let mut out = String::new();
    for (at, byte) in bytes.iter().enumerate() {
        let fits = byte.is_ascii_alphanumeric()
            || b"-._~:/?#@!$&'()*+,;=".contains(byte)
            || (*byte == b'%' && hex(at + 1) && hex(at + 2));
        if fits {
            out.push(char::from(*byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// The links of a drawing that lead to an address.
pub(super) fn addresses(picture: &Picture) -> Vec<Link> {
    let all = picture.leads.iter().flat_map(|lead| {
        lead.areas.iter().map(|area| Link {
            area: *area,
            to: To::Address(address(&lead.to)),
            element: lead.element.clone(),
        })
    });
    all.collect()
}

/// The links of an artboard: those that lead to another page, and those to an address.
fn leads(design: &Design, boards: &[Artboard], board: &Artboard, picture: &Picture) -> Vec<Link> {
    // A click follows the first link of an element for clicks, and else the first for hovering.
    let mut chosen: BTreeMap<Option<&String>, (bool, usize)> = BTreeMap::new();
    for flow in links(&design.manifest).filter(|flow| flow.from.artboard == board.id) {
        let Some(to) = boards.iter().position(|b| b.id == flow.to) else { continue };
        let click = flow.trigger == Trigger::Click;
        if !click && flow.trigger != Trigger::Hover {
            continue;
        }
        let one = chosen.entry(flow.from.element.as_ref()).or_insert((click, to));
        if click && !one.0 {
            *one = (click, to);
        }
    }
    let mut found = addresses(picture);
    for (element, (_, to)) in chosen {
        let whole = vec![[0.0, 0.0, board.width as f32, board.height as f32]];
        let areas = match element {
            Some(element) => picture.places.get(element).cloned().unwrap_or_default(),
            None => whole,
        };
        let to = To::Page(to);
        let link = |area| Link { area, to: to.clone(), element: element.cloned() };
        found.extend(areas.into_iter().map(link));
    }
    // The smallest link under the pointer counts, and a reader takes the last.
    found.sort_by(|a, b| (b.area[2] * b.area[3]).total_cmp(&(a.area[2] * a.area[3])));
    found
}

impl DesignModule {
    /// Draw each of `boards`, a few at a time.
    async fn draw_all(
        &self,
        path: &str,
        design: &Arc<Design>,
        boards: &[Artboard],
        how: impl Fn(&Artboard) -> How,
    ) -> Result<(Vec<Arc<Picture>>, Pictures), ToolError> {
        let (mut drawn, mut said) = (Vec::new(), Pictures::default());
        let mut failed = Vec::new();
        // Each brings its images along while it waits, and others want to draw as well.
        for few in boards.chunks(AT_ONCE) {
            let drawing: Vec<_> = few
                .iter()
                .map(|board| {
                    let (this, path) = (self.clone(), path.to_string());
                    let (design, board) = (design.clone(), board.clone());
                    let how = how(&board);
                    tokio::spawn(async move { this.picture(&path, &design, &board, how).await })
                })
                .collect();
            for (board, task) in few.iter().zip(drawing) {
                match task.await.map_err(|e| ToolError::new(e.to_string()))? {
                    Ok((picture, problem)) => {
                        said.missing.extend(picture.missing.iter().cloned());
                        let errors = picture.errors.iter();
                        said.errors.extend(errors.map(|e| format!("`{}`: {e}", board.name)));
                        said.kit_problem = problem;
                        drawn.push(picture);
                    }
                    Err(ToolError(why)) => failed.push(format!("`{}`: {why}", board.name)),
                }
            }
        }
        if !failed.is_empty() {
            return Err(ToolError::new(format!(
                "Nothing was exported, because some artboards cannot be drawn. {}",
                failed.join(" ")
            )));
        }
        Ok((drawn, said))
    }

    pub(super) async fn pngs(
        &self,
        path: &str,
        name: &str,
        design: &Arc<Design>,
        boards: &[Artboard],
        (dark, scale): (bool, u64),
    ) -> Result<Pictures, ToolError> {
        let how = How {
            dark,
            whole: false,
            scale: scale as f64,
            parts: false,
            svg: false,
            only: Only::All,
        };
        let (drawn, mut out) = self.draw_all(path, design, boards, |_| how).await?;
        let sharp = if scale == 1 { String::new() } else { format!("@{scale}x") };
        for (board, picture) in boards.iter().zip(drawn) {
            let name = format!("{name}-{}{sharp}.png", called(&design.manifest, board));
            out.made.push(Made { name, bytes: picture.png.clone() });
        }
        Ok(out)
    }

    /// A slide for each of `boards`, in a PowerPoint file or in a deck for deck-canvas.
    pub(super) async fn slides(
        &self,
        path: &str,
        name: &str,
        design: &Arc<Design>,
        boards: &[Artboard],
        (dark, notes, deck): (bool, BTreeMap<String, String>, bool),
    ) -> Result<Pictures, ToolError> {
        let how = |parts: bool, only: Only| {
            move |board: &Artboard| How {
                dark,
                whole: false,
                scale: slides::sharp((board.width, board.height)),
                parts,
                svg: false,
                only,
            }
        };
        let (drawn, mut out) = self.draw_all(path, design, boards, how(true, Only::All)).await?;
        let mut also = [Only::Wordless, Only::Images].map(|only| (only, BTreeMap::new()));
        for (only, found) in &mut also {
            let need = |(board, picture): &(&Artboard, &Arc<Picture>)| {
                // A deck has fewer shapes, so more of it are pictures.
                deck || slides::needs(picture, (board.width, board.height), *only)
            };
            let some = boards.iter().zip(&drawn).filter(need).map(|(board, _)| board.clone());
            let some: Vec<Artboard> = some.collect();
            // Whatever is wrong in these was said of the first.
            let (pictures, _) = self.draw_all(path, design, &some, how(false, *only)).await?;
            found.extend(some.into_iter().map(|board| board.id).zip(pictures));
        }
        let [(_, wordless), (_, images)] = also;
        let (design, boards) = (design.clone(), boards.to_vec());
        let name = name.to_string();
        let made = blocking(move || {
            let slides: Vec<Slide> = boards
                .iter()
                .enumerate()
                .map(|(at, board)| Slide {
                    name: &board.name,
                    size: (board.width, board.height),
                    picture: &drawn[at],
                    wordless: wordless.get(&board.id).map(|picture| &**picture),
                    images: images.get(&board.id).map(|picture| &**picture),
                    links: leads(&design, &boards, board, &drawn[at]),
                    nesting: (design.sources.get(&board.id))
                        .map_or_else(Nesting::default, |source| Nesting::of(&board.id, source)),
                    notes: notes.get(&board.id).map(String::as_str),
                })
                .collect();
            let title = &design.manifest.title;
            if deck {
                let ids: Vec<&str> = boards.iter().map(|board| board.id.as_str()).collect();
                return Ok((deck::write(title, &ids, &slides)?, BTreeSet::new()));
            }
            let deck = pptx::write(title, &slides)?;
            Ok((vec![Made { name: format!("{name}.pptx"), bytes: deck.bytes }], deck.fonts))
        });
        (out.made, out.fonts) = made.await?.map_err(|why: String| ToolError::new(why))?;
        Ok(out)
    }

    pub(super) async fn pdf(
        &self,
        path: &str,
        name: &str,
        design: &Arc<Design>,
        boards: &[Artboard],
        dark: bool,
    ) -> Result<Pictures, ToolError> {
        let how = How { dark, whole: false, scale: 1.0, parts: true, svg: true, only: Only::All };
        let (drawn, mut out) = self.draw_all(path, design, boards, |_| how).await?;
        let (design, boards) = (design.clone(), boards.to_vec());
        let bytes = blocking(move || {
            let pages: Vec<Page> = boards
                .iter()
                .zip(&drawn)
                .map(|(board, picture)| Page {
                    name: &board.name,
                    picture,
                    scale: 1.0,
                    links: leads(&design, &boards, board, picture),
                })
                .collect();
            bound(&design.manifest.title, &pages)
        });
        let bytes = bytes.await?.map_err(ToolError::new)?;
        out.made.push(Made { name: format!("{name}.pdf"), bytes });
        Ok(out)
    }
}
