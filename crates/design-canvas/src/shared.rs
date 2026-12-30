//! What the page of every file in the project asks of designs and boards.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use canvas_engine::{
    About, Can, Engine, Files, Passage, Place, ToolError, Use, Waiting, async_trait,
};
use design_model::{Anchor, Item, ItemSuggestion, Status, Suggestion, Thread};

use crate::boards::{self, BoardModule, FILE, read_board};
use crate::code;
use crate::files::{OF_A_BOARD, OF_A_DESIGN};
use crate::home;
use crate::module::{DesignModule, holds_design};
use crate::store::{MANIFEST, read_beside, read_folder, read_threads};
use crate::words::{said, tidy};

/// The words on each artboard of a design, and its notes. A design or a board that cannot be read says so
/// on its card, and has nothing to find.
fn on_a_design(root: &Path, path: &str) -> Vec<Passage> {
    let Ok(design) = read_folder(root, path) else { return Vec::new() };
    let mut out = Vec::new();
    for artboard in design.manifest.artboards {
        let source = design.sources.get(&artboard.id).map(String::as_str).unwrap_or_default();
        let mut texts = vec![artboard.name.clone()];
        texts.extend(code::read(&artboard.id, source).iter().flat_map(said));
        let place = Place { at: artboard.id, words: artboard.name };
        out.push(Passage { place, text: tidy(texts).join("\n") });
    }
    let notes = design.manifest.notes.into_iter();
    out.extend(notes.map(|note| Passage {
        place: Place { at: note.id, words: "note".into() },
        text: note.text,
    }));
    out.extend(design.manifest.references.into_iter().map(|reference| Passage {
        place: Place { at: reference.id, words: "reference".into() },
        text: reference.name,
    }));
    out
}

/// The words of each item on a board and who has it, with the section it is in.
fn on_a_board(root: &Path, path: &str) -> Vec<Passage> {
    let Ok(board) = read_board(root, path) else { return Vec::new() };
    let sections = board.sections();
    let passage = |item: &Item| {
        let shown = [Some(&item.text), item.alt.as_ref(), item.owner.as_ref()];
        let text = tidy(shown.into_iter().flatten().cloned().collect()).join("\n");
        let section = sections.get(item.id.as_str()).and_then(|id| board.items.get(*id));
        let section = section.map(|section| section.text.trim()).filter(|title| !title.is_empty());
        let words = match section {
            Some(title) => format!("{} in {title}", item.kind.name()),
            None => item.kind.name().to_string(),
        };
        let place = Place { at: item.id.clone(), words };
        (!text.is_empty()).then_some(Passage { place, text })
    };
    board.items.values().filter_map(passage).collect()
}

/// A number as the page writes it: "1,002".
fn grouped(n: usize) -> String {
    let digits = n.to_string();
    let parts: Vec<_> = digits.as_bytes().rchunks(3).rev().map(String::from_utf8_lossy).collect();
    parts.join(",")
}

/// Whether a thread is on something of a board.
fn on_items(anchor: &Anchor) -> bool {
    anchor.artboard.is_none() && (!anchor.elements.is_empty() || anchor.area.is_some())
}

impl DesignModule {
    fn about_one(&self, path: &str, is_design: bool) -> About {
        let file = self.root.join(path).join(if is_design { MANIFEST } else { FILE });
        let (one, many) = if is_design { ("artboard", "artboards") } else { ("item", "items") };
        match home::about(&self.root, &file, is_design) {
            Ok(home::About { title, size, .. }) => About {
                title,
                size: Some(format!("{} {}", grouped(size), if size == 1 { one } else { many })),
                cover: size > 0,
                // A board is drawn on the canvas, which is dark in a dark window.
                dark_cover: !is_design,
                waiting: self.waiting(path, is_design),
                ..About::default()
            },
            Err(broken) => {
                let what = if is_design { "design" } else { "board" };
                let ask = broken
                    .repair
                    .then(|| format!("Please repair the {what} `{path}` so that it opens again."));
                About { problem: Some(broken.why), ask, ..About::default() }
            }
        }
    }

    /// What Claude left for the person: suggestions, and open threads in which it had the last word.
    fn waiting(&self, path: &str, is_design: bool) -> Waiting {
        let root = &self.root;
        // A folder can hold a board beside its design, and only the design opens then. Its threads name an
        // artboard or no element, and those on items stay out.
        let both = is_design && root.join(path).join(FILE).is_file();
        let answered = |thread: &&Thread| {
            thread.status == Status::Open
                && thread.last_here().is_some_and(|last| last.author.is_claude())
                && !(both && on_items(&thread.anchor))
        };
        let suggested = if is_design {
            let found = read_beside::<Suggestion>(root, path).0;
            found.values().filter(|s| s.author.is_claude()).count()
        } else {
            let found = read_beside::<ItemSuggestion>(root, path).0;
            found.values().filter(|s| s.author.is_claude()).count()
        };
        let answers = read_threads(root, path).0.values().filter(answered).count();
        Waiting { suggestions: suggested as u32, answers: answers as u32 }
    }

    fn parts_of(&self, path: &str, parts: &[&str]) -> Option<Vec<PathBuf>> {
        Some(parts.iter().map(|part| self.root.join(path).join(part)).collect())
    }
}

#[async_trait]
impl Files for DesignModule {
    fn can(&self) -> Can {
        Can { show: true, ..Can::ALL }
    }

