//! `kit_from`: make a kit from files in the project, or from what Claude took from a brief.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use app_code::{shown, slashed};
use canvas_engine::color::Color;
use canvas_engine::docs::is_project_path;
use canvas_engine::kits::{KitSettings, change_project_config};
use canvas_engine::tools::{arg_opt_str, arg_str};
use canvas_engine::{ToolError, ToolSpec};
use serde_json::{Map, Value, json};

use super::{Order, is_family, make};
use crate::kit::Kits;
use crate::kit_tools::{check_all, may_change_kits};
use crate::module::design_path;
use crate::store::inside;
use crate::tools::err;

pub fn spec() -> ToolSpec {
    let colors = |theme: &str| {
        json!({
            "type": "object",
            "additionalProperties": { "type": "string" },
            "description": format!("Colours of the {theme} theme by role, such as {{ \"accent\": \"#0b5d4b\" }}. They are used as they are.")
        })
    };
    ToolSpec::new(
        "kit_from",
        "Make a kit in the project. `from` names files or folders to read: an app's styles, its theme and token files, font files, a logo. For a brand guide, a screenshot, a deck or a brief, read it yourself and pass what you see as `light`, `dark`, `fonts` and `tokens`; both ways can be used together, and what you pass wins. The rest is made to match, readable in both themes, and the kit is drawn with the starter kit's components. The answer says where each value is from, what was guessed, and what the checker finds. Look at the guesses with the person before the kit is used.",
        json!({
            "type": "object",
            "properties": {
                "id": { "type": "string", "description": "Lower-case letters, digits and hyphens, such as `acme`." },
                "label": { "type": "string", "description": "The kit's name for people." },
                "description": { "type": "string", "description": "The look in a sentence." },
                "from": { "type": "array", "items": { "type": "string" }, "description": "Files and folders in the project, such as `src/styles`. `.` is the whole project." },
                "light": colors("light"),
                "dark": colors("dark"),
                "fonts": {
                    "type": "object",
                    "properties": { "sans": { "type": "string" }, "serif": { "type": "string" }, "mono": { "type": "string" } },
                    "description": "Font families: `sans` for the interface, `serif` for reading, `mono` for code."
                },
                "tokens": { "type": "object", "description": "Other tokens by path, such as { \"radius.md\": \"4px\" }." },
                "guide": { "type": "string", "description": "The kit's guide.md: how a design gets this look beyond the tokens." },
                "folder": { "type": "string", "description": "Where the kit goes. `kits/<id>` unless given." },
                "replace": { "type": "boolean", "description": "Make a kit again that is there already. Its version, guide and rules stay; its tokens, fonts and logo are made new." }
            },
            "required": ["id"]
        }),
    )
}

fn texts(args: &Value, key: &str) -> Result<BTreeMap<String, String>, ToolError> {
    let map = match args.get(key) {
        None | Some(Value::Null) => return Ok(BTreeMap::new()),
        Some(Value::Object(map)) => map,
        Some(_) => return err(format!("`{key}` is an object with a text for each name.")),
    };
    let one = |(name, value): (&String, &Value)| match value.as_str().map(str::trim) {
        Some(text) if !text.is_empty() => Ok((name.clone(), text.to_string())),
        _ => err(format!("`{key}.{name}` must be a text.")),
    };
    map.iter().map(one).collect()
}

fn colors(args: &Value, theme: &str, roles: &Value) -> Result<BTreeMap<String, Color>, ToolError> {
    let one = |(role, value): (String, String)| {
        if !roles["color"][&role].is_object() {
            let roles = roles["color"].as_object().into_iter().flatten();
            let roles: Vec<&str> = roles
                .map(|(role, _)| role.as_str())
                .filter(|role| !role.starts_with('$'))
                .collect();
            return err(format!(
                "There is no color role `{role}`. The roles are {}.",
                roles.join(", ")
            ));
        }
        match Color::parse(&value) {
            Some(color) => Ok((role, color)),
            None => err(format!(
                "`{theme}.{role}` is not a color: `{value}`. Write it as #0b5d4b, or as rgb(), hsl() or oklch()."
            )),
        }
    };
    texts(args, theme)?.into_iter().map(one).collect()
}

/// The files and folders to read, each really inside the project.
fn sources(root: &Path, args: &Value) -> Result<Vec<PathBuf>, ToolError> {
    let list = match args.get("from") {
        None | Some(Value::Null) => return Ok(vec![]),
        Some(Value::String(one)) => vec![one.as_str()],
        Some(Value::Array(list)) if list.iter().all(Value::is_string) => {
            list.iter().filter_map(Value::as_str).collect()
        }
        Some(_) => return err("`from` is a list of files and folders in the project."),
    };
    let one = |path: &str| {
        let path = &*slashed(path);
        let here = matches!(path.trim(), "." | "./");
        let file = if here { root.to_path_buf() } else { root.join(path) };
        if !(here || is_project_path(path)) || !inside(root, &file) {
            return err(format!(
                "`{path}` is outside the project. Read it yourself, and pass its colors and fonts as `light`, `dark` and `fonts`."
            ));
        }
        if !file.exists() {
            return err(format!("There is nothing at `{path}`."));
        }
        Ok(file)
    };
    list.into_iter().map(one).collect()
}

