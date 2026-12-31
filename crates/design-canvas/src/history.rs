//! The history of a design, which is git's: the commits that changed it, the artboards each one
//! touched, and the design as it was in any of them. It only ever reads. No command here changes the
//! repository, its index or the files, and none runs a program that the repository's settings name.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use canvas_engine::docs::LiveDoc;
use canvas_engine::tools::arg_opt_str;
use canvas_engine::{ToolError, ToolSpec};
use design_model::{Manifest, Side, artboard_file, is_asset, is_plain_id};
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::explorations::{assets_of, names_in, used};
use crate::live::Design;
use crate::module::DesignModule;
use crate::store::{MANIFEST, asset};
use crate::text::version;
use crate::tools::{err, no_artboard, path_schema};

/// How long git may take over one question, in a large repository on a slow disk.
const LIMIT: Duration = Duration::from_secs(30);

/// The most versions that are listed at once, and how many Claude is given when it does not say.
pub(crate) const MOST: usize = 1000;
const FOR_CLAUDE: usize = 20;

/// How many times the folder of a design is followed to the name it had before.
const NAMES: usize = 20;

pub fn specs() -> Vec<ToolSpec> {
    vec![ToolSpec::new(
        "read_history",
        "The commits that changed a design, newest first, with the artboards each one touched. With `artboard`, only those that touched it. With `version`, the design as it was in that commit, and with both, the artboard's code as it was. It only reads git and never changes the repository.",
        json!({
            "type": "object",
            "properties": {
                "path": path_schema(),
                "artboard": { "type": "string", "description": "The artboard's id." },
                "version": { "type": "string", "description": "The id of a version, from this tool." },
                "limit": { "type": "integer", "minimum": 1, "maximum": MOST, "description": "How many versions to list. 20 when missing." }
            },
            "required": ["path"]
        }),
    )
    .read_only()]
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Change {
    Added,
    Changed,
    Removed,
}

/// An artboard that looks different than before.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub(crate) struct Touched {
    id: String,
    name: String,
    change: Change,
}

