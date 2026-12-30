//! The versions of a board, which are git's as those of a design are: what each commit changed on it,
//! a picture of the board as it was, and what the page needs to bring it back.

use std::collections::HashMap;
use std::path::Path;

use canvas_engine::ToolError;
use canvas_engine::docs::LiveDoc;
use design_model::{Board, Item};
use serde::Serialize;
use serde_json::{Value, json};

use super::store::FILE;
use crate::explorations::bring_files;
use crate::history::{Assets, MOST, NOT_HERE, Repo};
use crate::module::DesignModule;
use crate::store::asset;
use crate::tools::blocking;

/// The sides that a picture of a version may have at most: beside its name, and to look at closely.
const SIDES: (f64, f64) = (160.0, 1600.0);

/// How many items are new, other than they were, and gone, and what else is other.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub(crate) struct Counts {
    added: usize,
    changed: usize,
    removed: usize,
    renamed: bool,
    /// Whether it is drawn with another kit.
    kit: bool,
}

impl Counts {
    /// What is different from each of `olds`. A merge has several, and did only what none of them had.
    fn between(olds: &[Option<&Board>], new: &Board) -> Self {
        let item = |id: &str| -> Vec<Option<&Item>> {
            olds.iter().map(|old| old.and_then(|old| old.items.get(id))).collect()
        };
        let (mut added, mut changed) = (0, 0);
        for (id, now) in &new.items {
            if item(id).contains(&Some(now)) {
                continue;
            }
            *if item(id).iter().any(|was| was.is_some()) { &mut changed } else { &mut added } += 1;
        }
        let gone =
            |id: &&String| !new.items.contains_key(*id) && item(id).iter().all(|was| was.is_some());
        let first = olds.first().copied().flatten();
        let other = |is: fn(&Board) -> &str| {
            first.is_some() && olds.iter().flatten().all(|old| is(old) != is(new))
        };
        Self {
            added,
            changed,
            removed: first.map_or(0, |old| old.items.keys().filter(gone).count()),
            renamed: other(|board| &board.head.title),
            kit: other(|board| &board.head.kit),
        }
    }
}

