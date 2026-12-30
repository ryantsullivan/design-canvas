//! Claude's tools for kits: which there are, which one is used, and whether one is sound.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use canvas_engine::docs::write_atomic;
use canvas_engine::kits::{KitCheck, KitSettings, KitSource, change_project_config, check_kit};
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{Engine, ToolError, ToolOutput, ToolSpec, doc_key, encode_query};
use design_model::Manifest;
use serde_json::{Map, Value, json};

use crate::kit::{Kits, STARTER};
use crate::live::Design;
use crate::make_kit;
use crate::module::{DesignModule, KIND, design_path, holds_design};
use crate::release::{
    Changes, Release, can_write_to, find_uses, next_version, record, write_plugin,
};
use crate::specimen;
use crate::store::{MANIFEST, inside};
use crate::suggest::take_away;
use crate::tools::{blocking, create, err, path_schema};

const NAMES: [&str; 6] =
    ["list_kits", "use_kit", "kit_check", "kit_from", "kit_specimen", "kit_export"];

pub fn is_one(name: &str) -> bool {
    NAMES.contains(&name)
}

pub fn specs() -> Vec<ToolSpec> {
    vec![
        ToolSpec::new(
            "list_kits",
            "List the kits a design here can be drawn with, which one is the project's default, and whether the project is locked to it.",
            json!({ "type": "object", "properties": {} }),
        )
        .read_only(),
        ToolSpec::new(
            "use_kit",
            "Draw a design with another kit. Without `path`, make the kit the project's default, which new designs start with.",
            json!({
                "type": "object",
                "properties": {
                    "kit": { "type": "string", "description": "The kit's id, from list_kits." },
                    "path": path_schema()
                },
                "required": ["kit"]
            }),
        ),
        ToolSpec::new(
            "kit_check",
            "Check a kit: that every file it names is there and sound, that its tokens are values CSS can take, and that its colours can be read on each other in both themes. Fix the errors before anyone uses the kit; the warnings are for you and the person to judge. For a kit that was exported before, it also says what would break for those who have it, and where this project uses tokens that are gone.",
            json!({
                "type": "object",
                "properties": {
                    "kit": { "type": "string", "description": "The kit's id, or its folder in the project, such as `kits/acme`." }
                },
                "required": ["kit"]
            }),
        )
        .read_only(),
        make_kit::spec(),
        ToolSpec::new(
            "kit_specimen",
            "Make a design that shows every token and component of a kit, so the person can judge it and comment on what is off. Call it again after the kit changes: its boards are made new in their places, and comments, notes and other artboards stay.",
            json!({
                "type": "object",
                "properties": {
                    "kit": { "type": "string", "description": "The kit's id, from list_kits." },
                    "path": { "type": "string", "description": "The design's folder. `designs/<kit>-specimen` unless given." },
                    "checks": { "type": "array", "items": { "type": "string" }, "description": "What the person should look at, a sentence each, such as the guesses from kit_from. They are notes above the boards, with what the checker warns of. Unless given, the notes that are there stay." }
                },
                "required": ["kit"]
            }),
        ),
        ToolSpec::new(
            "kit_export",
            "Export a kit that is made in this project as a plugin that others can install, with its version raised by what changed since the last export: a major step when something is gone or breaks, a minor one for something new or a new value, a patch for words. The answer lists the changes and, for each token that is gone, where the project uses it and what to use instead. Offer to change those places.",
            json!({
                "type": "object",
                "properties": {
                    "kit": { "type": "string", "description": "The kit's id, or its folder in the project." },
                    "to": { "type": "string", "description": "A folder in the project for the plugin. Unless given, one that git ignores." },
                    "preview": { "type": "boolean", "description": "Only say what the version would be, and why. Nothing is written." }
                },
                "required": ["kit"]
            }),
        ),
    ]
}

/// Refuse a change to kits in a project that is locked to one.
pub(crate) fn may_change_kits(settings: &KitSettings) -> Result<(), ToolError> {
    can_read(settings)?;
    match (&settings.kit, settings.locked) {
        (Some(kit), true) => err(format!(
            "This project is locked to the kit `{kit}`, so its kits are not changed here. Whoever looks after the project can take `locked` out of .canvas/config.json."
        )),
        _ => Ok(()),
    }
}

/// Refuse to choose a kit while the project's settings are broken: they may hold a lock.
fn can_read(settings: &KitSettings) -> Result<(), ToolError> {
    match settings.problems.is_empty() {
        true => Ok(()),
        false => err(format!("Fix this first: {}", settings.problems.join(" "))),
    }
}

