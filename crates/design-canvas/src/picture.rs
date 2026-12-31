//! What a page changes in an artboard's code: direct edits, a picture or a component of the kit put in
//! with what it imports, and what was copied elsewhere.

use std::collections::BTreeMap;

use canvas_tsx::{Edit, EditError, Edited, Element, Reason, Setting};
use design_model::{artboard_file, is_asset};
use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::code;
use crate::paste::{self, Paste};
use crate::pieces::Piece;

/// What a page asks for: a direct edit, something put in that needs an import, or something pasted.
#[derive(Clone, Debug, Deserialize)]
#[serde(untagged)]
pub enum PageEdit {
    Edit(Edit),
    Put(Put),
    Paste(Paste),
}

/// `{ "op": "insertPicture", "parent": "…", "index": 0, "src": "assets/team.jpg", "style": { … } }`, or
/// the same with `insertComponent` and the `name` of a component of the kit. `replacePicture` has the `id` of
/// a picture that is there, and its new `src`.
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "op")]
pub enum Put {
    #[serde(rename = "insertPicture")]
    Picture {
        parent: String,
        index: usize,
        /// The file, from the design's folder.
        src: String,
        #[serde(default)]
        style: Map<String, Value>,
    },
    #[serde(rename = "insertComponent")]
    Component {
        parent: String,
        index: usize,
        name: String,
        /// Settings it gets in place of those it is offered with, such as another icon.
        #[serde(default)]
        props: BTreeMap<String, Value>,
        #[serde(default)]
        style: Map<String, Value>,
    },
    #[serde(rename = "replacePicture")]
    Replace { id: String, src: String },
}

/// What a kit has for what is put in.
#[derive(Default)]
pub struct Offers {
    /// The component that shows a picture. A plain `img` does when there is none.
    pub picture: Option<String>,
    /// The components a person can insert, by name.
    pub pieces: BTreeMap<String, Piece>,
}

/// How many names are tried for an import.
const NAMES: usize = 50;

