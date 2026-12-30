//! What an artboard's code may do, checked on top of the shared compiler.

use std::collections::{BTreeMap, BTreeSet};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::sync::Arc;

use app_code::{Bundle, Want};
use canvas_tsx::{
    CompileOptions, Compiled, Diagnostic, Diagnostics, Edit, EditError, Edited, Import,
};
use design_model::{artboard_file, is_asset};
use serde::Serialize;
use serde_json::{Value, json};

use crate::libraries;
use crate::store::asset;

/// One problem in an artboard's code, with its place in the source from line 1 and column 1.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Problem {
    pub message: String,
    pub line: usize,
    pub column: usize,
    /// The line it is on, with the place marked underneath.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub excerpt: Option<String>,
}

impl Problem {
    /// One that is about the whole file.
    fn whole(message: &str) -> Self {
        Self { message: message.into(), line: 1, column: 1, excerpt: None }
    }
}

impl std::fmt::Display for Problem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Line {}, column {}: {}", self.line, self.column, self.message)?;
        self.excerpt.iter().try_for_each(|excerpt| write!(f, "\n{excerpt}"))
    }
}

impl From<Diagnostic> for Problem {
    fn from(d: Diagnostic) -> Self {
        let Diagnostic { message, line, column, excerpt, .. } = d;
        Self { message, line, column, excerpt: Some(excerpt) }
    }
}

/// A checked artboard. One with errors has no code to run.
#[derive(Clone, Debug, Default)]
pub struct Checked {
    pub compiled: Option<Compiled>,
    pub errors: Vec<Problem>,
    pub warnings: Vec<Problem>,
    /// What it uses of the app, when it uses any.
    pub app: Option<Arc<Bundle>>,
}

impl Checked {
    /// The page's answer: the code when it can run, and what is wrong when it cannot.
    pub fn answer(self) -> Value {
        let Self { compiled, errors, warnings, app } = self;
        let (mut code, mut elements, mut tweaks) = (String::new(), vec![], vec![]);
        let mut libraries: Vec<String> = Vec::new();
        if let Some(compiled) = compiled {
            if errors.is_empty() {
                code = compiled.code + &app.map(|app| app.line()).unwrap_or_default();
            }
            let imports = compiled.imports.into_iter().filter_map(|import| import.from);
            libraries.extend(imports.filter(|from| libraries::is_library(from)));
            (elements, tweaks) = (compiled.elements, compiled.tweaks);
        }
        json!({
            "code": code,
            "elements": elements,
            "tweaks": tweaks,
            "libraries": libraries,
            "errors": errors,
            "warnings": warnings,
        })
    }
}

pub(crate) const CRASHED: &str =
    "The compiler could not work this code out. Write it another way, a part at a time.";

/// Run the compiler, which reads whatever a person or Claude wrote. A crash on one odd source is
/// that source's problem, not the engine's.
pub(crate) fn guarded<T>(work: impl FnOnce() -> T) -> Option<T> {
    catch_unwind(AssertUnwindSafe(work)).ok()
}

/// The same, where a new element with an `index` past the last one goes after the last it can follow. Whoever
/// asks may count more elements than the code around the new one has, such as those in a fragment.
pub fn edit_at_end(id: &str, source: &str, mut edits: Vec<Edit>) -> Result<Edited, Value> {
    let most = source.matches('<').count();
    for edit in &mut edits {
        if let Edit::Insert { index, .. } = edit {
            *index = (*index).min(most);
        }
    }
    loop {
        let refused = match edit(id, source, &edits) {
            Err(why) if why["reason"] == "invalid" => why,
            done => return done,
        };
        let at = refused["edit"].as_u64().and_then(|n| edits.get_mut(n as usize));
        match at {
            Some(Edit::Insert { index, .. }) if *index > 0 => *index -= 1,
            _ => return Err(refused),
        }
    }
}

/// Make direct edits in an artboard's code: all of them, or none and why, as `{ "message": … }`.
pub fn edit(id: &str, source: &str, edits: &[Edit]) -> Result<Edited, Value> {
    match guarded(|| canvas_tsx::apply_edits(&artboard_file(id), source, edits)) {
        Some(Ok(edited)) => Ok(edited),
        Some(Err(EditError::Refused(refusal))) => Err(json!(refusal)),
        Some(Err(EditError::Broken(errors))) => Err(json!({
            "message": format!("The code has to compile before an element in it can be changed. {errors}"),
        })),
        None => Err(json!({ "message": CRASHED })),
    }
}

