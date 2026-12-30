//! Components of the app that a design is for, by import: `import { Badge } from '@repo/src/Badge'`.
//! What such a component needs (its own imports, styles and pictures, and its packages) is put into
//! one module, which the page and the renderer load beside the artboard. The app is never built, and
//! nothing of it runs in the engine.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::SystemTime;

use canvas_tsx::{Import, Linked};
use indexmap::IndexMap;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

mod find;
mod resolve;
mod standins;
mod style;
pub mod walk;

pub use find::{Found, Item, find};

use resolve::{Resolver, To};

/// What the import of a file of the project begins with. The rest is its path from the root.
pub const PREFIX: &str = "@repo/";
/// What the frame and the renderer provide themselves, so an app and its design share one React.
const SHARED: [&str; 4] = ["react", "react/jsx-runtime", "react-dom", "react-dom/client"];
/// The library for 3D. A renderer with no graphics card gives the module `THREE_CARD`, which has the
/// parts of it that need one.
const THREE: &str = "three";
pub const THREE_CARD: &str = "three:card";
/// How much one artboard can bring in.
const MOST_FILES: usize = 4000;
const MOST_BYTES: usize = 24 << 20;
/// The largest picture or font that goes along.
const MOST_ASSET: u64 = 2 << 20;

/// What an artboard takes from the app: the names, by the import. A stylesheet has none. They stay in
/// the order of the code, which decides which of two styles wins.
pub type Want = IndexMap<String, BTreeSet<String>>;

/// The part of the app an artboard uses.
#[derive(Debug, Default)]
pub struct Bundle {
    /// An ES module that exports `load`, to get what one of the imports gives, `names` and `css`.
    pub code: String,
    pub css: String,
    /// The files, by number, that an import of `three` leads to.
    three: BTreeSet<usize>,
    /// Says that two bundles are the same.
    pub stamp: String,
    /// What was left out, as sentences.
    pub notes: Vec<String>,
    want: Want,
    /// What it is made of.
    files: Vec<(PathBuf, Stamp)>,
    /// What decided where its imports lead.
    around: HashMap<PathBuf, Stamp>,
}

/// An import that cannot be used, and why.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trouble {
    pub import: String,
    pub message: String,
}

/// When a file was changed last, and its size.
type Stamp = (Option<SystemTime>, u64);

fn stamp(file: &Path) -> Stamp {
    file.metadata().map_or((None, 0), |m| (m.modified().ok(), m.len()))
}

fn unchanged(files: &[(PathBuf, Stamp)], around: &HashMap<PathBuf, Stamp>) -> bool {
    files.iter().all(|(file, was)| stamp(file) == *was)
        && around.iter().all(|(file, was)| stamp(file) == *was)
}

/// What the code of an artboard takes from the app, or why one of its imports cannot be used.
pub fn wanted(imports: &[Import]) -> (Want, Vec<(&Import, String)>) {
    let (mut want, mut wrong) = (Want::new(), vec![]);
    for import in imports {
        let Some(from) = import.from.as_deref().filter(|f| f.starts_with(PREFIX)) else {
            continue;
        };
        if !is_plain(from) {
            let why = "is not the path of a file from the root of the project, with no `..` in it";
            wrong.push((import, format!("`{from}` {why}.")));
        } else if import.names.iter().any(|n| n.name == "*") {
            wrong.push((import, format!("Name what you import from `{from}`, not all of it.")));
        } else if import.names.is_empty() && !style::is_sheet(Path::new(from)) {
            wrong.push((
                import,
                format!("Import a component from `{from}` by its name, at the top of the file."),
            ));
        } else {
            let names = import.names.iter().map(|n| n.name.clone());
            want.entry(from.to_string()).or_default().extend(names);
        }
    }
    (want, wrong)
}

/// Why a component cannot be drawn, for one that cannot. Less work than its bundle.
fn problem(root: &Path, resolver: &Resolver, from: &str) -> Option<String> {
    Build::new(root, resolver).add(from).err()
}

