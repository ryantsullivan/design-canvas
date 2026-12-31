//! Releases of a kit: what changed since the last one, the version that follows from it, where the
//! project uses what is gone, and the plugin that others install.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use app_code::shown;
use canvas_engine::color::Color;
use canvas_engine::docs::write_atomic;
use canvas_engine::kits::{Kit, css_value, newer};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

/// What the last export held, beside the kit's own files. It is not part of what is exported.
pub const RECORD: &str = "release.json";
/// Folders with nothing a person wrote for this project.
const SKIP: [&str; 6] = ["node_modules", "target", "dist", "build", "out", "coverage"];
const TEXT: [&str; 20] = [
    "tsx", "ts", "jsx", "js", "mjs", "cjs", "css", "scss", "less", "html", "svg", "vue", "svelte",
    "astro", "md", "mdx", "json", "yaml", "yml", "toml",
];
const MAX_FILES: usize = 20_000;
const MAX_BYTES: u64 = 1_000_000;

/// A kit at one version, as far as a design can depend on it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Release {
    pub version: String,
    /// Tokens by path, such as `color.accent`, and then by theme.
    pub tokens: BTreeMap<String, BTreeMap<String, String>>,
    /// Props of each component, and the options of each.
    pub components: BTreeMap<String, BTreeMap<String, Prop>>,
    pub icons: BTreeSet<String>,
    pub fonts: BTreeSet<String>,
    /// Packages that the kit gives to artboards.
    pub packages: BTreeSet<String>,
    /// The name artboards import the components by.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub import: Option<String>,
    /// The fields of `kit.json` that say how the kit looks or is loaded.
    pub fields: BTreeMap<String, String>,
    /// A hash of every file.
    pub files: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Prop {
    #[serde(rename = "type")]
    pub kind: String,
    pub required: bool,
    #[serde(skip_serializing_if = "BTreeSet::is_empty")]
    pub options: BTreeSet<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Bump {
    None,
    Patch,
    Minor,
    Major,
}

#[derive(Debug)]
pub struct Changes {
    pub bump: Bump,
    /// Plain sentences, the ones that break something first.
    pub breaking: Vec<String>,
    pub other: Vec<String>,
    pub gone: Vec<Gone>,
}

/// A token that is no longer there.
#[derive(Debug, Serialize)]
pub struct Gone {
    pub token: String,
    /// The one to use in its place, when there is one like it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instead: Option<String>,
    /// Where the project uses it, such as `src/app.css:12`.
    pub used: Vec<String>,
}

impl Release {
    /// The kit as it is now.
    pub fn of(kit: &Kit) -> Result<Self, String> {
        let mut out = Self { version: kit.version.clone(), ..Self::default() };
        for (theme, path) in &kit.tokens {
            let file = kit.file(path).ok_or_else(|| format!("{path} is missing."))?;
            tokens(&json_file(&file)?, &mut Vec::new(), &mut |path, value| {
                out.tokens.entry(path).or_default().insert(theme.to_string(), value);
            });
        }
        if let Some(built) = &kit.components {
            let file = kit.file(&built.catalog).ok_or("The kit's catalog is missing.")?;
            for component in json_file(&file)?["components"].as_array().into_iter().flatten() {
                let Some(name) = component["name"].as_str() else { continue };
                let props = component["props"].as_object().into_iter().flatten();
                let props = props.map(|(name, prop)| {
                    let options = prop["options"].as_array().into_iter().flatten().map(css_value);
                    let required = prop["required"] == true;
                    let kind = prop["type"].as_str().unwrap_or_default().to_string();
                    (name.clone(), Prop { kind, required, options: options.collect() })
                });
                out.components.insert(name.into(), props.collect());
            }
        }
        if let Some(folder) = &kit.icons {
            let icons = std::fs::read_dir(kit.dir.join(folder)).into_iter().flatten().flatten();
            let names = icons.filter_map(|icon| icon.file_name().into_string().ok());
            out.icons = names.filter_map(|n| Some(n.strip_suffix(".svg")?.to_string())).collect();
        }
        out.fonts = kit.fonts.iter().map(|font| font.family.clone()).collect();
        let kit_json = json_file(&kit.dir.join("kit.json"))?;
        out.packages = kit_json["importMap"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, _)| k.clone())
            .collect();
        for field in ["fonts", "logo", "icons", "components", "importMap", "canvases", "rules"] {
            if let Some(value) = kit_json.get(field) {
                out.fields.insert(field.into(), value.to_string());
            }
        }
        out.import = kit
            .components
            .as_ref()
            .map(|_| kit_json["components"]["import"].as_str().unwrap_or("@kit").to_string());
        for path in files(&kit.dir)? {
            let bytes = if path == "kit.json" {
                // Its version changes with every release, which is no change of the kit.
                let mut kit = kit_json.clone();
                kit["version"] = Value::Null;
                kit.to_string().into_bytes()
            } else {
                std::fs::read(kit.dir.join(&path))
                    .map_err(|e| format!("Could not read {path}: {e}"))?
            };
            let hash = Sha256::digest(&bytes)[..8].iter().map(|b| format!("{b:02x}")).collect();
            out.files.insert(path, hash);
        }
        Ok(out)
    }

    /// What the last export in the kit's folder held.
    pub fn last(kit: &Kit) -> Result<Option<Self>, String> {
        let file = kit.dir.join(RECORD);
        if !file.is_file() {
            return Ok(None);
        }
        let read = serde_json::from_value(json_file(&file)?);
        read.map(Some).map_err(|e| format!("{RECORD} in the kit's folder cannot be read: {e}"))
    }

    /// What is different from `old`.
    pub fn since(&self, old: &Self) -> Changes {
        let (mut breaking, mut other, mut gone) = (Vec::new(), Vec::new(), Vec::new());
        let mut values = Vec::new();
        for (path, was) in &old.tokens {
            let Some(now) = self.tokens.get(path) else {
                breaking.push(format!("The token `{path}` is gone."));
                gone.push(Gone {
                    token: path.clone(),
                    instead: self.like(path, was, old),
                    used: vec![],
                });
                continue;
            };
            for (theme, value) in was {
                match now.get(theme) {
                    None => breaking
                        .push(format!("The token `{path}` is gone from the {theme} tokens.")),
                    Some(now) if now != value => {
                        values.push(format!("`{path}` ({theme}) from {value} to {now}"))
                    }
                    Some(_) => {}
                }
            }
        }
        if !values.is_empty() {
            other.push(format!("Changed values: {}.", values.join(", ")));
        }
        let new = |now: BTreeSet<&String>, was: BTreeSet<&String>| -> Vec<String> {
            now.difference(&was).map(|name| format!("`{name}`")).collect()
        };
        let mut added = |what: &str, names: Vec<String>| {
            if !names.is_empty() {
                other.push(format!("New {what}: {}.", names.join(", ")));
            }
        };
        added("tokens", new(self.tokens.keys().collect(), old.tokens.keys().collect()));
        added("components", new(self.components.keys().collect(), old.components.keys().collect()));
        for (what, one, now, was) in [
            ("icons", "icon", &self.icons, &old.icons),
            ("fonts", "font", &self.fonts, &old.fonts),
            ("packages", "package", &self.packages, &old.packages),
        ] {
            added(what, new(now.iter().collect(), was.iter().collect()));
            breaking.extend(was.difference(now).map(|name| format!("The {one} `{name}` is gone.")));
        }
        for (name, was) in &old.components {
            let Some(now) = self.components.get(name) else {
                breaking.push(format!("The component `{name}` is gone."));
                continue;
            };
            for (prop, was) in was {
                let Some(now) = now.get(prop) else {
                    breaking.push(format!("`{name}` has no prop `{prop}` any more."));
                    continue;
                };
                // Free text takes every option of a list, and content takes every text.
                let takes = match (was.kind.as_str(), now.kind.as_str()) {
                    (a, b) if a == b => true,
                    (_, "any")
                    | ("enum" | "icon", "string" | "content")
                    | ("string", "content") => true,
                    _ => false,
                };
                if !takes {
                    breaking.push(format!(
                        "`{prop}` of `{name}` was {} and is {} now.",
                        was.kind, now.kind
                    ));
                    continue;
                }
                if now.kind != was.kind {
                    other.push(format!(
                        "`{prop}` of `{name}` was {} and is {} now.",
                        was.kind, now.kind
                    ));
                }
                for option in was.options.difference(&now.options) {
                    if now.kind == was.kind {
                        breaking.push(format!(
                            "`{name}` does not take `{prop}=\"{option}\"` any more."
                        ));
                    }
                }
                if was.options.is_empty() && !now.options.is_empty() {
                    breaking.push(format!("`{name}` takes only some values for `{prop}` now."));
                }
                if now.required && !was.required {
                    breaking.push(format!("`{name}` needs `{prop}` now."));
                }
                if now.options.len() > was.options.len() && !was.options.is_empty() {
                    other.push(format!("`{name}` takes more values for `{prop}`."));
                }
            }
            for (prop, now) in now.iter().filter(|(prop, _)| !was.contains_key(*prop)) {
                match now.required {
                    true => breaking.push(format!("`{name}` needs the new prop `{prop}`.")),
                    false => other.push(format!("`{name}` has the new prop `{prop}`.")),
                }
            }
        }
        if let Some(was) = old.import.as_ref().filter(|was| self.import.as_ref() != Some(*was)) {
            breaking.push(format!("The components are not imported from `{was}` any more."));
        }
        let fields: BTreeSet<&String> = old.fields.keys().chain(self.fields.keys()).collect();
        let fields = fields.into_iter().filter(|f| old.fields.get(*f) != self.fields.get(*f));
        let fields: Vec<String> = fields.map(|field| format!("`{field}`")).collect();
        if !fields.is_empty() {
            other.push(format!("Changed in kit.json: {}.", fields.join(", ")));
        }
        // Files that change how nothing looks.
        let is_text = |path: &str| {
            path.ends_with(".md")
                || path.ends_with(".txt")
                || path.starts_with("examples/")
                || path == "kit.json"
        };
        let mut paths: Vec<&String> = old.files.keys().chain(self.files.keys()).collect();
        paths.sort();
        paths.dedup();
        let changed: Vec<&String> =
            paths.into_iter().filter(|p| old.files.get(*p) != self.files.get(*p)).collect();
        let bump = match (&breaking[..], &other[..], &changed[..]) {
            ([_, ..], ..) => Bump::Major,
            ([], [_, ..], _) => Bump::Minor,
            ([], [], []) => Bump::None,
            _ if changed.iter().all(|path| is_text(path)) => Bump::Patch,
            _ => Bump::Minor,
        };
        if !changed.is_empty() {
            let names: Vec<&str> = changed.iter().take(20).map(|path| path.as_str()).collect();
            let more = match changed.len() - names.len() {
                0 => String::new(),
                n => format!(" and {n} more"),
            };
            other.push(format!("Changed files: {}{more}.", names.join(", ")));
        }
        Changes { bump, breaking, other, gone }
    }

    /// A token that can stand in for one that is gone: a new one with the same value, then any with
    /// the same value, then the nearest colour.
    fn like(&self, path: &str, was: &BTreeMap<String, String>, old: &Self) -> Option<String> {
        let group = path.split('.').next()?;
        let there = || self.tokens.iter().filter(|(name, _)| name.split('.').next() == Some(group));
        let same = |new: bool| {
            there().find(|(name, now)| *now == was && old.tokens.contains_key(*name) != new)
        };
        if let Some((name, _)) = same(true).or_else(|| same(false)) {
            return Some(name.clone());
        }
        let (theme, value) = was.iter().next()?;
        let was = Color::parse(value)?.oklch();
        let far = |value: &str| {
            let now = Color::parse(value)?.oklch();
            let (a, b) = (was.h.to_radians(), now.h.to_radians());
            let x = was.c * a.cos() - now.c * b.cos();
            let y = was.c * a.sin() - now.c * b.sin();
            Some(((was.l - now.l).powi(2) + x * x + y * y).sqrt())
        };
        let all = there().filter_map(|(name, now)| Some((far(now.get(theme)?)?, name)));
        // Farther than this, it is another colour.
        let (far, name) = all.min_by(|a, b| a.0.total_cmp(&b.0))?;
        (far < 0.08).then(|| name.clone())
    }
}

