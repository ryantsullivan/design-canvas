//! Taking elements out of a file, so that they can be inserted in another one.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use swc_common::{Span, Spanned};
use swc_ecma_ast::*;
use swc_ecma_visit::{Visit, VisitWith};

use crate::compile::imports;
use crate::data::Names;
use crate::edit::{Change, Doc, Edit, EditError, Reason, Refusal, splice, write_js};
use crate::parse::{Parsed, parse, split_bom, with_stack};
use crate::read::{bound_counts, free_names, names_used};
use crate::tree::{Attr, ID_ATTR, Tree, UnitKind, bound_names, declared_names, default_function};

/// Elements of one file as another can take them.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Copied {
    /// What they need of the file they come from, to make before the elements are inserted: imports, and
    /// the functions and values that the file declares at its top.
    pub imports: Vec<Edit>,
    /// In the order of the file.
    pub elements: Vec<CopiedElement>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedElement {
    /// Its id in the file it comes from.
    pub id: String,
    /// What to insert.
    pub jsx: String,
    /// The ids written in it, itself and what is inside, and in the code that comes along for it: what each
    /// was, and what it is now. They are new where the other file has them already.
    pub ids: BTreeMap<String, String>,
}

/// Take the elements `ids` of `source` as `into` can take them. Names of imports and written ids that `into`
/// has already become new ones. What a loop draws comes with its loop. An element that needs what the code
/// around it works out is refused.
pub fn copy_elements(
    file: &str,
    source: &str,
    ids: &[String],
    into: &str,
) -> Result<Copied, EditError> {
    copy_with(file, source, ids, into, None)
}

/// The same for elements that can also use the props of the component around them. Those come along as values
/// at the top of the file: what the code gives them, or with `sample` that one of the file's `samples`.
pub fn copy_shown(
    file: &str,
    source: &str,
    ids: &[String],
    into: &str,
    sample: Option<&str>,
) -> Result<Copied, EditError> {
    copy_with(file, source, ids, into, Some(sample))
}

/// What the props of a file's component are where nobody gives them, as declarations.
fn given(text: &str, parsed: &Parsed, sample: Option<&str>) -> Tops {
    let bound = bound_counts(&parsed.module);
    let names = Names::new(&parsed.module, |name| bound.get(name).copied().unwrap_or(0), sample);
    let one = |(index, (name, default)): (usize, (String, Option<&Expr>))| {
        let of_sample = names.stands_for(&Expr::Ident(Ident::from(name.as_str())));
        let written = match (of_sample, sample.filter(|_| name == "sample")) {
            // Never the data of another one.
            (None, Some(sample)) => Err(format!("samples[{}]", Value::from(sample))),
            (Some(data), _) => Ok(data),
            (None, None) => Ok(names.stands_for(default?).unwrap_or(Rc::new(default?.clone()))),
        };
        let value = match written {
            Ok(data) if calls_hook(&data) => return None,
            Ok(data) => text[parsed.range(data.span())].to_string(),
            Err(code) => code,
        };
        // No element in it gets an id of its own.
        if value.contains(ID_ATTR) {
            return None;
        }
        // It comes after all that it can need, which can be a prop before it.
        let at = text.len() + index;
        Some((name.clone(), vec![(at..at, format!("const {name} = {value};"))]))
    };
    props_of(parsed).into_iter().enumerate().filter_map(one).collect()
}

/// Whether code calls a hook, which only runs while a component is drawn.
fn calls_hook(expr: &Expr) -> bool {
    struct Hooks(bool);
    impl Visit for Hooks {
        fn visit_call_expr(&mut self, call: &CallExpr) {
            let name = call.callee.as_expr().and_then(|callee| match &**callee {
                Expr::Ident(name) => Some(&*name.sym),
                Expr::Member(member) => member.prop.as_ident().map(|name| &*name.sym),
                _ => None,
            });
            let after = name.and_then(|name| name.strip_prefix("use"));
            self.0 |= after.is_some_and(|rest| !rest.starts_with(|c: char| c.is_lowercase()));
            call.visit_children_with(self);
        }
    }
    let mut hooks = Hooks(false);
    expr.visit_with(&mut hooks);
    hooks.0
}

