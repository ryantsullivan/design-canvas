//! What a person does with a whole design or board on the home page: rename it, make a copy of it,
//! delete it, and take that back. A deleted one is only moved aside, into `deleted/` of the plugin's own
//! folder, and nothing removes it from there.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use canvas_engine::docs::write_atomic;
use canvas_engine::{Engine, ToolError, doc_key};
use design_model::{Board, Manifest, Reference, Review, Suggestion, Thread};
use serde::{Deserialize, Serialize};

use crate::boards::{self, FILE};
use crate::explorations::{self, copy_files};
use crate::home::{folder_for, plain_title};
use crate::module::{DesignModule, KIND, design_path, holds_design};
use crate::store::{InFile, MANIFEST, inside};
use crate::tools::{blocking, err, find_all};

const FOLDER: &str = "deleted";
/// In the folder of a deleted one: what it was, and its files.
const ABOUT: &str = "about.json";
const FILES: &str = "files";

/// The files and folders of a design or a board. Whatever else is in its folder is the project's own,
/// and stays where it is.
pub(crate) const OF_A_DESIGN: [&str; 8] = [
    MANIFEST,
    Review::FILE,
    "artboards",
    "assets",
    Reference::FOLDER,
    Thread::FOLDER,
    Suggestion::FOLDER,
    explorations::FOLDER,
];
pub(crate) const OF_A_BOARD: [&str; 5] =
    [FILE, "assets", Reference::FOLDER, Thread::FOLDER, Suggestion::FOLDER];

fn is_part(kind: &str, name: &OsStr) -> bool {
    let parts: &[&str] = if kind == KIND { &OF_A_DESIGN } else { &OF_A_BOARD };
    name.to_str().is_some_and(|name| parts.contains(&name))
}

/// One that was deleted, as the home page lists it.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Deleted {
    #[serde(default)]
    pub id: String,
    pub path: String,
    pub kind: String,
    pub title: String,
    /// When, in milliseconds since 1970.
    pub at: u64,
    /// Whether something new was made in its place since.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub replaced: bool,
}

/// The folder of the deleted ones. A page may still have one of them open, also in another engine of
/// the project, and what is changed there must not bring half of it back.
#[derive(Debug)]
pub(crate) struct Gone {
    root: PathBuf,
    aside: PathBuf,
    /// The old places and kinds of those that were put back elsewhere. What is open there is still the old one.
    left: Mutex<HashSet<(String, String)>>,
    /// When the files at each path were last read.
    seen: Mutex<HashMap<String, u64>>,
}

impl Gone {
    pub(crate) fn new(root: &Path, state_dir: &Path) -> Self {
        Self {
            root: root.into(),
            aside: state_dir.join(FOLDER),
            left: Default::default(),
            seen: Default::default(),
        }
    }

    pub(crate) fn root(&self) -> &Path {
        &self.root
    }

    /// Whether a design or board at `path` was deleted, itself or with the design it is an
    /// exploration of, whatever is there now. `kind` asks for those of one kind.
    fn lists(&self, path: &str, kind: Option<&str>) -> bool {
        let is = |of: &str| kind.is_none_or(|kind| kind == of);
        let seen = self.seen.lock().unwrap().get(path).copied().unwrap_or(0);
        self.left.lock().unwrap().iter().any(|(at, of)| at == path && is(of))
            || all(&self.aside).iter().any(|gone| {
                let rest = path.strip_prefix(gone.path.as_str());
                rest.is_some_and(|rest| match rest {
                    "" => !gone.replaced && is(&gone.kind),
                    // One that was read since then is in the design that took its place.
                    rest => gone.kind == KIND && rest.starts_with('/') && seen <= gone.at,
                })
            })
    }

    /// Whether `path` is where a design or board was deleted, and neither is there again.
    pub(crate) fn has(&self, path: &str) -> bool {
        let folder = self.root.join(path);
        !folder.join(MANIFEST).exists() && !folder.join(FILE).exists() && self.lists(path, None)
    }

    /// The same for one kind: one of the other kind may be there now.
    pub(crate) fn has_kind(&self, path: &str, kind: &str) -> bool {
        let main = if kind == KIND { MANIFEST } else { FILE };
        !self.root.join(path).join(main).exists() && self.lists(path, Some(kind))
    }

