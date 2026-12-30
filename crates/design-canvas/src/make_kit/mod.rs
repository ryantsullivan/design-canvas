//! Making a kit: from an app's code, from brand files, or from a few colours and fonts that Claude
//! took from a guide or a brief. The result is a whole kit in the project, drawn with the starter
//! kit's components, that passes the kit checker.

mod palette;
mod read;
mod roles;
mod tool;

pub use tool::{kit_from, spec};

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use app_code::shown;
use canvas_engine::color::Color;
use canvas_engine::docs::write_atomic;
use canvas_engine::kits::{CONTRAST_PAIRS, Kit, Tokens, css_value, is_safe_css};
use serde_json::{Map, Value, json};

use palette::{Given, Origin, Pair, Palette, Roles};
use read::{Face, Found, Lookup, Theme};

/// What to make.
#[derive(Debug, Default)]
pub struct Order {
    pub id: String,
    pub label: String,
    pub description: Option<String>,
    /// Its `kit.json`, when it is made again.
    pub old: Map<String, Value>,
    /// Folders of kits, which are not read.
    pub kits: Vec<PathBuf>,
    /// Files and folders to read, inside the project.
    pub from: Vec<PathBuf>,
    /// Colours by role, for each theme.
    pub light: BTreeMap<String, Color>,
    pub dark: BTreeMap<String, Color>,
    /// Families by role: `sans`, `serif` and `mono`.
    pub fonts: BTreeMap<String, String>,
    /// Other tokens by path, such as `radius.md`.
    pub tokens: BTreeMap<String, Value>,
    pub guide: Option<String>,
}

/// What was made, to tell the person.
#[derive(Debug, Default)]
pub struct Made {
    /// Which value each found token is from, by path.
    pub read: BTreeMap<String, String>,
    /// What had to be guessed or left out, as plain sentences.
    pub guesses: Vec<String>,
}

