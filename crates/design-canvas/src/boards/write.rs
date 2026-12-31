//! The tools that change a board. Claude says what is on it and how it hangs together, and the layout
//! decides where things go unless it is told.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use board_layout::{
    Direction, Group, MADE, fit_text, flow, grid, grow_quietly, move_into, move_to, pack, place_at,
    place_new, place_quietly, refit, slip_into, stays_small, themes, timeline, tree, widen_text,
};
use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{ToolError, ToolSpec};
use design_model::{
    AI, Board, COLORS, End, FONT_SIZES, Heads, Item, ItemKind, ItemSide, NEW_ID_RULE, Rect, Route,
    Shape, free_name, is_asset, is_new_id, read_day,
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

use super::Whiteboard;
use super::land::{Landing, Scope, keep_locked, keep_out, land, own, resolve, with_own};
use super::tools::{named, path_schema};
use crate::module::DesignModule;
use crate::store::asset;
use crate::suggest::landing as landing_schema;
use crate::tools::{CLAUDE, err};

/// The most items one call adds or changes.
const MAX_ITEMS_EACH: usize = 500;
/// The furthest from the origin that something is placed.
const MAX_PLACE: f64 = 1e7;
/// The kinds of items Claude makes. A stroke is drawn by hand.
const KINDS: [&str; 8] = ["note", "shape", "text", "arrow", "section", "image", "video", "sticker"];
const SHAPES: [&str; 8] = [
    "rectangle",
    "rounded",
    "ellipse",
    "diamond",
    "triangle",
    "parallelogram",
    "hexagon",
    "cylinder",
];

fn landing(schema: Value) -> Value {
    let mut schema = landing_schema(schema);
    let fields = &mut schema["properties"];
    fields["mode"]["description"] = json!(
        "Whether the changes wait for the person as suggestions or are made at once. Leave it out to go by the board's own mode, where adding, moving, linking and arranging is done at once, and taking away or rewriting what a person wrote is a suggestion. `suggest` to propose ideas, such as notes on what is missing. `direct` only when the person asked for this change to be made."
    );
    fields["within"] = json!({ "type": "string", "description": "The thread of a comment on an area or on items. Nothing outside what that comment is about is then changed. Pass it on every change that answers such a comment." });
    schema
}

/// The fields that describe an item, but for its type and what an arrow links.
fn item_fields() -> Value {
    json!({
        "text": { "type": "string", "description": "The words in it, the title of a section or the label of an arrow. Keep a note to one idea." },
        "color": { "enum": COLORS },
        "fontSize": { "type": "number", "description": "How large the words of a note, a shape or a text are, 8 to 512. Leave it out as a rule: the words of a note then fill it, and others are 16. Give a heading in a `text` 32 or more." },
        "bold": { "type": "boolean", "description": "Whether those words are bold." },
        "boldWords": { "type": "array", "description": "For only some of them: the words that are bold. An empty list for none.", "items": { "type": "object", "required": ["words"], "properties": { "words": { "type": "string" }, "nth": { "type": "integer", "minimum": 1, "description": "Which time they come in the text, when it is not the first." } } } },
        "x": { "type": "number", "description": "Leave `x` and `y` out to have it placed." },
        "y": { "type": "number" },
        "width": { "type": "number" },
        "height": { "type": "number" },
        "shape": { "enum": SHAPES, "description": "For a shape. In a flow: `rounded` to start and end, `rectangle` for a step, `diamond` for a decision, `cylinder` for data." },
        "route": { "enum": ["elbow", "straight", "curved"], "description": "For an arrow. `elbow` when missing, which runs around what is in its way." },
        "heads": { "enum": ["end", "both", "none"] },
        "dashed": { "type": "boolean" },
        "src": { "type": "string", "description": "For an image or a video: its file, `assets/<name>` in the board's folder. Put the file there first." },
        "alt": { "type": "string", "description": "What an image or a video shows." },
        "sticker": { "type": "string", "description": "For a sticker: `thumbs-up`, `heart`, `star`, `question`, `check` or another short name." },
        "group": { "type": "string", "description": "A short name of your own. Items with the same one are picked and moved together by the person." },
        "owner": { "type": "string", "description": "Who does it, on a plan." },
        "date": { "type": "string", "description": "When it starts or is due, as `2027-01-31`." },
        "until": { "type": "string", "description": "When it ends, for what takes more than a day." },
        "reason": { "type": "string", "description": "For a suggestion: why this one, when it differs from the others." }
    })
}

fn end_schema(what: &str) -> Value {
    json!({
        "description": format!("{what}: the id of an item, or `{{ \"item\", \"side\" }}` to keep to one side of it."),
        "anyOf": [
            { "type": "string" },
            { "type": "object", "properties": {
                "item": { "type": "string" },
                "side": { "enum": ["top", "right", "bottom", "left"] },
                "x": { "type": "number" }, "y": { "type": "number" }
            } }
        ]
    })
}

pub(super) fn specs() -> Vec<ToolSpec> {
    let mut new = item_fields();
    new["id"] = json!({ "type": "string", "description": "Lowercase letters, digits and hyphens, for arrows and `in` to name it. Made from the text when missing." });
    new["type"] = json!({ "enum": KINDS, "description": "`note` when missing." });
    new["in"] = json!({ "type": "string", "description": "The id of the section it goes in, there already or in this call." });
    new["from"] = end_schema("Where an arrow starts");
    new["to"] = end_schema("Where an arrow ends");
    let mut arrow = json!({ "from": new["from"], "to": new["to"] });
    for name in ["id", "text", "color", "route", "heads", "dashed", "reason"] {
        arrow[name] = new[name].clone();
    }
    let mut changed = item_fields();
    changed["id"] = json!({ "type": "string" });
    changed["in"] = json!({ "type": ["string", "null"], "description": "The id of the section to move it into, or null to move it out onto the board." });
    changed["from"] = new["from"].clone();
    changed["to"] = new["to"].clone();
    let direction = json!({ "enum": ["right", "down"], "description": "Which way a flow or a tree runs. `right` when missing." });
    vec![
        ToolSpec::new(
            "add_items",
            "Put sticky notes, shapes, sections, arrows, text and pictures on a board. Make a whole diagram in one call: the sections, the shapes with `in`, and the arrows between them. Without places, they are laid out along their arrows and put clear of what is there. Never work out coordinates for a diagram yourself.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "items": { "type": "array", "minItems": 1, "maxItems": MAX_ITEMS_EACH, "items": { "type": "object", "properties": new } },
                    "layout": { "enum": ["flow", "tree", "grid", "timeline"], "description": "How to lay out what has no place. Along the arrows as a `flow` when there are any, and in a `grid` otherwise." },
                    "direction": direction
                },
                "required": ["path", "items"]
            })),
        ),
        ToolSpec::new(
            "connect",
            "Link items that are on a board with arrows. An arrow stays on its items when they move.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "arrows": { "type": "array", "minItems": 1, "maxItems": MAX_ITEMS_EACH, "items": { "type": "object", "properties": arrow, "required": ["from", "to"] } }
                },
                "required": ["path", "arrows"]
            })),
        ),
        ToolSpec::new(
            "update_items",
            "Change items on a board: their words, colour, owner, dates or place, or take them away. Only the fields given change, and a null takes one away. A section moves with what is in it, and the arrows of an item that goes are taken away too. What the person locked stays as it is.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "items": { "type": "array", "maxItems": MAX_ITEMS_EACH, "items": { "type": "object", "properties": changed, "required": ["id"] } },
                    "remove": { "type": "array", "items": { "type": "string" }, "description": "The ids of items to take away." }
                },
                "required": ["path"]
            })),
        ),
        ToolSpec::new(
            "arrange",
            "Lay out items that are on a board. `themes` puts them into a titled section for each group. `timeline` puts them in columns by `date` and lanes by `owner`, so set those first with update_items. `flow` and `tree` follow the arrows, and `grid` makes rows. The items keep their words, and the rest of the board makes room.",
            landing(json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "as": { "enum": ["themes", "timeline", "flow", "tree", "grid"] },
                    "items": { "type": "array", "items": { "type": "string" }, "description": "The ids to arrange, or that of a section for what is in it. The whole board when missing. Not for `themes`." },
                    "groups": {
                        "type": "array",
                        "description": "For `themes`: each group with its items. Put every item in one group.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "title": { "type": "string" },
                                "color": { "enum": COLORS },
                                "items": { "type": "array", "items": { "type": "string" } }
                            },
                            "required": ["title", "items"]
                        }
                    },
                    "direction": direction,
                    "columns": { "type": "integer", "minimum": 1, "description": "For a `grid`." }
                },
                "required": ["path", "as"]
            })),
        ),
    ]
}

