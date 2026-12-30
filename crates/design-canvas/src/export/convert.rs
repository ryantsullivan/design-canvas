//! A board as something else in the project: a doc for doc-canvas, a deck for deck-canvas or a design
//! with wireframes. `board-convert` says what is in each, and this brings the files.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use app_code::slashed;
use board_convert::{Around, Outline, Picture, Screens};
use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{Engine, ToolError, ToolSpec, doc_key};
use design_model::{Board, ItemKind};
use serde_json::{Value, json};

use super::board::{How, secrets, section};
use super::{Found, Made, Ready, deck, deliver, doc, stays, stop_for, there_already};
use crate::look::OWN;
use crate::module::{DesignModule, KIND, design_path};
use crate::store::asset;
use crate::tools::{blocking, check_source, err};

pub(crate) const CONVERT: &str = "convert_board";

/// The most sections that are drawn for one doc or deck, since each takes a moment.
const DRAWN: usize = 12;
/// Pixels for each of the board's in such a picture.
const SHARP: f64 = 2.0;
/// The most wireframes that one board becomes. More than these are no flow that somebody looks through.
const SCREENS: usize = 60;

pub(super) fn spec() -> ToolSpec {
    ToolSpec::new(
        CONVERT,
        "Make something else of a board, as new files beside it. `doc` is a Markdown doc for doc-canvas with a heading for each section: what arrows join is numbered steps, dated items are a table, notes are points and pictures come along. `deck` is a deck for deck-canvas with slides for each section, where steps are shapes with connectors. `design` is a design here with a wireframe for each section, or for each step of a flow, linked as the arrows lead. The board stays as it is. What comes out holds the words of the board in its order, so read it and work on it from there: a doc wants sentences between the points, a slide a title that says what it shows, and a wireframe the real controls. `left_out` and `missing` say what did not come along.",
        json!({
            "type": "object",
            "properties": {
                "path": crate::boards::tools::path_schema(),
                "format": { "enum": ["doc", "deck", "design"] },
                "to": { "type": "string", "description": "The new file or folder: a doc's name ends in `.md` and a deck's in `.deck`. Beside the board when missing, under a name that is free." },
                "title": { "type": "string", "description": "The title of what is made. The board's when missing, or that of the `section`, with `wireframes` after it for a `design`." },
                "section": { "type": "string", "description": "The id of a section, to take only that with what is in it." },
                "screens": { "enum": ["sections", "steps"], "description": "For `design`: what is a screen. The steps that arrows join, and else the sections, or when arrows lead from one to another." },
                "size": { "enum": ["desktop", "phone"], "description": "For `design`: how large the screens are. A tall section is a phone and all else a desktop when missing." },
                "share_anyway": { "type": "boolean", "description": "Go on although something on the board looks like a secret. Only when the person has seen what it is and said so." }
            },
            "required": ["path", "format"]
        }),
    )
}

/// What is made, from which part of the board and what it is called.
struct Turning<'a> {
    path: &'a str,
    board: Board,
    section: Option<String>,
    title: String,
    to: String,
}

/// Where the new file or folder goes: where it is told to, or beside the board under a free name.
fn target(root: &Path, path: &str, args: &Value, ending: &str) -> Result<String, ToolError> {
    // A doc has a folder with its files.
    let is_free = |to: &str| {
        let files = to.strip_suffix(".md").map(|name| root.join(format!("{name}.canvas")));
        let there = |file: &Path| file.symlink_metadata().is_ok();
        !there(&root.join(to)) && !files.is_some_and(|files| there(&files))
    };
    let Some(to) = arg_opt_str(args, "to") else {
        let more = (2..).map(|n| format!("{path}-{n}{ending}"));
        let mut names = std::iter::once(format!("{path}{ending}")).chain(more);
        return Ok(names.find(|name| is_free(name)).unwrap_or_default());
    };
    let to = slashed(to).trim_end_matches('/').to_string();
    let named =
        to.strip_suffix(ending).is_some_and(|rest| !rest.is_empty() && !rest.ends_with('/'));
    if ending.starts_with('.') && !named {
        return err(format!("`to` is a path in the project that ends in `{ending}`."));
    }
    crate::module::can_be_named(&to)?;
    if !stays(root, &to) {
        return err("`to` leads outside the project, or into a hidden folder.");
    }
    if !is_free(&to) {
        return err(there_already(&to));
    }
    Ok(to)
}

