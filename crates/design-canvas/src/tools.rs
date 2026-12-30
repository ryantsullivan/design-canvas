//! Claude's tools for designs. [`specs`] has their names, descriptions and input schemas.

use std::collections::BTreeMap;
use std::io::Write as _;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use app_code::shown;
use canvas_engine::docs::LiveDoc;
use canvas_engine::home::{everything, everything_schema, wants_everything};
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::yrs::Transact;
use canvas_engine::{Engine, Persist, ToolError, ToolOutput, ToolSpec, doc_key, encode_query};
use canvas_tsx::Edit;
use design_model::{
    Animation, Artboard, ArtboardKind, Extra, Fidelity, Manifest, NEW_ID_RULE, RUNS, Reference,
    SIDE, Status, artboard_file, empty_source, is_new_id, is_plain_id,
};
use serde_json::{Value, json};

use crate::app_tools;
use crate::boards;
use crate::bring;
use crate::check;
use crate::claudes::Makes;
use crate::code::{self, Checked, Problem};
use crate::converse;
use crate::explorations;
use crate::explore;
use crate::export;
use crate::handoff;
use crate::history;
use crate::kit_tools;
use crate::links;
use crate::live::{self, Design};
use crate::look;
use crate::module::{DesignModule, KIND, design_path};
use crate::presence::Work;
use crate::returned;
use crate::review;
use crate::store::{MANIFEST, inside, read_folder, read_source};
use crate::suggest::{self, Changes, landing};
use crate::text;

/// The origin of Claude's changes in the live document.
pub(crate) const CLAUDE: &str = "claude";

/// The largest source of one artboard, in bytes: the most the compiler reads.
const MAX_SOURCE: usize = canvas_tsx::MAX_SOURCE_BYTES;

/// The size of an artboard when none is given.
const SCREEN: (f64, f64) = (1280.0, 800.0);

/// How many places a search returns.
const MAX_FOUND: usize = 50;

/// The most findings `check` returns, and the most in the answer about one changed artboard.
const MAX_FINDINGS: usize = 100;
const MAX_FINDINGS_EACH: usize = 20;

pub(crate) fn path_schema() -> Value {
    json!({ "type": "string", "description": "The design folder, relative to the project, such as `designs/approvals`." })
}

pub(crate) fn artboard_schema() -> Value {
    json!({ "type": "string", "description": "The artboard's id." })
}

fn based_on_schema() -> Value {
    json!({ "type": "string", "description": "The `version` of the source you last read or wrote. What the person changed since is kept." })
}

/// The fields of an artboard that Claude can set.
fn board_fields() -> Value {
    json!({
        "name": { "type": "string", "description": "The label above the artboard." },
        "kind": { "enum": ["screen", "state", "variant", "visual"] },
        "x": { "type": "number" },
        "y": { "type": "number" },
        "width": { "type": "number", "minimum": SIDE.start(), "maximum": SIDE.end() },
        "height": { "type": "number", "minimum": SIDE.start(), "maximum": SIDE.end() },
        "of": { "type": "string", "description": "For a state or a variant: the id of the artboard it belongs to." },
        "state": { "type": "string", "description": "For a state: `empty`, `loading`, `error`, `overflow` or another short name." },
        "fidelity": { "enum": ["full", "wireframe"], "description": "`wireframe` draws the kit in its plain grey form." },
        "cites": bring::cites_schema(),
        "animation": {
            "type": ["object", "null"],
            "properties": { "seconds": { "type": "number", "minimum": RUNS.start(), "maximum": RUNS.end() } },
            "required": ["seconds"],
            "description": "For an artboard that moves by itself: how long a video of it runs, which `export` makes with the format `mp4`. Null takes that away."
        }
    })
}

/// The tools, in the order they are listed.
pub fn specs() -> Vec<ToolSpec> {
    let mut all = design_specs();
    all.extend(export::specs());
    all.extend(returned::specs());
    all.extend(kit_tools::specs());
    all
}

