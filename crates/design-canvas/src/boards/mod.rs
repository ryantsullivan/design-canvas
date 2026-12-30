//! Boards: the engine's view of whiteboard folders, and Claude's tools for them. The tools that
//! designs and boards share, such as get_feedback, are with the tools for designs.

mod history;
mod land;
pub mod live;
mod store;
mod templates;
pub(crate) mod tools;
mod write;

use std::path::Path;
use std::sync::Arc;

use canvas_engine::docs::{LiveDoc, is_project_path};
use canvas_engine::yrs::Transact;
use canvas_engine::{Engine, Files, Module, Persist, ToolError, ToolOutput, ToolSpec, doc_key};
use serde_json::Value;

pub(crate) use history::History as BoardHistory;
pub use live::Whiteboard;
pub(crate) use store::{BoardStore, FILE, read_board, read_folder};
pub(crate) use tools::{about, search, title_of};

use crate::module::{DesignModule, design_path, holds_design};
use crate::store::inside;

pub const KIND: &str = "board";

/// Whether a folder holds a board and is really inside the project, links followed. One that also
/// holds a design is a design.
pub(crate) fn is_one(root: &Path, path: &str) -> bool {
    let file = root.join(path).join(FILE);
    is_project_path(path) && file.is_file() && inside(root, &file) && !holds_design(root, path)
}

impl DesignModule {
    /// Whether the tools take `path` for a board. One that is open counts while its file is gone for
    /// a moment.
    pub(crate) fn is_board(&self, engine: &Engine, path: &str) -> bool {
        let open = engine.docs.get(&doc_key(KIND, path)).is_some() && !self.is_deleted(path);
        (open && !holds_design(&self.root, path)) || is_one(&self.root, path)
    }

    /// Open a board that is there.
    pub(crate) async fn board_doc(
        &self,
        engine: &Arc<Engine>,
        path: &str,
    ) -> Result<Arc<LiveDoc>, ToolError> {
        if !self.is_board(engine, path) {
            return Err(ToolError::new(format!(
                "There is no board at `{path}`. list_designs names the boards in the project too, and open_board makes a new one."
            )));
        }
        Ok(engine.docs.open(&doc_key(KIND, path)).await?)
    }

    pub(crate) fn board(&self, live: &LiveDoc) -> Result<Whiteboard, ToolError> {
        Ok(self.boards.board(live.doc(), &live.doc().transact())?)
    }
}

/// The module for boards. Its tools are listed and answered here, and the rest is in the module for
/// designs, which it shares everything with.
pub struct BoardModule(pub(crate) DesignModule);

#[canvas_engine::async_trait]
impl Module for BoardModule {
    fn kind(&self) -> &'static str {
        KIND
    }

    fn owns(&self, path: &str) -> bool {
        // Only the plain spelling, so two pages never open one board as two documents.
        design_path(path).is_ok_and(|plain| plain == path) && is_one(&self.0.root, path)
    }

    fn persist(&self) -> Arc<dyn Persist> {
        self.0.boards.clone()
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
        self.0.board_answer(engine, name, &args).await
    }
}