/// The kit's own check, then the pairs of colours its rules name.
pub(crate) fn check_all(kits: &Kits, dir: &Path) -> (Option<Value>, KitCheck) {
    let (kit, mut check) = check_kit(dir);
    let Some(kit) = kit else { return (None, check) };
    let named = json!({
        "id": kit.id, "label": kit.label, "version": kit.version, "folder": kit.dir,
        "components": if kit.components.is_some() { "own" } else { STARTER },
    });
    let rules = |dir: &canvas_engine::kits::Kit| -> Option<Value> {
        let file = dir.file(dir.rules.as_deref()?)?;
        serde_json::from_slice(&std::fs::read(file).ok()?).ok()
    };
    // Designs are still drawn with a kit whose rules are wrong, but they are not held to them.
    if let Some(name) = &kit.rules {
        let read = rules(&kit).ok_or_else(|| vec!["It is not valid JSON.".to_string()]);
        if let Err(slips) = read.and_then(|json| design_check::Rules::read(&json)) {
            check.errors.extend(slips.into_iter().map(|slip| format!("{name}: {slip}")));
        }
    }
    match kits.drawn(kit) {
        Err(problem) if check.ok() => check.errors.push(problem),
        Err(_) => {}
        Ok(drawn) => {
            let rules = rules(&drawn.kit).or_else(|| rules(&drawn.parts)).unwrap_or_default();
            let pairs = rules["contrast"]["pairs"].as_array().into_iter().flatten();
            let pairs: Vec<(&str, &str, f64)> = pairs
                .filter_map(|p| Some((p[0].as_str()?, p[1].as_str()?, p[2].as_f64()?)))
                .collect();
            for failure in drawn.tokens().contrast_failures(pairs) {
                if !check.warnings.contains(&failure.message) {
                    check.warnings.push(failure.message);
                }
            }
        }
    }
    (Some(named), check)
}

impl DesignModule {
    /// The kit a new design starts with.
    pub(crate) async fn kit_for_new(&self, wanted: Option<&str>) -> Result<String, ToolError> {
        let (kits, wanted) = (self.kits.clone(), wanted.map(|kit| kit.trim().to_string()));
        blocking(move || {
            let settings = kits.all().settings;
            can_read(&settings)?;
            match settings.choose(wanted.as_deref().filter(|kit| !kit.is_empty())) {
                (_, Some(locked)) => err(format!("{locked} Leave `kit` out to use it.")),
                (kit, None) => Ok(kit.unwrap_or_else(|| STARTER.into())),
            }
        })
        .await?
    }

    pub(crate) async fn kit_answer(
        &self,
        engine: &Arc<Engine>,
        name: &str,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        let kits = self.kits.clone();
        let out = match name {
            "list_kits" => blocking(move || list(&kits)).await?,
            "use_kit" => self.use_kit(engine, args).await?,
            "kit_check" => {
                let (root, kit) = (self.root.clone(), arg_str(args, "kit")?.trim().to_string());
                blocking(move || {
                    let dir = kit_dir(&kits, &root, &kit)?;
                    let (named, check) = check_all(&kits, &dir);
                    let mut out = json!({
                        "kit": named, "ok": check.ok(),
                        "errors": check.errors, "warnings": check.warnings,
                    });
                    // What the next export would break, while it can still be put right.
                    if let Some(changes) = since_export(&root, &dir) {
                        out["breaking"] = json!(changes.breaking);
                        out["gone"] = json!(changes.gone);
                    }
                    Ok::<_, ToolError>(out)
                })
                .await??
            }
            "kit_from" => {
                let (root, args) = (self.root.clone(), args.clone());
                blocking(move || make_kit::kit_from(&kits, &root, &args)).await??
            }
            "kit_specimen" => self.kit_specimen(engine, args, false).await?,
            "kit_export" => {
                let (root, args) = (self.root.clone(), args.clone());
                let exports = self.state_dir.join("exports/kits");
                blocking(move || kit_export(&kits, &root, &exports, &args)).await??
            }
            _ => return err(format!("There is no tool named `{name}`.")),
        };
        Ok(ToolOutput::json(out))
    }