/// Write the kit into `folder`.
pub fn make(root: &Path, folder: &Path, order: &Order, starter: &Kit) -> Result<Made, String> {
    let found = read::read(root, &order.from, &order.kits);
    let lookup = Lookup::new(&found.values);
    let mut made = Made::default();
    let model = starter.read_tokens().0;
    let known = role_colors(&own_json(starter, "light")?);
    if known.is_empty() || known.keys().ne(role_colors(&own_json(starter, "dark")?).keys()) {
        return Err(
            "The starter kit's colors are not complete, so a kit cannot be made from them.".into(),
        );
    }

    let (light, dark) = colors(order, &found, &lookup, &model, starter, &mut made);
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut base = own_json(starter, "base")?;
    let fonts = fonts(order, &found, &lookup, starter, &mut base, &mut files, &mut made)?;
    radius(&found, &lookup, &mut base, &mut made);
    for (path, value) in &order.tokens {
        set_token(&mut base, &model.base, path, value)?;
    }

    // What this does not make stays as it was.
    let mut kit = order.old.clone();
    let mut set = |key: &str, value: Value| drop(kit.insert(key.into(), value));
    set("canvasKit", json!(1));
    set("id", json!(order.id));
    set("label", json!(order.label));
    set("version", order.old.get("version").cloned().unwrap_or(json!("0.1.0")));
    if let Some(description) = &order.description {
        set("description", json!(description));
    }
    set(
        "tokens",
        json!({ "light": "tokens/light.json", "dark": "tokens/dark.json", "base": "tokens/base.json" }),
    );
    set("fonts", json!(fonts));
    if let Some(logo) = &found.logo {
        files.push(("logo.svg".into(), read_file(logo)?));
        set("logo", json!("logo.svg"));
        made.read.insert("logo".into(), shown(root, logo));
    } else if !order.from.is_empty() && !order.old.contains_key("logo") {
        made.guesses.push("No logo was found. A file named logo.svg would be used.".into());
    }
    if let Some(first) = found.icons.first() {
        let mut names = HashSet::new();
        for icon in &found.icons {
            let name = icon.file_name().unwrap_or_default().to_string_lossy().into_owned();
            files.push((format!("icons/{name}"), read_file(icon)?));
            names.insert(name);
        }
        set("icons", json!("icons"));
        let there = std::fs::read_dir(folder.join("icons")).into_iter().flatten().flatten();
        let mut gone: Vec<String> =
            there.map(|entry| entry.file_name().to_string_lossy().into_owned()).collect();
        gone.retain(|name| !names.contains(name));
        gone.sort();
        if !gone.is_empty() {
            made.guesses.push(format!(
                "These icons are in the kit and not in the files that were read: {}. Take out the ones that are retired.",
                gone.join(", ")
            ));
        }
        let from = shown(root, first.parent().unwrap_or(root));
        made.read.insert("icons".into(), format!("{} icons in {from}", found.icons.len()));
    }
    // These are written by hand once the kit is there.
    let kept = |key: &str| {
        let path = order.old.get(key)?.as_str()?;
        folder.join(path).is_file().then(|| path.to_string())
    };
    if kept("rules").is_none() {
        let rules = starter.rules.as_deref().and_then(|path| starter.file(path));
        let rules = rules.ok_or("The starter kit has no rules.")?;
        files.push(("rules.json".into(), read_file(&rules)?));
        set("rules", json!("rules.json"));
    }
    if order.guide.is_some() || kept("guide").is_none() {
        let guide = order.guide.clone().unwrap_or_else(|| guide(order));
        files.push(("guide.md".into(), format!("{}\n", guide.trim_end()).into_bytes()));
        set("guide", json!("guide.md"));
    }
    for (theme, colors) in [("light", light), ("dark", dark)] {
        files.push((format!("tokens/{theme}.json"), pretty(&colors)));
    }
    files.push(("tokens/base.json".into(), pretty(&base)));
    // Last, since the folder is a kit once it is there.
    files.push(("kit.json".into(), pretty(&json!(kit))));
    for (path, bytes) in files {
        write_atomic(&folder.join(&path), &bytes)
            .map_err(|e| format!("Could not write {path}: {e}"))?;
    }
    made.guesses.extend(found.notes);
    Ok(made)
}

fn pretty(json: &Value) -> Vec<u8> {
    let mut text = serde_json::to_string_pretty(json).unwrap_or_default();
    text.push('\n');
    text.into_bytes()
}

fn read_file(path: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|e| format!("Could not read {}: {e}", path.display()))
}

/// One of a kit's own token files, as it is written.
fn own_json(kit: &Kit, theme: &str) -> Result<Value, String> {
    let file = kit.tokens.get(theme).and_then(|path| kit.file(path));
    let file = file.ok_or_else(|| format!("The kit `{}` has no {theme} tokens.", kit.id))?;
    serde_json::from_slice(&read_file(&file)?).map_err(|e| e.to_string())
}

fn role_colors(tokens: &Value) -> Roles {
    let group = tokens["color"].as_object().into_iter().flatten();
    group
        .filter_map(|(role, t)| Some((role.clone(), Color::parse(t["$value"].as_str()?)?)))
        .collect()
}

