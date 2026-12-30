//! The listening hook. In the background (`asyncRewake`), it waits for a comment that a person sends
//! to Claude in this session's page, then exits with code 2, which wakes the session even when it is
//! idle. Claude Code starts one with the session, with each prompt and when a turn ends, so listening
//! needs no command. A design tool starts one too, so a turn that is interrupted leaves the session
//! listening.
//!
//! One listener runs for each Claude process, and a newer one takes over from an older one. Its file,
//! `.design-canvas/listeners/<Claude's process>.json`, also holds what it has woken Claude for, so
//! no request wakes Claude twice. The next prompt still tells of one that was not answered.

use std::collections::BTreeSet;
use std::fs::File;
use std::path::{Path, PathBuf};
use std::time::Duration;

use canvas_engine::asks::Listening;
use canvas_engine::docs::write_atomic;
use canvas_engine::process::Process;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::hooks::{name, places};
use crate::posted::{PostedFile, PostedRequest, posted_file};

/// How often it looks. A request counts once two looks in a row find the same ones, so several
/// comments sent together wake Claude once.
const LOOK: Duration = Duration::from_millis(700);

#[derive(Default, Serialize, Deserialize)]
struct Listener {
    /// The process that listens, or 0 when none does.
    pid: u32,
    /// The keys of the requests that Claude was woken for and that still wait.
    woken: BTreeSet<String>,
    /// Whether it stopped because it woke Claude.
    #[serde(default)]
    woke: bool,
}

/// Wait for a request, and return what to tell Claude, or nothing when this listener is not needed.
pub fn listen(input: &Value, state_dir: &Path) -> Option<String> {
    let given = std::env::var("CLAUDE_PID").ok().and_then(|pid| pid.parse().ok());
    let claude = given.and_then(Process::find).or_else(Process::claude)?;
    let env = |name: &str| std::env::var(name).unwrap_or_default();
    let attended = env("CLAUDE_CODE_SESSION_ATTENDED") == "1";
    let ci = env("CI") == "true" || env("GITHUB_ACTIONS") == "true";
    if !stays_open(&env("CLAUDE_CODE_ENTRYPOINT"), attended, ci, claude.args().as_deref()) {
        return None;
    }

    let posted = posted_file(state_dir, &claude);
    let file = state_dir.join(format!("listeners/{claude}.json"));
    let me = std::process::id();
    std::fs::create_dir_all(file.parent()?).ok()?;
    canvas_engine::lock::ensure_gitignore(state_dir).ok()?;
    for folder in ["posted", "listeners"] {
        prune(&state_dir.join(folder));
    }
    {
        let _lock = lock(&file)?;
        let before: Listener = read(&file).unwrap_or_default();
        if input["hook_event_name"] == "PostToolUse" && Process::find(before.pid).is_some() {
            return None;
        }
        write(&file, &Listener { pid: me, woken: before.woken, woke: false })?;
    }

    // Requests from the page of all files, which every canvas looks for and one of them gets.
    let session = canvas_engine::process::Process::find(claude.pid)?;
    let mut home = Listening::new(state_dir.parent()?, &session, input);
    let mut last: Vec<PostedRequest> = Vec::new();
    while claude.is_running() {
        let waiting = read_posted(&posted).map(|p| p.requests).unwrap_or_default();
        {
            let _lock = lock(&file)?;
            let mut listener: Listener = read(&file).filter(|l: &Listener| l.pid == me)?;
            let before = listener.woken.len();
            // One that stopped waiting and waits again is new.
            listener.woken.retain(|key| waiting.iter().any(|r| r.key == *key));
            let fresh: Vec<_> =
                waiting.into_iter().filter(|r| !listener.woken.contains(&r.key)).collect();
            if !fresh.is_empty() && fresh == last {
                listener.woken.extend(fresh.iter().map(|r| r.key.clone()));
                // One that cannot be noted would wake Claude again and again.
                write(&file, &Listener { pid: 0, woke: true, ..listener })?;
                crate::claudes::asked(state_dir);
                return Some(wake(&fresh));
            }
            if listener.woken.len() != before {
                write(&file, &listener)?;
            }
            last = fresh;
            if let Some(asked) = home.heard() {
                // It is noted as told already, so Claude hears of it whatever happens to this file.
                let _ = write(&file, &Listener { pid: 0, woke: true, ..listener });
                crate::claudes::asked(state_dir);
                return Some(asked);
            }
        }
        std::thread::sleep(LOOK);
    }
    prune(&state_dir.join("listeners"));
    None
}

/// How long a listener that woke Claude counts as listening: the next one starts with what Claude does
/// then, unless the person stops it first.
const WAKING: Duration = Duration::from_secs(60);

/// Whether this session listens for requests, or was woken by one a moment ago.
pub(crate) fn is_heard(state_dir: &Path) -> bool {
    let Some(claude) = Process::claude() else { return false };
    let file = state_dir.join(format!("listeners/{claude}.json"));
    let changed = || std::fs::metadata(&file).ok()?.modified().ok()?.elapsed().ok();
    read(&file).is_some_and(|l: Listener| {
        Process::find(l.pid).is_some() || (l.woke && changed().is_none_or(|since| since < WAKING))
    })
}

/// Held while the file is read and written, so an older listener that wakes Claude and a newer one
/// that takes over do not undo each other.
fn lock(file: &Path) -> Option<File> {
    let held = File::create(file.with_extension("lock")).ok()?;
    held.lock().ok()?;
    Some(held)
}