fn copy_with(
    file: &str,
    source: &str,
    ids: &[String],
    into: &str,
    shown: Option<Option<&str>>,
) -> Result<Copied, EditError> {
    let copied = with_stack(file, source, || {
        let (_, text) = split_bom(source);
        let parsed = parse(file, text)?;
        let doc = Doc { text: text.to_string(), tree: Tree::new(file, text, &parsed) };
        let (_, other) = split_bom(into);
        let there = parse(file, other)?;
        let target = Target {
            ids: Tree::new(file, other, &there)
                .nodes
                .iter()
                .filter(|n| n.pinned)
                .map(|n| n.id.clone())
                .collect(),
            names: names_used(&there.module),
            imports: named_imports(other, &there),
            tops: tops(other, &there),
        };
        let mut tops = tops(text, &parsed);
        if let Some(sample) = shown {
            for (name, code) in given(text, &parsed, sample) {
                tops.entry(name).or_insert(code);
            }
        }
        Ok(copy(&doc, named_imports(text, &parsed), tops, ids, target))
    });
    copied.map_err(EditError::Broken)?.map_err(EditError::Refused)
}

/// By what the file calls it: the module, and the name in the module.
type Imported = HashMap<String, (String, String)>;

fn named_imports(text: &str, parsed: &Parsed) -> Imported {
    let all = imports(text, parsed).into_iter().filter_map(|i| Some((i.from?, i.names)));
    all.flat_map(|(from, names)| names.into_iter().map(move |n| (n.local, (from.clone(), n.name))))
        .collect()
}

#[derive(Clone)]
struct Target {
    ids: HashSet<String>,
    names: HashSet<String>,
    imports: Imported,
    tops: Tops,
}

/// What a file declares at its top, by name: where it stands, and the code of the declaration. A value and a
/// type can share a name, and so can the parts of an interface.
type Tops = HashMap<String, Vec<(Range<usize>, String)>>;

fn tops(text: &str, parsed: &Parsed) -> Tops {
    let mut out = Tops::new();
    for item in &parsed.module.body {
        let decl = match item {
            // A type of another module comes as a declaration, since an import would look for it as the
            // code runs.
            ModuleItem::ModuleDecl(ModuleDecl::Import(import)) => {
                let (range, from) =
                    (parsed.range(import.span), import.src.value.to_string_lossy().into_owned());
                for specifier in &import.specifiers {
                    let local = specifier.local().sym.to_string();
                    let name = match specifier {
                        ImportSpecifier::Named(n) if import.type_only || n.is_type_only => {
                            match &n.imported {
                                Some(ModuleExportName::Ident(name)) => name.sym.to_string(),
                                Some(ModuleExportName::Str(_)) => continue,
                                None => local.clone(),
                            }
                        }
                        ImportSpecifier::Default(_) if import.type_only => "default".into(),
                        _ => continue,
                    };
                    let code = format!("type {local} = import({from:?}).{name};");
                    out.entry(local).or_default().push((range.start..range.start, code));
                }
                continue;
            }
            ModuleItem::Stmt(Stmt::Decl(decl)) => decl,
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(export)) => &export.decl,
            _ => continue,
        };
        let names = match decl {
            Decl::Fn(f) => vec![f.ident.sym.to_string()],
            Decl::Class(c) => vec![c.ident.sym.to_string()],
            Decl::Var(var) => bound_names(var),
            Decl::TsInterface(i) => vec![i.id.sym.to_string()],
            Decl::TsTypeAlias(t) => vec![t.id.sym.to_string()],
            _ => continue,
        };
        let range = parsed.range(decl.span());
        for name in names {
            out.entry(name).or_default().push((range.clone(), text[range.clone()].to_string()));
        }
    }
    out
}

fn refused(edit: usize, id: &str, reason: Reason, message: String) -> Refusal {
    let suggest = reason != Reason::NotFound;
    Refusal { edit, id: Some(id.to_string()), reason, message, suggest }
}

/// The tags of a drawing that a `<g>` can hold.
const DRAWN: [&str; 11] = [
    "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "image", "use",
];