    /// One of this kind is at `path`, so those that were deleted there have no say about it any more.
    pub(crate) fn replaced(&self, path: &str, kind: &str) {
        self.left.lock().unwrap().remove(&(path.into(), kind.into()));
        self.seen.lock().unwrap().insert(path.into(), now());
        for gone in all(&self.aside) {
            if gone.path == path && gone.kind == kind && !gone.replaced {
                let file = self.aside.join(&gone.id).join(ABOUT);
                let about = Deleted { replaced: true, ..gone };
                let _ = write_atomic(&file, &serde_json::to_vec_pretty(&about).unwrap());
            }
        }
    }
}

/// In milliseconds since 1970.
fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

/// Move the design or board at `path` aside, and say what it is called there.
fn move_aside(root: &Path, aside: &Path, path: &str, title: &str) -> Result<Deleted, ToolError> {
    let failed = |e: std::io::Error| ToolError::new(format!("Nothing was deleted: {e}."));
    let folder = root.join(path);
    if folder.is_symlink() || !inside(root, &folder) {
        return err("Nothing was deleted: its folder is a link that leads elsewhere.");
    }
    let is_design = folder.join(MANIFEST).is_file();
    let at = now();
    std::fs::create_dir_all(aside).map_err(failed)?;
    if let Some(own) = aside.parent() {
        let _ = canvas_engine::lock::ensure_gitignore(own);
    }
    let id = (0..)
        .map(|n| if n == 0 { at.to_string() } else { format!("{at}-{n}") })
        .find_map(|id| match std::fs::create_dir(aside.join(&id)) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => None,
            made => Some(made.map(|()| id)),
        })
        .expect("some number is free")
        .map_err(failed)?;
    let to = aside.join(&id);
    let kind = if is_design { KIND } else { boards::KIND };
    let (path, title) = (path.to_string(), title.to_string());
    let about = Deleted { id, path, kind: kind.into(), title, at, replaced: false };
    let moved = write_atomic(&to.join(ABOUT), &serde_json::to_vec_pretty(&about).unwrap())
        .and_then(|()| {
            let whole = std::fs::read_dir(&folder)?
                .all(|one| one.is_ok_and(|one| is_part(kind, &one.file_name())));
            match whole {
                true => move_one(&folder, &to.join(FILES)),
                false => move_some(&folder, &to.join(FILES), false, |name| is_part(kind, name)),
            }
        });
    if let Err(e) = moved {
        // Unless some of it is in there after all.
        let _ = std::fs::remove_dir(to.join(FILES));
        if !to.join(FILES).exists() {
            let _ = std::fs::remove_dir_all(&to);
        }
        return Err(failed(e));
    }
    Ok(about)
}

/// Move a file or a folder. Windows does not move a folder while something in it is open or watched,
/// such as an exploration that a page shows. Then what is in it moves, and the folder goes after that.
fn move_one(from: &Path, to: &Path) -> std::io::Result<()> {
    match std::fs::rename(from, to) {
        Err(e) if cfg!(windows) && from.is_dir() && e.kind() == ErrorKind::PermissionDenied => {
            if let Err(e) = move_some(from, to, false, |_| true) {
                let _ = std::fs::remove_dir(to);
                return Err(e);
            }
            let _ = std::fs::remove_dir(from);
            Ok(())
        }
        moved => moved,
    }
}

/// Move what is in one folder and `chosen` to another, all of it or nothing. `main_last` says when the
/// file goes that makes a folder a design or a board: it is never there without the rest.
fn move_some(
    from: &Path,
    to: &Path,
    main_last: bool,
    chosen: impl Fn(&OsStr) -> bool,
) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    let mut names: Vec<_> = std::fs::read_dir(from)?
        .map(|one| one.map(|one| one.file_name()))
        .collect::<std::io::Result<_>>()?;
    names.retain(|name| chosen(name));
    names.sort_by_key(|name| (name == MANIFEST || name == FILE) == main_last);
    let mut moved = Vec::new();
    for name in names {
        if let Err(e) = move_one(&from.join(&name), &to.join(&name)) {
            for name in moved {
                let _ = move_one(&to.join(&name), &from.join(&name));
            }
            return Err(e);
        }
        moved.push(name);
    }
    Ok(())
}