fn list<'a>(args: &'a Value, key: &str) -> Result<&'a [Value], ToolError> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(&[]),
        Some(Value::Array(list)) if list.len() <= MAX_ITEMS_EACH => Ok(list),
        Some(Value::Array(_)) => {
            err(format!("`{key}` can have at most {MAX_ITEMS_EACH} in one call."))
        }
        Some(_) => err(format!("`{key}` is a list.")),
    }
}

fn names(args: &Value, key: &str) -> Result<Vec<String>, ToolError> {
    let list = args.get(key).filter(|v| !v.is_null()).cloned().unwrap_or_else(|| json!([]));
    serde_json::from_value(list)
        .map_err(|_| ToolError::new(format!("`{key}` is a list of item ids.")))
}

fn direction(args: &Value) -> Result<Direction, ToolError> {
    match arg_opt_str(args, "direction") {
        None | Some("right") => Ok(Direction::Right),
        Some("down") => Ok(Direction::Down),
        Some(_) => err("`direction` is `right` or `down`."),
    }
}

/// One of the values a field can have, or an error that names them.
fn one_of<T: DeserializeOwned>(
    id: &str,
    key: &str,
    value: &Value,
    all: &[&str],
) -> Result<T, ToolError> {
    if value.as_str().is_some_and(|given| all.contains(&given))
        && let Ok(value) = serde_json::from_value(value.clone())
    {
        return Ok(value);
    }
    err(format!("The `{key}` of `{id}` is one of `{}`.", all.join("`, `")))
}

/// An end of an arrow as Claude gives it.
fn end_of(id: &str, key: &str, value: &Value) -> Result<End, ToolError> {
    if let Some(item) = value.as_str() {
        return Ok(End::on(item));
    }
    let end: Option<End> = serde_json::from_value(value.clone()).ok();
    let plain = |end: &End| {
        let placed = end.x.zip(end.y).is_some_and(|(x, y)| x.abs().max(y.abs()) <= MAX_PLACE);
        !matches!(end.side, Some(ItemSide::Other(_))) && (end.item.is_some() || placed)
    };
    end.filter(plain).ok_or_else(|| {
        ToolError::new(format!(
            "The `{key}` of `{id}` is an item's id, `{{ \"item\", \"side\" }}` or a place, `{{ \"x\", \"y\" }}`."
        ))
    })
}