/// What the copies need, as it is gathered.
#[derive(Clone)]
struct Needs<'a> {
    doc: &'a Doc,
    imported: Imported,
    tops: Tops,
    target: Target,
    imports: Vec<Edit>,
    /// What the other file calls each import, and what is declared at the top where that name was taken.
    calls: HashMap<String, String>,
    /// What is declared at the top and comes along, or is in the other file already.
    seen: HashSet<String>,
    /// Those of them whose own needs are being brought, and which of these something else goes by already.
    open: HashSet<String>,
    assumed: HashSet<String>,
    /// By where it stands, so that it keeps its order.
    declared: BTreeMap<(usize, String), String>,
    /// The ids written in what comes along, as they were and as they are now.
    ids: BTreeMap<String, String>,
}

/// A declaration as it was read, with the names it needs.
struct Part {
    parsed: Parsed,
    names: Vec<String>,
}

fn spliced(code: &str, changes: Vec<Change>) -> String {
    splice(code, changes).expect("names and ids do not overlap")
}

/// Whether a declaration gives one name, written out where it is declared.
fn one_name(module: &Module) -> bool {
    match &module.body[..] {
        [ModuleItem::Stmt(Stmt::Decl(Decl::Fn(_) | Decl::Class(_)))] => true,
        [ModuleItem::Stmt(Stmt::Decl(Decl::Var(var)))] => {
            matches!(&var.decls[..], [one] if one.name.is_ident())
        }
        _ => false,
    }
}

/// Call `name` by another one wherever it is used.
fn calling(parsed: &Parsed, name: &str, call: &str) -> Vec<Change> {
    let mut uses = Uses { name, found: vec![] };
    parsed.module.visit_with(&mut uses);
    let to = |short| if short { format!("{name}: {call}") } else { call.to_string() };
    uses.found.into_iter().map(|(span, short)| (parsed.range(span), to(short))).collect()
}

