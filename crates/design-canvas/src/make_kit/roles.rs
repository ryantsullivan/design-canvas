//! Which of an app's own names means which of the kit's roles.

use std::collections::{BTreeMap, HashSet};

use canvas_engine::color::Color;

use super::palette::{Given, Origin};
use super::read::{Lookup, Named, Theme, is_dark_name, words};

/// Names a role goes by, the likeliest first. Words are joined by hyphens.
const COLORS: [(&str, &str); 24] = [
    ("canvas", "background bg page app-background body-bg page-bg body-background canvas base"),
    ("surface", "card surface panel paper bg-surface surface-default background-paper card-bg"),
    (
        "surface-raised",
        "popover surface-raised raised elevated overlay menu dropdown background-elevated",
    ),
    (
        "surface-sunken",
        "muted surface-sunken sunken subtle bg-muted bg-subtle inset well background-secondary",
    ),
    ("surface-hover", "surface-hover hover bg-hover accent"),
    ("surface-active", "surface-active active bg-active pressed"),
    (
        "text",
        "foreground text fg ink body-text text-primary text-default text-base body-color on-background on-surface content copy",
    ),
    (
        "text-muted",
        "muted-foreground text-muted text-secondary fg-muted secondary-text text-subtle on-surface-variant subdued",
    ),
    ("text-faint", "text-faint text-tertiary placeholder text-placeholder fg-subtle text-disabled"),
    ("border", "border divider line stroke outline border-default hairline separator"),
    ("border-strong", "border-strong outline-strong divider-strong"),
    ("control-border", "input control-border input-border border-input field-border"),
    ("accent", "brand primary brand-primary accent action interactive cta link main"),
    (
        "accent-text",
        "primary-foreground on-primary accent-text primary-contrast primary-contrast-text brand-foreground on-brand accent-foreground",
    ),
    ("accent-hover", "primary-hover brand-hover accent-hover primary-dark link-hover"),
    (
        "accent-soft",
        "accent-soft primary-soft primary-subtle primary-light brand-soft primary-container",
    ),
    ("focus", "focus ring focus-ring outline-focus"),
    ("danger", "destructive danger error negative critical alert"),
    (
        "danger-text",
        "destructive-foreground danger-text on-error danger-foreground error-foreground",
    ),
    ("warning", "warning caution warn"),
    ("success", "success positive ok confirm"),
    ("selection", "selection"),
    ("highlight", "highlight mark"),
    ("text-inverse", "text-inverse inverse foreground-inverse"),
];

/// Words that say nothing about the role.
const FILLER: [&str; 22] = [
    "color", "colors", "colour", "colours", "clr", "col", "theme", "themes", "extend", "default",
    "token", "tokens", "semantic", "palette", "light", "dark", "sys", "ref", "value", "mode",
    "root", "global",
];

/// Parts of an interface: `sidebar-primary` is about the sidebar.
const PARTS: [&str; 26] = [
    "sidebar", "button", "btn", "nav", "navbar", "header", "footer", "tooltip", "badge", "chart",
    "code", "tab", "tabs", "table", "toast", "modal", "dialog", "avatar", "switch", "checkbox",
    "tag", "syntax", "shadow", "gradient", "hero", "print",
];

/// Words that change what comes after them: `on-primary` is no accent, and `primary-border` is not the
/// border of everything.
const MEANS_ELSE: [&str; 20] = [
    "on",
    "foreground",
    "text",
    "inverse",
    "hover",
    "active",
    "bg",
    "border",
    "primary",
    "brand",
    "accent",
    "secondary",
    "tertiary",
    "link",
    "danger",
    "error",
    "destructive",
    "success",
    "warning",
    "info",
];

/// The name without filler, as words joined by hyphens.
fn plain(name: &str) -> String {
    let mut words = words(name);
    words.retain(|word| !FILLER.contains(&word.as_str()));
    words.dedup();
    // `error.main` is the error colour itself.
    if words.len() > 1 {
        words.retain(|word| word != "main");
    }
    words.join("-")
}

/// How well a name fits a list of names: 0 is best. A longer name fits when it ends in one, as
/// `acme-primary` does.
fn fit(name: &str, names: &str) -> Option<usize> {
    let mut best = None;
    for (place, known) in names.split_whitespace().enumerate() {
        let extra = match name.strip_suffix(known) {
            Some("") => 0,
            Some(before) if before.ends_with('-') => {
                let mut before = before.trim_end_matches('-').split('-');
                // A word before that is itself a name changes the meaning: `on-primary`.
                if before.any(|word| PARTS.contains(&word) || MEANS_ELSE.contains(&word)) {
                    continue;
                }
                name[..name.len() - known.len()].matches('-').count()
            }
            _ => continue,
        };
        let score = extra * 100 + place;
        best = Some(best.map_or(score, |b: usize| b.min(score)));
    }
    best
}

/// `primary.dark` where there is a `primary.main` too, as its base and its shade.
fn shade<'a>(name: &'a str, names: &HashSet<&str>) -> Option<(&'a str, &'a str)> {
    let (base, shade) =
        name.rsplit_once('.').filter(|(_, last)| matches!(*last, "light" | "dark"))?;
    ["main", "DEFAULT", "default"]
        .iter()
        .any(|main| names.contains(format!("{base}.{main}").as_str()))
        .then_some((base, shade))
}

