//! A board as a picture: a PNG, an SVG or a PDF of all of it or of one section, and what Claude sees of
//! it with `look`. `board-draw` says where everything goes, and the shared renderer draws that.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::time::Duration;

use board_draw::Drawn;
use canvas_engine::docs::LiveDoc;
use canvas_engine::embed::xml_escape;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{ToolError, ToolOutput};
use canvas_look::{Artboard as Drawing, Picture};
use design_check::{Leak, leaks};
use design_model::{Board, Item, ItemKind, Rect};
use serde_json::{Value, json};

use super::pdf::Page;
use super::pictures::{SHARPEST, addresses, bound};
use super::{Found, Made, Ready, deliver, file_name, files, folder_name, say_left_out};
use crate::boards::FILE;
use crate::look::{BRIEF, LOOK_SIDE, OWN};
use crate::module::DesignModule;
use crate::store::asset;
use crate::tools::{blocking, err};

/// The longest side of a picture and the most pixels in it, a little under what the renderer draws.
const SIDE: f64 = 16_000.0;
const PIXELS: f64 = 60e6;

/// How a board is drawn.
#[derive(Clone, Copy)]
pub(super) struct How {
    pub dark: bool,
    /// Pixels for each of the board's, or as many as a picture can have.
    pub scale: f64,
    /// The longest a side of the picture may be, when there is such a limit.
    pub side: f64,
    /// How long drawing it may take.
    pub limit: Duration,
    /// Also what it is made of and the same as shapes, for a PDF or an SVG.
    pub shapes: bool,
}

/// A drawn board, or a section of one.
pub(super) struct Shown {
    pub picture: Picture,
    /// The place on the board that it shows.
    pub area: Rect,
    /// Pixels for each of the board's.
    pub scale: f64,
    /// What of the board is not in the picture as it is on the page.
    pub missing: Vec<String>,
}

/// What `theme` asks for.
pub(super) fn is_dark(args: &Value) -> Result<bool, ToolError> {
    match arg_opt_str(args, "theme") {
        None | Some("light") => Ok(false),
        Some("dark") => Ok(true),
        Some(_) => err("`theme` is `light` or `dark`."),
    }
}

/// The section that is asked for, when there is one of that id.
pub(super) fn section<'a>(board: &'a Board, args: &Value) -> Result<Option<&'a Item>, ToolError> {
    let Some(id) = arg_opt_str(args, "section") else { return Ok(None) };
    match board.items.get(id).filter(|item| item.is_section()) {
        Some(section) => Ok(Some(section)),
        None => {
            let sections = board.items.values().filter(|item| item.is_section());
            let known: Vec<String> = sections.map(|s| format!("`{}`", s.id)).collect();
            err(match &known[..] {
                [] => format!("There is no section `{id}`. This board has none, so leave it out."),
                known => format!("There is no section `{id}`. There are {}.", known.join(", ")),
            })
        }
    }
}

/// Files that a drawing shows in place of those in the folder, by their names there.
pub(crate) type Files = BTreeMap<String, Vec<u8>>;

/// What the renderer is given. The board is one element that is there already, so no component runs
/// for each of its items.
fn drawing(
    root: &Path,
    folder: &Path,
    own: &Files,
    drawn: &Drawn,
    how: How,
) -> (Drawing, Vec<String>) {
    let (width, height) = (drawn.area.width, drawn.area.height);
    let most = (SIDE.min(how.side) / width.max(height)).min((PIXELS / (width * height)).sqrt());
    let scale = how.scale.min(most);
    let (mut assets, mut gone) = (BTreeMap::new(), Vec::new());
    for src in &drawn.images {
        let there = || asset(root, folder, src).and_then(|file| std::fs::read(file).ok());
        match own.get(src).cloned().or_else(there) {
            Some(bytes) => _ = assets.insert(format!("../{src}"), bytes),
            None => gone.push(src.clone()),
        }
    }
    let html = Value::from(drawn.html.as_str());
    let code = format!(
        "import {{ createElement }} from 'react';\nexport default () => createElement('div', {{ dangerouslySetInnerHTML: {{ __html: {html} }} }});"
    );
    let drawing = Drawing {
        code,
        css: drawn.css.into(),
        assets,
        width: width as u32,
        height: height as u32,
        scale: scale as f32,
        dark: how.dark,
        parts: how.shapes,
        svg: how.shapes,
        ..Drawing::default()
    };
    (drawing, gone)
}

