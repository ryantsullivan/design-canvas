//! Claude's tools for boards. [`specs`] has their names, descriptions and input schemas.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::yrs::Transact;
use canvas_engine::{Engine, Persist, ToolError, ToolOutput, ToolSpec, doc_key, encode_query};
use design_model::{Anchor, Board, EditMode, Item, Rect, Status};
use serde_json::{Value, json};

use super::templates::{TEMPLATES, Template};
use super::{FILE, KIND, Whiteboard, land, live, write};
use crate::claudes::Makes;
use crate::module::{DesignModule, design_path, holds_design};
use crate::store::inside;
use crate::tools::{CLAUDE, blocking, create, err};

/// The most items an outline has in full. A larger board is read section by section.
const MAX_WHOLE: usize = 100;
/// The most items in one answer.
const MAX_READ: usize = 400;

pub(crate) fn path_schema() -> Value {
    json!({ "type": "string", "description": "The board's folder, relative to the project, such as `boards/onboarding`." })
}

fn area_schema() -> Value {
    let side = json!({ "type": "number" });
    json!({
        "type": "object",
        "properties": { "x": side, "y": side, "width": side, "height": side },
        "required": ["x", "y", "width", "height"]
    })
}

pub fn specs() -> Vec<ToolSpec> {
    let mut specs = read_specs();
    specs.extend(write::specs());
    specs
}

fn read_specs() -> Vec<ToolSpec> {
    let templates: Vec<&str> = TEMPLATES.iter().map(|t| t.name).collect();
    let what: Vec<String> = TEMPLATES.iter().map(|t| format!("`{}`: {}", t.name, t.what)).collect();
    let mut area = area_schema();
    area["description"] = json!("Read the items in this area.");
    vec![
        ToolSpec::new(
            "open_board",
            "Open a whiteboard in the canvas and return the link to give the person, with the board's outline. Makes the board when the folder has none.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "title": { "type": "string", "description": "For a new board: its title." },
                    "template": { "enum": templates, "description": format!("What a new board, or one with nothing on it yet, starts with. {}. `blank` when missing.", what.join("; ")) },
                    "kit": { "type": "string", "description": "For a new board: the id of the kit whose colours and type it has, from list_kits. The project's default when missing." }
                },
                "required": ["path"]
            }),
        ),
        ToolSpec::new(
            "read_board",
            "Read a board: its sections, its items with their places and words, and its open suggestions. A large board gives only its sections and what is in none of them: read the rest with `section` or `area`. An item's `in` is the section it lies in.",
            json!({
                "type": "object",
                "properties": {
                    "path": path_schema(),
                    "section": { "type": "string", "description": "The id of a section, to read what is in it and the arrows that lead there." },
                    "area": area
                },
                "required": ["path"]
            }),
        )
        .read_only(),
    ]
}

/// An item for Claude. The points of a stroke say nothing in words, so they are only counted.
pub(crate) fn item_json(item: &Item, section: Option<&str>) -> Value {
    let mut out = json!(item);
    if !item.points.is_empty() {
        out["points"] = json!(item.points.len());
    }
    if let Some(section) = section {
        out["in"] = json!(section);
    }
    out
}

/// The items a comment is about, as they are now.
pub(crate) fn about(board: &Board, anchor: &Anchor) -> Vec<Value> {
    let sections = board.sections();
    let ids = named(board, anchor);
    let items = ids.iter().filter_map(|id| board.items.get(*id)).take(MAX_READ);
    items.map(|item| item_json(item, sections.get(&*item.id).copied())).collect()
}

/// The ids of the items a comment names or whose area they are in, with what is in the sections among
/// them and the arrows between them.
pub(crate) fn named<'a>(board: &'a Board, anchor: &Anchor) -> BTreeSet<&'a str> {
    let mut ids = anchor.area.map(|area| board.in_area(&area)).unwrap_or_default();
    let named = anchor.elements.iter().filter_map(|id| board.items.get_key_value(id));
    ids.extend(named.map(|(id, _)| id.as_str()));
    let sections = board.sections();
    let up = |id: &str| std::iter::successors(sections.get(id), |id| sections.get(*id));
    let inside = sections.keys().filter(|id| up(id).any(|section| ids.contains(section)));
    let inside: Vec<&str> = inside.copied().collect();
    ids.extend(inside);
    let arrows = board.items.values().filter(|i| i.bound().count() == 2);
    let arrows: Vec<&str> =
        arrows.filter(|i| i.bound().all(|on| ids.contains(&**on))).map(|i| &*i.id).collect();
    ids.extend(arrows);
    ids
}