fn is_plain(from: &str) -> bool {
    let path = Path::new(from);
    !from.contains(['\\', '?', '#', '\0'])
        && path.components().all(|c| matches!(c, Component::Normal(_)))
        && path.components().count() > 1
}

/// One file, ready to go into a bundle.
#[derive(Clone, Debug)]
enum Piece {
    /// With what there is to say about it, such as that a film was left out.
    Code(Arc<Linked>, Option<String>),
    Style(Arc<style::Sheet>),
}

/// How a file is taken, which the end of an import can choose, as in `./logo.svg?react`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum As {
    Itself,
    Address,
    /// The finished styles as text.
    Styles,
    Text,
    Drawing,
}

type Kept<K, V> = LazyLock<Mutex<HashMap<K, V>>>;
/// A file as it was read.
#[derive(Clone)]
struct Known {
    /// The files it is made of.
    files: Vec<(PathBuf, Stamp)>,
    /// What else decided how it came out, such as an alias that a stylesheet uses.
    around: HashMap<PathBuf, Stamp>,
    piece: Result<Piece, String>,
}

/// Files seldom change between two looks at an artboard, so each is read once.
static PIECES: Kept<(PathBuf, As), Known> = LazyLock::new(Mutex::default);
static BUNDLES: Kept<(PathBuf, String), Arc<Bundle>> = LazyLock::new(Mutex::default);
/// How many are kept before all of them are let go.
const KEPT_PIECES: usize = 2 * MOST_FILES;
const KEPT_BUNDLES: usize = 40;

/// The project itself when `root` is a link to it, since every file is known by its real path.
fn real(root: &Path) -> PathBuf {
    real_path(root).unwrap_or_else(|_| root.to_path_buf())
}

