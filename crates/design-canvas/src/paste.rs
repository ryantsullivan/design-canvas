//! Pasting an element that was copied from an artboard: its code as it was there, what that code
//! imports, and whether the names it uses mean something in the new place.

use canvas_tsx::{CompileOptions, Edit, Edited, Element};
use design_model::artboard_file;
use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::code;

/// `{ "op": "paste", "parent": "…", "index": 0, "source": "…", "id": "…", "style": { … } }`.
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "op")]
pub enum Paste {
    #[serde(rename = "paste")]
    Insert {
        parent: String,
        index: usize,
        /// The code of the artboard it was copied from, as it was then. Without it, the same as for the
        /// one pasted before.
        source: Option<String>,
        /// What the tweaks of that artboard are, with the code, to write out where they are not.
        #[serde(default)]
        values: Map<String, Value>,
        /// What that artboard shows, with the code, when this is another one.
        shown: Option<Shown>,
        /// The element, by its id in that code.
        id: String,
        #[serde(default)]
        style: Map<String, Value>,
    },
}

/// What an artboard shows beside its code: which of its `samples`, when it is not the default.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Shown {
    sample: Option<String>,
}

/// The code of one element, ready to go into another artboard.
pub struct Clip {
    pub jsx: String,
    /// What it needs imported.
    pub imports: Vec<Import>,
    /// What it uses that its artboard made itself, such as a list or a prop.
    pub names: Vec<String>,
    /// The code of its artboard with `jsx` in it, and the element's id there.
    whole: (String, String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Import {
    pub from: String,
    pub name: String,
    pub local: String,
}

/// Where the fake imports of [`left_open`] come from.
const HELD: &str = "held:";

fn refused(message: &str) -> Value {
    json!({ "message": message })
}

/// Take an element out of the code it was copied from. `taken` are the ids written down where it goes,
/// which it may not have as well.
pub fn clip(
    held: &str,
    id: &str,
    style: &Map<String, Value>,
    values: &Map<String, Value>,
    taken: &[String],
) -> Result<Clip, Value> {
    const FILE: &str = "copied";
    let gone = || refused("What was copied could not be read. Copy it again.");
    let held = held.trim_start_matches('\u{feff}');
    let all = code::outline(FILE, held).map_err(|_| gone())?;
    let at = all.iter().position(|e| e.id == id).ok_or_else(gone)?;
    let mut edits: Vec<Edit> = inside(&all, at)
        .filter(|e| e.pinned && taken.contains(&e.id))
        .map(|e| Edit::Pin { id: e.id.clone(), name: Some(free(&e.id, &all, taken)) })
        .collect();
    let pins = edits.len();
    if !style.is_empty() {
        edits.push(Edit::SetStyle { id: id.into(), style: style.clone() });
    }
    // Code may work out its style. Then it stays as that says.
    let edited: Edited = code::edit(FILE, held, &edits)
        .or_else(|_| code::edit(FILE, held, &edits[..pins]))
        .map_err(|_| gone())?;

    let all = code::outline(FILE, &edited.source).map_err(|_| gone())?;
    let id = edited.ids.get(id).ok_or_else(gone)?;
    let at = all.iter().position(|e| &e.id == id).ok_or_else(gone)?;
    let cut = cut_out(&edited.source, &all, at).ok_or_else(gone)?;
    // A name can be a loop's or another component's there. Only one that is the tweak has its value.
    let props = canvas_tsx::own_props(FILE, held);
    let mut values = values.clone();
    values.retain(|name, _| props.contains(name));
    const OPEN: &str = "export default () => (\n";
    const CLOSE: &str = "\n);\n";
    let alone = canvas_tsx::write_out(FILE, &format!("{OPEN}{cut}{CLOSE}"), &values);
    let alone = alone.ok_or_else(gone)?;
    let jsx = alone[OPEN.len()..alone.len() - CLOSE.len()].to_string();
    let from = cut.as_ptr() as usize - edited.source.as_ptr() as usize;
    let whole = [&edited.source[..from], &jsx, &edited.source[from + cut.len()..]].concat();

    let reading = code::read(FILE, &edited.source).ok_or_else(gone)?;
    let mut imports: Vec<Import> = Vec::new();
    for import in reading.imports {
        let Some(from) = import.from else { continue };
        let named = import.names.into_iter();
        imports.extend(named.map(|n| Import { from: from.clone(), name: n.name, local: n.local }));
    }
    let own: Vec<String> =
        reading.names.into_iter().filter(|n| imports.iter().all(|i| &i.local != n)).collect();
    let locals: Vec<&str> = imports.iter().map(|i| i.local.as_str()).collect();
    let used = left_open(&alone, &locals).ok_or_else(gone)?;
    let names = left_open(&alone, &own.iter().map(String::as_str).collect::<Vec<_>>());
    Ok(Clip {
        jsx,
        imports: used.into_iter().map(|n| imports[n].clone()).collect(),
        names: names.ok_or_else(gone)?.into_iter().map(|n| own[n].clone()).collect(),
        whole: (whole, id.clone()),
    })
}

/// A clip that uses lists, values or components from the top of its artboard's code, with those: the edits
/// that bring them and its imports, the code `now` with them, and the clip as it goes by them. With `shown`
/// also the data that its artboard gets as props. None when it uses anything else, such as the round of a
/// loop.
pub fn with_its_own(
    id: &str,
    now: &str,
    clip: &Clip,
    shown: Option<&Shown>,
) -> Option<(Vec<Edit>, String, String)> {
    if clip.names.is_empty() {
        return None;
    }
    let (whole, element) = &clip.whole;
    let ids = std::slice::from_ref(element);
    let copied = match shown {
        Some(Shown { sample }) => {
            canvas_tsx::copy_shown("copied", whole, ids, now, sample.as_deref())
        }
        None => canvas_tsx::copy_elements("copied", whole, ids, now),
    };
    let copied = copied.ok()?;
    let edited = code::edit(id, now, &copied.imports).ok()?;
    let [element] = <[_; 1]>::try_from(copied.elements).ok()?;
    Some((copied.imports, edited.source, element.jsx))
}

/// The edits that bring in what a clip imports, and the code with them.
pub fn bring(id: &str, now: &str, clip: &Clip) -> Result<(Vec<Edit>, String), Value> {
    let (mut edits, mut now) = (Vec::new(), now.to_string());
    for Import { from, name, local } in &clip.imports {
        let there = code::read(id, &now).is_some_and(|reading| {
            let same = reading.imports.iter().filter(|i| i.from.as_ref() == Some(from));
            same.flat_map(|i| &i.names).any(|n| &n.name == name && &n.local == local)
        });
        if there {
            continue;
        }
        let named = (name != "default").then(|| name.clone());
        let edit = Edit::Import { from: from.clone(), name: named, local: local.clone() };
        now = match code::edit(id, &now, std::slice::from_ref(&edit)) {
            Ok(edited) => edited.source,
            Err(why) if why["reason"] == "scope" => {
                return Err(refused(&format!(
                    "What you copied uses {local}, which is something else in this artboard. Ask the AI to copy it over."
                )));
            }
            Err(why) => return Err(why),
        };
        edits.push(edit);
    }
    Ok((edits, now))
}

/// Refuse a paste that left something without a meaning: it used a name of the artboard it is from, and
/// where it is now there is no such name.
pub fn settled(before: &str, after: &str, names: &[String]) -> Result<(), Value> {
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let was = left_open(before, &names).unwrap_or_default();
    let open = left_open(after, &names).unwrap_or_default();
    match open.iter().find(|n| !was.contains(n)) {
        None => Ok(()),
        Some(_) => Err(refused(
            "What you copied is part of a list, or shows something that its artboard works out, so it cannot be pasted here by itself. Copy more of what is around it, or ask the AI to copy it over.",
        )),
    }
}

/// Which of `names` the code uses without giving them a meaning. Each is imported from a module that
/// tells it apart: the compiler drops every import that nothing refers to. None when it cannot be read.
fn left_open(source: &str, names: &[&str]) -> Option<Vec<usize>> {
    if names.is_empty() {
        return Some(vec![]);
    }
    let lines = names.iter().enumerate();
    let lines = lines.map(|(n, name)| format!("import {{ a as {name} }} from '{HELD}{n}';\n"));
    let source = lines.collect::<String>() + source.trim_start_matches('\u{feff}');
    let options = CompileOptions { ids: false, source_map: false, minify: false };
    let compiled =
        code::guarded(|| canvas_tsx::compile(&artboard_file("copied"), &source, &options))?.ok()?;
    let kept = code::read("copied", &compiled.code)?.imports.into_iter();
    Some(kept.filter_map(|i| i.from?.strip_prefix(HELD)?.parse().ok()).collect())
}

/// An element and everything in it, which follow it in the order of the code.
fn inside(all: &[Element], at: usize) -> impl Iterator<Item = &Element> {
    let mut ids = vec![all[at].id.as_str()];
    all[at..].iter().enumerate().map_while(move |(n, e)| {
        if n > 0 {
            ids.contains(&e.parent.as_deref()?).then_some(())?;
            ids.push(&e.id);
        }
        Some(e)
    })
}

/// The code of the element at `at`, from its first letter to its last.
pub(crate) fn cut_out<'a>(source: &'a str, all: &[Element], at: usize) -> Option<&'a str> {
    let place = |e: &Element| {
        let line: usize = source.split_inclusive('\n').take(e.line - 1).map(str::len).sum();
        let mut units = 0;
        let column = source[line..].char_indices().find(|(_, c)| {
            let here = units == e.column - 1;
            units += c.len_utf16();
            here
        });
        column.map(|(n, _)| line + n)
    };
    let many = inside(all, at).count();
    let from = place(&all[at])?;
    let last = place(&all[at + many - 1])?;
    let next = all.get(at + many).and_then(place).unwrap_or(source.len());
    // It ends after the last one in it and before the next one, where what is so far first makes sense.
    let ends = source[last..next].match_indices('>').map(|(n, _)| last + n + 1);
    ends.map(|end| &source[from..end]).find(|piece| code::parses("copied", piece))
}