impl Needs<'_> {
    /// What the other file calls the import `name`. None when it is no import, or can be something else.
    fn import(&mut self, name: &str) -> Option<String> {
        if let Some(call) = self.calls.get(name) {
            return Some(call.clone());
        }
        let once = self.doc.tree.bound.get(name) == Some(&1);
        let (from, what) = self.imported.get(name).filter(|(_, what)| once && what != "*")?;
        let call = self.target.call(from, what, name, &self.doc.tree.bound);
        self.imports.push(Edit::Import {
            from: from.clone(),
            name: (what != "default").then(|| what.clone()),
            local: call.clone(),
        });
        self.calls.insert(name.to_string(), call.clone());
        Some(call)
    }

    /// Bring what the file declares as `name`, and what that needs. Where the other file has something else
    /// of that name, a value gets a new one. False when the other file cannot have it.
    fn declare(&mut self, name: &str) -> bool {
        if self.seen.contains(name) {
            if self.open.contains(name) {
                self.assumed.insert(name.to_string());
            }
            return true;
        }
        let Some(parts) = self.tops.get(name).cloned() else { return false };
        if self.doc.tree.bound.get(name).is_some_and(|&times| times != 1) {
            return false;
        }
        self.seen.insert(name.to_string());
        self.open.insert(name.to_string());
        let mut read = vec![];
        for (_, code) in &parts {
            let Some(part) = self.needed(code) else { return false };
            read.push(part);
        }
        self.open.remove(name);

        // Where a value and a type share the name, the code runs by the value.
        let is_type = |code: &str| code.starts_with("type ") || code.starts_with("interface ");
        let only_types = parts.iter().all(|(_, code)| is_type(code));
        let there = |needs: &Self, call: &str| {
            let has = |code: &str| {
                needs.target.tops.get(call).is_some_and(|o| o.iter().any(|(_, o)| alike(code, o)))
            };
            let codes = parts.iter().zip(&read);
            let mut codes = codes.filter(|((_, code), _)| only_types || !is_type(code));
            codes.all(|((_, code), part)| has(&spliced(code, needs.called(part, name, call))))
        };
        let mut call = name.to_string();
        let mut has = there(self, name);
        if !has && self.target.names.contains(name) {
            let simple = matches!((&parts[..], &read[..]), ([(_, code)], [part])
                if !is_type(code) && one_name(&part.parsed.module));
            if !simple || self.assumed.contains(name) {
                return false;
            }
            for n in 2.. {
                call = format!("{name}{n}");
                // Inside the copy it could mean something of the file it comes from.
                if self.doc.tree.bound.contains_key(&call) {
                    continue;
                }
                has = there(self, &call);
                if has || !self.target.names.contains(&call) {
                    break;
                }
            }
            self.calls.insert(name.to_string(), call.clone());
        }
        if has {
            return true;
        }
        self.target.names.insert(call.clone());
        for ((range, code), part) in parts.iter().zip(&read) {
            let mut changes = self.called(part, name, &call);
            let at = range.start;
            let ids = self.renamed(range).into_iter();
            changes.extend(ids.map(|(range, to)| (range.start - at..range.end - at, to)));
            self.declared.insert((at, name.to_string()), spliced(code, changes));
        }
        true
    }

    /// Bring what a declaration needs. None when that cannot come.
    fn needed(&mut self, code: &str) -> Option<Part> {
        let parsed = parse("the declaration", code).ok()?;
        // One declaration can give several names.
        self.seen.extend(declared_names(&parsed.module));
        let mut names: Vec<String> = free_names(&parsed.module).into_iter().collect();
        names.sort_unstable();
        for need in &names {
            if !self.doc.tree.bound.contains_key(need) {
                self.declare_type(need);
            } else if self.import(need).is_none() && !self.declare(need) {
                return None;
            }
        }
        Some(Part { parsed, names })
    }

    /// The changes to a declaration of `name` that is `call` in the other file, for what the other file
    /// calls by another name.
    fn called(&self, part: &Part, name: &str, call: &str) -> Vec<Change> {
        let needs =
            part.names.iter().filter_map(|n| Some((n.as_str(), self.calls.get(n)?.as_str())));
        needs
            .chain([(name, call)])
            .filter(|(name, call)| name != call)
            .flat_map(|(name, call)| calling(&part.parsed, name, call))
            .collect()
    }

    /// Bring a type, if `name` is one of the file. The code runs without it, so where the other file has
    /// another type of that name nothing is refused.
    fn declare_type(&mut self, name: &str) {
        if self.seen.contains(name) || !self.tops.contains_key(name) {
            return;
        }
        // What came along on the way to something that cannot come does not count as brought.
        let before = self.clone();
        if !self.declare(name) {
            *self = before;
        }
    }

    /// Ids of their own for the elements in a part of the file.
    fn renamed(&mut self, part: &Range<usize>) -> Vec<Change> {
        let mut out = vec![];
        for inside in self.doc.tree.nodes.iter().filter(|n| part.contains(&n.range.start)) {
            for attr in &inside.attrs {
                let Attr::Named { name, range, .. } = attr else { continue };
                if name == ID_ATTR && inside.pinned {
                    let id = self.target.fresh(&inside.id);
                    out.push((range.clone(), format!("{ID_ATTR}=\"{id}\"")));
                    self.ids.insert(inside.id.clone(), id);
                }
            }
        }
        out
    }
}

/// Whether two declarations are the same but for what taking one into another file changes: its written
/// ids and the ends of its lines.
fn alike(one: &str, other: &str) -> bool {
    let plain = |code: &str| {
        let mut out = String::new();
        let mut rest = code;
        while let Some(at) = rest.find(ID_ATTR) {
            out.push_str(&rest[..at]);
            let value = &rest[at + ID_ATTR.len()..];
            let mut quotes = value.match_indices(['"', '\'']).map(|(at, _)| at + 1).skip(1);
            rest = quotes.next().map_or("", |end| &value[end..]);
        }
        out.push_str(rest);
        out.replace('\r', "")
    };
    plain(one) == plain(other)
}