    async fn use_kit(&self, engine: &Arc<Engine>, args: &Value) -> Result<Value, ToolError> {
        let id = arg_str(args, "kit")?.trim().to_string();
        let (kits, wanted) = (self.kits.clone(), id.clone());
        let settings = blocking(move || {
            let found = kits.all();
            can_read(&found.settings)?;
            if let (_, Some(locked)) = found.settings.choose(Some(&wanted)) {
                return err(locked);
            }
            kits.find(&wanted).and_then(|kit| kits.drawn(kit)).map_err(|problem| {
                ToolError::new(format!("{problem} list_kits names the kits there are."))
            })?;
            Ok(found.settings)
        })
        .await??;
        let Some(path) = arg_opt_str(args, "path") else {
            may_change_kits(&settings)?;
            // The versions were those of the kit before.
            let mut changes = Map::from_iter([("kit".to_string(), json!(id))]);
            if settings.kit.as_ref() != Some(&id) {
                changes.insert("kitVersions".into(), Value::Null);
            }
            let root = self.root.clone();
            blocking(move || change_project_config(&root, changes))
                .await?
                .map_err(ToolError::new)?;
            return Ok(json!({ "default": id }));
        };
        let path = design_path(path)?;
        let live = self.open(engine, &path).await?;
        self.change(&live, |design| {
            if design.only_suggests() && design.manifest.kit != id {
                return err(
                    "This design takes every change as a suggestion, by its mode or because it is in review or approved, and its kit cannot be one. Ask the person to change it in the canvas, under Kit.",
                );
            }
            design.manifest.kit = id.clone();
            Ok(())
        })?;
        engine.docs.flush(&live.key).await.map_err(|e| {
            ToolError::new(format!("The change is on the canvas but not saved yet: {e:#}"))
        })?;
        Ok(json!({ "path": path, "kit": id }))
    }

