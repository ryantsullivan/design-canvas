//! The plugin's Claude Code hooks, run as `design-canvas-engine hook <event>` with the hook's JSON on
//! stdin. They read the project's files only, never the running engine, so a hook answers in a
//! moment and works whether or not the canvas is open. What they print is told to Claude; with
//! nothing worth saying they print nothing.
//!
//! - `session-start` says when the install is incomplete, and which requests wait in the canvas.
//! - `prompt-submit` announces requests from the canvas, once per session and last comment.
//! - `post-tool-use` checks the artboard, also against its kit, the `canvas.json` or the `board.jsonl`
//!   that a Write or Edit changed.
//! - `listen` waits in the background and wakes Claude for a request ([`crate::listen`]).

use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use std::path::Path;
use std::time::Duration;

use canvas_engine::asks::with_prompt;
use canvas_engine::docs::write_atomic;
use canvas_engine::process::Process;
use design_check::{Finding, Severity};
use design_model::{Board, Manifest, artboard_file, is_plain_id};
use serde_json::{Value, json};

use crate::boards;
use crate::check;
use crate::code;
use crate::explorations::with_saved;
use crate::kit::Kits;
use crate::listen::asked_to_repair;
use crate::module::design_path;
use crate::posted::request_key;
use crate::repair::broken_at;
use crate::store::{MANIFEST, inside, read_source, read_threads};
use crate::tools::find_all_within;

/// The most hook input read. A Write carries the whole file it wrote.
const MAX_INPUT: u64 = 32 * 1024 * 1024;
/// The most problems told after one edit, so a rough draft does not flood the session.
const MAX_PROBLEMS: usize = 6;
/// The most characters of a path or a problem told in a sentence.
const MAX_TEXT: usize = 500;

/// The most characters of a folder's name, and the most names in one list.
const MAX_NAME: usize = 120;
const MAX_NAMED: usize = 5;
/// How long to look for designs, so that a very large project does not hold up a prompt.
const WALK: Duration = Duration::from_secs(2);
/// The sessions whose announcements are remembered.
const MAX_SESSIONS: usize = 8;

/// Run the hook named on the command line, print its answer and return its exit code. A hook never
/// fails the session: input it cannot read is ignored.
pub fn main(event: &str, root: &Path, state_dir: &Path, web: Option<&Path>, kits: &Kits) -> i32 {
    let mut text = String::new();
    let _ = std::io::stdin().take(MAX_INPUT).read_to_string(&mut text);
    let input: Value = serde_json::from_str(&text).unwrap_or_default();
    if event == "listen" {
        // Code 2 wakes Claude with what is on stderr.
        return crate::listen::listen(&input, state_dir).map_or(0, |text| {
            eprintln!("{text}");
            2
        });
    }
    if event == "prompt-submit" {
        crate::claudes::asked(state_dir);
    }
    let answer = match event {
        "session-start" => session_start(&input, root, state_dir, web, kits),
        "prompt-submit" => {
            let waits = announce(&input, root, state_dir, false);
            // What was asked on the page of all files, where this session cannot be woken for it. It counts
            // as given from here on, so it comes last: a hook that takes too long is stopped.
            let home = Process::of_hook().and_then(|claude| with_prompt(root, &claude));
            let said: Vec<_> = home.into_iter().chain(waits).collect();
            let said = (!said.is_empty()).then(|| said.join("\n\n"));
            said.map(|text| {
                json!({
                    "hookSpecificOutput": { "hookEventName": "UserPromptSubmit", "additionalContext": text },
                })
            })
        }
        "post-tool-use" => post_tool_use(&input, root, kits),
        _ => None,
    };
    if let Some(answer) = answer {
        println!("{answer}");
    }
    0
}