/// One commit that changed a design.
#[derive(Debug, Serialize)]
pub(crate) struct Version {
    /// The commit's full hash.
    id: String,
    subject: String,
    author: String,
    date: String,
    artboards: Vec<Touched>,
    /// Whether this copy of the repository begins here, so what it touched cannot be told.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    oldest_here: bool,
    /// Whether it may have touched artboards that are not listed.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    unsure: bool,
    /// Why the design cannot be read as it was then.
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub(crate) struct History {
    /// The newest first.
    versions: Vec<Version>,
    /// Whether there are older ones than those listed.
    more: bool,
    /// Whether this copy of the repository has only its newest commits.
    shallow: bool,
    /// What is different on the canvas from the newest commit.
    now: Vec<Touched>,
    /// Whether that cannot be told, because the newest commit cannot be read.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    unknown: bool,
    /// What the files are that each artboard shows now, to tell whether a version has the same.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    files: BTreeMap<String, String>,
    /// Why there is no history, as a sentence for the person.
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

/// A file that a commit changed: what git calls its content before, in each parent, and after.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct File {
    /// From the top of the repository.
    pub(crate) name: String,
    /// What it was called before, when it moved.
    pub(crate) from: Option<String>,
    pub(crate) before: Vec<Option<String>>,
    pub(crate) after: Option<String>,
}

#[derive(Debug)]
pub(crate) struct Commit {
    pub(crate) id: String,
    pub(crate) author: String,
    pub(crate) date: String,
    pub(crate) subject: String,
    pub(crate) files: Vec<File>,
    /// The folder of the design in this commit, from the top of the repository.
    pub(crate) folder: String,
}

/// Read what `git log --raw -z` says in the format [`FORMAT`].
fn read_log(out: &[u8], folder: &str) -> Vec<Commit> {
    let text = String::from_utf8_lossy(out);
    let mut parts = text.split('\0').map(|part| part.trim_start_matches('\n'));
    let mut commits: Vec<Commit> = Vec::new();
    while let Some(part) = parts.next() {
        let mut next = || parts.next().unwrap_or_default().to_string();
        if let Some(id) = part.strip_prefix('\u{1}') {
            commits.push(Commit {
                id: id.into(),
                author: next(),
                date: next(),
                subject: next(),
                files: Vec::new(),
                folder: folder.into(),
            });
        } else if part.starts_with(':')
            && let Some(commit) = commits.last_mut()
        {
            // One colon, and one content before, for each parent.
            let parents = part.bytes().take_while(|b| *b == b':').count();
            let fields: Vec<&str> = part.trim_start_matches(':').split(' ').collect();
            let known = |hash: &&str| hash.bytes().any(|b| b != b'0').then(|| hash.to_string());
            let before = fields.iter().skip(parents + 1).take(parents).map(known).collect();
            let moved = fields.last().is_some_and(|status| status.starts_with(['R', 'C']));
            let after = fields.get(2 * parents + 1).and_then(known);
            let from = moved.then(&mut next);
            commit.files.push(File { name: next(), from, before, after });
        }
    }
    commits
}

const FORMAT: &str = "--format=%x01%H%x00%an%x00%aI%x00%s";

/// How every log is asked for: as data, whatever the person's own settings make of a log.
const LOG: [&str; 10] = [
    "log",
    "-z",
    "--raw",
    "--no-abbrev",
    "--no-relative",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--no-show-signature",
    FORMAT,
];

/// The repository a project is in, asked about designs or about boards.
pub(crate) struct Repo {
    root: PathBuf,
    /// The main file of what is asked about: of a design, or of a board.
    main: &'static str,
    /// The project's folder from the top of the repository, empty or with a slash at its end.
    pub(crate) prefix: String,
    /// The commits at which a copy with only the newest ones begins, or none in a whole one.
    pub(crate) edge: BTreeSet<String>,
    /// What to read files from, when some were left out as the repository was copied. They stay out.
    view: Option<View>,
}

pub(crate) const NOT_HERE: &str = "Its files are not in this copy of the project.";

/// The objects of a repository that some were left out of, as a repository of its own in a folder of
/// the system. git gives up at the first object that a copy like that lacks, and here it only says
/// that it is missing.
struct View {
    folder: tempfile::TempDir,
    objects: PathBuf,
}

impl View {
    async fn of(root: &Path) -> Result<Self, String> {
        let args = ["rev-parse", "--show-object-format", "--git-path", "objects"];
        let out = git(root, &args, None).await?;
        let out = String::from_utf8_lossy(&out);
        let (format, objects) = out.trim_end().split_once('\n').unwrap_or_default();
        let objects = std::path::absolute(root.join(objects));
        let make = || {
            let folder = tempfile::tempdir()?;
            for name in ["refs", "objects"] {
                std::fs::create_dir(folder.path().join(name))?;
            }
            std::fs::write(folder.path().join("HEAD"), "ref: refs/heads/none\n")?;
            if format != "sha1" {
                let config = format!(
                    "[core]\nrepositoryformatversion = 1\n[extensions]\nobjectformat = {format}\n"
                );
                std::fs::write(folder.path().join("config"), config)?;
            }
            Ok(Self { folder, objects: objects? })
        };
        make().map_err(|e: std::io::Error| format!("a folder for git could not be made: {e}"))
    }
}

async fn git(root: &Path, args: &[&str], input: Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    git_in(root, None, args, input).await
}

async fn git_in(
    root: &Path,
    view: Option<&View>,
    args: &[&str],
    input: Option<Vec<u8>>,
) -> Result<Vec<u8>, String> {
    let mut command = Command::from(crate::git());
    command
        .args([
            "--no-pager",
            "--literal-pathspecs",
            "-c",
            "log.follow=false",
            "-c",
            "log.showRoot=true",
            "-c",
            "protocol.allow=never",
        ])
        .args(args)
        .current_dir(root)
        // Read what is here, take no locks, and fetch nothing.
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(view) = view {
        command.env("GIT_DIR", view.folder.path()).env("GIT_OBJECT_DIRECTORY", &view.objects);
    }
    let mut child = command.spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "git is not installed here.".to_string(),
        _ => format!("git could not be started: {e}"),
    })?;
    let stdin = child.stdin.take();
    let ask = async move {
        if let (Some(mut stdin), Some(input)) = (stdin, input) {
            // When git stops early, its answer says why.
            let _ = stdin.write_all(&input).await;
        }
    };
    let answer = async { tokio::join!(ask, child.wait_with_output()).1 };
    let out = tokio::time::timeout(LIMIT, answer)
        .await
        .map_err(|_| "git took too long to answer.".to_string())?
        .map_err(|e| format!("git did not answer: {e}"))?;
    match out.status.success() {
        true => Ok(out.stdout),
        false => Err(String::from_utf8_lossy(&out.stderr).trim().to_string()),
    }
}

impl Repo {
    /// The repository of the project in `root`, or why its history cannot be read.
    pub(crate) async fn open(root: &Path, main: &'static str) -> Result<Self, String> {
        let args = ["rev-parse", "--is-shallow-repository", "--show-prefix"];
        let out = git(root, &args, None).await.map_err(|why| {
            if why.contains("dubious ownership") {
                "This project belongs to another user, so git does not read it. Its answer says how to allow that: run `git status` in the project.".to_string()
            } else if why.contains("not a git repository") {
                "This project does not keep a history yet, so there are no versions. Ask the AI to put it in git.".to_string()
            } else {
                why
            }
        })?;
        let out = String::from_utf8_lossy(&out);
        let mut lines = out.lines();
        let shallow = lines.next() == Some("true");
        let prefix = lines.next().unwrap_or_default().to_string();
        let mut edge = BTreeSet::new();
        if shallow {
            let file = git(root, &["rev-parse", "--git-path", "shallow"], None).await?;
            let file = root.join(String::from_utf8_lossy(&file).trim());
            let list = tokio::fs::read_to_string(file).await.unwrap_or_default();
            edge.extend(list.lines().map(String::from));
        }
        let left_out = r"^(extensions\.partialclone|remote\..*\.promisor)$";
        let view = match git(root, &["config", "--get-regexp", left_out], None).await {
            Ok(_) => Some(View::of(root).await?),
            Err(_) => None,
        };
        Ok(Self { root: root.to_path_buf(), prefix, main, edge, view })
    }

    async fn git(&self, args: &[&str]) -> Result<Vec<u8>, String> {
        git(&self.root, args, None).await
    }

    /// Ask git about files that may not be here.
    async fn ask(&self, args: &[&str], input: Option<Vec<u8>>) -> Result<Vec<u8>, String> {
        git_in(&self.root, self.view.as_ref(), args, input).await
    }