/// Make a page's edits, all of them or none and why.
pub fn edit(id: &str, source: &str, edits: &[PageEdit], offers: &Offers) -> Result<Edited, Value> {
    let (mut all, mut mine) = (Vec::new(), Vec::new());
    // Where a component is, by the edit that puts it in.
    let mut places = Vec::new();
    // Which pictures show another file, by its name in the code.
    let mut shows = Vec::new();
    // What the code will be called by, for the names that come after.
    let mut now = source.to_string();
    let (mut taken, mut names) = (None, Vec::new());
    let none = serde_json::Map::new();
    let (mut copied, mut values, mut shows_there) = ("", &none, None);
    for edit in edits {
        let mut import = |all: &mut Vec<Edit>, from: String, name: Option<&str>, wanted: &str| {
            let (local, edit, next) = import(id, &now, from, name, wanted)?;
            all.push(edit);
            now = next;
            Ok::<_, Value>(local)
        };
        match edit {
            PageEdit::Edit(edit) => all.push(edit.clone()),
            PageEdit::Put(Put::Picture { parent, index, src, style }) => {
                plain(src)?;
                let tag = match &offers.picture {
                    Some(name) => import(&mut all, "@kit".into(), Some(name), name)?,
                    None => "img".into(),
                };
                let picture = import(&mut all, format!("../{src}"), None, &name_for(src))?;
                let style = match style.is_empty() {
                    true => String::new(),
                    false => format!(" style={{{{ {} }}}}", written(style)),
                };
                let jsx = format!("<{tag} src={{{picture}}} alt=\"\"{style} />");
                all.push(Edit::Insert { parent: parent.clone(), index: *index, jsx });
            }
            PageEdit::Put(Put::Replace { id: picture, src }) => {
                plain(src)?;
                let name = import(&mut all, format!("../{src}"), None, &name_for(src))?;
                shows.push((picture.clone(), name));
            }
            PageEdit::Put(Put::Component { parent, index, name, props, style }) => {
                let Some(piece) = offers.pieces.get(name) else {
                    let message = format!("The kit has no `{name}` that can be put in by hand.");
                    return Err(json!({ "message": message }));
                };
                let mut called = BTreeMap::new();
                for part in piece.parts() {
                    let local = import(&mut all, "@kit".into(), Some(&part), &part)?;
                    called.insert(part, local);
                }
                let jsx = piece.jsx(&called);
                all.push(Edit::Insert { parent: parent.clone(), index: *index, jsx });
                if !style.is_empty() || !props.is_empty() {
                    places.push((all.len() - 1, props.clone(), style.clone()));
                }
            }
            PageEdit::Paste(Paste::Insert {
                parent,
                index,
                source: held,
                values: given,
                shown,
                id: from,
                style,
            }) => {
                let taken = taken.get_or_insert_with(|| Vec::from_iter(code::pinned(id, source)));
                if let Some(held) = held {
                    (copied, values, shows_there) = (held, given, shown.as_ref());
                }
                let clip = paste::clip(copied, from, style, values, taken)?;
                let (edits, next, jsx) = match paste::with_its_own(id, &now, &clip, shows_there) {
                    Some(own) => own,
                    None => {
                        let (imports, next) = paste::bring(id, &now, &clip)?;
                        names.extend(clip.names);
                        (imports, next, clip.jsx)
                    }
                };
                all.extend(edits);
                now = next;
                taken.extend(code::pinned("copied", &jsx));
                all.push(Edit::Insert { parent: parent.clone(), index: *index, jsx });
            }
        }
        mine.push(all.len() - 1);
    }
    let mut edited = code::edit_at_end(id, source, all)?;
    // Its own code may have a style, so where it goes is merged into that.
    let mut styles = Vec::new();
    for (at, props, style) in places {
        let Some(id) = edited.created[at].clone() else { continue };
        styles.extend(props.into_iter().map(|(name, value)| Edit::SetProp {
            id: id.clone(),
            name,
            value,
        }));
        if !style.is_empty() {
            styles.push(Edit::SetStyle { id, style });
        }
    }
    if !styles.is_empty() {
        let placed = code::edit(id, &edited.source, &styles)?;
        let now = |id: &String| placed.ids.get(id).cloned();
        let ids = edited.ids.iter().filter_map(|(was, id)| Some((was.clone(), now(id)?)));
        let created = edited.created.iter().map(|id| id.as_ref().and_then(now));
        edited = Edited {
            ids: ids.collect(),
            created: created.collect(),
            source: placed.source.clone(),
        };
    }
    for (picture, name) in shows {
        let picture = edited.ids.get(&picture).unwrap_or(&picture);
        edited.source = show(id, &edited.source, picture, &name)?;
    }
    paste::settled(source, &edited.source, &names)?;
    // One answer for each thing that was asked.
    edited.created = mine.iter().map(|at| edited.created[*at].take()).collect();
    Ok(edited)
}

/// Only the files of the design itself can be shown.
fn plain(src: &str) -> Result<(), Value> {
    if is_asset(src) {
        return Ok(());
    }
    let message = format!("`{src}` is not the plain path of a file in `assets/`.");
    Err(json!({ "message": message }))
}

/// Give a picture the imported file `name` to show. The shared edits only write plain values, so the name
/// goes where the old one is, and the elements that the code has then are compared with those before.
fn show(id: &str, source: &str, picture: &str, name: &str) -> Result<String, Value> {
    let refused = |message: &str| json!({ "message": message });
    let outline = |source: &str| code::outline(id, source).map_err(|why| refused(&why));
    let gone = || refused("This picture is not there any more.");
    let all = outline(source)?;
    let at = all.iter().position(|e| e.id == picture).ok_or_else(gone)?;
    let now = match all[at].props.get("src") {
        Some(Setting::Code(now)) => {
            let imports = code::read(id, source).map(|reading| reading.imports).unwrap_or_default();
            if !imports.iter().flat_map(|i| &i.names).any(|n| &n.local == now) {
                return Err(refused(
                    "The code works out which picture shows here. Ask the AI to replace it.",
                ));
            }
            now.clone()
        }
        // One that is written out makes way for an import.
        _ => {
            let held = json!("held");
            let edit = Edit::SetProp { id: picture.into(), name: "src".into(), value: held };
            let held = code::edit(id, source, &[edit])?.source;
            return swap(id, &held, outline(&held)?, at, "held", name);
        }
    };
    swap(id, source, all, at, &now, name)
}

