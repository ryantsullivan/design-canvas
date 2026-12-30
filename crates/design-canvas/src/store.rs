//! A design folder on disk, read into and written from its live document.
//!
//! The folder is the source. A file is written only when what it holds changed, so one that a
//! person, Claude's own edit tools or a git pull wrote keeps its bytes until someone edits it.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use canvas_engine::docs::{ORIGIN_DISK, write_atomic};
use canvas_engine::yrs::{Doc, ReadTxn, Transact};
use canvas_engine::{Persist, doc_key};
use design_model::{
    Artboard, ItemSuggestion, Manifest, ReadError, Reference, Review, Suggestion, Thread,
    artboard_file, is_asset, is_plain_id,
};

use crate::claudes::Claudes;
use crate::files::Gone;
use crate::live::{self, Design};
use crate::module::KIND;
use crate::posted::Posted;

pub const MANIFEST: &str = "canvas.json";

pub struct DesignStore {
    root: PathBuf,
    /// For each live document, by its client id, what it and the folder last agreed on (the last
    /// load, save or merge). A save removes the files of artboards gone since then, and a merge
    /// brings in only what changed on disk since then. Two pages can load one design at the same
    /// moment, and the engine keeps one of the two documents, so each has its own.
    base: Mutex<HashMap<u64, Design>>,
    /// Why the files of an open design cannot be read or written now, for those where they cannot.
    problems: Mutex<HashMap<String, String>>,
    /// The files beside the design that could not be read, as sentences. Everything else goes on
    /// without them, and they are never written over.
    unread: Mutex<HashMap<String, Vec<String>>>,
    /// Held while the files of a reference are written.
    pub(crate) bringing: Mutex<()>,
    /// Held across a whole save or merge, so the two never interleave.
    pub(crate) busy: Mutex<()>,
    /// Where the files of a reference go when it is taken off the canvas, so an undo brings them back.
    pub(crate) removed: PathBuf,
    /// What was deleted, which is not saved again.
    pub(crate) gone: Arc<Gone>,
    /// What Claude changed, from the moment a design opens.
    pub(crate) claudes: Claudes,
    /// What a person asked Claude in the page.
    pub(crate) posted: Arc<Posted>,
}

impl DesignStore {
    pub fn new(root: PathBuf) -> Self {
        Self {
            removed: root.join(".design-canvas/removed"),
            gone: Arc::new(Gone::new(&root, &root.join(".design-canvas"))),
            claudes: Claudes::new(root.join(".design-canvas")),
            root,
            base: Default::default(),
            problems: Default::default(),
            unread: Default::default(),
            bringing: Default::default(),
            busy: Default::default(),
            posted: Default::default(),
        }
    }

    /// Why an open design is not in step with its files, when it is not.
    pub fn problems(&self, path: &str) -> Vec<String> {
        let problem = self.problems.lock().unwrap().get(path).cloned();
        let unread = self.unread.lock().unwrap().get(path).cloned();
        problem.into_iter().chain(unread.into_iter().flatten()).collect()
    }

    /// Why the last save of it did not go through, when it did not.
    pub(crate) fn unsaved(&self, path: &str) -> Option<String> {
        self.problems.lock().unwrap().get(path).cloned()
    }

    /// Read the comments, suggestions and review of an open design, with those of `known` standing in
    /// for one whose file cannot be read now.
    fn beside(&self, path: &str, known: Option<&Design>) -> Beside {
        let beside = known.map(|known| (&known.threads, &known.suggestions));
        let (threads, suggestions, mut unread) = read_known(&self.root, path, beside);
        let review = read_review(&self.root, path).unwrap_or_else(|why| {
            unread.push(why);
            known.map_or_else(Review::unreadable, |known| known.review.clone())
        });
        self.unread.lock().unwrap().insert(path.into(), unread);
        (threads, suggestions, review)
    }