    /// The content of each of `names`, which are hashes or `<commit>:<file>`, or none for one that
    /// is not there.
    pub(crate) async fn contents(&self, names: &[String]) -> Result<Vec<Option<Vec<u8>>>, String> {
        if names.is_empty() {
            return Ok(Vec::new());
        }
        // One question is one line.
        let asked = names.iter().map(|n| if n.contains('\n') { "" } else { n });
        let input: String = asked.flat_map(|name| [name, "\n"]).collect();
        let out = self.ask(&["cat-file", "--batch"], Some(input.into())).await?;
        let (mut rest, mut found) = (&out[..], Vec::new());
        while let Some(end) = rest.iter().position(|b| *b == b'\n') {
            let head = String::from_utf8_lossy(&rest[..end]).into_owned();
            rest = &rest[end + 1..];
            let mut fields = head.rsplit(' ');
            let size = fields.next().and_then(|size| size.parse::<usize>().ok());
            found.push(match (size, fields.next()) {
                (Some(size), Some(kind)) if rest.len() > size => {
                    let content = &rest[..size];
                    rest = &rest[size + 1..];
                    (kind == "blob").then(|| content.to_vec())
                }
                _ => None,
            });
        }
        match found.len() == names.len() {
            true => Ok(found),
            false => Err("git gave an answer that could not be read.".into()),
        }
    }

    /// Which of `names`, as in [`Self::contents`], are here.
    async fn here(&self, names: &[String]) -> Result<Vec<bool>, String> {
        let input: String = names.iter().flat_map(|name| [name, "\n"]).collect();
        let out = self.ask(&["cat-file", "--batch-check"], Some(input.into())).await?;
        let out = String::from_utf8_lossy(&out);
        Ok(out.lines().map(|line| !line.ends_with(" missing")).collect())
    }

    /// The commits up to `from` that changed the design in `folder`.
    async fn log(&self, from: &str, folder: &str, limit: usize) -> Result<Vec<Commit>, String> {
        let limit = format!("--max-count={limit}");
        // Paths are given from the project's own folder.
        let here = folder.strip_prefix(&self.prefix).unwrap_or(folder);
        let files = [self.main, "artboards", "assets"].map(|name| format!("{here}/{name}"));
        let mut args = LOG.to_vec();
        args.extend(["--no-renames", "--diff-merges=combined", &limit, from, "--"]);
        args.extend(files.iter().map(String::as_str));
        Ok(read_log(&self.git(&args).await?, folder))
    }

    /// The files that the design in `folder` had in `assets/`, by their names in the design. Links are
    /// left out.
    async fn assets(&self, folder: &str, id: &str) -> Result<BTreeMap<String, Kept>, String> {
        let within = format!("{folder}/assets/");
        let id = self.git(&["rev-parse", "--verify", id]).await?;
        let id = String::from_utf8_lossy(&id);
        let args = ["ls-tree", "-r", "-l", "-z", "--full-tree", id.trim(), "--", &within];
        let out = self.ask(&args, None).await?;
        let out = String::from_utf8_lossy(&out);
        let mut found: BTreeMap<String, Kept> = BTreeMap::new();
        // Small enough to be a note, or of a size that is not known here.
        let mut notes = Vec::new();
        for (about, name) in out.split('\0').filter_map(|entry| entry.split_once('\t')) {
            let Some(name) = name.strip_prefix(&format!("{folder}/")) else { continue };
            let [mode, _, hash, size] = about.split_whitespace().collect::<Vec<_>>()[..] else {
                continue;
            };
            if mode.starts_with("100") && is_asset(name) {
                found.insert(name.into(), Kept { hash: hash.into(), elsewhere: None });
                if size.parse::<u64>().is_ok_and(|size| size < 1024) {
                    notes.push((name.to_string(), hash.to_string()));
                }
            }
        }
        let asked: Vec<String> = notes.iter().map(|(_, hash)| hash.clone()).collect();
        for ((name, _), bytes) in notes.into_iter().zip(self.contents(&asked).await?) {
            let kept = found.get_mut(&name).expect("it is one of these");
            kept.elsewhere = bytes.as_deref().and_then(noted);
        }
        Ok(found)
    }

    /// What git would call the files of a design as they are on disk, for those that are there. One
    /// that differs from what is in `kept` only in how its lines end is called the same, since git may
    /// have changed that.
    async fn on_disk(
        &self,
        path: &str,
        names: &[String],
        kept: &BTreeMap<String, Kept>,
    ) -> Result<BTreeMap<String, String>, String> {
        let on_disk = self.root.join(path);
        let there: Vec<&String> = names
            .iter()
            .filter(|n| !n.contains('\n') && asset(&self.root, &on_disk, n).is_some())
            .collect();
        if there.is_empty() {
            return Ok(BTreeMap::new());
        }
        // git reads these from the top of the repository.
        let folder = format!("{}{path}", self.prefix);
        let input: String = there.iter().map(|name| format!("{folder}/{name}\n")).collect();
        let args = ["hash-object", "--no-filters", "--stdin-paths"];
        let out = self.on_input(&args, input.into()).await?;
        let mut found: BTreeMap<String, String> =
            there.into_iter().cloned().zip(out.lines().map(String::from)).collect();
        for (name, hash) in &mut found {
            let other = kept.get(name).filter(|k| k.elsewhere.is_none() && k.hash != *hash);
            let Some(Ok(bytes)) = other.map(|_| std::fs::read(on_disk.join(name))) else {
                continue;
            };
            if let Cow::Owned(bytes) = with_plain_lines(&bytes) {
                let args = ["hash-object", "--no-filters", "--stdin"];
                let as_kept = self.on_input(&args, bytes).await?;
                if other.is_some_and(|k| k.hash == as_kept.trim()) {
                    *hash = as_kept.trim().into();
                }
            }
        }
        Ok(found)
    }