fn design_specs() -> Vec<ToolSpec> {
    let mut new_board = board_fields();
    new_board["id"] = json!({ "type": "string", "description": "Lowercase letters, digits and hyphens. Made from the name when missing." });
    new_board["source"] = json!({ "type": "string", "description": "The artboard's TSX. An empty artboard when missing." });
    let mut changed_board = board_fields();
    changed_board["path"] = path_schema();
    changed_board["artboard"] = artboard_schema();
    let mut specs = vec![
        ToolSpec::new(
            "list_designs",
            "List the designs and boards in the project, with their titles, or with `everything` the files of every kind.",
            json!({ "type": "object", "properties": { "everything": everything_schema() } }),
        )
        .read_only(),
        ToolSpec::new(
            "open_design",
            "Open a design in the canvas and return the link to give the person, with the design's outline. Makes the design when the folder has none.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "title": { "type": "string", "description": "For a new design: its title." },
                    "kit": { "type": "string", "description": "For a new design: the id of the kit to draw with, from list_kits. The project's default when missing." }
                },
                "required": ["path"]
            }),
        ),
        ToolSpec::new(
            "search_designs",
            "Find words in every design and board of the project: titles, artboard names, notes, the artboards' code and the items on boards.",
            json!({
                "type": "object",
                "properties": { "query": { "type": "string" } },
                "required": ["query"]
            }),
        )
        .read_only(),
        ToolSpec::new(
            "read_design",
            "Read a design's outline: its artboards with their places, sizes and versions, its flows, notes, tweak values and open suggestions. With `artboard`, read that artboard's source instead, and with `elements` also its elements, whose ids set_props takes.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": artboard_schema(),
                    "elements": { "type": "boolean" },
                    "suggested": { "type": "boolean", "description": "Read the artboard as your open suggestion makes it." }
                },
                "required": ["path"]
            }),
        )
        .read_only(),
        ToolSpec::new(
            "add_artboard",
            "Add one or more artboards. Without a place, screens go in a row, a variant beside the artboard it belongs to and a state below it. Add a whole flow in one call, then fill each with write_artboard.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboards": {
                        "type": "array",
                        "minItems": 1,
                        "items": { "type": "object", "properties": new_board, "required": ["name"] }
                    }
                },
                "required": ["path", "artboards"]
            })),
        ),
        ToolSpec::new(
            "update_artboard",
            "Rename, move or resize an artboard, or change its kind, state or fidelity, or how long it runs as an animation. Only the fields given change.",
            landing(json!({ "type": "object", "properties": changed_board, "required": ["path", "artboard"] })),
        ),
        ToolSpec::new(
            "remove_artboard",
            "Take an artboard off the canvas, with the flows and tweak values that point at it. A copy of its code is kept, and the answer says where.",
            landing(json!({
                "type": "object",
                "properties": { "path": path_schema(), "artboard": artboard_schema() },
                "required": ["path", "artboard"]
            })),
        ),
        ToolSpec::new(
            "write_artboard",
            "Write an artboard's whole TSX source. Pass `based_on` when the artboard already has content, with a version whose source you have read or written. To change part of one, use propose_edit.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": artboard_schema(),
                    "source": { "type": "string" },
                    "based_on": based_on_schema(),
                    "cites": bring::cites_schema()
                },
                "required": ["path", "artboard", "source"]
            })),
        ),
        ToolSpec::new(
            "propose_edit",
            "Change part of an artboard's source: `find` is code quoted exactly from it, found once, and `replace` is what takes its place.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": artboard_schema(),
                    "find": { "type": "string" },
                    "replace": { "type": "string" }
                },
                "required": ["path", "artboard", "find", "replace"]
            })),
        ),
        ToolSpec::new(
            "set_props",
            "Change one element of an artboard: its words, its props or its inline style. Give at least one of `text`, `props` and `style`. A value that code works out is not replaced; use propose_edit for that.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": artboard_schema(),
                    "element": { "type": "string", "description": "The element's id, from get_selection or from read_design with `elements`." },
                    "text": { "type": "string", "description": "The words in the element, when it holds only words." },
                    "props": { "type": "object", "description": "Props to set to plain values. A null takes a prop away." },
                    "style": { "type": "object", "description": "Inline style properties to set, in camelCase. A null takes one away. Use the kit's tokens, never raw values." }
                },
                "required": ["path", "artboard", "element"]
            })),
        ),
        ToolSpec::new(
            "check",
            "Hold a design to its kit: colours and sizes written out instead of taken from the kit, components it does not have, looks it bans, contrast, tap targets, states a screen is missing and flows that lead nowhere. Each finding has its rule, a severity (`error` or `warning`), what to do, and the artboard, element and line. `unmeasured` names the artboards no open canvas has drawn as they are now: their contrast and tap targets are only judged as far as the code says. Run it before you say a design is done, and fix what it finds.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "artboard": { "type": "string", "description": "Check only this artboard, with its states and flows." }
                },
                "required": ["path"]
            }),
        )
        .read_only(),
        ToolSpec::new(
            "get_selection",
            "What the person last selected in the canvas: the artboard, the elements by id with where each is in the code, which of the `copies` when a loop draws one several times (none are named when all are picked), or the references. Use it when they say \"this\" or \"these\". On a board, the items. Without `path`, looks in every open design and board.",
            json!({ "type": "object", "properties": { "path": path_schema() } }),
        )
        .read_only(),
    ];
    specs.extend(bring::specs());
    specs.extend(app_tools::specs());
    specs.extend(look::specs());
    specs.extend(explore::specs());
    specs.extend(explorations::specs());
    specs.extend(links::specs());
    specs.extend(suggest::specs());
    specs.extend(converse::specs());
    specs.extend(handoff::specs());
    specs.extend(review::specs());
    specs.extend(history::specs());
    specs
}

pub(crate) fn err<T>(message: impl Into<String>) -> Result<T, ToolError> {
    Err(ToolError::new(message))
}

/// Run `work` where it may read the disk.
pub(crate) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, ToolError> {
    tokio::task::spawn_blocking(work).await.map_err(|e| ToolError::new(e.to_string()))
}

/// Whether a folder of this name is hidden or holds build output, so no design is looked for in it.
pub(crate) fn is_skipped(name: &str) -> bool {
    name.starts_with('.') || ["node_modules", "target", "vendor", "dist", "build"].contains(&name)
}

/// The folders of designs and boards in the project, skipping hidden folders, build output and what
/// is inside a design (its explorations are designs too, and open by their own path).
pub(crate) fn find_all(root: &Path) -> Vec<String> {
    find_all_within(root, Duration::MAX)
}

/// [`find_all`], stopping after `limit` with those found so far.
pub(crate) fn find_all_within(root: &Path, limit: Duration) -> Vec<String> {
    let mut out = Vec::new();
    let mut left = vec![(root.to_path_buf(), 0)];
    let start = Instant::now();
    while let Some((folder, depth)) = left.pop() {
        if start.elapsed() > limit {
            break;
        }
        let Ok(entries) = std::fs::read_dir(&folder) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !entry.file_type().is_ok_and(|t| t.is_dir()) || is_skipped(&name) {
                continue;
            }
            let path = entry.path();
            let design = path.join(MANIFEST).is_file();
            if design || path.join(boards::FILE).is_file() {
                out.extend(path.to_str().map(|_| shown(root, &path)));
            }
            // A board's folder can also be the one that holds the designs.
            if !design && depth < 6 {
                left.push((path, depth + 1));
            }
        }
    }
    out.sort();
    out
}

/// Make the file of a new design or board and its folder, unless one is there by now.
pub(crate) fn create(file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    // Half a file would be a damaged design.
    std::fs::File::create_new(file)?.write_all(bytes).inspect_err(|_| {
        let _ = std::fs::remove_file(file);
    })
}

pub(crate) fn no_artboard(design: &Manifest, id: &str) -> ToolError {
    let ids: Vec<String> = design.artboards.iter().map(|a| format!("`{}`", a.id)).collect();
    let there = match ids.is_empty() {
        true => "The design has no artboards yet; add one with add_artboard.".to_string(),
        false => format!("It has {}.", ids.join(", ")),
    };
    ToolError::new(format!("There is no artboard `{id}` in this design. {there}"))
}

pub(crate) fn check_source(source: &str) -> Result<(), ToolError> {
    match source.len() <= MAX_SOURCE {
        true => Ok(()),
        false => err(
            "An artboard's source can be at most 256 KB. Move pictures and data into files in `assets/`, or split it into several artboards.",
        ),
    }
}

/// The ids a change of code put back, and the ones it could not.
pub(crate) type Ids = (Vec<String>, Vec<String>);

fn with_ids(mut answer: Value, (kept, gone): Ids) -> Value {
    if !kept.is_empty() {
        answer["ids_put_back"] = json!(kept);
    }
    if !gone.is_empty() {
        answer["ids_gone"] = json!(gone);
        answer["ids_gone_note"] =
            json!("Comments or flows point at these elements, which are not in the code any more.");
    }
    answer
}