impl DesignModule {
    pub(super) async fn draw_board(
        &self,
        path: &str,
        board: Board,
        section: Option<String>,
        how: How,
    ) -> Result<Shown, ToolError> {
        self.draw_board_with(path, board, section, how, Files::new()).await
    }

    async fn draw_board_with(
        &self,
        path: &str,
        board: Board,
        section: Option<String>,
        how: How,
        own: Files,
    ) -> Result<Shown, ToolError> {
        let (root, folder) = (self.root.clone(), self.root.join(path));
        let ready = blocking(move || {
            let drawn = board_draw::draw(&board, section.as_deref(), how.dark)?;
            Some((drawing(&root, &folder, &own, &drawn, how), drawn.videos, drawn.area))
        });
        let Some(((drawing, gone), videos, area)) = ready.await? else {
            return err("There is nothing on this board yet.");
        };
        let scale = f64::from(drawing.scale);
        let picture = self.looks.draw_own(drawing, how.limit).await?;
        let mut missing = picture.missing.clone();
        missing.extend(gone.iter().map(|src| format!("`{src}` is not in the board's folder.")));
        if videos {
            missing.push("A video is a box with its description.".into());
        }
        Ok(Shown { picture, area, scale, missing })
    }

    /// A small picture of all of a board, no wider or taller than `side`, with `own` files in place of
    /// those in its folder.
    pub(crate) async fn board_cover(
        &self,
        path: &str,
        board: Board,
        dark: bool,
        side: f64,
        own: Files,
    ) -> Result<Vec<u8>, ToolError> {
        let how = How { dark, scale: 2.0, side, limit: BRIEF, shapes: false };
        Ok(self.draw_board_with(path, board, None, how, own).await?.picture.png)
    }

    /// What `look` answers for a board.
    pub(crate) async fn look_at_board(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        if args.get("artboards").is_some() {
            return err(format!(
                "`{path}` is a board, which has no artboards. Name a `section`, or nothing for all of it."
            ));
        }
        let dark = is_dark(args)?;
        let board = self.board(live)?.board;
        let section = section(&board, args)?.map(|section| section.id.clone());
        let how = How { dark, scale: 2.0, side: LOOK_SIDE, limit: OWN, shapes: false };
        let shown = self.draw_board(path, board, section, how).await?;
        let Picture { width, height, png, .. } = shown.picture;
        let mut out = json!({ "path": path, "size": [width, height], "shows": shown.area });
        if !shown.missing.is_empty() {
            out["missing"] = json!(shown.missing);
        }
        Ok(ToolOutput::json(out).with_png(png))
    }