/// Set the fields given on an item, and check each.
fn set_fields(item: &mut Item, args: &Value) -> Result<(), ToolError> {
    let id = item.id.clone();
    let Some(fields) = args.as_object() else { return err("Each item is an object.") };
    for (key, value) in fields {
        let text = || match value {
            Value::Null => Ok(None),
            Value::String(text) => Ok(Some(text.trim().to_string()).filter(|t| !t.is_empty())),
            _ => err(format!("The `{key}` of `{id}` is text.")),
        };
        let number = || match value.as_f64().filter(|n| n.abs() <= MAX_PLACE) {
            Some(number) => Ok(Some(number)),
            None => err(format!("The `{key}` of `{id}` is a number of pixels.")),
        };
        let gone = value.is_null();
        match key.as_str() {
            "text" => item.text = text()?.unwrap_or_default(),
            "color" if gone => item.color = None,
            "color" => item.color = Some(one_of(&id, key, value, &COLORS)?),
            "fontSize" if gone => item.font_size = None,
            "fontSize" => {
                item.font_size = number()?;
                if !item.font_size.is_some_and(|size| FONT_SIZES.contains(&size)) {
                    return err(format!("The `fontSize` of `{id}` is between 8 and 512."));
                }
            }
            "bold" => {
                item.bold = value.as_bool().unwrap_or(false);
                // For all of them, one way or the other.
                if !fields.contains_key("boldWords") {
                    item.bold_words.clear();
                }
            }
            "boldWords" if gone => item.bold_words.clear(),
            "boldWords" => {
                let Ok(words) = serde_json::from_value(value.clone()) else {
                    return err(format!("The `boldWords` of `{id}` are a list of `words`."));
                };
                item.bold_words = words;
                // Only some, so no longer all.
                if !item.bold_words.is_empty() && !fields.contains_key("bold") {
                    item.bold = false;
                }
            }
            "x" | "y" if item.is_arrow() || gone => {}
            "x" => item.x = number()?,
            "y" => item.y = number()?,
            "width" if gone => item.width = None,
            "width" => item.width = number()?,
            "height" if gone => item.height = None,
            "height" => item.height = number()?,
            "shape" if gone => item.shape = None,
            "shape" => item.shape = Some(one_of::<Shape>(&id, key, value, &SHAPES)?),
            "from" if gone => item.from = None,
            "from" => item.from = Some(end_of(&id, key, value)?),
            "to" if gone => item.to = None,
            "to" => item.to = Some(end_of(&id, key, value)?),
            "route" if gone => item.route = Route::default(),
            "route" => item.route = one_of(&id, key, value, &["elbow", "straight", "curved"])?,
            "heads" if gone => item.heads = Heads::default(),
            "heads" => item.heads = one_of(&id, key, value, &["end", "both", "none"])?,
            "dashed" => item.dashed = value.as_bool().unwrap_or(false),
            "src" => item.src = text()?,
            "alt" => item.alt = text()?,
            "sticker" => item.sticker = text()?,
            "group" => item.group = text()?,
            "owner" => item.owner = text()?,
            "date" | "until" => {
                let day = text()?;
                if let Some(day) = day.as_ref().filter(|day| read_day(day).is_none()) {
                    return err(format!(
                        "The `{key}` of `{id}` is `{day}`; write a day as `2027-01-31`."
                    ));
                }
                *(if key == "date" { &mut item.date } else { &mut item.until }) = day;
            }
            "id" | "type" | "in" | "reason" => {}
            _ => return err(format!("An item has no `{key}`.")),
        }
    }
    if let Some(Rect { width, height, .. }) = item.rect()
        && !item.fits(width, height)
    {
        return err(format!("Each side of `{id}` must be between 1 and 20,000 pixels."));
    }
    if matches!(item.kind, ItemKind::Image | ItemKind::Video)
        && !item.src.as_deref().is_some_and(is_asset)
    {
        return err(format!(
            "`{id}` needs a `src`: put its file in `assets/` in the board's folder, and give `assets/<name>`."
        ));
    }
    if item.kind == ItemKind::Sticker && item.sticker.is_none() {
        return err(format!("`{id}` needs a `sticker`, such as `thumbs-up`."));
    }
    Ok(())
}

/// Check that what an arrow links is on the board.
fn check_ends(board: &Board, arrow: &Item) -> Result<(), ToolError> {
    let id = &arrow.id;
    for (key, end) in [("from", &arrow.from), ("to", &arrow.to)] {
        let Some(end) = end else {
            return err(format!("The arrow `{id}` needs a `{key}`."));
        };
        match end.item.as_ref().map(|on| (on, board.items.get(on))) {
            Some((on, None)) => {
                return err(format!("`{key}` of `{id}` is `{on}`, which is not on this board."));
            }
            Some((on, Some(item))) if item.is_arrow() => {
                return err(format!("`{on}` is an arrow, and an arrow links items."));
            }
            _ => {}
        }
    }
    Ok(())
}

/// Whether an item is given a place of its own.
fn has_place(args: &Value) -> bool {
    args["x"].is_number() || args["y"].is_number()
}

fn free_id(board: &Board, name: &str, without: &str, taken: &BTreeSet<String>) -> String {
    free_name(name, without, |id| !board.items.contains_key(id) && !taken.contains(id))
}

