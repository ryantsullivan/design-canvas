//! The engine's view of design folders.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

use app_code::slashed;
use canvas_engine::docs::{LiveDoc, is_project_path};
use canvas_engine::embed::{EmbedOption, EmbedRequest, EmbedView};
use canvas_engine::yrs::Transact;
use canvas_engine::{Engine, Files, Module, Persist, ToolError, ToolOutput, ToolSpec, doc_key};
use serde_json::Value;

use crate::boards::{self, BoardModule, BoardStore};
use crate::bring::Bringer;
use crate::check::Drawings;
use crate::claudes::Claudes;
use crate::covers::Covers;
use crate::export::film::Films;
use crate::files::Gone;
use crate::kit::Kits;
use crate::live::Design;
use crate::look::Looks;
use crate::posted::Posted;
use crate::presence::Presence;
use crate::store::{DesignStore, MANIFEST, inside};
use crate::text::version;
use crate::words::Read;
use crate::{routes, tools};

pub const KIND: &str = "design";

/// How many source versions are kept, to merge a write that is based on an older one.
const KEPT: usize = 256;

/// Sources by version, oldest first.
type Seen = VecDeque<(String, Arc<str>)>;

/// A handle: copies share everything.
#[derive(Clone)]
pub struct DesignModule {
    pub(crate) root: PathBuf,
    pub(crate) state_dir: PathBuf,
    pub(crate) store: Arc<DesignStore>,
    pub(crate) boards: Arc<BoardStore>,
    pub(crate) kits: Arc<Kits>,
    pub(crate) drawings: Arc<Drawings>,
    pub(crate) bringer: Arc<Bringer>,
    pub(crate) looks: Arc<Looks>,
    /// The turn to draw a picture for the home page.
    pub(crate) covers: Arc<Covers>,
    /// The words in each design and board, for the search.
    pub(crate) words: Arc<Read>,
    /// The built canvas page, which has the libraries artboards import.
    pub(crate) web: Option<PathBuf>,
    /// Sources Claude has read or written, newest last.
    seen: Arc<Mutex<Seen>>,
    /// By design and artboard, the last code whose elements could be read, while the code Claude
    /// wrote since then cannot be.
    pub(crate) whole: Arc<Mutex<HashMap<(String, String), String>>>,
    /// The requests that await_requests has given out.
    pub(crate) delivered: Arc<Mutex<HashSet<String>>>,
    /// What the pages show Claude doing.
    pub(crate) presence: Presence,
    /// What Claude changed, to take back.
    pub(crate) claudes: Claudes,
    /// The videos that pages record.
    pub(crate) films: Films,
}

impl DesignModule {
    pub fn new(root: PathBuf, state_dir: PathBuf, kits: Kits) -> Self {
        let mut store = DesignStore::new(root.clone());
        store.removed = state_dir.join("removed");
        store.gone = Arc::new(Gone::new(&root, &state_dir));
        store.posted = Arc::new(Posted::new(state_dir.clone()));
        let claudes = Claudes::new(state_dir.clone());
        store.claudes = claudes.clone();
        let boards = BoardStore::new(
            root.clone(),
            store.posted.clone(),
            store.gone.clone(),
            claudes.clone(),
        );
        Self {
            claudes,
            covers: Arc::new(Covers::new(state_dir.clone())),
            root,
            boards: Arc::new(boards),
            state_dir,
            store: Arc::new(store),
            kits: Arc::new(kits),
            drawings: Default::default(),
            words: Default::default(),
            bringer: Default::default(),
            looks: Default::default(),
            web: None,
            seen: Default::default(),
            delivered: Default::default(),
            presence: Default::default(),
            films: Default::default(),
            whole: Default::default(),
        }
    }

    /// Where the built canvas page is.
    pub fn with_page(mut self, web: Option<PathBuf>) -> Self {
        self.web = web;
        self
    }

    /// Read files with another program than the running one, for tests.
    pub fn reading_with(mut self, bringer: Bringer) -> Self {
        self.bringer = Arc::new(bringer);
        self
    }

    /// The modules the engine loads: this one, and the one for boards, which shares everything.
    pub fn modules(self) -> Vec<Arc<dyn Module>> {
        let boards = BoardModule(self.clone());
        vec![Arc::new(self), Arc::new(boards)]
    }

    /// Remember a source that Claude has read or written in full, and name its version. A write
    /// can be based only on such a version: what changed in one that Claude has not seen, it could
    /// not know to keep.
    pub(crate) fn saw(&self, source: &str) -> String {
        let version = version(source);
        let mut seen = self.seen.lock().unwrap();
        seen.retain(|(v, _)| *v != version);
        if seen.len() == KEPT {
            seen.pop_front();
        }
        seen.push_back((version.clone(), source.into()));
        version
    }