/// Where a file really is, links followed. Windows says so in a form, `\\?\C:\app`, in which `/` and
/// `..` mean nothing, and the libraries that look for modules and stylesheets need the usual one.
pub fn real_path(path: &Path) -> std::io::Result<PathBuf> {
    let real = path.canonicalize()?;
    let usual = real.to_str().filter(|_| cfg!(windows)).and_then(|real| {
        let real = real.strip_prefix(r"\\?\")?;
        let share = real.strip_prefix(r"UNC\");
        Some(share.map_or_else(|| real.into(), |share| format!(r"\\{share}").into()))
    });
    Ok(usual.unwrap_or(real))
}

/// Bring together what `want` needs from the project in `root`. Reads the disk.
pub fn bundle(root: &Path, want: &Want) -> Result<Arc<Bundle>, Vec<Trouble>> {
    let key = (root.to_path_buf(), json!(want).to_string());
    let kept = BUNDLES.lock().unwrap_or_else(PoisonError::into_inner).get(&key).cloned();
    if let Some(known) = kept.filter(|b| unchanged(&b.files, &b.around)) {
        return Ok(known);
    }
    let root = &real(root);
    let made = Arc::new(Build::new(root, &Resolver::new(root)).run(want)?);
    // What was left out may be there the next time.
    if !made.notes.is_empty() {
        return Ok(made);
    }
    let mut kept = BUNDLES.lock().unwrap_or_else(PoisonError::into_inner);
    if kept.len() >= KEPT_BUNDLES {
        kept.clear();
    }
    kept.insert(key, made.clone());
    Ok(made)
}

impl Bundle {
    /// The modules that an artboard's imports stand for, by name, for a renderer that has a place
    /// for each. `@repo` is the bundle itself. It has no graphics card, so the app's own `three` has its
    /// parts from `THREE_CARD`.
    pub fn modules(&self) -> BTreeMap<String, String> {
        let each = self.want.iter().map(|(from, names)| {
            let mut code = "import { load, replace } from '@repo';\n".to_string();
            if self.has_three() {
                code += &format!("import * as card from {};\n", json!(THREE_CARD));
                code += &format!("for (const n of {}) replace(n, card);\n", json!(self.three));
            }
            code += &format!("const all = load({});\n", json!(from));
            for (i, name) in names.iter().enumerate() {
                code +=
                    &format!("const v{i} = all[{}];\nexport {{ v{i} as {name} }};\n", json!(name));
            }
            (from.clone(), code)
        });
        each.chain([("@repo".to_string(), self.code.clone())]).collect()
    }

    /// Whether the app brings a `three` of its own.
    pub fn has_three(&self) -> bool {
        !self.three.is_empty()
    }

    /// The last line of an artboard's code, which tells the frame what to ask the page for.
    pub fn line(&self) -> String {
        format!("\n//# app={}", self.asked())
    }

    /// The name that the frame asks for it by.
    pub fn name(&self) -> String {
        format!("@repo:{}", self.asked())
    }

    fn asked(&self) -> Value {
        json!({ "stamp": self.stamp, "want": self.want })
    }

    /// The files it is made of that are the app's own, not those of its packages.
    pub fn own_files(&self) -> impl Iterator<Item = &Path> {
        let files = self.files.iter().map(|(file, _)| file.as_path());
        files.filter(|file| !in_package(file) && file.is_file())
    }
}

/// Where a `require` leads: to a file by its number, to what the frame has, or nowhere.
type Links = BTreeMap<String, Value>;

struct Build<'a> {
    root: &'a Path,
    resolver: &'a Resolver,
    /// The number of every file, in the order they were met.
    numbers: HashMap<(PathBuf, As), usize>,
    files: Vec<Node>,
    shared: BTreeSet<&'static str>,
    three: BTreeSet<usize>,
    bytes: usize,
    notes: BTreeSet<String>,
    /// The parts of Node.js that were asked for, and by which file first.
    server: BTreeMap<String, String>,
    /// What decides where imports lead, as it was before the first one was followed.
    around: HashMap<PathBuf, Stamp>,
}

struct Node {
    file: PathBuf,
    how: As,
    /// The file that asked for it first. None for one that the artboard imports.
    by: Option<usize>,
    /// What it is made of, each as it was before it was read.
    files: Vec<(PathBuf, Stamp)>,
    piece: Option<Piece>,
    links: Links,
}

impl<'a> Build<'a> {
    fn new(root: &'a Path, resolver: &'a Resolver) -> Self {
        Self {
            root,
            resolver,
            numbers: HashMap::new(),
            files: vec![],
            shared: BTreeSet::new(),
            three: BTreeSet::new(),
            bytes: 0,
            notes: BTreeSet::new(),
            server: BTreeMap::new(),
            around: HashMap::new(),
        }
    }

    /// Read the file an import names, and all that it needs. Gives its number.
    fn add(&mut self, from: &str) -> Result<usize, String> {
        let file = self.resolver.entry(&from[PREFIX.len()..])?;
        let start = self.files.len();
        let number = self.number(file, As::Itself, None);
        self.follow(start)?;
        Ok(number)
    }

    fn run(mut self, want: &Want) -> Result<Bundle, Vec<Trouble>> {
        let (mut entries, mut wrong) = (vec![], vec![]);
        for from in want.keys() {
            match self.add(from) {
                Ok(number) => match self.missing(number, &want[from]) {
                    None => entries.push((from, number)),
                    Some(message) => wrong.push(Trouble { import: from.clone(), message }),
                },
                Err(message) => wrong.push(Trouble { import: from.clone(), message }),
            }
            if self.is_full() {
                break;
            }
        }
        if !wrong.is_empty() {
            return Err(wrong);
        }
        // A stylesheet that the artboard imports itself is one for the whole app, so it comes first.
        let (sheets, others): (Vec<_>, Vec<_>) =
            entries.iter().partition(|(from, _)| style::is_sheet(Path::new(from)));
        if let Some((part, by)) = self.server.first_key_value() {
            self.notes.insert(format!(
                "`{by}` asks for `{part}`, which only a server has. What needs it does not work in a design."
            ));
        }
        let css = self.css(sheets.iter().chain(&others).map(|(_, number)| *number));
        let code = self.write(&entries, want, &css);
        let digest = Sha256::digest(code.as_bytes());
        let stamp = digest.iter().take(8).map(|b| format!("{b:02x}")).collect();
        let files = self.files.into_iter().flat_map(|node| node.files);
        Ok(Bundle {
            code,
            css,
            three: self.three,
            stamp,
            notes: self.notes.into_iter().collect(),
            want: want.clone(),
            files: files.collect(),
            around: self.around,
        })
    }

    /// Say so when a file does not export a name, if that can be told from its code alone.
    fn missing(&self, number: usize, names: &BTreeSet<String>) -> Option<String> {
        let file = &self.files[number].file;
        if !matches!(extension(file).as_str(), "ts" | "tsx" | "mts" | "js" | "jsx" | "mjs") {
            return None;
        }
        let (name, code) = (shown(self.root, file), std::fs::read_to_string(file).ok()?);
        let compiled = guarded(|| canvas_tsx::compile(&name, &code, &Default::default()))?.ok()?;
        // One without any may fill `module.exports`, and a `*` can be anything.
        if compiled.exports.is_empty() || compiled.exports.iter().any(|name| name == "*") {
            return None;
        }
        let gone = names.iter().find(|name| !compiled.exports.contains(name))?;
        let there = compiled.exports.join(", ");
        Some(format!("`{name}` has no export called {gone}. It has: {there}."))
    }

    fn number(&mut self, file: PathBuf, how: As, by: Option<usize>) -> usize {
        let next = self.files.len();
        if let Some(number) = self.numbers.get(&(file.clone(), how)) {
            return *number;
        }
        watch(self.root, self.resolver, &file, &mut self.around);
        self.numbers.insert((file.clone(), how), next);
        self.files.push(Node { file, how, by, files: vec![], piece: None, links: Links::new() });
        next
    }

    /// Read every file from number `at` on, and what those ask for, until there is no more.
    fn follow(&mut self, mut at: usize) -> Result<(), String> {
        while at < self.files.len() {
            let end = self.files.len();
            let pieces = self.read(at..end);
            for (number, Known { files, around, piece }) in (at..end).zip(pieces) {
                self.files[number].files = files;
                self.around.extend(around);
                let piece = piece.map_err(|why| self.because(number, &why))?;
                let requires = match &piece {
                    Piece::Code(linked, note) => {
                        self.bytes += linked.code.len();
                        self.notes.extend(note.clone());
                        linked.requires.clone()
                    }
                    Piece::Style(sheet) => {
                        self.bytes += sheet.css.len();
                        self.notes.extend(sheet.notes.iter().cloned());
                        vec![]
                    }
                };
                self.files[number].piece = Some(piece);
                for require in requires {
                    let link = self.link(number, &require.from);
                    let link = match link {
                        Ok(link) => link,
                        // The file goes on without it.
                        Err(_) if require.optional => Value::Null,
                        Err(why) => return Err(self.because(number, &why)),
                    };
                    self.files[number].links.insert(require.from, link);
                }
                if self.is_full() {
                    return Err(format!(
                        "It brings in more than {MOST_FILES} files or {} MB. Import a smaller part of the app.",
                        MOST_BYTES >> 20
                    ));
                }
            }
            at = end;
        }
        Ok(())
    }

    fn is_full(&self) -> bool {
        self.files.len() > MOST_FILES || self.bytes > MOST_BYTES
    }

    /// Files are independent of each other, so they are read side by side.
    fn read(&self, numbers: std::ops::Range<usize>) -> Vec<Known> {
        let nodes = &self.files[numbers];
        let workers = std::thread::available_parallelism().map_or(2, usize::from).min(8);
        let size = nodes.len().div_ceil(workers).max(1);
        let (root, resolver) = (self.root, self.resolver);
        std::thread::scope(|scope| {
            let work = |part: &'_ [Node]| -> Vec<Known> {
                part.iter().map(|n| piece(root, resolver, &n.file, n.how)).collect()
            };
            let parts: Vec<_> =
                nodes.chunks(size).map(|part| scope.spawn(move || work(part))).collect();
            let done = parts.into_iter().zip(nodes.chunks(size));
            done.flat_map(|(part, nodes)| {
                let crashed = Known {
                    files: vec![],
                    around: HashMap::new(),
                    piece: Err(CRASHED.to_string()),
                };
                part.join().unwrap_or_else(|_| vec![crashed; nodes.len()])
            })
            .collect()
        })
    }

    fn link(&mut self, from: usize, name: &str) -> Result<Value, String> {
        if let Some(shared) = SHARED.iter().find(|s| **s == name) {
            self.shared.insert(shared);
            return Ok(json!(shared));
        }
        let by = self.files[from].file.clone();
        match self.resolver.resolve(&by, name)? {
            To::File(file, how) => {
                let number = self.number(file, how, Some(from));
                if name == THREE {
                    self.three.insert(number);
                }
                Ok(json!(number))
            }
            To::Nothing => Ok(json!(false)),
            To::Node(part) => {
                let by = shown(self.root, &by);
                self.server.entry(part).or_insert(by);
                Ok(json!(false))
            }
        }
    }

    fn shown(&self, file: &Path) -> String {
        shown(self.root, file)
    }

    /// Say what went wrong in a file, and how the artboard came to need that file.
    fn because(&self, number: usize, why: &str) -> String {
        let mut way = vec![self.shown(&self.files[number].file)];
        let mut at = self.files[number].by;
        while let Some(by) = at {
            way.push(self.shown(&self.files[by].file));
            at = self.files[by].by;
        }
        if way.len() == 1 {
            return format!("`{}`: {why}", way[0]);
        }
        way.reverse();
        if way.len() > 6 {
            way.splice(3..way.len() - 2, ["…".to_string()]);
        }
        format!("`{}`: {why} It is needed through {}.", way[way.len() - 1], way.join(" > "))
    }

    /// The styles in the order that running the files would load them.
    fn css(&self, entries: impl Iterator<Item = usize>) -> String {
        let mut seen = vec![false; self.files.len()];
        let mut out = String::new();
        // Each with how many of its links were followed. A list of its own, since files can nest deep.
        for entry in entries {
            let mut open = vec![(entry, false)];
            while let Some((number, done)) = open.pop() {
                let node = &self.files[number];
                if done {
                    if let Some(Piece::Style(sheet)) = &node.piece {
                        out += &sheet.css;
                        out.push('\n');
                    }
                    continue;
                }
                if std::mem::replace(&mut seen[number], true) {
                    continue;
                }
                open.push((number, true));
                let Some(Piece::Code(linked, _)) = &node.piece else { continue };
                let next = linked.requires.iter().rev();
                let next = next.filter_map(|r| node.links.get(&r.from)?.as_u64());
                open.extend(next.map(|n| (n as usize, false)));
            }
        }
        out
    }

    fn write(&self, entries: &[(&String, usize)], want: &Want, css: &str) -> String {
        let mut out = String::with_capacity(self.bytes + 4096);
        let mut shared = String::new();
        for (i, name) in self.shared.iter().enumerate() {
            out += &format!("import * as shared{i} from {};\n", json!(name));
            shared += &format!("{}: shared{i}, ", json!(name));
        }
        let entries: BTreeMap<_, _> = entries.iter().copied().collect();
        out += &format!("const shared = {{ {shared}}};\nconst entries = {};\n", json!(entries));
        // The name that code written for Node.js and old browsers has for it.
        out += "const global = globalThis;\nconst files = [\n";
        for node in &self.files {
            let code = match &node.piece {
                Some(Piece::Code(linked, _)) => linked.code.as_str(),
                Some(Piece::Style(sheet)) => &sheet.module,
                None => "",
            };
            let name = json!(self.shown(&node.file));
            out += &format!(
                "[{name}, {}, function (module, exports, require, process) {{\n{code}\n}}],\n",
                json!(node.links)
            );
        }
        out += "];\n";
        out += RUNTIME;
        out += &format!("export const names = {};\n", json!(want));
        out += &format!("export const css = {};\n", json!(css));
        out
    }
}