/// Make the items given and put them on the board, without a place yet. Gives their ids in order.
fn make(
    board: &mut Board,
    given: &[Value],
    kind: Option<ItemKind>,
    taken: &BTreeSet<String>,
) -> Result<Vec<String>, ToolError> {
    // Ids given further on are not made up for an item before them.
    let mut taken = taken.clone();
    for id in given.iter().filter_map(|args| args["id"].as_str()) {
        if !is_new_id(id) {
            return err(format!("The id `{id}` must be {NEW_ID_RULE}."));
        }
        if board.items.contains_key(id) || !taken.insert(id.into()) {
            return err(format!(
                "There is already an item `{id}`, or a suggestion for one. Change it with update_items, or choose another id."
            ));
        }
    }
    let mut ids = Vec::new();
    for args in given {
        let kind: ItemKind = match (&kind, args.get("type")) {
            (Some(kind), _) => kind.clone(),
            (None, None | Some(Value::Null)) => ItemKind::Note,
            (None, Some(kind)) => one_of("an item", "type", kind, &KINDS)?,
        };
        let id = match (args["id"].as_str(), &kind) {
            (Some(id), _) => id.to_string(),
            (None, ItemKind::Arrow) => {
                let on = |key: &str| args[key].as_str().or(args[key]["item"].as_str());
                let name = match (on("from"), on("to")) {
                    (Some(from), Some(to)) => format!("{from}-to-{to}"),
                    _ => "arrow".into(),
                };
                free_id(board, &name, "arrow", &taken)
            }
            (None, _) => {
                let name = arg_opt_str(args, "text").or(arg_opt_str(args, "sticker"));
                free_id(board, name.unwrap_or_default(), kind.name(), &taken)
            }
        };
        let mut item = Item::new(&id, kind);
        set_fields(&mut item, args)?;
        if args["width"].is_null() && !has_place(args) {
            widen_text(&mut item);
        }
        if args["height"].is_null() {
            fit_text(&mut item);
        }
        if let Some(rect) = item.rect() {
            item.set_rect(rect);
        }
        item.by = Some("claude".into());
        if item.is_section() && item.text.is_empty() {
            return err(format!("The section `{id}` needs a title in `text`."));
        }
        go_after_twins(board, &mut item);
        board.items.insert(id.clone(), item);
        ids.push(id);
    }
    let places: Vec<_> = ids.iter().cloned().zip(given).collect();
    for (id, args) in places.iter().filter(|(_, args)| args["width"].is_null() && has_place(args)) {
        let mut wide = board.items[id].clone();
        if wide.kind != ItemKind::Text {
            continue;
        }
        if args["height"].is_null() {
            wide.height = None;
        }
        widen_text(&mut wide);
        if args["height"].is_null() {
            fit_text(&mut wide);
        }
        let (Some(now), Some(then)) = (board.items[id].rect(), wide.rect()) else { continue };
        // Things without a place yet are not where they will be.
        let elsewhere =
            |other: &str| places.iter().any(|(id, args)| id == other && !has_place(args));
        let others = board.items.values().filter(|i| i.id != *id && !elsewhere(&i.id));
        // What it is on already has to be wide enough too.
        let free = |r: Rect| !r.meets(&then) || (r.meets(&now) && r.right() >= then.right());
        if others.filter_map(Item::rect).all(free) {
            wide.set_rect(then);
            board.items.insert(id.clone(), wide);
        }
    }
    for id in &ids {
        let item = &board.items[id];
        if item.is_arrow() {
            check_ends(board, item)?;
        }
    }
    Ok(ids)
}

/// Put an arrow after those that are between the same two items already, which keep their lines then.
fn go_after_twins(board: &Board, arrow: &mut Item) {
    let twins = board.items.values().filter(|other| arrow.is_twin(other));
    let last = twins.map(|other| other.z.unwrap_or(0.0)).reduce(f64::max);
    if let Some(last) = last.filter(|last| arrow.z.unwrap_or(0.0) <= *last) {
        arrow.z = Some(last + 1.0);
    }
}

/// Give new notes that were given no color the one that all the notes of their section have.
fn colour_as_there(board: &mut Board, ids: &[String], given: &[Value]) {
    let sections = board.sections();
    let colour = |section: &str| {
        let is_there =
            |id: &str| sections.get(id) == Some(&section) && !ids.iter().any(|n| n == id);
        let notes = board.items.values().filter(|i| i.kind == ItemKind::Note && is_there(&i.id));
        let colours: Vec<_> = notes.map(|note| note.color.clone()).collect();
        // One note alone may stand out from what is to come.
        let is_one = colours.len() > 1 && colours.windows(2).all(|two| two[0] == two[1]);
        is_one.then(|| colours[0].clone()).flatten()
    };
    let new: Vec<_> = ids
        .iter()
        .zip(given)
        .filter(|(id, args)| board.items[*id].kind == ItemKind::Note && args["color"].is_null())
        .filter_map(|(id, args)| Some((id, colour(arg_opt_str(args, "in")?)?)))
        .collect();
    for (id, colour) in new {
        board.items.get_mut(id).expect("it was made just now").color = Some(colour);
    }
}

fn no_item(whole: &Whiteboard, id: &str) -> ToolError {
    match own(whole, id) {
        Some((open, s)) if s.after.is_none() => ToolError::new(format!(
            "Your open suggestion `{open}` takes `{id}` away. Take it back with resolve_suggestion first."
        )),
        _ => ToolError::new(format!(
            "There is no item `{id}` on this board. read_board gives the ones there are."
        )),
    }
}

fn outside(id: &str) -> ToolError {
    ToolError::new(format!(
        "`{id}` is outside what the comment is about, so it stays as it is. Change only the items get_feedback gave with it."
    ))
}

/// What the tools say of items they made or moved.
fn places(board: &Board, ids: &[String]) -> Value {
    let place = |id: &String| {
        let item = board.items.get(id)?;
        let mut out = json!({ "id": id });
        if let Some(rect) = item.rect() {
            out.as_object_mut()?.extend(json!(rect).as_object()?.clone());
        }
        Some(out)
    };
    ids.iter().filter_map(place).collect()
}

/// The reasons that items have of their own, by id.
fn reasons(ids: &[String], given: &[Value]) -> BTreeMap<String, String> {
    let reason = |(id, args): (&String, &Value)| {
        let reason = arg_opt_str(args, "reason")?.trim();
        (!reason.is_empty()).then(|| (id.clone(), reason.to_string()))
    };
    ids.iter().zip(given).filter_map(reason).collect()
}

