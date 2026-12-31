//! Exports: files made from a design for people who do not have this project. Each is written to
//! `.design-canvas/exports/<design>/`, which git ignores, once nothing in it looks like a secret.

mod board;
mod convert;
mod copy;
mod deck;
mod doc;
mod files;
pub(crate) mod film;
mod pdf;
mod pictures;
mod pptx;
mod slides;
mod zip;

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use app_code::{Bundle, shown, slashed};
use canvas_engine::docs::{LiveDoc, write_atomic};
use canvas_engine::lock::ensure_gitignore;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{Engine, ToolError, ToolSpec};
use design_check::leaks;
use design_model::{Artboard, Flow, Manifest, is_new_id};
use serde::Serialize;
use serde_json::{Value, json};

use self::copy::Shows;
use crate::code;
use crate::kit::Kits;
use crate::live::Design;
use crate::module::DesignModule;
use crate::store::{MANIFEST, inside};
use crate::tools::{blocking, err, no_artboard, path_schema};

pub(crate) use self::convert::CONVERT;

pub(crate) const TOOL: &str = "export";

/// The most bytes one file holds of a design's own files, so that it still opens in a browser and
/// can be sent to somebody.
const MAX_BYTES: u64 = 100 << 20;

/// What is made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Format {
    /// Artboards that are played along their links, as one page.
    Prototype,
    /// One artboard as one page, for each that is asked for.
    Page,
    /// Every artboard on a canvas to look at and comment on, as one page.
    Review,
    /// The design's own files, with the prototype.
    Zip,
    /// A picture of each artboard.
    Png,
    /// A page for each artboard.
    Pdf,
    /// A slide for each artboard.
    Pptx,
    /// A video of each animation.
    Mp4,
    /// A deck for deck-canvas.
    Deck,
    /// What a doc of doc-canvas shows an artboard with.
    Doc,
}

impl Format {
    fn read(name: &str) -> Option<Self> {
        Some(match name {
            "prototype" => Self::Prototype,
            "page" => Self::Page,
            "review" => Self::Review,
            "zip" => Self::Zip,
            "png" => Self::Png,
            "pdf" => Self::Pdf,
            "pptx" => Self::Pptx,
            "mp4" => Self::Mp4,
            "deck" => Self::Deck,
            "doc" => Self::Doc,
            _ => return None,
        })
    }
}

pub fn specs() -> Vec<ToolSpec> {
    vec![
        convert::spec(),
        ToolSpec::new(
            TOOL,
            "Make files of a design for people who do not have this project. `prototype` is one HTML file that plays the linked artboards with no network, `page` is one HTML file for each artboard named, `review` is one HTML file with the artboards on a canvas, for somebody to look at and comment on, whose comments `import_comments` brings back, `zip` is the design's folder with the prototype, without comments, `png` is a picture of each artboard, and `pdf` has a sharp page for each, with text to search and the links, and `pptx` is a PowerPoint file with a slide for each, where words are text and plain boxes are shapes that can be edited, and the rest is pictures. `mp4` is a video of each artboard with an `animation`, without sound, which the open canvas records while you wait, so the person has to have it open. Two go to the project's other canvases: `deck` makes the same slides as a deck folder that deck-canvas opens, and `doc` puts each artboard beside a doc and answers with the Markdown that shows it there, in `blocks`, for doc-canvas's `add_block` with the kind `markdown`. The answer says where the files are, and in `missing` what a browser would show and a picture may not, and in `errors` what went wrong as an artboard was drawn, and in `suggestions_left_out` how many open suggestions are not in it, and in `fonts` which fonts whoever opens the slides needs. A board, by its own `path`, is one `png`, `svg` or `pdf` of all of it, or of one `section`; `convert_board` makes a doc, a deck or a design of it. Nothing is written while something in them looks like a secret. Run `check` first.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "format": { "enum": ["prototype", "page", "review", "zip", "png", "svg", "pdf", "pptx", "mp4", "deck", "doc"] },
                    "section": { "type": "string", "description": "For a board: the id of a section, to export only that. The whole board when missing." },
                    "artboards": { "type": "array", "items": { "type": "string" }, "minItems": 1, "description": "The artboards' ids, for all but `prototype` and `zip`. All of them when missing, except for `page` and `doc`, which need them. For `mp4`, all with an `animation`." },
                    "access": { "enum": ["comment", "view"], "description": "For `review`: whether they can comment or only look. `comment` when missing. Somebody who should change the design gets the `zip`." },
                    "start": { "type": "string", "description": "For `prototype` and `zip`: the artboard it begins on. The first that others are linked from, and none to but those that it leads to, when missing." },
                    "scale": { "type": "integer", "minimum": 1, "maximum": pictures::SHARPEST, "description": "For `png` and `mp4`: pixels for each pixel of the design. For `png` 2 when missing, and for `mp4` what brings the long side near 1920. A large board gets as many as a picture can have." },
                    "fps": { "enum": [30, 60], "description": "For `mp4`: pictures in a second. 30 when missing." },
                    "notes": { "type": "object", "additionalProperties": { "type": "string" }, "description": "For `pptx` and `deck`: what the speaker says at an artboard, by its id." },
                    "samples": { "type": "object", "additionalProperties": { "type": "string" }, "description": "The set of its `samples` to draw an artboard with, by its id, such as {\"inbox\": \"Many\"}. The first one when missing, and always in a `live` deck." },
                    "to": { "type": "string", "description": "For `doc`: the `.md` file it is for, needed. For `deck`: the new folder, whose name ends in `.deck`. Beside the design when missing, under a name that is free." },
                    "live": { "type": "boolean", "description": "For `deck`: each slide shows the artboard as it is at any time, as one block that cannot be edited there." },
                    "theme": { "enum": ["light", "dark"], "description": "`light` when missing." },
                    "share_anyway": { "type": "boolean", "description": "Export although something looks like a secret. Only when the person has seen what it is and said so." }
                },
                "required": ["path", "format"]
            }),
        ),
    ]
}