fn session_start(
    input: &Value,
    root: &Path,
    state_dir: &Path,
    web: Option<&Path>,
    kits: &Kits,
) -> Option<Value> {
    let mut missing = Vec::new();
    if !web.is_some_and(|web| web.join("index.html").is_file()) {
        missing.push("the canvas page (`web/`)");
    }
    if !kits.has_starter() {
        missing.push("some or all of the starter kit (`starter-kit/kit/`)");
    }
    let mut out = json!({});
    let mut said = Vec::new();
    if !missing.is_empty() {
        let text = format!(
            "This design-canvas install is incomplete: {} {} missing. Reinstall or update the plugin.",
            missing.join(" and "),
            if missing.len() == 1 { "is" } else { "are" }
        );
        out["systemMessage"] = json!(text);
        said.push(text);
    }
    // Told afresh whatever this session heard before: a resumed or compacted one may have lost it.
    said.extend(announce(input, root, state_dir, true));
    if said.is_empty() {
        return None;
    }
    out["hookSpecificOutput"] =
        json!({ "hookEventName": "SessionStart", "additionalContext": said.join("\n") });
    Some(out)
}

/// The requests that this session has not heard of, or nothing. It says where they are and not what
/// they ask: get_feedback returns the words, marked with who wrote them.
fn announce(input: &Value, root: &Path, state_dir: &Path, afresh: bool) -> Option<String> {
    let session = input["session_id"].as_str().unwrap_or("");
    let file = state_dir.join("announced.json");
    let mut sessions: Vec<(String, BTreeSet<String>)> =
        std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let before = match sessions.iter().position(|(id, _)| id == session) {
        Some(i) => sessions.remove(i).1,
        None => BTreeSet::new(),
    };
    let told = |key: &str| !afresh && before.contains(key);

    let designs = with_saved(root, find_all_within(root, WALK));
    let (mut now, mut fresh, mut lines) = (BTreeSet::new(), Vec::new(), Vec::new());
    for design in &designs {
        let (threads, problems) = read_threads(root, design);
        for (id, why) in problems {
            let key = json!([design, id, "problem", why]).to_string();
            if !told(&key) {
                lines.push(format!("In `{}`, `comments/{id}.json` cannot be read.", name(design)));
            }
            now.insert(key);
        }
        for (id, thread) in threads.iter().filter(|(_, thread)| thread.needs_claude()) {
            let key = request_key(design, id, thread);
            if !told(&key) {
                fresh.push((design.as_str(), thread.anchor.artboard.clone()));
            }
            now.insert(key);
        }
    }
    let mut repairs = crate::listen::repairs(state_dir);
    repairs.retain(|r| broken_at(root, &r.path).is_some());
    now.extend(repairs.iter().map(|r| r.key.clone()));
    let to_repair: Vec<_> = repairs.iter().filter(|r| !told(&r.key)).collect();
    if !to_repair.is_empty() {
        lines.push(asked_to_repair(&to_repair));
    }
    if now != before {
        // Keys of requests since answered go, so the file stays small.
        sessions.push((session.to_string(), now));
        let extra = sessions.len().saturating_sub(MAX_SESSIONS);
        sessions.drain(..extra);
        // Failing to keep this only means that it is said again.
        if std::fs::create_dir_all(state_dir).is_ok() {
            let _ = canvas_engine::lock::ensure_gitignore(state_dir);
            let _ = write_atomic(&file, &serde_json::to_vec(&sessions).unwrap_or_default());
        }
    }
    if !fresh.is_empty() {
        let at: Vec<_> = fresh.iter().map(|(design, board)| (*design, board.as_deref())).collect();
        lines.push(format!(
            "In the canvas, {}\nget_feedback returns what they say, and reply answers each.",
            places(&at)
        ));
    }
    (!lines.is_empty()).then(|| lines.join("\n"))
}

