//! A design or a board that cannot be opened: what is wrong with it in plain words, and the request to
//! Claude to repair it. It has no live document, so the request is no comment: [`crate::posted`] keeps
//! it until the files can be read again, and get_feedback gives it to Claude.

use std::path::Path;
use std::sync::Arc;

use app_code::shown;
use canvas_engine::{Engine, Persist, ToolError, doc_key};
use design_model::{Board, Manifest, ReadError, artboard_file};
use serde_json::{Value, json};

use crate::boards::{self, FILE};
use crate::module::{DesignModule, KIND, design_path, holds_design};
use crate::posted::PostedRequest;
use crate::store::{MANIFEST, inside, read_folder, read_source};
use crate::tools::{blocking, err};

/// Why a design or a board cannot be opened.
#[derive(Clone, Debug)]
pub(crate) struct Broken {
    /// The file with the fault, in its folder.
    pub(crate) file: String,
    /// For the person, in plain words.
    pub(crate) why: String,
    /// For Claude: what the reader said.
    pub(crate) exact: String,
    /// Whether Claude can put it right. A newer version of the plugin does that otherwise.
    pub(crate) repair: bool,
}

/// Read `canvas.json` or `board.jsonl`, or say what is wrong with it.
pub(crate) fn read_main<T>(
    root: &Path,
    file: &Path,
    read: impl Fn(&[u8]) -> Result<T, ReadError>,
) -> Result<T, Broken> {
    let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let broken =
        |why: String, exact: String, repair| Broken { file: name.clone(), why, exact, repair };
    if !inside(root, file) {
        let why = format!("Its file {name} is a link that leads outside the project.");
        return Err(broken(why.clone(), why, false));
    }
    let bytes = std::fs::read(file)
        .map_err(|e| broken(format!("Its file {name} cannot be read."), e.to_string(), true))?;
    read(&bytes).map_err(|e| {
        let newer = matches!(e, ReadError::Newer { .. });
        let why = if newer {
            "It was made with a newer version of design-canvas. Update the plugin to open it."
                .into()
        } else if bytes.windows(8).any(|w| w == b"<<<<<<< ") {
            format!("Its file {name} still has both sides of a git merge in it.")
        } else {
            format!("Its file {name} is damaged.")
        };
        broken(why, format!("{name} {e}"), !newer)
    })
}

/// What is wrong with the design or the board at `path`, or nothing when it can be opened or is gone.
pub(crate) fn broken_at(root: &Path, path: &str) -> Option<Broken> {
    let folder = root.join(path);
    let (file, main, all) = if holds_design(root, path) {
        let source = |id: &str| read_source(root, &folder.join(artboard_file(id)));
        let manifest = read_main(root, &folder.join(MANIFEST), Manifest::read);
        let code = manifest.iter().flat_map(|m| &m.artboards).find_map(|a| {
            let e = source(&a.id).err()?;
            Some(beside(&artboard_file(&a.id), format!("{e:#}")))
        });
        if code.is_some() {
            return code;
        }
        (MANIFEST, manifest.err(), read_folder(root, path).err())
    } else if boards::is_one(root, path) {
        let main = read_main(root, &folder.join(FILE), Board::read).err();
        (FILE, main, boards::read_folder(root, path).err())
    } else {
        return None;
    };
    main.or_else(|| all.map(|e| beside(file, format!("{e:#}"))))
}

/// The main file is fine, and something it needs is not.
fn beside(file: &str, exact: String) -> Broken {
    let why = "One of the files that belong to it cannot be read.".into();
    Broken { file: file.into(), why, exact, repair: true }
}

impl DesignModule {
    /// Whether the page can open the design or the board at `path`, and if not, why, for the person.
    pub(crate) async fn standing(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        board: bool,
    ) -> Result<Value, ToolError> {
        // The page opens only what is there, by its plain path.
        let (root, at) = (self.root.clone(), path.to_string());
        let there = blocking(move || {
            let there = if board { boards::is_one(&root, &at) } else { holds_design(&root, &at) };
            there && design_path(&at).is_ok_and(|plain| plain == at)
        });
        if !there.await? {
            return Ok(json!({ "state": "missing" }));
        }
        let path = path.to_string();
        let opened = match board {
            true => self.board_doc(engine, &path).await,
            false => self.open(engine, &path).await,
        };
        let Err(e) = opened else { return Ok(json!({ "state": "open" })) };
        let (root, at) = (self.root.clone(), path.clone());
        let broken = blocking(move || broken_at(&root, &at)).await?;
        let broken = broken.unwrap_or_else(|| beside(if board { FILE } else { MANIFEST }, e.0));
        Ok(json!({
            "state": "broken",
            "why": broken.why,
            "repair": broken.repair,
            "asked": self.store.posted.repairs().iter().any(|r| r.path == path),
        }))
    }

    /// Write the changes to the open design or board at `path`, and say whether that worked. What went
    /// wrong is in `unsaved`.
    pub(crate) async fn written(&self, engine: &Arc<Engine>, path: &str, board: bool) -> bool {
        let key = doc_key(if board { boards::KIND } else { KIND }, path);
        match engine.docs.get(&key) {
            // One that was deleted says so to whoever changes it, and has nothing to be written.
            Some(live) if !live.is_gone() => engine.docs.flush(&key).await.is_ok(),
            _ => false,
        }
    }