/// The version after `last`, unless the kit names a later one that is enough of a step.
pub fn next_version(last: &str, now: &str, bump: Bump) -> String {
    let parts = |version: &str| {
        let core = version.split(['-', '+']).next().unwrap_or(version);
        let mut n = core.split('.').map(|n| n.parse::<u64>().unwrap_or(0));
        [(); 3].map(|()| n.next().unwrap_or(0))
    };
    let [major, minor, patch] = parts(last);
    // A version that is not finished yet can still change in any way.
    let unfinished = last.split('+').next().unwrap_or(last).split_once('-');
    if let Some((core, before)) = unfinished.filter(|_| bump != Bump::None) {
        if newer(now, last) {
            return now.into();
        }
        return match before
            .rsplit_once('.')
            .and_then(|(name, n)| Some((name, n.parse::<u64>().ok()?)))
        {
            Some((name, n)) => format!("{core}-{name}.{}", n + 1),
            None => format!("{core}-{before}.1"),
        };
    }
    let next = match bump {
        Bump::None => last.to_string(),
        Bump::Patch => format!("{major}.{minor}.{}", patch + 1),
        Bump::Minor => format!("{major}.{}.0", minor + 1),
        Bump::Major => format!("{}.0.0", major + 1),
    };
    if newer(now, &next) { now.into() } else { next }
}

