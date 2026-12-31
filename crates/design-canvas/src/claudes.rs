//! What Claude changed directly, to take back one request at a time. A person's own undo is in the page
//! and never touches it. Suggestions wait in the design, so taking them back takes the suggestion away.
//!
//! A step holds what each thing was before it and after it. Taking it back puts the old one in place of the
//! new one, and leaves what the person did beside it. What the person changed since stays as they have it.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use canvas_engine::docs::LiveDoc;
use canvas_engine::yrs::{Doc, Map, ReadTxn, Transact, TransactionMut, WriteTxn};
use serde_json::Value;

use crate::boards::live::{BOARD, ITEMS};
use crate::code;
use crate::live::{
    self, ARTBOARDS, CANVAS, FLOWS, NOTES, REFERENCES, SOURCES, SUGGESTIONS, TWEAKS,
};
use crate::store::id_of;
use crate::suggest::{merge_source, with_ids_of};
use crate::words::{said, tidy, tweaks};

/// What a request can change. Comments and the review state are records, so they stay.
const CONTENT: [&str; 10] =
    [ARTBOARDS, BOARD, CANVAS, FLOWS, ITEMS, NOTES, REFERENCES, SOURCES, SUGGESTIONS, TWEAKS];

/// After this long without a change the next one counts as another request, where no hook says so.
const APART: Duration = Duration::from_secs(300);

/// The file that is written whenever Claude is given something new to do.
fn marker(state_dir: &Path) -> PathBuf {
    state_dir.join("asked")
}

/// Claude was given something new to do. Only an engine that ran here has a use for it.
pub(crate) fn asked(state_dir: &Path) {
    if state_dir.is_dir() {
        let _ = std::fs::write(marker(state_dir), std::process::id().to_string());
    }
}

/// This many requests can be taken back.
const KEPT: usize = 100;

/// What a change of Claude's does.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Makes {
    /// It changes what is on the canvas.
    Content,
    /// It only suggests, or takes a suggestion back.
    Suggestions,
    /// Nothing that can be taken back, such as an answer to a comment.
    Nothing,
}

impl Makes {
    /// `content` and `suggestions` say what of each is another than before.
    pub(crate) fn of(content: bool, suggestions: bool) -> Self {
        match (content, suggestions) {
            (true, _) => Self::Content,
            (false, true) => Self::Suggestions,
            (false, false) => Self::Nothing,
        }
    }
}

