//! What an app's code or a folder of brand files says about its look: named values from stylesheets,
//! theme objects and token files, font files, a logo and icons. Nothing is run; a value that only
//! running the code would give is left out.

use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};

use app_code::shown;
use app_code::walk::{self, MAX_FILES};
use canvas_engine::color::Color;
use canvas_engine::kits::is_plain_svg;
use serde_json::Value;

/// The largest file that is read.
const MAX_BYTES: u64 = 1_000_000;
const MAX_ICONS: usize = 400;

/// Which theme a value belongs to.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Theme {
    Light,
    Dark,
}

/// A value with a name, such as `--primary: #0b5d4b`.
#[derive(Clone, Debug)]
pub struct Named {
    /// As it is written, such as `--primary` or `colors.brand.500`.
    pub name: String,
    pub value: String,
    pub theme: Theme,
    /// The file and line, such as `src/app.css:12`.
    pub at: String,
}

/// One font file and the face it draws.
#[derive(Clone, Debug, PartialEq)]
pub struct Face {
    pub family: String,
    pub file: PathBuf,
    /// `400`, or a range such as `100 900`.
    pub weight: String,
    pub italic: bool,
}

#[derive(Debug, Default)]
pub struct Found {
    pub values: Vec<Named>,
    /// Those of themes a person can pick. In the end they come first in `values`, where they give way.
    asides: Vec<Named>,
    pub faces: Vec<Face>,
    pub logo: Option<PathBuf>,
    pub icons: Vec<PathBuf>,
    /// Fonts named by an import that fetches them at build time.
    pub imported_fonts: Vec<String>,
    /// What was there but could not be used, as plain sentences.
    pub notes: Vec<String>,
}

/// Read files and folders of the project in `root`.
///
/// `kits` are folders of kits in the project, which say nothing about the app.
pub fn read(root: &Path, from: &[PathBuf], kits: &[PathBuf]) -> Found {
    let mut files = Vec::new();
    for path in from {
        let skip = |name: &str, path: &Path| name == "kits" || kits.iter().any(|kit| kit == path);
        files.extend(walk::files(path, &skip));
        files.truncate(MAX_FILES);
    }
    let mut found = Found::default();
    if files.len() >= MAX_FILES {
        found.notes.push(format!(
            "There are more than {MAX_FILES} files, so some were not read. Name the folders with the styles in `from`."
        ));
    }
    let mut woff2 = Vec::new();
    let (mut other_fonts, mut logos) = (0, Vec::new());
    let mut icon_folders: HashMap<PathBuf, Vec<PathBuf>> = HashMap::new();
    for file in &files {
        let name = file.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
        let extension = name.rsplit_once('.').map_or("", |(_, ext)| ext);
        let shown = shown(root, file);
        let text = || {
            let small = file.metadata().is_ok_and(|m| m.len() <= MAX_BYTES);
            small.then(|| std::fs::read_to_string(file).ok()).flatten()
        };
        let by_name = ["theme", "token", "color", "colour", "palette", "tailwind", "brand"]
            .iter()
            .any(|word| name.contains(word));
        match extension {
            "css" | "scss" | "less" | "pcss" if !name.ends_with(".min.css") => {
                if let Some(text) = text() {
                    stylesheet(&text, &shown, file, root, &mut found);
                }
            }
            "js" | "ts" | "mjs" | "cjs" | "mts" | "cts" | "jsx" | "tsx" => {
                let Some(text) = text() else { continue };
                if by_name && !name.contains(".test.") && !name.contains(".stories.") {
                    script(&text, &shown, &mut found.values);
                }
                imported_fonts(&text, &mut found.imported_fonts);
            }
            "json" if name != "package.json" && !name.ends_with("lock.json") => {
                let Some(text) = text() else { continue };
                let tokens = by_name
                    || shown.to_lowercase().contains("token")
                    || text.contains("\"$value\"");
                if tokens && let Ok(json) = serde_json::from_str(&text) {
                    let dark = is_dark_name(&name);
                    json_values(&json, &mut Vec::new(), dark, &shown, &mut found.values);
                }
            }
            "woff2" => woff2.push(file.clone()),
            "ttf" | "otf" | "woff" => other_fonts += 1,
            "svg" => {
                let Some(svg) = text().filter(|svg| is_plain_svg(svg)) else { continue };
                if ["logo", "wordmark", "brandmark"].iter().any(|word| name.contains(word)) {
                    logos.push(file.clone());
                } else if is_icon(&svg) {
                    let folder = file.parent().unwrap_or(root).to_path_buf();
                    icon_folders.entry(folder).or_default().push(file.clone());
                }
            }
            _ => {}
        }
    }

    let mut values = std::mem::take(&mut found.asides);
    values.append(&mut found.values);
    found.values = values;

    // A font that no stylesheet declares is known by its file's name.
    for file in woff2 {
        if !found.faces.iter().any(|face| face.file == file) {
            found.faces.extend(face_by_name(&file));
        }
    }
    // Some repos hold a pointer in place of a large file.
    let mut broken = Vec::new();
    found.faces.retain(|face| {
        let mut start = [0; 4];
        let read = std::fs::File::open(&face.file).and_then(|mut file| file.read_exact(&mut start));
        let sound = read.is_ok() && start == *b"wOF2";
        if !sound && !broken.contains(&face.file) {
            broken.push(face.file.clone());
        }
        sound
    });
    for file in broken {
        let shown = shown(root, &file);
        found.notes.push(format!("{shown} is not a WOFF2 font, so it was left out."));
    }
    if found.faces.is_empty() && other_fonts > 0 {
        found.notes.push(format!(
            "{other_fonts} font files are not WOFF2, the one format a kit takes. Convert them and add them to the kit's fonts, if their licence allows it."
        ));
    }
    // The plainest name is the main logo: `logo.svg` before `logo-white-small.svg`.
    logos.sort_by_key(|file| (file.file_name().map_or(0, |n| n.len()), file.clone()));
    found.logo = logos.into_iter().next();
    let mut folders: Vec<_> =
        icon_folders.into_iter().filter(|(_, icons)| icons.len() >= 3).collect();
    folders.sort_by_key(|(folder, icons)| (std::cmp::Reverse(icons.len()), folder.clone()));
    if let Some((_, mut icons)) = folders.into_iter().next() {
        icons.sort();
        if icons.len() > MAX_ICONS {
            found.notes.push(format!(
                "Only the first {MAX_ICONS} of {} icons are in the kit.",
                icons.len()
            ));
            icons.truncate(MAX_ICONS);
        }
        found.icons = icons;
    }
    found
}