fn json_file(file: &Path) -> Result<Value, String> {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    let bytes = std::fs::read(file).map_err(|e| format!("Could not read {name}: {e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("{name} is not valid JSON: {e}"))
}

fn tokens(json: &Value, path: &mut Vec<String>, found: &mut impl FnMut(String, String)) {
    if let Some(value) = json.get("$value") {
        return found(path.join("."), css_value(value));
    }
    for (name, node) in json.as_object().into_iter().flatten().filter(|(n, _)| !n.starts_with('$'))
    {
        path.push(name.clone());
        tokens(node, path, found);
        path.pop();
    }
}

/// The kit's files, by path in its folder. Hidden files are left out. A link to a file in the kit
/// counts as that file.
fn files(dir: &Path) -> Result<Vec<String>, String> {
    fn walk(kit: &Path, dir: &Path, at: &str, out: &mut Vec<String>) -> Result<(), String> {
        let problem = |e: std::io::Error| format!("Could not read the kit's folder: {e}");
        for entry in std::fs::read_dir(dir).map_err(problem)? {
            let entry = entry.map_err(problem)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let (kind, path) = (entry.file_type().map_err(problem)?, format!("{at}{name}"));
            if name.starts_with('.') || name == "node_modules" || path == RECORD {
                continue;
            }
            if kind.is_dir() {
                walk(kit, &entry.path(), &format!("{path}/"), out)?;
                continue;
            }
            if kind.is_symlink() {
                let to = entry.path().canonicalize().ok();
                if !to.is_some_and(|to| to.is_file() && to.starts_with(kit)) {
                    return Err(format!(
                        "{path} is a link to a folder or out of the kit. Put the files themselves there."
                    ));
                }
            }
            out.push(path);
        }
        Ok(())
    }
    let mut out = Vec::new();
    let real = dir.canonicalize().map_err(|e| format!("Could not read the kit's folder: {e}"))?;
    walk(&real, dir, "", &mut out)?;
    out.sort();
    Ok(out)
}

/// Find where the project uses each token that is gone.
///
/// What this wrote itself, the kit's exports and specimens, is made again and not changed by hand.
pub fn find_uses(root: &Path, kit: &Kit, gone: &mut [Gone]) {
    if gone.is_empty() {
        return;
    }
    let mut left = MAX_FILES;
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        let made = |file: &str| json_file(&folder.join(file)).unwrap_or_default();
        if made(".claude-plugin/plugin.json")["name"] == format!("{}-kit", kit.id)
            && folder != kit.dir.parent().unwrap_or(root)
            || made("canvas.json")["specimen"]["kit"] == kit.id
        {
            continue;
        }
        for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
            let (path, name) = (entry.path(), entry.file_name().to_string_lossy().into_owned());
            let Ok(kind) = entry.file_type() else { continue };
            if name.starts_with('.') || path == kit.dir {
                continue;
            }
            if kind.is_dir() && !SKIP.contains(&name.as_str()) {
                folders.push(path);
                continue;
            }
            let text = name.rsplit_once('.').is_some_and(|(_, ext)| TEXT.contains(&ext));
            if !kind.is_file()
                || !text
                || left == 0
                || entry.metadata().map_or(true, |m| m.len() > MAX_BYTES)
            {
                continue;
            }
            left -= 1;
            let Ok(text) = std::fs::read_to_string(&path) else { continue };
            let shown = shown(root, &path);
            for token in gone.iter_mut() {
                let names = [format!("--{}", token.token.replace('.', "-")), token.token.clone()];
                for (n, line) in text.lines().enumerate() {
                    if names.iter().any(|name| names_token(line, name)) {
                        token.used.push(format!("{shown}:{}", n + 1));
                    }
                }
            }
        }
    }
    for token in gone {
        token.used.sort();
    }
}