/// Set the fields given in `args` on an artboard, and check the result.
fn set_fields(board: &mut Artboard, args: &Value) -> Result<(), ToolError> {
    let text = |key: &str| arg_opt_str(args, key).map(|s| s.trim().to_string());
    if let Some(name) = text("name") {
        if name.is_empty() {
            return err("An artboard needs a name.");
        }
        board.name = name;
    }
    if let Some(kind) = args.get("kind") {
        board.kind = match serde_json::from_value(kind.clone()) {
            Ok(ArtboardKind::Other(_)) | Err(_) => {
                return err("`kind` is `screen`, `state`, `variant` or `visual`.");
            }
            Ok(kind) => kind,
        };
    }
    if let Some(fidelity) = args.get("fidelity") {
        board.fidelity = match serde_json::from_value(fidelity.clone()) {
            Ok(Fidelity::Other(_)) | Err(_) => return err("`fidelity` is `full` or `wireframe`."),
            Ok(fidelity) => fidelity,
        };
    }
    if let Some(animation) = args.get("animation") {
        board.animation = match animation["seconds"].as_f64() {
            _ if animation.is_null() => None,
            Some(seconds) if RUNS.contains(&seconds) => {
                let extra = board.animation.take().map(|a| a.extra).unwrap_or_default();
                Some(Animation { seconds, extra })
            }
            _ => return err("`animation` has `seconds`, from 0.1 to 120, or is null."),
        };
    }
    for (key, field) in [
        ("x", &mut board.x),
        ("y", &mut board.y),
        ("width", &mut board.width),
        ("height", &mut board.height),
    ] {
        match args.get(key).map(Value::as_f64) {
            None => {}
            Some(Some(n)) if n.abs() <= 1e7 => *field = n,
            Some(_) => return err(format!("`{key}` must be a number of pixels.")),
        }
    }
    if !SIDE.contains(&board.width) || !SIDE.contains(&board.height) {
        return err("Each side of an artboard must be between 1 and 20,000 pixels.");
    }
    if let Some(of) = text("of") {
        board.of = Some(of).filter(|s| !s.is_empty());
    }
    if let Some(state) = text("state") {
        board.state = Some(state).filter(|s| !s.is_empty());
    }
    Ok(())
}

/// Set what an artboard is drawn from, when it is given.
fn set_cites(design: &Manifest, board: &mut Artboard, args: &Value) -> Result<(), ToolError> {
    if let Some(given) = args.get("cites").filter(|given| !given.is_null()) {
        board.cites = bring::cites(design, given)?;
    }
    Ok(())
}

fn check_of(design: &Manifest, board: &Artboard) -> Result<(), ToolError> {
    match &board.of {
        Some(of) if *of == board.id => err("An artboard cannot belong to itself."),
        Some(of) if design.artboard(of).is_none() => Err(no_artboard(design, of)),
        _ => Ok(()),
    }
}

impl DesignModule {
    pub(crate) async fn answer(
        &self,
        engine: &Arc<Engine>,
        name: &str,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        match name {
            "list_designs" if wants_everything(args) => Ok(everything(engine).await),
            "list_designs" => self.list().await,
            "search_designs" => self.search(engine, arg_str(args, "query")?).await,
            "get_selection" => self.selection(engine, args),
            "get_feedback" => self.feedback(engine, args).await,
            "await_requests" => {
                self.presence.rest(engine);
                let given = self.await_requests(engine, args).await;
                crate::claudes::asked(&self.state_dir);
                given
            }
            "add_asset" | "add_reference" => self.add_files(engine, name, args).await,
            "find_components" => self.find_components(args).await.map(ToolOutput::json),
            _ if kit_tools::is_one(name) => self.kit_answer(engine, name, args).await,
            _ => {
                let path = design_path(arg_str(args, "path")?)?;
                if name == "open_design" {
                    let opened = self.open_design(engine, &path, args).await?;
                    if let Some(live) = engine.docs.get(&doc_key(KIND, &path)) {
                        self.begin_work(&live, name, args);
                    }
                    return Ok(opened);
                }
                if self.is_board(engine, &path) {
                    return self.board_answer(engine, name, args).await;
                }
                let live = self.open(engine, &path).await?;
                if name == "look" {
                    return self.look(&path, &live, args).await;
                }
                let work = self.begin_work(&live, name, args);
                if name == "read_design" {
                    return self.read(&path, &live, args).await;
                }
                if name == "handoff" {
                    return Ok(ToolOutput::json(self.handoff(&path, &live, args).await?));
                }
                if name == "read_history" {
                    return Ok(ToolOutput::json(self.read_history(&path, &live, args).await?));
                }
                if name == "check" {
                    let artboard = arg_opt_str(args, "artboard");
                    let mut report = self.check_design(&path, &live, artboard).await?;
                    let mut out = json!({});
                    if report.findings.len() > MAX_FINDINGS {
                        out["more"] = json!(report.findings.len() - MAX_FINDINGS);
                        // The errors are what must not be cut.
                        report.findings.sort_by_key(|f| f.severity);
                        report.findings.truncate(MAX_FINDINGS);
                    }
                    let Value::Object(report) = json!(report) else { unreachable!() };
                    out.as_object_mut().unwrap().extend(report);
                    return Ok(ToolOutput::json(out));
                }
                if name == export::TOOL {
                    return Ok(ToolOutput::json(self.export(engine, &path, &live, args).await?));
                }
                let mut result = match name {
                    "add_artboard" => self.add(&path, &live, args)?,
                    "update_artboard" => self.update(&live, args)?,
                    "remove_artboard" => self.remove(&live, args)?,
                    "write_artboard" => self.write(&live, args)?,
                    "propose_edit" => self.edit(&live, args)?,
                    "set_props" => self.set_props(&live, args)?,
                    "add_tweak" => self.add_tweak(&live, args)?,
                    "make_variants" => self.make_variants(&path, &live, args)?,
                    "save_exploration" => {
                        self.save_exploration(&path, &live, arg_str(args, "name")?).await?
                    }
                    "bring_back" => self.bring_back(engine, &path, &live, args).await?,
                    "link" => self.link(&live, args)?,
                    "resolve_suggestion" => self.resolve_suggestion(&live, args)?,
                    "set_review_state" => self.set_review_state(&live, args)?,
                    "reply" => self.reply(&live, args)?,
                    "resolve" => self.resolve(&live, args)?,
                    returned::TOOL => self.import_comments(&live, args).await?,
                    _ => return err(format!("There is no tool named `{name}`.")),
                };
                if let Some((work, before)) = work {
                    self.presence.show(&live, &work.done(&before, &self.design(&live)?));
                }
                // On disk before the answer, so what Claude reads there next is what it wrote.
                engine.docs.flush(&live.key).await.map_err(|e| {
                    ToolError::new(format!("The change is on the canvas but not saved yet: {e:#}"))
                })?;
                if result["added"].is_array() {
                    let added = result["added"].as_array_mut().into_iter().flatten();
                    self.report(&path, &live, added.collect()).await?;
                } else if result["artboard"].is_string() {
                    self.report(&path, &live, vec![&mut result]).await?;
                }
                Ok(ToolOutput::json(result))
            }
        }
    }