pub fn is_dark_name(name: &str) -> bool {
    words(name).iter().any(|word| word == "dark" || word == "night")
}

/// The words of a name in lowercase: `--colorPrimary-hover` is `color`, `primary`, `hover`.
pub fn words(name: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut before = ' ';
    for c in name.chars() {
        let starts = c.is_ascii_uppercase() && before.is_ascii_lowercase()
            || c.is_ascii_digit() && before.is_ascii_alphabetic();
        if !c.is_alphanumeric() || starts {
            out.push(String::new());
        }
        if c.is_alphanumeric() {
            out.last_mut().unwrap().extend(c.to_lowercase());
        }
        before = c;
    }
    out.retain(|word| !word.is_empty());
    out
}

// ---- Stylesheets

/// Whether what is inside this selector counts for the whole page, and for which theme.
fn page_wide(selector: &str) -> Option<Theme> {
    let text = selector.to_lowercase();
    if text.starts_with('@') {
        let dark = text.starts_with("@media")
            && text.contains("prefers-color-scheme")
            && text.contains("dark");
        let passes =
            ["@media", "@layer", "@supports", "@theme"].iter().any(|at| text.starts_with(at));
        // A rule for paper or for a width says nothing about the look as a whole.
        let narrow = text.starts_with("@media") && !text.contains("prefers-color-scheme");
        return (passes && !narrow).then_some(if dark { Theme::Dark } else { Theme::Light });
    }
    text.split(',').find_map(|one| {
        let one = one.trim().trim_end_matches("::backdrop");
        // `.dark .card` is about cards; `.dark` and `:root[data-theme="dark"]` are about the page.
        if one.contains(|c: char| c.is_whitespace() || c == '>' || c == '+' || c == '~') {
            return None;
        }
        let root = [":root", "html", "body", ":host", "*", "&"];
        let (words, named) = (words(one), is_named_theme(one));
        let themed = !words.is_empty() && words.iter().all(|w| THEME_WORDS.contains(&w.as_str()));
        (root.contains(&one) || themed || named).then_some(if is_dark_name(one) {
            Theme::Dark
        } else {
            Theme::Light
        })
    })
}

