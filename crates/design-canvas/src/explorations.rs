//! Named explorations: a direction saved whole in `explorations/<id>/`, which is a design folder of
//! its own, so that the person and Claude can try something else and come back.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use app_code::shown;
use canvas_engine::docs::{LiveDoc, write_atomic};
use canvas_engine::tools::arg_opt_str;
use canvas_engine::{Engine, ToolError, ToolSpec, doc_key};
use design_model::{
    Artboard, Manifest, Reference, Side, artboard_file, free_name, is_plain_id, now_after,
};
use serde_json::{Value, json};

use crate::history::{Assets, with_plain_lines};
use crate::live::Design;
use crate::module::{DesignModule, KIND};
use crate::store::{MANIFEST, inside, read_folder};
use crate::suggest::{self, Changes, landing};
use crate::text::version;
use crate::tools::{blocking, err, no_artboard, path_schema};

pub(crate) const FOLDER: &str = "explorations";

/// When a direction was saved, in the `canvas.json` of its folder.
const SAVED_AT: &str = "savedAt";

pub fn specs() -> Vec<ToolSpec> {
    vec![
        ToolSpec::new(
            "save_exploration",
            "Save the whole design as it is now under a name, before you try something different (\"keep this and try another approach\"). The design on the canvas stays as it is, and you go on in it. read_design lists what is saved, and reads each as a design of its own.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "name": { "type": "string", "description": "What sets this direction apart, in a few words, such as `Calm list`." }
                },
                "required": ["path", "name"]
            }),
        ),
        ToolSpec::new(
            "bring_back",
            "Bring artboards back from a saved exploration or from a version in git, or return to all of an exploration when `artboards` is missing. Returning puts every artboard, note, flow and tweak back as it was saved, after the design as it is now is saved as an exploration too. Do that only when the person asks for it. `not_brought_back` says why an artboard could not come.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "exploration": { "type": "string", "description": "The exploration's id, from read_design." },
                    "version": { "type": "string", "description": "In place of `exploration`: a version's id, from read_history. It needs `artboards`." },
                    "artboards": { "type": "array", "minItems": 1, "items": { "type": "string" }, "description": "The ids of the artboards to bring back. One that is still on the canvas is replaced where it is." }
                },
                "required": ["path"]
            })),
        ),
    ]
}

/// The folder of an exploration of the design at `path`.
pub(crate) fn path_of(path: &str, id: &str) -> String {
    format!("{path}/{FOLDER}/{id}")
}

/// Whether the design at `path` is itself an exploration of another, and of which.
pub(crate) fn parent_of(root: &Path, path: &str) -> Option<String> {
    let (rest, _) = path.rsplit_once('/')?;
    let parent = rest.strip_suffix(FOLDER)?.strip_suffix('/')?;
    root.join(parent).join(MANIFEST).is_file().then(|| parent.to_string())
}

/// The saved directions of a design, the newest first, each as the page and Claude are told of it.
pub(crate) fn list(root: &Path, path: &str) -> Vec<Value> {
    let folder = root.join(path).join(FOLDER);
    let mut found = Vec::new();
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let Some(id) = entry.file_name().to_str().map(String::from) else { continue };
        let file = entry.path().join(MANIFEST);
        if !is_plain_id(&id) || !file.is_file() || !inside(root, &file) {
            continue;
        }
        let read = std::fs::read(&file).map_err(|e| e.to_string());
        let read = read.and_then(|bytes| Manifest::read(&bytes).map_err(|e| e.to_string()));
        found.push(match read {
            Ok(saved) => json!({
                "id": id, "name": saved.title, "path": path_of(path, &id),
                "saved_at": saved.extra.get(SAVED_AT).and_then(Value::as_str).unwrap_or_default(),
                "artboards": saved.artboards.len(),
            }),
            Err(why) => json!({
                "id": id, "name": id, "path": path_of(path, &id), "saved_at": "", "artboards": 0,
                "problem": format!("`{MANIFEST}` {why}"),
            }),
        });
    }
    let key = |v: &Value, k: &str| v[k].as_str().unwrap_or_default().to_string();
    found.sort_by_key(|v| (std::cmp::Reverse(key(v, "saved_at")), key(v, "name")));
    found
}