    /// Write a board, or a section of it, as a file for people who do not have this project.
    pub(crate) async fn export_board(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let format = arg_str(args, "format")?.to_string();
        if !matches!(format.as_str(), "png" | "svg" | "pdf") {
            return err(
                "A board exports as `png`, `svg` or `pdf`. convert_board makes a doc, a deck or a design of it.",
            );
        }
        let scale = args.get("scale").map_or(Some(2), Value::as_u64);
        let Some(scale) = scale.filter(|scale| (1..=SHARPEST).contains(scale)) else {
            return err(format!("`scale` is a whole number from 1 to {SHARPEST}."));
        };
        let dark = is_dark(args)?;
        let whole = self.board(live)?;
        let board = whole.board;
        let section = section(&board, args)?;
        let waiting = {
            // One that adds an item is in the section that the item would be in.
            let mut with = board.clone();
            for s in whole.suggestions.values().filter(|s| s.before.is_none()) {
                with.items.extend(s.after.clone().map(|item| (s.item.clone(), item)));
            }
            let shown = section.map(|section| board_draw::within(&with, &section.id));
            let about = |id: &str| shown.as_ref().is_none_or(|shown| shown.contains(id));
            whole.suggestions.values().filter(|s| about(&s.item)).count()
        };
        let board_title = board.head.title.clone();
        let title = match section {
            Some(section) if !section.text.trim().is_empty() => section.text.trim(),
            _ => &board.head.title,
        };
        let title = title.to_string();
        let section = section.map(|section| section.id.clone());

        let shapes = format != "png";
        let how = How {
            dark,
            scale: if shapes { 1.0 } else { scale as f64 },
            side: SIDE,
            limit: OWN,
            shapes,
        };
        let (all, only, root, folder) =
            (board.clone(), section.clone(), self.root.clone(), self.root.join(path));
        let found = blocking(move || secrets(&root, &folder, &all, only.as_deref())).await?;
        let name = file_name(&board_title, folder_name(path));
        let name = match &section {
            Some(id) => {
                let part = file_name(&title, id);
                let others = board.items.values().filter(|one| one.is_section() && one.id != *id);
                let shared =
                    others.map(|one| file_name(one.text.trim(), &one.id)).any(|n| n == part);
                if shared { format!("{name}-{part}-{id}") } else { format!("{name}-{part}") }
            }
            None => name,
        };
        let shown = self.draw_board(path, board, section.clone(), how).await?;
        let sharp = shown.scale;
        let (root, state_dir) = (self.root.clone(), self.state_dir.clone());
        let (path, args) = (path.to_string(), args.clone());
        let made = blocking(move || {
            let mut remarks = Vec::new();
            let made = match format.as_str() {
                "png" => {
                    if sharp < 0.999 * scale as f64 {
                        remarks.push(format!(
                            "The board is too large for a picture that sharp: this one has {sharp:.2} pixels for each of the board. A section can be sharper, and SVG and PDF are sharp at any size."
                        ));
                    }
                    let as_asked = scale > 1 && sharp >= 0.999 * scale as f64;
                    let at = if as_asked { format!("@{scale}x") } else { String::new() };
                    Made { name: format!("{name}{at}.png"), bytes: shown.picture.png }
                }
                "svg" => {
                    let svg = shown.picture.svg.unwrap_or_default();
                    Made { name: format!("{name}.svg"), bytes: titled(&svg, &title).into_bytes() }
                }
                _ => {
                    let page = Page {
                        name: &title,
                        picture: &shown.picture,
                        scale: sharp as f32,
                        links: addresses(&shown.picture),
                    };
                    let bytes = bound(&title, &[page]).map_err(ToolError::new)?;
                    Made { name: format!("{name}.pdf"), bytes }
                }
            };
            let ready = Ready {
                whole: "board",
                made: vec![made],
                found,
                kit_problem: None,
                missing: shown.missing,
                fonts: Vec::new(),
                errors: Vec::new(),
                remarks,
                to: None,
                blocks: Vec::new(),
            };
            deliver(&root, ready, &state_dir, &path, &args)
        });
        say_left_out(made.await?, waiting)
    }
}

/// What may not be meant for others in the items that are shown, with their lines in the file, and in
/// the pictures among them that are text, such as an SVG.
pub(super) fn secrets(
    root: &Path,
    folder: &Path,
    board: &Board,
    section: Option<&str>,
) -> Vec<Found> {
    let shown: Option<BTreeSet<&str>> = section.map(|section| board_draw::within(board, section));
    let goes_along = |id: &str| shown.as_ref().is_none_or(|shown| shown.contains(id));
    let mut found = Vec::new();
    for (n, line) in String::from_utf8_lossy(&board.to_file()).lines().enumerate() {
        let Ok(item) = serde_json::from_str::<Value>(line) else { continue };
        // The first line has the title, which goes along with a section too: a doc names its board.
        if n == 0 || item["id"].as_str().is_some_and(goes_along) {
            // As the words are read, since a line break is written as a letter in the file.
            said(&item, &mut |words| {
                let each = leaks(words).into_iter().map(|leak| Leak { line: n + 1, ..leak });
                found.extend(each.map(|leak| Found { file: FILE.into(), leak }));
            });
        }
    }
    let pictures = board.items.values().filter(|item| item.kind == ItemKind::Image);
    let pictures = pictures.filter(|item| goes_along(&item.id));
    let files: BTreeSet<&str> = pictures.filter_map(|item| item.src.as_deref()).collect();
    for src in files {
        let text = asset(root, folder, src).and_then(|file| files::text(&file));
        let each = text.iter().flat_map(|text| leaks(text));
        found.extend(each.map(|leak| Found { file: src.into(), leak }));
    }
    found
}

/// Every text in a value.
fn said(value: &Value, each: &mut impl FnMut(&str)) {
    match value {
        Value::String(words) => each(words),
        Value::Array(all) => all.iter().for_each(|value| said(value, each)),
        Value::Object(all) => all.values().for_each(|value| said(value, each)),
        _ => {}
    }
}

/// The drawing with its name, which a browser shows and a screen reader says.
fn titled(svg: &str, title: &str) -> String {
    let start = svg.find("<svg").unwrap_or(0);
    match svg[start..].find('>') {
        Some(end) => {
            let (head, rest) = svg.split_at(start + end + 1);
            format!("{head}<title>{}</title>{rest}", xml_escape(title))
        }
        None => svg.to_string(),
    }
}