/// An id like `id` that neither the code it is from nor the one it goes to has.
fn free(id: &str, all: &[Element], taken: &[String]) -> String {
    let has = |id: &String| taken.contains(id) || all.iter().any(|e| &e.id == id);
    (2..).map(|n| format!("{id}-{n}")).find(|id| !has(id)).expect("there is always a next number")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::{PageEdit, edit};

    const FROM: &str = "import { Button, Card, Stack } from '@kit';\nimport lunch from '../assets/lunch.jpg';\n\nconst rows = ['Ada', 'Grace'];\n\nexport default function Team({ tone = 'warm' }) {\n  return (\n    <Stack>\n      <Card data-dc-id=\"card\" title={<b>é &gt; a</b>}>\n        <img src={lunch} alt=\"Lunch\" />\n        {tone}\n      </Card>\n      <ul>{rows.map((Button) => <li key={Button}>{Button}</li>)}</ul>\n      <p style={{ color: 'red' }}>Hello</p><Button>Go</Button>\n    </Stack>\n  );\n}\n";
    const TO: &str = "import { Stack } from '@kit';\n\nexport default function Other() {\n  return (\n    <Stack>\n      <h1>Other</h1>\n    </Stack>\n  );\n}\n";

    fn paste(to: &str, parent: &str, id: &str, style: Value) -> Result<Edited, String> {
        let edits = json!([{ "op": "paste", "parent": parent, "index": 1, "source": FROM, "id": id,
            "style": style }]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        edit("other", to, &edits, &Default::default())
            .map_err(|why| why["message"].as_str().unwrap().to_string())
    }
    fn id(name: &str) -> String {
        let all = code::outline("team", FROM).unwrap();
        all.into_iter().find(|e| e.name == name).unwrap().id
    }

    #[test]
    fn an_element_comes_with_what_it_imports_and_a_style() {
        let done = paste(TO, "Other/Stack", &id("Button"), json!({ "left": 8 })).unwrap();
        assert!(done.source.contains("import { Stack, Button } from '@kit';"), "{}", done.source);
        assert!(
            done.source.contains("<h1>Other</h1>\n      <Button style={{ left: 8 }}>Go</Button>\n"),
            "{}",
            done.source
        );
        assert!(!done.source.contains("lunch"));
        assert_eq!(done.created.len(), 1);
        assert!(done.created[0].is_some());
        // Between others on one line, only its own code comes.
        let done = paste(TO, "Other/Stack", &id("p"), json!({ "color": null })).unwrap();
        assert!(done.source.contains("<p>Hello</p>\n    </Stack>"), "{}", done.source);
    }

    #[test]
    fn a_name_of_its_artboard_has_to_mean_something_there() {
        let why = paste(TO, "Other/Stack", "card", json!({})).unwrap_err();
        assert!(why.contains("is part of a list"), "{why}");
        let to = TO.replace("Other()", "Other({ tone = 'cold' })");
        let done = paste(&to, "Other/Stack", "card", json!({})).unwrap().source;
        assert!(done.contains("import lunch from '../assets/lunch.jpg';"), "{done}");
        assert!(done.contains("<Card data-dc-id=\"card\" title={<b>é &gt; a</b>}>"), "{done}");
    }

    #[test]
    fn a_list_of_its_artboard_comes_along() {
        let done = paste(TO, "Other/Stack", &id("ul"), json!({})).unwrap().source;
        assert!(done.contains("const rows = ['Ada', 'Grace'];\n\nexport"), "{done}");
        assert!(done.contains("rows.map((Button) =>"), "{done}");
        assert!(!done.contains("import { Stack, Button }"), "{done}");
        // Where another list has its name it gets a new one, once.
        let to = TO.replace("export", "const rows = ['Alan'];\n\nexport");
        let edits = json!([
            { "op": "paste", "parent": "Other/Stack", "index": 1, "source": FROM, "id": id("ul"),
                "style": { "left": 8 } },
            { "op": "paste", "parent": "Other/Stack", "index": 2, "id": id("ul"), "style": {} },
        ]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        let done = edit("other", &to, &edits, &Default::default()).unwrap().source;
        assert_eq!(done.matches("const rows2 = ['Ada', 'Grace'];").count(), 1, "{done}");
        assert!(done.contains("const rows = ['Alan'];"), "{done}");
        assert!(done.contains("<ul style={{ left: 8 }}>{rows2.map((Button) =>"), "{done}");
        // In its own artboard it goes by what is there.
        let done = paste(FROM, "Team/Stack", &id("ul"), json!({})).unwrap().source;
        assert_eq!(done.matches("const rows").count(), 1, "{done}");
        assert_eq!(done.matches("{rows.map(").count(), 2, "{done}");
    }

    #[test]
    fn what_its_artboard_shows_comes_along() {
        let from = "import { Row } from '@kit';\n\nexport const samples = {\n  week: [{ who: 'Ada' }],\n  none: [],\n};\n\nexport default function Week({ sample = samples.week }) {\n  return (\n    <div>\n      {sample.length}\n      <ul data-dc-id=\"list\">{sample.map((s) => <li key={s.who}>{s.who}</li>)}</ul>\n    </div>\n  );\n}\n";
        let take = |to: &str, parent: &str, shown: Value| {
            let edits = json!([{ "op": "paste", "parent": parent, "index": 1, "source": from,
                "id": "list", "style": {}, "shown": shown }]);
            let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
            edit("other", to, &edits, &Default::default()).unwrap().source
        };
        let to = TO.replace("Other()", "Other({ sample = 'warm' })");
        let done = take(&to, "Other/Stack", json!({}));
        assert!(done.contains("const sample2 = [{ who: 'Ada' }];"), "{done}");
        assert!(done.contains("{sample2.map("), "{done}");
        let done = take(TO, "Other/Stack", json!({ "sample": "none" }));
        assert!(done.contains("const sample = [];"), "{done}");
        // On its own artboard it goes on showing what that shows.
        let done = take(from, "Week/div", Value::Null);
        assert!(!done.contains("const sample ="), "{done}");
        assert_eq!(done.matches("{sample.map(").count(), 2, "{done}");
    }

    #[test]
    fn a_second_copy_gets_ids_of_its_own() {
        let once = paste(FROM, "Team/Stack", "card", json!({})).unwrap().source;
        assert_eq!(once.matches("data-dc-id=\"card\"").count(), 1, "{once}");
        assert_eq!(once.matches("data-dc-id=\"card-2\"").count(), 1, "{once}");
        assert_eq!(once.matches("import ").count(), 2, "{once}");
    }

    #[test]
    fn a_tweak_of_its_artboard_is_written_out_where_there_is_none() {
        let edits = json!([
            { "op": "paste", "parent": "Other/Stack", "index": 1, "source": FROM, "id": "card",
                "style": { "left": 8 }, "values": { "tone": "warm" } },
            { "op": "paste", "parent": "Other/Stack", "index": 2, "id": id("Button"), "style": {} },
        ]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        let done = edit("other", TO, &edits, &Default::default()).unwrap().source;
        assert!(done.contains("{\"warm\"}") || done.contains("{'warm'}"), "{done}");
        // The name is something else in a list of its own.
        let own = FROM.replace(
            "rows.map((Button) => <li key={Button}>{Button}</li>)",
            "rows.map((tone) => <li data-dc-id=\"row\">{tone}</li>)",
        );
        let edits = json!([{ "op": "paste", "parent": "Other/Stack", "index": 1, "source": own,
            "id": "row", "style": {}, "values": { "tone": "warm" } }]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        let why = edit("other", TO, &edits, &Default::default()).unwrap_err();
        assert!(why["message"].as_str().unwrap().contains("is part of a list"), "{why}");
        assert!(!done.contains("tone") && done.contains("<Button>Go</Button>"), "{done}");
    }

    #[test]
    fn a_name_that_is_taken_is_refused() {
        let to = TO.replace("export", "const Button = 'b';\n\nexport");
        let why = paste(&to, "Other/Stack", &id("Button"), json!({})).unwrap_err();
        assert!(why.contains("uses Button"), "{why}");
        let why = paste(TO, "Other/Stack", "nothing", json!({})).unwrap_err();
        assert!(why.contains("Copy it again"), "{why}");
    }
}