/// The two colour files.
fn colors(
    order: &Order,
    found: &Found,
    lookup: &Lookup,
    model: &Tokens,
    starter: &Kit,
    made: &mut Made,
) -> (Value, Value) {
    let mut light = roles::colors(&found.values, lookup, Theme::Light);
    let mut dark = roles::colors(&found.values, lookup, Theme::Dark);
    // An app that is only dark has its one theme where the light one usually is.
    let page = |given: &BTreeMap<String, Given>| {
        given.get("canvas").or(given.get("surface")).map(|g| g.color.oklch().l)
    };
    if page(&light).is_some_and(|l| l < 0.4) && page(&dark).is_none_or(|l| l < 0.6) {
        for (role, given) in std::mem::take(&mut light) {
            dark.entry(role).or_insert(given);
        }
        made.guesses.push(
            "The app is dark by default, so the light theme is made from the dark one.".into(),
        );
    } else if !order.from.is_empty()
        && dark.is_empty()
        && order.dark.is_empty()
        && !light.is_empty()
    {
        made.guesses.push("No dark theme was found, so it is made from the light one.".into());
    }
    if order.from.is_empty() {
        for (given, theme, other) in
            [(&order.light, "light", "dark"), (&order.dark, "dark", "light")]
        {
            if given.is_empty() {
                made.guesses.push(format!(
                    "No {theme} theme was given, so it is made from the {other} one."
                ));
            }
        }
    }
    for (said, given) in [(&order.light, &mut light), (&order.dark, &mut dark)] {
        for (role, color) in said {
            given.insert(role.clone(), Given { color: *color, origin: Origin::Said });
        }
    }
    let has = |role: &str| light.contains_key(role) || dark.contains_key(role);
    if !has("accent") {
        made.guesses.push("No main color was found, so the accent is the starter kit's blue. Give `light.accent` to set it.".into());
    }

    let rules = own_rules(starter);
    let named = rules["contrast"]["pairs"].as_array().into_iter().flatten();
    let named =
        named.filter_map(|p| Some((p[0].as_str()?.into(), p[1].as_str()?.into(), p[2].as_f64()?)));
    let pairs: Vec<Pair> = CONTRAST_PAIRS
        .iter()
        .map(|(a, b, n)| (a.to_string(), b.to_string(), *n))
        .chain(named)
        .collect();

    let own = |theme: &str| own_json(starter, theme).unwrap_or_default();
    let themes = [
        ("light", Theme::Light, &light, &dark, &model.light),
        ("dark", Theme::Dark, &dark, &light, &model.dark),
    ];
    let [light, dark] = themes.map(|(name, theme, given, other, all)| {
        let file = own(name);
        let (shared, mine) = (role_colors(all), role_colors(&file));
        let other = (!other.is_empty()).then_some(other);
        let palette = palette::complete(theme, given, other, &mine, &shared, &pairs);
        note_colors(name, given, &palette, made);
        color_file(&file, &palette, &shared, given)
    });
    (light, dark)
}

fn own_rules(kit: &Kit) -> Value {
    let file = kit.rules.as_deref().and_then(|path| kit.file(path));
    file.and_then(|file| serde_json::from_slice(&std::fs::read(file).ok()?).ok())
        .unwrap_or_default()
}

fn note_colors(name: &str, given: &BTreeMap<String, Given>, palette: &Palette, made: &mut Made) {
    for (role, given) in given {
        if let Origin::Read(from) = &given.origin {
            made.read
                .insert(format!("{name}.{role}"), format!("{} from {from}", given.color.hex()));
        }
    }
    for (role, before) in &palette.moved {
        let after = palette.colors[role].hex();
        let kept = if role == "accent" { " The original is kept as `color.brand`." } else { "" };
        made.guesses.push(format!(
            "In the {name} theme, {role} was {} in the files, which is too hard to read where the kit uses it. It is {after} in the kit.{kept}",
            before.hex()
        ));
    }
}

/// The starter's file with these colours: its order and descriptions, and any role that had to change.
fn color_file(
    model: &Value,
    palette: &Palette,
    shared: &Roles,
    given: &BTreeMap<String, Given>,
) -> Value {
    let mut group = Map::new();
    group.insert("$type".into(), json!("color"));
    if let Some((_, brand)) = palette.moved.iter().find(|(role, _)| role == "accent") {
        group.insert("brand".into(), json!({ "$value": brand.hex(), "$description": "The brand's own color, for a logo or a large area. Not for text." }));
    }
    let roles = model["color"].as_object().into_iter().flatten().map(|(role, _)| role.clone());
    let roles: Vec<String> = roles.filter(|role| !role.starts_with('$')).collect();
    let mut seen: HashSet<&str> = roles.iter().map(String::as_str).collect();
    for role in &roles {
        let mut token = model["color"][role].clone();
        if let Some(color) = palette.colors.get(role) {
            // One that was not touched keeps the way it is written.
            let same = token["$value"].as_str().and_then(Color::parse).is_some_and(|c| c == *color);
            if !same {
                token["$value"] = json!(color.hex());
            }
        }
        group.insert(role.clone(), token);
    }
    for (role, color) in &palette.colors {
        let changed = given.contains_key(role) || shared.get(role) != Some(color);
        if changed && seen.insert(role) {
            group.insert(role.clone(), json!({ "$value": color.hex() }));
        }
    }
    json!({ "$description": model["$description"], "color": group })
}

