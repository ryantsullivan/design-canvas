//! The modules of the canvas engine for designs and boards: their folders as live documents, and
//! Claude's tools for them. `docs/ARCHITECTURE.md` explains how the parts fit and `docs/FORMAT.md` is the contract for
//! the files and the live document.

mod app_tools;
pub mod boards;
pub mod bring;
pub mod check;
mod claudes;
pub mod code;
mod converse;
mod covers;
mod explorations;
mod explore;
mod export;
mod files;
mod handoff;
mod history;
mod home;
pub mod hooks;
pub mod kit;
mod kit_page;
mod kit_tools;
mod libraries;
mod links;
mod listen;
pub mod live;
mod look;
mod make_kit;
mod module;
mod paste;
mod picture;
mod pieces;
pub mod posted;
mod presence;
mod raster;
mod release;
mod repair;
mod returned;
mod review;
mod routes;
mod shared;
mod specimen;
pub mod store;
mod suggest;
pub mod text;
pub mod tools;
mod words;

pub use module::{DesignModule, KIND};

/// A call of git. Windows would open a console window for it.
fn git() -> std::process::Command {
    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut git = std::process::Command::new("git");
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut git, 0x0800_0000);
    git
}

/// What Claude is told when it connects.
pub const INSTRUCTIONS: &str = "\
design-canvas edits designs with the person, live in a browser canvas. A design is a folder with a \
canvas.json and one TSX file per artboard, written against a kit imported as `@kit`. Open one with \
open_design and give the person its link. Read the outline first with read_design, and one artboard's \
source only when you need it. Build artboard by artboard with add_artboard and write_artboard, so the \
person sees each one as it lands. A write answers with the errors in the code, and with findings where \
it does not follow the kit: fix them before going on, and run check before you say a design is done. \
Change part of one with propose_edit, or one element with set_props. \
When the project has an app, look for its components with find_components and import those that fit, \
rather than drawing them again. \
Link artboards with link, so the person can play them. \
A change to an artboard that has content waits for the person as a suggestion: give its reason.";
