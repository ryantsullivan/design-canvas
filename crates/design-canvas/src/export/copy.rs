//! A design as one HTML file that needs nothing else: the canvas page, built into one file, with the
//! compiled artboards, the kit and the files they show written into it. `docs/ARCHITECTURE.md`
//! describes what it holds.

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::Arc;

use app_code::Bundle;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use canvas_engine::ToolError;
use canvas_engine::embed::xml_escape;
use design_model::Artboard;
use serde_json::{Map, Value, json};

use super::{Found, Making, files, links};
use crate::kit::media_type;
use crate::text::version;
use crate::tools::err;
use crate::{code, libraries};

pub(super) struct Page {
    pub html: Vec<u8>,
    pub found: Vec<Found>,
    /// Why another kit than the design's own draws it.
    pub kit_problem: Option<String>,
}

/// What a page does with the artboards in it.
#[derive(Clone, Copy)]
pub(super) enum Shows<'a> {
    /// Plays them along their links.
    Prototype,
    /// Shows the one there is.
    Page,
    /// Has them on a canvas for a reviewer, whose comments go into a file named after `name`.
    Review { name: &'a str, comments: bool },
}

/// Write `boards` into one page that opens on `start`.
pub(super) fn page(
    making: &Making,
    shows: Shows,
    boards: &[&Artboard],
    start: &str,
) -> Result<Page, ToolError> {
    let web = making.web.as_deref();
    let read = |file: &str| std::fs::read_to_string(web?.join(file)).ok();
    let review = matches!(shows, Shows::Review { .. });
    let built = if review { "review/review.html" } else { "copy/copy.html" };
    let (Some(html), Some(frame)) = (read(built), read("frame/frame.html")) else {
        return err("This build has no page for exports.");
    };
    let Making { root, folder, design, kits, dark, .. } = making;
    let manifest = &design.manifest;

    let (mut drawn, mut broken) = (Map::new(), Vec::new());
    let mut texts = Vec::new();
    let mut apps: Vec<Arc<Bundle>> = Vec::new();
    let mut sizes = Vec::new();
    let mut imports = BTreeSet::new();
    for board in boards {
        let source = design.sources.get(&board.id).map_or("", String::as_str);
        let checked = code::check(root, folder, &board.id, source);
        if let Some(error) = checked.errors.first() {
            broken.push(format!("`{}`: {error}", board.name));
            continue;
        }
        let tweaks = manifest.tweaks.get(&board.id);
        // Artboards that use the same components share them.
        if let Some(app) =
            checked.app.clone().filter(|new| apps.iter().all(|app| app.name() != new.name()))
        {
            sizes
                .push((format!("the app's components on `{}`", board.name), app.code.len() as u64));
            apps.push(app);
        }
        let answer = checked.answer();
        let libraries = answer["libraries"].as_array().into_iter().flatten();
        imports.extend(libraries.filter_map(Value::as_str).map(String::from));
        texts.push(answer["code"].as_str().unwrap_or_default().to_string());
        texts.push(answer["tweaks"].to_string());
        texts.extend(tweaks.map(|chosen| json!(chosen).to_string()));
        let mut one =
            json!({ "code": answer["code"], "tweaks": answer["tweaks"], "chosen": tweaks });
        if let Some(sample) = design.samples.get(&board.id) {
            one["sample"] = json!(sample);
        }
        if let Shows::Review { comments, .. } = shows {
            one["elements"] = answer["elements"].clone();
            // Comments bring it back, to find their elements again in what the code is by then.
            one["source"] = json!(if comments { source } else { "" });
        }
        drawn.insert(board.id.clone(), one);
    }
    if !broken.is_empty() {
        return err(format!(
            "Nothing was exported, because some artboards do not compile. {}",
            broken.join(" ")
        ));
    }

    let texts: Vec<&str> = texts.iter().map(String::as_str).collect();
    let shown = files::named(files::all(root, folder), &texts);
    files::fit(folder, &shown, sizes)?;
    let mut inside = Map::new();
    for file in &shown {
        let bytes = std::fs::read(folder.join(file))
            .map_err(|e| ToolError::new(format!("Could not read `{file}`: {e}")))?;
        let kind = media_type(Path::new(file)).unwrap_or("application/octet-stream");
        inside.insert(file.clone(), json!({ "type": kind, "data": STANDARD.encode(bytes) }));
    }
    // The frame asks for the app's components the way it asks for a file.
    for app in &apps {
        let data = STANDARD.encode(&app.code);
        inside.insert(app.name(), json!({ "type": "text/javascript", "data": data }));
    }

    let kit = kits.bundle(&manifest.kit).map_err(ToolError::new)?;
    let there = |id: &str| boards.iter().any(|b| b.id == id);
    let flows: Vec<_> =
        links(manifest).filter(|f| there(&f.to) && there(&f.from.artboard)).collect();
    // Names only what the page draws with: not the folder, nor who made it.
    let boards_json: Vec<Value> = boards
        .iter()
        .map(|b| {
            json!({
                "id": b.id, "name": b.name, "kind": b.kind, "x": b.x, "y": b.y,
                "width": b.width, "height": b.height, "fidelity": b.fidelity,
                "of": b.of, "state": b.state,
                // What it is of may not be in the export.
                "visual": manifest.is_visual(&b.id),
            })
        })
        .collect();
    let libraries = libraries::code(web, imports.iter().map(String::as_str));
    let mut data = json!({
        "version": 1,
        "shows": match shows {
            Shows::Prototype => "prototype",
            Shows::Page => "page",
            Shows::Review { .. } => "review",
        },
        "title": manifest.title,
        "start": start,
        "theme": if *dark { "dark" } else { "light" },
        "kit": { "id": kit["id"], "module": kit["module"], "css": kit["css"] },
        "artboards": boards_json,
        "flows": flows,
        "drawn": drawn,
        "files": inside,
        "libraries": libraries.map_err(ToolError::new)?,
        "frame": frame,
    });
    if let Shows::Review { name, comments } = shows {
        data["name"] = json!(name);
        data["access"] = json!(if comments { "comment" } else { "view" });
        // The same for the same design, so a reviewer who gets it again finds what they said.
        data["id"] = json!(version(&data.to_string()));
    }
    let title = match shows {
        Shows::Page => format!("{}, {}", boards[0].name, manifest.title),
        _ => manifest.title.clone(),
    };
    let tweaks: Vec<_> = boards.iter().filter_map(|b| manifest.tweaks.get(&b.id)).collect();
    let notes =
        serde_json::to_string_pretty(&json!([data["title"], data["artboards"], flows, tweaks]))
            .unwrap_or_default();
    let mut found = making.leaks(boards, &shown, &notes);
    found.extend(making.leaks_of_app(&apps));
    Ok(Page {
        html: fill(&html, &title, &data)?.into_bytes(),
        found,
        kit_problem: kit["problem"].as_str().map(String::from),
    })
}