/// One commit that changed a board.
#[derive(Debug, Serialize)]
pub(crate) struct Version {
    id: String,
    subject: String,
    author: String,
    date: String,
    /// Null when what it did cannot be told.
    counts: Option<Counts>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    oldest_here: bool,
    /// Why the board cannot be read as it was then.
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub(crate) struct History {
    /// The newest first.
    versions: Vec<Version>,
    more: bool,
    shallow: bool,
    /// What is different on the board from the newest commit, or null when that cannot be told.
    now: Option<Counts>,
    /// Why there is no history, as a sentence for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

fn read(bytes: &[u8]) -> Result<Board, String> {
    Board::read(bytes).map_err(|e| format!("`{FILE}` {e}"))
}

async fn history(root: &Path, path: &str, now: &Board, limit: usize) -> Result<History, String> {
    let repo = match Repo::open(root, FILE).await {
        Ok(repo) => repo,
        Err(why) => return Ok(History { problem: Some(why), ..History::default() }),
    };
    let mut commits = repo.commits(path, limit + 1).await?;
    let more = commits.len() > limit;
    commits.truncate(limit);

    let folder = format!("{}{path}", repo.prefix);
    let newest = format!("HEAD:{folder}/{FILE}");
    let mut asked = vec![newest.clone()];
    for commit in &commits {
        let name = format!("{}/{FILE}", commit.folder);
        asked.push(format!("{}:{name}", commit.id));
        let file = commit.files.iter().find(|f| f.name == name);
        asked.extend(file.iter().flat_map(|f| f.before.iter().flatten().cloned()));
    }
    asked.sort();
    asked.dedup();
    let found = repo.contents(&asked).await?;
    let boards: HashMap<String, Result<Board, String>> =
        asked.into_iter().zip(found).filter_map(|(name, b)| Some((name, read(&b?)))).collect();

    let versions = commits.into_iter().map(|commit| {
        let name = format!("{}/{FILE}", commit.folder);
        let then = boards.get(&format!("{}:{name}", commit.id));
        let file = commit.files.iter().find(|f| f.name == name);
        let oldest_here = repo.edge.contains(&commit.id);
        let olds = file.map(|file| {
            let old = |before: &Option<String>| match before {
                None => Some(None),
                Some(name) => boards.get(name)?.as_ref().ok().map(Some),
            };
            file.before.iter().map(old).collect::<Option<Vec<_>>>()
        });
        let counts = match (then, olds) {
            _ if oldest_here => None,
            // One that only moved it.
            (Some(Ok(_)), None) => Some(Counts::default()),
            (Some(Ok(then)), Some(olds)) => olds.map(|olds| Counts::between(&olds, then)),
            _ => None,
        };
        let problem = match then {
            Some(then) => then.as_ref().err().cloned(),
            None if file.is_some_and(|f| f.after.is_none()) => {
                Some("It took the board away.".into())
            }
            None => Some(NOT_HERE.into()),
        };
        let (id, subject, author, date) = (commit.id, commit.subject, commit.author, commit.date);
        Version { id, subject, author, date, counts, oldest_here, problem }
    });
    let versions: Vec<_> = versions.collect();
    let now = match boards.get(&newest) {
        Some(Ok(newest)) => Some(Counts::between(&[Some(newest)], now)),
        Some(Err(_)) => None,
        None if repo.has("HEAD", &folder).await => None,
        None => Some(Counts::between(&[None], now)),
    };
    Ok(History { versions, more, shallow: !repo.edge.is_empty(), now, problem: None })
}

impl DesignModule {
    pub(crate) async fn board_history(
        &self,
        path: &str,
        live: &LiveDoc,
        limit: usize,
    ) -> Result<History, ToolError> {
        let now = self.board(live)?.board;
        history(&self.root, path, &now, limit.clamp(1, MOST))
            .await
            .map_err(|why| ToolError::new(format!("The history could not be read: {why}")))
    }

    /// A board as it was in a commit.
    async fn board_then(&self, path: &str, id: &str) -> Result<Board, ToolError> {
        let (repo, folder) = self.version_at(FILE, path, id).await?;
        let cannot = |why: String| ToolError::new(format!("That version cannot be read: {why}"));
        let found = repo.contents(&[format!("{id}:{folder}/{FILE}")]).await.map_err(cannot)?;
        let bytes = found.into_iter().flatten().next().ok_or_else(|| cannot(NOT_HERE.into()))?;
        read(&bytes).map_err(cannot)
    }

    /// The files that a board showed in a commit.
    async fn files_then(&self, path: &str, id: &str, board: &Board) -> Result<Assets, ToolError> {
        let shown = String::from_utf8_lossy(&board.to_file()).into_owned();
        self.version_assets(FILE, path, id, &[&shown]).await
    }

    /// A picture of a board as it was in a commit, or as it is now without one. Nothing when nothing is
    /// on it.
    pub(crate) async fn board_version_picture(
        &self,
        path: &str,
        live: &LiveDoc,
        id: Option<&str>,
        dark: bool,
        large: bool,
    ) -> Result<Option<Vec<u8>>, ToolError> {
        let (board, files) = match id {
            None => (self.board(live)?.board, Default::default()),
            Some(id) => {
                let board = self.board_then(path, id).await?;
                let files = self.files_then(path, id, &board).await?.files;
                (board, files)
            }
        };
        if board.items.is_empty() {
            return Ok(None);
        }
        let _turn = self.covers.turn.acquire().await.map_err(|e| ToolError::new(e.to_string()))?;
        let side = if large { SIDES.1 } else { SIDES.0 };
        self.board_cover(path, board, dark, side, files).await.map(Some)
    }

    /// The items of a board as it was in a commit, once the pictures they show are back in its folder.
    /// The page puts them on the board, so that the person can undo it.
    pub(crate) async fn bring_board_back(&self, path: &str, id: &str) -> Result<Value, ToolError> {
        let board = self.board_then(path, id).await?;
        let Assets { files, changed: elsewhere, mut missing } =
            self.files_then(path, id, &board).await?;
        // One that was never saved in a commit.
        for src in board.items.values().filter_map(|item| item.src.as_ref()) {
            let here =
                files.contains_key(src) || asset(&self.root, &self.root.join(path), src).is_some();
            if !here && !missing.contains(src) {
                missing.push(src.clone());
            }
        }
        let (root, at) = (self.root.clone(), path.to_string());
        let mut changed = blocking(move || {
            let names = files.keys().cloned().collect();
            bring_files(&root, &at, names, |name| Ok(files[name].clone()))
        })
        .await??;
        changed.extend(elsewhere);
        let items: Vec<_> = board.items.values().collect();
        let head = &board.head;
        Ok(
            json!({ "title": head.title, "kit": head.kit, "items": items, "files_changed": changed, "files_missing": missing }),
        )
    }
}