/// What an export is made from. Everything in it reads the disk.
struct Making {
    root: PathBuf,
    /// The design's folder.
    folder: PathBuf,
    /// The built canvas page.
    web: Option<PathBuf>,
    kits: Arc<Kits>,
    design: Design,
    dark: bool,
}

/// A file that was made.
struct Made {
    name: String,
    bytes: Vec<u8>,
}

/// Something in an export that may not be meant for others.
#[derive(Debug, PartialEq, Serialize)]
struct Found {
    /// The file of the design it is in, or what else.
    file: String,
    #[serde(flatten)]
    leak: design_check::Leak,
}

/// What an artboard is called in the name of a file: as people call it. Where that says too little, its
/// id tells it apart, so the name stays the same whatever becomes of the others.
fn called(manifest: &Manifest, board: &Artboard) -> String {
    let boards = &manifest.artboards;
    let mut names: Vec<_> = boards.iter().map(|one| file_name(&one.name, &one.id)).collect();
    // With its id, one can be called what another is without, so they are compared again after that.
    for _ in 0..=boards.len() {
        let alike: Vec<_> = names
            .iter()
            .map(|name| {
                // What the files of the whole design end in.
                let whole = ["prototype", "review"].contains(&name.as_str());
                whole || names.iter().filter(|one| *one == name).count() > 1
            })
            .collect();
        if !alike.contains(&true) {
            break;
        }
        for (n, one) in boards.iter().enumerate().filter(|(n, _)| alike[*n]) {
            names[n] = format!("{}-{}", names[n], one.id);
        }
    }
    let at = boards.iter().position(|one| one.id == board.id);
    at.map_or_else(|| file_name(&board.name, &board.id), |n| names.swap_remove(n))
}

/// The longest name of a file, in characters and in bytes. A file has two of them and an id, and a system
/// takes 255 bytes.
const LONGEST: (usize, usize) = (48, 72);

/// What to call the file of something with this `title`, which is the name people know it by. `folder` is
/// for one with no letters, or that Windows keeps for a device.
fn file_name(title: &str, folder: &str) -> String {
    // The signs of every other script are its letters. Spaces, dashes and quotes have a block of their own.
    let is_sign = |c: char| {
        c.is_whitespace()
            || c.is_control()
            || matches!(c, '\u{80}'..='\u{bf}' | '\u{2000}'..='\u{206f}')
    };
    let mut name = String::new();
    for c in title.chars().flat_map(char::to_lowercase) {
        if name.chars().count() == LONGEST.0 || name.len() + c.len_utf8() > LONGEST.1 {
            break;
        }
        if c.is_ascii_alphanumeric() || (!c.is_ascii() && !is_sign(c)) {
            name.push(c);
        } else if !name.is_empty() && !name.ends_with('-') {
            name.push('-');
        }
    }
    let name = name.trim_end_matches('-');
    let kept = name.is_ascii() && !is_new_id(name);
    if name.is_empty() || kept { folder.into() } else { name.into() }
}

/// The folder of a design or board, without the ones it is in.
fn folder_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// How many of the suggestions that wait for the person are about what is exported, which has none of
/// them. One that adds something is about the whole.
fn say_left_out(out: Result<Value, ToolError>, suggestions: usize) -> Result<Value, ToolError> {
    out.map(|mut out| {
        if suggestions > 0 {
            out["suggestions_left_out"] = json!(suggestions);
        }
        out
    })
}

impl Making {
    fn board(&self, id: &str) -> Result<&Artboard, ToolError> {
        let manifest = &self.design.manifest;
        manifest.artboard(id).ok_or_else(|| no_artboard(manifest, id))
    }