    /// Show what a tool is about to do on the pages of the design. Gives that and the design as it is
    /// before it.
    pub(crate) fn begin_work(
        &self,
        live: &Arc<LiveDoc>,
        name: &str,
        args: &Value,
    ) -> Option<(Work, Design)> {
        let design = self.design(live).ok()?;
        let work = Work::of(name, args, &design)?;
        self.presence.show(live, &work);
        Some((work, design))
    }

    /// Compile artboards of a design, where that may take its time.
    async fn check(
        &self,
        path: &str,
        sources: BTreeMap<String, String>,
    ) -> Result<BTreeMap<String, Checked>, ToolError> {
        let (root, folder) = (self.root.clone(), self.root.join(path));
        let check = move |(id, source): (String, String)| {
            let checked = code::check(&root, &folder, &id, &source);
            (id, checked)
        };
        blocking(move || sources.into_iter().map(check).collect()).await
    }

    /// Hold the design to its kit, or one artboard of it.
    pub(crate) async fn check_design(
        &self,
        path: &str,
        live: &LiveDoc,
        artboard: Option<&str>,
    ) -> Result<check::Report, ToolError> {
        let design = self.design(live)?;
        if let Some(id) = artboard.filter(|id| design.manifest.artboard(id).is_none()) {
            return Err(no_artboard(&design.manifest, id));
        }
        let (module, path) = (self.clone(), path.to_string());
        let only = artboard.map(String::from);
        blocking(move || {
            let DesignModule { root, kits, drawings, .. } = &module;
            check::design(root, &path, kits, &design, drawings, only.as_deref())
        })
        .await
    }

    /// Say in each answer about an artboard, which has its id, what is wrong with its code now and
    /// where it does not follow the kit.
    pub(crate) async fn report(
        &self,
        path: &str,
        live: &LiveDoc,
        answers: Vec<&mut Value>,
    ) -> Result<(), ToolError> {
        let id = |answer: &Value| {
            let id = answer["artboard"].as_str().or(answer["id"].as_str());
            id.unwrap_or_default().to_string()
        };
        let design = self.design(live)?;
        let (shown, _) = suggest::with_own(&design);
        let source = |answer: &&mut Value| {
            let of = if answer["suggestion"].is_string() { &shown } else { &design };
            Some((id(answer), of.sources.get(&id(answer))?.clone()))
        };
        let sources: BTreeMap<_, _> = answers.iter().filter_map(source).collect();
        let checked = self.check(path, sources.clone()).await?;
        let kits = self.kits.clone();
        let (mut found, problem) = blocking(move || {
            let (kit, problem) = kits.rules(&design.manifest.kit);
            let find = |(id, source): (String, String)| {
                let mut found = check::artboard(&kit, shown.manifest.artboard(&id)?, &source);
                found.sort_by_key(|f| f.severity);
                found.truncate(MAX_FINDINGS_EACH);
                Some((id, found)).filter(|(_, found)| !found.is_empty())
            };
            (sources.into_iter().filter_map(find).collect::<BTreeMap<_, _>>(), problem)
        })
        .await?;
        for answer in answers {
            let Some(Checked { errors, warnings, .. }) = checked.get(&id(answer)) else { continue };
            let say =
                |list: &[Problem]| json!(list.iter().map(Problem::to_string).collect::<Vec<_>>());
            answer["errors"] = say(errors);
            if !warnings.is_empty() {
                answer["warnings"] = say(warnings);
            }
            if let Some(found) = found.remove(&id(answer)) {
                answer["findings"] = json!(found);
            }
            // Without it, no findings would read as a design that follows its kit.
            if let Some(problem) = &problem {
                answer["kit_problem"] = json!(problem);
            }
        }
        Ok(())
    }

    async fn list(&self) -> Result<ToolOutput, ToolError> {
        let root = self.root.clone();
        let designs = blocking(move || {
            let describe = |path: String| match read_folder(&root, &path) {
                Ok(d) => {
                    json!({ "path": path, "title": d.manifest.title, "artboards": d.manifest.artboards.len(), "review": d.review.state })
                }
                Err(e) => json!({ "path": path, "problem": format!("{e:#}") }),
            };
            let on_board = |path: String| match boards::read_board(&root, &path) {
                Ok(b) => json!({ "path": path, "title": b.head.title, "items": b.items.len() }),
                Err(e) => json!({ "path": path, "problem": format!("{e:#}") }),
            };
            let (boards, designs): (Vec<_>, Vec<_>) =
                find_all(&root).into_iter().partition(|path| boards::is_one(&root, path));
            let designs: Vec<Value> = designs.into_iter().map(describe).collect();
            (designs, boards.into_iter().map(on_board).collect::<Vec<_>>())
        });
        let (designs, boards) = designs.await?;
        Ok(ToolOutput::json(json!({ "designs": designs, "boards": boards })))
    }

    async fn search(&self, engine: &Arc<Engine>, query: &str) -> Result<ToolOutput, ToolError> {
        let query = query.trim().to_lowercase();
        if query.is_empty() {
            return err("Give the words to look for.");
        }
        // What was typed a moment ago counts too. One that cannot be saved is searched as saved.
        for key in engine.docs.keys() {
            let _ = engine.docs.flush(&key).await;
        }
        let root = self.root.clone();
        let mut found = blocking(move || {
            let mut found = Vec::new();
            for path in find_all(&root) {
                if boards::is_one(&root, &path) {
                    let Ok(board) = boards::read_board(&root, &path) else { continue };
                    boards::search(&path, &board, &query, &mut found);
                } else if let Ok(design) = read_folder(&root, &path) {
                    search_one(&path, &design, &query, &mut found);
                }
                if found.len() > MAX_FOUND {
                    break;
                }
            }
            found
        })
        .await?;
        let more = found.len() > MAX_FOUND;
        found.truncate(MAX_FOUND);
        Ok(ToolOutput::json(json!({ "found": found, "more": more })))
    }