/// What the selector of a theme is made of, such as `:root[data-color-scheme="dark"]`.
const THEME_WORDS: [&str; 17] = [
    "root", "html", "body", "host", "theme", "themes", "mode", "scheme", "color", "data", "class",
    "light", "dark", "night", "day", "default", "not",
];

/// Whether a selector is for a theme of its own that people can pick, such as
/// `[data-theme="rose"]`. Its values only count where the app says nothing else.
fn is_named_theme(selector: &str) -> bool {
    let words = words(selector);
    words.iter().any(|word| matches!(word.as_str(), "theme" | "scheme"))
        && !words.iter().all(|word| THEME_WORDS.contains(&word.as_str()))
}

fn stylesheet(css: &str, shown: &str, file: &Path, root: &Path, found: &mut Found) {
    let css = without_comments(css, !shown.ends_with(".css"));
    let mut stack: Vec<String> = Vec::new();
    let mut face: Vec<(String, String)> = Vec::new();
    let (mut start, mut quote, mut parens) = (0, None, 0usize);
    for (at, c) in css.char_indices() {
        match (quote, c) {
            (Some(open), c) => {
                if c == open {
                    quote = None;
                }
                continue;
            }
            (None, '"' | '\'') => quote = Some(c),
            (None, '(') => parens += 1,
            (None, ')') => parens = parens.saturating_sub(1),
            _ => {}
        }
        if parens > 0 || !matches!(c, '{' | '}' | ';') {
            continue;
        }
        let text = css[start..at].trim();
        let line = || {
            css[..start + css[start..at].len() - css[start..at].trim_start().len()]
                .lines()
                .count()
                .max(1)
        };
        if c == '{' {
            stack.push(text.to_string());
        } else {
            if let Some((name, value)) = text.split_once(':') {
                let (name, value) = (name.trim(), value.trim().trim_end_matches("!default").trim());
                if stack.last().is_some_and(|s| s.eq_ignore_ascii_case("@font-face")) {
                    face.push((name.to_lowercase(), value.to_string()));
                } else if let Some(theme) = theme_of(&stack)
                    && let Some(name) = page_name(name, &stack)
                {
                    let value = value.trim_end_matches("!important").trim().to_string();
                    let at = format!("{shown}:{}", line());
                    let named = stack.iter().any(|s| !s.starts_with('@') && is_named_theme(s));
                    let to = if named { &mut found.asides } else { &mut found.values };
                    to.push(Named { name, value, theme, at });
                }
            }
            if c == '}' && stack.pop().is_some_and(|s| s.eq_ignore_ascii_case("@font-face")) {
                declared_face(&std::mem::take(&mut face), file, root, found);
            }
        }
        start = at + c.len_utf8();
    }
}

fn theme_of(stack: &[String]) -> Option<Theme> {
    let themes: Option<Vec<Theme>> = stack.iter().map(|selector| page_wide(selector)).collect();
    themes.map(|all| if all.contains(&Theme::Dark) { Theme::Dark } else { Theme::Light })
}

/// The name of a declaration worth keeping: a variable, or what the page itself is drawn with.
fn page_name(name: &str, stack: &[String]) -> Option<String> {
    if name.starts_with("--") || name.starts_with('$') {
        return Some(name.to_string());
    }
    let page = stack
        .last()
        .is_some_and(|s| s.split(',').any(|one| matches!(one.trim(), "body" | "html" | ":root")));
    let known = match name.to_lowercase().as_str() {
        "background" | "background-color" => "body background",
        "color" => "body text",
        "font-family" => "body font",
        _ => return None,
    };
    page.then(|| known.to_string())
}