/// How many comments wait for Claude and where, given the design and the artboard of each.
pub(crate) fn places(requests: &[(&str, Option<&str>)]) -> String {
    let mut designs: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
    for (design, artboard) in requests {
        designs.entry(design).or_default().extend(artboard);
    }
    // Anyone can have written the file, and an artboard's id is no place for a message.
    let some = |names: Vec<String>| match names.len().saturating_sub(MAX_NAMED) {
        0 => names.join(", "),
        more => format!("{} and {more} more", names[..MAX_NAMED].join(", ")),
    };
    let designs = designs.iter().map(|(design, artboards)| {
        let boards = artboards.iter().filter(|id| is_plain_id(id));
        let boards: Vec<_> = boards.map(|id| format!("`{id}`")).collect();
        match boards.is_empty() {
            true => format!("`{}`", name(design)),
            false => format!("`{}` (on {})", name(design), some(boards)),
        }
    });
    let designs = some(designs.collect());
    match requests.len() {
        1 => format!("1 comment waits for you in {designs}."),
        n => format!("{n} comments wait for you in {designs}."),
    }
}

fn post_tool_use(input: &Value, given_root: &Path, kits: &Kits) -> Option<Value> {
    let root = given_root.canonicalize().ok()?;
    let given = given_root.join(input["tool_input"]["file_path"].as_str()?);
    // The path as it was given comes first, since the tools open a design by that name even when it
    // is a link. Where a link leads is next, for one whose own name says nothing of a design.
    let named = given.strip_prefix(given_root).or_else(|_| given.strip_prefix(&root));
    let named = named.ok().map(|path| root.join(path));
    let real = given.parent()?.canonicalize().ok()?.join(given.file_name()?);
    let file = named.into_iter().chain([real]).find(|file| design_of(&root, file).is_some())?;
    let text = checked(&root, &file, kits)?;
    Some(json!({
        "hookSpecificOutput": { "hookEventName": "PostToolUse", "additionalContext": text },
    }))
}

/// The path of the design that `file` would belong to, if it is a file that the hook checks. Only
/// where the tools can open one, which is not the project's own folder or a hidden one.
fn design_of(root: &Path, file: &Path) -> Option<String> {
    let parent = file.parent()?;
    let folder = if file.file_name()? == MANIFEST || file.file_name()? == boards::FILE {
        parent
    } else if parent.file_name()? == "artboards" && file.extension()? == "tsx" {
        parent.parent()?
    } else {
        return None;
    };
    design_path(folder.strip_prefix(root).ok()?.to_str()?).ok()
}

/// What is wrong with the design file just edited, or nothing when it is fine or not a design's.
fn checked(root: &Path, file: &Path, kits: &Kits) -> Option<String> {
    let design = design_of(root, file)?;
    let (folder, design) = (&root.join(&design), plain(&design));
    let is_manifest = file.file_name()? == MANIFEST;
    file.symlink_metadata().ok()?;
    if file.file_name()? == boards::FILE {
        return board_checked(root, file, &design);
    }
    let manifest = folder.join(MANIFEST);
    if !inside(root, &manifest) {
        return None;
    }
    let bytes = std::fs::read(manifest).ok()?;
    let manifest = match Manifest::read(&bytes) {
        Ok(manifest) => manifest,
        // Another tool can have a `canvas.json` of its own, so only a design's is spoken for.
        Err(_) if !folder.join("artboards").is_dir() => return None,
        Err(e) => {
            return Some(format!(
                "The design in `{design}` cannot be opened after this edit: {}. An open canvas keeps \
                 its last good copy until `{MANIFEST}` is fixed.",
                plain(e.to_string().trim_end_matches('.'))
            ));
        }
    };
    if is_manifest {
        let mut problems = manifest.problems();
        let files = manifest.artboards.iter().map(|a| artboard_file(&a.id));
        let gone = files.filter(|file| !folder.join(file).exists());
        problems.extend(gone.map(|file| format!("`{file}` is missing.")));
        return list(&format!("In `{design}/{MANIFEST}`:"), problems);
    }

    let id = file.file_stem()?.to_string_lossy();
    let name = format!("{design}/artboards/{}.tsx", plain(&id));
    let Some(artboard) = manifest.artboard(&id) else {
        let fix = if is_plain_id(&id) {
            "Add it with add_artboard, giving this `id` and no `source`: it takes on the code in the file."
        } else {
            "An artboard's id is lowercase letters, digits and hyphens, so rename the file first."
        };
        return Some(format!(
            "`{name}` is not listed in `artboards` in `{design}/{MANIFEST}`, so it is not on the \
             canvas. {fix}"
        ));
    };
    let source = match read_source(root, &folder.join(artboard_file(&id))) {
        Ok(source) => source?,
        Err(e) => return Some(format!("In `{design}`, {}.", plain(&e.to_string()))),
    };
    let found = code::check(root, folder, &id, &source);
    let place = |p: code::Problem| format!("Line {}, column {}: {}", p.line, p.column, p.message);
    if found.errors.is_empty() {
        let (kit, kit_problem) = kits.rules(&manifest.kit);
        let findings = check::artboard(&kit, artboard, &source);
        let (errors, warnings): (Vec<_>, Vec<_>) =
            findings.into_iter().partition(|f| f.severity == Severity::Error);
        let say = |f: Finding| {
            let at = f.line.map_or(String::new(), |line| format!("Line {line}: "));
            let kind = if f.severity == Severity::Error { "error" } else { "warning" };
            format!("{at}{} ({}, {kind})", f.message, f.rule)
        };
        // The list is cut short, so the errors come first.
        let errors = errors.into_iter().map(say);
        let warnings = found.warnings.into_iter().map(place).chain(warnings.into_iter().map(say));
        let said: Vec<String> = errors.chain(warnings).collect();
        let intro = format!("`{name}` compiles, and this was found in it:");
        // It comes even when nothing is found, which would read as an artboard that follows its kit.
        return list(&intro, kit_problem.into_iter().chain(said).collect());
    }
    let intro = format!("`{name}` does not draw until these errors are fixed:");
    list(&intro, found.errors.into_iter().map(place).collect())
}

