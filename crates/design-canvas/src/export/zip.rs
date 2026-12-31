//! A design's folder as one `.zip`: its artboards and files, without comments, open suggestions or
//! what it was drawn from, and with the prototype for people who have no canvas.

use std::io::{Cursor, Write as _};

use app_code::PREFIX;
use canvas_engine::ToolError;
use design_model::{Artboard, artboard_file};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::{Found, Making, copy, files, reached};
use crate::store::MANIFEST;

pub(super) struct Project {
    pub bytes: Vec<u8>,
    pub found: Vec<Found>,
    pub kit_problem: Option<String>,
}

/// Files that are pressed already, and only take longer to press again.
const PRESSED: [&str; 11] =
    ["png", "jpg", "jpeg", "gif", "webp", "avif", "woff2", "mp4", "webm", "mp3", "zip"];

pub(super) fn project(
    making: &Making,
    name: &str,
    start: Option<&Artboard>,
) -> Result<Project, ToolError> {
    let mut manifest = making.design.manifest.clone();
    // What it was drawn from stays here: it may be somebody else's, and is no part of the design.
    manifest.references.clear();
    for board in &mut manifest.artboards {
        board.cites.clear();
    }
    let assets = files::all(&making.root, &making.folder);
    files::fit(&making.folder, &assets, vec![])?;

    let mut entries: Vec<(String, Vec<u8>)> = vec![(MANIFEST.into(), manifest.to_file())];
    for (id, source) in &making.design.sources {
        entries.push((artboard_file(id), source.clone().into_bytes()));
    }
    for file in &assets {
        let bytes = std::fs::read(making.folder.join(file))
            .map_err(|e| ToolError::new(format!("Could not read `{file}`: {e}")))?;
        entries.push((file.clone(), bytes));
    }
    let boards: Vec<&Artboard> = manifest.artboards.iter().collect();
    let text = String::from_utf8_lossy(&entries[0].1).into_owned();
    let mut found = making.leaks(&boards, &assets, &text);
    let mut kit_problem = None;
    if let Some(start) = start {
        let reached = reached(&manifest, &start.id);
        let page = copy::page(making, copy::Shows::Prototype, &reached, &start.id)?;
        entries.push(("prototype.html".into(), page.html));
        // What it brings of the app is only in there.
        found.extend(page.found.into_iter().filter(|new| !found.contains(new)).collect::<Vec<_>>());
        kit_problem = page.kit_problem;
    }
    let app = making.design.sources.values().any(|source| source.contains(PREFIX));
    let kit = making.kits.for_design(&manifest.kit).0.ok().map(|drawn| drawn.kit);
    let kit = kit.map_or(manifest.kit.clone(), |kit| format!("{} {}", kit.label, kit.version));
    entries.push((
        "README.md".into(),
        readme(&manifest.title, &kit, start.is_some(), app).into_bytes(),
    ));
    entries.sort();
    let bytes = pack(name, &entries)
        .map_err(|e| ToolError::new(format!("Could not make the .zip file: {e}")))?;
    Ok(Project { bytes, found, kit_problem })
}

fn readme(title: &str, kit: &str, plays: bool, app: bool) -> String {
    let app = if app {
        " Some artboards import components\nof the app from `@repo/`, so it has to be the project of that app.\n"
    } else {
        "\n"
    };
    let prototype = if plays {
        "- `prototype.html` plays the design. Open it in a browser. It needs no network.\n"
    } else {
        ""
    };
    format!(
        "# {title}\n\n{prototype}- `canvas.json` says what is on the canvas and where.\n- `artboards/` has each artboard as a React component.\n- `assets/` has the files they show, if there are any.\n\nTo go on with the design, put this folder in a project where design-canvas is installed and ask the AI\nto open it. It is drawn with the kit {kit}, which has to be installed there too.{app}"
    )
}

/// The same files always make the same bytes.
pub(super) fn pack(name: &str, entries: &[(String, Vec<u8>)]) -> zip::result::ZipResult<Vec<u8>> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (file, bytes) in entries {
        let ending = file.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
        let method = match PRESSED.contains(&ending.as_str()) {
            true => CompressionMethod::Stored,
            false => CompressionMethod::Deflated,
        };
        let options =
            SimpleFileOptions::default().compression_method(method).unix_permissions(0o644);
        zip.start_file(format!("{name}/{file}"), options)?;
        zip.write_all(bytes)?;
    }
    Ok(zip.finish()?.into_inner())
}