/// Whether a line has the name, and not only a longer one such as `--color-accent-soft`.
fn names_token(line: &str, name: &str) -> bool {
    let part = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_');
    line.match_indices(name).any(|(at, _)| {
        !line[..at].ends_with(|c| part(c) || c == '.') && !line[at + name.len()..].starts_with(part)
    })
}

/// Write the plugin with the kit in it into `to`, at `version`.
pub fn write_plugin(kit: &Kit, version: &str, to: &Path) -> Result<(), String> {
    let name = format!("{}-kit", kit.id);
    let about = kit.description.clone().unwrap_or_else(|| format!("The look of {}.", kit.label));
    let mut out: Vec<(String, Vec<u8>)> = Vec::new();
    let json = |value: Value| {
        (serde_json::to_string_pretty(&value).unwrap_or_default() + "\n").into_bytes()
    };
    let plugin = json!({ "name": name, "version": version, "description": format!("The {} design kit. {about}", kit.label),
        "keywords": ["design kit", "design system", "brand"] });
    out.push((".claude-plugin/plugin.json".into(), json(plugin)));
    // The folder is a marketplace of its own too, so it can be installed from where it is.
    let market = json!({ "name": name, "owner": { "name": kit.label },
        "metadata": { "description": format!("The {} design kit.", kit.label) },
        "plugins": [{ "name": name, "source": "./", "description": about }] });
    out.push((".claude-plugin/marketplace.json".into(), json(market)));
    out.push((format!("skills/{name}/SKILL.md"), skill(kit, &name)?.into_bytes()));
    out.push(("README.md".into(), readme(kit, &name, version).into_bytes()));
    for path in files(&kit.dir)? {
        let file = kit.dir.join(&path);
        let bytes = if path == "kit.json" {
            json(with_version(&json_file(&file)?, version))
        } else {
            std::fs::read(&file).map_err(|e| format!("Could not read {path}: {e}"))?
        };
        out.push((format!("kit/{path}"), bytes));
    }
    // What an earlier export left and this kit does not have.
    if to.join("kit").is_dir() {
        std::fs::remove_dir_all(to.join("kit"))
            .map_err(|e| format!("Could not replace the last export: {e}"))?;
    }
    for (path, bytes) in out {
        write_atomic(&to.join(&path), &bytes)
            .map_err(|e| format!("Could not write {path}: {e}"))?;
    }
    Ok(())
}