pub fn kit_from(kits: &Kits, root: &Path, args: &Value) -> Result<Value, ToolError> {
    let found = kits.all();
    may_change_kits(&found.settings)?;
    let id = arg_str(args, "id")?.trim();
    let word = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit();
    if !(id.starts_with(word) && id.ends_with(word) && id.len() <= 64)
        || !id.chars().all(|c| word(c) || c == '-')
    {
        return err(format!(
            "`{id}` cannot be a kit's id. Use lower-case letters, digits and hyphens, such as `acme`."
        ));
    }
    let path = match arg_opt_str(args, "folder") {
        Some(folder) => design_path(folder)?,
        None => format!("kits/{id}"),
    };
    let folder = root.join(&path);
    if !inside(root, &folder) {
        return err(format!("`{path}` is outside the project."));
    }
    let same = |dir: &Path| {
        dir.canonicalize()
            .ok()
            .is_some_and(|d| folder.canonicalize().is_ok_and(|f| d.starts_with(f)))
    };
    if let Some(other) = found.kits.iter().find(|kit| kit.id == id && !same(&kit.dir)) {
        return err(format!(
            "There is a kit `{id}` already, in {}. Give this one another id.",
            other.dir.display()
        ));
    }
    let mut old = Map::new();
    if std::fs::read_dir(&folder).is_ok_and(|mut entries| entries.next().is_some()) {
        if args["replace"] != true {
            return err(format!(
                "`{path}` is not empty. Change the kit's own files to tune it, pass `replace` to make it again, or give another `folder`."
            ));
        }
        let kit = std::fs::read(folder.join("kit.json")).ok();
        old = kit.and_then(|kit| serde_json::from_slice(&kit).ok()).unwrap_or_default();
        if old.get("id") != Some(&json!(id)) {
            return err(format!(
                "`{path}` does not hold the kit `{id}`, so it is not replaced. Give another `folder`."
            ));
        }
        if old.get("components").is_some_and(|own| !own.is_null()) {
            return err(format!(
                "The kit in `{path}` has components of its own, which this would leave behind. Change its files instead."
            ));
        }
    }

    let starter = kits.starter().map_err(ToolError::new)?;
    let roles = starter.read_tokens().0;
    let fonts = texts(args, "fonts")?;
    if let Some(role) =
        fonts.keys().find(|role| !matches!(role.as_str(), "sans" | "serif" | "mono"))
    {
        return err(format!(
            "`fonts.{role}` is not one a kit has. It has `sans`, `serif` and `mono`."
        ));
    }
    if let Some(family) = fonts.values().find(|family| !is_family(family)) {
        return err(format!("`{family}` is not the name of one font family."));
    }
    let tokens = match args.get("tokens") {
        None | Some(Value::Null) => BTreeMap::new(),
        Some(Value::Object(map)) => map.clone().into_iter().collect(),
        Some(_) => return err("`tokens` is an object, such as { \"radius.md\": \"4px\" }."),
    };
    let text =
        |key: &str| arg_opt_str(args, key).map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    let was = |key: &str| Some(old.get(key)?.as_str()?.to_string());
    let order = Order {
        id: id.into(),
        label: text("label").or(was("label")).unwrap_or_else(|| {
            let words = super::read::words(id);
            words.iter().map(|word| super::read::title(word)).collect::<Vec<_>>().join(" ")
        }),
        description: text("description").or(was("description")),
        from: sources(root, args)?,
        light: colors(args, "light", &roles.light)?,
        dark: colors(args, "dark", &roles.dark)?,
        fonts,
        tokens,
        guide: text("guide"),
        kits: found.settings.dev.iter().cloned().chain([folder.clone()]).collect(),
        old: old.clone(),
    };
    for (key, text, most) in
        [("label", Some(&order.label), 80), ("description", order.description.as_ref(), 300)]
    {
        if text.is_some_and(|text| text.encode_utf16().count() > most) {
            return err(format!("`{key}` can be {most} characters long."));
        }
    }
    if order.from.is_empty() && order.light.is_empty() && order.dark.is_empty() {
        return err(
            "Say what the kit is made from: `from` for files in the project, or at least an accent color in `light`.",
        );
    }
    let made = make(root, &folder, &order, &starter).map_err(ToolError::new)?;

    let (kit, check) = check_all(kits, &folder);
    if kit.is_some() {
        add_to_project(root, &path)?;
    }
    Ok(json!({
        "kit": { "id": id, "label": order.label, "folder": path },
        "found": made.read, "guesses": made.guesses,
        "ok": check.ok(), "errors": check.errors, "warnings": check.warnings,
    }))
}

/// Every open canvas can use the kit from here on.
fn add_to_project(root: &Path, path: &str) -> Result<(), ToolError> {
    // Kits can be made side by side, and each adds to the list the others left.
    static TURN: Mutex<()> = Mutex::new(());
    let _turn = TURN.lock().unwrap_or_else(|broken| broken.into_inner());
    let dev = KitSettings::read(root).dev;
    let dev = dev.iter().filter(|dir| dir.starts_with(root)).map(|dir| shown(root, dir));
    let mut list: Vec<String> = dev.collect();
    if list.iter().any(|dir| dir == path) {
        return Ok(());
    }
    list.push(path.into());
    change_project_config(root, Map::from_iter([("kitDev".to_string(), json!(list))]))
        .map_err(ToolError::new)
}
