//! A board folder on disk, read into and written from its live document. As for a design, the folder
//! is the source, and a file is written only when what it holds changed.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use canvas_engine::docs::{ORIGIN_DISK, write_atomic};
use canvas_engine::yrs::{Doc, ReadTxn, Transact};
use canvas_engine::{Persist, doc_key};
use design_model::Board;

use super::live::{self, Whiteboard};
use crate::boards::KIND;
use crate::claudes::Claudes;
use crate::files::Gone;
use crate::posted::Posted;
use crate::store::{
    BESIDE, Raced, Save, check_folders, id_of, inside, make_folders, read_known, replace_damaged,
};

/// The file that makes a folder a board.
pub const FILE: &str = "board.jsonl";

pub struct BoardStore {
    root: PathBuf,
    /// For each live document, by its client id, what it and the folder last agreed on, as in
    /// [`crate::store::DesignStore`].
    base: Mutex<HashMap<u64, Whiteboard>>,
    /// Why `board.jsonl` of an open board cannot be read or written now, where it cannot.
    problems: Mutex<HashMap<String, String>>,
    /// The files beside it that could not be read, as sentences.
    unread: Mutex<HashMap<String, Vec<String>>>,
    /// Held across a whole save or merge, so the two never interleave.
    pub(crate) busy: Mutex<()>,
    /// What was deleted, which is not saved again.
    gone: Arc<Gone>,
    claudes: Claudes,
    posted: Arc<Posted>,
}

impl BoardStore {
    pub(crate) fn new(
        root: PathBuf,
        posted: Arc<Posted>,
        gone: Arc<Gone>,
        claudes: Claudes,
    ) -> Self {
        Self {
            root,
            base: Default::default(),
            problems: Default::default(),
            unread: Default::default(),
            busy: Default::default(),
            gone,
            claudes,
            posted,
        }
    }

    /// Why an open board is not in step with its files, when it is not.
    pub fn problems(&self, path: &str) -> Vec<String> {
        let problem = self.problems.lock().unwrap().get(path).cloned();
        let unread = self.unread.lock().unwrap().get(path).cloned();
        problem.into_iter().chain(unread.into_iter().flatten()).collect()
    }

    /// Why the last save of it did not go through, when it did not.
    pub(crate) fn unsaved(&self, path: &str) -> Option<String> {
        self.problems.lock().unwrap().get(path).cloned()
    }

    /// The whole board as `doc` has it, read in a transaction of that document.
    pub fn board(&self, doc: &Doc, txn: &impl ReadTxn) -> anyhow::Result<Whiteboard> {
        live::read(txn, self.base(doc).as_ref().map(|base| &base.board.head))
    }

    fn base(&self, doc: &Doc) -> Option<Whiteboard> {
        self.base.lock().unwrap().get(&id_of(doc)).cloned()
    }

    fn set_base(&self, doc: &Doc, board: Whiteboard) {
        self.base.lock().unwrap().insert(id_of(doc), board);
    }

    fn note<T>(&self, path: &str, result: anyhow::Result<T>) -> anyhow::Result<T> {
        let mut problems = self.problems.lock().unwrap();
        match &result {
            Ok(_) => problems.remove(path),
            Err(e) => problems.insert(path.into(), format!("{e:#}")),
        };
        result
    }

    /// The folder now, given the board in its `board.jsonl`. What was known stands in for a file
    /// that cannot be read.
    fn folder(&self, path: &str, board: Board, known: Option<&Whiteboard>) -> Whiteboard {
        let known = known.map(|known| (&known.threads, &known.suggestions));
        let (threads, suggestions, unread) = read_known(&self.root, path, known);
        self.unread.lock().unwrap().insert(path.into(), unread);
        Whiteboard { board, threads, suggestions }
    }

    /// Write what differs from the files, and note the requests to Claude that this saved. A file
    /// that changed since it was last read is left alone, and [`Raced`] comes before other errors.
    fn write(&self, path: &str, doc: &Doc, written: &mut Vec<PathBuf>) -> anyhow::Result<()> {
        let folder = self.root.join(path);
        if self.gone.has_kind(path, KIND) {
            anyhow::bail!("changes to the board are not saved, because it was deleted");
        }
        check_folders(&self.root, &folder, &BESIDE)?;
        let now = self.board(doc, &doc.transact())?;
        let mut base = self.base(doc).unwrap_or_else(|| Whiteboard::bare(now.board.clone()));
        let before = base.threads.clone();
        let (mut raced, mut problem) = (None, None);
        let mut save = Save { folder: &folder, written, raced: &mut raced, problem: &mut problem };
        save.beside(&now.threads, &mut base.threads);
        save.beside(&now.suggestions, &mut base.suggestions);
        match self.write_board(&folder, &now.board, &base.board) {
            Ok(file) => {
                written.extend(file);
                base.board = now.board;
            }
            Err(e) if e.is::<Raced>() || problem.is_none() => problem = Some(e),
            Err(_) => {}
        }
        self.posted.saved(path, &before, &base.threads);
        self.set_base(doc, base);
        raced.map(Into::into).or(problem).map_or(Ok(()), Err)
    }