/// Write `name` for the `src` of the element at `at`, which is `now`.
fn swap(
    id: &str,
    source: &str,
    mut all: Vec<Element>,
    at: usize,
    now: &str,
    name: &str,
) -> Result<String, Value> {
    let odd = || json!({ "message": "This picture is written in a way that cannot be changed here. Ask the AI to replace it." });
    let piece = paste::cut_out(source, &all, at).ok_or_else(odd)?;
    let from = piece.as_ptr() as usize - source.as_ptr() as usize;
    let quotes = |c: char| c.is_whitespace() || matches!(c, '{' | '}' | '"' | '\'');
    all[at].props.insert("src".into(), Setting::Code(name.into()));
    // Where a line begins changes with the name, and nothing else does.
    let bare = |all: Vec<Element>| -> Vec<Element> {
        all.into_iter().map(|e| Element { column: 0, ..e }).collect()
    };
    let wanted = bare(all);
    for (start, _) in piece.match_indices("src=") {
        let value = &piece[start + 4..];
        let lead = value.len() - value.trim_start_matches(quotes).len();
        if !value[lead..].starts_with(now) {
            continue;
        }
        let after = lead + now.len();
        let Some(end) = value[after..].find(['}', '"', '\'']).map(|n| after + n + 1) else {
            continue;
        };
        let start = from + start + 4;
        let next = format!("{}{{{name}}}{}", &source[..start], &source[start + end..]);
        if code::outline(id, &next).is_ok_and(|all| bare(all) == wanted) {
            return Ok(next);
        }
    }
    Err(odd())
}

/// The edit that imports something, under the name the code has for it or else a free one like
/// `wanted`, and the code with it.
fn import(
    id: &str,
    source: &str,
    from: String,
    name: Option<&str>,
    wanted: &str,
) -> Result<(String, Edit, String), Value> {
    let known = code::read(id, source).and_then(|reading| {
        let known = reading.imports.into_iter().filter(|i| i.from.as_ref() == Some(&from));
        let mut names = known.flat_map(|i| i.names);
        names.find(|n| n.name == name.unwrap_or("default")).map(|n| n.local)
    });
    let more = (2..=NAMES).map(|n| format!("{wanted}{n}"));
    let mut refused = json!({ "message": code::CRASHED });
    for local in known.into_iter().chain([wanted.to_string()]).chain(more) {
        let edit =
            Edit::Import { from: from.clone(), name: name.map(String::from), local: local.clone() };
        let file = artboard_file(id);
        let done =
            code::guarded(|| canvas_tsx::apply_edits(&file, source, std::slice::from_ref(&edit)));
        match done {
            Some(Ok(done)) => return Ok((local, edit, done.source)),
            // The name is taken, or is a word of the language.
            Some(Err(EditError::Refused(why)))
                if matches!(why.reason, Reason::Scope | Reason::Invalid) =>
            {
                refused = json!(why);
            }
            // The edit itself says what is wrong.
            _ => return Err(code::edit(id, source, &[edit]).err().unwrap_or(refused)),
        }
    }
    Err(refused)
}

/// What code calls a file: `team-lunch.jpg` is `teamLunch`.
fn name_for(src: &str) -> String {
    let file = src.rsplit('/').next().unwrap_or_default();
    let stem = file.split('.').next().unwrap_or_default();
    let mut name = String::new();
    for word in stem.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) {
        let (first, rest) = word.split_at(1);
        match name.is_empty() {
            true => name.push_str(&first.to_ascii_lowercase()),
            false => name.push_str(&first.to_ascii_uppercase()),
        }
        name.push_str(rest);
    }
    match name.starts_with(|c: char| c.is_ascii_alphabetic()) {
        true => name,
        false => format!("picture{name}"),
    }
}

