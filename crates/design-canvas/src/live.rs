//! How a design lives in its yrs document, shared by the tools and every canvas page. The maps are
//! described in `docs/FORMAT.md`, under "The live design".

use std::collections::{BTreeMap, BTreeSet};

use canvas_engine::yrs::{
    Any, GetString, Map, MapRef, Out, ReadTxn, TextPrelim, TextRef, TransactionMut, WriteTxn,
};
use design_model::{
    Artboard, COMMENTS_VERSION, Comment, Decision, Extra, Manifest, Review, SUGGESTIONS_VERSION,
    Side, Suggestion, Thread, is_plain_id,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use crate::text;

pub const CANVAS: &str = "canvas";
pub const ARTBOARDS: &str = "artboards";
pub const SOURCES: &str = "sources";
pub const FLOWS: &str = "flows";
pub const NOTES: &str = "notes";
pub const REFERENCES: &str = "references";
pub const TWEAKS: &str = "tweaks";
pub const THREADS: &str = "threads";
pub const COMMENTS: &str = "comments";
pub const SUGGESTIONS: &str = "suggestions";
pub const REVIEW: &str = "review";
pub const DECISIONS: &str = "decisions";

/// The fields of `canvas.json` that have a map of their own.
const APART: [&str; 4] = [FLOWS, NOTES, REFERENCES, TWEAKS];

/// A whole design: what its folder holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Design {
    pub manifest: Manifest,
    /// Each artboard's code by id. One whose file is missing is not here.
    pub sources: BTreeMap<String, String>,
    /// The comment threads by id.
    pub threads: BTreeMap<String, Thread>,
    /// The open suggestions by id.
    pub suggestions: BTreeMap<String, Suggestion>,
    /// How far its review is.
    pub review: Review,
    /// The set of sample data that an artboard is drawn with where it is not its first one, by the artboard's id.
    /// Whoever looks chooses it, so it is in no file.
    pub samples: BTreeMap<String, String>,
}

impl Design {
    /// A design with nothing beside its `canvas.json`.
    pub fn bare(manifest: Manifest) -> Self {
        Self {
            manifest,
            sources: BTreeMap::new(),
            threads: BTreeMap::new(),
            suggestions: BTreeMap::new(),
            review: Review::default(),
            samples: BTreeMap::new(),
        }
    }

    /// An artboard with its code. One whose file is missing has none.
    pub fn side(&self, id: &str) -> Option<Side> {
        let board = self.manifest.artboard(id)?.clone();
        Some(Side { board, source: self.sources.get(id).cloned().unwrap_or_default() })
    }
}