    fn note<T>(&self, path: &str, result: anyhow::Result<T>) -> anyhow::Result<T> {
        let mut problems = self.problems.lock().unwrap();
        match &result {
            Ok(_) => problems.remove(path),
            Err(e) => problems.insert(path.into(), format!("{e:#}")),
        };
        result
    }

    /// The whole design as `doc` has it, read in a transaction of that document, with lists in the
    /// order the file has them.
    pub fn design(&self, doc: &Doc, txn: &impl ReadTxn) -> anyhow::Result<Design> {
        live::read(txn, self.base(doc).as_ref().map(|b| &b.manifest))
    }

    fn base(&self, doc: &Doc) -> Option<Design> {
        self.base.lock().unwrap().get(&id_of(doc)).cloned()
    }

    fn set_base(&self, doc: &Doc, design: Design) {
        self.base.lock().unwrap().insert(id_of(doc), design);
    }

    /// [`Self::write`], and note the requests to Claude that it saved. They came from the page: one
    /// from a file is in the base before a save.
    fn write_noting(
        &self,
        path: &str,
        doc: &Doc,
        written: &mut Vec<PathBuf>,
    ) -> anyhow::Result<()> {
        let threads = || self.base(doc).map(|base| base.threads).unwrap_or_default();
        let before = threads();
        let result = self.write(path, doc, written);
        self.posted.saved(path, &before, &threads());
        result
    }