/// Comments become spaces and keep their line breaks, so that lines are still counted right.
/// `//` starts one only in the languages that become CSS, and never in an address.
fn without_comments(css: &str, slashes: bool) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    let mut quote = None;
    while let Some(c) = rest.chars().next() {
        if quote.is_none() && rest.starts_with("url(") {
            let end = rest.find(')').unwrap_or(rest.len());
            out.push_str(&rest[..end]);
            rest = &rest[end..];
            continue;
        }
        let end = if quote.is_none() && rest.starts_with("/*") {
            rest.find("*/").map_or(rest.len(), |at| at + 2)
        } else if slashes && quote.is_none() && rest.starts_with("//") {
            rest.find('\n').unwrap_or(rest.len())
        } else {
            match (quote, c) {
                (Some(open), c) if c == open => quote = None,
                (None, '"' | '\'') => quote = Some(c),
                _ => {}
            }
            out.push(c);
            rest = &rest[c.len_utf8()..];
            continue;
        };
        out.extend(rest[..end].chars().filter(|c| *c == '\n'));
        rest = &rest[end..];
    }
    out
}

fn declared_face(face: &[(String, String)], css: &Path, root: &Path, found: &mut Found) {
    let get =
        |key: &str| face.iter().find(|(name, _)| name == key).map(|(_, value)| value.as_str());
    let Some(family) = get("font-family").map(|f| f.trim_matches(['"', '\'']).to_string()) else {
        return;
    };
    let source = get("src").into_iter().flat_map(|src| src.split("url(").skip(1)).find_map(|url| {
        let url = url.split(')').next()?.trim().trim_matches(['"', '\'']);
        let url = url.split(['?', '#']).next()?;
        if !url.to_lowercase().ends_with(".woff2") {
            return None;
        }
        // `/fonts/a.woff2` is in the folder the site is served from.
        let near = css.parent()?.join(url.trim_start_matches('/'));
        let folders = css.ancestors().skip(1).take_while(|folder| folder.starts_with(root));
        let served = folders
            .flat_map(|folder| [folder.join("public"), folder.join("static"), folder.to_path_buf()])
            .map(|folder| folder.join(url.trim_start_matches('/')));
        std::iter::once(near).chain(served).filter_map(|path| path.canonicalize().ok()).find(
            |path| path.is_file() && root.canonicalize().is_ok_and(|root| path.starts_with(root)),
        )
    });
    let Some(file) = source else { return };
    let weight = weight(get("font-weight").unwrap_or("400"));
    let italic = get("font-style").is_some_and(|style| style.contains("italic"));
    let face = Face { family, file, weight, italic };
    if !found.faces.contains(&face) {
        found.faces.push(face);
    }
}

/// `400`, or a range such as `100 900`. A weight that cannot be read is taken for 400.
fn weight(text: &str) -> String {
    let one = |word: &str| match word {
        "normal" => Some(400),
        "bold" | "bolder" => Some(700),
        "lighter" => Some(300),
        n => n.parse::<u16>().ok().filter(|n| (1..=1000).contains(n)),
    };
    let numbers: Option<Vec<u16>> = text.split_whitespace().map(one).collect();
    match numbers.as_deref() {
        Some([one]) => one.to_string(),
        Some([from, to]) if from <= to => format!("{from} {to}"),
        _ => "400".into(),
    }
}

/// `AcmeSans-BoldItalic.woff2` is the family Acme Sans, weight 700, italic.
fn face_by_name(file: &Path) -> Option<Face> {
    const WEIGHTS: [(&str, u16); 16] = [
        ("thin", 100),
        ("extralight", 200),
        ("ultralight", 200),
        ("light", 300),
        ("regular", 400),
        ("normal", 400),
        ("roman", 400),
        ("book", 400),
        ("medium", 500),
        ("semibold", 600),
        ("demibold", 600),
        ("extrabold", 800),
        ("ultrabold", 800),
        ("bold", 700),
        ("black", 900),
        ("heavy", 900),
    ];
    let stem = file.file_stem()?.to_string_lossy().into_owned();
    let (mut weight, mut italic, mut family) = (None, false, Vec::new());
    let mut parts = words(&stem).into_iter().peekable();
    while let Some(mut word) = parts.next() {
        if matches!(word.as_str(), "semi" | "demi" | "extra" | "ultra")
            && let Some(next) = parts.next_if(|next| next == "bold" || next == "light")
        {
            word += &next;
        }
        if matches!(word.as_str(), "variable" | "vf" | "var" | "wght") {
            weight = Some("100 900".to_string());
        } else if matches!(word.as_str(), "italic" | "oblique") {
            italic = true;
        } else if let Some((_, w)) = WEIGHTS.iter().find(|(name, _)| *name == word) {
            weight = weight.or(Some(w.to_string()));
        } else if matches!(word.parse(), Ok(100..=900)) {
            weight = weight.or(Some(word));
        } else if !matches!(word.as_str(), "webfont" | "latin" | "subset" | "opsz" | "ital") {
            family.push(title(&word));
        }
    }
    let family = family.join(" ");
    let weight = weight.unwrap_or_else(|| "400".into());
    (!family.is_empty()).then(|| Face { family, file: file.to_path_buf(), weight, italic })
}