/// The colours the values give for each role in one theme.
pub fn colors(values: &[Named], lookup: &Lookup, theme: Theme) -> BTreeMap<String, Given> {
    let mut found: BTreeMap<String, (usize, Given)> = BTreeMap::new();
    let mut take = |role: &str, score: usize, color: Color, value: &Named| {
        let better = found.get(role).is_none_or(|(old, _)| score <= *old);
        if better {
            let from = format!("`{}` in {}", value.name, value.at);
            found.insert(role.into(), (score, Given { color, origin: Origin::Read(from) }));
        }
    };
    let names: HashSet<&str> = values.iter().map(|v| v.name.as_str()).collect();
    let dark: HashSet<&str> =
        values.iter().filter(|v| v.theme == Theme::Dark).map(|v| v.name.as_str()).collect();
    for value in values {
        let (name, its_theme) = match shade(&value.name, &names) {
            // Beside a main colour, `dark` and `light` are shades of it, not themes.
            Some((base, "dark")) => {
                let file = value.at.split(':').next().unwrap_or_default();
                let file = file.rsplit('/').next().unwrap_or_default();
                let is_dark = is_dark_name(base) || is_dark_name(file);
                (plain(base) + "-hover", if is_dark { Theme::Dark } else { Theme::Light })
            }
            Some(_) => continue,
            None => (plain(&value.name), value.theme),
        };
        if name.is_empty() {
            continue;
        }
        let Some(mut color) = lookup.color(&value.value, value.theme) else { continue };
        if its_theme != theme {
            // Set once, through another name that the dark theme changes.
            let through = theme == Theme::Dark && !dark.contains(value.name.as_str());
            match lookup.color(&value.value, theme).filter(|other| through && *other != color) {
                Some(other) => color = other,
                None => continue,
            }
        }
        for (role, names) in COLORS {
            // The kit's own name for it, then the usual ones.
            // `accent` is often a pale grey for what the pointer is on, beside a `primary`.
            let score = if name == role && role != "accent" {
                Some(0)
            } else {
                fit(&name, names).map(|n| n + 1)
            };
            if let Some(score) = score {
                take(role, score, color, value);
            }
        }
        if let Some(n) = name.strip_prefix("chart-").filter(|n| matches!(n.parse(), Ok(1..=6))) {
            take(&format!("chart-{n}"), 0, color, value);
        }
        // A scale, such as `brand-600`. It is the last resort.
        let Some((scale, step)) = name.rsplit_once('-') else { continue };
        let Ok(step) = step.parse::<u32>() else { continue };
        let scale = scale.rsplit('-').next().unwrap_or(scale);
        let steps: &[(&str, u32)] = match (scale, theme) {
            ("primary" | "brand" | "accent", Theme::Light) => {
                &[("accent", 600), ("accent-hover", 700)]
            }
            ("primary" | "brand" | "accent", Theme::Dark) => {
                &[("accent", 400), ("accent-hover", 300)]
            }
            ("gray" | "grey" | "neutral" | "slate" | "zinc" | "stone", Theme::Light) => &[
                ("canvas", 50),
                ("surface-sunken", 100),
                ("border", 200),
                ("text-muted", 600),
                ("text", 900),
            ],
            ("red" | "danger" | "error", Theme::Light) => &[("danger", 700)],
            ("green" | "success", Theme::Light) => &[("success", 700)],
            ("amber" | "yellow" | "warning", Theme::Light) => &[("warning", 700)],
            _ => &[],
        };
        for (role, wanted) in steps {
            // 500 is the brand's own colour in most scales; 600 reads better, when there is one.
            let off = (step.abs_diff(*wanted) / 50) as usize;
            // Two greys next to each other must not come to the same step.
            if off == 0 || (off <= 2 && !matches!(*role, "canvas" | "surface-sunken" | "border")) {
                take(role, 5000 + off, color, value);
            }
        }
    }
    let mut found: BTreeMap<String, Given> =
        found.into_iter().map(|(role, (_, given))| (role, given)).collect();
    if let (Some(hover), Some(accent)) = (found.get("surface-hover"), found.get("accent"))
        && hover.color == accent.color
    {
        found.remove("surface-hover");
    }
    // A name can mislead. What text is drawn on is close to the page, never across from it.
    let page = found.get("surface").or(found.get("canvas")).map(|g| g.color.oklch().l);
    if let Some(page) = page {
        found.retain(|role, given| {
            !role.starts_with("surface") || (given.color.oklch().l - page).abs() < 0.25
        });
    }
    found
}

/// The value whose name fits best, with where it is from.
pub fn best<'a>(values: &'a [Named], names: &str) -> Option<&'a Named> {
    let light = values.iter().filter(|v| v.theme == Theme::Light);
    light
        .filter_map(|v| Some((fit(&plain(&v.name), names)?, v)))
        .min_by_key(|(score, _)| *score)
        .map(|(_, v)| v)
}

/// Names for font roles and radii.
pub const FONTS: [(&str, &str); 3] = [
    (
        "sans",
        "font-sans font-body body-font font-family font-base font-family-sans font-family-body font-family-base font-primary family-sans sans font",
    ),
    ("serif", "font-serif font-family-serif font-reading family-serif serif"),
    ("mono", "font-mono font-family-mono font-code family-mono mono monospace"),
];
pub const HEADING_FONT: &str =
    "font-heading heading-font font-display font-family-heading font-title font-headings heading";