/// Whether the plugin for this kit can go into `to`: a new or empty folder, or its last export.
pub fn can_write_to(kit: &Kit, to: &Path) -> bool {
    let empty = std::fs::read_dir(to).map_or(true, |mut entries| entries.next().is_none());
    empty
        || json_file(&to.join(".claude-plugin/plugin.json"))
            .is_ok_and(|plugin| plugin["name"] == format!("{}-kit", kit.id))
}

fn with_version(kit: &Value, version: &str) -> Value {
    let mut kit = kit.clone();
    kit["version"] = json!(version);
    kit
}

/// Remember this release in the kit's own folder, so the next one is compared with it.
pub fn record(kit: &Kit, release: &Release) -> Result<(), String> {
    let file: PathBuf = kit.dir.join("kit.json");
    let json = json_file(&file)?;
    let write = |file: &Path, value: Value| {
        let text = serde_json::to_string_pretty(&value).unwrap_or_default() + "\n";
        write_atomic(file, text.as_bytes())
            .map_err(|e| format!("The kit is exported, but its folder could not be updated: {e}"))
    };
    // A kit that is kept as a plugin has its version there too.
    let plugin = kit.dir.parent().filter(|_| kit.dir.ends_with("kit"));
    let plugin = plugin.map(|dir| dir.join(".claude-plugin/plugin.json"));
    if let Some((file, json)) =
        plugin.and_then(|file| Some((json_file(&file).ok()?, file)).map(|(j, f)| (f, j)))
        && json["version"] != release.version
    {
        write(&file, with_version(&json, &release.version))?;
    }
    if json.get("version").is_some_and(|version| *version != release.version) {
        write(&file, with_version(&json, &release.version))?;
    }
    write(&kit.dir.join(RECORD), json!(release))
}

