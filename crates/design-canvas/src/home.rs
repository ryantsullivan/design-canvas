//! What the home page asks for: the designs and boards of the project, a picture of each, and a new one
//! from its title.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};

use canvas_engine::{Engine, ToolError};
use design_model::{ArtboardKind, Board, Manifest};
use serde_json::{Value, json};

use crate::boards::{self, FILE, read_board};
use crate::files::Gone;
use crate::look::{BRIEF, How, Only};
use crate::module::{DesignModule, KIND, design_path};
use crate::raster::Raster;
use crate::repair::{Broken, read_main};
use crate::store::{MANIFEST, inside, read_folder};
use crate::tools::{blocking, create, err, find_all, is_skipped};

/// The room a picture has, in pixels: sharp on a dense screen at the size of a card.
const COVER: (f64, f64) = (720.0, 405.0);

/// An artboard wider than this is a page for a computer. A long one fills its card from the top, and a
/// phone or a tablet is shown whole. One longer than so many covers is shown whole too.
const PAGE: f64 = 1024.0;
const LONG: f64 = 8.0;

/// How many artboards are tried, in order, until one can be drawn.
const TRIED: usize = 3;

/// The most letters of a title, and of the folder that is named after it.
const TITLE: usize = 200;
const NAME: usize = 60;

/// How many bytes of its words the list has for each one.
const WORDS: usize = 4000;

/// Each design and board of the project, the last changed first. One that cannot be read says why, and
/// whether Claude was `asked` to repair it.
fn all(root: &Path, asked: &[String], look: impl Fn(&str) -> String) -> Vec<Value> {
    // Every design of a kit asks for the same look.
    let mut looks: HashMap<String, String> = HashMap::new();
    let mut found = Vec::new();
    for path in find_all(root) {
        let folder = root.join(&path);
        let (changed, files) = changed(&folder);
        let is_design = folder.join(MANIFEST).is_file();
        let (kind, file) = if is_design { (KIND, MANIFEST) } else { (boards::KIND, FILE) };
        let mut one = json!({ "path": path, "kind": kind, "changed": changed });
        match about(root, &folder.join(file), is_design) {
            Ok(About { title, kit, size, names }) => {
                let look = looks.entry(kit).or_insert_with_key(|kit| look(kit));
                one["title"] = json!(title);
                one["size"] = json!(size);
                one["names"] = json!(names);
                one["cover"] = json!(cover(files, look));
            }
            Err(broken) => {
                one["problem"] = json!(broken.why);
                one["repair"] = json!(broken.repair);
                one["asked"] = json!(broken.repair && asked.contains(&path));
            }
        }
        found.push((changed, one));
    }
    // Those of the same moment, as after a checkout, stay in the order of their folders.
    found.sort_by_key(|(changed, _)| std::cmp::Reverse(*changed));
    found.into_iter().map(|(_, one)| one).collect()
}

/// A picture in the room of a card. What a board lies on goes on around it, and around an artboard is
/// the card itself.
async fn framed(png: Vec<u8>, goes_on: bool) -> Result<Vec<u8>, ToolError> {
    let framed = blocking(move || {
        let picture = Raster::read(&png)?;
        let around = if goes_on { picture.corner() } else { [0; 4] };
        picture.within(COVER.0 as usize, COVER.1 as usize, around).png()
    });
    framed.await?.map_err(ToolError::new)
}

/// Another one whenever the picture can be another one: after a change to the files, or to their kit.
fn cover(files: u64, look: &str) -> String {
    let mut hash = DefaultHasher::new();
    // How it is drawn, too: a long page from its top, and a phone whole.
    (files, look, "top or whole, 16 by 9").hash(&mut hash);
    format!("{:016x}", hash.finish())
}

pub(crate) struct About {
    pub title: String,
    kit: String,
    pub size: usize,
    /// What people may look for it by: the names of its artboards, or the words on it.
    names: Vec<String>,
}

/// As many of these as a list of many files can carry, each on one line.
fn some_words<'a>(all: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut left = WORDS;
    all.map(|text| text.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|text| !text.is_empty())
        .map(|text| text.chars().take(120).collect::<String>())
        .take_while(|text| {
            left = left.saturating_sub(text.len());
            left > 0
        })
        .collect()
}

/// What is in it, or why it cannot be opened.
pub(crate) fn about(root: &Path, file: &Path, is_design: bool) -> Result<About, Broken> {
    if is_design {
        return read_main(root, file, Manifest::read).map(|d| About {
            size: d.artboards.len(),
            names: some_words(d.artboards.iter().map(|a| a.name.as_str())),
            title: d.title,
            kit: d.kit,
        });
    }
    read_main(root, file, Board::read).map(|b| About {
        size: b.items.len(),
        names: some_words(b.items.values().map(|i| i.text.as_str())),
        title: b.head.title,
        kit: b.head.kit,
    })
}