/// These designs and boards, each followed by its explorations: they too are designs that a person can
/// open and comment on.
pub(crate) fn with_saved(root: &Path, paths: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for path in paths {
        let saved = list(root, &path);
        out.push(path);
        out.extend(saved.iter().filter_map(|v| v["path"].as_str().map(String::from)));
    }
    out
}

/// What the names of files in `source` begin with, up to where code goes on with the name:
/// `assets/a.svg`, or `assets/face-` for one that is put together.
pub(crate) fn names_in(source: &str) -> Vec<&str> {
    let ends = |c: char| matches!(c, '\'' | '"' | '`' | '$' | '\\' | ')' | '\n');
    source
        .match_indices("assets/")
        .map(|(at, _)| &source[at..])
        .map(|rest| &rest[..rest.find(ends).unwrap_or(rest.len())])
        // A name can have a space in it, and in a list of pictures one stands after the name.
        .flat_map(|name| [name, name.split_whitespace().next().unwrap_or(name)])
        .collect()
}

/// Save a direction whole. It is put together out of sight, so nobody finds half of one.
fn save(root: &Path, path: &str, design: &Design, name: &str) -> Result<Value, ToolError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return err("Give the direction a name of up to 80 characters.");
    }
    if let Some(parent) = parent_of(root, path) {
        return err(format!(
            "This is itself a saved direction, of `{parent}`. Bring it back there first, and save from there."
        ));
    }
    let same = |v: &Value| v["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(name));
    if list(root, path).iter().any(same) {
        return err(format!(
            "There is already a saved direction named “{name}”. Choose another name."
        ));
    }
    let folder = root.join(path).join(FOLDER);
    if !inside(root, &folder) {
        return err(format!("The {FOLDER} folder leads outside the project."));
    }
    let id = free_name(name, "exploration", |id| !folder.join(id).exists());
    let making = folder.join(format!(".{id}-{}", std::process::id()));
    let write = || -> std::io::Result<()> {
        std::fs::create_dir_all(making.join("artboards"))?;
        // With what it is drawn from, so it opens by itself like any other design.
        for of_its_own in ["assets", Reference::FOLDER] {
            copy_files(&root.join(path).join(of_its_own), &making.join(of_its_own))?;
        }
        for (id, source) in &design.sources {
            write_atomic(&making.join(artboard_file(id)), source.as_bytes())?;
        }
        let mut manifest = design.manifest.clone();
        manifest.title = name.into();
        manifest.extra.insert(SAVED_AT.into(), json!(now_after(None)));
        write_atomic(&making.join(MANIFEST), &manifest.to_file())?;
        canvas_engine::os::replace(&making, &folder.join(&id))
    };
    if let Err(e) = write() {
        let _ = std::fs::remove_dir_all(&making);
        return err(format!("The direction could not be saved: {e}"));
    }
    Ok(json!({ "exploration": id, "name": name, "path": path_of(path, &id) }))
}

/// Every file in a folder and the folders in it, leaving out links and hidden files.
fn files_in(folder: &Path) -> Vec<PathBuf> {
    let (mut found, mut left) = (Vec::new(), vec![folder.to_path_buf()]);
    while let Some(next) = left.pop() {
        for entry in std::fs::read_dir(next).into_iter().flatten().flatten() {
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            match entry.file_type() {
                Ok(kind) if kind.is_dir() => left.push(entry.path()),
                Ok(kind) if kind.is_file() => found.push(entry.path()),
                _ => {}
            }
        }
    }
    found.sort();
    found
}

pub(crate) fn copy_files(from: &Path, to: &Path) -> std::io::Result<()> {
    // The folder itself may be a link that leads somewhere else.
    if std::fs::symlink_metadata(from).is_ok_and(|m| m.is_symlink()) {
        return Ok(());
    }
    for file in files_in(from) {
        copy_file(&file, &to.join(file.strip_prefix(from).expect("it is in there")))?;
    }
    Ok(())
}