/// Whether a kit can name this font family.
fn is_family(name: &str) -> bool {
    (1..=64).contains(&name.chars().count())
        && name.chars().all(|c| c.is_alphanumeric() || " _.-".contains(c))
}

/// The fonts of `kit.json`. Font files go to `files`, and the stacks into `base`.
fn fonts(
    order: &Order,
    found: &Found,
    lookup: &Lookup,
    starter: &Kit,
    base: &mut Value,
    files: &mut Vec<(String, Vec<u8>)>,
    made: &mut Made,
) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    let generic = |name: &str| {
        let name = name.to_lowercase();
        name.starts_with("ui-")
            || name.starts_with('-')
            || name.starts_with("var(")
            || [
                "sans-serif",
                "serif",
                "monospace",
                "system-ui",
                "inherit",
                "blinkmacsystemfont",
                "segoe ui",
                "arial",
                "helvetica",
                "georgia",
                "menlo",
                "times new roman",
            ]
            .contains(&name.as_str())
    };
    let first = |stack: &str| {
        let name = stack
            .split(',')
            .next()
            .unwrap_or_default()
            .trim()
            .trim_matches(['"', '\''])
            .to_string();
        (!generic(&name) && is_family(&name)).then_some(name)
    };
    for (role, names) in roles::FONTS {
        let stack = base["font"][role]["$value"].clone();
        let mut family = order.fonts.get(role).cloned();
        if family.is_none() {
            let value = roles::best(&found.values, names);
            if let Some((name, value)) =
                value.and_then(|v| Some((first(&lookup.resolve(&v.value, Theme::Light))?, v)))
            {
                made.read.insert(
                    format!("font.{role}"),
                    format!("{name} from `{}` in {}", value.name, value.at),
                );
                family = Some(name);
            }
        }
        let mono = |family: &str| read::words(family).iter().any(|w| w == "mono" || w == "code");
        // A brand folder with fonts and no stylesheet, or an app that imports its fonts.
        if family.is_none() && role != "serif" {
            let imported = found.imported_fonts.iter();
            let names = found.faces.iter().map(|face| &face.family).chain(imported);
            let names = names.filter(|name| is_family(name));
            family = names.into_iter().find(|name| mono(name) == (role == "mono")).cloned();
            if let Some(family) = &family {
                made.guesses.push(format!(
                    "{family} is taken to be the {} font.",
                    if role == "mono" { "code" } else { "main" }
                ));
            }
        }
        let Some(family) = family else {
            lend(starter, &stack, files, &mut out)?;
            continue;
        };
        let faces: Vec<&Face> =
            found.faces.iter().filter(|face| face.family.eq_ignore_ascii_case(&family)).collect();
        // The starter's font comes next, so that text looks right where the brand's is missing.
        let mut names = vec![json!(family)];
        names.extend(
            stack.as_array().into_iter().flatten().filter(|name| **name != json!(family)).cloned(),
        );
        base["font"][role]["$value"] = json!(names);
        for face in &faces {
            let file = add_font(files, &family, &face.file)?;
            let entry = json!({ "family": family, "file": file, "weight": weight(&face.weight),
                "style": if face.italic { "italic" } else { "normal" } });
            // Two roles can share a family.
            if !out.contains(&entry) {
                out.push(entry);
            }
            for licence in licences(&face.file) {
                add_font(files, &family, &licence)?;
            }
        }
        if faces.is_empty() && !starter.fonts.iter().any(|font| font.family == family) {
            let stand_in = stack[0].as_str().unwrap_or("the starter kit's font");
            made.guesses.push(format!(
                "The font files of {family} were not found, so text is in {stand_in} where {family} is not installed. Add its WOFF2 files, if its licence allows it."
            ));
        }
        if faces.is_empty() {
            lend(starter, &stack, files, &mut out)?;
        }
    }
    if let Some(heading) = roles::best(&found.values, roles::HEADING_FONT)
        .and_then(|v| first(&lookup.resolve(&v.value, Theme::Light)))
        .filter(|name| base["font"]["sans"]["$value"][0] != json!(name))
    {
        made.guesses.push(format!(
            "The app draws headings in {heading}. The kit has one font for the interface, so headings are in that one."
        ));
    }
    Ok(out)
}