    pub(crate) async fn open_design(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        if self.is_board(engine, path) {
            return err(format!(
                "`{path}` is a board. Open it with open_board, or give the design a folder of its own, such as `designs/approvals`."
            ));
        }
        let folder = self.root.join(path);
        if let Some(live) = engine.docs.get(&doc_key(KIND, path))
            && !folder.join(MANIFEST).exists()
            && !self.is_deleted(path)
        {
            // The file went while the design is open. The canvas still has it all, so put it back.
            let (store, path) = (self.store.clone(), path.to_string());
            blocking(move || store.save(&path, live.doc())).await??;
        }
        let created = !folder.join(MANIFEST).exists();
        if created {
            self.not_held(engine, path)?;
            if !inside(&self.root, &folder) {
                return err(format!(
                    "`{path}` leads outside the project. Choose a folder inside it, such as `designs/approvals`."
                ));
            }
            let mut design = Manifest::new(&boards::title_of(path, args));
            design.kit = self.kit_for_new(arg_opt_str(args, "kit")).await?;
            let bytes = design.to_file();
            let (gone, at) = (self.store.gone.clone(), path.to_string());
            blocking(move || {
                create(&folder.join(MANIFEST), &bytes).inspect(|()| gone.replaced(&at, KIND))
            })
            .await?
            .map_err(|e| ToolError::new(format!("Could not make a design there: {e}")))?;
        }
        let live = self.open(engine, path).await?;
        let mut out = self.outline(path, &live).await?;
        out["created"] = json!(created);
        out["link"] = json!(engine.link(&format!("doc={}", encode_query(&doc_key(KIND, path)))));
        Ok(ToolOutput::json(out))
    }

    async fn read(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        let Some(id) = arg_opt_str(args, "artboard") else {
            return Ok(ToolOutput::json(self.outline(path, live).await?));
        };
        let mut design = self.design(live)?;
        let mut suggestion = suggest::own(&design, id).map(|(id, _)| id.clone());
        // One that is only suggested can be read nowhere else.
        let suggested = args.get("suggested").and_then(Value::as_bool) == Some(true)
            || design.manifest.artboard(id).is_none();
        if let Some(open) = suggestion.as_ref().filter(|_| suggested) {
            let (shown, stale) = suggest::with_own(&design);
            if let Some(why) = stale.get(id) {
                return err(format!(
                    "Your suggestion `{open}` does not fit the artboard any more. {why} Read the artboard without `suggested`."
                ));
            }
            design = shown;
        } else if suggested {
            suggestion = None;
        }
        if design.manifest.artboard(id).is_none() {
            return Err(no_artboard(&design.manifest, id));
        }
        let Some(source) = design.sources.get(id) else {
            return err(format!(
                "`{path}/{}` is missing. Write it with write_artboard.",
                artboard_file(id)
            ));
        };
        let mut out = json!({
            "artboard": id,
            "version": self.saw(source),
            "source": source,
        });
        if let Some(open) = suggestion {
            out["suggestion"] = json!(open);
            out["note"] = json!(match suggested {
                true => "This is your open suggestion, which waits for the person.",
                false =>
                    "You have an open suggestion for this artboard. Read it with `suggested` to change it further.",
            });
        }
        if args.get("elements").and_then(Value::as_bool) == Some(true) {
            match code::elements(id, source) {
                Ok(elements) => out["elements"] = json!(elements),
                Err(problem) => out["problem"] = json!(problem),
            }
        }
        Ok(ToolOutput::json(out))
    }

    /// The design without its code.
    async fn outline(&self, path: &str, live: &LiveDoc) -> Result<Value, ToolError> {
        let design = self.design(live)?;
        let suggestions = suggest::outline(&design);
        let Design { manifest, sources, threads, review, .. } = design;
        let open = threads.values().filter(|t| t.status == Status::Open).count();
        let for_claude = threads.values().filter(|t| t.needs_claude()).count();
        let mut problems = manifest.problems();
        problems.extend(self.store.problems(path));
        let mut boards = Vec::new();
        for a in &manifest.artboards {
            let mut board = json!(a);
            if let Some(number) = manifest.variant_number(&a.id) {
                board["number"] = json!(number);
            }
            match sources.get(&a.id) {
                Some(source) => {
                    board["version"] = json!(text::version(source));
                    board["lines"] = json!(source.lines().count());
                }
                None => problems.push(format!("`{}` is missing.", artboard_file(&a.id))),
            }
            boards.push(board);
        }
        for (id, checked) in self.check(path, sources).await? {
            if let Some(first) = checked.errors.first() {
                problems.push(format!("`{}` does not compile. {first}", artboard_file(&id)));
            }
        }
        let (kits, id) = (self.kits.clone(), manifest.kit.clone());
        let ((kit, notes), starter) =
            blocking(move || (kits.for_design(&id), kits.starter.clone())).await?;
        problems.extend(notes);
        let (kit_folder, components_folder) = match kit {
            Ok(drawn) if drawn.borrows() => (Some(drawn.kit.dir), Some(drawn.parts.dir)),
            Ok(drawn) => (Some(drawn.kit.dir), None),
            Err(problem) => {
                problems.push(problem);
                (starter, None)
            }
        };
        let folder = self.root.join(path).join("artboards");
        let files = blocking(move || {
            let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
            let mut ids: Vec<String> = entries
                .filter_map(|e| Some(e.file_name().to_str()?.strip_suffix(".tsx")?.to_string()))
                .collect();
            ids.sort();
            ids
        });
        let (root, of) = (self.root.clone(), path.to_string());
        let saved = blocking(move || explorations::list(&root, &of)).await?;
        for id in files.await?.iter().filter(|id| manifest.artboard(id).is_none()) {
            problems.push(format!(
                "`artboards/{id}.tsx` is not on the canvas. Add it with add_artboard and the id `{id}`, or delete the file."
            ));
        }
        let (root, at, whole) = (self.root.clone(), path.to_string(), manifest.clone());
        let references = blocking(move || {
            let describe = |r| bring::describe(&root, &at, &whole, r);
            whole.references.iter().map(describe).collect::<Vec<_>>()
        });
        let references = references.await?;
        for gone in references.iter().filter(|r| !r["file"].as_str().is_some_and(is_file)) {
            problems.push(format!(
                "The file of the reference `{}` is missing, or not in its own folder.",
                gone["id"].as_str().unwrap_or_default()
            ));
        }
        let folder = self.root.join(path).join(Reference::FOLDER);
        let kept = blocking(move || {
            let entries = std::fs::read_dir(folder).into_iter().flatten().flatten();
            entries.filter_map(|e| e.file_name().into_string().ok()).collect::<Vec<_>>()
        });
        for id in kept.await?.iter().filter(|id| is_plain_id(id)) {
            if manifest.reference(id).is_none() {
                problems.push(format!(
                    "`references/{id}/` is not on the canvas. Add the file in it with add_reference, and delete the folder."
                ));
            }
        }
        let mut out = json!({
            "path": path,
            "title": manifest.title,
            "kit": manifest.kit,
            "kit_folder": kit_folder,
            "mode": manifest.mode,
            "artboards": boards,
            "flows": manifest.flows,
            "notes": manifest.notes,
            "references": references,
            "tweaks": manifest.tweaks,
            "comments": { "open": open, "for_you": for_claude },
            "suggestions": suggestions,
            "review": review::outline(&review),
            "explorations": saved,
            "problems": problems,
        });
        // The kit has only a look: the components, their catalog and examples are another's.
        if let Some(folder) = components_folder {
            out["kit_components_folder"] = json!(folder);
        }
        Ok(out)
    }