fn skill(kit: &Kit, name: &str) -> Result<String, String> {
    let label = &kit.label;
    // A description is one line of YAML.
    let line =
        |text: &str| json!(text.split_whitespace().collect::<Vec<_>>().join(" ")).to_string();
    let description = line(&format!(
        "The look of {label}: its colors, type, logo and rules. Use when making anything people will see for {label}, such as a page, a screen, a document, a chart or an email."
    ));
    let mut out = format!("---\nname: {name}\ndescription: {description}\n---\n\n# {label}\n\n");
    if let Some(about) = &kit.description {
        out += &format!("{about}\n\n");
    }
    out += "The kit is in `${CLAUDE_PLUGIN_ROOT}/kit/`.\n\n";
    if let Some(guide) = &kit.guide {
        out += &format!("- `{guide}` says how to design with it. Read it before you start.\n");
    }
    for (theme, path) in &kit.tokens {
        let what = match theme.as_str() {
            "light" => "the colors of the light theme",
            "dark" => "the colors of the dark theme",
            _ => "type, space, corners and shadows",
        };
        out += &format!("- `{path}` holds {what}.\n");
    }
    if let Some(logo) = &kit.logo {
        out += &format!("- `{logo}` is the logo. Use it as it is.\n");
    }
    if let Some(icons) = &kit.icons {
        out += &format!("- `{icons}/` has the icons.\n");
    }
    if let Some(built) = &kit.components {
        out += &format!("- `{}` lists the components and their props.\n", built.catalog);
    }
    if let Some(rules) = &kit.rules {
        out += &format!("- `{rules}` holds the rules a design is checked against.\n");
    }
    out += &format!(
        "\n## In a canvas\n\nChoose the kit `{}` when the canvas asks for one. It loads the colors, the fonts and the rules by\nitself. In code, use the tokens as variables, such as `var(--color-accent)`, and never write their values.\n\n## Anywhere else\n\nTake the values from the token files. These are the main ones:\n\n| Role | Light | Dark |\n| --- | --- | --- |\n",
        kit.id
    );
    let tokens = kit.read_tokens().0;
    for role in [
        "canvas",
        "surface",
        "text",
        "text-muted",
        "border",
        "accent",
        "accent-text",
        "danger",
        "success",
    ] {
        let value = |theme: &Value| css_value(&theme["color"][role]["$value"]);
        out += &format!("| `{role}` | {} | {} |\n", value(&tokens.light), value(&tokens.dark));
    }
    let font = |role: &str| css_value(&tokens.base["font"][role]["$value"]);
    out += &format!("\nText is in {}. Code is in {}.\n", font("sans"), font("mono"));
    Ok(out)
}