/// One thing in the document, by map and key.
type Name = (&'static str, String);
type Texts = BTreeMap<Name, String>;

/// What a thing was and what it became. Nothing is one that is not there.
struct Change {
    before: Option<String>,
    after: Option<String>,
}

struct Request {
    changes: BTreeMap<Name, Change>,
    /// When Claude last changed something for it.
    at: Instant,
    /// What the person has made of what it changed, when that is all that is left to take back. It is
    /// passed over as long as that is so.
    kept: Texts,
}

impl Request {
    fn is_open(&self, now: &Texts) -> bool {
        self.kept.is_empty() || self.kept.iter().any(|(name, text)| now.get(name) != Some(text))
    }
}

struct Steps {
    /// The document that is open. One that was closed and opened again is another one.
    open: u64,
    undo: Vec<Request>,
    redo: Vec<Request>,
    /// Whether the next change goes with the last request.
    joins: bool,
    /// The request that the last change was made for, and when that was.
    of: (Option<SystemTime>, Instant),
    /// What the last change did.
    makes: Makes,
}

/// What came of taking a request back.
#[derive(Debug, PartialEq)]
pub(crate) enum Step {
    /// How many of each went from the canvas and came to it, and how many things stayed since the person
    /// changed the same in them.
    Done {
        went: Counts,
        came: Counts,
        kept: usize,
        /// What was there before and after, in sentences: which of it is as it was.
        back: Vec<String>,
    },
    /// The person changed the same in all that the last request did, so it stays.
    Kept,
    /// The last request left nothing to take back, such as a suggestion that was already answered.
    Spent,
    Nothing,
}

#[derive(Clone)]
pub(crate) struct Claudes {
    state_dir: PathBuf,
    steps: Arc<Mutex<HashMap<String, Steps>>>,
}

impl Claudes {
    pub(crate) fn new(state_dir: PathBuf) -> Self {
        Self { state_dir, steps: Default::default() }
    }

    /// A document was filled from its files. One that was open before under the same name is let go, as
    /// nobody has it any longer.
    pub(crate) fn opened(&self, key: &str, doc: &Doc) {
        let steps = Steps {
            open: id_of(doc),
            undo: Vec::new(),
            redo: Vec::new(),
            joins: false,
            of: (None, Instant::now()),
            makes: Makes::Nothing,
        };
        self.steps.lock().unwrap().insert(key.into(), steps);
    }

    /// Claude is about to change `live`. Nothing is taken back until the turn is over, so it has to
    /// begin before the transaction and end after it.
    pub(crate) fn turn(&self, live: &LiveDoc) -> Turn<'_> {
        let asked = std::fs::metadata(marker(&self.state_dir)).and_then(|m| m.modified()).ok();
        let mut all = self.steps.lock().unwrap();
        if let Some(steps) = all.get_mut(&live.key) {
            if steps.of.0 != asked || (asked.is_none() && steps.of.1.elapsed() > APART) {
                steps.joins = false;
            }
            steps.of = (asked, Instant::now());
        }
        Turn { all, key: live.key.clone() }
    }

    /// How long ago Claude made what would be taken back next, or nothing when there is none. And
    /// whether there is something to make again.
    pub(crate) fn steps(&self, live: &LiveDoc) -> (Option<Duration>, bool) {
        let all = self.steps.lock().unwrap();
        let steps = all.get(&live.key).filter(|steps| steps.open == id_of(live.doc()));
        steps.map_or((None, false), |Steps { undo, redo, .. }| {
            let now = texts(&live.doc().transact());
            let last = undo.iter().rfind(|request| request.is_open(&now));
            (last.map(|r| r.at.elapsed()), redo.iter().any(|request| request.is_open(&now)))
        })
    }

    /// Take back what Claude changed for its last request, or make it again.
    pub(crate) fn step(&self, live: &LiveDoc, again: bool) -> Step {
        let mut all = self.steps.lock().unwrap();
        let steps = all.get_mut(&live.key).filter(|steps| steps.open == id_of(live.doc()));
        let Some(Steps { undo, redo, joins, .. }) = steps else { return Step::Nothing };
        // What Claude does next is a step of its own.
        *joins = false;
        let (from, to) = if again { (redo, undo) } else { (undo, redo) };
        let mut txn = live.doc().transact_mut();
        let now = texts(&txn);
        let Some(at) = from.iter().rposition(|request| request.is_open(&now)) else {
            return Step::Nothing;
        };
        let (plan, kept) = plan(&from[at].changes, &now);
        if plan.is_empty() && !kept.is_empty() {
            from[at].kept = kept;
            return Step::Kept;
        }
        let request = from.remove(at);
        if plan.is_empty() {
            return Step::Spent;
        }
        let changes: BTreeMap<_, _> = plan
            .into_iter()
            .map(|(name, after)| {
                put(&mut txn, &name, after.as_deref());
                (name.clone(), Change { before: now.get(&name).cloned(), after })
            })
            .collect();
        let count = |is: fn(&Change) -> bool| {
            THINGS.map(|(_, map)| changes.iter().filter(|((m, _), c)| *m == map && is(c)).count())
        };
        let (went, came) = (count(|c| c.after.is_none()), count(|c| c.before.is_none()));
        let back = as_before(&changes, &now);
        let at = if again { Instant::now() } else { request.at };
        to.push(Request { changes, at, kept: Texts::new() });
        Step::Done { went, came, kept: kept.len(), back }
    }
}