/// Note how the folders of a file are now, with the settings in them. A file that comes beside it, a
/// package that is installed or another alias can lead an import somewhere else.
fn watch(root: &Path, resolver: &Resolver, file: &Path, around: &mut HashMap<PathBuf, Stamp>) {
    if in_package(file) {
        return;
    }
    for folder in file.ancestors().skip(1).take_while(|f| f.starts_with(root)) {
        if around.contains_key(folder) {
            break;
        }
        around.insert(folder.into(), stamp(folder));
        for name in ["package.json", "node_modules"] {
            let path = folder.join(name);
            around.insert(path.clone(), stamp(&path));
        }
        let names = ["tsconfig.json", "tsconfig.base.json", "jsconfig.json"];
        let mut settings: Vec<_> = names.iter().map(|name| folder.join(name)).collect();
        while let Some(path) = settings.pop() {
            if around.contains_key(&path) {
                continue;
            }
            around.insert(path.clone(), stamp(&path));
            settings.extend(resolver.settings_named_in(&path));
        }
    }
}

fn in_package(file: &Path) -> bool {
    file.components().any(|part| part.as_os_str() == "node_modules")
}

const CRASHED: &str = "The compiler could not work this file out.";

/// A crash on one odd file is that file's problem, not the engine's.
fn guarded<T>(work: impl FnOnce() -> T) -> Option<T> {
    catch_unwind(AssertUnwindSafe(work)).ok()
}

