//! The kit panel of the canvas page: what a kit is, whether it can be changed here, and a change to
//! one of its tokens.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::sync::Mutex;

use canvas_engine::docs::write_atomic;
use canvas_engine::kits::{KitSource, check_kit, css_value, is_safe_css};
use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::kit::{DrawnKit, Kits, STARTER, plain_styles};
use crate::kit_tools::{check_all, may_change_kits};
use crate::store::inside;

/// One token as the person set it. `from` and `to` are its `$value`; `to` is null to take a token
/// out of the kit's own file again, and leave it to the kit it borrows from.
#[derive(Debug, Deserialize)]
pub struct Change {
    pub theme: Theme,
    /// Its path in the token file, such as `color.accent`.
    pub path: String,
    pub from: Value,
    pub to: Value,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    Light,
    Dark,
    Base,
}

impl Theme {
    fn name(self) -> &'static str {
        match self {
            Theme::Light => "light",
            Theme::Dark => "dark",
            Theme::Base => "base",
        }
    }
}

/// Why a change was not made.
#[derive(Debug)]
pub struct Unchanged {
    pub why: String,
    /// The token is not as the page has it, so somebody else changed it.
    pub stale: bool,
}

impl<T: Into<String>> From<T> for Unchanged {
    fn from(why: T) -> Self {
        Self { why: why.into(), stale: false }
    }
}

/// A change reads a file and writes it, so there is one at a time.
static WRITING: Mutex<()> = Mutex::new(());

impl Kits {
    /// A short text that is another one whenever the kit of a design would look otherwise, or the
    /// project's choice of kits is another. It is asked for often, so files are not read for it.
    pub fn look(&self, id: &str) -> String {
        let mut hash = DefaultHasher::new();
        let found = self.all();
        (found.settings.locked, &found.settings.kit).hash(&mut hash);
        for kit in &found.kits {
            (&kit.id, &kit.label).hash(&mut hash);
        }
        let (drawn, problems) = self.for_design(id);
        problems.hash(&mut hash);
        for kit in drawn.iter().flat_map(|drawn| [&drawn.kit, &drawn.parts]) {
            (&kit.id, &kit.version, &kit.dir).hash(&mut hash);
            let parts = kit.components.iter().flat_map(|c| {
                [c.catalog.clone(), c.module.clone(), c.styles.clone(), plain_styles(&c.styles)]
            });
            let fonts = kit.fonts.iter().map(|font| font.file.clone());
            let files = kit.tokens.values().chain(&kit.rules).cloned().chain(fonts).chain(parts);
            for path in files.chain(["kit.json".to_string()]) {
                let about = std::fs::metadata(kit.dir.join(&path)).ok();
                (path, about.map(|m| (m.len(), m.modified().ok()))).hash(&mut hash);
            }
            let icons = kit.icons.iter().filter_map(|folder| kit.dir.join(folder).read_dir().ok());
            let mut icons: Vec<_> = icons
                .flatten()
                .flatten()
                .map(|icon| {
                    let about = icon.metadata().ok();
                    (icon.file_name(), about.map(|m| (m.len(), m.modified().ok())))
                })
                .collect();
            icons.sort();
            icons.hash(&mut hash);
        }
        format!("{:016x}", hash.finish())
    }

    /// Why a kit is not changed in this project, when it is not.
    fn fixed(&self, root: &Path, drawn: &DrawnKit) -> Option<String> {
        if let Err(why) = may_change_kits(&self.all().settings) {
            return Some(why.0);
        }
        let kit = &drawn.kit;
        let made_here = kit.source == KitSource::Local
            && self.starter.as_ref() != Some(&kit.dir)
            && inside(root, &kit.dir);
        let starter = self.starter.as_ref() == Some(&kit.dir);
        (!made_here).then(|| match starter {
            true => format!(
                "{} comes with the plugin and cannot be changed here. Ask the AI to make a kit of your own from it.",
                kit.label
            ),
            false => format!(
                "{} is not made in this project, so it is changed where it is made. Ask the AI to make a kit of your own from it.",
                kit.label
            ),
        })
    }

    /// What the panel says about the kit of a design, beside its tokens.
    pub fn about(&self, root: &Path, id: &str) -> Result<Value, String> {
        let look = self.look(id);
        let (drawn, mut errors) = self.for_design(id);
        let mut drawn = drawn?;
        let found = self.all();
        let mut fixed = self.fixed(root, &drawn);
        // What is wrong with a kit is for those who can put it right.
        let check = match fixed {
            Some(_) => Default::default(),
            None => check_all(self, &drawn.kit.dir).1,
        };
        errors.extend(check.errors);
        // As in `bundle`: with a mistake in its files, the page has the starter kit.
        if let Some(problem) = drawn.bundle().err().filter(|_| drawn.kit.id != STARTER) {
            if !errors.contains(&problem) {
                errors.push(problem);
            }
            drawn = self.starter().and_then(|kit| self.drawn(kit))?;
            fixed = self.fixed(root, &drawn);
        }
        let kits: Vec<Value> =
            found.kits.iter().map(|kit| json!({ "id": kit.id, "name": kit.label })).collect();
        Ok(json!({
            "id": drawn.kit.id,
            "name": drawn.kit.label,
            "version": drawn.kit.version,
            "description": drawn.kit.description,
            "look": look,
            "fixed": fixed,
            "locked": found.settings.locked,
            "kits": kits,
            "errors": errors,
            "warnings": check.warnings,
        }))
    }