    /// Why changes to the open design or board at `path` are not saved, for the person, or null when
    /// they are.
    pub(crate) async fn unsaved(&self, path: &str, board: bool) -> Result<Value, ToolError> {
        // One that was put right is no longer waited for.
        self.repairs(None).await?;
        let problem = if board { self.boards.unsaved(path) } else { self.store.unsaved(path) };
        let gone = self.store.gone.has_kind(path, if board { boards::KIND } else { KIND });
        if problem.is_none() || gone {
            return Ok(Value::Null);
        }
        let (root, at) = (self.root.clone(), path.to_string());
        let (broken, over) = blocking(move || {
            let main = root.join(&at).join(if board { FILE } else { MANIFEST });
            let damaged = match board {
                true => read_main(&root, &main, Board::read).err(),
                false => read_main(&root, &main, Manifest::read).err(),
            };
            if inside(&root, &main) && !main.exists() {
                let name = if board { FILE } else { MANIFEST };
                let why = format!("Its file {name} is gone. It may have been moved or deleted.");
                let exact = why.clone();
                return (Some(Broken { file: name.into(), why, exact, repair: false }), true);
            }
            let over = damaged.as_ref().is_some_and(|b| b.repair) && main.is_file();
            (damaged.or_else(|| broken_at(&root, &at)), over)
        })
        .await?;
        let asked = self.store.posted.repairs().iter().any(|r| r.path == path);
        Ok(match broken {
            Some(b) => {
                json!({ "why": b.why, "repair": b.repair, "asked": asked, "over": over })
            }
            // Such as a full disk, or a folder that nothing may be written to.
            None => json!({
                "why": "Its files cannot be written.",
                "repair": false, "asked": false, "over": false,
            }),
        })
    }

    /// Save what is open over a main file that cannot be read, and say where that file is kept.
    pub(crate) async fn save_over(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        board: bool,
    ) -> Result<Option<String>, ToolError> {
        let key = doc_key(if board { boards::KIND } else { KIND }, path);
        let Some(live) = engine.docs.get(&key) else { return err("That is not open.") };
        let (module, at) = (self.clone(), path.to_string());
        // All of it is written, not only what was changed since: the other files may be gone too.
        let kept = blocking(move || match board {
            true => {
                let kept = module.boards.save_over(&at, live.doc(), &module.store.removed)?;
                module.boards.save(&at, live.doc()).map(|_| kept)
            }
            false => {
                let kept = module.store.save_over(&at, live.doc())?;
                module.store.save(&at, live.doc()).map(|_| kept)
            }
        });
        let kept = kept.await?.map_err(|e| ToolError(format!("It was not saved: {e:#}.")))?;
        if let Err(e) = engine.docs.flush(&key).await {
            return err(format!("It was not saved: {e:#}."));
        }
        self.repairs(None).await?;
        Ok(kept.map(|kept| shown(&self.root, &kept)))
    }

    /// Ask Claude to repair the design or the board at `path`.
    pub(crate) async fn ask_to_repair(
        &self,
        engine: &Arc<Engine>,
        path: &str,
    ) -> Result<(), ToolError> {
        let path = self.there(path)?;
        let board = !holds_design(&self.root, &path);
        let key = doc_key(if board { boards::KIND } else { KIND }, &path);
        let (root, at) = (self.root.clone(), path.clone());
        let broken = blocking(move || broken_at(&root, &at)).await?;
        match broken {
            Some(broken) if broken.repair => {
                self.store.posted.ask_to_repair(&path, &broken.file);
                Ok(())
            }
            Some(broken) => err(broken.why),
            // Repaired a moment ago. The page opens it when it looks again.
            None if engine.docs.open(&key).await.is_ok() => Ok(()),
            None => err("The AI could not be asked to repair this. Ask for it in Claude Code."),
        }
    }

    /// The repairs that were asked for and are still needed, each with what is wrong now.
    pub(crate) async fn repairs(
        &self,
        path: Option<&str>,
    ) -> Result<Vec<(PostedRequest, Broken)>, ToolError> {
        let asked = self.store.posted.repairs();
        if asked.is_empty() {
            return Ok(vec![]);
        }
        let root = self.root.clone();
        let looked = move || {
            let look = |r: PostedRequest| {
                let broken = broken_at(&root, &r.path).filter(|b| b.repair);
                (r, broken)
            };
            asked.into_iter().map(look).collect::<Vec<_>>()
        };
        let mut left = Vec::new();
        for (request, broken) in blocking(looked).await? {
            match broken {
                Some(broken) if path.is_none_or(|p| p == request.path) => {
                    left.push((request, broken));
                }
                Some(_) => {}
                None => self.store.posted.repaired(&request),
            }
        }
        Ok(left)
    }
}

/// A repair as get_feedback gives it.
pub(crate) fn answer((request, broken): &(PostedRequest, Broken)) -> Value {
    json!({
        "path": request.path,
        "file": format!("{}/{}", request.path, broken.file),
        "problem": broken.exact,
    })
}