fn copy_file(from: &Path, to: &Path) -> std::io::Result<()> {
    if let Some(folder) = to.parent() {
        std::fs::create_dir_all(folder)?;
    }
    std::fs::copy(from, to).map(drop)
}

/// The names of the files that an exploration has in `assets/`.
pub(crate) fn assets_of(root: &Path, saved: &Path) -> Vec<String> {
    if !inside(root, &saved.join("assets")) {
        return Vec::new();
    }
    files_in(&saved.join("assets")).iter().map(|file| shown(saved, file)).collect()
}

/// Those of `files` that `sources` may use, or all of them.
pub(crate) fn used(files: Vec<String>, sources: Option<&[&String]>) -> Vec<String> {
    let Some(sources) = sources else { return files };
    let names: Vec<&str> = sources.iter().flat_map(|source| names_in(source)).collect();
    files.into_iter().filter(|file| names.iter().any(|name| file.starts_with(name))).collect()
}

/// Bring the pictures and other files back that the design has no more. One that the design has
/// stays as it is there, and is named when it is another by now.
pub(crate) fn bring_files(
    root: &Path,
    path: &str,
    files: Vec<String>,
    read: impl Fn(&str) -> std::io::Result<Vec<u8>>,
) -> Result<Vec<String>, ToolError> {
    let design = root.join(path);
    let mut changed = Vec::new();
    if !inside(root, &design.join("assets")) {
        return Ok(changed);
    }
    for name in files {
        let there = design.join(&name);
        if !inside(root, &there) {
            continue;
        }
        let failed = |e| ToolError::new(format!("Could not bring `{name}` back: {e}"));
        if !there.exists() {
            read(&name).and_then(|bytes| write_atomic(&there, &bytes)).map_err(failed)?;
        } else {
            let same = match (std::fs::read(&there), read(&name)) {
                (Ok(now), Ok(then)) => with_plain_lines(&now) == with_plain_lines(&then),
                _ => false,
            };
            if !same {
                changed.push(name);
            }
        }
    }
    Ok(changed)
}

/// Whether two designs show the same, whatever they are called.
fn alike(a: &Design, b: &Design) -> bool {
    let shows = |d: &Design| {
        let Manifest { kit, artboards, flows, notes, tweaks, .. } = d.manifest.clone();
        (kit, artboards, flows, notes, tweaks)
    };
    a.sources == b.sources && shows(a) == shows(b)
}

fn is_empty(design: &Design) -> bool {
    design.manifest.artboards.is_empty() && design.manifest.notes.is_empty()
}

/// Save the design as it is, before another takes its place. Gives the exploration that has it,
/// which may be one from before, or nothing when there is nothing to keep.
fn keep(root: &Path, path: &str, design: &Design, going_to: &str) -> Result<Value, ToolError> {
    if is_empty(design) {
        return Ok(Value::Null);
    }
    let there = list(root, path);
    for one in &there {
        let of = one["path"].as_str().unwrap_or_default();
        if read_folder(root, of).is_ok_and(|saved| alike(&saved, design)) {
            return Ok(json!({ "exploration": one["id"], "name": one["name"], "path": of }));
        }
    }
    let going_to: String = going_to.chars().take(60).collect();
    let taken = |name: &str| {
        there.iter().any(|v| v["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(name)))
    };
    let base = format!("Before {going_to}");
    let name = std::iter::once(base.clone())
        .chain((2..).map(|n| format!("{base} {n}")))
        .find(|name| !taken(name))
        .expect("the numbers do not run out");
    save(root, path, design, &name)
}

/// An artboard as it is brought back into a design: where it is now, or else where it was, or
/// beside the others when something has taken that place.
fn placed(design: &Manifest, saved: &Artboard) -> Artboard {
    let mut board = saved.clone();
    if board.of.as_ref().is_some_and(|of| design.artboard(of).is_none()) {
        board.of = None;
    }
    match design.artboard(&saved.id) {
        Some(now) => (board.x, board.y) = (now.x, now.y),
        None if !design.is_free(board.x, board.y, board.width, board.height) => {
            (board.x, board.y) =
                design.free_place(&board.kind, board.of.as_deref(), board.width, board.height);
        }
        None => {}
    }
    board
}

/// Where artboards come back from.
#[derive(Clone, Copy)]
pub(crate) enum Past<'a> {
    Exploration(&'a str),
    /// A commit.
    Version(&'a str),
}

impl Past<'_> {
    pub(crate) fn of<'a>(
        exploration: Option<&'a str>,
        version: Option<&'a str>,
        some: bool,
    ) -> Result<Past<'a>, ToolError> {
        match (exploration, version) {
            (Some(id), None) => Ok(Past::Exploration(id)),
            (None, Some(id)) if some => Ok(Past::Version(id)),
            (None, Some(_)) => {
                err("A version comes back artboard by artboard. Name them in `artboards`.")
            }
            _ => err("Give either an `exploration` or a `version`."),
        }
    }

    /// What it is called in a sentence, and the folder its code belongs in when that is on disk.
    fn says(self, path: &str) -> (&'static str, Option<String>) {
        match self {
            Past::Exploration(id) => ("exploration", Some(path_of(path, id))),
            Past::Version(_) => ("version", None),
        }
    }
}