const RUNTIME: &str = include_str!("runtime.js");

/// How a file in `root` is named: its path from there, with `/` between the names on Windows too.
pub fn shown(root: &Path, file: &Path) -> String {
    slashed(&file.strip_prefix(root).unwrap_or(file).to_string_lossy()).into_owned()
}

/// A path with `/` between the names, which on Windows can be given with `\` as well.
pub fn slashed(path: &str) -> Cow<'_, str> {
    if cfg!(windows) { path.replace('\\', "/").into() } else { path.into() }
}

/// Read a file as what its name says it is.
fn piece(root: &Path, resolver: &Resolver, file: &Path, how: As) -> Known {
    let key = (file.to_path_buf(), how);
    let kept = PIECES.lock().unwrap_or_else(PoisonError::into_inner).get(&key).cloned();
    if let Some(known) = kept.filter(|k| unchanged(&k.files, &k.around)) {
        return known;
    }
    let mut files = vec![(file.to_path_buf(), stamp(file))];
    let mut around = HashMap::new();
    // Where the imports of code lead is worked out anew each time, but here it is part of what is kept.
    let settled = style::is_sheet(file) || media_type(file).is_some();
    if settled {
        watch(root, resolver, file, &mut around);
    }
    let made = guarded(|| make(root, resolver, file, how)).unwrap_or_else(|| Err(CRASHED.into()));
    if let Ok(Piece::Style(sheet)) = &made {
        files.extend(sheet.files.iter().cloned());
        for (part, _) in &sheet.files {
            watch(root, resolver, part, &mut around);
        }
    }
    // A stylesheet can lack something in another file, which is not among those it was made of then.
    let whole = match &made {
        Ok(Piece::Style(sheet)) => sheet.notes.is_empty(),
        Ok(_) => how != As::Styles,
        Err(_) => !style::is_sheet(file),
    };
    let known = Known { files, around, piece: made };
    if whole {
        let mut pieces = PIECES.lock().unwrap_or_else(PoisonError::into_inner);
        if pieces.len() >= KEPT_PIECES {
            pieces.clear();
        }
        pieces.insert(key, known.clone());
    }
    known
}