    async fn on_input(&self, args: &[&str], input: Vec<u8>) -> Result<String, String> {
        let out = git(&self.root, args, Some(input)).await?;
        Ok(String::from_utf8_lossy(&out).into_owned())
    }

    /// The same commit with what it did to the design's files, when the design moved into its folder
    /// in it.
    async fn moved(&self, commit: &Commit) -> Option<(Commit, String)> {
        let manifest = format!("{}/{}", commit.folder, self.main);
        let new = commit.files.iter().find(|f| f.name == manifest)?;
        if new.before.iter().any(Option::is_some) || self.edge.contains(&commit.id) {
            return None;
        }
        // Files that are the same are found without reading any, some of which may not be here.
        let mut found = None;
        for renames in ["--find-renames", "--find-renames=100%"] {
            let mut args = LOG.to_vec();
            args.extend([renames, "--diff-merges=first-parent", "--max-count=1", &commit.id]);
            found = found.or(self.git(&args).await.ok());
        }
        let mut whole = read_log(&found?, &commit.folder).pop()?;
        whole.files.retain(|f| f.name.starts_with(&format!("{}/", commit.folder)));
        let from = whole.files.iter().find(|f| f.name == manifest)?.from.clone()?;
        let folder = from.strip_suffix(&format!("/{}", self.main))?.to_string();
        folder.starts_with(&self.prefix).then_some((whole, folder))
    }

    /// The commits that changed a design, the newest first, through the names its folder had.
    pub(crate) async fn commits(&self, path: &str, limit: usize) -> Result<Vec<Commit>, String> {
        let mut found: Vec<Commit> = Vec::new();
        let (mut from, mut folder) = ("HEAD".to_string(), format!("{}{path}", self.prefix));
        if self.git(&["rev-parse", "--verify", "--quiet", "HEAD"]).await.is_err() {
            return Ok(found);
        }
        for _ in 0..NAMES {
            let left = limit - found.len();
            let some = self.log(&from, &folder, left).await?;
            let all = some.len() < left;
            found.extend(some);
            let Some(last) = found.last_mut().filter(|_| all) else { break };
            let Some((whole, before)) = self.moved(last).await else { break };
            *last = whole;
            from = format!("{}^", last.id);
            folder = before;
        }
        Ok(found)
    }

    /// The folder of a design in a commit, from the top of the repository.
    async fn folder_in(&self, path: &str, id: &str) -> Result<Option<String>, String> {
        let mut folder = format!("{}{path}", self.prefix);
        if self.has(id, &folder).await {
            return Ok(Some(folder));
        }
        for commit in self.commits(path, MOST).await? {
            if commit.folder == folder {
                continue;
            }
            folder = commit.folder;
            if self.has(id, &folder).await {
                return Ok(Some(folder));
            }
        }
        Ok(None)
    }

    /// Whether a commit has a design in `folder`.
    pub(crate) async fn has(&self, id: &str, folder: &str) -> bool {
        let file = format!("{id}:{folder}/{}", self.main);
        self.git(&["rev-parse", "--verify", "--quiet", &file]).await.is_ok()
    }
}

/// The artboards that look different in `new` than in `old`, in canvas order. `code` are those whose
/// code changed. Where an artboard stands does not count.
fn touched(
    old: Option<&Manifest>,
    new: Option<&Manifest>,
    code: &BTreeSet<String>,
) -> Vec<Touched> {
    let looks = |design: &Manifest, id: &str| {
        let mut board = design.artboard(id)?.clone();
        (board.x, board.y) = (0.0, 0.0);
        // Where it leads is part of it: a new link shows in no code.
        let links: Vec<_> =
            design.flows.iter().filter(|f| f.from.artboard == id).cloned().collect();
        Some((board, design.tweaks.get(id).cloned().unwrap_or_default(), design.kit.clone(), links))
    };
    let boards = |design: Option<&Manifest>| {
        design.map(|d| d.artboards.clone()).unwrap_or_default().into_iter()
    };
    let there = |design: Option<&Manifest>, id: &str| design.and_then(|d| looks(d, id));
    let mut found: Vec<Touched> = Vec::new();
    for board in boards(new) {
        let change = match there(old, &board.id) {
            None => Change::Added,
            was if code.contains(&board.id) || was != there(new, &board.id) => Change::Changed,
            _ => continue,
        };
        found.push(Touched { id: board.id, name: board.name, change });
    }
    for board in boards(old).filter(|b| there(new, &b.id).is_none()) {
        found.push(Touched { id: board.id, name: board.name, change: Change::Removed });
    }
    found
}

