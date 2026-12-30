//! How a board lives in its yrs document, shared by the tools and every canvas page. The maps are
//! described in `docs/FORMAT.md`, under "The live board".

use std::collections::BTreeMap;

use canvas_engine::yrs::{ReadTxn, TransactionMut, WriteTxn};
use design_model::{
    BOARD_VERSION, Board, BoardHead, Extra, Item, ItemSuggestion, Thread, is_plain_id,
};
use serde_json::{Value, json};

use crate::live::{
    self, COMMENTS, SUGGESTIONS, THREADS, Values, beside_values, fill_values, merge_values, parse,
    strings, text_of,
};

pub const BOARD: &str = "board";
pub const ITEMS: &str = "items";

/// A board with what is beside it: what its folder holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Whiteboard {
    pub board: Board,
    /// The comment threads by id.
    pub threads: BTreeMap<String, Thread>,
    /// The open suggestions by id.
    pub suggestions: BTreeMap<String, ItemSuggestion>,
}

impl Whiteboard {
    /// A board with nothing beside it.
    pub fn bare(board: Board) -> Self {
        Self { board, threads: BTreeMap::new(), suggestions: BTreeMap::new() }
    }
}

fn values(whole: &Whiteboard) -> Values {
    let mut out = Values::new();
    let Ok(Value::Object(fields)) = serde_json::to_value(&whole.board.head) else {
        unreachable!("the head of a board is an object")
    };
    for (name, value) in fields.into_iter().filter(|(name, _)| name != "type") {
        out.insert((BOARD, name), value.to_string());
    }
    for (id, item) in &whole.board.items {
        out.insert((ITEMS, id.clone()), text_of(item));
    }
    beside_values(&mut out, &whole.threads, &whole.suggestions);
    out
}

/// Fill an empty document with a board.
pub fn fill(txn: &mut TransactionMut, whole: &Whiteboard) {
    for name in [BOARD, ITEMS, THREADS, COMMENTS, SUGGESTIONS] {
        txn.get_or_insert_map(name);
    }
    fill_values(txn, values(whole));
}

/// Bring what changed from `base` to `disk` into the document, and leave everything else as it is.
/// An item that changed in both gets the fields that changed on disk. What the document removed
/// stays removed.
pub fn merge(txn: &mut TransactionMut, base: &Whiteboard, disk: &Whiteboard) {
    let (was, mut now) = (values(base), values(disk));
    let ours = strings(txn, ITEMS);
    for (key, theirs) in now.iter_mut().filter(|(key, _)| key.0 == ITEMS) {
        let (Some(was), Some(ours)) = (was.get(key), ours.get(&key.1)) else { continue };
        if *was != *theirs
            && ours != was
            && let Some(both) = overlay_text(was, ours, theirs)
        {
            *theirs = both;
        }
    }
    merge_values(txn, &was, &now, &[BOARD]);
}

fn overlay_text(was: &str, ours: &str, theirs: &str) -> Option<String> {
    let read = |text: &str| serde_json::from_str::<Item>(text).ok();
    overlay(&read(was)?, &read(ours)?, &read(theirs)?).map(|both| text_of(&both))
}

/// `ours` with the fields that differ between `was` and `theirs`.
pub(crate) fn overlay(was: &Item, ours: &Item, theirs: &Item) -> Option<Item> {
    let fields = |item: &Item| serde_json::from_value::<Extra>(json!(item)).ok();
    let (was, mut ours, theirs) = (fields(was)?, fields(ours)?, fields(theirs)?);
    for key in was.keys().chain(theirs.keys()).filter(|key| was.get(*key) != theirs.get(*key)) {
        match theirs.get(key) {
            Some(value) => drop(ours.insert(key.clone(), value.clone())),
            None => drop(ours.shift_remove(key)),
        }
    }
    serde_json::from_value(json!(ours)).ok()
}

/// The whole board in the document. What this version does not know comes in the order `like` has it.
pub fn read(txn: &impl ReadTxn, like: Option<&BoardHead>) -> anyhow::Result<Whiteboard> {
    let mut fields = Extra::new();
    for (key, value) in strings(txn, BOARD) {
        fields.insert(key.clone(), parse(BOARD, &key, &value)?);
    }
    let mut head = Extra::new();
    head.insert("type".into(), json!("board"));
    head.insert("version".into(), json!(BOARD_VERSION));
    head.insert("title".into(), json!("Untitled"));
    let known = like.into_iter().flat_map(|like| like.extra.keys());
    for name in known {
        if let Some(value) = fields.shift_remove(name) {
            head.insert(name.clone(), value);
        }
    }
    head.extend(fields.into_iter().filter(|(name, _)| name != "type"));
    let head = serde_json::from_value(json!(head))?;

    let mut items = BTreeMap::new();
    for (id, value) in strings(txn, ITEMS) {
        // A page can write any key.
        anyhow::ensure!(is_plain_id(&id), "the live document has an item `{id}`");
        let mut item: Item = parse(ITEMS, &id, &value)?;
        item.id.clone_from(&id);
        items.insert(id, item);
    }
    let mut suggestions: BTreeMap<String, ItemSuggestion> = live::suggestions(txn)?;
    for suggestion in suggestions.values_mut() {
        let id = suggestion.item.clone();
        anyhow::ensure!(is_plain_id(&id), "the live document has a suggestion for an item `{id}`");
        for side in [&mut suggestion.before, &mut suggestion.after].into_iter().flatten() {
            side.id.clone_from(&id);
        }
    }
    Ok(Whiteboard { board: Board { head, items }, threads: live::threads(txn)?, suggestions })
}