pub fn title(word: &str) -> String {
    let mut letters = word.chars();
    letters.next().map(|c| c.to_uppercase().chain(letters).collect()).unwrap_or_default()
}

fn is_icon(svg: &str) -> bool {
    // Small and square: 16 to 48 units a side.
    let Some(at) = svg.find("viewBox=") else { return false };
    let numbers: Vec<f64> = svg[at + 9..]
        .split(['"', '\''])
        .next()
        .unwrap_or_default()
        .split([' ', ','])
        .filter_map(|n| n.parse().ok())
        .collect();
    matches!(numbers[..], [_, _, w, h] if w == h && (12.0..=48.0).contains(&w))
}

// ---- Theme objects in JavaScript and TypeScript

/// `import { Inter, Source_Serif_4 } from 'next/font/google'`: the names are the families.
fn imported_fonts(text: &str, out: &mut Vec<String>) {
    for (at, _) in text.match_indices("next/font/google") {
        let before = &text[..at];
        let Some(open) = before.rfind("import") else { continue };
        let names = before[open..].split(['{', '}']).nth(1).unwrap_or_default();
        for name in names.split(',') {
            let name = name.split(" as ").next().unwrap_or_default().trim().replace('_', " ");
            if !name.is_empty() && !out.contains(&name) {
                out.push(name);
            }
        }
    }
}

#[derive(Debug, PartialEq)]
enum Token {
    Word(String),
    Text(String),
    Mark(char),
}

/// The named strings and numbers of the object literals in a script, by the path of their keys.
fn script(text: &str, shown: &str, out: &mut Vec<Named>) {
    let tokens = tokens(text);
    // One entry for each open brace: the key it belongs to, if it has one.
    let mut path: Vec<Option<String>> = Vec::new();
    let mut key: Option<String> = None;
    let mut i = 0;
    while let Some((token, line)) = tokens.get(i) {
        let next = tokens.get(i + 1).map(|(token, _)| token);
        match token {
            Token::Mark('{') => path.push(key.take()),
            Token::Mark('}') => drop(path.pop()),
            Token::Mark(',' | ';') => key = None,
            Token::Word(name) | Token::Text(name)
                if matches!(next, Some(Token::Mark(':'))) && !path.is_empty() =>
            {
                key = Some(name.clone());
                i += 1;
            }
            // `const colors = {`
            Token::Word(name) if matches!(next, Some(Token::Mark('='))) => {
                key = Some(name.clone());
                i += 1;
            }
            Token::Mark('[') if key.is_some() => {
                // A list of names, such as a font stack. Anything else in brackets is passed over.
                let end = tokens[i..].iter().position(|(t, _)| *t == Token::Mark(']'));
                let end = end.map_or(tokens.len(), |n| i + n);
                let names: Vec<&str> = tokens[i + 1..end]
                    .iter()
                    .filter_map(
                        |(t, _)| if let Token::Text(t) = t { Some(t.as_str()) } else { None },
                    )
                    .collect();
                if !names.is_empty() {
                    push(&path, key.take(), &names.join(", "), *line, shown, out);
                }
                i = end;
            }
            Token::Text(value) if key.is_some() => {
                push(&path, key.take(), value, *line, shown, out);
            }
            Token::Word(number) if key.is_some() && number.parse::<f64>().is_ok() => {
                push(&path, key.take(), number, *line, shown, out);
            }
            _ => {}
        }
        i += 1;
    }
}