    /// Change the design in one transaction, so nothing the person does falls in between. Nothing
    /// is written when `work` fails.
    pub(crate) fn change<T>(
        &self,
        live: &LiveDoc,
        work: impl FnOnce(&mut Design) -> Result<T, ToolError>,
    ) -> Result<T, ToolError> {
        let mut turn = self.claudes.turn(live);
        let mut txn = live.doc().transact_mut_with(CLAUDE);
        let mut design = self.store.design(live.doc(), &txn)?;
        let before = design.clone();
        let out = work(&mut design)?;
        let content = design.manifest != before.manifest || design.sources != before.sources;
        let makes = Makes::of(content, design.suggestions != before.suggestions);
        turn.write(&mut txn, makes, |txn| live::change(txn, &before, &design));
        Ok(out)
    }

    pub(crate) fn add(&self, path: &str, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let Some(list) = args.get("artboards").and_then(Value::as_array).filter(|l| !l.is_empty())
        else {
            return err("`artboards` is a list of the artboards to add, each with a `name`.");
        };
        let folder = self.root.join(path);
        self.land(live, args, Changes::Adds, |design, _| {
            // Ids given further down the list are not made up for an artboard before them.
            let given: Vec<String> =
                list.iter().filter_map(|a| arg_opt_str(a, "id")).map(String::from).collect();
            // Nor are the ids of artboards that are only suggested so far.
            let suggested: Vec<String> =
                design.suggestions.values().map(|s| s.artboard.clone()).collect();
            let mut added = Vec::new();
            for args in list {
                let name = arg_str(args, "name")?;
                let id = match arg_opt_str(args, "id") {
                    Some(id) if !is_new_id(id) => {
                        return err(format!(
                            "The id `{id}` must be {NEW_ID_RULE}."
                        ));
                    }
                    Some(id) if design.manifest.artboard(id).is_some() => {
                        return err(format!(
                            "There is already an artboard `{id}`. Change it with write_artboard or update_artboard, or choose another id."
                        ));
                    }
                    Some(id) if suggested.iter().any(|s| s == id) => {
                        return err(format!(
                            "An artboard `{id}` is already suggested. Change that one with write_artboard, or choose another id."
                        ));
                    }
                    Some(id) => id.to_string(),
                    None => {
                        let mut taken = [&given[..], &suggested].concat();
                        // A file of that name that is not on the canvas is somebody's work.
                        loop {
                            let id = design.manifest.free_id(name, &taken);
                            if !folder.join(artboard_file(&id)).exists() {
                                break id;
                            }
                            taken.push(id);
                        }
                    }
                };
                let mut board = Artboard {
                    id: id.clone(),
                    name: name.into(),
                    kind: ArtboardKind::Screen,
                    x: 0.0,
                    y: 0.0,
                    width: SCREEN.0,
                    height: SCREEN.1,
                    of: None,
                    state: None,
                    mixes: Vec::new(),
                    fidelity: Fidelity::Full,
                    cites: vec![],
                    animation: None,
                    extra: Extra::new(),
                };
                // One that belongs to another has its size, unless told otherwise.
                if let Some(of) = arg_opt_str(args, "of").and_then(|of| design.manifest.artboard(of))
                {
                    (board.width, board.height) = (of.width, of.height);
                    board.fidelity = of.fidelity.clone();
                    board.animation = of.animation.clone();
                }
                if let Some(mixes) = args.get("mixes").and_then(Value::as_array) {
                    board.mixes = mixes.iter().filter_map(Value::as_str).map(String::from).collect();
                }
                set_fields(&mut board, args)?;
                set_cites(&design.manifest, &mut board, args)?;
                check_of(&design.manifest, &board)?;
                let free = design.manifest.free_place(
                    &board.kind,
                    board.of.as_deref(),
                    board.width,
                    board.height,
                );
                let said = (args.get("x").map(|_| board.x), args.get("y").map(|_| board.y));
                (board.x, board.y) =
                    design.manifest.free_with(said, free, board.width, board.height);
                // A file of that name that is not on the canvas yet is somebody's work.
                let there = read_source(&self.root, &folder.join(artboard_file(&id)))?;
                let given = arg_opt_str(args, "source").map(String::from);
                if given.is_some() && there.is_some() && given != there {
                    return err(format!(
                        "`{}` is already there with other code. Add the artboard without `source` to take that code on, or choose another id.",
                        artboard_file(&id)
                    ));
                }
                let mut answer = json!(board);
                if there.is_some() && given.is_none() {
                    answer["note"] = json!("This takes on the code that was already in the file. Read it before you write it.");
                }
                let source = match given.or(there) {
                    Some(source) => source,
                    None => empty_source(&id),
                };
                check_source(&source)?;
                answer["version"] = json!(match answer.get("note") {
                    Some(_) => text::version(&source),
                    None => self.saw(&source),
                });
                added.push(answer);
                design.manifest.artboards.push(board);
                design.sources.insert(id, source);
            }
            Ok(json!({ "added": added }))
        })
    }