    /// Write what differs from the files, and add the files written to `written`. A file that
    /// changed since it was last read is left alone, and [`Raced`] comes before any other error.
    fn write(&self, path: &str, doc: &Doc, written: &mut Vec<PathBuf>) -> anyhow::Result<()> {
        let folder = self.root.join(path);
        if self.gone.has_kind(path, KIND) {
            anyhow::bail!("changes to the canvas are not saved, because the design was deleted");
        }
        check_folders(&self.root, &folder, &FOLDERS)?;
        let design = live::read(&doc.transact(), self.base(doc).as_ref().map(|b| &b.manifest))?;
        // What the files hold from here on, as far as this save gets.
        let mut base = self.base(doc).unwrap_or_else(|| Design::bare(design.manifest.clone()));
        let (mut raced, mut problem) = (None, None);
        // The sources first, so canvas.json never lists an artboard whose file is still to come.
        for (id, source) in &design.sources {
            let file = folder.join(artboard_file(id));
            match read_source(&self.root, &file) {
                Ok(Some(now)) if now == *source => {}
                Ok(Some(now)) if base.sources.get(id) != Some(&now) => {
                    raced = Some(Raced(artboard_file(id)));
                    continue;
                }
                Err(e) => {
                    problem = Some(e);
                    continue;
                }
                // One file that cannot be written does not lose track of the others.
                Ok(_) => {
                    if let Err(e) = write_atomic(&file, source.as_bytes()) {
                        problem = Some(e.into());
                        continue;
                    }
                    written.push(file);
                }
            }
            // Also for one canvas.json does not list yet, since that file may fail below.
            base.sources.insert(id.clone(), source.clone());
        }
        let mut save = Save { folder: &folder, written, raced: &mut raced, problem: &mut problem };
        save.beside(&design.threads, &mut base.threads);
        save.beside(&design.suggestions, &mut base.suggestions);
        let mut review = as_file(&base.review);
        save.beside(&as_file(&design.review), &mut review);
        base.review = review.into_values().next().unwrap_or_default();
        let file = folder.join(MANIFEST);
        let on_disk = match std::fs::read(&file) {
            Ok(bytes) => Some(Manifest::read(&bytes)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => {
                self.set_base(doc, base);
                return Err(e.into());
            }
        };
        match on_disk {
            // Someone is in the middle of something there, or a newer version wrote it.
            Some(Err(e)) => {
                self.set_base(doc, base);
                return Err(raced.map_or_else(
                    || {
                        anyhow::anyhow!(
                            "changes to the canvas are not saved, because {MANIFEST} {e}"
                        )
                    },
                    Into::into,
                ));
            }
            Some(Ok(now)) if now == design.manifest => {}
            Some(Ok(now)) if now != base.manifest => {
                self.set_base(doc, base);
                return Err(Raced(MANIFEST.into()).into());
            }
            _ => {
                if let Err(e) = write_atomic(&file, &design.manifest.to_file()) {
                    self.set_base(doc, base);
                    return Err(e.into());
                }
                written.push(file);
            }
        }
        for id in known_ids(&base) {
            if design.manifest.artboard(&id).is_none() {
                let _ = std::fs::remove_file(folder.join(artboard_file(&id)));
                base.sources.remove(&id);
            }
        }
        self.move_references(path, &base.manifest, &design.manifest);
        base.manifest = design.manifest;
        self.set_base(doc, base);
        raced.map(Into::into).or(problem).map_or(Ok(()), Err)
    }

    /// Put `canvas.json` back as it was when it could last be read, in place of one that cannot be.
    /// The next save then writes what has changed since. Gives where the damaged file is kept.
    pub(crate) fn save_over(&self, path: &str, doc: &Doc) -> anyhow::Result<Option<PathBuf>> {
        let _busy = self.busy.lock().unwrap();
        let Some(base) = self.base(doc) else { anyhow::bail!("{path} is not open") };
        let good = base.manifest.to_file();
        let kept =
            replace_damaged(&self.root, &self.removed, path, MANIFEST, &good, Manifest::read)?;
        self.problems.lock().unwrap().remove(path);
        Ok(kept)
    }

    /// Put the files of the references that went aside, and back those of the ones that came back.
    fn move_references(&self, path: &str, was: &Manifest, now: &Manifest) {
        let folder = |id: &str| self.root.join(path).join(Reference::folder(id));
        let aside = |id: &str| self.removed.join(path).join(Reference::folder(id));
        let gone = was.references.iter().filter(|r| now.reference(&r.id).is_none());
        let back = now.references.iter().filter(|r| was.reference(&r.id).is_none());
        let moves = gone
            .map(|r| (folder(&r.id), aside(&r.id), true))
            .chain(back.map(|r| (aside(&r.id), folder(&r.id), false)));
        for (from, to, going) in moves {
            // What is there already on the canvas's side is newer, and what is aside is only a copy.
            if !from.is_dir() || (!going && to.exists()) || !inside(&self.root, &folder("")) {
                continue;
            }
            if going {
                let _ = std::fs::remove_dir_all(&to);
            }
            if let Some(parent) = to.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            let _ = canvas_engine::os::replace(&from, &to);
        }
    }

    fn merge(&self, path: &str, doc: &Doc) -> anyhow::Result<()> {
        // Its files are only away, and what they say comes with them when they are back.
        if self.gone.has_kind(path, KIND) {
            anyhow::bail!("the design was deleted");
        }
        let folder = self.root.join(path);
        let Some(base) = self.base(doc) else { anyhow::bail!("{path} was not loaded") };
        // Whatever can be read is merged, also when something beside it cannot.
        let (manifest, mut problem) = match read_manifest(&folder) {
            Ok(manifest) => (manifest, None),
            Err(e) => (base.manifest.clone(), Some(e)),
        };
        // An artboard that is saved but not listed yet, because canvas.json could not be written,
        // is followed too.
        let mut ids: BTreeSet<String> = manifest.artboards.iter().map(|a| a.id.clone()).collect();
        ids.extend(base.sources.keys().filter(|id| base.manifest.artboard(id).is_none()).cloned());
        let mut sources = BTreeMap::new();
        for id in &ids {
            // A file can be gone for a moment, halfway through a git checkout. An artboard goes
            // when canvas.json says so, and until then its code stays.
            let source = read_source(&self.root, &folder.join(artboard_file(id)));
            let source = source.unwrap_or_else(|e| {
                problem = Some(e);
                None
            });
            if let Some(source) = source.or_else(|| base.sources.get(id).cloned()) {
                sources.insert(id.clone(), source);
            }
        }
        let (threads, suggestions, review) = self.beside(path, Some(&base));
        let disk =
            Design { manifest, sources, threads, suggestions, review, samples: BTreeMap::new() };
        live::merge(&mut doc.transact_mut_with(ORIGIN_DISK), &base, &disk);
        self.posted.saved(path, &disk.threads, &disk.threads);
        self.set_base(doc, disk);
        problem.map_or(Ok(()), Err)
    }
}

/// A file that changed on disk after it was last read, so writing it would lose that change.
#[derive(Debug, thiserror::Error)]
#[error("{0} also changed on disk")]
pub(crate) struct Raced(pub(crate) String);

/// The artboards whose files the store has read or written.
fn known_ids(base: &Design) -> BTreeSet<String> {
    let listed = base.manifest.artboards.iter().map(|a| &a.id);
    listed.chain(base.sources.keys()).cloned().collect()
}

pub(crate) fn id_of(doc: &Doc) -> u64 {
    doc.client_id().get()
}

/// Whether `path`, which may not be there yet, is really inside `root`, links followed.
pub fn inside(root: &Path, path: &Path) -> bool {
    let there = path.ancestors().find_map(|p| p.canonicalize().ok());
    there.zip(root.canonicalize().ok()).is_some_and(|(there, root)| there.starts_with(root))
}

/// The file of an asset of the design in `folder`, when it is there and really inside the design's
/// `assets/`, links followed.
pub fn asset(root: &Path, folder: &Path, src: &str) -> Option<PathBuf> {
    let file = folder.join(src);
    let there = is_asset(src)
        && inside(root, &file)
        && inside(&folder.join("assets"), &file)
        && file.is_file();
    there.then_some(file)
}

/// The file of a design that a page may show: an asset, or one of a reference's.
pub fn shown_file(root: &Path, folder: &Path, src: &str) -> Option<PathBuf> {
    let Some(rest) = src.strip_prefix("references/") else { return asset(root, folder, src) };
    // As plain a path as an asset's.
    let file = folder.join(src);
    let there = is_asset(&format!("assets/{rest}"))
        && inside(root, &file)
        && inside(&folder.join(Reference::FOLDER), &file)
        && file.is_file();
    there.then_some(file)
}

/// Read the source in `file`, or nothing when there is no such file.
pub fn read_source(root: &Path, file: &Path) -> anyhow::Result<Option<String>> {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    if !inside(root, file) {
        anyhow::bail!("artboards/{name} leads outside the project");
    }
    match std::fs::read(file) {
        Ok(bytes) => match String::from_utf8(bytes) {
            Ok(source) => Ok(Some(source)),
            Err(_) => anyhow::bail!("artboards/{name} is not UTF-8 text; save it as UTF-8"),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => anyhow::bail!("could not read artboards/{name}: {e}"),
    }
}

fn read_manifest(folder: &Path) -> anyhow::Result<Manifest> {
    let bytes = std::fs::read(folder.join(MANIFEST))
        .map_err(|e| anyhow::anyhow!("there is no design at {} ({e})", folder.display()))?;
    Manifest::read(&bytes).map_err(|e| anyhow::anyhow!("{MANIFEST} {e}"))
}

/// Read a design folder in the project at `root`. An artboard whose file is missing has no source.
pub fn read_folder(root: &Path, path: &str) -> anyhow::Result<Design> {
    let folder = root.join(path);
    let manifest = read_manifest(&folder)?;
    let mut sources = BTreeMap::new();
    for Artboard { id, .. } in &manifest.artboards {
        if let Some(source) = read_source(root, &folder.join(artboard_file(id)))? {
            sources.insert(id.clone(), source);
        }
    }
    let (threads, suggestions) =
        (read_threads(root, path).0, read_beside::<Suggestion>(root, path).0);
    let review = read_review(root, path).unwrap_or_else(|_| Review::unreadable());
    Ok(Design { manifest, sources, threads, suggestions, review, samples: BTreeMap::new() })
}

/// Read `review.json`, or say why it cannot be read. A design without one is a draft.
fn read_review(root: &Path, path: &str) -> Result<Review, String> {
    let file = root.join(path).join(Review::FILE);
    let why = |why: String| format!("`{}` {why}", Review::FILE);
    if !inside(root, &file) {
        return Err(why("leads outside the project".into()));
    }
    match std::fs::read(&file) {
        Ok(bytes) => Review::read(&bytes).map_err(|e| why(e.to_string())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Review::default()),
        Err(e) => Err(why(format!("could not be read: {e}"))),
    }
}

/// The review as the one file it is, or none when it says nothing.
fn as_file(review: &Review) -> BTreeMap<String, Review> {
    let review = Some(review).filter(|r| !r.is_blank());
    review.map(|r| ("review".to_string(), r.clone())).into_iter().collect()
}

/// The folders inside a design's folder that hold files of the design.
const FOLDERS: [&str; 3] = ["artboards", Thread::FOLDER, Suggestion::FOLDER];

type Beside = (BTreeMap<String, Thread>, BTreeMap<String, Suggestion>, Review);

/// The folders for what designs and boards have alike.
pub(crate) const BESIDE: [&str; 2] = [Thread::FOLDER, Suggestion::FOLDER];

pub(crate) fn check_folders(root: &Path, folder: &Path, names: &[&str]) -> anyhow::Result<()> {
    match names.iter().find(|name| !inside(root, &folder.join(name))) {
        Some(name) => anyhow::bail!("the {name} folder leads outside the project"),
        None => Ok(()),
    }
}

/// Make the folders that are not there. The watcher can only follow one that is.
pub(crate) fn make_folders(root: &Path, path: &str, names: &[&str]) {
    for folder in names.iter().map(|name| root.join(path).join(name)) {
        if inside(root, &folder) {
            let _ = std::fs::create_dir_all(folder);
        }
    }
}

/// The threads and suggestions known so far.
pub(crate) type Known<'a, T> = (&'a BTreeMap<String, Thread>, &'a BTreeMap<String, T>);

/// Read the threads and suggestions in a folder, with those `known` standing in for one whose file
/// cannot be read now, and say which those are.
pub(crate) fn read_known<T: InFile>(
    root: &Path,
    path: &str,
    known: Option<Known<T>>,
) -> (BTreeMap<String, Thread>, BTreeMap<String, T>, Vec<String>) {
    let (mut threads, unread) = read_threads(root, path);
    let (mut suggestions, more) = read_beside::<T>(root, path);
    if let Some(known) = known {
        stand_in(&mut threads, &unread, known.0);
        stand_in(&mut suggestions, &more, known.1);
    }
    (threads, suggestions, unread.into_values().chain(more.into_values()).collect())
}

/// Something kept in small files of its own beside `canvas.json`, each named by its id.
pub(crate) trait InFile: Clone + PartialEq + Sized {
    const FOLDER: &str;
    /// What one is called in a sentence.
    const WHAT: &str;

    fn read(bytes: &[u8]) -> Result<Self, ReadError>;
    fn to_file(&self) -> Vec<u8>;

    /// Whether it says nothing, so it counts as not there.
    fn is_blank(&self) -> bool {
        false
    }

    fn file(id: &str) -> String {
        format!("{}/{id}.json", Self::FOLDER)
    }
}

impl InFile for Thread {
    const FOLDER: &str = "comments";
    const WHAT: &str = "comment";

    fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        Thread::read(bytes)
    }

    fn to_file(&self) -> Vec<u8> {
        Thread::to_file(self)
    }

    fn is_blank(&self) -> bool {
        self.comments.is_empty()
    }
}

impl InFile for Suggestion {
    const FOLDER: &str = "suggestions";
    const WHAT: &str = "suggestion";

    fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        Suggestion::read(bytes)
    }

    fn to_file(&self) -> Vec<u8> {
        Suggestion::to_file(self)
    }
}

impl InFile for Review {
    const FOLDER: &str = "";
    const WHAT: &str = "review state";

    fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        Review::read(bytes)
    }

    fn to_file(&self) -> Vec<u8> {
        Review::to_file(self)
    }

    fn is_blank(&self) -> bool {
        Review::is_blank(self)
    }

    fn file(_: &str) -> String {
        Review::FILE.into()
    }
}

impl InFile for ItemSuggestion {
    const FOLDER: &str = Suggestion::FOLDER;
    const WHAT: &str = Suggestion::WHAT;

    fn read(bytes: &[u8]) -> Result<Self, ReadError> {
        ItemSuggestion::read(bytes)
    }

    fn to_file(&self) -> Vec<u8> {
        ItemSuggestion::to_file(self)
    }
}

/// Keep what is known of each file that cannot be read now.
fn stand_in<T: InFile>(
    found: &mut BTreeMap<String, T>,
    unread: &BTreeMap<String, String>,
    known: &BTreeMap<String, T>,
) {
    found.extend(unread.keys().filter_map(|id| Some((id.clone(), known.get(id)?.clone()))));
}

/// A save under way.
pub(crate) struct Save<'a> {
    pub(crate) folder: &'a Path,
    pub(crate) written: &'a mut Vec<PathBuf>,
    pub(crate) raced: &'a mut Option<Raced>,
    pub(crate) problem: &'a mut Option<anyhow::Error>,
}