    /// Write changed tokens into the files of the kit a design is drawn with. All of them are
    /// written or none is. Gives what each was in the kit's own file, or null, to go back to.
    pub fn change_tokens(
        &self,
        root: &Path,
        id: &str,
        kit: &str,
        changes: &[Change],
    ) -> Result<Vec<Value>, Unchanged> {
        let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
        let drawn = self.for_design(id).0?;
        if drawn.kit.id != kit {
            return Err("This design has another kit now.".into());
        }
        if let Some(why) = self.fixed(root, &drawn) {
            return Err(why.into());
        }
        let now = drawn.tokens();
        let mut files: Map<String, Value> = Map::new();
        let mut were = Vec::new();
        for change in changes {
            let Change { theme, path, from, to } = change;
            let whole = match theme {
                Theme::Light => &now.light,
                Theme::Dark => &now.dark,
                Theme::Base => &now.base,
            };
            let keys: Vec<&str> = path.split('.').collect();
            let node = keys.iter().try_fold(whole, |node, key| node.get(key));
            let node = node.filter(|node| node.get("$value").is_some());
            let node = node.ok_or_else(|| Unchanged {
                why: format!("The kit has no token `{path}`."),
                stale: true,
            })?;
            // By what they say, since a browser writes 1.0 as 1.
            if css_value(&node["$value"]) != css_value(from) {
                return Err(Unchanged {
                    why: format!(
                        "`{path}` was changed meanwhile, so it was left as it is. Look at it again."
                    ),
                    stale: true,
                });
            }
            if !to.is_null() {
                fits(path, to)?;
            }
            let file = drawn.kit.tokens.get(theme.name()).ok_or_else(|| {
                format!(
                    "The kit has no file for its {} tokens. Ask the AI to add one.",
                    theme.name()
                )
            })?;
            if !files.contains_key(file) {
                files.insert(file.clone(), read(&drawn, file)?);
            }
            were.push(put(&mut files[file], &keys, node, to));
        }

        let dir = &drawn.kit.dir;
        let before = check_kit(dir).1.errors;
        let mut old = Vec::new();
        let mut write = || -> Result<(), String> {
            for (path, json) in &files {
                let file = drawn.kit.file(path).ok_or_else(|| format!("`{path}` is gone."))?;
                let unsaved = |e: std::io::Error| format!("Could not write `{path}`: {e}");
                let text = std::fs::read(&file).map_err(unsaved)?;
                write_atomic(&file, format!("{json:#}\n").as_bytes())
                    .map_err(|e| format!("Could not write `{path}`: {e}"))?;
                old.push((file, text));
            }
            // The checker has the last word on what a kit may hold.
            let wrong = check_kit(dir).1.errors;
            match wrong.into_iter().find(|error| !before.contains(error)) {
                Some(error) => Err(error),
                None => Ok(()),
            }
        };
        let written = write();
        if written.is_err() {
            for (file, text) in old {
                let _ = write_atomic(&file, &text);
            }
        }
        Ok(written.map(|()| were)?)
    }
}

/// Whether a value can stand in a stylesheet at all. Whether it is a colour or a length, the page asks
/// the browser, which knows every way to write one; the checker warns of what it cannot read.
fn fits(path: &str, value: &Value) -> Result<(), String> {
    let plain = |v: &Value| v.is_string() || v.is_number();
    let whole =
        plain(value) || value.as_array().is_some_and(|v| !v.is_empty() && v.iter().all(plain));
    let css = css_value(value);
    if !whole || css.trim().is_empty() || !is_safe_css(&css) {
        return Err(format!("That cannot be the value of `{path}`."));
    }
    Ok(())
}

fn read(drawn: &DrawnKit, path: &str) -> Result<Value, String> {
    let file = drawn.kit.file(path).ok_or_else(|| format!("The kit has no file `{path}`."))?;
    let text = std::fs::read(file).map_err(|e| format!("Could not read `{path}`: {e}"))?;
    match serde_json::from_slice(&text) {
        Ok(json @ Value::Object(_)) => Ok(json),
        _ => Err(format!("`{path}` is not a JSON object. Fix the file first.")),
    }
}

/// Give the token at `keys` its new value, or take it out, and say what it was in this file. One the
/// file does not have yet is written as it is in the whole kit (`like`), with its type and description.
fn put(file: &mut Value, keys: &[&str], like: &Value, to: &Value) -> Value {
    let Some((key, groups)) = keys.split_last() else { return Value::Null };
    let mut group = file;
    for key in groups {
        if !group[*key].is_object() {
            group[*key] = json!({});
        }
        group = &mut group[*key];
    }
    let was = group[*key]["$value"].clone();
    if to.is_null() {
        if let Some(group) = group.as_object_mut() {
            group.shift_remove(*key);
        }
        return was;
    }
    let token = &mut group[*key];
    if was.is_null() {
        *token = like.clone();
    }
    token["$value"] = to.clone();
    was
}