fn push(
    path: &[Option<String>],
    key: Option<String>,
    value: &str,
    line: usize,
    shown: &str,
    out: &mut Vec<Named>,
) {
    let names: Vec<String> = path.iter().flatten().cloned().chain(key).collect();
    let name = names.join(".");
    let dark = is_dark_name(&name) || is_dark_name(shown.rsplit('/').next().unwrap_or(shown));
    let theme = if dark { Theme::Dark } else { Theme::Light };
    out.push(Named { name, value: value.into(), theme, at: format!("{shown}:{line}") });
}

fn tokens(text: &str) -> Vec<(Token, usize)> {
    let mut out = Vec::new();
    let mut line = 1;
    let mut chars = text.char_indices().peekable();
    while let Some((at, c)) = chars.next() {
        match c {
            '\n' => line += 1,
            '/' if text[at..].starts_with("//") => {
                while chars.next_if(|(_, c)| *c != '\n').is_some() {}
            }
            '/' if text[at..].starts_with("/*") => {
                let end = text[at + 2..].find("*/").map_or(text.len(), |n| at + n + 4);
                while let Some((_, c)) = chars.next_if(|(i, _)| *i < end) {
                    line += usize::from(c == '\n');
                }
            }
            '"' | '\'' | '`' => {
                let (start, mut value) = (line, String::new());
                while let Some((_, d)) = chars.next() {
                    line += usize::from(d == '\n');
                    match d {
                        '\\' => value.extend(chars.next().map(|(_, e)| e)),
                        d if d == c => break,
                        // An apostrophe in the words of a page, not the start of a text.
                        '\n' if c != '`' => break,
                        d => value.push(d),
                    }
                }
                out.push((Token::Text(value), start));
            }
            c if c.is_alphanumeric() || c == '_' || c == '$' => {
                let mut word = String::from(c);
                while let Some((_, d)) =
                    chars.next_if(|(_, d)| d.is_alphanumeric() || matches!(d, '_' | '$' | '.'))
                {
                    word.push(d);
                }
                out.push((Token::Word(word), line));
            }
            c if c.is_whitespace() => {}
            c => out.push((Token::Mark(c), line)),
        }
    }
    out
}

// ---- Token files

fn color_parts(value: &Value) -> Option<String> {
    let space = value["colorSpace"].as_str()?;
    let parts: Option<Vec<f64>> =
        value["components"].as_array()?.iter().map(Value::as_f64).collect();
    let css = match (space, parts.as_deref()) {
        ("srgb", Some([r, g, b])) => Some(format!("rgb({} {} {}", r * 255.0, g * 255.0, b * 255.0)),
        ("hsl", Some([h, s, l])) => Some(format!("hsl({h} {s}% {l}%")),
        ("oklch" | "oklab", Some([a, b, c])) => Some(format!("{space}({a} {b} {c}")),
        _ => None,
    };
    let alpha = value["alpha"].as_f64().unwrap_or(1.0);
    css.map(|css| format!("{css} / {alpha})")).or_else(|| Some(value["hex"].as_str()?.to_string()))
}

fn json_values(
    json: &Value,
    path: &mut Vec<String>,
    dark: bool,
    shown: &str,
    out: &mut Vec<Named>,
) {
    let text = |value: &Value| match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Array(list) => {
            let names: Option<Vec<&str>> = list.iter().map(Value::as_str).collect();
            names.map(|names| names.join(", "))
        }
        // `{ "value": 6, "unit": "px" }` and `{ "colorSpace": "srgb", "components": [0, 0, 1] }`
        Value::Object(parts) => match (&parts.get("value"), &parts.get("unit")) {
            (Some(Value::Number(n)), Some(Value::String(unit))) => Some(format!("{n}{unit}")),
            _ => color_parts(value),
        },
        _ => None,
    };
    let add = |path: &[String], value: String, out: &mut Vec<Named>| {
        let name = path.join(".");
        let theme = if dark || is_dark_name(&name) { Theme::Dark } else { Theme::Light };
        out.push(Named { name, value, theme, at: shown.to_string() });
    };
    let measure = json.get("unit").is_some() || json.get("colorSpace").is_some();
    let value = if measure { Some(json) } else { json.get("$value").or(json.get("value")) };
    if let Some(value) = value.and_then(text) {
        return add(path, value, out);
    }
    let Some(group) = json.as_object() else { return };
    for (key, node) in group {
        if key.starts_with('$') {
            continue;
        }
        path.push(key.clone());
        match text(node) {
            Some(value) => add(path, value, out),
            None => json_values(node, path, dark, shown, out),
        }
        path.pop();
    }
}