/// The values of maps by map and key, as JSON text.
pub(crate) type Values = BTreeMap<(&'static str, String), String>;

pub(crate) fn text_of(value: &impl Serialize) -> String {
    serde_json::to_string(value).expect("a design is always JSON")
}

/// The values of every map but the sources.
fn values(design: &Design) -> Values {
    let manifest = &design.manifest;
    let mut out = Values::new();
    let Ok(Value::Object(fields)) = serde_json::to_value(manifest) else {
        unreachable!("a manifest is an object")
    };
    for (name, value) in fields {
        if name != ARTBOARDS && !APART.contains(&name.as_str()) {
            out.insert((CANVAS, name), value.to_string());
        }
    }
    let ids: Vec<&String> = manifest.artboards.iter().map(|a| &a.id).collect();
    out.insert((CANVAS, ARTBOARDS.into()), text_of(&ids));
    for a in &manifest.artboards {
        out.insert((ARTBOARDS, a.id.clone()), text_of(a));
    }
    for f in &manifest.flows {
        out.insert((FLOWS, f.id.clone()), text_of(f));
    }
    for n in &manifest.notes {
        out.insert((NOTES, n.id.clone()), text_of(n));
    }
    for r in &manifest.references {
        out.insert((REFERENCES, r.id.clone()), text_of(r));
    }
    for (board, chosen) in &manifest.tweaks {
        for (name, value) in chosen {
            out.insert((TWEAKS, format!("{board}/{name}")), value.to_string());
        }
    }
    beside_values(&mut out, &design.threads, &design.suggestions);
    review_values(&mut out, &design.review);
    out
}

/// A decision goes by its date, and one that shares it with an earlier one also by a number.
fn review_values(out: &mut Values, review: &Review) {
    if review.is_blank() {
        return;
    }
    let Value::Object(fields) = json!(review) else { unreachable!("a review is an object") };
    for (name, value) in fields {
        if name != DECISIONS {
            out.insert((REVIEW, name), value.to_string());
        }
    }
    for (n, decision) in review.decisions.iter().enumerate() {
        let same = review.decisions[..n].iter().filter(|d| d.date == decision.date).count();
        let key = match same {
            0 => decision.date.clone(),
            n => format!("{}#{}", decision.date, n + 1),
        };
        out.insert((DECISIONS, key), text_of(decision));
    }
}

/// The review state and the decisions, by date.
fn review(txn: &impl ReadTxn) -> anyhow::Result<Review> {
    let mut fields = Extra::new();
    for (name, value) in strings(txn, REVIEW) {
        fields.insert(name.clone(), parse(REVIEW, &name, &value)?);
    }
    let mut decisions = Vec::new();
    for (key, value) in strings(txn, DECISIONS) {
        let decision: Decision = parse(DECISIONS, &key, &value)?;
        let number = key.strip_prefix(&decision.date).and_then(|rest| rest.strip_prefix('#'));
        decisions.push((number.and_then(|n| n.parse().ok()).unwrap_or(1), decision));
    }
    decisions.sort_by(|(n, a), (m, b)| (&a.date, n).cmp(&(&b.date, m)));
    let review: Review = serde_json::from_value(Value::Object(fields))?;
    Ok(Review { decisions: decisions.into_iter().map(|(_, d): (u32, _)| d).collect(), ..review })
}

/// Add the values of the threads and suggestions, which designs and boards have alike.
pub(crate) fn beside_values(
    out: &mut Values,
    threads: &BTreeMap<String, Thread>,
    suggestions: &BTreeMap<String, impl Serialize>,
) {
    for (id, thread) in threads {
        for comment in &thread.comments {
            out.insert((COMMENTS, format!("{id}/{}", comment.id)), text_of(comment));
        }
        let mut thread = json!(thread);
        let fields = thread.as_object_mut().expect("a thread is an object");
        fields.shift_remove("version");
        fields.shift_remove("comments");
        out.insert((THREADS, id.clone()), thread.to_string());
    }
    for (id, suggestion) in suggestions {
        let mut suggestion = json!(suggestion);
        suggestion.as_object_mut().expect("a suggestion is an object").shift_remove("version");
        out.insert((SUGGESTIONS, id.clone()), suggestion.to_string());
    }
}

/// Fill an empty document with a design.
pub fn fill(txn: &mut TransactionMut, design: &Design) {
    for name in [
        CANVAS,
        ARTBOARDS,
        FLOWS,
        NOTES,
        REFERENCES,
        TWEAKS,
        THREADS,
        COMMENTS,
        SUGGESTIONS,
        REVIEW,
        DECISIONS,
    ] {
        txn.get_or_insert_map(name);
    }
    fill_values(txn, values(design));
    let sources = txn.get_or_insert_map(SOURCES);
    for (id, source) in &design.sources {
        sources.insert(txn, id.as_str(), TextPrelim::new(source.as_str()));
    }
}

pub(crate) fn fill_values(txn: &mut TransactionMut, values: Values) {
    for ((map, key), value) in values {
        txn.get_or_insert_map(map).insert(txn, key, value);
    }
}

/// Bring what changed from `was` to `now` into the maps. What the document removed stays removed,
/// but for the fields in the maps `whole`: one that is not there was never set.
pub(crate) fn merge_values(txn: &mut TransactionMut, was: &Values, now: &Values, whole: &[&str]) {
    for key in was.keys().chain(now.keys()).collect::<BTreeSet<_>>() {
        if was.get(key) == now.get(key) {
            continue;
        }
        let map = txn.get_or_insert_map(key.0);
        if !whole.contains(&key.0) && was.contains_key(key) && map.get(txn, &key.1).is_none() {
            continue;
        }
        match now.get(key) {
            Some(value) => set_value(&map, txn, &key.1, value.clone()),
            None => {
                map.remove(txn, &key.1);
            }
        }
    }
}

/// Bring what changed from `base` to `disk` into the document, and leave everything else as it is.
/// Where the document and the disk changed the same lines of a source, the disk wins. What the
/// document removed stays removed.
pub fn merge(txn: &mut TransactionMut, base: &Design, disk: &Design) {
    let (was, now) = (values(base), values(disk));
    let state = (REVIEW, "state".to_string());
    let ours = strings(txn, REVIEW).into_iter().find(|(key, _)| *key == state.1).map(|(_, v)| v);
    if let Some(ours) = ours
        && was.get(&state) != now.get(&state)
        && Some(&ours) != was.get(&state)
        && Some(&ours) != now.get(&state)
    {
        // The state set here does not hold, so the log must not say that the design got it.
        for (key, entry) in strings(txn, DECISIONS) {
            let known = (DECISIONS, key);
            let said = serde_json::from_str::<Value>(&entry).is_ok_and(|e| e["state"].is_string());
            if said && !was.contains_key(&known) && !now.contains_key(&known) {
                txn.get_or_insert_map(DECISIONS).remove(txn, &known.1);
            }
        }
    }
    merge_values(txn, &was, &now, &[CANVAS, REVIEW]);
    for Artboard { id, .. } in &base.manifest.artboards {
        if disk.manifest.artboard(id).is_none() {
            txn.get_or_insert_map(SOURCES).remove(txn, id);
        }
    }
    for (id, theirs) in &disk.sources {
        let base = base.sources.get(id);
        let shown = txn.get_or_insert_map(ARTBOARDS).get(txn, id).is_some();
        if base == Some(theirs) || !shown {
            continue;
        }
        let ours = source(txn, id);
        let merged = match (base, &ours) {
            (Some(base), Some(ours)) => text::merge(base, ours, theirs),
            _ => None,
        };
        set_source(txn, id, merged.as_deref().unwrap_or(theirs));
    }
}

/// The whole design in the document. Flows and notes come in the order `like` has them, and new
/// ones after, by id.
pub fn read(txn: &impl ReadTxn, like: Option<&Manifest>) -> anyhow::Result<Design> {
    let mut fields = serde_json::Map::new();
    for (key, value) in strings(txn, CANVAS) {
        fields.insert(key.clone(), parse(CANVAS, &key, &value)?);
    }
    let order: Vec<String> = fields
        .shift_remove(ARTBOARDS)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let mut boards = BTreeMap::new();
    for (id, value) in strings(txn, ARTBOARDS) {
        let mut board: Artboard = parse(ARTBOARDS, &id, &value)?;
        board.id = id.clone();
        boards.insert(id, board);
    }
    let mut artboards: Vec<Artboard> = order.iter().filter_map(|id| boards.remove(id)).collect();
    artboards.extend(boards.into_values());

    // The fields in the order `canvas.json` has them, so a new file reads well.
    let mut whole = json!({ "version": design_model::VERSION, "title": "Untitled" });
    let object = whole.as_object_mut().expect("an object");
    for name in ["version", "title", "kit", "mode"] {
        if let Some(value) = fields.shift_remove(name) {
            object.insert(name.into(), value);
        }
    }
    object.insert(ARTBOARDS.into(), json!([]));
    // What this version does not know, in the order the file has it.
    if let Some(like) = like {
        for name in like.extra.keys() {
            if let Some(value) = fields.shift_remove(name) {
                object.insert(name.clone(), value);
            }
        }
    }
    object.extend(fields);
    let mut manifest: Manifest = serde_json::from_value(whole)?;
    manifest.artboards = artboards;
    manifest.flows = items(txn, FLOWS, like.map(|l| l.flows.iter().map(|f| &f.id).collect()))?;
    manifest.notes = items(txn, NOTES, like.map(|l| l.notes.iter().map(|n| &n.id).collect()))?;
    let references = like.map(|l| l.references.iter().map(|r| &r.id).collect());
    manifest.references = items(txn, REFERENCES, references)?;
    for (key, value) in strings(txn, TWEAKS) {
        if let Some((board, name)) = key.split_once('/') {
            let value = parse(TWEAKS, &key, &value)?;
            manifest.tweaks.entry(board.into()).or_default().insert(name.into(), value);
        }
    }
    // Ids name files, and a page can write any key.
    manifest.check_ids()?;
    let sources = manifest
        .artboards
        .iter()
        .filter_map(|a| Some((a.id.clone(), source(txn, &a.id)?)))
        .collect();
    Ok(Design {
        manifest,
        sources,
        threads: threads(txn)?,
        suggestions: suggestions(txn)?,
        review: review(txn)?,
        samples: BTreeMap::new(),
    })
}

/// The comment threads. One with no comments left is gone.
pub(crate) fn threads(txn: &impl ReadTxn) -> anyhow::Result<BTreeMap<String, Thread>> {
    let mut comments: BTreeMap<String, Vec<Comment>> = BTreeMap::new();
    for (key, value) in strings(txn, COMMENTS) {
        if let Some((thread, id)) = key.split_once('/') {
            let mut value: Extra = parse(COMMENTS, &key, &value)?;
            value.insert("id".into(), json!(id));
            let comment = parse(COMMENTS, &key, &json!(value).to_string())?;
            comments.entry(thread.into()).or_default().push(comment);
        }
    }
    let mut out = BTreeMap::new();
    for (id, value) in strings(txn, THREADS) {
        let Some(comments) = comments.remove(&id) else { continue };
        // Ids name files, and a page can write any key.
        anyhow::ensure!(is_plain_id(&id), "the live document has a comment thread `{id}`");
        let mut value: Extra = parse(THREADS, &id, &value)?;
        value.insert("version".into(), json!(COMMENTS_VERSION));
        value.insert("comments".into(), json!([]));
        let mut thread: Thread = parse(THREADS, &id, &json!(value).to_string())?;
        thread.comments = comments;
        thread.settle();
        out.insert(id, thread);
    }
    Ok(out)
}

pub(crate) fn suggestions<T: DeserializeOwned>(
    txn: &impl ReadTxn,
) -> anyhow::Result<BTreeMap<String, T>> {
    let mut out = BTreeMap::new();
    for (id, value) in strings(txn, SUGGESTIONS) {
        anyhow::ensure!(is_plain_id(&id), "the live document has a suggestion `{id}`");
        let mut value: Extra = parse(SUGGESTIONS, &id, &value)?;
        value.insert("version".into(), json!(SUGGESTIONS_VERSION));
        let suggestion = parse(SUGGESTIONS, &id, &json!(value).to_string())?;
        out.insert(id, suggestion);
    }
    Ok(out)
}

fn items<T: DeserializeOwned>(
    txn: &impl ReadTxn,
    map: &'static str,
    like: Option<Vec<&String>>,
) -> anyhow::Result<Vec<T>> {
    let mut found = strings(txn, map);
    let mut out = Vec::new();
    for id in like.unwrap_or_default() {
        if let Some(value) = found.remove(id) {
            out.push(parse(map, id, &value)?);
        }
    }
    for (id, value) in &found {
        out.push(parse(map, id, value)?);
    }
    Ok(out)
}

pub(crate) fn parse<T: DeserializeOwned>(map: &str, key: &str, value: &str) -> anyhow::Result<T> {
    serde_json::from_str(value).map_err(|e| {
        anyhow::anyhow!("the live document has a `{map}/{key}` that is not valid: {e}")
    })
}

pub(crate) fn strings(txn: &impl ReadTxn, map: &str) -> BTreeMap<String, String> {
    let Some(map) = txn.get_map(map) else { return BTreeMap::new() };
    map.iter(txn)
        .filter_map(|(key, value)| match value {
            Out::Any(Any::String(s)) => Some((key.to_string(), s.to_string())),
            _ => None,
        })
        .collect()
}

fn source_ref(txn: &impl ReadTxn, id: &str) -> Option<TextRef> {
    match txn.get_map(SOURCES)?.get(txn, id)? {
        Out::YText(text) => Some(text),
        _ => None,
    }
}

/// An artboard's code.
pub fn source(txn: &impl ReadTxn, id: &str) -> Option<String> {
    source_ref(txn, id).map(|text| text.get_string(txn))
}

pub fn set_source(txn: &mut TransactionMut, id: &str, to: &str) {
    match source_ref(txn, id) {
        Some(text) => text::set(&text, txn, to),
        None => {
            txn.get_or_insert_map(SOURCES).insert(txn, id, TextPrelim::new(to));
        }
    }
}

fn set_value(map: &MapRef, txn: &mut TransactionMut, key: &str, value: String) {
    let same = matches!(map.get(txn, key), Some(Out::Any(Any::String(s))) if *s == *value);
    if !same {
        map.insert(txn, key, value);
    }
}

/// Write what `to` changes in `from`, which was read in this transaction.
pub fn change(txn: &mut TransactionMut, from: &Design, to: &Design) {
    let bare = |d: &Design| Design { sources: BTreeMap::new(), ..d.clone() };
    merge(txn, &bare(from), &bare(to));
    for (id, source) in &to.sources {
        if to.manifest.artboard(id).is_some() && from.sources.get(id) != Some(source) {
            set_source(txn, id, source);
        }
    }
}