/// A style as it is written in code.
fn written(style: &Map<String, Value>) -> String {
    let one = |(name, value): (&String, &Value)| {
        let value = match value {
            Value::String(text) if !text.contains(['\'', '\\', '\n']) => format!("'{text}'"),
            value => value.to_string(),
        };
        format!("{name}: {value}")
    };
    style.iter().map(one).collect::<Vec<_>>().join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;

    const SOURCE: &str = "import { Stack } from '@kit';\n\nexport default function Team() {\n  return (\n    <Stack>\n      <h1>Team</h1>\n    </Stack>\n  );\n}\n";

    fn put(source: &str, src: &str, component: Option<&str>) -> Edited {
        let offers = Offers { picture: component.map(String::from), ..Default::default() };
        let edits = json!([
            { "op": "setText", "id": "Team/Stack/h1", "text": "Us" },
            { "op": "insertPicture", "parent": "Team/Stack", "index": 1, "src": src,
              "style": { "width": 320, "maxWidth": "100%" } },
        ]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        edit("team", source, &edits, &offers).unwrap()
    }

    #[test]
    fn a_picture_comes_with_its_imports() {
        let done = put(SOURCE, "assets/team-lunch.jpg", Some("Image"));
        assert_eq!(
            done.source,
            SOURCE
                .replace("{ Stack }", "{ Stack, Image }")
                .replace("'@kit';", "'@kit';\nimport teamLunch from '../assets/team-lunch.jpg';")
                .replace(
                    "<h1>Team</h1>",
                    "<h1>Us</h1>\n      <Image src={teamLunch} alt=\"\" style={{ width: 320, maxWidth: '100%' }} />"
                )
        );
        assert_eq!(done.created.len(), 2);
        assert!(done.created[0].is_none() && done.created[1].is_some());

        let again = put(&done.source, "assets/team-lunch.jpg", Some("Image")).source;
        assert_eq!(again.matches("import ").count(), 2, "{again}");
        assert_eq!(again.matches("src={teamLunch}").count(), 2, "{again}");
    }

    #[test]
    fn a_name_that_is_taken_gets_a_number() {
        let source = SOURCE.replace("Team()", "Team({ lunch })");
        let done = put(&source, "assets/lunch.png", None).source;
        assert!(done.contains("import lunch2 from '../assets/lunch.png';"), "{done}");
        assert!(done.contains("<img src={lunch2}"), "{done}");
        // A word of the language cannot be a name.
        assert!(put(SOURCE, "assets/new.png", None).source.contains("import new2 from"));
        assert!(put(SOURCE, "assets/2024-map.png", None).source.contains("import picture2024Map"));
    }

    #[test]
    fn only_a_file_of_the_design_is_shown() {
        let edits = json!([{ "op": "insertPicture", "parent": "Team/Stack", "index": 0,
            "src": "assets/../../secret.png" }]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        let why = edit("team", SOURCE, &edits, &Offers::default()).unwrap_err();
        assert!(why["message"].as_str().unwrap().contains("plain path"), "{why}");
    }

    fn replace(source: &str, id: &str) -> Result<String, String> {
        let edits = json!([
            { "op": "setStyle", "id": id, "style": { "height": 90 } },
            { "op": "replacePicture", "id": id, "src": "assets/boat.png" },
        ]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        let done = edit("team", source, &edits, &Offers::default());
        done.map(|e| e.source).map_err(|why| why["message"].as_str().unwrap().to_string())
    }

    #[test]
    fn a_picture_shows_another_file_and_keeps_the_rest() {
        let with = |img: &str| {
            let head = "import lunch from '../assets/lunch.jpg';\n";
            format!("{head}{}", SOURCE.replace("<h1>Team</h1>", img))
        };
        let wanted = |img: &str| {
            let import = "'@kit';\nimport boat from '../assets/boat.png';\n";
            with(img).replace("'@kit';\n", import)
        };
        let style = "style={{ width: 120, height: 90 }}";
        for (was, now) in [
            (r#"<img alt="src={lunch}" src={lunch}"#, r#"<img alt="src={lunch}" src={boat}"#),
            (r#"<img data-dc-id="p" src={ lunch }"#, r#"<img data-dc-id="p" src={boat}"#),
            (r#"<img src="https://pictures.example/a.png""#, "<img src={boat}"),
        ] {
            let source =
                with(&format!("<b>é</b><img src={{lunch}} />{was} style={{{{ width: 120 }}}} />"));
            let all = code::outline("team", &source).unwrap();
            let done = replace(&source, &all.last().unwrap().id).unwrap();
            let img = format!("<b>é</b><img src={{lunch}} />{now} {style} />");
            assert_eq!(done, wanted(&img));
        }
        let list = with("{[lunch].map((one) => <img key={one} src={one} style={{ width: 1 }} />)}");
        let all = code::outline("team", &list).unwrap();
        let id = &all.iter().find(|e| e.name == "img").unwrap().id;
        assert!(replace(&list, id).unwrap_err().contains("sk the AI"));
    }

    fn offers() -> Offers {
        let catalog = json!({
            "Card": { "name": "Card", "insert": {
                "code": "<Card style={{ gap: 8 }}>\n  <CardTitle>Title</CardTitle>\n</Card>" } },
            "CardTitle": { "name": "CardTitle", "partOf": "Card" },
            "Dialog": { "name": "Dialog", "element": false, "insert": {
                "code": "<Dialog defaultOpen />", "over": true } },
        });
        Offers { pieces: crate::pieces::pieces(catalog.as_object().unwrap()), ..Default::default() }
    }

    fn insert(source: &str, name: &str, style: Value) -> Result<Edited, Value> {
        let edits = json!([{ "op": "insertComponent", "parent": "Team/Stack", "index": 9,
            "name": name, "style": style }]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        edit("team", source, &edits, &offers())
    }

    #[test]
    fn a_component_comes_whole_with_its_imports_and_its_place() {
        let done = insert(SOURCE, "Card", json!({ "width": 320 })).unwrap();
        assert!(done.source.contains("import { Stack, Card, CardTitle } from '@kit';"), "{done:?}");
        let there = "      <h1>Team</h1>\n      <Card style={{ gap: 8, width: 320 }}>\n        <CardTitle>Title</CardTitle>\n      </Card>\n    </Stack>";
        assert!(done.source.contains(there), "{}", done.source);
        assert!(done.created[0].as_ref().is_some_and(|id| id.contains("Card")), "{done:?}");
        assert_eq!(done.ids["Team/Stack/h1"], "Team/Stack/h1");
    }

    #[test]
    fn a_component_comes_with_the_settings_that_were_chosen() {
        let edits = json!([{ "op": "insertComponent", "parent": "Team/Stack", "index": 9,
            "name": "Dot", "props": { "name": "bell" }, "style": { "left": 8 } }]);
        let edits: Vec<PageEdit> = serde_json::from_value(edits).unwrap();
        let catalog = json!({ "Dot": { "insert": { "code": "<Dot name=\"star\" />" } } });
        let pieces = crate::pieces::pieces(catalog.as_object().unwrap());
        let offers = Offers { pieces, ..Default::default() };
        let done = edit("team", SOURCE, &edits, &offers).unwrap();
        assert!(done.source.contains("<Dot name=\"bell\" style={{ left: 8 }} />"), "{done:?}");
        assert!(done.created[0].is_some());
    }

    #[test]
    fn a_component_whose_name_is_taken_goes_by_another() {
        let source = SOURCE.replace("export default", "const Card = 1;\n\nexport default");
        let done = insert(&source, "Card", json!({})).unwrap().source;
        assert!(done.contains("Card as Card2"), "{done}");
        assert!(done.contains("<Card2 style") && done.contains("</Card2>"), "{done}");
        assert!(done.contains("<CardTitle>"), "{done}");
    }

    #[test]
    fn one_that_draws_nothing_itself_goes_in_a_box() {
        let done = insert(SOURCE, "Dialog", json!({ "left": 8 })).unwrap().source;
        assert!(
            done.contains("<div style={{ left: 8 }}>\n        <Dialog defaultOpen />"),
            "{done}"
        );
        let why = insert(SOURCE, "CardTitle", json!({})).unwrap_err();
        assert!(why["message"].as_str().unwrap().contains("`CardTitle`"), "{why}");
    }
}