/// Whether an id could be a commit's: its whole hash, and nothing git would read as anything else.
fn is_commit(id: &str) -> bool {
    matches!(id.len(), 40 | 64) && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// The versions of a design, and what is different in it `now`.
async fn history(root: &Path, path: &str, now: &Design, limit: usize) -> Result<History, String> {
    let repo = match Repo::open(root, MANIFEST).await {
        Ok(repo) => repo,
        Err(why) => return Ok(History { problem: Some(why), ..History::default() }),
    };
    let mut commits = repo.commits(path, limit + 1).await?;
    let more = commits.len() > limit;
    commits.truncate(limit);

    // Every canvas.json that is needed, asked for at once.
    let mut asked: Vec<String> = Vec::new();
    for commit in &commits {
        let manifest = format!("{}/{MANIFEST}", commit.folder);
        asked.push(format!("{}:{manifest}", commit.id));
        let file = commit.files.iter().find(|f| f.name == manifest);
        asked.extend(file.iter().flat_map(|f| f.before.iter().flatten().cloned()));
    }
    asked.sort();
    asked.dedup();
    let read = repo.contents(&asked).await?;
    let manifests: HashMap<String, Result<Manifest, String>> = asked
        .into_iter()
        .zip(read)
        .filter_map(|(name, bytes)| {
            Some((name, Manifest::read(&bytes?).map_err(|e| format!("`{MANIFEST}` {e}"))))
        })
        .collect();
    let manifest = |name: &str| manifests.get(name).and_then(|m| m.as_ref().ok());
    let marked = only_marked(&repo, &commits).await?;

    let mut versions = Vec::new();
    // The pictures that commits changed, for the code that may show them.
    let mut pictures: Vec<(usize, Vec<String>)> = Vec::new();
    for (at, commit) in commits.iter().enumerate() {
        let inside = format!("{}/", commit.folder);
        let (mut code, mut files) = (BTreeSet::new(), Vec::new());
        for file in &commit.files {
            let name = file.name.strip_prefix(&inside).unwrap_or_default();
            let id = name.strip_prefix("artboards/").and_then(|n| n.strip_suffix(".tsx"));
            match id {
                // One that only moved with its folder.
                _ if file.unchanged() => {}
                // One that only got ids for a comment or a link.
                Some(_) if marked.contains(&(at, file.name.as_str())) => {}
                Some(id) => drop(code.insert(id.to_string())),
                None if name.starts_with("assets/") => files.push(name.to_string()),
                None => {}
            }
        }
        let name = format!("{inside}{MANIFEST}");
        let key = format!("{}:{name}", commit.id);
        let new = manifest(&key);
        let file = commit.files.iter().find(|f| f.name == name);
        let removed = file.is_some_and(|f| f.after.is_none());
        let artboards = match file {
            // Its code says which changed, though not what they are called.
            _ if new.is_none() && !removed => {
                let changed = |id: &String| Touched {
                    id: id.clone(),
                    name: id.clone(),
                    change: Change::Changed,
                };
                code.iter().map(changed).collect()
            }
            None => touched(new, new, &code),
            // What a merge made is what no parent had.
            Some(file) => file
                .before
                .iter()
                .map(|before| match before {
                    None => touched(None, new, &code),
                    // One that cannot be read says nothing of what was there.
                    Some(before) => touched(manifest(before).or(new), new, &code),
                })
                .reduce(|a, b| {
                    a.into_iter().filter(|t| b.iter().any(|other| other.id == t.id)).collect()
                })
                .unwrap_or_default(),
        };
        let oldest_here = repo.edge.contains(&commit.id);
        if !files.is_empty() && new.is_some() && !oldest_here {
            pictures.push((at, files));
        }
        let problem = match manifests.get(&key) {
            Some(read) => read.as_ref().err().cloned(),
            None if removed => Some("It took the design away.".into()),
            None => Some(NOT_HERE.into()),
        };
        let Commit { id, subject, author, date, .. } = commit;
        versions.push(Version {
            id: id.clone(),
            subject: subject.clone(),
            author: author.clone(),
            date: date.clone(),
            artboards: if oldest_here { Vec::new() } else { artboards },
            oldest_here,
            unsure: oldest_here || (new.is_none() && !removed),
            problem,
        });
    }
    if repo.view.is_some() {
        say_which_lack_code(&repo, &commits, &mut versions, manifest).await?;
    }
    show_pictures(&repo, &commits, &mut versions, pictures, manifest).await?;

    let folder = format!("{}{path}", repo.prefix);
    let shallow = !repo.edge.is_empty();
    let newest = match repo.has("HEAD", &folder).await {
        false => None,
        true => match read_version(&repo, &folder, "HEAD").await {
            Ok(newest) => Some(newest),
            Err(_) => {
                let files = files_now(&repo, path, now, &BTreeMap::new()).await?;
                let unknown = true;
                return Ok(History {
                    versions,
                    more,
                    shallow,
                    files,
                    unknown,
                    ..History::default()
                });
            }
        },
    };
    let source = |d: Option<&Design>, id: &str| {
        d.and_then(|d| d.sources.get(id)).map(|source| without_ids(source))
    };
    let boards = now.manifest.artboards.iter().map(|a| a.id.clone());
    // Read as it was, so its files are compared as the page shows them.
    let kept = match &newest {
        Some(_) => repo.assets(&folder, "HEAD").await?,
        None => BTreeMap::new(),
    };
    let files = files_now(&repo, path, now, &kept).await?;
    let before = newest.as_ref().map(|d| files_then(d, &kept)).unwrap_or_default();
    let code = boards
        .filter(|id| {
            source(newest.as_ref(), id) != source(Some(now), id) || files.get(id) != before.get(id)
        })
        .collect();
    let now = touched(newest.as_ref().map(|d| &d.manifest), Some(&now.manifest), &code);
    Ok(History { versions, more, shallow, now, files, ..History::default() })
}

/// Code as it is without the ids that comments and links write into it, which change nothing that shows.
fn without_ids(source: &str) -> String {
    let source = source.replace("\r\n", "\n");
    let mut parts = source.split("data-dc-id=\"");
    let mut out = parts.next().unwrap_or_default().to_string();
    for part in parts {
        out.truncate(out.trim_end().len());
        out.push_str(part.split_once('"').map_or("", |(_, rest)| rest));
    }
    out
}

/// The artboards' files in which a commit changed nothing but ids, each with the place of the commit.
async fn only_marked<'a>(
    repo: &Repo,
    commits: &'a [Commit],
) -> Result<HashSet<(usize, &'a str)>, String> {
    let mut asked = Vec::new();
    for (at, commit) in commits.iter().enumerate() {
        for file in commit.files.iter().filter(|f| f.name.ends_with(".tsx") && !f.unchanged()) {
            let before: Option<Vec<&String>> = file.before.iter().map(Option::as_ref).collect();
            if let (Some(before), Some(after)) = (before, &file.after) {
                asked.push(((at, file.name.as_str()), before, after));
            }
        }
    }
    let mut names: Vec<String> = asked
        .iter()
        .flat_map(|(_, before, after)| before.iter().copied().chain([*after]))
        .cloned()
        .collect();
    names.sort();
    names.dedup();
    let read = repo.contents(&names).await?;
    let code: HashMap<&String, String> = names
        .iter()
        .zip(read)
        .filter_map(|(name, bytes)| Some((name, without_ids(&String::from_utf8_lossy(&bytes?)))))
        .collect();
    // What cannot be read may have changed.
    let same = |before: &[&String], after: &String| {
        code.get(after).is_some_and(|now| before.iter().all(|b| code.get(b) == Some(now)))
    };
    let only = asked.into_iter().filter(|(_, before, after)| same(before, after));
    Ok(only.map(|(key, ..)| key).collect())
}