/// The elements of an artboard's code in source order.
pub fn outline(id: &str, source: &str) -> Result<Vec<canvas_tsx::Element>, String> {
    guarded(|| canvas_tsx::outline(&artboard_file(id), source))
        .ok_or_else(|| CRASHED.to_string())?
        .map_err(|errors| errors.to_string())
}

/// The elements of an artboard's code in source order, with what Claude needs to name one.
pub fn elements(id: &str, source: &str) -> Result<Vec<Value>, String> {
    let found = outline(id, source)?;
    let describe = |e: canvas_tsx::Element| {
        let mut out = json!({ "id": e.id, "name": e.name, "line": e.line });
        if !e.texts.is_empty() {
            out["text"] = json!(e.texts.join(" … "));
        }
        if e.repeated {
            out["repeated"] = json!(true);
        }
        out
    };
    Ok(found.into_iter().map(describe).collect())
}

/// What an artboard's code writes down, for holding it to a kit. None when it cannot be read.
pub fn read(id: &str, source: &str) -> Option<canvas_tsx::Reading> {
    guarded(|| canvas_tsx::read(&artboard_file(id), source))?.ok()
}

/// The ids that are written down in an artboard's code.
pub fn pinned(id: &str, source: &str) -> BTreeSet<String> {
    let found = guarded(|| canvas_tsx::outline(&artboard_file(id), source)).and_then(Result::ok);
    found.into_iter().flatten().filter(|e| e.pinned).map(|e| e.id).collect()
}

/// Put back the ids in `wanted` that `from` had and `to` lost, on the elements that took their place,
/// so comments and flows stay on them. Gives the new source, the ids put back and the ids whose
/// element is gone.
pub fn keep_ids(
    id: &str,
    from: &str,
    to: &str,
    wanted: &BTreeSet<String>,
) -> (String, Vec<String>, Vec<String>) {
    let ids = |source: &str| -> Option<BTreeSet<String>> {
        let elements = guarded(|| canvas_tsx::outline(&artboard_file(id), source))?.ok()?;
        Some(elements.into_iter().map(|e| e.id).collect())
    };
    let (mut source, mut kept, mut gone) = (to.to_string(), vec![], vec![]);
    // With code that does not parse there is nothing to go by.
    let (Some(had), Some(has)) = (ids(from), ids(to)) else { return (source, kept, gone) };
    for lost in wanted.iter().filter(|id| had.contains(*id) && !has.contains(*id)) {
        let follow = || canvas_tsx::follow_ids(&artboard_file(id), from, &source);
        let now = guarded(follow).and_then(Result::ok).and_then(|ids| ids.get(lost).cloned());
        let pin = |now| Edit::Pin { id: now, name: Some(lost.clone()) };
        match now.and_then(|now| edit(id, &source, &[pin(now)]).ok()) {
            Some(edited) => {
                source = edited.source;
                kept.push(lost.clone());
            }
            None => gone.push(lost.clone()),
        }
    }
    (source, kept, gone)
}

/// What each id in `from` is called in `to`, for a selection to follow.
pub fn follow(id: &str, from: &str, to: &str) -> BTreeMap<String, String> {
    let ids = guarded(|| canvas_tsx::follow_ids(&artboard_file(id), from, to));
    ids.and_then(Result::ok).map(|ids| ids.into_iter().collect()).unwrap_or_default()
}

/// The elements of `to` that a change from `from` made or altered, without the ones inside another
/// that is new. Empty when either code cannot be read.
pub fn touched(id: &str, from: &str, to: &str) -> Vec<String> {
    let outline = |source: &str| {
        guarded(|| canvas_tsx::outline(&artboard_file(id), source)).and_then(Result::ok)
    };
    let (Some(old), Some(new)) = (outline(from), outline(to)) else { return Vec::new() };
    let ids = follow(id, from, to);
    let was: BTreeMap<&str, &canvas_tsx::Element> =
        old.iter().filter_map(|e| Some((ids.get(&e.id)?.as_str(), e))).collect();
    // Only how the code is laid out may differ.
    let words = |e: &canvas_tsx::Element| -> Vec<String> {
        e.texts.iter().flat_map(|t| t.split_whitespace()).map(String::from).collect()
    };
    let is_new = |id: &String| !was.contains_key(id.as_str());
    let changed = |e: &&canvas_tsx::Element| match was.get(e.id.as_str()) {
        None => !e.parent.as_ref().is_some_and(is_new),
        Some(o) => {
            (&o.name, words(o), &o.props, &o.style) != (&e.name, words(e), &e.props, &e.style)
        }
    };
    new.iter().filter(changed).map(|e| e.id.clone()).collect()
}