    /// Draw the specimen of a kit, new or again. `person` says that a person asked for it on the
    /// page, and not Claude.
    pub(crate) async fn kit_specimen(
        &self,
        engine: &Arc<Engine>,
        args: &Value,
        person: bool,
    ) -> Result<Value, ToolError> {
        let id = self.kit_for_new(Some(arg_str(args, "kit")?)).await?;
        let path = match arg_opt_str(args, "path") {
            Some(path) => design_path(path)?,
            // Beside one that was deleted and is still open somewhere.
            None => (1..)
                .map(|n| match n {
                    1 => format!("designs/{id}-specimen"),
                    n => format!("designs/{id}-specimen-{n}"),
                })
                .find(|path| !self.is_held(engine, path))
                .expect("some number is free"),
        };
        let folder = self.root.join(&path);
        if !inside(&self.root, &folder) {
            return err(format!("`{path}` leads outside the project."));
        }
        let mut checks: Vec<String> = match args.get("checks") {
            // Those that are there stay, as the person left them, less what the checker had said.
            None | Some(Value::Null) if holds_design(&self.root, &path) => {
                let design = self.design(&*self.open(engine, &path).await?)?.manifest;
                let mark = design.extra.get(specimen::MARK);
                // One from before that was kept cannot say whose its notes are, so they are made new.
                let said = mark.and_then(|mark| mark["checker"].as_array()).cloned();
                let kept = said.is_some();
                let said = said.unwrap_or_default();
                let notes = design.notes.into_iter().filter(|n| kept && n.id.starts_with("check-"));
                notes.map(|note| note.text).filter(|text| !said.contains(&json!(text))).collect()
            }
            None | Some(Value::Null) => vec![],
            Some(Value::Array(list)) if list.iter().all(Value::is_string) => {
                list.iter().filter_map(Value::as_str).map(|text| text.trim().to_string()).collect()
            }
            Some(_) => return err("`checks` is a list of sentences."),
        };
        let (kits, wanted) = (self.kits.clone(), id.clone());
        let (label, made, checker) = blocking(move || {
            let drawn = kits.find(&wanted).and_then(|kit| kits.drawn(kit))?;
            let (_, check) = check_all(&kits, &drawn.kit.dir);
            let checker = [check.errors, check.warnings].concat();
            checks.retain(|check| !check.is_empty() && !checker.contains(check));
            checks.extend(checker.iter().cloned());
            Ok::<_, String>((drawn.kit.label.clone(), specimen::draw(&drawn, &checks)?, checker))
        })
        .await?
        .map_err(ToolError::new)?;

        if self.is_board(engine, &path) {
            return err(format!("`{path}` is a board. Give another `path`."));
        }
        let created = !holds_design(&self.root, &path);
        if created {
            self.not_held(engine, &path)?;
            let mut design = Manifest::new(&format!("{label} specimen"));
            design.kit = id.clone();
            design.extra.insert(specimen::MARK.into(), json!({ "kit": id, "artboards": {} }));
            let (folder, bytes) = (folder.clone(), design.to_file());
            let (gone, at) = (self.store.gone.clone(), path.to_string());
            blocking(move || {
                create(&folder.join(MANIFEST), &bytes).inspect(|()| gone.replaced(&at, KIND))
            })
            .await?
            .map_err(|e| ToolError::new(format!("Could not make a design there: {e}")))?;
        }
        let live = self.open(engine, &path).await?;
        let there = self.design(&live)?;
        if there.manifest.extra.get(specimen::MARK).is_none_or(|m| m["kit"] != id) {
            return err(format!(
                "The design at `{path}` is not the specimen of `{id}`. Give another `path`."
            ));
        }
        let settled = |design: &Design| !person && design.only_suggests();
        let refused = "This specimen takes every change as a suggestion, by its mode or because it is in review or approved, and drawing it again cannot be one. Ask the person to draw it again in the canvas, under Kit.";
        if settled(&there) {
            return err(refused);
        }
        // Pictures first, so that no board is shown without them.
        let (root, assets) = (self.root.clone(), made.assets);
        blocking(move || {
            for (name, bytes) in assets {
                let file = folder.join("assets").join(&name);
                if !inside(&root, &file) {
                    return err(format!("assets/{name} leads outside the project."));
                }
                write_atomic(&file, &bytes)
                    .map_err(|e| ToolError::new(format!("Could not write assets/{name}: {e}")))?;
            }
            Ok(())
        })
        .await??;
        let boards = self.change(&live, |design| {
            if settled(design) {
                return err(refused);
            }
            // Where each board this made before was put, by id.
            let old = design.manifest.extra[specimen::MARK]["artboards"].clone();
            let old: Map<String, Value> = old.as_object().cloned().unwrap_or_default();
            let mut places = Map::new();
            for (mut board, source) in made.boards {
                let there = design.manifest.artboard(&board.id).cloned();
                if there.is_some() && !old.contains_key(&board.id) {
                    // Somebody else's artboard has that id.
                    let known: Vec<String> = old.keys().cloned().collect();
                    let taken = format!("kit {}", board.id);
                    let again = taken.replace(' ', "-");
                    board.id = if old.contains_key(&again) {
                        again
                    } else {
                        design.manifest.free_id(&taken, &known)
                    };
                }
                let id = board.id.clone();
                places.insert(id.clone(), json!([board.x, board.y]));
                let source = match design.sources.get(&id) {
                    Some(now) => self.keep_ids(&live, design, &id, now, &source).0,
                    None => source,
                };
                design.sources.insert(id.clone(), source);
                match design.manifest.artboards.iter_mut().find(|there| there.id == id) {
                    Some(there) => {
                        (there.width, there.height) = (board.width, board.height);
                        // One that a person moved stays where they put it.
                        if old.get(&id) == Some(&json!([there.x, there.y])) {
                            (there.x, there.y) = (board.x, board.y);
                        }
                    }
                    None => design.manifest.artboards.push(board),
                }
            }
            // What this made before and does not make now, such as a component that is gone.
            for id in old.keys().filter(|id| !places.contains_key(*id)) {
                take_away(design, id);
            }
            design.manifest.kit = id.clone();
            design.manifest.notes.retain(|note| !note.id.starts_with("check-"));
            design.manifest.notes.extend(made.notes);
            let boards: Vec<String> = places.keys().cloned().collect();
            let mark = json!({ "kit": id, "artboards": places, "checker": checker });
            design.manifest.extra.insert(specimen::MARK.into(), mark);
            Ok(boards)
        })?;
        engine.docs.flush(&live.key).await.map_err(|e| {
            ToolError::new(format!("The change is on the canvas but not saved yet: {e:#}"))
        })?;
        Ok(json!({
            "path": path, "kit": id, "created": created, "artboards": boards,
            "link": engine.link(&format!("doc={}", encode_query(&doc_key(KIND, &path)))),
        }))
    }
}

/// What changed in a kit since its last export, with the places that use what is gone.
fn since_export(root: &Path, dir: &Path) -> Option<Changes> {
    let kit = check_kit(dir).0?;
    let mut changes = Release::of(&kit).ok()?.since(&Release::last(&kit).ok()??);
    find_uses(root, &kit, &mut changes.gone);
    Some(changes)
}