/// Whether what is in `from` can go into `to`, which is there, without touching what is in it.
fn has_room(from: &Path, to: &Path) -> bool {
    let free = |one: std::io::Result<std::fs::DirEntry>| {
        one.is_ok_and(|one| !to.join(one.file_name()).exists())
    };
    to.is_dir()
        && !to.join(MANIFEST).exists()
        && !to.join(FILE).exists()
        && std::fs::read_dir(from).is_ok_and(|mut all| all.all(free))
}

/// Move one back to where it was, or beside that when something else is there by now. Gives where.
fn move_back(gone: &Gone, id: &str) -> Result<String, ToolError> {
    let failed = |e: std::io::Error| ToolError::new(format!("It could not be put back: {e}."));
    let Gone { root, aside, left, .. } = gone;
    let Some(about) = read_one(aside, id) else {
        return err("It is not here any more. It may have been put back already.");
    };
    let from = aside.join(id).join(FILES);
    let to = root.join(&about.path);
    if !inside(root, &to) {
        return err("It could not be put back: its folder leads outside the project now.");
    }
    let path = if !to.exists() {
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent).map_err(failed)?;
        }
        move_one(&from, &to).map_err(failed)?;
        about.path
    } else if has_room(&from, &to) {
        move_some(&from, &to, true, |_| true).map_err(failed)?;
        about.path
    } else {
        let parent = about.path.rsplit_once('/').map_or("", |(parent, _)| parent);
        let path = folder_for(gone, parent, &about.title, &about.kind).map_err(failed)?;
        let to = root.join(&path);
        std::fs::remove_dir(&to).and_then(|()| move_one(&from, &to)).map_err(failed)?;
        left.lock().unwrap().insert((about.path, about.kind));
        path
    };
    let _ = std::fs::remove_file(aside.join(id).join(ABOUT));
    let _ = std::fs::remove_dir(&from);
    let _ = std::fs::remove_dir(aside.join(id));
    Ok(path)
}

fn read_one(aside: &Path, id: &str) -> Option<Deleted> {
    // An id is a time and a number, so it leads nowhere else.
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit() || c == '-') {
        return None;
    }
    let bytes = std::fs::read(aside.join(id).join(ABOUT)).ok()?;
    let about: Deleted = serde_json::from_slice(&bytes).ok()?;
    let there = aside.join(id).join(FILES).is_dir() && design_path(&about.path).is_ok();
    there.then(|| Deleted { id: id.into(), ..about })
}

fn all(aside: &Path) -> Vec<Deleted> {
    let entries = std::fs::read_dir(aside).into_iter().flatten().flatten();
    let mut found: Vec<Deleted> =
        entries.filter_map(|entry| read_one(aside, entry.file_name().to_str()?)).collect();
    found.sort_by(|a, b| (b.at, &b.id).cmp(&(a.at, &a.id)));
    found
}

/// What a copy is called: "Approvals copy", or with a number when there is one already.
fn name_of_copy(title: &str, taken: &HashSet<String>) -> String {
    let base = match title.rsplit_once(" copy") {
        Some((of, n)) if n.trim().chars().all(|c| c.is_ascii_digit()) && !of.is_empty() => of,
        _ => title,
    };
    let names = (1..).map(|n| match n {
        1 => format!("{base} copy"),
        n => format!("{base} copy {n}"),
    });
    names.into_iter().find(|name| !taken.contains(name)).expect("the numbers do not run out")
}

