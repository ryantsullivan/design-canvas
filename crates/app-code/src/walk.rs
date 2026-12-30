//! The files of a project that are its source.

use std::path::{Path, PathBuf};

/// Folders that hold no source.
pub const SKIP: [&str; 8] =
    ["node_modules", "target", "vendor", "dist", "build", "out", "coverage", "storybook-static"];
/// The most files looked at.
pub const MAX_FILES: usize = 20_000;

/// The files in `path`, in the order of their names. `skip` says which others to leave out, by name
/// and path.
pub fn files(path: &Path, skip: &dyn Fn(&str, &Path) -> bool) -> Vec<PathBuf> {
    let mut out = vec![];
    list(path, skip, &mut out);
    out
}

fn list(path: &Path, skip: &dyn Fn(&str, &Path) -> bool, out: &mut Vec<PathBuf>) {
    if out.len() >= MAX_FILES {
        return;
    }
    if path.is_file() {
        out.push(path.to_path_buf());
        return;
    }
    let mut entries: Vec<_> = std::fs::read_dir(path).into_iter().flatten().flatten().collect();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        // Links are not followed: one could lead out of the project, or round in a circle.
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if name.starts_with('.')
            || kind.is_symlink()
            || SKIP.contains(&&*name)
            || skip(&name, &path)
        {
            continue;
        }
        list(&path, skip, out);
    }
}