/// Lay out new items that have no place yet: around each other first, and then where there is room.
/// When they are to wait for the person, nothing that is there moves for them.
fn settle(
    board: &mut Board,
    ids: &[String],
    given: &[Value],
    args: &Value,
    area: Option<Rect>,
    waits: bool,
    taken: &BTreeSet<String>,
) -> Result<(), ToolError> {
    let is_new = |id: &str| ids.iter().any(|new| new == id);
    let mut inside: BTreeMap<Option<String>, Vec<String>> = BTreeMap::new();
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    let mut placed = Vec::new();
    for (id, args) in ids.iter().zip(given).filter(|(id, _)| !board.items[*id].is_arrow()) {
        let section = arg_opt_str(args, "in").filter(|section| !section.is_empty());
        let has_place = has_place(args);
        if let Some(section) = section {
            if has_place {
                return err(format!("Give `{id}` a place or a section with `in`, not both."));
            }
            if !board.items.get(section).is_some_and(Item::is_section) || section == id {
                return err(format!("`{id}` is in `{section}`, which is not a section here."));
            }
        }
        match section {
            _ if has_place => placed.push(id.clone()),
            Some(section) if !is_new(section) => {
                match sections.iter_mut().find(|(s, _)| s == section) {
                    Some((_, inside)) => inside.push(id.clone()),
                    None => sections.push((section.into(), vec![id.clone()])),
                }
            }
            section => inside.entry(section.map(String::from)).or_default().push(id.clone()),
        }
    }
    // Everything new is under something that is placed: no sections in each other in a circle.
    let up = |id: &String| {
        let holds = |(_, held): &(&Option<String>, &Vec<String>)| held.contains(id);
        inside.iter().find(holds).and_then(|(section, _)| section.clone())
    };
    let depth = |id: &String| std::iter::successors(up(id), &up).take(ids.len() + 1).count();
    if let Some(id) = ids.iter().find(|id| depth(id) > ids.len()) {
        return err(format!("`{id}` is in a section that is in itself."));
    }
    let under = |tops: &[String]| -> Vec<String> {
        let all = |id: &&String| {
            tops.contains(*id) || std::iter::successors(up(id), &up).any(|s| tops.contains(&s))
        };
        ids.iter().filter(all).cloned().collect()
    };
    let loose = inside.get(&None).cloned().unwrap_or_default();

    // What is in a section that has a place goes there with it.
    for id in placed.iter().filter(|id| inside.contains_key(&Some((*id).clone()))) {
        let rect = board.items[id].rect().unwrap_or_default();
        let mut of = inside.clone();
        of.insert(None, vec![id.clone()]);
        pack(board, &of);
        for id in under(std::slice::from_ref(id)) {
            if let Some(item) = board.items.get_mut(&id) {
                (item.x, item.y) = (item.x.map(|x| x + rect.x), item.y.map(|y| y + rect.y));
            }
        }
        // As large as it was asked to be, or as what is in it needs.
        let given = given.iter().zip(ids).find(|(_, i)| *i == id).map(|(args, _)| args);
        if let Some(item) = board.items.get_mut(id) {
            for (key, side, least) in
                [("width", &mut item.width, rect.width), ("height", &mut item.height, rect.height)]
            {
                if given.is_some_and(|args| args[key].is_number()) {
                    *side = side.map(|side| side.max(least));
                }
            }
        }
    }
    let as_ = arg_opt_str(args, "layout");
    let direction = direction(args)?;
    let mut blocks: Vec<(Option<String>, Vec<String>)> = vec![(None, loose)];
    blocks.extend(sections.into_iter().map(|(section, ids)| (Some(section), ids)));
    // What has no place yet is not in the way of what gets one.
    let mut pending: BTreeSet<String> = blocks.iter().flat_map(|(_, tops)| under(tops)).collect();
    let new = pending.clone();
    let mut put = |board: &mut Board, ids: &[String], place: &dyn Fn(&mut Board)| {
        pending.retain(|id| !ids.contains(id));
        let away: Vec<_> = pending.iter().filter_map(|id| board.items.remove_entry(id)).collect();
        place(board);
        board.items.extend(away);
    };
    for (section, tops) in blocks.into_iter().filter(|(_, tops)| !tops.is_empty()) {
        let mut of = inside.clone();
        of.insert(None, tops.clone());
        pack(board, &of);
        let all = under(&tops);
        let linked = |arrow: &Item| arrow.bound().filter(|on| all.contains(on)).count() > 1;
        // Laid out by themselves, and then put in their place as one.
        let mut apart = Board::new("");
        let arrows = board.items.values().filter(|i| i.is_arrow() && linked(i));
        let items = all.iter().filter_map(|id| board.items.get(id));
        apart.items = items.chain(arrows).map(|i| (i.id.clone(), i.clone())).collect();
        let has_arrows = apart.items.values().any(Item::is_arrow);
        let laid_out = match as_ {
            None if !has_arrows => Ok(()),
            None | Some("flow") => flow(&mut apart, &all, direction),
            Some("tree") => tree(&mut apart, &tops, direction),
            Some("grid") => Ok(()),
            Some("timeline") => {
                let new_id = |new: &Board, name: &str| {
                    free_name(name, "lane", |id| {
                        let used = new.items.contains_key(id) || board.items.contains_key(id);
                        !used && !taken.contains(id)
                    })
                };
                timeline(&mut apart, &tops, new_id).map(|_| ())
            }
            Some(_) => return err("`layout` is `flow`, `tree`, `grid` or `timeline`."),
        };
        laid_out.map_err(|e| ToolError::new(e.to_string()))?;
        // Notes that hang together by nothing each fill a gap of their own.
        let single = as_.is_none() && !has_arrows;
        // An empty section gets them as they were laid out, since there are no rows to go on with.
        let has_rows = |home: &str| {
            let home = board.items.get(home).and_then(Item::rect);
            let there = board.items.values().filter(|i| !i.is_section() && !new.contains(&i.id));
            let mut held = there.filter_map(Item::rect);
            home.is_some_and(|home| held.any(|r| home.holds(&r)))
        };
        let carries_on = single && section.as_deref().is_some_and(has_rows);
        let block: Vec<String> = apart.items.keys().cloned().collect();
        for (id, mut item) in apart.items {
            item.by.get_or_insert_with(|| "claude".into());
            board.items.insert(id, item);
        }
        match (area, section) {
            (Some(area), None) => put(board, &block, &|b| place_at(b, &block, area.x, area.y)),
            (_, Some(section)) if waits && single => {
                for id in &tops {
                    let ids = under(std::slice::from_ref(id));
                    put(board, &ids, &|b| place_quietly(b, &ids, &section));
                }
            }
            (_, Some(section)) if carries_on && !waits => {
                for id in &tops {
                    let ids = under(std::slice::from_ref(id));
                    put(board, &ids, &|b| place_new(b, &ids, Some(&section)));
                }
            }
            (_, Some(section)) if waits => {
                put(board, &block, &|b| place_quietly(b, &block, &section));
            }
            (_, section) => put(board, &block, &|b| place_new(b, &block, section.as_deref())),
        }
    }
    Ok(())
}