fn make(root: &Path, resolver: &Resolver, file: &Path, how: As) -> Result<Piece, String> {
    let ready = |code: String| Ok(Piece::Code(Arc::new(Linked { code, requires: vec![] }), None));
    // The rest of the app does not have to go without a component for one film.
    let left_out = |why: &str| {
        let linked = Linked { code: module(&json!("data:,"), ""), requires: vec![] };
        let note = format!("`{}` is left out: {why}.", shown(root, file));
        Ok(Piece::Code(Arc::new(linked), Some(note)))
    };
    if let Some(code) = standins::code(file) {
        let linked = canvas_tsx::link("standin.js", code).map_err(|e| e.to_string())?;
        return Ok(Piece::Code(Arc::new(linked), None));
    }
    let text =
        || std::fs::read_to_string(file).map_err(|e| format!("It could not be read as text: {e}."));
    if how == As::Text {
        return ready(module(&json!(text()?), ""));
    }
    if style::is_sheet(file) && how == As::Itself {
        return style::sheet(root, resolver, file).map(|sheet| Piece::Style(Arc::new(sheet)));
    }
    if how == As::Styles {
        let sheet = style::sheet(root, resolver, file)?;
        let linked = Linked { code: module(&json!(sheet.css), ""), requires: vec![] };
        let note = (!sheet.notes.is_empty()).then(|| sheet.notes.join(" "));
        return Ok(Piece::Code(Arc::new(linked), note));
    }
    if let Some(kind) = media_type(file) {
        if file.metadata().is_ok_and(|about| about.len() > MOST_ASSET) {
            return left_out(&format!("it is larger than {} MB", MOST_ASSET >> 20));
        }
        let mut address = json!(address(file, kind)?);
        if kind.starts_with("image/") && how == As::Itself && uses_next(root, file) {
            // That framework gives a picture with its size.
            let size = imagesize::size(file).ok();
            address = json!({ "src": address, "width": size.map(|s| s.width), "height": size.map(|s| s.height) });
        }
        if kind != "image/svg+xml" {
            return ready(module(&address, ""));
        }
        // As a component too, which some builds make of a drawing.
        let drawn = "const { jsx } = require('react/jsx-runtime');\nexports.ReactComponent = (props) => jsx('img', { alt: '', ...props, src: address.src ?? address });\n";
        let mut code = module(&address, drawn);
        if how == As::Drawing {
            code += "exports.default = exports.ReactComponent;\n";
        }
        let requires = vec![canvas_tsx::Require {
            from: "react/jsx-runtime".into(),
            optional: false,
            line: 1,
            column: 1,
        }];
        return Ok(Piece::Code(Arc::new(Linked { code, requires }), None));
    }
    match extension(file).as_str() {
        "json" => {
            let value: Value = serde_json::from_str(text()?.trim_start_matches('\u{feff}'))
                .map_err(|e| format!("It is not JSON that can be read: {e}."))?;
            ready(format!("module.exports = JSON.parse({});", json!(value.to_string())))
        }
        "ts" | "tsx" | "mts" | "cts" | "js" | "jsx" | "mjs" | "cjs" => {
            let linked = canvas_tsx::link(&shown(root, file), &text()?);
            linked.map(|l| Piece::Code(Arc::new(l), None)).map_err(|errors| errors.to_string())
        }
        _ => left_out("a design cannot use a file of this kind"),
    }
}