    fn update(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let id = arg_str(args, "artboard")?;
        self.land(live, args, Changes::Fields(id), |design, _| {
            let Some(at) = design.manifest.artboards.iter().position(|a| a.id == id) else {
                return Err(no_artboard(&design.manifest, id));
            };
            let mut board = design.manifest.artboards[at].clone();
            set_fields(&mut board, args)?;
            set_cites(&design.manifest, &mut board, args)?;
            if args.get("of").is_some() {
                check_of(&design.manifest, &board)?;
            }
            design.manifest.artboards[at] = board.clone();
            Ok(json!({ "artboard": board }))
        })
    }

    fn remove(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let id = arg_str(args, "artboard")?;
        self.land(live, args, Changes::Code(id), |design, now| {
            if design.manifest.artboard(id).is_none() {
                return Err(no_artboard(&design.manifest, id));
            }
            let mut out = json!({ "removed": id });
            if let Some(source) = design.sources.get(id).filter(|_| now) {
                out["copy"] = json!(self.keep_copy(id, source)?);
            }
            out["flows_removed"] = json!(suggest::take_away(design, id));
            Ok(out)
        })
    }

    fn write(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let (id, source) = (arg_str(args, "artboard")?, arg_str(args, "source")?);
        check_source(source)?;
        let changes = Changes::Rewrite(id, arg_opt_str(args, "based_on"));
        self.land(live, args, changes, |design, _| {
            if design.manifest.artboard(id).is_none() {
                return Err(no_artboard(&design.manifest, id));
            }
            let now = &design.sources.get(id).cloned().unwrap_or_default();
            let blank = suggest::is_blank(id, now);
            let read_again = "Read it with read_design, then write it again.";
            let merged = match arg_opt_str(args, "based_on") {
                _ if blank || now == source => source.to_string(),
                None => {
                    return err(format!(
                        "`{id}` already has content, so `based_on` is needed. {read_again}"
                    ));
                }
                Some(version) => match self.seen(version) {
                    None => {
                        return err(format!(
                            "Version `{version}` of `{id}` is not one whose source you have read or written here. {read_again}"
                        ));
                    }
                    Some(base) => text::merge(&base, now, source).ok_or_else(|| {
                        ToolError::new(format!(
                            "The person changed the same lines of `{id}` since version `{version}`. {read_again}"
                        ))
                    })?,
                },
            };
            let (written, ids) = self.keep_ids(live, design, id, now, &merged);
            design.sources.insert(id.into(), written.clone());
            if let Some(at) = design.manifest.artboards.iter().position(|a| a.id == id) {
                let mut board = design.manifest.artboards[at].clone();
                set_cites(&design.manifest, &mut board, args)?;
                design.manifest.artboards[at] = board;
            }
            if merged == source {
                return Ok(with_ids(json!({ "artboard": id, "version": self.saw(&written) }), ids));
            }
            Ok(with_ids(json!({
                "artboard": id,
                "version": text::version(&written),
                "merged": "The person changed other lines meanwhile, and both changes are in. Read the source again before you write it again.",
            }), ids))
        })
    }

    fn edit(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let id = arg_str(args, "artboard")?;
        let (find, replace) = (arg_str(args, "find")?, arg_str(args, "replace")?);
        if find.is_empty() {
            return err("`find` is the code to replace, quoted exactly.");
        }
        self.land(live, args, Changes::Code(id), |design, _| {
            if design.manifest.artboard(id).is_none() {
                return Err(no_artboard(&design.manifest, id));
            }
            let now = &design.sources.get(id).cloned().unwrap_or_default();
            match now.matches(find).count() {
                1 => {}
                0 => {
                    return err(format!(
                        "That code is not in `{id}`. Read the artboard with read_design and quote it exactly."
                    ));
                }
                n => {
                    return err(format!(
                        "That code is in `{id}` {n} times. Quote more of what is around it, so it is found once."
                    ));
                }
            }
            let next = now.replacen(find, replace, 1);
            check_source(&next)?;
            let (next, ids) = self.keep_ids(live, design, id, now, &next);
            design.sources.insert(id.into(), next.clone());
            Ok(with_ids(self.changed(id, now, &next), ids))
        })
    }

    /// Keep the elements of an artboard that open comments and flows point at.
    pub(crate) fn keep_ids(
        &self,
        live: &LiveDoc,
        design: &Design,
        id: &str,
        from: &str,
        to: &str,
    ) -> (String, Ids) {
        let key = (live.key.clone(), id.to_string());
        // After code that could not be read, the elements are those of the code before it.
        let from = self.readable(live, id, from);
        let mut whole = self.whole.lock().unwrap();
        if !code::parses(id, to) {
            whole.insert(key, from);
            return (to.into(), Ids::default());
        }
        whole.remove(&key);
        drop(whole);
        put_back(design, id, &from, to)
    }

    /// What `keep_ids` would give, for a change that the page may still not make.
    pub(crate) fn would_keep_ids(
        &self,
        live: &LiveDoc,
        design: &Design,
        id: &str,
        from: &str,
        to: &str,
    ) -> (String, Ids) {
        put_back(design, id, &self.readable(live, id, from), to)
    }

    /// The code itself, or the last code before it that could be read.
    fn readable(&self, live: &LiveDoc, id: &str, from: &str) -> String {
        let whole = self.whole.lock().unwrap();
        let before = whole.get(&(live.key.clone(), id.to_string()));
        before.filter(|_| !code::parses(id, from)).map_or(from, |s| s.as_str()).to_string()
    }

    /// The answer to a change of part of an artboard. Claude knows all of the new source only when
    /// it knew all of the old one.
    pub(crate) fn changed(&self, id: &str, from: &str, to: &str) -> Value {
        if self.seen(&text::version(from)).is_some() {
            return json!({ "artboard": id, "version": self.saw(to) });
        }
        json!({
            "artboard": id,
            "version": text::version(to),
            "note": "The code around this edit has changed since you last read it. Read the source again before you use write_artboard.",
        })
    }