/// The pictures on the part of the board that is taken, as files, with what each is called by its name
/// on the board.
fn images(
    root: &Path,
    path: &str,
    outline: &Outline,
    drawn: &[Made],
    missing: &mut Vec<String>,
) -> (BTreeMap<String, String>, Vec<Made>) {
    let (mut names, mut files) = (BTreeMap::new(), Vec::<Made>::new());
    let items = outline
        .parts
        .iter()
        .flat_map(|part| part.rest.iter().chain(part.steps.iter().flat_map(|steps| &steps.items)));
    for item in items.filter(|item| item.kind == ItemKind::Image) {
        let Some(src) = item.src.as_deref().filter(|src| !names.contains_key(*src)) else {
            continue;
        };
        match asset(root, &root.join(path), src).and_then(|file| std::fs::read(file).ok()) {
            Some(bytes) => {
                let name = src.trim_start_matches("assets/").replace('/', ".");
                let board = path.replace('/', ".");
                let mut free = std::iter::once(format!("{board}.{name}"))
                    .chain((2..).map(|n| format!("{board}.{n}.{name}")));
                let is_free = |name: &String| {
                    drawn.iter().chain(&files).all(|file| !file.name.eq_ignore_ascii_case(name))
                };
                let name = free.find(is_free).unwrap_or_default();
                files.push(Made { name: name.clone(), bytes });
                names.insert(src.to_string(), name);
            }
            None => missing.push(format!("`{src}` is not in the board's folder.")),
        }
    }
    (names, files)
}

impl DesignModule {
    pub(crate) async fn convert_board(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let format = arg_str(args, "format")?;
        let ending = match format {
            "doc" => ".md",
            "deck" => ".deck",
            "design" => "-wireframes",
            _ => {
                return err(
                    "`format` is `doc`, `deck` or `design`. `export` makes pictures and PDFs.",
                );
            }
        };
        if format != "design" {
            for key in ["screens", "size"] {
                if arg_opt_str(args, key).is_some() {
                    return err(format!("`{key}` is for `design`."));
                }
            }
        }
        let board = self.board(live)?.board;
        let part = section(&board, args)?;
        let given = arg_opt_str(args, "title").map(str::trim).filter(|title| !title.is_empty());
        let own = part.map(|section| section.text.trim()).filter(|title| !title.is_empty());
        let title = given.or(own).unwrap_or(&board.head.title);
        let mut title = title.split_whitespace().collect::<Vec<_>>().join(" ");
        // Beside the board in every list, so it is told from it by its name.
        if format == "design" && given.is_none() && !title.is_empty() {
            title += " wireframes";
        }
        let section = part.map(|section| section.id.clone());
        if Outline::new(&board, section.as_deref()).parts.is_empty() {
            return err("There is nothing on this board yet.");
        }
        let (root, given, args_) = (self.root.clone(), path.to_string(), args.clone());
        let to = blocking(move || target(&root, &given, &args_, ending)).await??;
        let turning = Turning { path, board, section, title, to };
        match format {
            "design" => self.board_as_design(engine, turning, args).await,
            _ => self.board_as_files(turning, format == "doc", args).await,
        }
    }

