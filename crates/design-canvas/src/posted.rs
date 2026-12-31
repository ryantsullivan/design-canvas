//! The requests that a person left for Claude in this engine's own page, kept in a small file that
//! the listening hook reads to wake Claude. A comment that came any other way, such as with a git
//! pull, may be anyone's words, so it is not here and waits for the person's next prompt.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use canvas_engine::docs::write_atomic;
use canvas_engine::process::Process;
use design_model::{Comment, Thread};
use serde::{Deserialize, Serialize};
use serde_json::json;

/// What names a request: its thread and its last words, so an edited comment is a new one.
pub fn request_key(path: &str, id: &str, thread: &Thread) -> String {
    json!([path, id, thread.last_here().map(|c| (&c.id, &c.body))]).to_string()
}

/// The file, named after the Claude process that the engine serves.
#[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PostedFile {
    /// The engine's process. The file means nothing once that has stopped.
    pub pid: u32,
    pub requests: Vec<PostedRequest>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PostedRequest {
    pub path: String,
    /// The comment thread, or empty for a repair.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub thread: String,
    /// The damaged file in the folder at `path`, for a repair.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repair: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artboard: Option<String>,
    pub key: String,
}

/// Where the engine that serves the Claude process `claude` keeps its file.
pub fn posted_file(state_dir: &Path, claude: &Process) -> PathBuf {
    state_dir.join(format!("posted/{claude}.json"))
}

#[derive(Default)]
pub struct Posted {
    state_dir: Option<PathBuf>,
    now: Mutex<Now>,
}

#[derive(Default)]
struct Now {
    /// By design and thread, what waits.
    threads: BTreeMap<(String, String), PostedRequest>,
    /// By design or board, the repairs that a person asked for.
    repairs: BTreeMap<String, PostedRequest>,
    /// How many repairs were asked for, so asking again is a new request.
    asked: usize,
    /// The keys of the requests that a tool has given to Claude.
    given: HashSet<String>,
    /// The designs that Claude waits on in await_requests now, or None for all of them.
    waits: Vec<Option<String>>,
    /// What the file holds, once there is one.
    written: Option<PostedFile>,
}

impl Now {
    fn awaited(&self, path: &str) -> bool {
        self.waits.iter().any(|w| w.as_deref().is_none_or(|w| w == path))
    }
}

impl Posted {
    pub fn new(state_dir: PathBuf) -> Self {
        Self { state_dir: Some(state_dir), now: Default::default() }
    }

    /// The threads of a design went from `before` to `after` in its files, by a save of what the
    /// page did. With nothing new, what no longer waits is dropped. A thread is a request from the
    /// page when its last words were written or sent to Claude there, or it was opened again there:
    /// deleting a comment can leave someone else's as the last.
    pub fn saved(
        &self,
        path: &str,
        before: &BTreeMap<String, Thread>,
        after: &BTreeMap<String, Thread>,
    ) {
        let mut now = self.now.lock().unwrap();
        now.threads.retain(|(p, id), _| p != path || after.contains_key(id));
        for (id, thread) in after {
            let at = (path.to_string(), id.clone());
            let key = request_key(path, id, thread);
            let known = now.threads.get(&at).is_some_and(|r| r.key == key);
            let same = before.get(id).is_some_and(|was| {
                let said = |c: &Comment| (c.id.clone(), c.body.clone(), c.to_claude);
                was.status == thread.status
                    && thread
                        .last_here()
                        .is_none_or(|l| was.comments.iter().any(|c| said(c) == said(l)))
            });
            if !thread.needs_claude() {
                // Opened again, it is a request again.
                now.given.remove(&key);
            }
            if thread.needs_claude() && (known || !same) {
                let artboard = thread.anchor.artboard.clone();
                now.threads.insert(
                    at,
                    PostedRequest {
                        path: path.into(),
                        thread: id.clone(),
                        repair: None,
                        artboard,
                        key,
                    },
                );
            } else {
                now.threads.remove(&at);
            }
        }
        self.write(&mut now);
    }

    /// A person asked to repair `file` in the design or the board at `path`.
    pub(crate) fn ask_to_repair(&self, path: &str, file: &str) {
        let mut now = self.now.lock().unwrap();
        now.asked += 1;
        let key = json!([path, "repair", std::process::id(), now.asked]).to_string();
        let request = PostedRequest {
            path: path.into(),
            thread: String::new(),
            repair: Some(file.into()),
            artboard: None,
            key,
        };
        now.repairs.insert(path.into(), request);
        self.write(&mut now);
    }

    /// Where the request `key` stands: `seen` once a tool gave it to Claude, `waiting` while
    /// Claude listens, and otherwise `away`.
    pub(crate) fn asked(&self, path: &str, key: &str) -> &'static str {
        let now = self.now.lock().unwrap();
        if now.given.contains(key) {
            return "seen";
        }
        drop(now);
        if self.is_heard(path) { "waiting" } else { "away" }
    }

    /// Whether Claude listens for what is asked in the design or the board at `path`.
    pub(crate) fn is_heard(&self, path: &str) -> bool {
        let awaited = self.now.lock().unwrap().awaited(path);
        awaited || self.state_dir.as_deref().is_some_and(crate::listen::is_heard)
    }

    /// The repairs that were asked for.
    pub(crate) fn repairs(&self) -> Vec<PostedRequest> {
        self.now.lock().unwrap().repairs.values().cloned().collect()
    }

    /// Nothing is left to repair there.
    pub(crate) fn repaired(&self, request: &PostedRequest) {
        let mut now = self.now.lock().unwrap();
        if now.repairs.get(&request.path) == Some(request) {
            now.repairs.remove(&request.path);
            self.write(&mut now);
        }
    }

    /// A tool gave these requests to Claude.
    pub(crate) fn given(&self, keys: impl IntoIterator<Item = String>) {
        let mut now = self.now.lock().unwrap();
        now.given.extend(keys);
        self.write(&mut now);
    }

    /// Claude waits in await_requests, which gives it the requests itself, until this is dropped.
    pub(crate) fn wait(&self, path: Option<&str>) -> Wait<'_> {
        let path = path.map(String::from);
        let mut now = self.now.lock().unwrap();
        now.waits.push(path.clone());
        self.write(&mut now);
        Wait { posted: self, path }
    }

    /// Write the file when what it says changed. Failing to only means that Claude is not woken.
    fn write(&self, now: &mut Now) {
        let Some(state_dir) = &self.state_dir else { return };
        let waiting = now
            .threads
            .values()
            .chain(now.repairs.values())
            .filter(|r| !now.given.contains(&r.key) && !now.awaited(&r.path));
        let file = PostedFile { pid: std::process::id(), requests: waiting.cloned().collect() };
        if now.written.as_ref() == Some(&file) {
            return;
        }
        let Some(claude) = Process::claude() else { return };
        let path = posted_file(state_dir, &claude);
        let made = std::fs::create_dir_all(path.parent().unwrap_or(state_dir))
            .and_then(|()| canvas_engine::lock::ensure_gitignore(state_dir));
        let bytes = serde_json::to_vec(&file).unwrap_or_default();
        if made.is_ok() && write_atomic(&path, &bytes).is_ok() {
            now.written = Some(file);
        }
    }
}

pub(crate) struct Wait<'a> {
    posted: &'a Posted,
    path: Option<String>,
}

impl Drop for Wait<'_> {
    fn drop(&mut self) {
        let mut now = self.posted.now.lock().unwrap();
        if let Some(at) = now.waits.iter().position(|w| *w == self.path) {
            now.waits.swap_remove(at);
        }
        self.posted.write(&mut now);
    }
}