/// Put the data where the built page has a place for it.
fn fill(html: &str, title: &str, data: &Value) -> Result<String, ToolError> {
    // Nothing in the data can end the tag it is in.
    let data = data.to_string().replace('<', "\\u003c");
    let split = |text: &str, mark: &str| -> Option<(String, String)> {
        text.split_once(mark).map(|(a, b)| (a.to_string(), b.to_string()))
    };
    // The title comes first, and neither is looked for in what was put in.
    let filled = split(html, "%TITLE%").and_then(|(before, rest)| {
        let (between, after) = split(&rest, "%DATA%")?;
        Some([before, xml_escape(title), between, data, after].concat())
    });
    filled.ok_or_else(|| ToolError::new("The page for exports has no place for a design."))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::fill;

    #[test]
    fn a_design_cannot_write_into_the_page_around_it() {
        let html = "<title>%TITLE%</title><script type=\"application/json\">%DATA%</script>";
        let data = json!({ "code": "</script><script>alert(1)</script> %TITLE% %DATA%" });
        let out = fill(html, "</title>%DATA%", &data).unwrap();
        assert_eq!(out.matches("<script").count(), 1);
        assert_eq!(out.matches("</title>").count(), 1);
        let inner = out.split("json\">").nth(1).unwrap().strip_suffix("</script>").unwrap();
        assert_eq!(serde_json::from_str::<serde_json::Value>(inner).unwrap(), data);
        assert!(fill("<p>", "", &data).is_err());
    }
}