/// When what a design or a board shows last changed on disk, in milliseconds. What is said about it
/// does not count, nor do the other designs that a board's folder can hold. With it comes a number that
/// is another one after any change, also when a file goes or an older one takes its place.
pub(crate) fn changed(folder: &Path) -> (u64, u64) {
    fn read(path: &Path, newest: &mut u64, files: &mut u64) {
        // A link is not followed, so a folder never holds itself.
        let Ok(about) = path.symlink_metadata() else { return };
        if about.is_dir() {
            for entry in std::fs::read_dir(path).into_iter().flatten().flatten() {
                read(&entry.path(), newest, files);
            }
            return;
        }
        let at = about.modified().ok().and_then(|at| at.duration_since(UNIX_EPOCH).ok());
        let at = at.unwrap_or_default();
        *newest = (*newest).max(at.as_millis() as u64);
        let mut hash = DefaultHasher::new();
        (path, about.len(), at).hash(&mut hash);
        // A folder gives its files in any order, which a sum does not depend on.
        *files = files.wrapping_add(hash.finish());
    }
    let (mut newest, mut files) = (0, 0);
    for name in [MANIFEST, FILE, "artboards", "assets", "references"] {
        read(&folder.join(name), &mut newest, &mut files);
    }
    (newest, files)
}

/// Make the folder of a new design or board in `within`, named after its title. Two that are begun at
/// once with one title get a folder each.
pub(crate) fn folder_for(
    gone: &Gone,
    within: &str,
    title: &str,
    plain: &str,
) -> std::io::Result<String> {
    let lower = title.chars().flat_map(char::to_lowercase);
    let words: String =
        lower.map(|c| if c.is_alphanumeric() { c } else { ' ' }).take(NAME).collect();
    let name = words.split_whitespace().collect::<Vec<_>>().join("-");
    let name = if name.is_empty() { plain.to_string() } else { name };
    let root = gone.root();
    std::fs::create_dir_all(root.join(within))?;
    for n in 1.. {
        let name = if n == 1 { name.clone() } else { format!("{name}-{n}") };
        // Nothing is looked for in a folder of the first kind, and Windows makes none of the second.
        if is_skipped(&name) || canvas_engine::os::name_problem(&name).is_some() {
            continue;
        }
        let path = if within.is_empty() { name } else { format!("{within}/{name}") };
        // The page of one that was deleted may still be open, and it can come back to its place.
        if gone.has(&path) {
            continue;
        }
        match std::fs::create_dir(root.join(&path)) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            made => return made.map(|()| path),
        }
    }
    unreachable!("some number is free")
}

/// A title as it is kept: on one line, and not without end.
pub(crate) fn plain_title(title: &str) -> Result<String, ToolError> {
    let title: String = title.split_whitespace().collect::<Vec<_>>().join(" ");
    let title: String = title.chars().take(TITLE).collect();
    if title.is_empty() { err("Give it a title first.") } else { Ok(title) }
}

impl DesignModule {
    pub(crate) async fn all_files(&self, engine: &Arc<Engine>) -> Result<Vec<Value>, ToolError> {
        // What was changed a moment ago counts too. One that cannot be saved is listed as saved.
        for key in engine.docs.keys() {
            let _ = engine.docs.flush(&key).await;
        }
        let (root, kits) = (self.root.clone(), self.kits.clone());
        let asked: Vec<_> = self.repairs(None).await?.into_iter().map(|(r, _)| r.path).collect();
        blocking(move || all(&root, &asked, |kit| kits.look(kit))).await
    }

    /// Make a design or a board from its title alone, and say where it is.
    pub(crate) async fn begin(&self, title: &str, board: bool) -> Result<String, ToolError> {
        let title = plain_title(title)?;
        let kit = self.kit_for_new(None).await?;
        let (root, gone) = (self.root.clone(), self.store.gone.clone());
        blocking(move || {
            let (within, plain, file) =
                if board { ("boards", "board", FILE) } else { ("designs", "design", MANIFEST) };
            if !inside(&root, &root.join(within)) {
                return err(format!(
                    "Nothing was made: the folder {within} leads outside the project."
                ));
            }
            // Nothing in there would be found again.
            let folder = root.join(within);
            if folder.is_symlink() || folder.join(MANIFEST).is_file() {
                let is = if folder.is_symlink() { "a link" } else { "a design itself" };
                return err(format!(
                    "Nothing was made: new ones go in the folder {within}, which is {is} here. Ask the AI to make it in another folder."
                ));
            }
            let bytes = if board {
                let mut new = Board::new(&title);
                new.head.kit = kit;
                new.to_file()
            } else {
                Manifest { kit, ..Manifest::new(&title) }.to_file()
            };
            let failed = |e| {
                ToolError::new(format!("Nothing was made: the folder could not be written ({e})."))
            };
            let path = folder_for(&gone, within, &title, plain).map_err(failed)?;
            create(&root.join(&path).join(file), &bytes).map_err(|e| {
                // Only an empty folder goes.
                let _ = std::fs::remove_dir(root.join(&path));
                failed(e)
            })?;
            Ok(path)
        })
        .await?
    }