    fn set_props(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let (id, element) = (arg_str(args, "artboard")?, arg_str(args, "element")?);
        let object = |key: &str| match args.get(key) {
            None | Some(Value::Null) => Ok(serde_json::Map::new()),
            Some(Value::Object(map)) => Ok(map.clone()),
            Some(_) => err(format!("`{key}` is an object, with one entry for each change.")),
        };
        let (props, style) = (object("props")?, object("style")?);
        if props.contains_key("data-dc-id") {
            return err("An element's id stays as it is, because comments and flows point at it.");
        }
        let mut edits = Vec::new();
        if let Some(text) = arg_opt_str(args, "text") {
            edits.push(Edit::SetText { id: element.into(), text: text.into(), run: None });
        }
        for (name, value) in props {
            edits.push(Edit::SetProp { id: element.into(), name, value });
        }
        if !style.is_empty() {
            edits.push(Edit::SetStyle { id: element.into(), style });
        }
        if edits.is_empty() {
            return err("Give at least one of `text`, `props` and `style`.");
        }
        self.land(live, args, Changes::Code(id), |design, _| {
            if design.manifest.artboard(id).is_none() {
                return Err(no_artboard(&design.manifest, id));
            }
            let now = &design.sources.get(id).cloned().unwrap_or_default();
            let edited = code::edit(id, now, &edits).map_err(|why| {
                let message = why["message"].as_str().unwrap_or_default();
                ToolError::new(format!("Nothing changed. {message}"))
            })?;
            check_source(&edited.source)?;
            design.sources.insert(id.into(), edited.source.clone());
            let mut out = self.changed(id, now, &edited.source);
            out["element"] = json!(edited.ids.get(element));
            Ok(out)
        })
    }

    /// The newest selection any page shares, in one design or board or in all that are open.
    fn selection(&self, engine: &Arc<Engine>, args: &Value) -> Result<ToolOutput, ToolError> {
        let keys = match arg_opt_str(args, "path") {
            Some(path) => {
                let path = design_path(path)?;
                let kind = if self.is_board(engine, &path) { boards::KIND } else { KIND };
                vec![doc_key(kind, &path)]
            }
            None => engine.docs.keys(),
        };
        let newest = keys
            .iter()
            .filter_map(|key| {
                let (kind, path) = key.split_once(':')?;
                let live = engine.docs.get(key).filter(|_| !self.is_deleted(path))?;
                let states = live.awareness().iter();
                states
                    .filter_map(|(_, state)| {
                        let value: Value = serde_json::from_str(state.data.as_deref()?).ok()?;
                        let mut selection = value.get("selection")?.clone();
                        let references = selection.get("references").and_then(Value::as_array);
                        match kind {
                            KIND if references.is_some_and(|r| !r.is_empty()) => {}
                            KIND => drop(selection.get("artboard")?.as_str()?),
                            boards::KIND => drop(selection.get("items")?.as_array()?),
                            _ => return None,
                        }
                        selection["path"] = json!(path);
                        Some((selection["at"].as_u64().unwrap_or(0), selection))
                    })
                    .max_by_key(|(at, _)| *at)
            })
            .max_by_key(|(at, _)| *at);
        let mut selection = newest.map(|(_, selection)| selection);
        if let Some(selection) = &mut selection {
            match selection["artboard"].is_string() {
                true => self.place(engine, selection),
                false if selection["items"].is_array() => self.place_items(engine, selection),
                false => self.place_references(engine, selection),
            }
        }
        Ok(ToolOutput::json(json!({ "selection": selection })))
    }

    /// Say what each selected reference is, and where its files are.
    fn place_references(&self, engine: &Arc<Engine>, selection: &mut Value) {
        let path = selection["path"].as_str().unwrap_or_default().to_string();
        let live = engine.docs.get(&doc_key(KIND, &path));
        let Some(design) = live.and_then(|live| self.design(&live).ok()) else { return };
        let ids = selection["references"].as_array().cloned().unwrap_or_default();
        let picked = design.manifest.references.iter().filter(|r| ids.contains(&json!(r.id)));
        let picked = picked.map(|r| bring::describe(&self.root, &path, &design.manifest, r));
        selection["references"] = json!(picked.collect::<Vec<_>>());
    }

    /// Add where each selected element is in the code, as `code`. Nothing is added when the code
    /// does not compile right now.
    fn place(&self, engine: &Arc<Engine>, selection: &mut Value) {
        let [path, board] = ["path", "artboard"].map(|k| selection[k].as_str().unwrap_or_default());
        let Some(live) = engine.docs.get(&doc_key(KIND, path)) else { return };
        let Some(source) = live::source(&live.doc().transact(), board) else { return };
        let Ok(mut elements) = code::elements(board, &source) else { return };
        let ids = selection["elements"].as_array().cloned().unwrap_or_default();
        elements.retain(|e| ids.contains(&e["id"]));
        selection["code"] = json!(elements);
    }
}

fn is_file(path: &str) -> bool {
    Path::new(path).is_file()
}

/// Every place in a design that has `query`, which is in lowercase.
fn search_one(path: &str, design: &Design, query: &str, found: &mut Vec<Value>) {
    let has = |text: &str| text.to_lowercase().contains(query);
    let d = &design.manifest;
    if has(&d.title) || has(path) {
        found.push(json!({ "path": path, "title": d.title }));
    }
    for a in &d.artboards {
        if has(&a.name) || has(&a.id) {
            found.push(json!({ "path": path, "artboard": a.id, "name": a.name }));
        }
        let lines = design.sources.get(&a.id).map(|s| s.lines()).into_iter().flatten();
        for (n, line) in lines.enumerate().filter(|(_, line)| has(line)) {
            let line: String = line.trim().chars().take(160).collect();
            found.push(json!({ "path": path, "artboard": a.id, "line": n + 1, "code": line }));
        }
    }
    for r in d.references.iter().filter(|r| has(&r.name)) {
        found.push(json!({ "path": path, "reference": r.id, "name": r.name }));
    }
    for n in d.notes.iter().filter(|n| has(&n.text)) {
        found.push(json!({ "path": path, "note": n.id, "text": n.text }));
    }
}

/// Code in which the elements that open comments and flows point at have their ids back.
fn put_back(design: &Design, id: &str, from: &str, to: &str) -> (String, Ids) {
    let open = design.threads.values().filter(|t| t.status == Status::Open).map(|t| &t.anchor);
    let commented = open.filter(|a| a.artboard.as_deref() == Some(id)).flat_map(|a| &a.elements);
    let flows = design.manifest.flows.iter().filter(|f| f.from.artboard == id);
    let wanted = commented.chain(flows.filter_map(|f| f.from.element.as_ref()));
    let (source, kept, gone) = code::keep_ids(id, from, to, &wanted.cloned().collect());
    (source, (kept, gone))
}