/// Whether the elements of this code can be read.
pub fn parses(id: &str, source: &str) -> bool {
    guarded(|| canvas_tsx::outline(&artboard_file(id), source)).is_some_and(|o| o.is_ok())
}

/// Which of the places in `at`, where `module` stands in the code, name the module it is imported from.
/// The compiler decides: another name there changes what the code imports, or, for one that is only
/// types, nothing at all. In a text it changes the text.
pub fn names_module(id: &str, source: &str, module: &str, at: Vec<usize>) -> Vec<usize> {
    let options = CompileOptions { ids: false, source_map: false, minify: false };
    let compile = |source: &str| {
        guarded(|| canvas_tsx::compile(&artboard_file(id), source, &options)).and_then(Result::ok)
    };
    let Some(before) = compile(source) else { return Vec::new() };
    // As long as the name it stands in for, so nothing else moves.
    let other = "_".repeat(module.len());
    let is_name = |at: &usize| {
        let mut changed = source.to_string();
        changed.replace_range(*at..at + module.len(), &other);
        compile(&changed).is_some_and(|after| {
            after.code == before.code
                || after.imports.iter().any(|import| import.from.as_ref() == Some(&other))
        })
    };
    at.into_iter().filter(is_name).collect()
}

/// Compile an artboard of the design in `folder`, and check what it imports and exports.
pub fn check(root: &Path, folder: &Path, id: &str, source: &str) -> Checked {
    check_with(root, id, source, |file| asset(root, folder, file).is_some())
}

/// As [`check`], for code from another version of the design, whose files are not all here now.
pub fn check_apart(root: &Path, id: &str, source: &str) -> Checked {
    check_with(root, id, source, is_asset)
}

fn check_with(root: &Path, id: &str, source: &str, has: impl Fn(&str) -> bool) -> Checked {
    let options = CompileOptions { source_map: false, ..Default::default() };
    let compiled = match guarded(|| canvas_tsx::compile(&artboard_file(id), source, &options)) {
        Some(Ok(compiled)) => compiled,
        Some(Err(Diagnostics(errors))) => {
            let errors = errors.into_iter().map(Problem::from).collect();
            return Checked { errors, ..Default::default() };
        }
        None => {
            let errors = vec![Problem::whole(CRASHED)];
            return Checked { errors, ..Default::default() };
        }
    };
    let mut errors: Vec<Problem> =
        compiled.imports.iter().filter_map(|i| check_import(&has, i)).collect();
    let (want, wrong) = app_code::wanted(&compiled.imports);
    let at = |import: &Import, message| {
        let Import { line, column, .. } = *import;
        Problem { message, line, column, excerpt: None }
    };
    errors.extend(wrong.into_iter().map(|(import, message)| at(import, message)));
    let want = still_used(want, &compiled.code);
    let mut used = None;
    // Bringing the app's files together takes longer than the rest, so not for code that cannot run.
    if errors.is_empty() && !want.is_empty() {
        match app_code::bundle(root, &want) {
            Ok(bundle) => used = Some(bundle),
            Err(troubles) => errors.extend(troubles.into_iter().filter_map(|t| {
                let import =
                    compiled.imports.iter().find(|i| i.from.as_ref() == Some(&t.import))?;
                Some(at(import, format!("`{}` cannot be drawn. {}", t.import, t.message)))
            })),
        }
    }
    if !compiled.exports.iter().any(|name| name == "default") {
        errors.push(Problem::whole(
            "An artboard needs a default export: the component that fills its frame.",
        ));
    }
    let mut warnings: Vec<Problem> = compiled.warnings.iter().cloned().map(Problem::from).collect();
    let tweaks =
        compiled.tweaks.iter().filter_map(|t| Some((&t.name, tweak_problem(&t.name, &t.value)?)));
    warnings.extend(tweaks.map(|(name, why)| {
        Problem::whole(&format!("The tweak `{name}` is not shown to the person: {why}."))
    }));
    let notes = used.iter().flat_map(|app| &app.notes);
    warnings.extend(notes.map(|note| Problem::whole(note)));
    Checked { compiled: Some(compiled), errors, warnings, app: used }
}

/// How far one step of a slider goes when its tweak does not say. `stepFor` in `canvas/src/tweaks.ts`
/// does the same.
pub fn step_for(min: f64, max: f64, value: f64) -> f64 {
    match [min, max, value].iter().all(|n| n.fract() == 0.0) && max - min > 1.0 {
        true => 1.0,
        false => 10f64.powf(((max - min) / 50.0).log10().floor()),
    }
}