    /// The artboards that are asked for, or all of them.
    fn chosen(&self, args: &Value) -> Result<Vec<&Artboard>, ToolError> {
        let mut boards: Vec<&Artboard> = match args["artboards"].as_array() {
            Some(ids) => ids
                .iter()
                .filter_map(Value::as_str)
                .map(|id| self.board(id))
                .collect::<Result<_, _>>()?,
            None => self.design.manifest.artboards.iter().collect(),
        };
        let mut seen = HashSet::new();
        boards.retain(|board| seen.insert(&board.id));
        if boards.is_empty() {
            return err("There are no artboards to export.");
        }
        Ok(boards)
    }

    /// What may not be meant for others in the code of `boards`, in the design's own files that go
    /// along, and in `notes`, which is what goes along of its `canvas.json`.
    fn leaks(&self, boards: &[&Artboard], files: &[String], notes: &str) -> Vec<Found> {
        let look = |file: String, text: &str| {
            leaks(text).into_iter().map(move |leak| Found { file: file.clone(), leak })
        };
        let mut found = Vec::new();
        for board in boards {
            if let Some(source) = self.design.sources.get(&board.id) {
                found.extend(look(design_model::artboard_file(&board.id), source));
            }
        }
        let whole = leaks(&String::from_utf8_lossy(&self.design.manifest.to_file()));
        for mut leak in leaks(notes) {
            // Where it is in the file the person can open.
            let there = whole.iter().find(|w| (w.what, &w.shown) == (leak.what, &leak.shown));
            leak.line = there.map_or(1, |w| w.line);
            found.push(Found { file: MANIFEST.into(), leak });
        }
        for name in files {
            if let Some(text) = files::text(&self.folder.join(name)) {
                found.extend(look(name.clone(), &text));
            }
        }
        found
    }

    /// What may not be meant for others in the app's own files that go along.
    fn leaks_of_app(&self, apps: &[Arc<Bundle>]) -> Vec<Found> {
        let own: BTreeSet<&Path> = apps.iter().flat_map(|app| app.own_files()).collect();
        // The files are known by their real paths.
        let root = app_code::real_path(&self.root).unwrap_or_else(|_| self.root.clone());
        let look = |file: &Path| {
            let name = shown(&root, file);
            let found = files::text(file).map(|text| leaks(&text)).unwrap_or_default();
            found.into_iter().map(move |leak| Found { file: name.clone(), leak })
        };
        own.into_iter().flat_map(look).collect()
    }

    /// What may not be meant for others in pictures of `boards`: what one shows can be read off it, and
    /// the code is where that is written.
    fn shown(&self, boards: &[&Artboard]) -> Vec<Found> {
        let Design { manifest, sources, .. } = &self.design;
        let names: Vec<_> = boards.iter().map(|board| &board.name).collect();
        let tweaks: Vec<_> = boards.iter().filter_map(|b| manifest.tweaks.get(&b.id)).collect();
        let notes = serde_json::to_string_pretty(&json!([manifest.title, names, tweaks]));
        let notes = notes.unwrap_or_default();
        let code = boards.iter().filter_map(|board| sources.get(&board.id));
        let texts: Vec<&str> = code.chain([&notes]).map(String::as_str).collect();
        let files = files::named(files::all(&self.root, &self.folder), &texts);
        let app = |board: &&Artboard| {
            let source = sources.get(&board.id)?;
            code::check(&self.root, &self.folder, &board.id, source).app
        };
        let apps: Vec<_> = boards.iter().filter_map(app).collect();
        let mut found = self.leaks(boards, &files, &notes);
        found.extend(self.leaks_of_app(&apps));
        found
    }
}

/// The links that lead somewhere, as the canvas plays them.
fn links(manifest: &Manifest) -> impl Iterator<Item = &Flow> {
    let there = |id: &str| manifest.artboard(id).is_some();
    let flows = manifest.flows.iter();
    flows.filter(move |f| f.to != f.from.artboard && there(&f.to) && there(&f.from.artboard))
}

/// The artboard that a design is played from: the first, in canvas order, that others are linked
/// from and that is linked to by none, except those that it leads to itself. What a state or a variant
/// of another leads to is no later for it, and one of those is where to begin only when no screen
/// leads on.
fn first(manifest: &Manifest) -> Option<&Artboard> {
    let (on, back) = ways(manifest);
    let is_screen = |id: &str| manifest.artboard(id).is_some_and(|a| a.of.is_none());
    let screen = manifest.artboards.iter().filter(|a| a.of.is_none()).find(|a| {
        let to = along(&on, &a.id);
        to.len() > 1 && along(&back, &a.id).iter().all(|id| to.contains(id) || !is_screen(id))
    });
    screen.or_else(|| manifest.artboards.iter().find(|a| on.contains_key(a.id.as_str())))
}