/// Whether the app that a file is part of is made with Next.js, which has its own ways with pictures.
fn uses_next(root: &Path, file: &Path) -> bool {
    let folders = file.ancestors().skip(1).take_while(|f| f.starts_with(root));
    let text =
        folders.map(|f| f.join("package.json")).find_map(|f| std::fs::read_to_string(f).ok());
    let about: Value = text.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default();
    ["dependencies", "devDependencies"].iter().any(|list| about[list]["next"].is_string())
}

/// A module whose default export is `value`.
fn module(value: &Value, more: &str) -> String {
    format!(
        "Object.defineProperty(exports, '__esModule', {{ value: true }});\nconst address = {value};\nexports.default = address;\n{more}"
    )
}

fn extension(file: &Path) -> String {
    file.extension().unwrap_or_default().to_string_lossy().to_lowercase()
}

/// The kind of a picture or a font, which goes along as an address that holds all of it.
fn media_type(file: &Path) -> Option<&'static str> {
    Some(match extension(file).as_str() {
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => return None,
    })
}

fn address(file: &Path, kind: &str) -> Result<String, String> {
    use base64::Engine;
    let bytes = std::fs::read(file).map_err(|e| format!("It could not be read: {e}."))?;
    let text = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{kind};base64,{text}"))
}
