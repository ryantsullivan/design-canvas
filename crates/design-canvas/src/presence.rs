//! What Claude is doing in a design or on a board, for the pages to show: a line for the status bar, and the
//! artboard and elements it is about. It is shared as the engine's own awareness state, and taken
//! away a while after Claude's last tool, since nothing says when Claude is done.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use canvas_engine::Engine;
use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::arg_opt_str;
use design_model::{AI, Point};
use serde::Serialize;
use serde_json::{Value, json};

use crate::code;
use crate::live::Design;
use crate::tools::CLAUDE;

/// How long it stays after a tool. Long enough for Claude to think between two, and shorter than the
/// 30 seconds after which a page drops a state that is not renewed.
const LINGER: Duration = Duration::from_secs(20);

/// The most characters of an artboard's name in a status, and the most elements marked at once. When
/// more changed, it is the artboard that did.
const NAME: usize = 40;
const MARKED: usize = 8;

/// What a page is told.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub(crate) struct Work {
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    artboard: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    elements: Vec<String>,
    /// Where on the artboard the comment is that it is about, which tells the copies apart that a loop
    /// draws of one element.
    #[serde(skip_serializing_if = "Option::is_none")]
    at: Option<Point>,
    /// The videos it waits for, which one of the pages records.
    #[serde(skip_serializing_if = "Option::is_none")]
    film: Option<String>,
}

impl Work {
    /// What the tool `name` is about to do in `design`. None for one that is not worth showing.
    pub(crate) fn of(name: &str, args: &Value, design: &Design) -> Option<Self> {
        let named = |id: &str| {
            let name = &design.manifest.artboard(id)?.name;
            let short: String = name.chars().take(NAME).collect();
            Some(if short.len() < name.len() { format!("{}…", short.trim_end()) } else { short })
        };
        let whole = |status: &str| Some(Self { status: status.into(), ..Self::default() });
        let on = |doing: &str| {
            let id = arg_opt_str(args, "artboard")?;
            let status = format!("{doing} {}", named(id)?);
            Some(Self { status, artboard: Some(id.into()), ..Self::default() })
        };
        let comment = |status: &str| {
            let anchor = &design.threads.get(arg_opt_str(args, "thread")?)?.anchor;
            let artboard = anchor.artboard.clone().filter(|id| named(id).is_some());
            let elements = if artboard.is_some() { anchor.elements.clone() } else { Vec::new() };
            let at = anchor.at.filter(|_| !elements.is_empty());
            Some(Self { status: status.into(), artboard, elements, at, ..Self::default() })
        };
        match name {
            "open_design" => whole("Looking at the design"),
            "read_design" => on("Reading").or_else(|| whole("Reading the design")),
            "read_history" => {
                on("Going through the versions of").or_else(|| whole("Going through the versions"))
            }
            "check" => on("Checking").or_else(|| whole("Checking the design")),
            "export" => whole("Exporting the design"),
            "import_comments" => whole("Bringing comments in"),
            "add_artboard" => {
                match args.get("artboards").and_then(Value::as_array).map_or(0, Vec::len) {
                    0 => None,
                    1 => whole("Adding an artboard"),
                    n => whole(&format!("Adding {n} artboards")),
                }
            }
            "update_artboard" | "write_artboard" | "propose_edit" => on("Editing"),
            "set_props" => {
                let elements = arg_opt_str(args, "element").map(String::from).into_iter().collect();
                on("Editing").map(|work| Self { elements, ..work })
            }
            "remove_artboard" => on("Removing"),
            "add_asset" => whole("Adding a file to the design"),
            "add_reference" => whole("Reading a reference"),
            "add_tweak" => on("Adding a tweak to"),
            "make_variants" => on("Making variants of"),
            "save_exploration" => whole("Saving a direction"),
            "bring_back" => whole("Bringing back a direction"),
            "link" => whole("Linking the artboards"),
            "handoff" => whole("Handing the design off"),
            "set_review_state" => whole("Updating the review"),
            "resolve_suggestion" => whole("Going over a suggestion"),
            "reply" => comment("Answering a comment"),
            "resolve" => comment("Closing a comment"),
            _ => None,
        }
    }

    /// Claude waits for the videos `id`.
    pub(crate) fn filming(id: &str) -> Self {
        let status = "Waiting for a video".into();
        Self { status, film: Some(id.into()), ..Self::default() }
    }