/// The title a new design or board gets.
pub(crate) fn title_of(path: &str, args: &Value) -> String {
    let last = path.rsplit('/').next().unwrap_or(path).replace(['-', '_'], " ");
    let given = arg_opt_str(args, "title").map(str::trim).filter(|title| !title.is_empty());
    let title = given.unwrap_or(&last);
    let mut letters = title.chars();
    letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default()
}

fn area_of(args: &Value) -> Result<Option<Rect>, ToolError> {
    match args.get("area") {
        None | Some(Value::Null) => Ok(None),
        Some(area) => serde_json::from_value(area.clone()).map(Some).map_err(|_| {
            ToolError::new("`area` has an `x`, `y`, `width` and `height`, each a number of pixels.")
        }),
    }
}

impl DesignModule {
    pub(crate) async fn board_answer(
        &self,
        engine: &Arc<Engine>,
        name: &str,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        let path = design_path(arg_str(args, "path")?)?;
        if name == "open_board" {
            return self.open_board(engine, &path, args).await;
        }
        let live = self.board_doc(engine, &path).await?;
        self.presence.show_on_board(&live, name);
        let result = match name {
            "look" => return self.look_at_board(&path, &live, args).await,
            crate::export::TOOL => self.export_board(&path, &live, args).await?,
            crate::export::CONVERT => self.convert_board(engine, &path, &live, args).await?,
            "read_board" => return Ok(ToolOutput::json(self.read_part(&path, &live, args)?)),
            "add_items" => self.add_items(&path, &live, args)?,
            "connect" => self.connect(&path, &live, args)?,
            "update_items" => self.update_items(&path, &live, args)?,
            "arrange" => self.arrange(&live, args)?,
            "resolve_suggestion" => self.settle_suggestion(&live, args)?,
            "reply" => {
                self.change_board(&live, |whole| crate::converse::answer(&mut whole.threads, args))?
            }
            "resolve" => {
                self.change_board(&live, |whole| crate::converse::close(&mut whole.threads, args))?
            }
            _ => return err(format!("`{name}` is for designs, and `{path}` is a board.")),
        };
        // On disk before the answer, so what Claude reads there next is what it wrote.
        engine.docs.flush(&live.key).await.map_err(|e| {
            ToolError::new(format!("The change is on the board but not saved yet: {e:#}"))
        })?;
        Ok(ToolOutput::json(result))
    }