fn kit_export(kits: &Kits, root: &Path, exports: &Path, args: &Value) -> Result<Value, ToolError> {
    may_change_kits(&kits.all().settings)?;
    let given = arg_str(args, "kit")?.trim();
    let dir = kit_dir(kits, root, given)?;
    if !inside(root, &dir) || kits.starter.as_ref() == Some(&dir) {
        return err(format!(
            "The kit `{given}` is not made in this project, so it is exported where it is made."
        ));
    }
    let (_, check) = check_all(kits, &dir);
    if !check.ok() {
        return err(format!("Fix the kit before it is exported. {}", check.errors.join(" ")));
    }
    let kit = check_kit(&dir).0.ok_or_else(|| ToolError::new("There is no kit there."))?;
    let to = match arg_opt_str(args, "to") {
        Some(to) => root.join(design_path(to)?),
        None => exports.join(&kit.id),
    };
    if !inside(root, &to) || to.starts_with(&kit.dir) || kit.dir.starts_with(&to) {
        return err("`to` must be a folder in the project, outside the kit's own folder.");
    }
    if !can_write_to(&kit, &to) {
        return err("`to` holds something else. Give an empty folder, or leave `to` out.");
    }
    let mut now = Release::of(&kit).map_err(ToolError::new)?;
    let last = Release::last(&kit).map_err(ToolError::new)?;
    let changes = last.as_ref().map(|last| {
        let mut changes = now.since(last);
        find_uses(root, &kit, &mut changes.gone);
        (last.version.clone(), changes)
    });
    let mut out = json!({ "kit": kit.id, "warnings": check.warnings });
    if let Some((last, changes)) = changes {
        now.version = next_version(&last, &kit.version, changes.bump);
        out["last_version"] = json!(last);
        out["breaking"] = json!(changes.breaking);
        out["changes"] = json!(changes.other);
        out["gone"] = json!(changes.gone);
    }
    out["version"] = json!(now.version);
    if args["preview"] == true {
        return Ok(out);
    }
    write_plugin(&kit, &now.version, &to)
        .and_then(|()| record(&kit, &now))
        .map_err(ToolError::new)?;
    let name = format!("{}-kit", kit.id);
    out["folder"] = json!(to);
    out["install"] = json!([
        format!("/plugin marketplace add {}", to.display()),
        format!("/plugin install {name}@{name}"),
    ]);
    Ok(out)
}

fn list(kits: &Kits) -> Value {
    let found = kits.all();
    let settings = &found.settings;
    let default = settings.kit.as_deref().unwrap_or(STARTER);
    let list: Vec<Value> = found
        .kits
        .iter()
        .map(|kit| {
            let own = kits.starter.as_ref().is_some_and(|dir| *dir == kit.dir);
            let mut out = json!({
                "id": kit.id,
                "label": kit.label,
                "version": kit.version,
                "from": match kit.source {
                    _ if own => "this plugin",
                    KitSource::Plugin => "an installed plugin",
                    KitSource::Local => "a folder",
                },
                "folder": kit.dir,
                "default": kit.id == default,
            });
            if let Some(description) = &kit.description {
                out["description"] = json!(description);
            }
            let problem = kits.drawn(kit.clone()).err();
            if let Some(problem) = problem.or(settings.version_problem(&kit.id, &kit.version)) {
                out["problem"] = json!(problem);
            }
            out
        })
        .collect();
    let mut problems = settings.problems.clone();
    if !found.kits.iter().any(|kit| kit.id == default) {
        problems.push(format!("The project's kit `{default}` is not installed."));
    }
    problems.extend(
        found
            .problems
            .iter()
            .map(|p| format!("The kit in `{}` cannot be used. {}", p.name, p.errors.join(" "))),
    );
    json!({ "kits": list, "default": default, "locked": settings.locked, "problems": problems })
}

/// Where a kit is, by its id or by its folder in the project.
pub(crate) fn kit_dir(kits: &Kits, root: &Path, given: &str) -> Result<PathBuf, ToolError> {
    let problem = match kits.find(given) {
        Ok(kit) => return Ok(kit.dir),
        Err(problem) => problem,
    };
    let path = match design_path(given) {
        Ok(path) => root.join(path),
        Err(_) => return err(problem),
    };
    let there = [path.join("kit.json"), path.join("kit/kit.json")];
    match there.iter().any(|file| file.is_file() && inside(root, file)) {
        true => Ok(path),
        false => err(format!("{problem} There is no kit in a folder of that name either.")),
    }
}