/// What is wrong with a `board.jsonl` just edited. Another tool can have a file of that name, so one
/// that cannot be read is spoken for only when it says it is a board.
fn board_checked(root: &Path, file: &Path, board: &str) -> Option<String> {
    if !inside(root, file) {
        return None;
    }
    let bytes = std::fs::read(file).ok()?;
    match Board::read(&bytes) {
        Ok(read) => list(&format!("In `{board}/{}`:", boards::FILE), read.problems()),
        Err(_) if !String::from_utf8_lossy(&bytes).contains("\"board\"") => None,
        Err(e) => Some(format!(
            "The board in `{board}` cannot be opened after this edit: {}. An open canvas keeps its \
             last good copy until `{}` is fixed.",
            plain(e.to_string().trim_end_matches('.')),
            boards::FILE
        )),
    }
}

/// Problems as a short list, or nothing when there are none.
fn list(intro: &str, problems: Vec<String>) -> Option<String> {
    if problems.is_empty() {
        return None;
    }
    let mut lines = vec![intro.to_string()];
    lines.extend(problems.iter().take(MAX_PROBLEMS).map(|p| format!("- {}", plain(p))));
    if problems.len() > MAX_PROBLEMS {
        lines.push(format!("- And {} more.", problems.len() - MAX_PROBLEMS));
    }
    Some(lines.join("\n"))
}

/// Text from a file, on one line and not too long. Names and messages can hold what other people
/// wrote, and a line break would let that pass for a message of the plugin's own.
fn plain(text: &str) -> String {
    let mut out: String =
        text.chars().map(|c| if breaks(c) { ' ' } else { c }).take(MAX_TEXT).collect();
    if text.chars().count() > MAX_TEXT {
        out.push('…');
    }
    out
}

/// A design's folder as it may stand in a sentence, since a folder can be named anything.
pub(crate) fn name(path: &str) -> String {
    plain(path).chars().filter(|c| *c != '`').take(MAX_NAME).collect()
}

/// Whether `c` ends a line, or changes the order the text around it is read in.
fn breaks(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{061c}' | '\u{2028}' | '\u{2029}' | '\u{200e}' | '\u{200f}')
        || ('\u{202a}'..='\u{202e}').contains(&c)
        || ('\u{2066}'..='\u{2069}').contains(&c)
}