/// A file in a commit.
struct Kept {
    hash: String,
    /// The SHA-256 of its content, when git has only a note of a file that is kept elsewhere.
    elsewhere: Option<String>,
}

impl Kept {
    fn is(&self) -> &str {
        self.elsewhere.as_ref().unwrap_or(&self.hash)
    }
}

/// The files each artboard shows, by its id, as one text that is another when any of them is.
fn shown<'a>(
    design: &Design,
    files: impl Fn() -> Vec<(&'a String, &'a str)>,
) -> BTreeMap<String, String> {
    let all = files();
    let of = |source: &String| {
        let names = names_in(source);
        let used = all.iter().filter(|(file, _)| names.iter().any(|name| file.starts_with(name)));
        used.map(|(file, is)| format!("{file} {is}")).collect::<Vec<_>>().join("\n")
    };
    let each = design.sources.iter().map(|(id, source)| (id.clone(), of(source)));
    each.filter(|(_, files)| !files.is_empty()).collect()
}

fn files_then(design: &Design, kept: &BTreeMap<String, Kept>) -> BTreeMap<String, String> {
    shown(design, || kept.iter().map(|(name, kept)| (name, kept.is())).collect())
}

/// As [`files_then`], for the design as it is with the files that are on disk. `kept` are those of
/// the newest commit, which say what is kept outside git.
async fn files_now(
    repo: &Repo,
    path: &str,
    design: &Design,
    kept: &BTreeMap<String, Kept>,
) -> Result<BTreeMap<String, String>, String> {
    let folder = repo.root.join(path);
    let names = assets_of(&repo.root, &folder);
    let mut hashes = repo.on_disk(path, &names, kept).await?;
    for (name, hash) in &mut hashes {
        if kept.get(name).is_some_and(|kept| kept.elsewhere.is_some())
            && let Some(sum) = sum_of(folder.join(name)).await
        {
            *hash = sum;
        }
    }
    Ok(shown(design, || hashes.iter().map(|(name, hash)| (name, hash.as_str())).collect()))
}

/// Text with its lines ending as git keeps them. Anything else stays as it is.
pub(crate) fn with_plain_lines(bytes: &[u8]) -> Cow<'_, [u8]> {
    match std::str::from_utf8(bytes) {
        Ok(text) if text.contains("\r\n") && !text.contains('\0') => {
            Cow::Owned(text.replace("\r\n", "\n").into_bytes())
        }
        _ => Cow::Borrowed(bytes),
    }
}

/// The SHA-256 of a file on disk, or of what it stands for when only its note is there.
async fn sum_of(file: PathBuf) -> Option<String> {
    let bytes = tokio::fs::read(file).await.ok()?;
    if let Some(sum) = noted(&bytes) {
        return Some(sum);
    }
    let sum = tokio::task::spawn_blocking(move || Sha256::digest(&bytes)).await.ok()?;
    Some(sum.iter().map(|b| format!("{b:02x}")).collect())
}