    fn about(&self, _engine: &Engine, path: &str) -> Option<About> {
        holds_design(&self.root, path).then(|| self.about_one(path, true))
    }

    fn passages(&self, _engine: &Engine, path: &str) -> Option<Vec<Passage>> {
        Some(on_a_design(&self.root, path))
    }

    async fn begin(&self, _engine: &Arc<Engine>, title: &str) -> Result<String, ToolError> {
        self.begin(title, false).await
    }

    async fn rename(&self, engine: &Arc<Engine>, path: &str, title: &str) -> Result<(), ToolError> {
        self.rename_file(engine, path, title).await
    }

    async fn copy(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        _title: &str,
    ) -> Result<String, ToolError> {
        // The title that is given can be taken: ours has a number then.
        Ok(self.duplicate_file(engine, path).await?.0)
    }

    fn parts(&self, _engine: &Engine, path: &str) -> Option<Vec<PathBuf>> {
        self.parts_of(path, &OF_A_DESIGN)
    }

    /// Its pictures and references are copies in its own folder, and nothing in it names another file.
    fn uses(&self, _engine: &Engine, path: &str) -> Option<Vec<Use>> {
        self.about_one(path, true).problem.is_none().then(Vec::new)
    }

    async fn cover(
        &self,
        _engine: &Arc<Engine>,
        path: &str,
        dark: bool,
    ) -> Result<Option<Vec<u8>>, ToolError> {
        self.cover(path, dark).await.map(Some)
    }
}

#[async_trait]
impl Files for BoardModule {
    fn can(&self) -> Can {
        Can::ALL
    }

    fn about(&self, _engine: &Engine, path: &str) -> Option<About> {
        boards::is_one(&self.0.root, path).then(|| self.0.about_one(path, false))
    }

    fn passages(&self, _engine: &Engine, path: &str) -> Option<Vec<Passage>> {
        Some(on_a_board(&self.0.root, path))
    }

    async fn begin(&self, _engine: &Arc<Engine>, title: &str) -> Result<String, ToolError> {
        self.0.begin(title, true).await
    }

    async fn rename(&self, engine: &Arc<Engine>, path: &str, title: &str) -> Result<(), ToolError> {
        self.0.rename_file(engine, path, title).await
    }

    async fn copy(
        &self,
        engine: &Arc<Engine>,
        path: &str,
        _title: &str,
    ) -> Result<String, ToolError> {
        Ok(self.0.duplicate_file(engine, path).await?.0)
    }

    fn parts(&self, _engine: &Engine, path: &str) -> Option<Vec<PathBuf>> {
        self.0.parts_of(path, &OF_A_BOARD)
    }

    /// Its pictures and references are copies in its own folder, and nothing in it names another file.
    fn uses(&self, _engine: &Engine, path: &str) -> Option<Vec<Use>> {
        self.0.about_one(path, false).problem.is_none().then(Vec::new)
    }

    async fn cover(
        &self,
        _engine: &Arc<Engine>,
        path: &str,
        dark: bool,
    ) -> Result<Option<Vec<u8>>, ToolError> {
        self.0.cover(path, dark).await.map(Some)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found<'a>(all: &'a [Passage], at: &str) -> (&'a str, &'a str) {
        let one = all.iter().find(|p| p.place.at == at);
        let one = one.unwrap_or_else(|| panic!("nothing at {at}"));
        (&one.place.words, &one.text)
    }

    #[test]
    fn a_large_number_is_written_as_the_page_writes_it() {
        assert_eq!([0, 999, 1002, 1_234_567].map(grouped), ["0", "999", "1,002", "1,234,567"]);
    }

    #[test]
    fn words_that_a_design_keeps_in_its_code_are_found() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("team");
        std::fs::create_dir_all(folder.join("artboards")).unwrap();
        let manifest = r#"{"version":1,"title":"Team","artboards":[
            {"id":"list","name":"List","x":0,"y":0,"width":640,"height":480}]}"#;
        std::fs::write(folder.join(MANIFEST), manifest).unwrap();
        let source = r#"const PEOPLE = [{ who: 'Priya Raman' }];
export default function List() {
  return <main>{PEOPLE.map((p) => <p key={p.who}>{p.who}</p>)}<Button label="Approve all" /></main>;
}
"#;
        std::fs::write(folder.join("artboards/list.tsx"), source).unwrap();
        let all = on_a_design(dir.path(), "team");
        assert_eq!(found(&all, "list"), ("List", "List\nPriya Raman\nApprove all"));
    }

    #[test]
    fn a_design_and_a_board_say_what_is_on_them_and_where() {
        let examples =
            Path::new(&std::env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../../examples");
        let all = on_a_design(&examples, "approvals");
        let (words, text) = found(&all, "inbox-empty");
        assert_eq!(words, "Inbox, empty");
        assert!(text.contains("New requests show up here as they come in."), "{text}");
        let all = on_a_board(&examples, "onboarding");
        assert_eq!(found(&all, "invite"), ("shape in First week", "Send the invitation"));
        assert_eq!(found(&all, "plan"), ("section", "First week"));
        assert!(found(&all, "setup").1.ends_with("\nDana"), "who has it is found too");
        assert!(all.iter().all(|p| p.place.at != "agree"), "a sticker has no words");
        assert_eq!(on_a_design(&examples, "nothing-here"), []);
    }
}