fn readme(kit: &Kit, name: &str, version: &str) -> String {
    let about = kit.description.as_deref().map(|d| format!("{d}\n\n")).unwrap_or_default();
    format!(
        "# {} kit {version}\n\n{about}A design kit for the canvas plugins of Claude Code, and a skill that gives an AI the look anywhere\nelse.\n\n## Install it\n\nPut this folder in a git repository of its own. It is a marketplace with one plugin, so people add it\nand install from it:\n\n```\n/plugin marketplace add <owner>/<repository>\n/plugin install {name}@{name}\n```\n\nTo try it first, give the path of this folder instead of the repository.\n\n## Use it in a project\n\nIn `.canvas/config.json`:\n\n```json\n{{ \"kit\": \"{}\", \"kitVersions\": \"^{version}\" }}\n```\n\nAdd `\"locked\": true` to keep every design in the project to this kit.\n\nThis folder is written by the export. Change the kit where it is made, and export it again.\n",
        kit.label, kit.id
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(change: impl FnOnce(&mut Value)) -> Release {
        let mut json = json!({ "version": "1.0.0", "import": "@kit", "fields": { "fonts": "[400]" },
            "files": { "kit.json": "1", "dist/kit.js": "1" }, "components": { "Avatar": {
                "size": { "type": "enum", "options": ["sm", "lg"] }, "name": { "type": "string" } } } });
        change(&mut json);
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn each_change_is_the_step_it_is_for_a_design() {
        type Change = fn(&mut Value);
        let old = release(|_| {});
        let cases: [(Change, Bump, &str); 13] = [
            (|_| {}, Bump::None, ""),
            (|r| r["files"]["kit.json"] = json!("2"), Bump::Patch, "kit.json"),
            (|r| r["files"]["dist/kit.js"] = json!("2"), Bump::Minor, "dist/kit.js"),
            (
                |r| r["fields"]["fonts"] = json!("[700]"),
                Bump::Minor,
                "Changed in kit.json: `fonts`",
            ),
            (|r| r["import"] = json!("@acme"), Bump::Major, "imported from `@kit`"),
            (|r| r["components"]["Badge"] = json!({}), Bump::Minor, "New components: `Badge`"),
            (
                |r| r["components"]["Avatar"]["alt"] = json!({ "required": true }),
                Bump::Major,
                "needs the new prop `alt`",
            ),
            (
                |r| r["components"]["Avatar"]["name"]["required"] = json!(true),
                Bump::Major,
                "needs `name` now",
            ),
            (
                |r| r["components"]["Avatar"]["size"] = json!({ "type": "number" }),
                Bump::Major,
                "was enum and is number",
            ),
            (
                |r| r["components"]["Avatar"]["size"] = json!({ "type": "string" }),
                Bump::Minor,
                "was enum and is string",
            ),
            (
                |r| r["components"]["Avatar"]["size"]["options"] = json!(["sm"]),
                Bump::Major,
                "size=\"lg\"",
            ),
            (
                |r| r["components"]["Avatar"]["size"]["options"] = json!(["sm", "md", "lg"]),
                Bump::Minor,
                "more values for `size`",
            ),
            (|r| r["components"] = json!({}), Bump::Major, "`Avatar` is gone"),
        ];
        for (change, bump, says) in cases {
            let changes = release(change).since(&old);
            let text = [changes.breaking, changes.other].concat().join(" ");
            assert_eq!(changes.bump, bump, "{text}");
            assert!(text.contains(says), "{text}");
        }
    }

    #[test]
    fn the_next_version() {
        for (last, now, bump, next) in [
            ("1.2.3", "1.2.3", Bump::None, "1.2.3"),
            ("1.2.3", "1.2.3", Bump::Patch, "1.2.4"),
            ("1.2.3", "1.2.3", Bump::Minor, "1.3.0"),
            ("1.2.3", "1.2.4", Bump::Major, "2.0.0"),
            ("1.2.3", "3.0.0", Bump::Minor, "3.0.0"),
            ("1.0.0-beta.1", "1.0.0", Bump::Minor, "1.0.0"),
            ("1.0.0-beta.1", "1.0.0-beta.1", Bump::Major, "1.0.0-beta.2"),
            ("1.0.0-rc", "1.0.0-rc", Bump::Minor, "1.0.0-rc.1"),
        ] {
            assert_eq!(next_version(last, now, bump), next, "{last} {now} {bump:?}");
        }
    }
}