impl DesignModule {
    async fn saved_in(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        from: Past<'_>,
    ) -> Result<Design, ToolError> {
        match from {
            Past::Exploration(id) => self.exploration(engine, path, id).await,
            Past::Version(id) => self.version(path, id).await,
        }
    }

    /// The path and content of an exploration, with what was typed in it a moment ago.
    async fn exploration(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        id: &str,
    ) -> Result<Design, ToolError> {
        let of = path_of(path, id);
        let there = is_plain_id(id) && crate::module::holds_design(&self.root, &of);
        if !there {
            let (root, path) = (self.root.clone(), path.to_string());
            let names = blocking(move || list(&root, &path)).await?;
            let names: Vec<_> =
                names.iter().map(|v| format!("`{}`", v["id"].as_str().unwrap())).collect();
            return err(match names.is_empty() {
                true => {
                    "Nothing is saved for this design yet. save_exploration saves it as it is now."
                        .into()
                }
                false => format!("There is no exploration `{id}`. There is {}.", names.join(", ")),
            });
        }
        // Not open is no reason to open it, and one that cannot be saved is read as saved.
        let _ = engine.docs.flush(&doc_key(KIND, &of)).await;
        let root = self.root.clone();
        blocking(move || read_folder(&root, &of))
            .await?
            .map_err(|e| ToolError::new(format!("The exploration `{id}` cannot be read: {e:#}")))
    }

    pub(crate) async fn save_exploration(
        &self,
        path: &str,
        live: &LiveDoc,
        name: &str,
    ) -> Result<Value, ToolError> {
        let design = self.design(live)?;
        let waiting = design.suggestions.len();
        let (root, path, name) = (self.root.clone(), path.to_string(), name.to_string());
        let mut out = blocking(move || save(&root, &path, &design, &name)).await??;
        if waiting > 0 {
            out["note"] =
                json!("The open suggestions are not part of it. They still wait on the design.");
        }
        Ok(out)
    }

    /// What the page needs to show an exploration beside the design, or to bring it back.
    pub(crate) async fn exploration_for_page(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        id: &str,
    ) -> Result<Value, ToolError> {
        let Design { manifest, sources, .. } = self.exploration(engine, path, id).await?;
        let wholes: Vec<Side> = (manifest.artboards.iter())
            .filter_map(|a| Some(Side { board: a.clone(), source: sources.get(&a.id)?.clone() }))
            .collect();
        Ok(json!({
            "name": manifest.title, "kit": manifest.kit, "artboards": wholes,
            "flows": manifest.flows, "notes": manifest.notes, "tweaks": manifest.tweaks,
        }))
    }

