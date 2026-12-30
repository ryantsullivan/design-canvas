//! The app's stylesheets: Sass is worked out, `@import` is put in place, the names in a CSS module
//! become its own, and pictures and fonts go along inside.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use lightningcss::bundler::{Bundler, ResolveResult, SourceProvider};
use lightningcss::css_modules::{CssModuleExport, CssModuleReference};
use lightningcss::dependencies::{Dependency, DependencyOptions};
use lightningcss::printer::PrinterOptions;
use lightningcss::stylesheet::ParserOptions;
use serde_json::{Map, json};

use super::resolve::{Resolver, To};
use super::{MOST_ASSET, Stamp, address, extension, media_type, shown, stamp};

#[derive(Debug)]
pub struct Sheet {
    pub css: String,
    /// What importing it gives: the names of a CSS module.
    pub module: String,
    /// The other files it is made of, each as it was before it was read.
    pub files: Vec<(PathBuf, Stamp)>,
    pub notes: Vec<String>,
}

pub fn is_sheet(file: &Path) -> bool {
    matches!(extension(file).as_str(), "css" | "pcss" | "scss" | "sass" | "less" | "styl")
}

/// Whether only Tailwind can make this into styles.
pub fn is_tailwind(text: &str) -> bool {
    let words =
        ["@tailwind ", "@apply ", "@theme", "@import \"tailwindcss", "@import 'tailwindcss"];
    words.iter().any(|word| text.contains(word))
}

/// The names in the `@import` lines of a stylesheet, for a guess at which are part of others.
pub fn imports(text: &str) -> impl Iterator<Item = &str> {
    let lines = text.lines().filter_map(|line| line.trim_start().strip_prefix("@import"));
    lines.filter_map(|rest| rest.split(['"', '\'']).nth(1))
}

/// The longest stylesheet that is read, Sass or not.
const MOST_STYLE: u64 = 8 << 20;

pub fn sheet(root: &Path, resolver: &Resolver, file: &Path) -> Result<Sheet, String> {
    let source = Source {
        root,
        resolver,
        texts: Mutex::default(),
        files: Mutex::default(),
        notes: Mutex::default(),
    };
    let name = shown(root, file);
    if matches!(extension(file).as_str(), "less" | "styl") {
        let note = format!(
            "The styles in `{name}` are left out, because only its own build can read them. Import the built stylesheet instead if the project has one."
        );
        let module = "module.exports = {};".to_string();
        return Ok(Sheet { css: String::new(), module, files: vec![], notes: vec![note] });
    }
    let stem = file.file_stem().unwrap_or_default().to_string_lossy();
    let is_module = stem.ends_with(".module");
    let modules = is_module.then(|| lightningcss::css_modules::Config {
        // Other files and other names refer to these by the name they are given.
        custom_idents: false,
        grid: false,
        container: false,
        ..Default::default()
    });
    let parse = ParserOptions { css_modules: modules, error_recovery: true, ..Default::default() };
    let mut bundler = Bundler::new(&source, None, parse);
    let sheet = bundler.bundle(file).map_err(|e| format!("Its styles cannot be read: {e}."))?;
    let root_name = root.to_string_lossy();
    let print = PrinterOptions {
        project_root: Some(&root_name),
        analyze_dependencies: Some(DependencyOptions { remove_imports: true }),
        ..Default::default()
    };
    let made = sheet.to_css(print).map_err(|e| format!("Its styles cannot be read: {e}."))?;
    drop((sheet, bundler));

    let mut css = made.code;
    for dependency in made.dependencies.unwrap_or_default() {
        let Dependency::Url(url) = dependency else { continue };
        let by = root.join(&url.loc.file_path);
        css = css.replace(&url.placeholder, &quoted(&source.address(&by, &url.url)));
    }
    let mut names = Map::new();
    let exports = made.exports.unwrap_or_default();
    for name in exports.keys().collect::<BTreeSet<_>>() {
        names.insert(name.clone(), json!(classes(name, &exports)));
    }
    let notes = source.notes.into_inner().unwrap_or_default();
    Ok(Sheet {
        css,
        // Imported whole, by name or as the default, it is the same object.
        module: format!("module.exports = {};", json!(names)),
        files: source.files.into_inner().unwrap_or_default().into_iter().collect(),
        notes: notes.into_iter().collect(),
    })
}

/// An address as it stands between the quotes of a `url("")`.
fn quoted(address: &str) -> String {
    address.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\a ").replace('\r', "\\d ")
}

