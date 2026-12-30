//! Which components an app has, and how a design imports each one.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use canvas_tsx::Component;
use serde::Serialize;

use crate::resolve::Resolver;
use crate::{PREFIX, extension, problem, real, shown, style, walk};

/// A component of the app.
#[derive(Clone, Debug, Serialize)]
pub struct Item {
    /// From the root of the project.
    pub file: String,
    /// The line for an artboard.
    pub import: String,
    #[serde(flatten)]
    pub component: Component,
    /// Why it cannot be drawn in a design, for one that was tried and cannot.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct Found {
    /// The best matches first.
    pub components: Vec<Item>,
    /// How many match, also those that are not listed.
    pub total: usize,
    /// Stylesheets that are meant for the whole app, which an artboard can import too.
    pub stylesheets: Vec<String>,
    pub notes: Vec<String>,
}

/// The largest file that is read. A longer one was written by a tool.
const MOST_SOURCE: u64 = 1_000_000;
const MOST_SHEETS: usize = 10;
/// How long components are tried for.
const LONGEST: Duration = Duration::from_secs(8);

/// Look for components in `folder`, which is in `root`: those that `query` is about, or all of them.
/// The first `most` are listed, each after a try at bringing its files together. Reads the disk.
pub fn find(root: &Path, folder: &Path, query: &str, most: usize) -> Found {
    let (root, folder) = (&*real(root), &*real(folder));
    let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
    // A design's own artboards are not the app's.
    let skip = |name: &str, path: &Path| {
        matches!(name, "kits" | "__tests__" | "__mocks__" | "e2e")
            || path.join("canvas.json").is_file()
    };
    let files = walk::files(folder, &skip);
    let mut notes = vec![];
    if files.len() >= walk::MAX_FILES {
        notes.push(format!(
            "Only the first {} files were looked at. Name a folder to look in.",
            walk::MAX_FILES
        ));
    }
    let mut found: Vec<(usize, Item)> = vec![];
    for file in files.iter().filter(|file| is_source(file)) {
        let name = shown(root, file);
        // Another name for this could not be written in an import.
        if !crate::is_plain(&format!("{PREFIX}{name}")) || name.contains(['\'', '\n']) {
            continue;
        }
        let small = file.metadata().is_ok_and(|m| m.len() <= MOST_SOURCE);
        let Some(source) = small.then(|| std::fs::read_to_string(file).ok()).flatten() else {
            continue;
        };
        let listed = crate::guarded(|| canvas_tsx::components(&name, &source));
        for component in listed.and_then(Result::ok).unwrap_or_default() {
            if let Some(score) = score(&words, &name, &component) {
                let import = import(&name, &component);
                found.push((score, Item { file: name.clone(), import, component, problem: None }));
            }
        }
    }
    // Those that match alike stay in the order of their files.
    found.sort_by_key(|(score, _)| *score);
    let total = found.len();
    let mut components: Vec<Item> = found.into_iter().take(most).map(|(_, item)| item).collect();
    // Components of one file share the answer. Those that come too late are listed without a try.
    let (resolver, mut known) = (Resolver::new(root), HashMap::new());
    let start = Instant::now();
    for item in &mut components {
        if !known.contains_key(&item.file) && start.elapsed() < LONGEST {
            known.insert(item.file.clone(), problem(root, &resolver, &from(&item.file)));
        }
        item.problem = known.get(&item.file).cloned().flatten();
    }
    // The styles for all of the app are often outside the folder with its components.
    let mut around = folder.ancestors().take_while(|f| f.starts_with(root));
    let app = around.find(|f| f.join("package.json").is_file()).unwrap_or(folder);
    let of_app = if app == folder { files } else { walk::files(app, &skip) };
    let (mut stylesheets, tailwind) = stylesheets(root, &of_app);
    if stylesheets.len() > MOST_SHEETS {
        notes.push(format!(
            "Only {MOST_SHEETS} of the {} stylesheets are listed: the app's own first, then built ones.",
            stylesheets.len()
        ));
        stylesheets.truncate(MOST_SHEETS);
    }
    if tailwind {
        notes.push(
            "This app is styled with Tailwind, whose classes only exist once the app is built. Import its built stylesheet in the artboard, or build the app first if there is none."
                .into(),
        );
    }
    Found { components, total, stylesheets, notes }
}

/// What the file is imported as, without the end that nobody writes.
fn from(file: &str) -> String {
    let short = [".tsx", ".ts", ".jsx", ".js"].iter().find_map(|end| file.strip_suffix(end));
    format!("{PREFIX}{}", short.unwrap_or(file))
}