    /// Get ready for the page to bring artboards back, or all of them: their files, and for all of
    /// them a copy of the design as it is.
    pub(crate) async fn make_way(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        live: &LiveDoc,
        from: Past<'_>,
        artboards: Option<Vec<String>>,
    ) -> Result<Value, ToolError> {
        let saved = self.saved_in(engine, path, from).await?;
        let mut coming = saved.manifest.artboards.iter().map(|a| &a.id);
        let wanted = |id: &String| artboards.as_ref().is_none_or(|list| list.contains(id));
        if let Some(lost) = coming.find(|id| wanted(id) && !saved.sources.contains_key(*id)) {
            let (what, folder) = from.says(path);
            let place = folder.map(|f| format!(" Its file belongs in `{f}/artboards/`."));
            return err(format!(
                "The code of `{lost}` is missing from the {what}, so it cannot come back.{}",
                place.unwrap_or_default()
            ));
        }
        let design = self.design(live)?;
        let sources: Vec<&String> =
            saved.sources.iter().filter(|(id, _)| wanted(id)).map(|(_, s)| s).collect();
        let (root, path) = (self.root.clone(), path.to_string());
        let id = match from {
            Past::Exploration(id) => id.to_string(),
            Past::Version(id) => {
                let Assets { files, changed: elsewhere, missing } =
                    self.version_assets(MANIFEST, &path, id, &sources).await?;
                let names = files.keys().cloned().collect();
                let read = move |name: &str| Ok(files[name].clone());
                let mut changed =
                    blocking(move || bring_files(&root, &path, names, read)).await??;
                changed.extend(elsewhere);
                return Ok(
                    json!({ "kept": null, "files_changed": changed, "files_missing": missing }),
                );
            }
        };
        blocking(move || {
            let kept = match &artboards {
                None => keep(&root, &path, &design, &saved.manifest.title)?,
                Some(_) => Value::Null,
            };
            let wanted = |id: &String| artboards.as_ref().is_none_or(|list| list.contains(id));
            let sources: Vec<_> =
                saved.sources.iter().filter(|(id, _)| wanted(id)).map(|(_, s)| s).collect();
            let sources = artboards.is_some().then_some(&sources[..]);
            let folder = root.join(path_of(&path, &id));
            let files = used(assets_of(&root, &folder), sources);
            let changed =
                bring_files(&root, &path, files, |name| std::fs::read(folder.join(name)))?;
            Ok(json!({ "kept": kept, "files_changed": changed }))
        })
        .await?
    }

    pub(crate) async fn bring_back(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let some = !matches!(args.get("artboards"), None | Some(Value::Null));
        let from = Past::of(arg_opt_str(args, "exploration"), arg_opt_str(args, "version"), some)?;
        let saved = self.saved_in(engine, path, from).await?;
        let list = match args.get("artboards") {
            None | Some(Value::Null) => None,
            Some(list) => {
                let ids: Option<Vec<String>> = list
                    .as_array()
                    .map(|l| l.iter().filter_map(|v| v.as_str().map(String::from)).collect());
                let Some(ids) = ids.filter(|ids| !ids.is_empty()) else {
                    return err(
                        "`artboards` is a list of ids. Leave it out to return to all of the exploration.",
                    );
                };
                if let Some(id) = ids.iter().find(|id| saved.manifest.artboard(id).is_none()) {
                    return Err(no_artboard(&saved.manifest, id));
                }
                Some(ids)
            }
        };
        if list.is_none() {
            let suggests = self.design(live)?.only_suggests();
            if suggests || arg_opt_str(args, "mode") == Some("suggest") {
                return err(
                    "Returning to all of an exploration cannot wait as a suggestion. Bring back the artboards in `artboards`, or ask the person to return to it from Explorations in the canvas.",
                );
            }
        }
        let mut out = match from {
            Past::Exploration(id) => json!({ "exploration": id }),
            Past::Version(id) => json!({ "version": id }),
        };
        let mut ready = self.make_way(engine, path, live, from, list.clone()).await?;
        match list {
            None => {
                let mut tries = 1;
                let ids = loop {
                    let kept = ready["kept"]["path"].as_str().map(String::from);
                    let root = self.root.clone();
                    let kept =
                        blocking(move || kept.and_then(|p| read_folder(&root, &p).ok())).await?;
                    if let Some(ids) = self.return_to(live, &saved, kept.as_ref())? {
                        break ids;
                    }
                    if tries == 4 {
                        return err(
                            "Nothing changed, because the person is working in the design. Try again in a moment.",
                        );
                    }
                    tries += 1;
                    ready = self.make_way(engine, path, live, from, None).await?;
                };
                out["artboards"] = json!(ids);
                out["before"] = ready["kept"].clone();
            }
            Some(mut ids) => {
                // What others belong to comes first, so they still belong to it.
                let of = |id: &String| saved.manifest.artboard(id).is_some_and(|a| a.of.is_some());
                ids.sort_by_key(of);
                ids.dedup();
                let (mut added, mut left) = (Vec::new(), Vec::new());
                for id in &ids {
                    match self.bring_one(live, args, &saved, id) {
                        Ok(one) => added.push(one),
                        Err(e) => left.push((id, e.0)),
                    }
                }
                if added.is_empty() {
                    return err(left.into_iter().map(|(_, why)| why).collect::<Vec<_>>().join(" "));
                }
                // As in add_artboard, so each is told what is wrong with it.
                out["added"] = json!(added);
                if !left.is_empty() {
                    let left = left.iter().map(|(id, why)| json!({ "id": id, "why": why }));
                    out["not_brought_back"] = left.collect();
                }
            }
        }
        if ready["files_changed"].as_array().is_some_and(|l| !l.is_empty()) {
            out["files_changed"] = ready["files_changed"].clone();
            out["note"] = json!(
                "These files have changed since then. The artboards show them as they are now."
            );
        }
        if ready["files_missing"].as_array().is_some_and(|l| !l.is_empty()) {
            out["files_missing"] = ready["files_missing"].clone();
        }
        Ok(out)
    }