/// Which files a person asked to repair, as a sentence, and how.
pub(crate) fn asked_to_repair(repairs: &[&PostedRequest]) -> String {
    let files = repairs.iter().map(|r| {
        let file = r.repair.as_deref().unwrap_or_default();
        format!("`{}/{file}`", name(&r.path))
    });
    format!(
        "In the canvas, the person asks you to repair what cannot be opened: {}. get_feedback says \
         what is wrong, under `repairs`. Change only that, and lose nothing that is in the file.",
        files.collect::<Vec<_>>().join(", ")
    )
}

/// The repairs that a person asked for in the page of this session.
pub(crate) fn repairs(state_dir: &Path) -> Vec<PostedRequest> {
    let given = std::env::var("CLAUDE_PID").ok().and_then(|pid| pid.parse().ok());
    let claude = given.and_then(Process::find).or_else(Process::claude);
    let posted = claude.and_then(|claude| read_posted(&posted_file(state_dir, &claude)));
    let requests = posted.map(|posted| posted.requests).unwrap_or_default();
    requests.into_iter().filter(|r| r.repair.is_some()).collect()
}

/// What Claude is told when it wakes: how many wait and where, and not what they say, since the tool
/// returns the words with who wrote them.
fn wake(requests: &[PostedRequest]) -> String {
    let (repairs, requests): (Vec<_>, Vec<_>) = requests.iter().partition(|r| r.repair.is_some());
    let mut said = String::from("design-canvas: this is not an error. ");
    if !repairs.is_empty() {
        said.push_str(&asked_to_repair(&repairs));
        said.push_str(" Say no more than one short line in the session.");
    }
    if requests.is_empty() {
        return said;
    }
    if !repairs.is_empty() {
        said.push('\n');
    }
    let at: Vec<_> = requests.iter().map(|r| (r.path.as_str(), r.artboard.as_deref())).collect();
    let ids: Vec<_> = requests.iter().map(|r| format!("`{}`", r.thread)).collect();
    let (threads, each) = if ids.len() == 1 { ("thread", "it") } else { ("threads", "each") };
    said + &format!(
        "In the canvas, {}\nget_feedback returns what is said in \
         the {threads} {}. Do what {each} asks of the design, answer {each} in its thread with reply, \
         and leave the thread open. The tool can also return comments that did not come from this \
         session's page: leave those until the person's next message. Say no more than one short \
         line in the session.",
        places(&at),
        ids.join(", ")
    )
}

/// Whether Claude Code stays open after a turn, so that it can be woken. Desktop apps, editors and
/// background sessions do. A run that ends with its answer would wait for the listener, and so would
/// a program that sends one message, which cannot be told from one that sends more: there the
/// requests wait for the next prompt.
fn stays_open(entry: &str, attended: bool, ci: bool, args: Option<&[String]>) -> bool {
    let args = args.unwrap_or_default();
    let has = |name: &str| args.iter().any(|arg| arg == name);
    let streams = has("--input-format=stream-json")
        || args.windows(2).any(|pair| pair == ["--input-format", "stream-json"]);
    // First, since a run started from an attended session can inherit what says so.
    if !streams && (has("-p") || has("--print")) {
        return false;
    }
    if has("--sdk-url") || args.iter().any(|arg| arg.starts_with("--sdk-url=")) {
        return true;
    }
    // Claude Code itself changes `cli` to `sdk-cli` in print mode.
    entry.is_empty() || entry == "cli" || attended || !(entry.starts_with("sdk") || ci)
}

fn read<T: DeserializeOwned>(file: &Path) -> Option<T> {
    serde_json::from_slice(&std::fs::read(file).ok()?).ok()
}

/// What the running engine of this session has, or nothing when it has opened no design.
fn read_posted(file: &Path) -> Option<PostedFile> {
    read(file).filter(|posted: &PostedFile| Process::find(posted.pid).is_some())
}

fn write(file: &Path, listener: &Listener) -> Option<()> {
    write_atomic(file, &serde_json::to_vec(listener).ok()?).ok()
}

/// Remove the files of Claude processes that have ended.
fn prune(folder: &Path) {
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path());
    let ended = |file: &PathBuf| {
        // Up to the first dot, since a file being written has a longer name.
        let name = file.file_name().and_then(|name| name.to_str()).unwrap_or_default();
        Process::has_ended(name.split('.').next().unwrap_or_default())
    };
    for file in files.filter(ended) {
        let _ = std::fs::remove_file(file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_session_that_stays_open_is_listened_for() {
        let of = |entry, ci, list: &str| {
            let args: Vec<_> = list.split(' ').map(String::from).collect();
            stays_open(entry, false, ci, Some(&args))
        };
        assert!(of("cli", true, "claude"));
        assert!(of("claude-desktop", false, "claude -p --input-format stream-json"));
        assert!(of("sdk-cli", false, "claude --sdk-url=wss://a.example"));
        assert!(!of("sdk-cli", false, "claude -p hello"));
        assert!(!of("other", false, "claude --print hello"));
        assert!(!of("sdk-ts", false, "claude --input-format stream-json"));
        assert!(!of("a-ci-action", true, "claude --input-format stream-json"));
        assert!(!of("other", false, "claude -p hello --output-format stream-json"));
        assert!(stays_open("sdk-cli", true, false, None));
        assert!(!stays_open("sdk-cli", true, false, Some(&["claude".into(), "-p".into()])));
        assert!(!stays_open("sdk-cli", false, false, None));
    }
}