/// Say of the versions whose code was left out of this copy that they cannot be read.
async fn say_which_lack_code<'a>(
    repo: &Repo,
    commits: &[Commit],
    versions: &mut [Version],
    manifest: impl Fn(&str) -> Option<&'a Manifest>,
) -> Result<(), String> {
    let mut asked = Vec::new();
    for (at, Commit { id, folder, .. }) in commits.iter().enumerate() {
        let design = manifest(&format!("{id}:{folder}/{MANIFEST}"));
        for board in design.iter().flat_map(|d| &d.artboards) {
            asked.push((at, format!("{id}:{folder}/{}", artboard_file(&board.id))));
        }
    }
    let names: Vec<String> = asked.iter().map(|(_, name)| name.clone()).collect();
    for ((at, _), here) in asked.iter().zip(repo.here(&names).await?) {
        if !here {
            versions[*at].problem = Some(NOT_HERE.into());
        }
    }
    Ok(())
}

/// Add the artboards that show a picture which a commit changed.
async fn show_pictures<'a>(
    repo: &Repo,
    commits: &[Commit],
    versions: &mut [Version],
    pictures: Vec<(usize, Vec<String>)>,
    manifest: impl Fn(&str) -> Option<&'a Manifest>,
) -> Result<(), String> {
    let mut asked = Vec::new();
    for (at, files) in &pictures {
        let (Commit { id: commit, folder, .. }, version) = (&commits[*at], &versions[*at]);
        let Some(design) = manifest(&format!("{commit}:{folder}/{MANIFEST}")) else { continue };
        for board in &design.artboards {
            if version.artboards.iter().all(|t| t.id != board.id) {
                let name = format!("{commit}:{folder}/{}", artboard_file(&board.id));
                asked.push((name, *at, files, board));
            }
        }
    }
    let names: Vec<String> = asked.iter().map(|(name, ..)| name.clone()).collect();
    for ((_, at, files, board), source) in asked.into_iter().zip(repo.contents(&names).await?) {
        let source = String::from_utf8(source.unwrap_or_default()).unwrap_or_default();
        if names_in(&source).iter().any(|name| files.iter().any(|file| file.starts_with(name))) {
            let (id, name) = (board.id.clone(), board.name.clone());
            versions[at].artboards.push(Touched { id, name, change: Change::Changed });
        }
    }
    Ok(())
}

impl File {
    /// Whether the content is as it was. Only one that moved is ever listed so.
    pub(crate) fn unchanged(&self) -> bool {
        self.after.is_some() && self.before.iter().all(|before| *before == self.after)
    }
}

/// The design in `folder` as it was in a commit.
async fn read_version(repo: &Repo, folder: &str, id: &str) -> Result<Design, String> {
    let manifest = repo.contents(&[format!("{id}:{folder}/{MANIFEST}")]).await?.remove(0);
    let manifest = manifest.ok_or(NOT_HERE)?;
    let manifest = Manifest::read(&manifest).map_err(|e| format!("`{MANIFEST}` {e}"))?;
    let ids: Vec<String> = manifest.artboards.iter().map(|a| a.id.clone()).collect();
    let files: Vec<String> =
        ids.iter().map(|b| format!("{id}:{folder}/{}", artboard_file(b))).collect();
    let sources: BTreeMap<String, String> = ids
        .into_iter()
        .zip(repo.contents(&files).await?)
        .filter_map(|(id, bytes)| Some((id, String::from_utf8(bytes?).ok()?)))
        .collect();
    if repo.view.is_some() && sources.len() < manifest.artboards.len() {
        return Err(NOT_HERE.into());
    }
    Ok(Design { sources, ..Design::bare(manifest) })
}

/// The files of a version that some artboards use.
pub(crate) struct Assets {
    pub files: BTreeMap<String, Vec<u8>>,
    /// Those whose content is kept elsewhere, and is another on disk by now.
    pub changed: Vec<String>,
    /// Those that are neither in this copy of the project nor on disk.
    pub missing: Vec<String>,
}

/// The SHA-256 of the content of a file that is kept outside git, from the note it left there.
fn noted(bytes: &[u8]) -> Option<String> {
    let note = std::str::from_utf8(bytes).ok()?;
    let note = note.strip_prefix("version https://git-lfs.github.com/")?;
    note.lines().find_map(|line| line.strip_prefix("oid sha256:")).map(String::from)
}

impl DesignModule {
    /// The files of a version that `sources` may use.
    pub(crate) async fn version_assets(
        &self,
        main: &'static str,
        path: &str,
        id: &str,
        sources: &[&String],
    ) -> Result<Assets, ToolError> {
        let (repo, folder) = self.version_at(main, path, id).await?;
        let kept = repo.assets(&folder, id).await.map_err(ToolError::new)?;
        let names = used(kept.keys().cloned().collect(), Some(sources));
        let asked: Vec<String> = names.iter().map(|n| kept[n].hash.clone()).collect();
        let read = repo.contents(&asked).await.map_err(ToolError::new)?;
        let mut found = Assets { files: BTreeMap::new(), changed: Vec::new(), missing: Vec::new() };
        for (name, bytes) in names.into_iter().zip(read) {
            if let (None, Some(bytes)) = (&kept[&name].elsewhere, bytes) {
                found.files.insert(name, bytes);
                continue;
            }
            let there = asset(&self.root, &self.root.join(path), &name);
            match there {
                None => found.missing.push(name),
                Some(file) if kept[&name].elsewhere.is_some() => {
                    if tokio::fs::read(&file).await.is_ok_and(|bytes| noted(&bytes).is_some()) {
                        found.missing.push(name);
                    } else if sum_of(file).await != kept[&name].elsewhere {
                        found.changed.push(name);
                    }
                }
                Some(_) => found.changed.push(name),
            }
        }
        Ok(found)
    }