    /// Put a saved direction in place of the design, unless the design is no longer what was `kept`
    /// of it: then something was changed meanwhile that would be lost. Gives the artboards' ids.
    fn return_to(
        &self,
        live: &LiveDoc,
        saved: &Design,
        kept: Option<&Design>,
    ) -> Result<Option<Vec<String>>, ToolError> {
        self.change(live, |design| {
            let safe = kept.map_or_else(|| is_empty(design), |kept| alike(kept, design));
            if !safe {
                return Ok(None);
            }
            let now = design.clone();
            let from = saved.manifest.clone();
            let manifest = &mut design.manifest;
            manifest.kit = from.kit;
            manifest.artboards = from.artboards;
            manifest.flows = from.flows;
            manifest.notes = from.notes;
            manifest.tweaks = from.tweaks;
            design.sources = saved.sources.clone();
            for (id, source) in &mut design.sources {
                if let Some(before) = now.sources.get(id) {
                    *source = self.keep_ids(live, &now, id, before, source).0;
                }
            }
            Ok(Some(design.manifest.artboards.iter().map(|a| a.id.clone()).collect()))
        })
    }

    fn bring_one(
        &self,
        live: &LiveDoc,
        args: &Value,
        saved: &Design,
        id: &str,
    ) -> Result<Value, ToolError> {
        let now = self.design(live)?;
        let there = now.manifest.artboard(id).is_some() || suggest::own(&now, id).is_some();
        let changes = if there { Changes::Rewrite(id, None) } else { Changes::Adds };
        self.land(live, args, changes, |design, direct| {
            let source = saved.sources.get(id).cloned().unwrap_or_default();
            let board = placed(&design.manifest, saved.manifest.artboard(id).expect("checked"));
            let source = match design.sources.get(id) {
                Some(now) if direct => self.keep_ids(live, design, id, now, &source).0,
                _ => source,
            };
            let name = board.name.clone();
            match design.manifest.artboards.iter_mut().find(|a| a.id == id) {
                Some(now) => *now = board,
                None => design.manifest.artboards.push(board),
            }
            design.sources.insert(id.into(), source.clone());
            // A suggestion has no tweak values, so these are only brought back at once.
            if direct {
                match saved.manifest.tweaks.get(id) {
                    Some(tweaks) => design.manifest.tweaks.insert(id.into(), tweaks.clone()),
                    None => design.manifest.tweaks.remove(id),
                };
            }
            Ok(json!({ "id": id, "name": name, "version": version(&source) }))
        })
    }
}