    /// The picture of a design is its first screen that can be drawn, and that of a board is all of it.
    pub(crate) async fn cover(&self, path: &str, dark: bool) -> Result<Vec<u8>, ToolError> {
        let path = design_path(path)?;
        if let (_, Some(png)) = self.kept_cover(&path, dark).await? {
            return Ok(png);
        }
        let _turn = self.covers.turn.acquire().await.map_err(|e| ToolError::new(e.to_string()))?;
        // Another page may have asked for it too. What changes from here on is another picture.
        let (cover, kept) = self.kept_cover(&path, dark).await?;
        if let Some(png) = kept {
            return Ok(png);
        }
        let png = self.draw_cover(&path, dark).await?;
        let covers = self.covers.clone();
        blocking(move || {
            if let Some(cover) = cover {
                covers.keep(&path, dark, &cover, &png);
            }
            png
        })
        .await
    }

    /// The last picture that was drawn, to show while the one of now is made.
    pub(crate) async fn last_cover(
        &self,
        path: &str,
        dark: bool,
    ) -> Result<Option<Vec<u8>>, ToolError> {
        let (path, covers) = (design_path(path)?, self.covers.clone());
        blocking(move || covers.last(&path, dark)).await
    }

    /// Which picture it has now, and that picture when it was drawn a short while ago. Nothing when it cannot be read.
    async fn kept_cover(
        &self,
        path: &str,
        dark: bool,
    ) -> Result<(Option<String>, Option<Vec<u8>>), ToolError> {
        let (root, kits, covers) = (self.root.clone(), self.kits.clone(), self.covers.clone());
        let path = path.to_string();
        blocking(move || {
            let folder = root.join(&path);
            if !inside(&root, &folder) {
                return (None, None);
            }
            let is_design = folder.join(MANIFEST).is_file();
            let file = folder.join(if is_design { MANIFEST } else { FILE });
            let (_, files) = changed(&folder);
            let Ok(about) = about(&root, &file, is_design) else { return (None, None) };
            let now = cover(files, &kits.look(&about.kit));
            let kept = covers.fresh(&path, dark, &now);
            (Some(now), kept)
        })
        .await
    }

    async fn draw_cover(&self, path: &str, dark: bool) -> Result<Vec<u8>, ToolError> {
        let path = path.to_string();
        let (root, at) = (self.root.clone(), path.clone());
        if boards::is_one(&root, &path) {
            let (board, side) = blocking(move || {
                let board = read_board(&root, &at)?;
                // All of a board that is higher than its card is smaller there.
                let side = board_draw::draw(&board, None, dark).map_or(COVER.0, |drawn| {
                    let (across, high) = (drawn.area.width, drawn.area.height);
                    (across.max(high) * COVER.1 / high).min(COVER.0)
                });
                Ok::<_, ToolError>((board, side))
            })
            .await??;
            let png = self.board_cover(&path, board, dark, side, Default::default()).await?;
            return framed(png, true).await;
        }
        let design = Arc::new(blocking(move || read_folder(&root, &at)).await??);
        let mut artboards: Vec<_> = design.manifest.artboards.iter().collect();
        artboards.sort_by_key(|a| !matches!(a.kind, ArtboardKind::Screen | ArtboardKind::Visual));
        let mut why = ToolError::new("There is nothing in this design yet.");
        let start = Instant::now();
        for artboard in artboards.into_iter().take(TRIED) {
            // Others wait behind this one.
            if start.elapsed() > BRIEF {
                break;
            }
            let (across, down) = (COVER.0 / artboard.width, COVER.1 / artboard.height);
            let long = artboard.width > PAGE && across <= down * LONG;
            let fits = if long { across } else { across.min(down) };
            let how = How {
                dark: false,
                whole: false,
                scale: fits.min(2.0),
                parts: false,
                svg: false,
                only: Only::All,
            };
            match self.picture(&path, &design, artboard, how).await {
                Ok((picture, _)) => return framed(picture.png.clone(), false).await,
                Err(e) => why = e,
            }
        }
        Err(why)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_is_named_after_the_title_and_never_taken_twice() {
        let root = tempfile::tempdir().unwrap();
        let gone = Gone::new(root.path(), &root.path().join(".state"));
        let folder = |title| folder_for(&gone, "designs", title, "design").unwrap();
        assert_eq!(folder("Q3 review: what's next?"), "designs/q3-review-what-s-next");
        assert_eq!(folder("Überblick 設計"), "designs/überblick-設計");
        assert_eq!(folder(" ../ "), "designs/design");
        assert_eq!(folder("Design"), "designs/design-2");
        assert_eq!(folder("Design"), "designs/design-3");
        // Build output is never looked through for designs.
        assert_eq!(folder("Build"), "designs/build-2");
        design_path(&folder(&"設".repeat(500))).unwrap();
    }
}