/// One change of Claude's, from before its transaction until after it.
pub(crate) struct Turn<'a> {
    all: MutexGuard<'a, HashMap<String, Steps>>,
    key: String,
}

impl Turn<'_> {
    /// Make the change. Suggestions are a step apart from what Claude changed itself, so taking back what
    /// was only suggested leaves the rest.
    pub(crate) fn write(
        &mut self,
        txn: &mut TransactionMut,
        makes: Makes,
        change: impl FnOnce(&mut TransactionMut),
    ) {
        let Some(steps) = self.all.get_mut(&self.key).filter(|_| makes != Makes::Nothing) else {
            return change(txn);
        };
        let was = texts(txn);
        change(txn);
        let is = texts(txn);
        if was == is {
            return;
        }
        let joins = steps.joins && steps.makes == makes;
        if !joins || steps.undo.is_empty() {
            if steps.undo.len() == KEPT {
                steps.undo.remove(0);
            }
            let at = Instant::now();
            steps.undo.push(Request { changes: BTreeMap::new(), at, kept: Texts::new() });
        }
        (steps.joins, steps.makes) = (true, makes);
        steps.redo.clear();
        let last = steps.undo.last_mut().expect("there is one now");
        last.at = Instant::now();
        last.kept.clear();
        for name in was.keys().chain(is.keys()).collect::<BTreeSet<_>>() {
            let (before, after) = (was.get(name).cloned(), is.get(name).cloned());
            if before == after {
                continue;
            }
            match last.changes.get_mut(name) {
                None => drop(last.changes.insert(name.clone(), Change { before, after })),
                Some(change) => {
                    // What the person did in between is no part of it.
                    if change.after != before {
                        change.before = merged(name, change, before.as_ref()).unwrap_or(before);
                    }
                    change.after = after;
                }
            }
        }
    }
}

/// What the person is told of a step, by what it is called in the answer.
pub(crate) const THINGS: [(&str, &str); 4] =
    [("artboards", ARTBOARDS), ("items", ITEMS), ("notes", NOTES), ("suggestions", SUGGESTIONS)];
pub(crate) type Counts = [usize; THINGS.len()];

/// More artboards than this are only counted.
const NAMED: usize = 3;
/// Longer words are not said again.
const SHORT: usize = 60;

