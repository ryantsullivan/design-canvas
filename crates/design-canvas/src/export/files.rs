//! The design's own files, in `assets/`, that go along with an export.

use std::path::Path;

use canvas_engine::ToolError;

use super::MAX_BYTES;
use crate::code::without_app;
use crate::store::{asset, inside};
use crate::tools::err;

/// Every file in the design's `assets/`, by its name from the design's folder.
pub(super) fn all(root: &Path, folder: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let mut folders = vec!["assets".to_string()];
    while let Some(at) = folders.pop() {
        let dir = folder.join(&at);
        if !inside(root, &dir) || !inside(&folder.join("assets"), &dir) {
            continue;
        }
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue };
            let path = format!("{at}/{name}");
            // A link to a folder could lead round and round.
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                folders.push(path);
            } else if !name.starts_with('.') && asset(root, folder, &path).is_some() {
                found.push(path);
            }
        }
    }
    found.sort();
    found
}

/// Those of `all` that `texts` name. A name can be put together as the design runs, so a text that
/// stops early (`assets/photo-${n}.jpg`) stands for every file it can begin. The app can have a folder of
/// that name too, which is not the design's.
pub(super) fn named(all: Vec<String>, texts: &[&str]) -> Vec<String> {
    let texts: Vec<String> = texts.iter().map(|text| without_app(text)).collect();
    let mut starts: Vec<&str> = Vec::new();
    for text in &texts {
        for (at, _) in text.match_indices("assets/") {
            let rest = &text[at..];
            // It ends with its quotes, with the bracket of `url(…)`, or where code goes on.
            let end = rest.find(['\'', '"', '`', '$', ')', '\\', '\n']).unwrap_or(rest.len());
            starts.push(&rest[..end]);
        }
    }
    let is_named = |file: &String| {
        let plain = |start: &str| start.split(['?', '#', ' ', ',']).next() == Some(file.as_str());
        starts.iter().any(|start| plain(start) || file.starts_with(start))
            || texts.iter().any(|text| text.contains(file.as_str()))
    };
    all.into_iter().filter(is_named).collect()
}

/// Refuse files that together are more than an export can hold, with what else goes along: its name
/// and its size.
pub(super) fn fit(
    folder: &Path,
    files: &[String],
    more: Vec<(String, u64)>,
) -> Result<(), ToolError> {
    let size = |file: &String| std::fs::metadata(folder.join(file)).map_or(0, |m| m.len());
    let mut sizes: Vec<(u64, String)> =
        files.iter().map(|file| (size(file), format!("`{file}`"))).collect();
    sizes.extend(more.into_iter().map(|(name, size)| (size, name)));
    let bytes: u64 = sizes.iter().map(|(bytes, _)| bytes).sum();
    if bytes <= MAX_BYTES {
        return Ok(());
    }
    sizes.sort();
    let (largest, file) = sizes.last().expect("something is too large");
    err(format!(
        "The files it shows are {} MB together, and an export holds at most {} MB. The largest is {file}, with {} MB.",
        bytes >> 20,
        MAX_BYTES >> 20,
        largest >> 20
    ))
}

/// What a file says, if it is text, whatever its ending.
pub(super) fn text(file: &Path) -> Option<String> {
    let bytes = std::fs::read(file).ok()?;
    (!bytes.contains(&0)).then(|| String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::{fit, named};

    #[test]
    fn components_of_the_app_count_toward_what_an_export_holds() {
        let app = |mb: u64| vec![("the app's components on `List`".to_string(), mb << 20)];
        assert!(fit(Path::new("/none"), &[], app(99)).is_ok());
        let why = fit(Path::new("/none"), &[], app(120)).unwrap_err().0;
        assert!(
            why.contains("The largest is the app's components on `List`, with 120 MB"),
            "{why}"
        );
    }

    #[test]
    fn files_go_along_when_the_code_names_them_or_can() {
        let all = ["assets/a.png", "assets/b.png", "assets/team/1.jpg", "assets/team/2.jpg"];
        let named = |text: &str| named(all.map(String::from).to_vec(), &[text]);
        assert_eq!(named("import a from '../assets/a.png'"), ["assets/a.png"]);
        assert_eq!(named("`assets/team/${n}.jpg`"), ["assets/team/1.jpg", "assets/team/2.jpg"]);
        assert_eq!(named("background: url(assets/b.png) center"), ["assets/b.png"]);
        assert_eq!(named("srcSet='assets/a.png 1x, assets/b.png 2x'").len(), 2);
        assert_eq!(named("'assets/' + name").len(), 4);
        // The app's own pictures and components.
        assert!(named("import { Team } from '@repo/src/assets/team'").is_empty());
        assert!(named("import a from \"@repo/assets/a.png\"").is_empty());
        assert_eq!(
            named("import '@repo/x.css';\nimport b from '../assets/b.png'"),
            ["assets/b.png"]
        );
        assert!(named("a\n//# app={\"want\":{\"@repo/assets/a.png\":[]}}").is_empty());
        assert!(named("the assets/ folder").is_empty());
        assert!(named("no files").is_empty());
    }
}