    /// Write `board.jsonl` when it differs, and give its path then.
    fn write_board(
        &self,
        folder: &Path,
        now: &Board,
        base: &Board,
    ) -> anyhow::Result<Option<PathBuf>> {
        let file = folder.join(FILE);
        if !inside(&self.root, &file) {
            anyhow::bail!("{FILE} leads outside the project");
        }
        match std::fs::read(&file) {
            Ok(bytes) => match Board::read(&bytes) {
                Ok(there) if there == *now => return Ok(None),
                Ok(there) if there != *base => return Err(Raced(FILE.into()).into()),
                Ok(_) => {}
                // Someone is in the middle of something there, or a newer version wrote it.
                Err(e) => {
                    anyhow::bail!("changes to the board are not saved, because {FILE} {e}")
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.into()),
        }
        write_atomic(&file, &now.to_file())?;
        Ok(Some(file))
    }

    /// As for a design: `board.jsonl` as it could last be read, in place of one that cannot be.
    pub(crate) fn save_over(
        &self,
        path: &str,
        doc: &Doc,
        removed: &Path,
    ) -> anyhow::Result<Option<PathBuf>> {
        let _busy = self.busy.lock().unwrap();
        let Some(base) = self.base(doc) else { anyhow::bail!("{path} is not open") };
        let good = base.board.to_file();
        let kept = replace_damaged(&self.root, removed, path, FILE, &good, Board::read)?;
        self.problems.lock().unwrap().remove(path);
        Ok(kept)
    }

    fn merge(&self, path: &str, doc: &Doc) -> anyhow::Result<()> {
        // Its files are only away, and what they say comes with them when they are back.
        if self.gone.has_kind(path, KIND) {
            anyhow::bail!("the board was deleted");
        }
        let Some(base) = self.base(doc) else { anyhow::bail!("{path} was not loaded") };
        // The comments are merged also when `board.jsonl` cannot be read.
        let (board, problem) = match read_board(&self.root, path) {
            Ok(board) => (board, None),
            Err(e) => (base.board.clone(), Some(e)),
        };
        let disk = self.folder(path, board, Some(&base));
        live::merge(&mut doc.transact_mut_with(ORIGIN_DISK), &base, &disk);
        self.posted.saved(path, &disk.threads, &disk.threads);
        self.set_base(doc, disk);
        problem.map_or(Ok(()), Err)
    }
}

/// Read `board.jsonl` of the board at `path`.
pub fn read_board(root: &Path, path: &str) -> anyhow::Result<Board> {
    let file = root.join(path).join(FILE);
    if !inside(root, &file) {
        anyhow::bail!("{FILE} leads outside the project");
    }
    let bytes =
        std::fs::read(&file).map_err(|e| anyhow::anyhow!("there is no board at {path} ({e})"))?;
    Board::read(&bytes).map_err(|e| anyhow::anyhow!("{FILE} {e}"))
}

/// Read a board folder in the project at `root`, and say which files beside it cannot be read. This
/// needs no engine.
pub fn read_folder(root: &Path, path: &str) -> anyhow::Result<(Whiteboard, Vec<String>)> {
    let board = read_board(root, path)?;
    let (threads, suggestions, unread) = read_known(root, path, None);
    Ok((Whiteboard { board, threads, suggestions }, unread))
}

impl Persist for BoardStore {
    fn load(&self, path: &str, doc: &Doc) -> anyhow::Result<()> {
        let whole = self.folder(path, read_board(&self.root, path)?, None);
        make_folders(&self.root, path, &BESIDE);
        live::fill(&mut doc.transact_mut_with(ORIGIN_DISK), &whole);
        self.posted.saved(path, &whole.threads, &whole.threads);
        self.set_base(doc, whole);
        self.gone.replaced(path, KIND);
        self.claudes.opened(&doc_key(KIND, path), doc);
        Ok(())
    }

    fn save(&self, path: &str, doc: &Doc) -> anyhow::Result<Vec<PathBuf>> {
        let _busy = self.busy.lock().unwrap();
        let mut written = Vec::new();
        let mut result = self.write(path, doc, &mut written);
        // As for a design: what was written this very moment is merged here, since this can be the
        // last save before the engine stops.
        for _ in 0..3 {
            if !result.as_ref().is_err_and(|e| e.is::<Raced>()) {
                break;
            }
            let _ = self.merge(path, doc);
            result = self.write(path, doc, &mut written);
        }
        self.note(path, result.map(|()| written))
    }

    fn watch_paths(&self, path: &str) -> Vec<PathBuf> {
        let folder = self.root.join(path);
        [FILE].iter().chain(&BESIDE).map(|name| folder.join(name)).collect()
    }

    fn merge_from_disk(&self, path: &str, doc: &Doc, _changed: &[PathBuf]) -> anyhow::Result<()> {
        let _busy = self.busy.lock().unwrap();
        self.note(path, self.merge(path, doc).inspect(|()| self.gone.replaced(path, KIND)))
    }
}