/// What a step gave back to the artboards and the items that stay, in sentences for people.
fn as_before(changes: &BTreeMap<Name, Change>, now: &Texts) -> Vec<String> {
    let read = |text: &str| serde_json::from_str::<Value>(text).unwrap_or_default();
    let both = |change: &Change| Some((change.before.clone()?, change.after.clone()?));
    let one = |map: &'static str, id: &str| changes.get(&(map, id.to_string())).and_then(both);
    let ids = |maps: &[&str]| -> BTreeSet<&String> {
        let stays = |(_, c): &(&Name, &Change)| both(c).is_some();
        let on = changes.iter().filter(stays).filter(|((map, _), _)| maps.contains(map));
        on.map(|((_, id), _)| id).collect()
    };
    let name_of = |board: &Value, id: &str| match board["name"].as_str() {
        Some(name) if !name.is_empty() => name.to_string(),
        _ => id.to_string(),
    };

    let boards = ids(&[ARTBOARDS, SOURCES]);
    let mut all = Vec::new();
    if boards.len() > NAMED {
        all.push(format!("{} artboards are as they were.", boards.len()));
    }
    for id in boards.into_iter().take(if all.is_empty() { NAMED } else { 0 }) {
        let is = now.get(&(ARTBOARDS, id.clone())).map(|text| read(text)).unwrap_or_default();
        let mut parts = Vec::new();
        let mut name = name_of(&is, id);
        if let Some((was, to)) = one(ARTBOARDS, id).map(|(a, b)| (read(&a), read(&b))) {
            let (old, new) = (name_of(&was, id), name_of(&to, id));
            if old != new {
                all.push(format!("“{old}” is called “{new}” again."));
            }
            name = new;
            let moved = |keys: [&str; 2]| keys.iter().any(|key| was[key] != to[key]);
            parts.extend(moved(["width", "height"]).then_some("size"));
            parts.extend(moved(["x", "y"]).then_some("place"));
        }
        if let Some((was, to)) = one(SOURCES, id) {
            let words = |code: &str| code::read(id, code).map(|r| tidy(said(&r)));
            match (words(&was), words(&to)) {
                (Some(old), Some(new)) if old == new => {
                    // Not where in the file each of them is.
                    let made = |code: &str| {
                        let read = code::read(id, code)?;
                        let parts = tweaks(&read).map(|l| (l.path.clone(), l.value.clone()));
                        Some(parts.collect::<Vec<_>>())
                    };
                    parts.push(if made(&was) == made(&to) { "look" } else { "tweaks" });
                }
                (Some(was), Some(to)) => {
                    let gone = was.iter().filter(|w| !to.contains(w)).count();
                    let back: Vec<_> = to.iter().filter(|w| !was.contains(w)).collect();
                    match back[..] {
                        [words] if gone <= 1 && words.chars().count() <= SHORT => {
                            all.push(format!("“{name}” says “{words}” again."));
                        }
                        _ => parts.push("words"),
                    }
                }
                _ => parts.push("content"),
            }
        }
        if let Some((last, first)) = parts.split_last() {
            let list = if first.is_empty() {
                last.to_string()
            } else {
                format!("{} and {last}", first.join(", "))
            };
            all.push(format!("“{name}” has its old {list} back."));
        }
    }

    let items = ids(&[ITEMS]);
    let text =
        |id: &str| one(ITEMS, id).and_then(|(_, to)| Some(read(&to)["text"].as_str()?.to_string()));
    match items.iter().collect::<Vec<_>>()[..] {
        [] => {}
        [id] => all.push(
            match text(id).filter(|t| !t.trim().is_empty() && t.chars().count() <= SHORT) {
                Some(text) => format!(
                    "“{}” is as it was.",
                    text.split_whitespace().collect::<Vec<_>>().join(" ")
                ),
                None => "1 item is as it was.".into(),
            },
        ),
        ref more => all.push(format!("{} items are as they were.", more.len())),
    }
    all
}

/// All that a request can change, as it is now.
fn texts(txn: &impl ReadTxn) -> Texts {
    let mut all = Texts::new();
    for map in CONTENT {
        if map != SOURCES {
            all.extend(live::strings(txn, map).into_iter().map(|(key, text)| ((map, key), text)));
        }
    }
    let ids = txn.get_map(SOURCES).map(|map| map.keys(txn).map(String::from).collect::<Vec<_>>());
    for id in ids.unwrap_or_default() {
        if let Some(text) = live::source(txn, &id) {
            all.insert((SOURCES, id), text);
        }
    }
    all
}

fn put(txn: &mut TransactionMut, (map, key): &Name, text: Option<&str>) {
    let all = txn.get_or_insert_map(*map);
    match text {
        None => drop(all.remove(txn, key)),
        Some(text) if *map == SOURCES => live::set_source(txn, key, text),
        Some(text) => drop(all.insert(txn, key.as_str(), text)),
    }
}