    /// Draw the parts of a board that words do not say. A part in no section is all of the board, and
    /// is only drawn when there are no others.
    async fn drawn(
        &self,
        of: &Turning<'_>,
        parts: Vec<usize>,
        missing: &mut Vec<String>,
    ) -> Result<(BTreeMap<usize, Picture>, Vec<Made>), ToolError> {
        let (mut drawn, mut files) = (BTreeMap::new(), Vec::new());
        let outline = Outline::new(&of.board, of.section.as_deref());
        let sections: Vec<Option<String>> =
            outline.parts.iter().map(|part| part.section.map(|s| s.id.clone())).collect();
        let (parts, loose): (Vec<usize>, Vec<usize>) =
            parts.into_iter().partition(|at| sections[*at].is_some() || sections.len() == 1);
        if loose.iter().any(|at| outline.parts[*at].strokes > 0) {
            missing.push("What is drawn by hand outside of the sections has no picture.".into());
        }
        if parts.len() > DRAWN {
            missing.push(format!(
                "Only the first {DRAWN} of {} sections have a picture. `export` makes one of any section.",
                parts.len()
            ));
        }
        for at in parts.into_iter().take(DRAWN) {
            let section = sections[at].clone();
            let name = section.as_deref().unwrap_or("board");
            let name = format!("{}.{name}.png", of.path.replace('/', "."));
            let how =
                How { dark: false, scale: SHARP, side: f64::INFINITY, limit: OWN, shapes: false };
            let shown = self.draw_board(of.path, of.board.clone(), section, how).await?;
            let picture = shown.picture;
            let size = (f64::from(picture.width) / SHARP, f64::from(picture.height) / SHARP);
            drawn.insert(at, (name.clone(), size));
            files.push(Made { name, bytes: picture.png });
        }
        Ok((drawn, files))
    }

    async fn secrets_of(&self, of: &Turning<'_>) -> Result<Vec<Found>, ToolError> {
        let (root, folder) = (self.root.clone(), self.root.join(of.path));
        let (board, section) = (of.board.clone(), of.section.clone());
        blocking(move || secrets(&root, &folder, &board, section.as_deref())).await
    }

    async fn board_as_files(
        &self,
        of: Turning<'_>,
        is_doc: bool,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let mut missing = Vec::new();
        let outline = Outline::new(&of.board, of.section.as_deref());
        let parts = if is_doc { outline.pictured() } else { board_convert::pictured(&outline) };
        let (drawn, mut pictures) = self.drawn(&of, parts, &mut missing).await?;
        let found = self.secrets_of(&of).await?;
        let (root, state_dir) = (self.root.clone(), self.state_dir.clone());
        let (path, args) = (of.path.to_string(), args.clone());
        let Turning { board, section, title, to, .. } = of;
        blocking(move || {
            let outline = Outline::new(&board, section.as_deref());
            let (images, files) = images(&root, &path, &outline, &pictures, &mut missing);
            pictures.extend(files);
            let steps = outline.parts.iter().flat_map(|part| &part.steps);
            let steps = steps.flat_map(|steps| &steps.items);
            let videos = outline.parts.iter().flat_map(|part| &part.rest).chain(steps);
            let videos = videos.filter(|item| item.kind == ItemKind::Video).count();
            let (folder, made) = if is_doc {
                if videos > 0 {
                    missing.push("A video is a link to its file beside the board.".into());
                }
                let (folder, name) = to.rsplit_once('/').unwrap_or(("", &to));
                let assets = doc::assets(name);
                let up = "../".repeat(folder.split('/').filter(|part| !part.is_empty()).count());
                let around = Around {
                    board: format!("{up}{path}"),
                    assets: assets.clone(),
                    images,
                    drawn: drawn.into_iter().map(|(at, (name, _))| (at, name)).collect(),
                };
                let text = board_convert::doc(&outline, &title, &around);
                let mut made = vec![Made { name: name.to_string(), bytes: text.into_bytes() }];
                made.extend(
                    pictures.into_iter().map(|picture| Made {
                        name: format!("{assets}/{}", picture.name),
                        ..picture
                    }),
                );
                (folder.to_string(), made)
            } else {
                if videos > 0 {
                    missing
                        .push("A video is only its description, since a deck shows none.".into());
                }
                if board_convert::tells(&outline) {
                    missing.push("Arrows from one section to another, and what is stuck on pictures among steps, are in the speaker notes.".into());
                }
                let slides = board_convert::slides(&outline, &title, &images, &drawn);
                // Those that are in the picture of their section are not needed again.
                let shown: String =
                    slides.iter().flat_map(|slide| &slide.elements).map(Value::to_string).collect();
                let is_shown = |file: &Made| {
                    shown.contains(&Value::from(format!("assets/{}", file.name)).to_string())
                };
                pictures.retain(is_shown);
                let mut made = deck::laid_out(&title, &slides);
                made.extend(
                    pictures.into_iter().map(|picture| Made {
                        name: format!("assets/{}", picture.name),
                        ..picture
                    }),
                );
                (to.clone(), made)
            };
            let ready = Ready {
                whole: "board",
                made,
                found,
                kit_problem: None,
                missing,
                fonts: Vec::new(),
                errors: Vec::new(),
                remarks: Vec::new(),
                to: Some(folder),
                blocks: Vec::new(),
            };
            let mut out = deliver(&root, ready, &state_dir, &path, &args)?;
            if is_doc {
                out["doc"] = json!(to);
            }
            Ok(out)
        })
        .await?
    }