    async fn open_board(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        args: &Value,
    ) -> Result<ToolOutput, ToolError> {
        if holds_design(&self.root, path) {
            return err(format!(
                "`{path}` is a design. Open it with open_design, or give the board a folder of its own, such as `boards/onboarding`."
            ));
        }
        let template = match arg_opt_str(args, "template") {
            None => None,
            Some(name) => Some(Template::find(name).ok_or_else(|| {
                let names: Vec<&str> = TEMPLATES.iter().map(|t| t.name).collect();
                ToolError::new(format!("`template` is one of `{}`.", names.join("`, `")))
            })?),
        };
        let file = self.root.join(path).join(FILE);
        if let Some(live) = engine.docs.get(&doc_key(KIND, path))
            && !file.exists()
            && !self.is_deleted(path)
        {
            // The file went while the board is open. The canvas still has it all, so put it back.
            let (store, path) = (self.boards.clone(), path.to_string());
            blocking(move || store.save(&path, live.doc())).await??;
        }
        let created = !file.exists();
        if created {
            self.not_held(engine, path)?;
            if !inside(&self.root, &file) {
                return err(format!(
                    "`{path}` leads outside the project. Choose a folder inside it, such as `boards/onboarding`."
                ));
            }
            let mut board = Board::new(&title_of(path, args));
            board.head.kit = self.kit_for_new(arg_opt_str(args, "kit")).await?;
            if let Some(template) = template {
                template.fill(&mut board);
            }
            let bytes = board.to_file();
            let (gone, at) = (self.store.gone.clone(), path.to_string());
            blocking(move || create(&file, &bytes).inspect(|()| gone.replaced(&at, KIND)))
                .await?
                .map_err(|e| ToolError::new(format!("Could not make a board there: {e}")))?;
        }
        let live = self.board_doc(engine, path).await?;
        // A person can make the board first, and then ask for a retro on it.
        if let Some(template) = template.filter(|t| !created && t.name != "blank") {
            self.change_board(&live, |whole| {
                if !whole.board.items.is_empty() || !whole.suggestions.is_empty() {
                    return err(format!(
                        "`{path}` has something on it already, and a template is for an empty board. Open it without `template`, or choose another folder."
                    ));
                }
                if matches!(whole.board.head.mode, EditMode::Suggest | EditMode::Other(_)) {
                    return err(
                        "Every change to this board waits for the person as a suggestion, so a template cannot be put on it. Suggest what belongs on it with add_items.",
                    );
                }
                template.fill(&mut whole.board);
                Ok(())
            })?;
            engine.docs.flush(&live.key).await.map_err(|e| {
                ToolError::new(format!("The template is on the board but not saved yet: {e:#}"))
            })?;
        }
        self.presence.show_on_board(&live, "open_board");
        let mut out = self.read_part(path, &live, &json!({}))?;
        out["created"] = json!(created);
        out["link"] = json!(engine.link(&format!("doc={}", encode_query(&doc_key(KIND, path)))));
        Ok(ToolOutput::json(out))
    }

    /// The outline of a board, or the items in a part of it.
    fn read_part(&self, path: &str, live: &LiveDoc, args: &Value) -> Result<Value, ToolError> {
        let whole = self.board(live)?;
        let (board, sections) = (&whole.board, whole.board.sections());
        let within = |id: &str, section: &str| {
            std::iter::successors(sections.get(id), |up| sections.get(*up)).any(|up| *up == section)
        };
        let give = |ids: Vec<&Item>| {
            let items = ids.iter().take(MAX_READ);
            let items: Vec<Value> =
                items.map(|item| item_json(item, sections.get(&*item.id).copied())).collect();
            let more = ids.len() - items.len();
            (items, more)
        };
        let asked: Option<BTreeSet<&str>> = match (arg_opt_str(args, "section"), area_of(args)?) {
            (Some(_), Some(_)) => return err("Give `section` or `area`, not both."),
            (Some(section), None) => {
                if !board.items.get(section).is_some_and(Item::is_section) {
                    return err(format!(
                        "There is no section `{section}` on this board. Read it without `section` to see the ones there are."
                    ));
                }
                let mut ids: BTreeSet<&str> =
                    sections.keys().copied().filter(|id| within(id, section)).collect();
                ids.insert(section);
                Some(ids)
            }
            (None, area) => area.map(|area| board.in_area(&area)),
        };
        if let Some(mut ids) = asked {
            // The arrows that lead to or from them say what they belong with.
            let arrows = board.items.values().filter(|i| i.bound().any(|on| ids.contains(&**on)));
            let arrows: Vec<&str> = arrows.map(|i| i.id.as_str()).collect();
            ids.extend(arrows);
            let (items, more) = give(ids.iter().filter_map(|id| board.items.get(*id)).collect());
            let mut out = json!({ "path": path, "items": items });
            if more > 0 {
                out["more"] = json!(more);
                out["note"] = json!("There are more. Read a smaller `area`.");
            }
            return Ok(out);
        }

        let threads = whole.threads.values();
        let open = threads.clone().filter(|t| t.status == Status::Open).count();
        let for_claude = threads.filter(|t| t.needs_claude()).count();
        let mut problems = board.problems();
        problems.extend(self.boards.problems(path));
        let mut out = json!({
            "path": path,
            "title": board.head.title,
            "kit": board.head.kit,
            "mode": board.head.mode,
            "count": board.items.len(),
        });
        if board.items.len() <= MAX_WHOLE {
            out["items"] = json!(give(board.items.values().collect()).0);
        } else {
            let mut held: BTreeMap<&str, usize> = BTreeMap::new();
            for section in sections.values() {
                *held.entry(section).or_default() += 1;
            }
            let titled = board.items.values().filter(|i| i.is_section()).map(|section| {
                let mut out = item_json(section, sections.get(&*section.id).copied());
                out["holds"] = json!(held.get(&*section.id).copied().unwrap_or(0));
                out
            });
            out["sections"] = titled.collect();
            let loose =
                |i: &&Item| !i.is_section() && !i.is_arrow() && !sections.contains_key(&*i.id);
            let (items, more) = give(board.items.values().filter(loose).collect());
            out["items"] = json!(items);
            out["note"] = json!(
                "The board is large, so `items` has only what is in no section, without the arrows. Read a section, or an area."
            );
            if more > 0 {
                out["more"] = json!(more);
            }
        }
        out["comments"] = json!({ "open": open, "for_you": for_claude });
        out["suggestions"] = suggestions(&whole);
        out["problems"] = json!(problems);
        Ok(out)
    }