/// Make a copy of what a design or a board shows. What was said about it stays with it.
fn copy(gone: &Gone, path: &str) -> Result<(String, String), ToolError> {
    let root = gone.root();
    let failed = |e: std::io::Error| ToolError::new(format!("No copy was made: {e}."));
    let from = root.join(path);
    let is_design = holds_design(root, path);
    let file = if is_design { MANIFEST } else { FILE };
    let bytes = std::fs::read(from.join(file)).map_err(failed)?;
    let damaged = |_| ToolError::new(format!("No copy was made, because {file} cannot be read."));
    let taken: HashSet<String> = find_all(root).iter().filter_map(|p| title_of(root, p)).collect();
    let (title, bytes) = if is_design {
        let mut design = Manifest::read(&bytes).map_err(damaged)?;
        design.title = name_of_copy(&design.title, &taken);
        (design.title.clone(), design.to_file())
    } else {
        let mut board = Board::read(&bytes).map_err(damaged)?;
        board.head.title = name_of_copy(&board.head.title, &taken);
        (board.head.title.clone(), board.to_file())
    };
    let parent = path.rsplit_once('/').map_or("", |(parent, _)| parent);
    let made = folder_for(gone, parent, &title, if is_design { "design" } else { "board" })
        .map_err(failed)?;
    let to = root.join(&made);
    let write = || -> std::io::Result<()> {
        for name in ["artboards", "assets", Reference::FOLDER] {
            copy_files(&from.join(name), &to.join(name))?;
        }
        // Last, since it is what makes the folder a design or a board.
        write_atomic(&to.join(file), &bytes)
    };
    write().map_err(|e| {
        let _ = std::fs::remove_dir_all(&to);
        failed(e)
    })?;
    Ok((made, title))
}

fn title_of(root: &Path, path: &str) -> Option<String> {
    let folder = root.join(path);
    match std::fs::read(folder.join(MANIFEST)) {
        Ok(bytes) => Manifest::read(&bytes).ok().map(|d| d.title),
        Err(_) => Board::read(&std::fs::read(folder.join(FILE)).ok()?).ok().map(|b| b.head.title),
    }
}

impl DesignModule {
    /// Whether the design or the board at `path` was deleted, though a page may still have it open.
    pub(crate) fn is_deleted(&self, path: &str) -> bool {
        self.store.gone.has(path)
    }