impl Save<'_> {
    /// Write what changed in `now` since `base`, and bring `base` up to what the files hold then.
    pub(crate) fn beside<T: InFile>(
        &mut self,
        now: &BTreeMap<String, T>,
        base: &mut BTreeMap<String, T>,
    ) {
        for id in now.keys().chain(base.keys()).cloned().collect::<BTreeSet<_>>() {
            let (ours, was) = (now.get(&id), base.get(&id));
            if ours == was {
                continue;
            }
            let name = T::file(&id);
            let file = self.folder.join(&name);
            match std::fs::read(&file).map(|bytes| T::read(&bytes)) {
                Ok(Ok(theirs)) if Some(&theirs) == ours => {}
                Ok(Ok(theirs)) if Some(&theirs).filter(|t| !t.is_blank()) != was => {
                    *self.raced = Some(Raced(name));
                    continue;
                }
                Ok(Err(e)) => {
                    let problem = anyhow::anyhow!("a {} is not saved, because {name} {e}", T::WHAT);
                    *self.problem = Some(problem);
                    continue;
                }
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                    *self.problem = Some(anyhow::anyhow!("could not read {name}: {e}"));
                    continue;
                }
                Err(_) if ours.is_some() && was.is_some() => {
                    *self.raced = Some(Raced(name));
                    continue;
                }
                _ => match ours {
                    Some(ours) => {
                        if let Err(e) = write_atomic(&file, &ours.to_file()) {
                            *self.problem = Some(e.into());
                            continue;
                        }
                        self.written.push(file);
                    }
                    None => {
                        let _ = std::fs::remove_file(&file);
                    }
                },
            }
            match ours {
                Some(ours) => base.insert(id, ours.clone()),
                None => base.remove(&id),
            };
        }
    }
}