/// Put a font or its licence in the kit, and answer with its path there. Another file of the same
/// name keeps it, and this one is then named after its family too.
fn add_font(
    files: &mut Vec<(String, Vec<u8>)>,
    family: &str,
    file: &Path,
) -> Result<String, String> {
    let bytes = read_file(file)?;
    let plain = |name: &str| -> String {
        name.chars()
            .map(|c| if c.is_ascii_alphanumeric() || "._-".contains(c) { c } else { '-' })
            .collect()
    };
    let name = plain(&file.file_name().unwrap_or_default().to_string_lossy());
    let family = plain(&family.to_lowercase());
    let names = std::iter::once(format!("fonts/{name}")).chain((1..).map(|n| {
        format!("fonts/{family}-{}{name}", if n > 1 { format!("{n}-") } else { String::new() })
    }));
    for path in names {
        match files.iter().find(|(known, _)| *known == path) {
            Some((_, same)) if *same == bytes => return Ok(path),
            Some(_) => {}
            None => {
                files.push((path.clone(), bytes));
                return Ok(path);
            }
        }
    }
    unreachable!()
}

/// Bundle the starter's font that a stack starts with.
fn lend(
    starter: &Kit,
    stack: &Value,
    files: &mut Vec<(String, Vec<u8>)>,
    out: &mut Vec<Value>,
) -> Result<(), String> {
    let family = stack[0].as_str().unwrap_or_default();
    for font in starter.fonts.iter().filter(|font| font.family == family) {
        let file = starter.file(&font.file).ok_or_else(|| format!("{} is missing.", font.file))?;
        for licence in licences(&file) {
            add_font(files, family, &licence)?;
        }
        let entry = json!({ "family": font.family, "file": add_font(files, family, &file)?,
            "weight": weight(&font.weight), "style": if font.italic { "italic" } else { "normal" } });
        if !out.contains(&entry) {
            out.push(entry);
        }
    }
    Ok(())
}

/// The licence files beside a font: its own by name, or else all that name no font.
fn licences(font: &Path) -> Vec<PathBuf> {
    let stem = font.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
    let beside = std::fs::read_dir(font.parent().unwrap_or(font)).into_iter().flatten().flatten();
    let all: Vec<(String, PathBuf)> = beside
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .map(|entry| (entry.file_name().to_string_lossy().to_lowercase(), entry.path()))
        .filter(|(name, _)| name.contains("licen") || name.contains("ofl"))
        .collect();
    let before = |name: &str| {
        let at = name.find("licen").or(name.find("ofl")).unwrap_or(0);
        name[..at].trim_end_matches(['-', '_', '.', ' ']).to_string()
    };
    let own = |name: &str| !before(name).is_empty() && stem.starts_with(&before(name));
    // The longest name that fits: `geist-mono` before `geist`.
    let best = all.iter().filter(|(name, _)| own(name)).max_by_key(|(name, _)| before(name).len());
    match best {
        Some((_, path)) => vec![path.clone()],
        None => {
            all.into_iter().filter(|(name, _)| before(name).is_empty()).map(|(_, p)| p).collect()
        }
    }
}