/// The classes that a name of a CSS module stands for: its own, those it is composed of, and theirs.
fn classes(name: &str, all: &HashMap<String, CssModuleExport>) -> String {
    let own: HashMap<&str, &CssModuleExport> = all.values().map(|e| (&*e.name, e)).collect();
    let mut out: Vec<&str> = vec![&all[name].name];
    let mut at = 0;
    while at < out.len() {
        for other in own.get(out[at]).into_iter().flat_map(|export| &export.composes) {
            let (CssModuleReference::Local { name } | CssModuleReference::Global { name }) = other
            else {
                continue;
            };
            if !out.contains(&&**name) {
                out.push(name);
            }
        }
        at += 1;
    }
    out.join(" ")
}

/// Put another address in each `url()` of the custom properties in a stylesheet. Where such a value is
/// used decides what a relative address in it is from, so it has to be whole before it is used.
fn in_custom_properties(text: &str, address: impl Fn(&str) -> String) -> String {
    let bytes = text.as_bytes();
    let (mut out, mut done, mut at) = (String::new(), 0, 0);
    // Whether a declaration can start here, and whether one of a custom property is open.
    let (mut fresh, mut custom) = (true, false);
    while at < bytes.len() {
        let rest = &bytes[at..];
        if rest.starts_with(b"/*") {
            at += 2 + text[at + 2..].find("*/").map_or(rest.len() - 2, |end| end + 2);
            continue;
        }
        match rest[0] {
            quote @ (b'"' | b'\'') => at = after_quote(bytes, at, quote),
            b';' | b'{' | b'}' => {
                (fresh, custom) = (true, false);
                at += 1;
            }
            b'-' if fresh && rest.starts_with(b"--") => {
                (fresh, custom) = (false, true);
                at += 2;
            }
            b'u' | b'U' if custom && rest.len() > 4 && rest[..4].eq_ignore_ascii_case(b"url(") => {
                let start =
                    at + 4 + rest[4..].iter().take_while(|b| b.is_ascii_whitespace()).count();
                let end = match bytes.get(start) {
                    Some(quote @ (b'"' | b'\'')) => after_quote(bytes, start, *quote),
                    _ => start + bytes[start..].iter().take_while(|b| **b != b')').count(),
                };
                let inside = text[start..end].trim().trim_matches(['"', '\'']);
                out += &text[done..at];
                out += &format!("url(\"{}\"", quoted(&address(inside)));
                (done, at) = (end, end);
            }
            other => {
                fresh = fresh && other.is_ascii_whitespace();
                at += 1;
            }
        }
    }
    out + &text[done..]
}

/// The place after the string that starts at `at`.
fn after_quote(bytes: &[u8], mut at: usize, quote: u8) -> usize {
    at += 1;
    while at < bytes.len() && bytes[at] != quote {
        at += if bytes[at] == b'\\' { 2 } else { 1 };
    }
    (at + 1).min(bytes.len())
}

struct Source<'a> {
    root: &'a Path,
    resolver: &'a Resolver,
    /// What was read. The bundler borrows the texts, so each stays where it is until the end.
    texts: Mutex<Vec<Arc<str>>>,
    files: Mutex<BTreeMap<PathBuf, Stamp>>,
    notes: Mutex<BTreeSet<String>>,
}

/// What stands for an import that is left out.
const NOTHING: &str = "/design-canvas-nothing.css";