/// Name the items in the answer that did not fit in the section they were to go in.
fn say_outside(board: &Board, ids: &[String], given: &[Value], out: &mut Value) {
    let sections = board.sections();
    let outside = ids.iter().zip(given).filter(|(id, args)| {
        let into = arg_opt_str(args, "in").filter(|into| !into.is_empty());
        let there = board.items.get(*id).is_some_and(|i| !i.is_arrow());
        there && into.is_some_and(|into| sections.get(id.as_str()) != Some(&into))
    });
    let outside: Vec<&String> = outside.map(|(id, _)| id).collect();
    if !outside.is_empty() {
        out["below_their_section"] = json!(outside);
    }
}

/// What a change with these arguments may touch, and the area new items go in.
fn scope(whole: &Whiteboard, args: &Value) -> Result<(Scope, Option<Rect>), ToolError> {
    let Some(thread) = arg_opt_str(args, "within") else { return Ok(Default::default()) };
    let Some(found) = whole.threads.get(thread) else {
        return err(format!("There is no comment thread `{thread}` here to stay within."));
    };
    let anchor = &found.anchor;
    if anchor.area.is_none() && anchor.elements.is_empty() {
        return Ok(Default::default());
    }
    let ids: BTreeSet<String> =
        // With Claude's suggestions, which can be what was made for the comment.
        named(&with_own(whole).0, anchor).into_iter().map(String::from).collect();
    // Under what is in the area, so what is new is seen beside what it is about.
    let of = ids.iter().filter_map(|id| whole.board.items.get(id)?.rect());
    let area = Rect::around(of).map(|r| Rect { y: r.bottom() + board_layout::GAP, ..r });
    Ok((Scope(Some(ids)), area.or(anchor.area)))
}

/// What a tool says when it is done, and the items it says the places of once they are final.
struct Done {
    answer: Value,
    places: Vec<(&'static str, Vec<String>)>,
}

impl DesignModule {
    /// The items of the board after a change, for the page to follow Claude there. What the status bar
    /// says of it stays.
    pub(super) fn show_work(&self, live: &LiveDoc, area: Option<Rect>) {
        let Some(Rect { x, y, width, height }) = area else { return };
        let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
        let at = since.unwrap_or_default().as_millis() as u64;
        // Only a page that follows Claude has a use for it, so failing to say it is no matter.
        let before = live.awareness().state::<Value>(live.awareness().client_id());
        let mut state = before.filter(Value::is_object).unwrap_or_else(|| json!({}));
        state["user"] = json!({ "name": AI, "kind": CLAUDE });
        state["view"] = json!({ "x": x, "y": y, "width": width, "height": height, "at": at });
        let _ = live.awareness().set_local_state(state);
    }

    /// Change a board with `work`, which is given the ids that are taken and where new items go.
    fn write_board(
        &self,
        live: &LiveDoc,
        landing: Landing,
        work: impl FnOnce(&mut Board, &Whiteboard, &Landing, Option<Rect>) -> Result<Done, ToolError>,
    ) -> Result<Value, ToolError> {
        let mut landing = landing;
        let (answer, area) = self.change_board(live, |whole| {
            let (scope, place) = scope(whole, landing.args)?;
            landing.scope = scope;
            let before = whole.clone();
            let (mut area, mut new) = (None, Vec::new());
            let answer = land(whole, &landing, |board| {
                let shown = board.clone();
                let Done { mut answer, places: of } = work(board, &before, &landing, place)?;
                keep_out(&shown, board, &landing.scope);
                let locked = keep_locked(&shown, board);
                if !locked.is_empty() {
                    answer["locked"] = json!(locked);
                }
                for (key, ids) in of {
                    answer[key] = places(board, &ids);
                }
                let changed = board.items.values().filter(|i| shown.items.get(&i.id) != Some(*i));
                let changed: Vec<&Item> = changed.collect();
                area = Rect::around(changed.iter().filter_map(|i| {
                    let on = i.bound().next().and_then(|on| board.items.get(on));
                    i.rect().or_else(|| on?.rect())
                }));
                new.extend(
                    changed
                        .iter()
                        .filter(|i| !shown.items.contains_key(&i.id))
                        .map(|i| i.id.clone()),
                );
                Ok(answer)
            })?;
            // What was moved or made for a comment stays what it is about, wherever it is now.
            if let Some(ids) = landing.scope.0
                && let Some(thread) = arg_opt_str(landing.args, "within")
                && let Some(thread) = whole.threads.get_mut(thread)
            {
                let ids: BTreeSet<String> = ids.into_iter().chain(new).collect();
                let elements = &mut thread.anchor.elements;
                let more = ids.into_iter().filter(|id| !elements.contains(id)).collect::<Vec<_>>();
                elements.extend(more);
            }
            Ok((answer, area))
        })?;
        self.show_work(live, area);
        Ok(answer)
    }

    pub(super) fn add_items(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let given = list(args, "items")?;
        if given.is_empty() {
            return err("`items` is a list of what to put on the board.");
        }
        self.put_items(path, live, args, given, None)
    }

    pub(super) fn connect(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let given = list(args, "arrows")?;
        if given.is_empty() {
            return err("`arrows` is a list of arrows, each with a `from` and a `to`.");
        }
        self.put_items(path, live, args, given, Some(ItemKind::Arrow))
    }