fn copy(
    doc: &Doc,
    imported: Imported,
    tops: Tops,
    ids: &[String],
    target: Target,
) -> Result<Copied, Refusal> {
    let mut nodes = vec![];
    for (index, id) in ids.iter().enumerate() {
        let node = doc.tree.find(id).ok_or_else(|| {
            let message =
                format!("No element has the id \"{id}\". The file may have changed since.");
            refused(index, id, Reason::NotFound, message)
        })?;
        nodes.push((node, index));
    }
    nodes.sort_unstable();
    nodes.dedup_by_key(|(node, _)| *node);
    let mut needs = Needs {
        doc,
        imported,
        tops,
        target,
        imports: vec![],
        calls: HashMap::new(),
        seen: HashSet::new(),
        open: HashSet::new(),
        assumed: HashSet::new(),
        declared: BTreeMap::new(),
        ids: BTreeMap::new(),
    };
    let mut found = vec![];
    for (node, index) in nodes {
        let element = &doc.tree.nodes[node];
        let refuse = |reason, message| refused(index, &element.id, reason, message);
        let free_of = |text: &str| -> Result<Vec<String>, Refusal> {
            let parsed = parse("the element", text)
                .map_err(|errors| refuse(Reason::Unproven, errors.to_string()))?;
            let free = free_names(&parsed.module);
            let ours =
                |name: &String| doc.tree.bound.contains_key(name) || needs.tops.contains_key(name);
            let mut free: Vec<_> = free.into_iter().filter(ours).collect();
            free.sort_unstable();
            Ok(free)
        };

        // What a loop tells its elements apart by says nothing about this one.
        let mut text = doc.text[element.range.clone()].to_string();
        for attr in &element.attrs {
            if let Attr::Named { name, range, .. } = attr
                && name == "key"
            {
                let at = range.start - element.range.start..range.end - element.range.start;
                text.replace_range(at.clone(), &" ".repeat(at.len()));
            }
        }
        let mut range = element.range.clone();
        let mut free = free_of(&text)?;
        // One of a loop that goes by the loop's own names comes with the whole loop.
        let known =
            |name: &String| needs.imported.contains_key(name) || needs.tops.contains_key(name);
        let slot = element.slot.filter(|slot| element.repeated && !slot.direct);
        let looped = slot
            .map(|slot| &doc.tree.containers[slot.container].units[slot.unit])
            .filter(|unit| unit.kind == UnitKind::Code && DRAWN.contains(&element.name.as_str()))
            .filter(|_| !free.iter().all(known))
            .map(|unit| unit.range.clone());
        let mut lead = 0;
        if let Some(all) = &looped {
            lead = "<g>".len();
            text = format!("<g>{}</g>", &doc.text[all.clone()]);
            range = all.clone();
            free = free_of(&text)?;
        }
        found.push((node, index, text, range, lead, free, looped));
    }
    let loops: Vec<Range<usize>> = found.iter().filter_map(|f| f.6.clone()).collect();
    let mut elements = vec![];
    let mut end = 0;
    for (node, index, text, range, lead, free, looped) in found {
        let element = &doc.tree.nodes[node];
        // It comes along with what is around it, or with the loop of another one.
        let within = |all: &Range<usize>| {
            all.contains(&element.range.start) && looped.as_ref().is_none_or(|own| own != all)
        };
        if element.range.start < end || loops.iter().any(within) {
            continue;
        }
        let refuse = |reason, message| refused(index, &element.id, reason, message);
        end = range.end;

        let mut changes: Vec<Change> = vec![];
        for name in free {
            if !doc.tree.bound.contains_key(&name) {
                needs.declare_type(&name);
                continue;
            }
            if needs.import(&name).is_none() && !needs.declare(&name) {
                let message = format!(
                    "This <{}> uses {name} from the code around it, so it cannot be copied by itself.",
                    element.name
                );
                return Err(refuse(Reason::Scope, message));
            }
            let Some(call) = needs.calls.get(&name).filter(|call| **call != name) else { continue };
            let parsed = parse("the element", &text).expect("it was parsed before");
            changes.extend(
                calling(&parsed, &name, call).into_iter().map(|(at, to)| {
                    (at.start - lead + range.start..at.end - lead + range.start, to)
                }),
            );
        }

        // Those of what came along for this one.
        let mut ids = std::mem::take(&mut needs.ids);
        for (i, inside) in doc.tree.nodes.iter().enumerate() {
            if !range.contains(&inside.range.start) {
                continue;
            }
            for attr in &inside.attrs {
                let Attr::Named { name, range, .. } = attr else { continue };
                if name == "key" && i == node && looped.is_none() {
                    changes.push(doc.drop_attr(range));
                } else if name == ID_ATTR && inside.pinned {
                    let id = needs.target.fresh(&inside.id);
                    changes.push((range.clone(), format!("{ID_ATTR}=\"{id}\"")));
                    ids.insert(inside.id.clone(), id);
                }
            }
        }
        let jsx = match looped {
            Some(_) => format!("<g>\n  {}\n</g>", doc.reindented(&range, "  ", changes)),
            None => doc.reindented(&range, "", changes),
        };
        elements.push(CopiedElement { id: element.id.clone(), jsx, ids });
    }
    let Needs { mut imports, declared, .. } = needs;
    if !declared.is_empty() {
        let code = declared.into_values().collect::<Vec<_>>().join("\n\n");
        imports.push(Edit::Declare { code });
    }
    Ok(Copied { imports, elements })
}