    /// The source a version names, if Claude saw it lately.
    pub(crate) fn seen(&self, version: &str) -> Option<Arc<str>> {
        let seen = self.seen.lock().unwrap();
        seen.iter().find(|(v, _)| v == version).map(|(_, source)| source.clone())
    }

    /// The plain path of a design that is there.
    pub(crate) fn existing(&self, engine: &Engine, given: &str) -> Result<String, ToolError> {
        let path = design_path(given)?;
        // As in `open`, one that is open counts while its canvas.json is gone for a moment.
        let open = engine.docs.get(&doc_key(KIND, &path)).is_some() && !self.is_deleted(&path);
        match open || holds_design(&self.root, &path) {
            true => Ok(path),
            false => Err(ToolError::new(format!("There is no design at `{path}`."))),
        }
    }

    /// Open a design that is there.
    pub(crate) async fn open(
        &self,
        engine: &Arc<Engine>,
        path: &str,
    ) -> Result<Arc<LiveDoc>, ToolError> {
        // One that is open stays so while its canvas.json is gone for a moment.
        if let Some(live) = engine.docs.get(&doc_key(KIND, path))
            && !self.is_deleted(path)
        {
            return Ok(live);
        }
        if !holds_design(&self.root, path) {
            return Err(ToolError::new(format!(
                "There is no design at `{path}`. list_designs names the designs in the project, and open_design makes a new one."
            )));
        }
        Ok(engine.docs.open(&doc_key(KIND, path)).await?)
    }

    pub(crate) fn design(&self, live: &LiveDoc) -> Result<Design, ToolError> {
        Ok(self.store.design(live.doc(), &live.doc().transact())?)
    }
}

/// Whether a folder holds a design and is really inside the project, links followed.
pub(crate) fn holds_design(root: &Path, path: &str) -> bool {
    let file = root.join(path).join(MANIFEST);
    is_project_path(path) && file.is_file() && inside(root, &file)
}

/// One spelling of a design's or a board's folder given by Claude or another canvas (`./designs//inbox/` is
/// `designs/inbox`), so a design never opens twice under two keys.
pub(crate) fn design_path(given: &str) -> Result<String, ToolError> {
    let given = &*slashed(given);
    let parts: Vec<_> = Path::new(given)
        .components()
        .filter_map(|c| match c {
            Component::Normal(p) => p.to_str(),
            _ => None,
        })
        .collect();
    // The file itself is as good a name as its folder.
    let parts = match parts.split_last() {
        Some((&(MANIFEST | boards::FILE), folder)) => folder,
        _ => &parts[..],
    };
    if !is_project_path(given) || parts.is_empty() || parts.iter().any(|p| p.starts_with('.')) {
        return Err(ToolError::new(format!(
            "`{given}` must be a folder inside the project, such as `designs/approvals`."
        )));
    }
    let path = parts.join("/");
    can_be_named(&path)?;
    Ok(path)
}

/// Say why Windows has no file or folder of this name. It would hide some, and lose others.
pub(crate) fn can_be_named(path: &str) -> Result<(), ToolError> {
    match canvas_engine::os::name_problem(path) {
        Some(problem) => Err(ToolError::new(format!("{problem}: `{path}`."))),
        None => Ok(()),
    }
}

#[canvas_engine::async_trait]
impl Module for DesignModule {
    fn kind(&self) -> &'static str {
        KIND
    }

    fn owns(&self, path: &str) -> bool {
        // Only the plain spelling, so two pages never open one design as two documents.
        design_path(path).is_ok_and(|plain| plain == path) && holds_design(&self.root, path)
    }

    fn persist(&self) -> Arc<dyn Persist> {
        self.store.clone()
    }

    fn files(&self) -> Option<&dyn Files> {
        Some(self)
    }

    fn tools(&self) -> Vec<ToolSpec> {
        tools::specs()
    }

    async fn call(
        &self,
        engine: &Arc<Engine>,
        name: &str,
        args: Value,
    ) -> Result<ToolOutput, ToolError> {
        self.answer(engine, name, &args).await
    }

    fn routes(&self, engine: Arc<Engine>) -> canvas_engine::axum::Router {
        routes::router(self.clone(), engine)
    }

    async fn embed(
        &self,
        engine: &Arc<Engine>,
        request: &EmbedRequest,
    ) -> Result<EmbedView, ToolError> {
        self.embedded(engine, request).await
    }

    /// Each artboard of a design, in order, for a picker.
    async fn embed_views(
        &self,
        engine: &Arc<Engine>,
        src: &str,
    ) -> Result<Vec<EmbedOption>, ToolError> {
        let path = design_path(src)?;
        let live = self.open(engine, &path).await?;
        let boards = self.design(&live)?.manifest.artboards;
        Ok(boards.into_iter().map(|a| EmbedOption { view: a.id, title: a.name }).collect())
    }
}