    fn put_items(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
        given: &[Value],
        kind: Option<ItemKind>,
    ) -> Result<Value, ToolError> {
        let whole = self.board(live)?;
        // Nor is the id of an item that is only suggested, or was when the suggestion was made.
        let taken: BTreeSet<String> = whole.suggestions.values().map(|s| s.item.clone()).collect();
        // The ids come first, since a suggestion's reason is by id.
        let ids = make(&mut with_own(&whole).0, given, kind.clone(), &taken)?;
        let landing = Landing {
            args,
            reasons: reasons(&ids, given),
            scope: Scope::default(),
            named: vec![],
            tidies: false,
        };
        let folder = self.root.join(path);
        self.write_board(live, landing, |board, whole, landing, area| {
            let waits = landing.all_wait(&whole.board.head.mode)?;
            let into = given.iter().filter_map(|args| arg_opt_str(args, "in"));
            if let Some(section) = into
                .filter(|id| board.items.contains_key(*id))
                .find(|section| !landing.scope.has(section))
            {
                return Err(outside(section));
            }
            let ids = make(board, given, kind, &taken)?;
            let had: BTreeSet<String> = board.items.keys().cloned().collect();
            colour_as_there(board, &ids, given);
            settle(board, &ids, given, args, area, waits, &taken)?;
            let mut out = json!({});
            let made = board.items.keys().filter(|id| !had.contains(*id));
            let made: Vec<String> = made.cloned().collect();
            if waits {
                say_outside(board, &ids, given, &mut out);
            }
            let missing = missing_files(&self.root, &folder, board, &ids);
            if !missing.is_empty() {
                out["missing_files"] = json!(missing);
            }
            let mut places = vec![("added", ids)];
            if !made.is_empty() {
                places.push(("made_for_layout", made));
            }
            Ok(Done { answer: out, places })
        })
    }

    pub(super) fn update_items(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let (given, remove) = (list(args, "items")?, names(args, "remove")?);
        if given.is_empty() && remove.is_empty() {
            return err("Give `items` to change, or `remove`.");
        }
        let id = |args: &Value| arg_str(args, "id").map(String::from);
        let ids = given.iter().map(id).collect::<Result<Vec<String>, _>>()?;
        let landing = Landing {
            args,
            reasons: reasons(&ids, given),
            scope: Scope::default(),
            named: ids.iter().chain(&remove).cloned().collect(),
            tidies: false,
        };
        let folder = self.root.join(path);
        self.write_board(live, landing, |board, whole, landing, _| {
            let all_wait = landing.all_wait(&whole.board.head.mode)?;
            for id in ids.iter().chain(&remove) {
                let goes = own(whole, id).is_some_and(|(_, s)| s.after.is_none());
                let goes = goes && !remove.contains(id);
                if !board.items.contains_key(id)
                    || (goes && arg_opt_str(landing.args, "mode") != Some("direct"))
                {
                    return Err(no_item(whole, id));
                }
                if !landing.scope.has(id) {
                    return Err(outside(id));
                }
                if board.items[id].locked {
                    return err(format!(
                        "`{id}` is locked, so it stays as it is. Ask the person to unlock it."
                    ));
                }
            }
            for (id, args) in ids.iter().zip(given) {
                let was = board.items[id].clone();
                let mut item = was.clone();
                set_fields(&mut item, args)?;
                // It keeps its place among them while it is still between the same two.
                if !(Item { id: String::new(), ..was.clone() }).is_twin(&item) {
                    go_after_twins(board, &mut item);
                }
                // Without a size of its own it has the usual one.
                if let Some(rect) = item.rect().filter(|_| !item.is_arrow()) {
                    (item.width, item.height) = (Some(rect.width), Some(rect.height));
                }
                // The words may need more room, and an item that moves takes along what is in it.
                let place = (item.x, item.y);
                (item.x, item.y) = (was.x, was.y);
                let says_more = args.get("height").is_some_and(Value::is_null)
                    || item.text != was.text
                    || item.font_size != was.font_size
                    || item.bold != was.bold
                    || item.bold_words != was.bold_words
                    || item.owner != was.owner
                    || item.date != was.date;
                board.items.insert(id.clone(), item.clone());
                if item.is_arrow() {
                    check_ends(board, &item)?;
                } else if says_more
                    && args["height"].is_null()
                    && (args.get("height").is_some() || !stays_small(&was, &item))
                {
                    // Nothing makes room for words that the person has yet to accept.
                    let mode = &whole.board.head.mode;
                    match landing.waits(mode, Some(&was), Some(&item))? {
                        true => {
                            board.items.get_mut(id).into_iter().for_each(fit_text);
                            if all_wait {
                                grow_quietly(board, id);
                            }
                        }
                        false => refit(board, id),
                    }
                }
                let has_place = has_place(args);
                match args.get("in") {
                    Some(Value::String(section)) if has_place && !section.is_empty() => {
                        return err(format!(
                            "Give `{id}` a place or a section with `in`, not both."
                        ));
                    }
                    // Out of its section, to a place of its own.
                    into if into.is_none() || has_place => {
                        if place != (was.x, was.y)
                            && let (Some(x), Some(y)) = place
                        {
                            move_to(board, id, x, y);
                        }
                    }
                    Some(_) if item.is_arrow() => {}
                    into => {
                        let section =
                            into.and_then(Value::as_str).filter(|section| !section.is_empty());
                        if let Some(section) = section
                            && (!board.items.get(section).is_some_and(Item::is_section)
                                || is_under(board, section, id))
                        {
                            return err(format!(
                                "`{id}` cannot go in `{section}`, which is not a section here."
                            ));
                        }
                        if let Some(section) = section.filter(|section| !landing.scope.has(section))
                        {
                            return Err(outside(section));
                        }
                        if board.sections().get(id.as_str()).copied() != section {
                            match section.filter(|_| all_wait) {
                                Some(section) => {
                                    slip_into(board, std::slice::from_ref(id), section)
                                }
                                None => move_into(board, std::slice::from_ref(id), section),
                            }
                        }
                    }
                }
            }
            let gone = board.remove(&remove);
            let mut out = json!({});
            if !gone.is_empty() {
                out["removed"] = json!(gone);
            }
            if all_wait {
                say_outside(board, &ids, given, &mut out);
            }
            let missing = missing_files(&self.root, &folder, board, &ids);
            if !missing.is_empty() {
                out["missing_files"] = json!(missing);
            }
            Ok(Done { answer: out, places: vec![("changed", ids.clone())] })
        })
    }