impl Target {
    /// What the other file calls an import, or can call it. `bound` has the names of the file it comes
    /// from: inside the copy, another name than its own could mean one of those.
    fn call(
        &mut self,
        from: &str,
        what: &str,
        name: &str,
        bound: &BTreeMap<String, usize>,
    ) -> String {
        let known = |local: &str| {
            self.imports.get(local).is_some_and(|(f, w)| (f.as_str(), w.as_str()) == (from, what))
        };
        if known(name) {
            return name.into();
        }
        let mut same: Vec<&String> =
            self.imports.keys().filter(|l| known(l) && !bound.contains_key(*l)).collect();
        same.sort_unstable();
        if let Some(local) = same.first() {
            return local.to_string();
        }
        let taken = |other: &str| {
            self.names.contains(other) || (other != name && bound.contains_key(other))
        };
        let call = free(name, "", taken);
        self.names.insert(call.clone());
        call
    }

    fn fresh(&mut self, id: &str) -> String {
        // The copy of a copy is `card-3`, not `card-2-2`.
        let stem = match id.rsplit_once('-') {
            Some((stem, end)) if !stem.is_empty() && end.parse::<u16>().is_ok() => stem,
            _ => id,
        };
        let id = match self.ids.contains(id) {
            true => free(stem, "-", |id| self.ids.contains(id)),
            false => id.to_string(),
        };
        self.ids.insert(id.clone());
        id
    }
}

fn free(name: &str, between: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(name) {
        return name.into();
    }
    (2..).map(|n| format!("{name}{between}{n}")).find(|name| !taken(name)).expect("numbers go on")
}

/// Where a name is used, and whether it also names the property it is given to, as in `{ photo }`.
struct Uses<'a> {
    name: &'a str,
    found: Vec<(Span, bool)>,
}

impl Visit for Uses<'_> {
    fn visit_ident(&mut self, ident: &Ident) {
        if ident.sym == *self.name {
            self.found.push((ident.span, false));
        }
    }
    fn visit_prop(&mut self, prop: &Prop) {
        match prop {
            Prop::Shorthand(ident) if ident.sym == *self.name => {
                self.found.push((ident.span, true));
            }
            _ => prop.visit_children_with(self),
        }
    }
    // The key in a type is a word too.
    fn visit_ts_property_signature(&mut self, prop: &TsPropertySignature) {
        if prop.computed {
            prop.key.visit_with(self);
        }
        prop.type_ann.visit_with(self);
    }
    fn visit_ts_method_signature(&mut self, method: &TsMethodSignature) {
        if method.computed {
            method.key.visit_with(self);
        }
        method.params.visit_with(self);
        method.type_params.visit_with(self);
        method.type_ann.visit_with(self);
    }
    fn visit_jsx_element_name(&mut self, name: &JSXElementName) {
        // `<img>` is the word img.
        if !matches!(name, JSXElementName::Ident(i) if i.sym.starts_with(|c: char| c.is_lowercase()))
        {
            name.visit_children_with(self);
        }
    }
}

/// The props that the component of a file calls by their own names, and that mean nothing else anywhere in
/// the file. What an element there uses by such a name is that prop.
pub fn own_props(file: &str, source: &str) -> Vec<String> {
    let (_, text) = split_bom(source);
    let read = with_stack(file, text, || {
        let parsed = parse(file, text)?;
        Ok(props_of(&parsed).into_iter().map(|(name, _)| name).collect())
    });
    read.unwrap_or_default()
}