/// What taking back `changes` makes of the things in them, and those that stay since the person changed
/// the same, as they are now.
fn plan(changes: &BTreeMap<Name, Change>, now: &Texts) -> (BTreeMap<Name, Option<String>>, Texts) {
    let (mut plan, mut kept) = (BTreeMap::new(), Texts::new());
    for (name, change) in changes {
        // What the person took away stays away.
        let is = now.get(name);
        if is.is_none() && change.after.is_some() {
            continue;
        }
        match merged(name, change, is) {
            Some(to) if to.as_ref() != is => drop(plan.insert(name.clone(), to)),
            Some(_) => {}
            None => drop(kept.insert(name.clone(), is.cloned().unwrap_or_default())),
        }
    }
    // An artboard that came with the request goes with its code, also when it was moved or renamed since,
    // and stays with it when the person wrote in it.
    for ((_, id), change) in changes.iter().filter(|((map, _), _)| *map == ARTBOARDS) {
        let (board, code) = ((ARTBOARDS, id.clone()), (SOURCES, id.clone()));
        if change.before.is_some() || change.after.is_none() {
            continue;
        }
        if kept.contains_key(&code) {
            plan.remove(&board);
            kept.remove(&board);
            keep_place(&mut plan, now, id);
        } else if kept.remove(&board).is_some() {
            plan.insert(board, None);
        }
    }
    (plan, kept)
}

/// An artboard that stays is not taken out of the order of all of them either.
fn keep_place(plan: &mut BTreeMap<Name, Option<String>>, now: &Texts, id: &str) {
    let name = (CANVAS, ARTBOARDS.to_string());
    let order = |text: &String| serde_json::from_str::<Vec<String>>(text).ok();
    let is = now.get(&name);
    let Some(Some(mut to)) = plan.get(&name).map(|to| to.as_ref().and_then(order)) else { return };
    let Some(at) = is.and_then(order).and_then(|now| now.iter().position(|i| i == id)) else {
        return;
    };
    if !to.iter().any(|i| i == id) {
        to.insert(at.min(to.len()), id.to_string());
    }
    if is.and_then(order).as_ref() == Some(&to) {
        plan.remove(&name);
    } else {
        plan.insert(name, Some(live::text_of(&to)));
    }
}

/// `now` with a change taken back, or nothing when the person changed the same.
fn merged(
    (map, key): &Name,
    Change { before, after }: &Change,
    now: Option<&String>,
) -> Option<Option<String>> {
    if now == after.as_ref() || now == before.as_ref() {
        return Some(before.clone());
    }
    let (after, now) = (after.as_ref()?, now?);
    if *map != SOURCES {
        return merge_json(after, now, before.as_deref());
    }
    match before {
        Some(before) => merge_source(key, after, now, before).map(Some),
        // An id that was only written down in it, as for a comment, is none of the person's words.
        None => (with_ids_of(key, now, after).0 == *now).then_some(None),
    }
}

/// `ours` with what `theirs` changed since `base`, field by field, or nothing when both changed one.
fn merge_json(base: &str, ours: &str, theirs: Option<&str>) -> Option<Option<String>> {
    let read = |text: &str| serde_json::from_str::<Value>(text).ok();
    let (was, now) = (read(base)?, read(ours)?);
    let Some(theirs) = theirs else { return (was == now).then_some(None) };
    let to = read(theirs)?;
    if now == was || now == to {
        return Some(Some(theirs.into()));
    }
    let all = match (was, now, to) {
        // Such as the order of the artboards: what came and went since stays so.
        (Value::Array(was), Value::Array(now), Value::Array(mut to)) => {
            to.retain(|one| !was.contains(one) || now.contains(one));
            let came: Vec<_> =
                now.into_iter().filter(|one| !was.contains(one) && !to.contains(one)).collect();
            to.extend(came);
            Value::Array(to)
        }
        (Value::Object(was), Value::Object(mut now), Value::Object(to)) => {
            for key in was.keys().chain(to.keys()) {
                if was.get(key) == to.get(key) || now.get(key) == to.get(key) {
                    continue;
                }
                if now.get(key) != was.get(key) {
                    return None;
                }
                match to.get(key) {
                    Some(value) => drop(now.insert(key.clone(), value.clone())),
                    None => drop(now.shift_remove(key)),
                }
            }
            Value::Object(now)
        }
        _ => return None,
    };
    Some(Some(all.to_string()))
}