    pub(super) fn arrange(&self, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let (as_, ids, direction) = (arg_str(args, "as")?, names(args, "items")?, direction(args)?);
        let groups = list(args, "groups")?.iter().map(|group| {
            let color = match group.get("color") {
                None | Some(Value::Null) => None,
                Some(color) => Some(one_of("a group", "color", color, &COLORS)?),
            };
            let title = arg_str(group, "title")?.trim().to_string();
            if title.is_empty() {
                return err("Each group needs a title.");
            }
            Ok(Group { title, color, items: names(group, "items")? })
        });
        let groups = groups.collect::<Result<Vec<Group>, ToolError>>()?;
        if as_ == "themes" && groups.is_empty() {
            return err("`themes` needs `groups`, each with a `title` and its `items`.");
        }
        let columns = args.get("columns").and_then(Value::as_u64).map(|n| n.max(1) as usize);
        let landing = Landing {
            args,
            reasons: BTreeMap::new(),
            scope: Scope::default(),
            named: vec![],
            tidies: true,
        };
        self.write_board(live, landing, |board, whole, landing, _| {
            let given = || ids.iter().chain(groups.iter().flat_map(|group| &group.items));
            for id in given() {
                if !board.items.contains_key(id) {
                    return Err(no_item(whole, id));
                }
                if !landing.scope.has(id) {
                    return Err(outside(id));
                }
            }
            let mut order = match (ids.is_empty(), &landing.scope.0) {
                (false, _) => ids.clone(),
                (true, Some(scope)) => {
                    scope.iter().filter(|id| board.items.contains_key(*id)).cloned().collect()
                }
                (true, None) => board.items.keys().cloned().collect::<Vec<_>>(),
            };
            if ids.is_empty() && as_ == "flow" {
                // Steps that go round begin where they begin now.
                let along = |id: &String| {
                    let at = board.items[id].rect().unwrap_or_default();
                    if direction == Direction::Right { (at.x, at.y) } else { (at.y, at.x) }
                };
                order.sort_by(|a, b| {
                    let (a, b) = (along(a), along(b));
                    a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1))
                });
            }
            let ids = order;
            let mut taken: BTreeSet<String> =
                whole.suggestions.values().map(|s| s.item.clone()).collect();
            // What the comment is not about is out of the way meanwhile, so that no section or
            // timeline of it is used again.
            let shown = board.clone();
            let rest = |item: &Item| !item.is_arrow() && !landing.scope.has(&item.id);
            for (id, item) in shown.items.iter().filter(|(_, item)| rest(item)) {
                board.items.remove(id);
                taken.insert(id.clone());
                taken.extend(item.extra.get(MADE).and_then(Value::as_str).map(String::from));
            }
            let new_id = |board: &Board, name: &str| free_id(board, name, "section", &taken);
            let before: BTreeSet<String> = board.items.keys().cloned().collect();
            let (mut out, mut places) = (json!({ "arranged": as_ }), Vec::new());
            let done = match as_ {
                "flow" => flow(board, &ids, direction),
                "tree" => tree(board, &ids, direction),
                "grid" => grid(board, &ids, columns),
                "themes" => themes(board, &groups, new_id).map(|made| {
                    places.push(("sections", made.sections));
                    if !made.removed.is_empty() {
                        out["removed"] = json!(made.removed);
                    }
                }),
                "timeline" => timeline(board, &ids, new_id).map(|made| {
                    out["scale"] = json!(made.scale.unit());
                    places.push(("lanes", made.lanes));
                    if !made.undated.is_empty() {
                        out["undated"] = json!(made.undated);
                    }
                }),
                _ => return err("`as` is `themes`, `timeline`, `flow`, `tree` or `grid`."),
            };
            done.map_err(|e| ToolError::new(e.to_string()))?;
            for (id, item) in &mut board.items {
                if !before.contains(id) {
                    item.by.get_or_insert_with(|| "claude".into());
                }
            }
            if landing.scope.0.is_some() {
                // All of it goes where nothing else is, as one.
                let sections = board.sections();
                let mine = |id: &str| {
                    let given = ids.iter().chain(groups.iter().flat_map(|group| &group.items));
                    given.into_iter().any(|i| i == id) || shown.items.get(id) != board.items.get(id)
                };
                let block = board.items.keys().filter(|id| {
                    let mut up =
                        std::iter::successors(Some(id.as_str()), |id| sections.get(id).copied());
                    up.any(mine)
                });
                let block: Vec<String> = block.cloned().collect();
                board.items.extend(
                    shown
                        .items
                        .iter()
                        .filter(|(_, i)| rest(i))
                        .map(|(k, i)| (k.clone(), i.clone())),
                );
                let of = block.iter().filter_map(|id| board.items[id].rect());
                if let Some(Rect { x, y, .. }) = Rect::around(of) {
                    place_at(board, &block, x, y);
                }
            }
            Ok(Done { answer: out, places })
        })
    }

    pub(super) fn settle_suggestion(
        &self,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let id = arg_str(args, "suggestion")?;
        let Some(accept) = args.get("accept").and_then(Value::as_bool) else {
            return err("`accept` is true or false.");
        };
        self.change_board(live, |whole| resolve(whole, id, accept))
    }
}

/// Whether `id` is `other`, or is in it.
fn is_under(board: &Board, id: &str, other: &str) -> bool {
    let sections = board.sections();
    std::iter::successors(Some(id), |id| sections.get(id).copied()).any(|up| up == other)
}

/// The files that pictures and videos name and that are not there yet.
fn missing_files(root: &Path, folder: &Path, board: &Board, ids: &[String]) -> Vec<String> {
    let files = ids.iter().filter_map(|id| board.items.get(id)?.src.clone());
    files.filter(|src| asset(root, folder, src).is_none()).collect()
}