    pub(crate) async fn history(
        &self,
        path: &str,
        live: &LiveDoc,
        limit: usize,
    ) -> Result<History, ToolError> {
        let now = self.design(live)?;
        history(&self.root, path, &now, limit.clamp(1, MOST))
            .await
            .map_err(|why| ToolError::new(format!("The history could not be read: {why}")))
    }

    /// The repository, and the folder a design had in one of its versions.
    pub(crate) async fn version_at(
        &self,
        main: &'static str,
        path: &str,
        id: &str,
    ) -> Result<(Repo, String), ToolError> {
        let what = match main {
            MANIFEST => ("design", ". read_history lists the ones there are."),
            _ => ("board", "."),
        };
        let missing =
            || ToolError::new(format!("There is no version `{id}` of this {}{}", what.0, what.1));
        if !is_commit(id) {
            return Err(missing());
        }
        let repo = Repo::open(&self.root, main).await.map_err(ToolError::new)?;
        let folder = repo.folder_in(path, id).await.map_err(ToolError::new)?;
        folder.map(|folder| (repo, folder)).ok_or_else(missing)
    }

    /// A design as it was in a commit.
    pub(crate) async fn version(&self, path: &str, id: &str) -> Result<Design, ToolError> {
        let (repo, folder) = self.version_at(MANIFEST, path, id).await?;
        let read = read_version(&repo, &folder, id).await;
        read.map_err(|why| ToolError::new(format!("That version cannot be read: {why}")))
    }

    /// A file of a design as it was in a commit.
    pub(crate) async fn version_asset(
        &self,
        path: &str,
        id: &str,
        src: &str,
    ) -> Result<Vec<u8>, ToolError> {
        let missing = || ToolError::new("There was no such file in this design.");
        if !is_asset(src) {
            return Err(missing());
        }
        let (repo, folder) = self.version_at(MANIFEST, path, id).await?;
        let read =
            repo.contents(&[format!("{id}:{folder}/{src}")]).await.map_err(ToolError::new)?;
        let bytes = read.into_iter().flatten().next().ok_or_else(missing)?;
        let Some(sum) = noted(&bytes) else { return Ok(bytes) };
        // Its content is kept elsewhere, and may be on disk still.
        let file = asset(&self.root, &self.root.join(path), src).ok_or_else(missing)?;
        let there = tokio::fs::read(&file).await.map_err(|_| missing())?;
        let same = noted(&there).is_none() && sum_of(file).await == Some(sum);
        same.then_some(there).ok_or_else(missing)
    }

    /// What the page needs to show a version.
    pub(crate) async fn version_for_page(&self, path: &str, id: &str) -> Result<Value, ToolError> {
        let then = self.version(path, id).await?;
        let (repo, folder) = self.version_at(MANIFEST, path, id).await?;
        let kept = repo.assets(&folder, id).await.map_err(ToolError::new)?;
        let files = files_then(&then, &kept);
        let Design { manifest, sources, .. } = then;
        let wholes: Vec<Side> = (manifest.artboards.iter())
            .filter_map(|a| Some(Side { board: a.clone(), source: sources.get(&a.id)?.clone() }))
            .collect();
        Ok(json!({
            "name": manifest.title, "kit": manifest.kit, "artboards": wholes,
            "flows": manifest.flows, "notes": manifest.notes, "tweaks": manifest.tweaks,
            "files": files,
        }))
    }

    pub(crate) async fn read_history(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let artboard = arg_opt_str(args, "artboard");
        if let Some(id) = artboard.filter(|id| !is_plain_id(id)) {
            return err(format!("`{id}` is not an artboard id."));
        }
        if let Some(id) = arg_opt_str(args, "version") {
            let then = self.version(path, id).await?;
            let Some(artboard) = artboard else {
                let boards = &then.manifest.artboards;
                let boards: Vec<_> = boards
                    .iter()
                    .map(|a| json!({ "id": a.id, "name": a.name, "width": a.width, "height": a.height }))
                    .collect();
                return Ok(json!({ "version": id, "kit": then.manifest.kit, "artboards": boards }));
            };
            let Some(source) = then.sources.get(artboard) else {
                return Err(no_artboard(&then.manifest, artboard));
            };
            return Ok(json!({ "version": id, "id": artboard, "source": source,
                "code_version": version(source) }));
        }
        let limit = args.get("limit").and_then(Value::as_u64).map_or(FOR_CLAUDE, |n| n as usize);
        // Those that touched one artboard may be few and far between.
        let look = if artboard.is_some() { MOST } else { limit };
        let mut found = self.history(path, live, look).await?;
        if let Some(artboard) = artboard {
            let about = |list: &[Touched]| list.iter().any(|t| t.id == artboard);
            found.versions.retain(|v| about(&v.artboards) || v.unsure);
            found.now.retain(|t| t.id == artboard);
            found.more |= found.versions.len() > limit;
            found.versions.truncate(limit);
        }
        // Only the page compares by these.
        found.files.clear();
        Ok(json!(found))
    }
}