/// Every artboard that can be got to from `start`, in canvas order, itself included.
fn reached<'a>(manifest: &'a Manifest, start: &str) -> Vec<&'a Artboard> {
    let (on, _) = ways(manifest);
    let ids = along(&on, start);
    manifest.artboards.iter().filter(|a| ids.contains(a.id.as_str())).collect()
}

type Ways<'a> = BTreeMap<&'a str, Vec<&'a str>>;

/// Where the links of each artboard lead, and where those to it come from.
fn ways(manifest: &Manifest) -> (Ways<'_>, Ways<'_>) {
    let (mut on, mut back) = (Ways::new(), Ways::new());
    for flow in links(manifest) {
        on.entry(&flow.from.artboard).or_default().push(&flow.to);
        back.entry(&flow.to).or_default().push(&flow.from.artboard);
    }
    (on, back)
}

fn along<'a>(ways: &Ways<'a>, start: &'a str) -> BTreeSet<&'a str> {
    let (mut ids, mut todo) = (BTreeSet::from([start]), vec![start]);
    while let Some(id) = todo.pop() {
        todo.extend(ways.get(id).into_iter().flatten().filter(|to| ids.insert(to)));
    }
    ids
}

impl DesignModule {
    /// What an export of the design in `path` is made from, as it is now.
    fn making(
        &self,
        engine: &Engine,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Making, ToolError> {
        let dark = match arg_opt_str(args, "theme") {
            None | Some("light") => false,
            Some("dark") => true,
            Some(_) => return err("`theme` is `light` or `dark`."),
        };
        let mut design = self.design(live)?;
        design.samples = samples(&design.manifest, args)?;
        Ok(Making {
            root: self.root.clone(),
            folder: self.root.join(path),
            web: engine.config.web_dir.clone(),
            kits: self.kits.clone(),
            design,
            dark,
        })
    }

    pub(crate) async fn export(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        live: &Arc<LiveDoc>,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let design = self.design(live)?;
        let whole = matches!(args["format"].as_str(), Some("prototype" | "zip"));
        let some = args["artboards"].as_array().filter(|_| !whole);
        let about = |id: &str| some.is_none_or(|ids| ids.iter().any(|one| one == id));
        let waiting = design.suggestions.values().filter(|s| about(&s.artboard)).count();
        say_left_out(self.export_as_is(engine, path, live, args).await, waiting)
    }

    async fn export_as_is(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        live: &Arc<LiveDoc>,
        args: &Value,
    ) -> Result<Value, ToolError> {
        if arg_opt_str(args, "section").is_some() || arg_str(args, "format")? == "svg" {
            return err("`section` and the format `svg` are for boards, and this is a design.");
        }
        let format = Format::read(arg_str(args, "format")?).ok_or_else(|| {
            ToolError::new(
                "`format` is `prototype`, `page`, `review`, `zip`, `png`, `pdf`, `pptx`, `mp4`, `deck` or `doc`.",
            )
        })?;
        let making = self.making(engine, path, live, args)?;
        let dark = making.dark;
        let name = file_name(&making.design.manifest.title, folder_name(path));
        let (state_dir, path, args) = (self.state_dir.clone(), path.to_string(), args.clone());
        let watching = live;
        let live = args["live"] == true;
        if live && !matches!(format, Format::Deck) {
            return err("`live` is for `deck`.");
        }
        if live && !making.design.samples.is_empty() {
            return err(
                "A live deck shows the first set of sample data. Leave out `samples` or `live`.",
            );
        }
        let to = target(&making.root, format, &path, &args)?;
        if matches!(format, Format::Doc) && args["artboards"].as_array().is_none_or(Vec::is_empty) {
            return err("`doc` needs `artboards`: the ids of the artboards to put in the doc.");
        }
        if matches!(format, Format::Mp4) {
            return self.have_filmed(making, watching, (&path, &name), &args).await;
        }
        let written =
            matches!(format, Format::Prototype | Format::Page | Format::Review | Format::Zip);
        if written || live {
            let make = move || {
                let ready = make(&making, format, (&path, &name), &to, &args)?;
                deliver(&making.root, ready, &state_dir, &path, &args)
            };
            return blocking(make).await?;
        }
        let scale = args.get("scale").map_or(Some(2), Value::as_u64);
        let Some(scale) = scale.filter(|scale| (1..=pictures::SHARPEST).contains(scale)) else {
            return err(format!("`scale` is a whole number from 1 to {}.", pictures::SHARPEST));
        };
        let boards: Vec<Artboard> = making.chosen(&args)?.into_iter().cloned().collect();
        let design = Arc::new(making.design.clone());
        let drawn = match format {
            Format::Pptx | Format::Deck => {
                let deck = matches!(format, Format::Deck);
                let notes = notes(&args, |id| boards.iter().any(|board| board.id == id))?;
                self.slides(&path, &name, &design, &boards, (dark, notes, deck)).await?
            }
            Format::Doc => {
                let mut out = self.pngs(&path, &name, &design, &boards, (dark, scale)).await?;
                for (made, board) in out.made.iter_mut().zip(&boards) {
                    // The next export takes its place, however sharp it is.
                    made.name = doc::file(&path, &board.id, dark);
                }
                out
            }
            Format::Png => self.pngs(&path, &name, &design, &boards, (dark, scale)).await?,
            _ => self.pdf(&path, &name, &design, &boards, dark).await?,
        };
        blocking(move || {
            let shown: Vec<&Artboard> = boards.iter().collect();
            let mut found = making.shown(&shown);
            found.extend(spoken(&args));
            let blocks = match format {
                Format::Doc => blocks(&to, &path, &boards, &drawn.made),
                _ => Vec::new(),
            };
            let ready = Ready {
                whole: "design",
                made: drawn.made,
                found,
                errors: drawn.errors,
                kit_problem: drawn.kit_problem,
                missing: drawn.missing.into_iter().collect(),
                fonts: drawn.fonts.into_iter().collect(),
                to: to.folder,
                blocks,
                remarks: vec![],
            };
            deliver(&making.root, ready, &state_dir, &path, &args)
        })
        .await?
    }
}

/// The sets of sample data to draw artboards with, by their ids.
fn samples(manifest: &Manifest, args: &Value) -> Result<BTreeMap<String, String>, ToolError> {
    let Some(given) = args.get("samples").filter(|given| !given.is_null()) else {
        return Ok(BTreeMap::new());
    };
    let said: Option<BTreeMap<String, String>> = serde_json::from_value(given.clone()).ok();
    let said = said.ok_or_else(|| {
        ToolError::new("`samples` has the name of a set of sample data by an artboard's id.")
    })?;
    match said.keys().find(|id| manifest.artboard(id).is_none()) {
        Some(id) => Err(no_artboard(manifest, id)),
        None => Ok(said),
    }
}

/// Files that are made and not written yet, and what there is to say about them.
#[derive(Default)]
struct Ready {
    /// What it was made from: a design or a board.
    whole: &'static str,
    made: Vec<Made>,
    found: Vec<Found>,
    kit_problem: Option<String>,
    missing: Vec<String>,
    fonts: Vec<String>,
    errors: Vec<String>,
    /// What else the person should know.
    remarks: Vec<String>,
    /// The folder in the project they go to, when it is not the one for exports.
    to: Option<String>,
    /// What to put in a doc.
    blocks: Vec<Value>,
}

/// Where an export for another canvas goes.
struct Target {
    /// The doc, or the deck's folder.
    path: String,
    folder: Option<String>,
}

fn target(root: &Path, format: Format, path: &str, args: &Value) -> Result<Target, ToolError> {
    let given = arg_opt_str(args, "to").map(|to| slashed(to).trim_end_matches('/').to_string());
    let (to, ending) = match (format, given) {
        (Format::Deck, None) => {
            let mut names = (2..).map(|n| format!("{path}-{n}.deck"));
            let free = |name: &String| root.join(name).symlink_metadata().is_err();
            let name = Some(format!("{path}.deck")).filter(free);
            (name.or_else(|| names.find(free)).unwrap_or_default(), ".deck")
        }
        (Format::Deck, Some(to)) => (to, ".deck"),
        (Format::Doc, Some(to)) => (to, ".md"),
        (Format::Doc, None) => return err("`doc` needs `to`: the path of the doc it is for."),
        (_, Some(_)) => return err("`to` is for `deck` and `doc`."),
        (_, None) => return Ok(Target { path: String::new(), folder: None }),
    };
    let named =
        to.strip_suffix(ending).is_some_and(|rest| !rest.is_empty() && !rest.ends_with('/'));
    if !named {
        return err(format!("`to` is a path in the project that ends in `{ending}`."));
    }
    crate::module::can_be_named(&to)?;
    let folder = if matches!(format, Format::Doc) { doc::assets(&to) } else { to.clone() };
    if !stays(root, &to) || !inside(root, &root.join(&folder)) {
        return err("`to` leads outside the project, or into a hidden folder.");
    }
    if matches!(format, Format::Deck) && root.join(&to).exists() {
        return err(there_already(&to));
    }
    Ok(Target { path: to, folder: Some(folder) })
}

/// Whether a path is a plain one in the project, with no hidden folder on the way.
fn stays(root: &Path, to: &str) -> bool {
    let hidden = |step: &std::ffi::OsStr| step.to_string_lossy().starts_with('.');
    let mut steps = Path::new(to).components();
    steps.all(|step| matches!(step, Component::Normal(step) if !hidden(step)))
        && inside(root, &root.join(to))
}

/// A deck is never written over, since somebody may have worked on it.
fn there_already(to: &str) -> String {
    format!("`{to}` is there already. Give the new one another name with `to`.")
}

/// The speaker notes that were given, each for an artboard that is on a slide.
fn notes(args: &Value, on: impl Fn(&str) -> bool) -> Result<BTreeMap<String, String>, ToolError> {
    let mut notes = BTreeMap::new();
    for (id, text) in args["notes"].as_object().into_iter().flatten() {
        if !on(id) {
            return err(format!("`notes` has `{id}`, which is no artboard on a slide."));
        }
        let text = text.as_str().unwrap_or_default();
        if !text.trim().is_empty() {
            notes.insert(id.clone(), text.to_string());
        }
    }
    Ok(notes)
}

/// What in the speaker notes may not be meant for others.
fn spoken(args: &Value) -> Vec<Found> {
    let notes = args["notes"].as_object().into_iter().flatten();
    let texts = notes.filter_map(|(_, text)| text.as_str());
    let file = || "the speaker notes".to_string();
    texts.flat_map(leaks).map(|leak| Found { file: file(), leak }).collect()
}

/// What to put in the doc for each of `boards`, whose files are `made`.
fn blocks(to: &Target, path: &str, boards: &[Artboard], made: &[Made]) -> Vec<Value> {
    let each = boards.iter().zip(made);
    each.map(|(board, made)| doc::block(&to.path, path, board, &made.name)).collect()
}

fn make(
    making: &Making,
    format: Format,
    (path, name): (&str, &str),
    to: &Target,
    args: &Value,
) -> Result<Ready, ToolError> {
    let manifest = &making.design.manifest;
    // Asked for by name it has to be there, whatever is made.
    let named = arg_opt_str(args, "start").map(|id| making.board(id)).transpose()?;
    let start = || named.or_else(|| first(manifest));
    let (made, found, kit_problem) = match format {
        Format::Deck => {
            let boards = making.chosen(args)?;
            let notes = notes(args, |id| boards.iter().any(|board| board.id == id))?;
            let boards: Vec<_> =
                boards.iter().map(|b| (b.id.as_str(), (b.width, b.height))).collect();
            (deck::live(&manifest.title, path, &boards, &notes), spoken(args), None)
        }
        Format::Prototype => {
            let Some(start) = start() else {
                return err(
                    "Nothing on this canvas leads on to another artboard yet. Link the artboards first, name one as `start`, or export one with the format `page`.",
                );
            };
            let boards = reached(manifest, &start.id);
            let page = copy::page(making, Shows::Prototype, &boards, &start.id)?;
            (
                vec![Made { name: format!("{name}-prototype.html"), bytes: page.html }],
                page.found,
                page.kit_problem,
            )
        }
        Format::Page => {
            let ids = args["artboards"].as_array().into_iter().flatten().filter_map(Value::as_str);
            let (mut made, mut found, mut kit_problem) = (Vec::new(), Vec::new(), None);
            for id in ids {
                let board = making.board(id)?;
                let page = copy::page(making, Shows::Page, &[board], id)?;
                let name = format!("{name}-{}.html", called(manifest, board));
                made.push(Made { name, bytes: page.html });
                found.extend(page.found);
                kit_problem = page.kit_problem;
            }
            if made.is_empty() {
                return err("`page` needs `artboards`: the ids of the artboards to export.");
            }
            (made, found, kit_problem)
        }
        Format::Review => {
            let comments = match arg_opt_str(args, "access") {
                None | Some("comment") => true,
                Some("view") => false,
                Some(_) => return err("`access` is `comment` or `view`."),
            };
            let mut boards = making.chosen(args)?;
            // Each once, in canvas order, whatever order they were asked for in.
            boards =
                manifest.artboards.iter().filter(|a| boards.iter().any(|b| b.id == a.id)).collect();
            let start = first(manifest).filter(|a| boards.iter().any(|b| b.id == a.id));
            let screen = || boards.iter().copied().find(|b| b.of.is_none());
            let start = start.or_else(screen).unwrap_or(boards[0]);
            let file = format!("{name}-review");
            let shows = Shows::Review { name, comments };
            let page = copy::page(making, shows, &boards, &start.id)?;
            let made = Made { name: format!("{file}.html"), bytes: page.html };
            (vec![made], page.found, page.kit_problem)
        }
        _ => {
            let zip = zip::project(making, name, start())?;
            let made = Made { name: format!("{name}.zip"), bytes: zip.bytes };
            (vec![made], zip.found, zip.kit_problem)
        }
    };
    Ok(Ready {
        whole: "design",
        made,
        found,
        kit_problem,
        to: to.folder.clone(),
        ..Ready::default()
    })
}

/// How the reason ends when what looks like a secret stopped an export.
pub(crate) const ASK: &str = " Take it out, or ask the person whether it may be shared.";

/// Exported files of the design in `path` with what to call the download. Several come in a `.zip` that
/// has the `title` and says what they are, since one format after another lands in the same folder.
pub(crate) fn read(
    state_dir: &Path,
    path: &str,
    title: &str,
    names: &[String],
) -> Option<(String, Vec<u8>)> {
    let folder = state_dir.join("exports").join(path);
    let plain = |name: &str| {
        let mut steps = Path::new(name).components();
        matches!((steps.next(), steps.next()), (Some(Component::Normal(_)), None))
    };
    if !inside(state_dir, &folder) {
        return None;
    }
    let mut files = Vec::new();
    for name in names {
        let file = folder.join(name);
        if !plain(name) || !inside(&folder, &file) {
            return None;
        }
        files.push((name.clone(), std::fs::read(file).ok()?));
    }
    if files.len() < 2 {
        return files.pop();
    }
    let name = file_name(title, folder_name(path));
    let kind = match names[0].rsplit_once('.')?.1 {
        "html" => "pages",
        "mp4" => "videos",
        _ => "pictures",
    };
    let name = format!("{name}-{kind}");
    let bytes = zip::pack(&name, &files).ok()?;
    Some((format!("{name}.zip"), bytes))
}

/// Refuse what holds something like a secret, unless the person has seen it and lets it go along.
fn stop_for(whole: &str, found: &[Found], args: &Value) -> Result<(), ToolError> {
    let secrets = found.iter().filter(|f| f.leak.secret).count();
    if secrets > 0 {
        let list: Vec<String> = found
            .iter()
            .filter(|f| f.leak.secret)
            .map(|Found { file, leak }| {
                format!("{file}, line {}: {} ({})", leak.line, leak.what, leak.shown)
            })
            .collect();
        let why = format!(
            "Nothing was exported, because the {whole} holds what looks like a secret. {}.",
            list.join("; ")
        );
        // The page says what the person has seen, and something else may be there by now.
        let seen = args["seen"].as_str().is_none_or(|seen| seen == why);
        if args["share_anyway"] != true || !seen {
            return err(why + ASK);
        }
    }
    Ok(())
}

/// Write the files, unless something in them looks like a secret.
fn deliver(
    root: &Path,
    ready: Ready,
    state_dir: &Path,
    path: &str,
    args: &Value,
) -> Result<Value, ToolError> {
    let Ready { whole, made, found, kit_problem, missing, fonts, errors, remarks, to, blocks } =
        ready;
    stop_for(whole, &found, args)?;
    let folder = match &to {
        Some(to) => root.join(to),
        None => state_dir.join("exports").join(path),
    };
    if !inside(root, &folder) && !inside(state_dir, &folder) {
        return err("The folder for exports leads outside the project.");
    }
    let new = to.as_deref().filter(|to| to.ends_with(".deck"));
    if let Some(to) = new {
        // Another export can have made it while this one was drawn.
        let made = std::fs::create_dir_all(folder.parent().unwrap_or(&folder))
            .and_then(|()| std::fs::create_dir(&folder));
        made.map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => ToolError::new(there_already(to)),
            _ => ToolError::new(format!("Could not make `{to}`: {e}")),
        })?;
    }
    // A doc of a board is new too, and holds its place while its pictures are written.
    let doc = made.iter().find(|made| new.is_none() && made.name.ends_with(".md"));
    let doc = doc.map(|made| folder.join(&made.name));
    if let Some(doc) = &doc {
        let made = std::fs::create_dir_all(&folder)
            .and_then(|()| std::fs::OpenOptions::new().write(true).create_new(true).open(doc));
        made.map_err(|e| {
            let shown = shown(root, doc);
            match e.kind() {
                std::io::ErrorKind::AlreadyExists => ToolError::new(there_already(&shown)),
                _ => ToolError::new(format!("Could not make `{shown}`: {e}")),
            }
        })?;
    }
    let mut files: Vec<Value> = Vec::new();
    // The folders a doc gets, the innermost first.
    let folders: BTreeSet<PathBuf> = made
        .iter()
        .flat_map(|made| Path::new(&made.name).ancestors().skip(1))
        .filter(|part| !part.as_os_str().is_empty())
        .map(|part| folder.join(part))
        .collect();
    for Made { name, bytes } in made {
        let file = folder.join(&name);
        write_atomic(&file, &bytes).map_err(|e| {
            if let Some(doc) = &doc {
                let written = files.iter().filter_map(|file| file["file"].as_str());
                written.for_each(|file| _ = std::fs::remove_file(root.join(file)));
                let _ = std::fs::remove_file(doc);
                // One that something else is in stays.
                folders.iter().rev().for_each(|folder| _ = std::fs::remove_dir(folder));
            }
            if new.is_some() {
                // Half a deck does not open, and would be in the way of the next try.
                let _ = std::fs::remove_dir_all(&folder);
            }
            ToolError::new(format!("Could not write {}: {e}", file.display()))
        })?;
        files.push(json!({ "file": shown(root, &file), "bytes": bytes.len() }));
    }
    let _ = ensure_gitignore(state_dir);
    let mut out = match &to {
        // Its files are for the canvas that opens it.
        Some(to) if to.ends_with(".deck") => json!({ "deck": to }),
        _ => json!({ "files": files }),
    };
    for (key, list) in
        [("missing", missing), ("errors", errors), ("fonts", fonts), ("remarks", remarks)]
    {
        if !list.is_empty() {
            out[key] = json!(list);
        }
    }
    if !blocks.is_empty() {
        out["blocks"] = json!(blocks);
    }
    if let Some(problem) = kit_problem {
        out["kit_problem"] = json!(problem);
    }
    if !found.is_empty() {
        // Not enough to stop for, but the person may want to know before they send it.
        out["look_at"] = json!(found);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use design_model::Manifest;
    use serde_json::json;

    use super::{called, file_name, first, reached};

    fn linked(boards: &[&str], links: &[(&str, &str)]) -> Manifest {
        let boards: Vec<_> = boards
            .iter()
            .map(|id| json!({ "id": id, "name": id, "x": 0, "y": 0, "width": 9, "height": 9 }))
            .collect();
        let flows: Vec<_> = links
            .iter()
            .enumerate()
            .map(|(n, (from, to))| json!({ "id": format!("f{n}"), "from": { "artboard": from }, "to": to }))
            .collect();
        let design = json!({ "version": 1, "title": "d", "artboards": boards, "flows": flows });
        Manifest::read(design.to_string().as_bytes()).unwrap()
    }

    #[test]
    fn no_two_artboards_have_the_same_file() {
        let mut design = linked(&["empty", "full", "inbox-empty", "review"], &[]);
        for (board, name) in
            design.artboards.iter_mut().zip(["Inbox", "Inbox", "Inbox empty", "Review"])
        {
            board.name = name.into();
        }
        let names: Vec<_> = design.artboards.iter().map(|one| called(&design, one)).collect();
        assert_eq!(
            names,
            ["inbox-empty-empty", "inbox-full", "inbox-empty-inbox-empty", "review-review"]
        );
    }

    #[test]
    fn a_file_has_the_name_that_is_on_the_screen() {
        for (title, name) in [
            ("Launch plan", "launch-plan"),
            ("  Q3: goals / “risks”  ", "q3-goals-risks"),
            ("Café — menü", "café-menü"),
            ("計画", "計画"),
            ("a/../b\\c", "a-b-c"),
            ("?!", "folder"),
            ("", "folder"),
            ("CON", "folder"),
        ] {
            assert_eq!(file_name(title, "folder"), name);
        }
        assert_eq!(file_name(&"a".repeat(90), "x").len(), 48);
        assert_eq!(file_name(&"計".repeat(90), "x").len(), 72);
    }

    #[test]
    fn a_prototype_begins_where_nothing_leads_and_holds_what_can_be_got_to() {
        let design =
            linked(&["done", "spare", "list", "item"], &[("item", "done"), ("list", "item")]);
        assert_eq!(first(&design).unwrap().id, "list");
        let ids = |start: &str| -> Vec<String> {
            reached(&design, start).into_iter().map(|a| a.id.clone()).collect()
        };
        assert_eq!(ids("list"), ["done", "list", "item"]);
        assert_eq!(ids("done"), ["done"]);

        let round = linked(&["a", "b"], &[("b", "a"), ("a", "b"), ("a", "gone"), ("a", "a")]);
        assert_eq!(first(&round).unwrap().id, "a");
        assert_eq!(reached(&round, "a").len(), 2);
        // A link back to the first screens does not make them later than what stands alone.
        let back = [("list", "add"), ("add", "list"), ("mine", "gone-up")];
        let back = linked(&["list", "add", "mine", "gone-up"], &back);
        assert_eq!(first(&back).unwrap().id, "list");
        assert!(first(&linked(&["a"], &[("a", "a")])).is_none());
        // A state is a copy with the links of its screen, and nothing leads to it.
        let mut states = linked(&["busy", "list", "item"], &[("list", "item"), ("item", "list")]);
        states.flows.extend(linked(&["busy", "item"], &[("busy", "item")]).flows);
        states.artboards[0].of = Some("list".into());
        assert_eq!(first(&states).unwrap().id, "list");
        // It is where to begin when it alone leads on.
        states.flows.retain(|f| f.from.artboard == "busy");
        assert_eq!(first(&states).unwrap().id, "busy");
    }
}