/// Why the canvas cannot make a control of a tweak, when it cannot. `canvas/src/tweaks.ts` reads
/// tweaks by the same rules.
pub fn tweak_problem(name: &str, tweak: &Value) -> Option<&'static str> {
    let plain = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '$';
    if name.is_empty() || name.starts_with(|c: char| c.is_ascii_digit()) || !name.chars().all(plain)
    {
        return Some("its name cannot be the name of a prop");
    }
    if ["key", "ref", "children"].contains(&name) {
        return Some("React keeps a prop of that name to itself");
    }
    if name == "sample" {
        return Some("that prop is the set of `samples` the artboard is drawn with");
    }
    let number = |key: &str| tweak[key].as_f64();
    let value = &tweak["value"];
    match tweak["type"].as_str() {
        Some("slider") => match (number("min"), number("max"), value.as_f64()) {
            (Some(min), Some(max), Some(_)) if min >= max => {
                Some("its `min` is not below its `max`")
            }
            (Some(min), Some(max), Some(value)) if value < min || value > max => {
                Some("its `value` is not between its `min` and `max`")
            }
            (Some(min), Some(max), Some(value)) => {
                let step = match tweak.get("step") {
                    Some(step) => step.as_f64().unwrap_or_default(),
                    None => step_for(min, max, value),
                };
                let steps = (value - min) / step;
                match step > 0.0 {
                    false => Some("its `step` is not a number above 0"),
                    true if (steps - steps.round()).abs() > 1e-6 => {
                        Some("its `value` is not a whole number of steps from its `min`")
                    }
                    true => None,
                }
            }
            _ => Some("a slider needs the numbers `min`, `max` and `value`"),
        },
        Some("select") => match tweak["options"].as_array() {
            Some(options) if !options.iter().all(|o| o.is_string() || o.is_number()) => {
                Some("its `options` are not all plain words or numbers")
            }
            Some(options) if options.contains(value) => None,
            Some(_) => Some("its `value` is not one of its `options`"),
            None => Some("a select needs a list of `options`"),
        },
        Some("color") if value.is_string() => None,
        Some("color") => Some("its `value` is not a color, such as `var(--color-accent)`"),
        Some("toggle") if value.is_boolean() => None,
        Some("toggle") => Some("its `value` is not true or false"),
        _ => Some("its `type` is not `slider`, `select`, `color` or `toggle`"),
    }
}

/// Code without its imports from the app, and without the line at its end that says the same.
pub(crate) fn without_app(code: &str) -> String {
    let code = code.split("\n//# app=").next().unwrap_or_default();
    let mut parts = code.split(app_code::PREFIX);
    let first = parts.next().unwrap_or_default().to_string();
    parts.fold(first, |out, part| out + &part[part.find(['\'', '"', '`']).unwrap_or(part.len())..])
}

/// Less the names that were only types, which the compiled code no longer imports.
fn still_used(mut want: Want, code: &str) -> Want {
    if want.is_empty() {
        return want;
    }
    let Ok(now) = canvas_tsx::compile("artboard.js", code, &Default::default()) else {
        return want;
    };
    let (now, _) = app_code::wanted(&now.imports);
    want.retain(|from, names| {
        now.get(from).is_some_and(|kept| {
            names.retain(|name| kept.contains(name));
            true
        })
    });
    want
}

fn check_import(has: impl Fn(&str) -> bool, import: &Import) -> Option<Problem> {
    let message = match import.from.as_deref() {
        Some("@kit" | "react") => return None,
        // Checked by itself.
        Some(from) if from.starts_with(app_code::PREFIX) => return None,
        Some(from) if libraries::is_library(from) => return None,
        Some(from) => match from.strip_prefix("../").filter(|f| f.starts_with("assets/")) {
            Some(file) if has(file) => return None,
            Some(file) if is_asset(file) => {
                format!("There is no file `{file}` in this design.")
            }
            Some(file) => format!("`{file}` is not the plain path of a file in `assets/`."),
            None => {
                let libraries: Vec<_> =
                    libraries::names().map(|name| format!("`{name}`")).collect();
                format!(
                    "An artboard cannot import `{from}`. It can import from `@kit`, `react`, `../assets/`, for the app's own components `@repo/` and the path of a file, and these libraries: {}.",
                    libraries.join(", ")
                )
            }
        },
        None => "An artboard cannot work out what to import as it runs. Name the module.".into(),
    };
    Some(Problem { message, line: import.line, column: import.column, excerpt: None })
}