fn weight(weight: &str) -> Value {
    weight.trim().parse::<u32>().map_or_else(|_| json!(weight.trim()), |n| json!(n))
}

/// Corners: small, medium and large around the one or the ones the app has.
fn radius(found: &Found, lookup: &Lookup, base: &mut Value, made: &mut Made) {
    let pixels = |value: &str| lookup.pixels(value).filter(|n| (0.0..=64.0).contains(n));
    let read = |names: &str| {
        let value = roles::best(&found.values, names)?;
        Some((pixels(&value.value)?, format!("`{}` in {}", value.name, value.at)))
    };
    let own = |size: &str| {
        read(&format!("radius-{size} rounded-{size} border-radius-{size} radii-{size}"))
    };
    let mut sizes = [own("sm"), own("md"), own("lg")];
    if sizes[1].is_none()
        && let Some((one, from)) = read("radius border-radius radius-base rounded")
    {
        for (slot, share) in sizes.iter_mut().zip([0.6, 1.0, 1.5]) {
            slot.get_or_insert(((one * share).round(), from.clone()));
        }
    }
    for (size, found) in ["sm", "md", "lg"].iter().zip(sizes) {
        if let Some((pixels, from)) = found {
            base["radius"][size]["$value"] = json!(format!("{pixels}px"));
            made.read.insert(format!("radius.{size}"), format!("{pixels}px from {from}"));
        }
    }
}

/// Set a token of the base file. Only one that a canvas knows, or one in a group it knows.
fn set_token(base: &mut Value, model: &Value, path: &str, value: &Value) -> Result<(), String> {
    let parts: Vec<&str> = path.split('.').collect();
    let group = parts.first().copied().unwrap_or_default();
    let known = Tokens::value(model, path);
    if parts.len() != 2 || !parts.iter().all(|part| is_safe_name(part)) || !model[group].is_object()
    {
        let groups: Vec<&str> = model
            .as_object()
            .into_iter()
            .flatten()
            .map(|(k, _)| k.as_str())
            .filter(|k| !k.starts_with('$'))
            .collect();
        return Err(format!(
            "`tokens.{path}` is not a token a kit has. Use a group and a name, such as `radius.md`. The groups are {}. Colors go in `light` and `dark`.",
            groups.join(", ")
        ));
    }
    let css = css_value(value);
    if !(value.is_string() || value.is_number() || value.is_array())
        || !is_safe_css(&css)
        || css.is_empty()
    {
        return Err(format!("`tokens.{path}` needs a plain CSS value, such as \"8px\"."));
    }
    if known.is_some_and(Value::is_number) && !value.is_number() {
        return Err(format!("`tokens.{path}` is a number without a unit."));
    }
    let is_length =
        matches!(group, "size" | "radius" | "space" | "control" | "container" | "breakpoint");
    if is_length && value.as_f64().is_some_and(|n| n != 0.0) {
        return Err(format!("`tokens.{path}` needs a unit, such as \"{value}px\"."));
    }
    if !base[group].is_object() {
        base[group] = json!({ "$type": model[group]["$type"] });
    }
    base[group][parts[1]]["$value"] = value.clone();
    Ok(())
}

fn guide(order: &Order) -> String {
    let about = order.description.as_deref().map(|d| format!("{d}\n\n")).unwrap_or_default();
    format!(
        "# Designing with {}\n\n{about}The components are the starter kit's, in this kit's colors, fonts and corners. The starter kit's own\nguide says how to lay out a screen with them, and all of it holds here.\n\n## Color\n\n- Colors come from roles, by component props first and `var(--color-…)` when a prop is not enough.\n  Never write a hex value.\n- `accent` is for the main action, links and what is selected.\n\n## What makes it {}\n\nNot written yet. Say here what a design needs beyond the tokens to look right: how much space, how\npictures are used, the tone of the words, and what to avoid.\n",
        order.label, order.label
    )
}

/// Whether this can be the name of a token.
fn is_safe_name(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}