// ---- What a value comes to

/// The values by name, to follow one that names another.
pub struct Lookup<'a>(HashMap<(String, Theme), &'a str>);

impl<'a> Lookup<'a> {
    pub fn new(values: &'a [Named]) -> Self {
        // The last one wins, as in a stylesheet.
        Self(values.iter().map(|v| ((v.name.clone(), v.theme), v.value.as_str())).collect())
    }

    fn get(&self, name: &str, theme: Theme) -> Option<&'a str> {
        let at = |theme| self.0.get(&(name.to_string(), theme)).copied();
        at(theme).or_else(|| at(Theme::Light))
    }

    /// The value with each `var(--x)`, `$x` and `{a.b}` in it followed.
    pub fn resolve(&self, value: &str, theme: Theme) -> String {
        let mut value = value.trim().to_string();
        for _ in 0..12 {
            let next = if let Some(at) = value.find("var(") {
                let Some(length) = closing(&value[at + 4..]) else { break };
                let inner = &value[at + 4..at + 4 + length];
                let (name, other) =
                    inner.split_once(',').map_or((inner, None), |(n, o)| (n, Some(o)));
                let Some(with) = self.get(name.trim(), theme).or(other.map(str::trim)) else {
                    break;
                };
                format!("{}{with}{}", &value[..at], &value[at + 5 + length..])
            } else if let Some(name) = value.strip_prefix('{').and_then(|v| v.strip_suffix('}')) {
                let name = name.trim_end_matches(".value");
                let Some(with) = self.get(name, theme) else { break };
                with.to_string()
            } else if value.starts_with('$') {
                let Some(with) = self.get(&value, theme) else { break };
                with.to_string()
            } else {
                break;
            };
            if next == value || next.len() > 2000 {
                break;
            }
            value = next;
        }
        value.trim().to_string()
    }

    /// A length in pixels: `10px`, `0.5rem`, a bare number, or `calc()` with one sum of two.
    pub fn pixels(&self, value: &str) -> Option<f64> {
        let value = self.resolve(value, Theme::Light);
        let sum = value.strip_prefix("calc(").and_then(|v| v.strip_suffix(')'));
        if let Some(sum) = sum {
            let parts: Vec<&str> = sum.split_whitespace().collect();
            let [a, sign, b] = parts[..] else { return None };
            let (a, b) = (self.pixels(a)?, self.pixels(b)?);
            return match sign {
                "+" => Some(a + b),
                "-" => Some((a - b).max(0.0)),
                "*" => Some(a * b),
                "/" if b != 0.0 => Some(a / b),
                _ => None,
            };
        }
        let n = |unit: &str| value.strip_suffix(unit).and_then(|n| n.trim().parse::<f64>().ok());
        n("rem").map(|n| n * 16.0).or_else(|| n("px")).or_else(|| n(""))
    }

    pub fn color(&self, value: &str, theme: Theme) -> Option<Color> {
        let value = self.resolve(value, theme);
        // `hsl(var(--x) / <alpha-value>)`
        let value = value.replace("/ <alpha-value>", "").replace("<alpha-value>", "1");
        let color = Color::parse(&value).or_else(|| {
            // The parts alone, for `hsl(var(--primary))`.
            let parts: Vec<&str> = value.split_whitespace().collect();
            match parts[..] {
                [_, s, l] if s.ends_with('%') && l.ends_with('%') => {
                    Color::parse(&format!("hsl({value})"))
                }
                [_, _, _] if parts.iter().all(|p| p.parse::<u8>().is_ok()) => {
                    Color::parse(&format!("rgb({value})"))
                }
                _ => None,
            }
        });
        color.filter(|color| color.a > 0.0)
    }
}

/// How far it is to the bracket that closes one already open.
fn closing(text: &str) -> Option<usize> {
    let mut depth = 1;
    text.char_indices().find_map(|(at, c)| {
        depth += match c {
            '(' => 1,
            ')' => -1,
            _ => 0,
        };
        (depth == 0).then_some(at)
    })
}
