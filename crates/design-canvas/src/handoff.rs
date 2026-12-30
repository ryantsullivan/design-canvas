//! The hand-off: a finished design as a folder that Claude Code builds the real feature from. It holds
//! the artboards' own code, not a description of it, with what the code alone does not say: where the
//! links lead, which states there are, the values that were chosen, and when a screen is done.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use app_code::PREFIX;
use canvas_engine::docs::{LiveDoc, write_atomic};
use canvas_engine::tools::arg_opt_str;
use canvas_engine::{ToolError, ToolSpec};
use canvas_tsx::Compiled;
use design_check::Finding;
use design_model::{
    Artboard, ArtboardKind, Decision, Fidelity, Flow, ReviewState, Status, Trigger, empty_source,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

use crate::check;
use crate::code;
use crate::history::with_plain_lines;
use crate::kit::media_type;
use crate::libraries;
use crate::live::Design;
use crate::module::{DesignModule, design_path};
use crate::review;
use crate::store::{asset, inside};
use crate::tools::{blocking, err, no_artboard, path_schema};

/// The file that says what a hand-off holds, and that the folder is one.
const RECORD: &str = "handoff.json";

/// How the artboards of a hand-off import the kit when it brings the kit along.
const OWN_KIT: &str = "../kit/kit.js";

/// The most lines of acceptance for one artboard, and the most characters in one.
const MAX_LINES: usize = 30;
const MAX_LINE: usize = 500;

pub fn specs() -> Vec<ToolSpec> {
    vec![ToolSpec::new(
        "handoff",
        "Write a finished design as a folder to build the real feature from: the artboards' own components, the links between them, the states of each screen, the tweak values that were chosen, when each screen is done, and a picture of each in both themes. Start with its README.md when you build. The answer says what is still open in the design: settle that first, then hand it off again.",
        json!({
            "type": "object",
            "properties": {
                "path": path_schema(),
                "artboards": { "type": "array", "items": { "type": "string" }, "minItems": 1, "description": "Only these artboards and their states. Every artboard but the variants when missing." },
                "acceptance": {
                    "type": "object",
                    "additionalProperties": { "type": "array", "items": { "type": "string" } },
                    "description": "By artboard id: what must be true for that screen to be done, one sentence each that somebody can check in the built product. An artboard you leave out keeps the ones from its last hand-off."
                },
                "package": { "type": "string", "description": "The package or alias the product imports the kit's components from, such as `@acme/ui`. Without one, and when the kit names none, the hand-off brings the kit's built components along." },
                "to": { "type": "string", "description": "The folder to write, relative to the project. `handoff/<the design's folder name>` when missing." },
                "replace": { "type": "boolean", "description": "Write over files of the last hand-off that somebody has changed since." }
            },
            "required": ["path"]
        }),
    )]
}

/// What `handoff.json` holds.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    version: u32,
    /// The design's folder.
    design: String,
    title: String,
    kit: KitRef,
    artboards: Vec<Screen>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    links: Vec<Link>,
    /// The packages the screens import besides React and the kit, with the version the canvas has.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    packages: BTreeMap<String, String>,
    /// What was decided in the review, oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    decisions: Vec<String>,
    /// The sticky notes on the canvas.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    notes: Vec<String>,
    /// The acceptance of the design's other artboards, for when they are handed off again.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    kept_acceptance: BTreeMap<String, Vec<String>>,
    /// A hash of each file as it was written, to tell whether somebody changed it since.
    files: BTreeMap<String, String>,
    /// The hashes from the hand-off before, while the files of this one are being written. One that was
    /// cut short can then be told from one that somebody changed.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    replaces: BTreeMap<String, String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct KitRef {
    id: String,
    name: String,
    version: String,
    /// What the components are imported from in the hand-off.
    import: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Screen {
    id: String,
    name: String,
    kind: ArtboardKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    of: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    state: Option<String>,
    width: f64,
    height: f64,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    wireframe: bool,
    code: String,
    /// The pictures by theme.
    pictures: BTreeMap<String, String>,
    /// The states nobody has drawn.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    missing_states: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    values: Vec<Chosen>,
    acceptance: Vec<String>,
    /// Files its code names as text and does not import.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    files_by_name: Vec<String>,
    /// Files of the app its code imports, from the root of the project.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    from_app: Vec<String>,
    /// Where it does not follow its kit yet.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    open: Vec<String>,
}

/// The value of a tweak, as the canvas shows it.
#[derive(Debug, Serialize, Deserialize)]
struct Chosen {
    prop: String,
    label: String,
    value: Value,
    /// What the code has when nothing is passed in.
    default: Value,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Link {
    from: String,
    /// The `data-dc-id` of what is pressed. The whole artboard when missing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    element: Option<String>,
    /// That element in words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    what: Option<String>,
    to: String,
    trigger: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    delay: Option<f64>,
    transition: Value,
}

/// The kit as a hand-off needs it.
struct KitParts {
    reference: KitRef,
    /// Its files, when no package has them.
    files: Vec<(String, Vec<u8>)>,
    /// The names its catalog has.
    names: BTreeSet<String>,
    problem: Option<String>,
}

/// One artboard with its code, compiled.
struct Ready {
    board: Artboard,
    source: String,
    compiled: Compiled,
}

type Files = BTreeMap<String, Vec<u8>>;

/// What a file is known by. Git on Windows can write the same text with other line ends.
fn hash(bytes: &[u8]) -> String {
    Sha256::digest(with_plain_lines(bytes))[..8].iter().map(|b| format!("{b:02x}")).collect()
}

/// Text on one line.
fn line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A size, to a hundredth of a pixel.
fn number(n: f64) -> String {
    json!((n * 100.0).round() / 100.0).to_string().trim_end_matches(".0").to_string()
}

/// A value as it is written in code.
fn written(value: &Value) -> String {
    value.as_f64().map_or_else(|| value.to_string(), |n| n.to_string())
}

/// The artboards to hand off, in canvas order: those asked for with their states, or all but the
/// variants.
fn chosen(design: &Design, args: &Value) -> Result<Vec<Artboard>, ToolError> {
    let boards = &design.manifest.artboards;
    let asked: Option<Vec<&str>> =
        args["artboards"].as_array().map(|ids| ids.iter().filter_map(Value::as_str).collect());
    if let Some(ids) = &asked {
        if ids.is_empty() {
            return err("`artboards` is a list of artboard ids. Leave it out for all of them.");
        }
        if let Some(id) = ids.iter().find(|id| design.manifest.artboard(id).is_none()) {
            return Err(no_artboard(&design.manifest, id));
        }
    }
    let of_variant = |board: &Artboard| {
        let parent = board.of.as_deref().and_then(|id| design.manifest.artboard(id));
        parent.is_some_and(|parent| parent.kind == ArtboardKind::Variant)
    };
    let is_in = |board: &&Artboard| match &asked {
        Some(ids) => {
            ids.contains(&board.id.as_str())
                || board.kind == ArtboardKind::State
                    && board.of.as_deref().is_some_and(|of| ids.contains(&of))
        }
        None => board.kind != ArtboardKind::Variant && !of_variant(board),
    };
    Ok(boards.iter().filter(is_in).cloned().collect())
}

/// The acceptance lines given, by artboard.
fn acceptance(
    args: &Value,
    boards: &[Artboard],
) -> Result<BTreeMap<String, Vec<String>>, ToolError> {
    let given = match &args["acceptance"] {
        Value::Null => return Ok(BTreeMap::new()),
        Value::Object(given) => given,
        _ => return err("`acceptance` has a list of sentences for each artboard id."),
    };
    let mut out = BTreeMap::new();
    for (id, lines) in given {
        if !boards.iter().any(|board| board.id == *id) {
            return err(format!("`{id}` in `acceptance` is not an artboard of this hand-off."));
        }
        let lines: Option<Vec<String>> = lines
            .as_array()
            .and_then(|lines| lines.iter().map(|text| text.as_str().map(line)).collect());
        let Some(mut lines) = lines else {
            return err(format!("`acceptance` for `{id}` is a list of sentences."));
        };
        lines.retain(|text| !text.is_empty());
        if lines.len() > MAX_LINES || lines.iter().any(|text| text.chars().count() > MAX_LINE) {
            return err(format!(
                "`{id}` can have {MAX_LINES} lines of acceptance, of {MAX_LINE} characters each."
            ));
        }
        out.insert(id.clone(), lines);
    }
    Ok(out)
}

/// Whether code can import from `package` as it is written.
fn check_package(package: &str) -> Result<(), String> {
    let plain = |c: char| c.is_ascii_alphanumeric() || "@/._-~#".contains(c);
    let fits = !package.is_empty()
        && package.len() <= 200
        && package.chars().all(plain)
        && !package.starts_with(['.', '/']);
    match fits {
        true => Ok(()),
        false => Err(format!(
            "`{package}` is not the name of a package or an alias, such as `@acme/ui` or `@/components/ui`."
        )),
    }
}

/// `text` without its comments. It is for a list of names, which holds no strings.
fn uncommented(mut text: &str) -> String {
    let mut out = String::new();
    while let Some(at) = text.find("//").into_iter().chain(text.find("/*")).min() {
        out.push_str(&text[..at]);
        out.push(' ');
        let end = if text[at..].starts_with("//") { "\n" } else { "*/" };
        text = text[at + 2..].split_once(end).map_or("", |(_, rest)| rest);
    }
    out + text
}

/// The artboard's code with the kit imported from `package`, and every name it takes from the kit, types
/// too.
fn import_from(id: &str, source: &str, package: &str) -> (String, BTreeSet<String>) {
    let quoted = source.match_indices("@kit").map(|(at, _)| at).filter(|at| {
        let quote = source[..*at].chars().next_back().filter(|c| ['\'', '"'].contains(c));
        quote.is_some_and(|quote| source[at + "@kit".len()..].starts_with(quote))
    });
    let places = code::names_module(id, source, "@kit", quoted.collect());
    let word = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
    let mut names = BTreeSet::new();
    for at in &places {
        // `{ Text, type Tone } from '@kit'`, and `import('@kit').Tone`.
        let before = source[..at - 1].trim_end().strip_suffix("from").map(str::trim_end);
        let list = before.and_then(|before| before.strip_suffix('}')?.rsplit_once('{'));
        for one in uncommented(list.map_or("", |(_, list)| list)).split(',') {
            let one = one.trim();
            let one = one.strip_prefix("type ").unwrap_or(one);
            names.extend(one.split_whitespace().next().map(String::from));
        }
        let after = source[at + "@kit".len() + 1..].trim_start().strip_prefix(')');
        let member =
            after.and_then(|after| after.trim_start().strip_prefix('.')).map(str::trim_start);
        let name = member.and_then(|member| member.split(|c| !word(c)).next());
        names.extend(name.filter(|name| !name.is_empty()).map(String::from));
    }
    let mut out = source.to_string();
    for at in places.into_iter().rev() {
        out.replace_range(at..at + "@kit".len(), package);
    }
    (out, names)
}

/// What a tweak is now: the value chosen when the control still offers it, and else its default.
/// `valueOf` in `canvas/src/tweaks.ts` does the same.
fn value_of(tweak: &Value, chosen: Option<&Value>) -> Value {
    let default = &tweak["value"];
    let Some(chosen) = chosen else { return default.clone() };
    let number = |key: &str| tweak[key].as_f64();
    match tweak["type"].as_str() {
        Some("slider") => match (chosen.as_f64(), number("min"), number("max")) {
            (Some(n), Some(min), Some(max)) => {
                // Where the slider can stand.
                let usual = || code::step_for(min, max, default.as_f64().unwrap_or(min));
                let step = number("step").unwrap_or_else(usual);
                let last = ((max - min) / step + 1e-6).floor();
                let at = min + ((n - min) / step).round().clamp(0.0, last) * step;
                json!((at * 1e9).round() / 1e9)
            }
            _ => default.clone(),
        },
        Some("select") => {
            let same = |option: &&Value| match (option.as_f64(), chosen.as_f64()) {
                (Some(a), Some(b)) => a == b,
                _ => *option == chosen,
            };
            let options = tweak["options"].as_array();
            options.and_then(|o| o.iter().find(same)).unwrap_or(default).clone()
        }
        Some("color") if chosen.is_string() => chosen.clone(),
        Some("toggle") if chosen.is_boolean() => chosen.clone(),
        _ => default.clone(),
    }
}

fn values(compiled: &Compiled, chosen: Option<&BTreeMap<String, Value>>) -> Vec<Chosen> {
    let shown = compiled.tweaks.iter().filter(|t| code::tweak_problem(&t.name, &t.value).is_none());
    shown
        .map(|tweak| Chosen {
            prop: tweak.name.clone(),
            label: tweak.value["label"].as_str().map_or_else(|| tweak.name.clone(), line),
            value: value_of(&tweak.value, chosen.and_then(|chosen| chosen.get(&tweak.name))),
            default: tweak.value["value"].clone(),
        })
        .collect()
}

impl Record {
    /// The acceptance it holds, by artboard.
    fn acceptance(&self) -> BTreeMap<String, Vec<String>> {
        let here = self.artboards.iter().map(|s| (s.id.clone(), s.acceptance.clone()));
        let mut all = self.kept_acceptance.clone();
        all.extend(here.filter(|(_, lines)| !lines.is_empty()));
        all
    }
}

impl Chosen {
    fn differs(&self) -> bool {
        written(&self.value) != written(&self.default)
    }
}

/// The code of an artboard as it is handed off, with what it cannot say about itself on top.
fn component(code: &str, screen: &Screen) -> String {
    let size = format!("{} × {}", number(screen.width), number(screen.height));
    let mut out =
        format!("// {}, {size}. ../README.md says how to build from this.\n", line(&screen.name));
    let set: Vec<String> = screen
        .values
        .iter()
        .filter(|chosen| chosen.differs())
        .map(|chosen| format!("{} = {}", chosen.prop, line(&written(&chosen.value))))
        .collect();
    if !set.is_empty() {
        let _ = writeln!(
            out,
            "// Chosen on the canvas, in place of the defaults below: {}.",
            set.join(", ")
        );
    }
    out + "\n" + code
}

/// An element in words, such as `Button "Review"`.
fn in_words(elements: &[Value], id: &str) -> Option<String> {
    let element = elements.iter().find(|element| element["id"] == id)?;
    let name = element["name"].as_str()?;
    let text: String =
        line(element["text"].as_str().unwrap_or_default()).chars().take(60).collect();
    Some(if text.is_empty() { name.to_string() } else { format!("{name} \"{text}\"") })
}

fn link(flow: &Flow, elements: &[Value]) -> Link {
    let element = flow.from.element.clone();
    Link {
        from: flow.from.artboard.clone(),
        what: element.as_deref().and_then(|id| in_words(elements, id)),
        element,
        to: flow.to.clone(),
        trigger: json!(flow.trigger),
        delay: flow.delay.filter(|_| flow.trigger == Trigger::Delay),
        transition: json!(flow.transition),
    }
}

/// `Record::links` in words, from the screen they start on.
fn says(link: &Link, title: impl Fn(&str) -> String) -> String {
    let on = match (&link.element, &link.what) {
        (Some(id), Some(what)) => format!("{what} (`{id}`)"),
        (Some(id), None) => format!("`{id}`"),
        _ => "the whole screen".to_string(),
    };
    let when = match link.trigger.as_str() {
        Some("click") => format!("A click on {on}"),
        Some("hover") => format!("Pointing at {on}"),
        Some("delay") => {
            format!("After {} ms, the screen", number(link.delay.unwrap_or_default()))
        }
        other => format!("`{}` on {on}", other.unwrap_or_default()),
    };
    let how = match link.transition.as_str() {
        None | Some("instant") => String::new(),
        Some(how) => format!(", with the transition `{how}`"),
    };
    format!("{when} opens {}{how}.", title(&link.to))
}

/// Read the kit of a design: what to import it from, and its files when no package has it.
fn kit_parts(
    module: &DesignModule,
    design: &Design,
    package: Option<&str>,
) -> Result<KitParts, String> {
    let kit = module.kits.bundle(&design.manifest.kit)?;
    let text = |key: &str| kit[key].as_str().unwrap_or_default().to_string();
    let drawn = module.kits.for_design(&design.manifest.kit).0.ok();
    // A kit can say which package its components are in. One with only a look has none of its own.
    let own = drawn.as_ref().filter(|drawn| !drawn.borrows()).and_then(|drawn| {
        let json = std::fs::read(drawn.kit.dir.join("kit.json")).ok()?;
        let json: Value = serde_json::from_slice(&json).ok()?;
        json["components"]["package"].as_str().map(String::from)
    });
    let package = package.map(String::from).or(own);
    if let Some(package) = &package {
        check_package(package)?;
    }
    let mut files = Vec::new();
    if package.is_none() {
        files.push(("kit/kit.js".to_string(), text("module").into_bytes()));
        files.push(("kit/kit.css".into(), text("css").into_bytes()));
        let page = format!("{}\n{}", crate::look::LINKS, crate::look::under());
        files.push(("kit/page.css".into(), page.into_bytes()));
        files
            .push(("kit/catalog.json".into(), pretty(&json!({ "components": kit["components"] }))));
        let guide = drawn.as_ref().and_then(|d| d.kit.file(d.kit.guide.as_ref()?));
        if let Some(guide) = guide.and_then(|file| std::fs::read(file).ok()) {
            files.push(("kit/guide.md".into(), guide));
        }
    }
    let components = kit["components"].as_object().into_iter().flatten();
    Ok(KitParts {
        reference: KitRef {
            id: text("id"),
            name: text("name"),
            version: text("version"),
            import: package.unwrap_or_else(|| OWN_KIT.into()),
        },
        files,
        names: components.map(|(name, _)| name.clone()).collect(),
        problem: kit["problem"].as_str().map(String::from),
    })
}

/// Types for the kit's built components, `names`, so a project in TypeScript can import them. What else is
/// `taken` from the kit is a type.
fn kit_types(names: &BTreeSet<String>, taken: &BTreeSet<String>) -> String {
    let plain = |name: &&String| {
        name.starts_with(|c: char| c.is_ascii_alphabetic())
            && name.chars().all(|c| c.is_ascii_alphanumeric())
            && *name != "default"
    };
    let mut out =
        "// The built kit has no types of its own. catalog.json has the props of each component.\n"
            .to_string();
    for name in names.iter().filter(plain) {
        let _ = writeln!(out, "export const {name}: any;");
    }
    for name in taken.difference(names).filter(plain) {
        let _ = writeln!(out, "export type {name} = any;");
    }
    out
}

fn pretty(value: &impl Serialize) -> Vec<u8> {
    let mut bytes = serde_json::to_vec_pretty(value).unwrap_or_default();
    bytes.push(b'\n');
    bytes
}

/// Compile the artboards. Gives those with something on them and the ids of the empty ones, or what is
/// wrong with the ones that do not compile.
fn compiled(
    root: &Path,
    folder: &Path,
    design: &Design,
    boards: Vec<Artboard>,
) -> Result<(Vec<Ready>, Vec<String>), String> {
    let (mut all, mut empty, mut broken) = (Vec::new(), Vec::new(), Vec::new());
    for board in boards {
        let source = design.sources.get(&board.id).cloned().unwrap_or_default();
        if source.trim().is_empty() || source.trim() == empty_source(&board.id).trim() {
            empty.push(board.id);
            continue;
        }
        let checked = code::check(root, folder, &board.id, &source);
        match (checked.compiled, checked.errors.first()) {
            (Some(compiled), None) => all.push(Ready { board, source, compiled }),
            (_, error) => {
                let why = error.map(ToString::to_string).unwrap_or_default();
                broken.push(format!("`{}`: {why}", board.id));
            }
        }
    }
    match broken.is_empty() {
        true => Ok((all, empty)),
        false => Err(format!(
            "Fix the artboards that do not compile before the hand-off. {}",
            broken.join("\n")
        )),
    }
}

/// The files of the app that an artboard imports, by their path from the root of the project.
fn from_app(compiled: &Compiled) -> Vec<String> {
    let imported = compiled.imports.iter().filter_map(|import| import.from.as_deref());
    let files: BTreeSet<_> = imported.filter_map(|from| from.strip_prefix(PREFIX)).collect();
    files.into_iter().map(String::from).collect()
}

/// Take in the files of the design that its artboards import or name. Gives those that are named as text,
/// by artboard: the canvas finds them, and a product does not.
fn assets(
    root: &Path,
    folder: &Path,
    design: &Design,
    all: &[Ready],
    files: &mut Files,
) -> Result<BTreeMap<String, Vec<String>>, String> {
    let mut by_name = BTreeMap::new();
    for ready in all {
        let chosen = json!(design.manifest.tweaks.get(&ready.board.id)).to_string();
        let imported = ready.compiled.imports.iter().filter_map(|import| import.from.as_deref());
        let named = crate::look::named(
            folder,
            &[&code::without_app(&ready.compiled.code), &chosen],
            |file| media_type(file).is_some(),
            u64::MAX,
        );
        if !named.is_empty() {
            by_name.insert(ready.board.id.clone(), named.clone());
        }
        let sources = imported.filter_map(|from| from.strip_prefix("../")).map(String::from);
        for src in sources.chain(named) {
            let Some(file) = asset(root, folder, &src) else { continue };
            if !files.contains_key(&src) {
                let bytes = std::fs::read(&file);
                files.insert(
                    src.clone(),
                    bytes.map_err(|e| format!("Could not read `{src}`: {e}"))?,
                );
            }
        }
    }
    Ok(by_name)
}

/// The last hand-off in a folder. None for a new or empty folder.
fn last(to: &Path, path: &str) -> Result<Option<Record>, String> {
    let empty = std::fs::read_dir(to).map_or(true, |mut entries| entries.next().is_none());
    if empty {
        return Ok(None);
    }
    let taken = "Give an empty folder in `to`.";
    let record = std::fs::read(to.join(RECORD)).ok();
    let record: Option<Record> = record.and_then(|bytes| serde_json::from_slice(&bytes).ok());
    match record {
        None => Err(format!("`{}` holds something else. {taken}", to.display())),
        Some(record) if record.design != path => {
            Err(format!("`{}` holds the hand-off of `{}`. {taken}", to.display(), record.design))
        }
        Some(record) => Ok(Some(record)),
    }
}

/// The file `name` of the hand-off in `to`, when the name is a plain one and leads nowhere else.
fn file_in(to: &Path, name: &str) -> Option<PathBuf> {
    let plain = name.split('/').all(|part| !["", ".", ".."].contains(&part));
    let file = to.join(name);
    (plain && !name.contains('\\') && inside(to, &file)).then_some(file)
}

/// Write the files, and take away what the last hand-off had and this one has not. Nothing is written
/// when somebody's changes would be lost, unless `replace` says so.
fn write(
    to: &Path,
    files: &Files,
    mut record: Record,
    last: Option<Record>,
    replace: bool,
) -> Result<Record, String> {
    let (now, before) = last.map(|last| (last.files, last.replaces)).unwrap_or_default();
    let ours = |name: &str, there: &str| {
        [&now, &before].iter().any(|files| files.get(name).is_some_and(|hash| hash == there))
    };
    let names: BTreeSet<&String> = files
        .keys()
        .chain(now.keys())
        .chain(before.keys())
        .filter(|name| *name != RECORD)
        .collect();
    std::fs::create_dir_all(to).map_err(|e| format!("Could not make the folder: {e}"))?;
    let (mut changed, mut gone, mut there) = (Vec::new(), Vec::new(), BTreeMap::new());
    for name in names {
        let Some(file) = file_in(to, name) else {
            return Err(format!(
                "`{name}` in the hand-off's folder leads out of it. Take it away."
            ));
        };
        if let Ok(bytes) = std::fs::read(&file) {
            let hash = hash(&bytes);
            if files.get(name) != Some(&bytes) && !ours(name, &hash) {
                changed.push(format!("`{name}`"));
            }
            there.insert(name.clone(), hash);
        }
        if !files.contains_key(name) {
            gone.push(file);
        }
    }
    if !changed.is_empty() && !replace {
        return Err(format!(
            "Somebody changed {} since the last hand-off. Pass `replace` to write over that, or another folder in `to`.",
            changed.join(", ")
        ));
    }
    let put = |name: &str, bytes: &[u8]| {
        write_atomic(&to.join(name), bytes).map_err(|e| format!("Could not write `{name}`: {e}"))
    };
    // First and last, so that one that stops halfway is known for what it is.
    record.replaces = there;
    put(RECORD, &pretty(&record))?;
    for file in gone {
        let _ = std::fs::remove_file(file);
    }
    for (name, bytes) in files {
        put(name, bytes)?;
    }
    record.replaces.clear();
    put(RECORD, &pretty(&record))?;
    Ok(record)
}

/// How to build from the hand-off, for whoever opens the folder: a session of Claude Code without this
/// plugin, or a person.
fn readme(record: &Record) -> String {
    let title = |id: &str| match record.artboards.iter().find(|screen| screen.id == id) {
        Some(screen) => line(&screen.name),
        None => format!("`{id}`, which is not in this hand-off"),
    };
    let kit = &record.kit;
    let name = line(&kit.name);
    let mut out = format!(
        "# {}: hand-off\n\nA finished design, to be built into the product. Every screen is a React component that already\nworks, so build from the code in `screens/` and use the pictures to check the result. The design itself\nis in `{}`, and this folder is written from it.\n\n## How to build it\n\n1. **Look at the product first.** Find where its screens, routes, data and tests are, and do it the way\n   they do.\n",
        line(&record.title),
        record.design
    );
    let kit_step = if kit.import == OWN_KIT {
        format!(
            "2. **Settle the components.** The screens use the {name} kit, version {}, and no package was named for\n   it, so `kit/` has it built. Where the product has the same component, use the product's. For the rest\n   copy `kit/kit.js`, `kit/kit.css` and `kit/kit.d.ts`, load the stylesheet once, and set\n   `data-kit=\"{}\"` on the `<html>` element. `data-theme=\"dark\"` beside it gives the dark theme.\n   `kit/page.css` is the little the canvas puts under a screen, with the page's font and background: take\n   from it what the product does not set. Read `kit/catalog.json` for the components and their props;\n   `kit.js` and `kit.css` are large and say nothing more.\n",
            kit.version, kit.id
        )
    } else {
        format!(
            "2. **Settle the components.** The screens use the {name} kit, version {}, and import it from\n   `{}`. Install it if the product does not have it, and load its styles as it asks.\n",
            kit.version, kit.import
        )
    };
    out += &kit_step;
    if !record.packages.is_empty() {
        let list: Vec<String> =
            record.packages.iter().map(|(name, version)| format!("`{name}@{version}`")).collect();
        let _ = writeln!(
            out,
            "   The screens also import from these packages, so install the ones the product does not have: {}.",
            list.join(", ")
        );
    }
    out += "3. **Move the screens in.** Keep their layout, words and components, and split them where the product\n   would. Colors, sizes and spaces stay the kit's variables, such as `var(--color-accent)`.\n4. **Take out what is only for the canvas.** Write each chosen value where its prop is used and drop the\n   prop and the `tweaks` export. Drop `data-dc-id` once the links are made.\n5. **Put in real data and behaviour.** The data in the code is sample data. A state is the same screen in\n   another situation, so make it one component that decides, not a second page.\n6. **Make the links** with the product's own navigation. Going back to the screen a person came from\n   plays the transition in reverse.\n7. **Check each screen** at its size against its pictures, in both themes, and against its list\n   below. The pictures are not drawn by a browser, so text can sit a pixel or two apart. Where a picture\n   and the code disagree, the code is right.\n\n`handoff.json` has all of this as data. Delete this folder when the feature is built.\n\n## Screens\n";
    let own: Vec<&Screen> = record.artboards.iter().collect();
    for screen in own {
        let _ = write!(out, "\n### {}\n\n", line(&screen.name));
        let size = format!("{} × {}", number(screen.width), number(screen.height));
        let _ = writeln!(out, "- Code: `{}`, {size}", screen.code);
        if screen.pictures.is_empty() {
            out += "- Picture: there is none, so run the code to see it\n";
        } else {
            let list: Vec<String> = screen
                .pictures
                .iter()
                .rev()
                .map(|(theme, file)| format!("`{file}` ({theme})"))
                .collect();
            let _ = writeln!(out, "- Pictures: {}", list.join(", "));
        }
        if screen.kind == ArtboardKind::State {
            let state = screen.state.as_deref().unwrap_or("another state");
            let of = screen.of.as_deref().map(title).unwrap_or_else(|| "a screen".into());
            let _ = writeln!(out, "- This is {of} in the state `{}`", line(state));
        }
        if screen.wireframe {
            out += "- Drawn as a wireframe: take its structure and words, and ask how it should look\n";
        }
        let is_state = |s: &&Screen| {
            s.kind == ArtboardKind::State && s.of.as_deref() == Some(screen.id.as_str())
        };
        let states: Vec<String> = record
            .artboards
            .iter()
            .filter(is_state)
            .map(|s| format!("`{}` in `{}`", line(s.state.as_deref().unwrap_or(&s.name)), s.code))
            .collect();
        if !states.is_empty() {
            let _ = writeln!(out, "- States: {}", states.join(", "));
        }
        if !screen.missing_states.is_empty() {
            let list = screen.missing_states.iter().map(|s| format!("`{}`", line(s)));
            let list: Vec<String> = list.collect();
            let _ = writeln!(
                out,
                "- States nobody has drawn: {}. Build them in the same manner, and say that you did",
                list.join(", ")
            );
        }
        for chosen in &screen.values {
            let was = match chosen.differs() {
                true => format!(", and not {} as in the code", line(&written(&chosen.default))),
                false => String::new(),
            };
            let value = line(&written(&chosen.value));
            let _ = writeln!(out, "- {} (`{}`): {value}{was}", chosen.label, chosen.prop);
        }
        for link in record.links.iter().filter(|link| link.from == screen.id) {
            let _ = writeln!(out, "- {}", says(link, title));
        }
        if !screen.from_app.is_empty() {
            let list = screen.from_app.iter().map(|file| format!("`{file}`"));
            let _ = writeln!(
                out,
                "- Uses these files of the app as they are, by their path from the root of the project after `@repo/`. Import them the way the app does, and do not build them again: {}",
                list.collect::<Vec<_>>().join(", ")
            );
        }
        if !screen.files_by_name.is_empty() {
            let list = screen.files_by_name.iter().map(|file| format!("`{file}`"));
            let _ = writeln!(
                out,
                "- The code names these files as text, which only the canvas understands. Import them, or put them where the product serves files: {}",
                list.collect::<Vec<_>>().join(", ")
            );
        }
        for open in &screen.open {
            let _ = writeln!(out, "- Still open in the design: {}", line(open));
        }
        if !screen.acceptance.is_empty() {
            out += "\nDone when:\n\n";
            for text in &screen.acceptance {
                let _ = writeln!(out, "- [ ] {text}");
            }
        }
    }
    if !record.decisions.is_empty() {
        out +=
            "\n## What was decided\n\nOldest first, so a later one counts over an earlier one.\n\n";
        for decision in &record.decisions {
            let _ = writeln!(out, "- {decision}");
        }
    }
    if !record.notes.is_empty() {
        out += "\n## Notes from the canvas\n\n";
        for note in &record.notes {
            let _ = writeln!(out, "- {note}");
        }
    }
    out
}

impl DesignModule {
    pub(crate) async fn handoff(
        &self,
        path: &str,
        live: &LiveDoc,
        args: &Value,
    ) -> Result<Value, ToolError> {
        let design = Arc::new(self.design(live)?);
        let boards = chosen(&design, args)?;
        let given = acceptance(args, &boards)?;
        let folder_name = path.rsplit('/').next().unwrap_or("design");
        let at = match arg_opt_str(args, "to") {
            Some(to) => design_path(to)?,
            None => format!("handoff/{folder_name}"),
        };
        let to = self.root.join(&at);
        if !inside(&self.root, &to) {
            return err("`to` must be a folder in the project.");
        }
        let package = arg_opt_str(args, "package").map(|p| p.trim().to_string());
        let (module, of, own, dir) = (self.clone(), path.to_string(), design.clone(), to.clone());
        let read = blocking(move || {
            // Before the pictures, which take their time.
            let last = last(&dir, &of)?;
            let folder = module.root.join(&of);
            let (all, empty) = compiled(&module.root, &folder, &own, boards)?;
            if all.is_empty() {
                return Err("There is nothing on these artboards yet.".to_string());
            }
            let mut files = Files::new();
            let named_files = assets(&module.root, &folder, &own, &all, &mut files)?;
            let kit = kit_parts(&module, &own, package.as_deref())?;
            Ok((last, all, empty, files, named_files, kit))
        });
        let (last, all, empty, mut files, mut named_files, mut kit) =
            read.await?.map_err(ToolError::new)?;
        let check::Report { findings, problem, .. } = self.check_design(path, live, None).await?;

        let mut out = json!({ "folder": at, "read_first": format!("{at}/README.md") });
        let (pictures, without) = self.pictures(path, &design, &all, &mut files).await;
        let mut acceptance = last.as_ref().map(Record::acceptance).unwrap_or_default();
        acceptance.extend(given);
        acceptance.retain(|id, lines| !lines.is_empty() && design.manifest.artboard(id).is_some());
        let (mut screens, mut types) = (Vec::new(), BTreeSet::new());
        for ready in &all {
            let Artboard { id, name, kind, of, state, width, height, fidelity, .. } = &ready.board;
            let mine: Vec<&Finding> =
                findings.iter().filter(|f| f.artboard.as_ref() == Some(id)).collect();
            let screen = Screen {
                id: id.clone(),
                name: name.clone(),
                kind: kind.clone(),
                of: of.clone(),
                state: state.clone(),
                width: *width,
                height: *height,
                wireframe: *fidelity == Fidelity::Wireframe,
                code: format!("screens/{id}.tsx"),
                pictures: pictures.get(id).cloned().unwrap_or_default(),
                missing_states: mine.iter().flat_map(|f| f.missing.clone()).collect(),
                values: values(&ready.compiled, design.manifest.tweaks.get(id)),
                acceptance: acceptance.remove(id).unwrap_or_default(),
                files_by_name: named_files.remove(id).unwrap_or_default(),
                from_app: from_app(&ready.compiled),
                open: mine
                    .iter()
                    .filter(|f| f.missing.is_empty())
                    .map(|f| f.message.clone())
                    .collect(),
            };
            let import = &kit.reference.import;
            let (code, taken) = import_from(id, &ready.source, import);
            types.extend(taken);
            let code = component(&code, &screen);
            files.insert(screen.code.clone(), code.into_bytes());
            let names = ready.compiled.imports.iter().filter(|i| i.from.as_deref() == Some("@kit"));
            kit.names.extend(names.flat_map(|i| &i.names).map(|name| name.name.clone()));
            screens.push(screen);
        }
        if !kit.files.is_empty() {
            files.insert("kit/kit.d.ts".into(), kit_types(&kit.names, &types).into_bytes());
            files.extend(kit.files);
        }
        let elements: BTreeMap<&str, Vec<Value>> = all
            .iter()
            .map(|r| {
                (r.board.id.as_str(), code::elements(&r.board.id, &r.source).unwrap_or_default())
            })
            .collect();
        let flows = design.manifest.flows.iter();
        let links =
            flows.filter_map(|flow| Some(link(flow, elements.get(flow.from.artboard.as_str())?)));
        let imports =
            all.iter().flat_map(|r| &r.compiled.imports).filter_map(|i| i.from.as_deref());
        let packages = imports.filter_map(libraries::package);
        let packages = packages.map(|(name, version)| (name.into(), version.into())).collect();
        // One in the usual words for its state only says that the review went on.
        let usual = |d: &&Decision| d.state.as_ref().is_some_and(|s| review::says(s) == d.decision);
        let decisions = design.review.decisions.iter().filter(|d| !usual(d));
        let decisions = decisions.map(|d| line(&d.decision)).filter(|text| !text.is_empty());
        let notes = design.manifest.notes.iter().map(|note| line(&note.text));
        let mut record = Record {
            version: 1,
            design: path.to_string(),
            title: design.manifest.title.clone(),
            kit: kit.reference,
            links: links.collect(),
            packages,
            decisions: decisions.collect(),
            notes: notes.filter(|text| !text.is_empty()).collect(),
            artboards: screens,
            kept_acceptance: acceptance,
            files: BTreeMap::new(),
            replaces: BTreeMap::new(),
        };
        files.insert("README.md".into(), readme(&record).into_bytes());
        record.files = files.iter().map(|(name, bytes)| (name.clone(), hash(bytes))).collect();
        let mut names: Vec<String> = files.keys().cloned().collect();
        names.push(RECORD.into());
        let replace = args["replace"] == true;
        let record = blocking(move || write(&to, &files, record, last, replace)).await?;
        let record = record.map_err(ToolError::new)?;

        let ids = |wanted: &dyn Fn(&Screen) -> bool| -> Vec<&str> {
            record.artboards.iter().filter(|s| wanted(s)).map(|s| s.id.as_str()).collect()
        };
        let is_in = |id: &str| record.artboards.iter().any(|s| s.id == id);
        let mut open = Map::new();
        let mut say = |key: &str, value: Value| {
            if value.as_array().is_none_or(|list| !list.is_empty()) {
                open.insert(key.into(), value);
            }
        };
        let theirs: Vec<&Finding> =
            findings.iter().filter(|f| f.artboard.as_deref().is_some_and(is_in)).collect();
        say("findings", json!(theirs));
        let review = &design.review;
        if !review.is_blank() && review.state != ReviewState::Approved {
            say("not_approved", json!(format!("The design is {}.", review.state.says())));
        }
        let suggested: BTreeSet<&str> =
            design.suggestions.values().map(|s| s.artboard.as_str()).collect();
        say("suggestions_not_decided", json!(suggested));
        let threads = design.threads.iter().filter(|(_, t)| {
            let design_model::Anchor { artboard, artboards, .. } = &t.anchor;
            let on = artboards.iter().any(|id| is_in(id)) || artboard.as_deref().is_none_or(is_in);
            t.status == Status::Open && on
        });
        say("comments_not_resolved", json!(threads.map(|(id, _)| id).collect::<Vec<_>>()));
        say("wireframes", json!(ids(&|s| s.wireframe)));
        say(
            "without_acceptance",
            json!(ids(&|s| s.acceptance.is_empty() && s.kind != ArtboardKind::State)),
        );
        say("empty_left_out", json!(empty));
        say("without_picture", json!(without));
        let mut problems: Vec<String> = kit.problem.into_iter().collect();
        problems.extend(problem.filter(|problem| !problems.contains(problem)));
        if !problems.is_empty() {
            say("kit_problem", json!(problems.join(" ")));
        }
        out["files"] = json!(names);
        out["kit_from"] = json!(record.kit.import);
        if !open.is_empty() {
            out["open"] = Value::Object(open);
        }
        Ok(out)
    }

    /// Draw every artboard, in both themes. Gives the files by artboard and theme,
    /// and why an artboard has none.
    async fn pictures(
        &self,
        path: &str,
        design: &Arc<Design>,
        all: &[Ready],
        files: &mut Files,
    ) -> (BTreeMap<String, BTreeMap<String, String>>, Vec<Value>) {
        let mut drawing = Vec::new();
        for ready in all {
            for theme in ["light", "dark"] {
                let (module, path) = (self.clone(), path.to_string());
                let (design, board) = (design.clone(), ready.board.clone());
                let task = tokio::spawn(async move {
                    module.shown(&path, &design, &board, theme == "dark").await
                });
                drawing.push((ready.board.id.clone(), theme, task));
            }
        }
        let (mut out, mut without) = (BTreeMap::<String, BTreeMap<_, _>>::new(), Vec::new());
        for (id, theme, task) in drawing {
            match task.await.map_err(|e| ToolError::new(e.to_string())).flatten() {
                Ok(png) => {
                    let name = format!("pictures/{theme}/{id}.png");
                    files.insert(name.clone(), png);
                    out.entry(id).or_default().insert(theme.to_string(), name);
                }
                Err(why) => {
                    without.push(json!({ "artboard": id, "theme": theme, "why": why.0 }));
                }
            }
        }
        (out, without)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_imports_of_the_kit_are_renamed() {
        let source = "import type { Tone } from '@kit';\nimport { useState } from 'react';\nimport {\n  Text,\n  Button as B,\n} from \"@kit\";\nexport { Row } from '@kit';\n\n/* ünï 🙂 */ import * as Kit from '@kit';\nexport default () => <Text title=\"@kit\">{'@kit'} from '@kit'</Text>;\n";
        let (out, names) = import_from("a", source, "@acme/ui");
        assert_eq!(names, BTreeSet::from(["Button", "Row", "Text", "Tone"].map(String::from)));
        assert_eq!(out.matches("@acme/ui").count(), 4, "{out}");
        assert!(out.ends_with("<Text title=\"@kit\">{'@kit'} from '@kit'</Text>;\n"), "{out}");
        assert_eq!(out.replace("@acme/ui", "@kit"), source);
    }

    #[test]
    fn types_come_from_the_package_too() {
        let source = "import type {\n  Tone, // one of (a, b); it's = to a colour\n  /* how big, */ Size,\n} from '@kit';\nimport { Text, type Align } from '@kit';\ntype Props = { row?: import('@kit').RowProps; all?: typeof import(\"@kit\") };\n// from '@acme/other'\nexport default (p: Props & { tone?: Tone; size?: Size; align?: Align }) => <Text>{p.tone}</Text>;\n";
        let (out, names) = import_from("a", source, "@acme/ui");
        assert_eq!(
            names,
            BTreeSet::from(["Align", "RowProps", "Size", "Text", "Tone"].map(String::from))
        );
        assert!(!out.contains("@kit"), "{out}");
        assert_eq!(out.replace("@acme/ui", "@kit"), source);
    }

    #[test]
    fn a_value_is_what_the_canvas_shows() {
        let whole = json!({ "type": "slider", "min": 4, "max": 24, "value": 8 });
        let fine = json!({ "type": "slider", "min": 0, "max": 1, "value": 0.5 });
        let slider = json!({ "type": "slider", "min": 4, "max": 24, "step": 4, "value": 8 });
        let select = json!({ "type": "select", "options": ["a", 2], "value": "a" });
        for (tweak, chosen, now) in [
            (&slider, None, json!(8)),
            (&slider, Some(json!(12)), json!(12.0)),
            (&slider, Some(json!(90)), json!(24.0)),
            (&slider, Some(json!(13)), json!(12.0)),
            (&slider, Some(json!("wide")), json!(8)),
            (&whole, Some(json!(12.5)), json!(13.0)),
            (&fine, Some(json!(0.333)), json!(0.33)),
            (&select, Some(json!(2.0)), json!(2)),
            (&select, Some(json!("gone")), json!("a")),
        ] {
            assert_eq!(value_of(tweak, chosen.as_ref()), now, "{chosen:?}");
        }
    }

    #[test]
    fn a_fine_value_keeps_its_decimals() {
        let chosen = |value, default| Chosen {
            prop: "line".into(),
            label: "Line".into(),
            value: json!(value),
            default: json!(default),
        };
        assert_eq!(written(&json!(1.375)), "1.375");
        assert_eq!(written(&json!(16.0)), "16");
        assert!(chosen(0.004, 0.002).differs() && !chosen(8.0, 8.0).differs());
    }

    #[test]
    fn a_package_is_a_name_that_code_can_import() {
        for good in ["@acme/ui", "ui", "@/components/ui", "~/ui", "#ui"] {
            assert_eq!(check_package(good), Ok(()));
        }
        for bad in ["", "../ui", "/ui", "a'b", "a b", "a\nb"] {
            assert!(check_package(bad).is_err(), "{bad}");
        }
    }
}