/// Read the comment threads of a design by id, and by id why a file could not be read, as a
/// sentence. This needs no engine, so a hook can ask what waits on Claude.
pub fn read_threads(
    root: &Path,
    path: &str,
) -> (BTreeMap<String, Thread>, BTreeMap<String, String>) {
    read_beside(root, path)
}

pub(crate) fn read_beside<T: InFile>(
    root: &Path,
    path: &str,
) -> (BTreeMap<String, T>, BTreeMap<String, String>) {
    let folder = root.join(path).join(T::FOLDER);
    let (mut found, mut problems) = (BTreeMap::new(), BTreeMap::new());
    for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let Some(id) = name.to_str().and_then(|n| n.strip_suffix(".json")) else { continue };
        // An editor's or git's own file beside these is none of them.
        if !is_plain_id(id) {
            continue;
        }
        let file = entry.path();
        let read = match inside(root, &file) {
            false => Err("leads outside the project".to_string()),
            true => std::fs::read(&file)
                .map_err(|e| format!("could not be read: {e}"))
                .and_then(|bytes| T::read(&bytes).map_err(|e| e.to_string())),
        };
        match read {
            Ok(one) if one.is_blank() => {}
            Ok(one) => drop(found.insert(id.to_string(), one)),
            Err(why) => drop(problems.insert(id.to_string(), format!("`{}` {why}", T::file(id)))),
        }
    }
    (found, problems)
}