fn import(file: &str, component: &Component) -> String {
    let from = from(file);
    if component.export != "default" {
        return format!("import {{ {} }} from '{from}';", component.export);
    }
    let name = component.name.clone().unwrap_or_else(|| {
        // Named for its file, or for its folder when that says nothing.
        let path = Path::new(file);
        let stem = path.file_stem().unwrap_or_default().to_string_lossy();
        let folder = path.parent().and_then(Path::file_name).unwrap_or_default().to_string_lossy();
        pascal(if stem == "index" { &folder } else { &stem })
    });
    format!("import {name} from '{from}';")
}

fn pascal(name: &str) -> String {
    let words = name.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty());
    let mut out: String =
        words.map(|word| word[..1].to_uppercase() + &word[1..]).collect::<Vec<_>>().concat();
    if !out.starts_with(|c: char| c.is_ascii_alphabetic()) {
        out.insert_str(0, "Part");
    }
    out
}

fn is_source(file: &Path) -> bool {
    let name = file.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    let other = [".test.", ".spec.", ".stories.", ".story.", ".d.ts", ".config.", ".min."];
    matches!(extension(file).as_str(), "tsx" | "jsx" | "ts" | "js" | "mjs")
        && !other.iter().any(|part| name.contains(part))
}

/// What a file with routes exports, which looks like components by name.
const SERVER: [&str; 7] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
/// The files that a framework makes pages of.
const PAGES: [&str; 7] = ["page", "layout", "template", "loading", "error", "not-found", "default"];

/// How well a component matches, less being better. None when a word is nowhere in it.
fn score(words: &[String], file: &str, component: &Component) -> Option<usize> {
    if SERVER.contains(&component.export.as_str()) {
        return None;
    }
    let name = component.name.as_ref().unwrap_or(&component.export).to_lowercase();
    let file = file.to_lowercase();
    let about = component.about.as_deref().unwrap_or_default().to_lowercase();
    // Whole pages are seldom what a design is made of.
    let stem = Path::new(&file).file_stem().unwrap_or_default().to_string_lossy();
    let page = PAGES.contains(&&*stem) || file.starts_with("pages/") || file.contains("/pages/");
    let start = usize::from(page);
    let each: usize = words
        .iter()
        .map(|word| match () {
            () if name == *word => Some(0),
            () if name.starts_with(word) || name.ends_with(word) => Some(1),
            () if name.contains(word) => Some(2),
            () if file.contains(word) => Some(3),
            () if about.contains(word) => Some(4),
            () => None,
        })
        .sum::<Option<usize>>()?;
    Some(2 * each + start)
}

/// The app's own stylesheets, less those of single components, then built ones, and then the app's own
/// that go past half of the list. And whether Tailwind makes the classes.
fn stylesheets(root: &Path, files: &[PathBuf]) -> (Vec<String>, bool) {
    let mut own: Vec<&PathBuf> = vec![];
    let (mut packages, mut tailwind) = (vec![], false);
    let mut inside: HashSet<PathBuf> = HashSet::new();
    for file in files {
        let name = file.file_name().unwrap_or_default().to_string_lossy();
        if name == "package.json" {
            packages.extend(file.parent());
        } else if name.starts_with("tailwind.config.") {
            tailwind = true;
        } else if style::is_sheet(file) && !name.contains(".module.") && !name.starts_with('_') {
            let small = file.metadata().is_ok_and(|m| m.len() <= MOST_SOURCE);
            let text = small.then(|| std::fs::read_to_string(file).ok()).flatten();
            let text = text.unwrap_or_default();
            if style::is_tailwind(&text) {
                tailwind = true;
            } else {
                let folder = file.parent().unwrap_or(root);
                inside.extend(
                    style::imports(&text).map(|name| folder.join(name.trim_start_matches("./"))),
                );
                own.push(file);
            }
        }
    }
    let mut built = vec![];
    for package in packages {
        for folder in ["dist", "build", "out", ".next/static", ".output/public"] {
            let there = package.join(folder);
            if !std::fs::symlink_metadata(&there).is_ok_and(|m| m.is_dir()) {
                continue;
            }
            built.extend(walk::files(&there, &|_, _| false).into_iter().filter(|file| {
                extension(file) == "css" && !file.to_string_lossy().contains(".module.")
            }));
        }
    }
    // One that is part of another comes with that one, and one beside a component with it.
    let whole = ["app", "index", "main"];
    own.retain(|file| {
        let stem = file.file_stem().unwrap_or_default().to_string_lossy().to_lowercase();
        let beside = || ["tsx", "jsx", "js"].iter().any(|end| file.with_extension(end).is_file());
        !inside.contains(*file) && (whole.contains(&&*stem) || !beside())
    });
    // The ones for everything are near the top.
    own.sort_by_key(|file| file.components().count());
    let (first, rest) = own.split_at(own.len().min(MOST_SHEETS / 2));
    let all = first.iter().copied().chain(&built).chain(rest.iter().copied());
    (all.map(|file| format!("{PREFIX}{}", shown(root, file))).collect(), tailwind)
}