/// Those props, each with its default.
fn props_of(parsed: &Parsed) -> Vec<(String, Option<&Expr>)> {
    let bound = bound_counts(&parsed.module);
    let taken = default_function(&parsed.module);
    let first = taken.and_then(|(_, params, _)| params.first().copied());
    let first = match first {
        Some(Pat::Assign(assign)) => Some(&*assign.left),
        other => other,
    };
    let Some(Pat::Object(object)) = first else { return vec![] };
    let props = object.props.iter().filter_map(|prop| match prop {
        ObjectPatProp::Assign(prop) => Some((prop.key.id.sym.to_string(), prop.value.as_deref())),
        _ => None,
    });
    props.filter(|(name, _)| bound.get(name) == Some(&1)).collect()
}

/// The code of a file in which each use of one of the names in `values` is that value written out, for
/// code that goes where the names mean nothing. A name that the file gives a meaning itself stays. None
/// when it cannot be read.
pub fn write_out(file: &str, source: &str, values: &Map<String, Value>) -> Option<String> {
    let (bom, text) = split_bom(source);
    let changes = with_stack(file, text, || {
        let parsed = parse(file, text)?;
        let tree = Tree::new(file, text, &parsed);
        let quote = if text.contains('"') && !text.contains('\'') { '"' } else { '\'' };
        let left = values.iter().filter(|(name, value)| {
            !value.is_null() && !value.is_object() && !tree.bound.contains_key(*name)
        });
        let left = left.map(|(name, value)| (name.as_str(), value)).collect();
        let mut out =
            WriteOut { values: left, tight: false, parsed: &parsed, quote, changes: vec![] };
        parsed.module.visit_with(&mut out);
        Ok(out.changes)
    })
    .ok()?;
    Some(format!("{bom}{}", splice(text, changes)?))
}

struct WriteOut<'a> {
    values: HashMap<&'a str, &'a Value>,
    /// Whether what comes next has to hold together, as in `size.x` and `-size`.
    tight: bool,
    parsed: &'a Parsed,
    quote: char,
    changes: Vec<Change>,
}

impl WriteOut<'_> {
    fn put(&mut self, span: Span, text: String) {
        self.changes.push((self.parsed.range(span), text));
    }

    /// The text of a template that has only names with a value in it.
    fn plain(&self, template: &Tpl) -> Option<String> {
        let mut text = String::new();
        for (i, quasi) in template.quasis.iter().enumerate() {
            text.push_str(quasi.cooked.as_ref()?.as_str()?);
            let Some(expr) = template.exprs.get(i) else { continue };
            match self.values.get(&*expr.as_ident()?.sym)? {
                Value::String(s) => text.push_str(s),
                other => text.push_str(&other.to_string()),
            }
        }
        (!template.exprs.is_empty()).then_some(text)
    }
}

impl Visit for WriteOut<'_> {
    fn visit_expr(&mut self, expr: &Expr) {
        let tight = std::mem::take(&mut self.tight);
        match expr {
            Expr::Ident(ident) => {
                let Some(value) = self.values.get(&*ident.sym) else { return };
                let code = write_js(value, self.quote);
                let code = if tight && value.is_number() { format!("({code})") } else { code };
                self.put(ident.span, code);
            }
            Expr::Tpl(template) => match self.plain(template) {
                Some(text) => self.put(template.span, write_js(&text.into(), self.quote)),
                None => template.visit_children_with(self),
            },
            Expr::Unary(_) | Expr::Bin(_) => {
                let (Expr::Unary(UnaryExpr { arg: last, .. })
                | Expr::Bin(BinExpr { right: last, .. })) = expr
                else {
                    return;
                };
                if let Expr::Bin(bin) = expr {
                    self.tight = bin.left.is_ident();
                    bin.left.visit_with(self);
                }
                self.tight = last.is_ident();
                last.visit_with(self);
            }
            _ => expr.visit_children_with(self),
        }
        self.tight = false;
    }
    fn visit_member_expr(&mut self, member: &MemberExpr) {
        self.tight = member.obj.is_ident();
        member.obj.visit_with(self);
        self.tight = false;
        member.prop.visit_with(self);
    }
    fn visit_prop(&mut self, prop: &Prop) {
        match prop {
            Prop::Shorthand(ident) => {
                if let Some(value) = self.values.get(&*ident.sym) {
                    let code = format!("{}: {}", ident.sym, write_js(value, self.quote));
                    self.put(ident.span, code);
                }
            }
            _ => prop.visit_children_with(self),
        }
    }
}