/// Write `good` over the damaged `name` of the design or board at `path`, and keep the damaged one in
/// `removed`, whose place is given. One that is missing is only written. One that can be read, or that a newer version wrote, stays.
pub(crate) fn replace_damaged<T>(
    root: &Path,
    removed: &Path,
    path: &str,
    name: &str,
    good: &[u8],
    read: impl Fn(&[u8]) -> Result<T, ReadError>,
) -> anyhow::Result<Option<PathBuf>> {
    let file = root.join(path).join(name);
    if !inside(root, &file) {
        anyhow::bail!("{name} leads outside the project");
    }
    let bytes = match std::fs::read(&file) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if let Some(folder) = file.parent() {
                std::fs::create_dir_all(folder)?;
            }
            write_atomic(&file, good)?;
            return Ok(None);
        }
        Err(e) => return Err(e.into()),
    };
    match read(&bytes) {
        Ok(_) => anyhow::bail!("{name} can be read again, so it was left as it is"),
        Err(e @ ReadError::Newer { .. }) => anyhow::bail!("{name} {e}"),
        Err(_) => {}
    }
    let folder = removed.join("damaged").join(path);
    std::fs::create_dir_all(&folder)?;
    let kept = (1..)
        .map(|n| folder.join(format!("{n}-{name}")))
        .find(|kept| !kept.exists())
        .expect("there is always another number");
    write_atomic(&kept, &bytes)?;
    write_atomic(&file, good)?;
    Ok(Some(kept))
}

impl Persist for DesignStore {
    fn load(&self, path: &str, doc: &Doc) -> anyhow::Result<()> {
        let mut design = read_folder(&self.root, path)?;
        (design.threads, design.suggestions, design.review) = self.beside(path, None);
        make_folders(&self.root, path, &FOLDERS);
        live::fill(&mut doc.transact_mut_with(ORIGIN_DISK), &design);
        self.posted.saved(path, &design.threads, &design.threads);
        self.set_base(doc, design);
        self.gone.replaced(path, KIND);
        self.claudes.opened(&doc_key(KIND, path), doc);
        Ok(())
    }

    fn save(&self, path: &str, doc: &Doc) -> anyhow::Result<Vec<PathBuf>> {
        let _busy = self.busy.lock().unwrap();
        let mut written = Vec::new();
        let mut result = self.write_noting(path, doc, &mut written);
        // The engine merges the files before it saves, so one that differs from what was last read
        // could not be merged, or was written this very moment. The engine may not come back for
        // it, since this can be the last save before it stops.
        for _ in 0..3 {
            if !result.as_ref().is_err_and(|e| e.is::<Raced>()) {
                break;
            }
            // One that fails has still merged every file it could read.
            let _ = self.merge(path, doc);
            result = self.write_noting(path, doc, &mut written);
        }
        self.note(path, result.map(|()| written))
    }

    fn watch_paths(&self, path: &str) -> Vec<PathBuf> {
        let folder = self.root.join(path);
        let folders = FOLDERS.map(|name| folder.join(name));
        [folder.join(MANIFEST), folder.join(Review::FILE)].into_iter().chain(folders).collect()
    }

    fn merge_from_disk(&self, path: &str, doc: &Doc, _changed: &[PathBuf]) -> anyhow::Result<()> {
        let _busy = self.busy.lock().unwrap();
        self.note(path, self.merge(path, doc).inspect(|()| self.gone.replaced(path, KIND)))
    }
}