    async fn board_as_design(
        &self,
        engine: &Arc<Engine>,
        of: Turning<'_>,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let by = match arg_opt_str(args, "screens") {
            None => None,
            Some("sections") => Some(Screens::Sections),
            Some("steps") => Some(Screens::Steps),
            Some(_) => return err("`screens` is `sections` or `steps`."),
        };
        let phone = match arg_opt_str(args, "size") {
            None => None,
            Some("desktop") => Some(false),
            Some("phone") => Some(true),
            Some(_) => return err("`size` is `desktop` or `phone`."),
        };
        let outline = Outline::new(&of.board, of.section.as_deref());
        let made = board_convert::wireframes(&outline, by, phone);
        if made.screens.is_empty() {
            return err(
                "There is nothing on this board to make a screen of. Put what each screen shows into a section, or join the steps of the flow with arrows.",
            );
        }
        if made.screens.len() > SCREENS {
            return err(format!(
                "That would be {} wireframes, and {SCREENS} is the most at once. Take one section of the board, or join fewer steps.",
                made.screens.len()
            ));
        }
        let found = self.secrets_of(&of).await?;
        stop_for("board", &found, args)?;
        for screen in &made.screens {
            check_source(&screen.source)?;
        }
        let to = design_path(&of.to)?;
        // The kit may be another one by now, or one that the project does not allow.
        let kit = self.kit_for_new(Some(&of.board.head.kit)).await;
        let mut new = json!({ "title": of.title });
        if let Ok(kit) = kit {
            new["kit"] = json!(kit);
        }
        let opened = self.open_design(engine, &to, &new).await?;
        let link = opened.structured.as_ref().map(|opened| opened["link"].clone());
        let live = engine.docs.open(&doc_key(KIND, &to)).await?;
        let artboards: Vec<Value> = made
            .screens
            .iter()
            .map(|screen| {
                json!({ "id": screen.id, "name": screen.name, "x": screen.at.x, "y": screen.at.y,
                    "width": screen.at.width, "height": screen.at.height,
                    "fidelity": "wireframe", "source": screen.source })
            })
            .collect();
        let mut added = self.add(&to, &live, &json!({ "artboards": artboards }))?;
        let links: Vec<Value> = made
            .links
            .iter()
            .map(|l| json!({ "from": l.from, "element": l.element, "to": l.to }))
            .collect();
        let (mut left_out, mut linked) = (made.left_out, links.len());
        if !links.is_empty()
            && let Err(why) = self.link(&live, &json!({ "links": links }))
        {
            linked = 0;
            left_out.push(format!("The links are not made: {}", why.0));
        }
        engine.docs.flush(&live.key).await.map_err(|e| {
            ToolError::new(format!("The design is on the canvas but not saved yet: {e:#}"))
        })?;
        let list = added["added"].as_array_mut().into_iter().flatten();
        self.report(&to, &live, list.collect()).await?;
        let mut out = json!({
            "design": to,
            "link": link,
            "screens": if made.by == Screens::Sections { "sections" } else { "steps" },
            "artboards": added["added"],
            "links": linked,
        });
        if !left_out.is_empty() {
            out["left_out"] = json!(left_out);
        }
        if !found.is_empty() {
            out["look_at"] = json!(found);
        }
        Ok(out)
    }
}