    /// Change the board in one transaction, so nothing the person does falls in between. Nothing is
    /// written when `work` fails.
    pub(crate) fn change_board<T>(
        &self,
        live: &LiveDoc,
        work: impl FnOnce(&mut Whiteboard) -> Result<T, ToolError>,
    ) -> Result<T, ToolError> {
        let mut turn = self.claudes.turn(live);
        let mut txn = live.doc().transact_mut_with(CLAUDE);
        let before = self.boards.board(live.doc(), &txn)?;
        let mut whole = before.clone();
        let out = work(&mut whole)?;
        let makes = Makes::of(whole.board != before.board, whole.suggestions != before.suggestions);
        turn.write(&mut txn, makes, |txn| live::merge(txn, &before, &whole));
        Ok(out)
    }

    /// Say what the items of a selection are, as `items` in place of their ids.
    pub(crate) fn place_items(&self, engine: &Arc<Engine>, selection: &mut Value) {
        let path = selection["path"].as_str().unwrap_or_default();
        let Some(live) = engine.docs.get(&doc_key(KIND, path)) else { return };
        let Ok(whole) = self.board(&live) else { return };
        let ids = selection["items"].as_array().into_iter().flatten().filter_map(Value::as_str);
        let anchor = Anchor { elements: ids.map(String::from).collect(), ..Anchor::default() };
        selection["items"] = json!(about(&whole.board, &anchor));
    }
}

/// The open suggestions, for the outline.
fn suggestions(whole: &Whiteboard) -> Value {
    let describe = |(id, s): (&String, &design_model::ItemSuggestion)| {
        let mut out = json!({ "id": id, "item": s.item, "kind": s.kind(), "author": s.author.name,
            "reason": s.reason });
        if let Some(batch) = &s.batch {
            out["batch"] = json!(batch);
        }
        if let Some(after) = &s.after {
            out["after"] = item_json(after, None);
        }
        if let Some(why) = land::stale(whole, s) {
            out["stale"] = json!(why);
        }
        out
    };
    whole.suggestions.iter().map(describe).collect()
}

/// Every item of a board that has `query`, which is in lowercase.
pub(crate) fn search(path: &str, board: &Board, query: &str, found: &mut Vec<Value>) {
    let has = |text: &str| text.to_lowercase().contains(query);
    if has(&board.head.title) || has(path) {
        found.push(json!({ "path": path, "title": board.head.title }));
    }
    for item in board.items.values() {
        let alt = item.alt.as_deref().unwrap_or_default();
        if has(&item.text) || has(alt) || item.owner.as_deref().is_some_and(has) {
            let text: String = item.text.trim().chars().take(160).collect();
            found.push(
                json!({ "path": path, "item": item.id, "type": item.kind.name(), "text": text }),
            );
        }
    }
}