    /// The same work once it is done, with what it made or changed.
    pub(crate) fn done(self, before: &Design, after: &Design) -> Self {
        let there = |id: &String| after.manifest.artboard(id).is_some();
        let Some(id) = self.artboard.clone() else {
            // The one that was added.
            let is_new = |id: &&String| before.manifest.artboard(id).is_none();
            let ids: Vec<&String> = after.manifest.artboards.iter().map(|a| &a.id).collect();
            let new: Vec<&String> = ids.into_iter().filter(is_new).collect();
            let artboard = if let [one] = new[..] { Some(one.clone()) } else { None };
            return Self { artboard, ..self };
        };
        if !there(&id) {
            return Self { artboard: None, elements: Vec::new(), ..self };
        }
        let source = |design: &Design| design.sources.get(&id).cloned().unwrap_or_default();
        let (from, to) = (source(before), source(after));
        if from == to {
            return self;
        }
        let mut elements = code::touched(&id, &from, &to);
        if elements.len() > MARKED {
            elements.clear();
        }
        Self { elements, at: None, ..self }
    }
}

/// What the tool `name` does on a board, in the words of the status bar.
fn on_board(name: &str) -> Option<&'static str> {
    Some(match name {
        "open_board" | "look" => "Looking at the board",
        "read_board" => "Reading the board",
        "add_items" => "Adding to the board",
        "connect" => "Connecting items",
        "update_items" => "Editing the board",
        "arrange" => "Arranging the board",
        crate::export::TOOL => "Exporting the board",
        crate::export::CONVERT => "Converting the board",
        "resolve_suggestion" => "Going over a suggestion",
        "reply" => "Answering a comment",
        "resolve" => "Closing a comment",
        _ => return None,
    })
}

/// Which designs and boards show Claude at work, each with the number of the last thing said there.
#[derive(Clone, Default)]
pub(crate) struct Presence(Arc<Mutex<(u64, BTreeMap<String, u64>)>>);

impl Presence {
    /// Show `work` on the pages of a design.
    pub(crate) fn show(&self, live: &Arc<LiveDoc>, work: &Work) {
        self.say(live, json!(work));
    }

    /// Show what the tool `name` is about to do on the pages of a board. Where Claude last changed it
    /// stays, for a page that follows.
    pub(crate) fn show_on_board(&self, live: &Arc<LiveDoc>, name: &str) {
        let Some(status) = on_board(name) else { return };
        let mut state = json!({ "status": status });
        let before = live.awareness().state::<Value>(live.awareness().client_id());
        if let Some(view) = before.and_then(|mut state| state.get_mut("view").map(Value::take)) {
            state["view"] = view;
        }
        self.say(live, state);
    }

    /// Tell the pages, and take it away when nothing follows.
    fn say(&self, live: &Arc<LiveDoc>, mut state: Value) {
        state["user"] = json!({ "name": AI, "kind": CLAUDE });
        let mine = {
            let mut said = self.0.lock().unwrap();
            said.0 += 1;
            let mine = said.0;
            said.1.insert(live.key.clone(), mine);
            // Only pages have a use for it, so failing to say it is no matter.
            let _ = live.awareness().set_local_state(state);
            mine
        };
        // It counts from now, however late the task gets to run.
        let over = tokio::time::Instant::now() + LINGER;
        // The document may close in the meantime.
        let (all, key, live) = (self.0.clone(), live.key.clone(), Arc::downgrade(live));
        tokio::spawn(async move {
            tokio::time::sleep_until(over).await;
            let mut said = all.lock().unwrap();
            if said.1.get(&key) == Some(&mine) {
                said.1.remove(&key);
                if let Some(live) = live.upgrade() {
                    live.awareness().clean_local_state();
                }
            }
        });
    }

    /// The videos `film` are done, so nobody waits for them, unless Claude does something else by now.
    pub(crate) fn filmed(&self, live: &Arc<LiveDoc>, film: &str) {
        let mut said = self.0.lock().unwrap();
        let awareness = live.awareness();
        let now = awareness.state::<Value>(awareness.client_id());
        if now.is_some_and(|state| state["film"] == film) {
            said.1.remove(&live.key);
            awareness.clean_local_state();
        }
    }

    /// Claude has nothing more to do for now.
    pub(crate) fn rest(&self, engine: &Engine) {
        let mut said = self.0.lock().unwrap();
        for key in std::mem::take(&mut said.1).into_keys() {
            if let Some(live) = engine.docs.get(&key) {
                live.awareness().clean_local_state();
            }
        }
    }
}