impl Source<'_> {
    /// Say that a file is about to be read.
    fn reads(&self, file: &Path) {
        self.files.lock().unwrap().entry(file.into()).or_insert_with(|| stamp(file));
    }

    fn note(&self, note: String) {
        self.notes.lock().unwrap().insert(note);
    }

    fn load(&self, file: &Path) -> io::Result<String> {
        if file == Path::new(NOTHING) {
            return Ok(String::new());
        }
        self.reads(file);
        if file.metadata()?.len() > MOST_STYLE {
            return Err(io::Error::other("the stylesheet is too large"));
        }
        let text = match extension(file).as_str() {
            "scss" | "sass" => {
                let fs = Sass { source: self, from: file };
                // Names that are not beside a file are asked for here, and `Sass` finds them.
                let options = grass::Options::default().fs(&fs).load_path(ELSEWHERE).quiet(true);
                grass::from_path(file, &options).map_err(|e| io::Error::other(e.to_string()))?
            }
            _ => std::fs::read_to_string(file)?,
        };
        if is_tailwind(&text) {
            self.note(self.tailwind(file));
        }
        if text.contains("--") && text.to_ascii_lowercase().contains("url(") {
            return Ok(in_custom_properties(&text, |url| self.address(file, url)));
        }
        Ok(text)
    }

    fn tailwind(&self, file: &Path) -> String {
        format!(
            "`{}` is written for Tailwind, whose classes only exist once the app is built. Import the built stylesheet instead, such as `import '@repo/dist/assets/index.css'`.",
            shown(self.root, file)
        )
    }

    /// What a `url()` becomes: the file itself, or the address as it was.
    fn address(&self, by: &Path, url: &str) -> String {
        if url.starts_with('#') || url.starts_with("data:") {
            return url.into();
        }
        let left_out = |why: &str| {
            self.note(format!("`{url}` in `{}` is left out: {why}.", shown(self.root, by)));
            "data:,".to_string()
        };
        if url.contains("//") {
            return left_out("a design loads nothing from the network");
        }
        let plain = url.split(['?', '#']).next().unwrap_or(url);
        // From the folder with the public files, where an address starts with a slash.
        let public = plain.strip_prefix('/').and_then(|rest| {
            let folders = by.ancestors().skip(1).take_while(|f| f.starts_with(self.root));
            folders.map(|f| f.join("public").join(rest)).find(|f| f.is_file())
        });
        let name = match public {
            Some(file) => file.to_string_lossy().into_owned(),
            None if plain.starts_with('.') => plain.to_string(),
            None => format!("./{plain}"),
        };
        let found = self.resolver.resolve(by, &name).or_else(|_| self.resolver.resolve(by, plain));
        let Ok(To::File(file, _)) = found else { return left_out("it is not there") };
        let Some(kind) = media_type(&file) else { return left_out("a design cannot show it") };
        if file.metadata().is_ok_and(|m| m.len() > MOST_ASSET) {
            return left_out("it is too large");
        }
        self.reads(&file);
        address(&file, kind).unwrap_or_else(|_| left_out("it could not be read"))
    }
}

impl SourceProvider for Source<'_> {
    type Error = io::Error;

    fn read<'b>(&'b self, file: &Path) -> io::Result<&'b str> {
        let text: Arc<str> = self.load(file)?.into();
        let at: *const str = &*text;
        self.texts.lock().unwrap().push(text);
        // SAFETY: the text is on the heap and is neither changed nor let go before `self` is, which
        // is borrowed for as long as the text.
        Ok(unsafe { &*at })
    }

    fn resolve(&self, name: &str, by: &Path) -> io::Result<ResolveResult> {
        let nothing = || Ok(ResolveResult::File(NOTHING.into()));
        if name == "tailwindcss" || name.starts_with("tailwindcss/") {
            self.note(self.tailwind(by));
            return nothing();
        }
        if name.contains("//") {
            self.note(format!(
                "`{name}` in `{}` is left out: a design loads nothing from the network.",
                shown(self.root, by)
            ));
            return nothing();
        }
        match self.resolver.style(by, name) {
            Some(file) => Ok(ResolveResult::File(file)),
            None => {
                let by = shown(self.root, by);
                self.note(format!("`{name}` in `{by}` is left out: there is no such stylesheet."));
                nothing()
            }
        }
    }
}

/// Where Sass looks for what is not beside a file: `<this>/bootstrap/scss/mixins`.
const ELSEWHERE: &str = "/design-canvas-elsewhere";

/// The files that Sass may read: those of the project.
#[derive(Clone, Copy)]
struct Sass<'a> {
    source: &'a Source<'a>,
    /// The file that is worked out.
    from: &'a Path,
}

impl std::fmt::Debug for Sass<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Sass")
    }
}

impl Sass<'_> {
    fn real(&self, path: &Path) -> Option<PathBuf> {
        let resolver = self.source.resolver;
        if !path.starts_with(ELSEWHERE) {
            return resolver.inside(path);
        }
        let name = &*shown(Path::new(ELSEWHERE), path);
        let found = resolver.path(self.from, name).or_else(|| {
            // An alias. The resolver would add an ending or an underscore of its own, which Sass does.
            let found = resolver.style(self.from, name)?;
            (found.file_name() == Path::new(name).file_name()).then_some(found)
        });
        resolver.inside(&found?)
    }
}

impl grass::Fs for Sass<'_> {
    fn is_dir(&self, path: &Path) -> bool {
        self.real(path).is_some_and(|p| p.is_dir())
    }
    fn is_file(&self, path: &Path) -> bool {
        self.real(path).is_some_and(|p| p.is_file())
    }
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        let real = self.real(path).ok_or_else(|| io::Error::other("it is outside the project"))?;
        self.source.reads(&real);
        std::fs::read(&real)
    }
}