    /// Whether the one that was deleted at `path`, or an exploration of it, is still open here.
    pub(crate) fn is_held(&self, engine: &Engine, path: &str) -> bool {
        let within = |key: &String| {
            let rest = key.split_once(':').and_then(|(_, at)| at.strip_prefix(path));
            rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        self.is_deleted(path) && engine.docs.keys().iter().any(within)
    }

    /// Refuse to make something new at `path` while the one deleted there is still open: a page would
    /// go on with the old one.
    pub(crate) fn not_held(&self, engine: &Engine, path: &str) -> Result<(), ToolError> {
        if self.is_held(engine, path) {
            return err(format!(
                "What was at `{path}` was deleted on the page of all designs and boards. Give the new one another `path`, or ask the person to put the old one back: it is under Deleted there."
            ));
        }
        Ok(())
    }

    /// The path of one that is there, whether or not it can be read.
    pub(crate) fn there(&self, path: &str) -> Result<String, ToolError> {
        let path = design_path(path)?;
        match holds_design(&self.root, &path) || boards::is_one(&self.root, &path) {
            true => Ok(path),
            false => err("It is not here any more. It may have been renamed, moved or deleted."),
        }
    }

    /// Save what was changed in it a moment ago, and in the explorations in it.
    async fn save_within(&self, engine: &Arc<Engine>, path: &str) {
        for key in engine.docs.keys() {
            let within = key.split_once(':').and_then(|(_, at)| at.strip_prefix(path));
            if within.is_some_and(|rest| rest.is_empty() || rest.starts_with('/')) {
                let _ = engine.docs.flush(&key).await;
            }
        }
    }

    /// Give it another title. The folder stays, so links and history do too.
    pub(crate) async fn rename_file(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        title: &str,
    ) -> Result<(), ToolError> {
        let path = self.there(path)?;
        let title = plain_title(title)?;
        let key = if holds_design(&self.root, &path) {
            let live = self.open(engine, &path).await?;
            self.change(&live, |design| {
                design.manifest.title = title;
                Ok(())
            })?;
            doc_key(KIND, &path)
        } else {
            let live = self.board_doc(engine, &path).await?;
            self.change_board(&live, |whole| {
                whole.board.head.title = title;
                Ok(())
            })?;
            doc_key(boards::KIND, &path)
        };
        engine
            .docs
            .flush(&key)
            .await
            .map_err(|e| ToolError::new(format!("The new title could not be saved yet: {e:#}.")))
    }

    /// Make a copy of it beside it, and give where that is and what it is called.
    pub(crate) async fn duplicate_file(
        &self,
        engine: &Arc<Engine>,
        path: &str,
    ) -> Result<(String, String), ToolError> {
        let path = self.there(path)?;
        self.save_within(engine, &path).await;
        let gone = self.store.gone.clone();
        blocking(move || copy(&gone, &path)).await?
    }

    pub(crate) async fn delete_file(
        &self,
        engine: &Arc<Engine>,
        path: &str,
    ) -> Result<Deleted, ToolError> {
        let path = self.there(path)?;
        self.save_within(engine, &path).await;
        let gone = self.store.gone.clone();
        let (designs, boards) = (self.store.clone(), self.boards.clone());
        let covers = self.covers.clone();
        blocking(move || {
            // No save is halfway while the files move.
            let _busy = (designs.busy.lock().unwrap(), boards.busy.lock().unwrap());
            let title = title_of(&gone.root, &path).unwrap_or_else(|| path.clone());
            let moved = move_aside(&gone.root, &gone.aside, &path, &title)?;
            covers.forget(&path);
            Ok(moved)
        })
        .await?
    }

    pub(crate) async fn deleted_files(&self) -> Result<Vec<Deleted>, ToolError> {
        let gone = self.store.gone.clone();
        blocking(move || all(&gone.aside)).await
    }

    pub(crate) async fn put_back(
        &self,
        engine: &Arc<Engine>,
        id: &str,
    ) -> Result<String, ToolError> {
        let (gone, id) = (self.store.gone.clone(), id.to_string());
        let (designs, boards) = (self.store.clone(), self.boards.clone());
        let (path, files) = blocking(move || {
            // No save comes in between while the files move.
            let _busy = (designs.busy.lock().unwrap(), boards.busy.lock().unwrap());
            let path = move_back(&gone, &id)?;
            let folder = gone.root.join(&path);
            // The folder too, so that it is watched again: Windows does not say that it went.
            let files = [folder.join(MANIFEST), folder.join(FILE), folder];
            Ok::<_, ToolError>((path, files))
        })
        .await??;
        // A page that still has it open goes on with it.
        engine.docs.handle_disk_changes(files.into()).await;
        self.save_within(engine, &path).await;
        Ok(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_of_a_copy_counts_on() {
        let taken = HashSet::from(["Plan copy".to_string(), "Plan copy 2".to_string()]);
        assert_eq!(name_of_copy("Plan", &HashSet::new()), "Plan copy");
        assert_eq!(name_of_copy("Plan", &taken), "Plan copy 3");
        assert_eq!(name_of_copy("Plan copy 2", &taken), "Plan copy 3");
        assert_eq!(name_of_copy("Copy", &taken), "Copy copy");
        assert_eq!(name_of_copy("Web copy review", &taken), "Web copy review copy");
    }

    #[test]
    fn what_is_deleted_counts_for_its_explorations_until_something_is_there_again() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("designs/a");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join(MANIFEST), "{}").unwrap();
        let gone = Gone::new(root.path(), &root.path().join(".state"));
        move_aside(root.path(), &gone.aside, "designs/a", "A").unwrap();
        assert!(gone.has("designs/a"));
        assert!(gone.has("designs/a/explorations/b"));
        assert!(!gone.has("designs/ab"));
        assert_eq!(folder_for(&gone, "designs", "a", "design").unwrap(), "designs/a-2");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join(MANIFEST), "{}").unwrap();
        assert!(!gone.has("designs/a"));
        // What is new there may be gone for a moment, as in a checkout, and was not deleted.
        gone.replaced("designs/a", boards::KIND);
        std::fs::remove_file(folder.join(MANIFEST)).unwrap();
        assert!(gone.has("designs/a"));
        assert!(!gone.has_kind("designs/a", boards::KIND));
        std::fs::write(folder.join(MANIFEST), "{}").unwrap();
        gone.replaced("designs/a", KIND);
        // An exploration of the old one is not the new one's.
        assert!(gone.has_kind("designs/a/explorations/b", KIND));
        std::thread::sleep(std::time::Duration::from_millis(5));
        gone.replaced("designs/a/explorations/b", KIND);
        assert!(!gone.has_kind("designs/a/explorations/b", KIND));
        std::fs::remove_file(folder.join(MANIFEST)).unwrap();
        assert!(!gone.has("designs/a"));
        assert_eq!(all(&gone.aside).len(), 1);
    }
}
