//! The words that a design or a board shows, for the search of the home page.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};

use canvas_engine::ToolError;
use canvas_tsx::{Element, Literal, Reading};

use crate::boards::{self, read_board};
use crate::code;
use crate::home::changed;
use crate::module::DesignModule;
use crate::store::read_folder;
use crate::tools::{blocking, find_all};

/// How many bytes of words one of them has here. Only a very large one has more.
const MOST: usize = 256 << 10;

/// The words of each one as its files were at some moment, since reading the code takes a while.
pub(crate) type Read = Mutex<HashMap<String, (u64, Arc<Vec<String>>)>>;

/// The names whose words are shown, or stand for a picture, also when they are only one.
const SAID: [&str; 27] = [
    "alt",
    "body",
    "caption",
    "children",
    "columns",
    "defaultValue",
    "description",
    "header",
    "heading",
    "headline",
    "hint",
    "items",
    "label",
    "labels",
    "links",
    "message",
    "name",
    "options",
    "placeholder",
    "rows",
    "steps",
    "subtitle",
    "tabs",
    "text",
    "title",
    "value",
    "values",
];

/// The names under which code keeps looks, addresses, drawings and what is only read aloud.
const UNSAID: [&str; 14] = [
    "aria-label",
    "className",
    "color",
    "d",
    "fill",
    "href",
    "icon",
    "id",
    "key",
    "points",
    "src",
    "stroke",
    "style",
    "viewBox",
];

/// What people choose from, and its parts. Its `value` tells the choices apart in the code, and people read the
/// words beside it.
const CHOOSES: [&str; 20] = [
    "Accordion",
    "AccordionItem",
    "Checkbox",
    "Combobox",
    "Command",
    "CommandItem",
    "NavigationMenu",
    "NavigationMenuItem",
    "Radio",
    "RadioGroup",
    "RadioGroupItem",
    "Select",
    "SelectItem",
    "Tabs",
    "TabsContent",
    "TabsTrigger",
    "Toggle",
    "ToggleGroup",
    "ToggleGroupItem",
    "select",
];

/// The most bytes that are one word. Past that it is a file or a drawing, written as text.
const WORD: usize = 100;

/// Whether people see this string. One in the code itself or in a list that a prop gets, such as names,
/// mostly shows somewhere. A prop mostly chooses how something looks, unless it is a sentence.
fn is_said(literal: &Literal, text: &str, styles: &HashSet<&str>) -> bool {
    let path = &literal.path;
    let named = path.last().is_some_and(|name| SAID.contains(&name.as_str()));
    if path.iter().any(|name| UNSAID.contains(&name.as_str()))
        // `style={hero.style}` makes a style of `hero`, which can hold a title too.
        || (!named && path.first().is_some_and(|name| styles.contains(name.as_str())))
        || text.starts_with("data:")
        || text.split_whitespace().any(|word| word.len() > WORD)
        || text.starts_with('#')
        || text.contains("var(--")
        || !text.contains(char::is_alphanumeric)
        // What is only a part of what code works out, such as the `':00'` that goes after an hour.
        || (!literal.whole && !text.contains(char::is_alphabetic))
    {
        return false;
    }
    let is_prop = literal.element.is_some() && path.len() == 1;
    !is_prop || named || text.trim().contains(char::is_whitespace)
}

fn is_tweak(literal: &Literal) -> bool {
    literal.element.is_none() && literal.path.first().is_some_and(|first| first == "tweaks")
}
/// Which tweak it is of.
fn name(literal: &Literal) -> &str {
    literal.path.get(1).map_or("", String::as_str)
}
/// What the controls of an artboard are made of, in the order of the code.
pub(crate) fn tweaks(reading: &Reading) -> impl Iterator<Item = &Literal> {
    reading.literals.iter().filter(|literal| is_tweak(literal))
}

pub(crate) fn said(reading: &Reading) -> Vec<String> {
    let styles = reading.styles.iter().map(String::as_str).collect();
    let shown = reading.elements.iter().flat_map(|e| e.texts.iter().cloned());
    let ids = |is: &dyn Fn(&Element) -> bool| -> HashSet<&str> {
        reading.elements.iter().filter(|e| is(e)).map(|e| e.id.as_str()).collect()
    };
    let icons = ids(&|e| e.name.ends_with("Icon"));
    // An option without words of its own shows its value.
    let choices =
        ids(&|e| CHOOSES.contains(&e.name.as_str()) || (e.name == "option" && !e.texts.is_empty()));
    // The controls of an artboard are not on it, but for the words that one puts there.
    let lists: HashSet<&str> = tweaks(reading)
        .filter(|l| l.path.get(2).is_some_and(|p| p == "options"))
        .map(name)
        .collect();
    let kept = reading.literals.iter().filter_map(|literal| {
        if is_tweak(literal)
            && (lists.contains(name(literal)) || literal.path.get(2).is_some_and(|p| p != "value"))
        {
            return None;
        }
        let on =
            |all: &HashSet<&str>| literal.element.as_deref().is_some_and(|id| all.contains(id));
        // The name of an icon says which drawing it is.
        if literal.path == ["name"] && on(&icons)
            || (literal.path == ["value"] || literal.path == ["defaultValue"]) && on(&choices)
        {
            return None;
        }
        let text = literal.value.as_str()?;
        is_said(literal, text, &styles).then(|| text.replace("${}", " "))
    });
    shown.chain(kept).collect()
}

/// Each on one line and once, as many as fit.
pub(crate) fn tidy(all: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut left = MOST;
    all.into_iter()
        .map(|text| text.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|text| !text.is_empty() && seen.insert(text.clone()))
        .filter(|text| {
            let fits = text.len() <= left;
            left -= if fits { text.len() } else { 0 };
            fits
        })
        .collect()
}

/// The words in one of them. What cannot be read has none.
fn words_in(root: &Path, path: &str) -> Vec<String> {
    if boards::is_one(root, path) {
        let Ok(board) = read_board(root, path) else { return vec![] };
        let said = board.items.into_values().flat_map(|i| [Some(i.text), i.alt, i.owner]);
        return tidy(said.flatten().collect());
    }
    let Ok(design) = read_folder(root, path) else { return vec![] };
    let d = &design.manifest;
    let sources = d.artboards.iter().filter_map(|a| Some((&a.id, design.sources.get(&a.id)?)));
    let mut all: Vec<String> =
        sources.filter_map(|(id, source)| code::read(id, source)).flat_map(|r| said(&r)).collect();
    all.extend(d.notes.iter().map(|note| note.text.clone()));
    all.extend(d.references.iter().map(|reference| reference.name.clone()));
    tidy(all)
}

impl DesignModule {
    /// The words in each design and board, by its path.
    pub(crate) async fn all_words(&self) -> Result<BTreeMap<String, Arc<Vec<String>>>, ToolError> {
        let (root, read) = (self.root.clone(), self.words.clone());
        blocking(move || {
            let all: BTreeMap<_, _> = find_all(&root)
                .into_iter()
                .map(|path| {
                    let (_, files) = changed(&root.join(&path));
                    let known = read.lock().unwrap().get(&path).cloned();
                    let words = match known {
                        Some((at, words)) if at == files => words,
                        _ => Arc::new(words_in(&root, &path)),
                    };
                    (path, (files, words))
                })
                .collect();
            *read.lock().unwrap() = all.clone().into_iter().collect();
            all.into_iter().map(|(path, (_, words))| (path, words)).collect()
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_that_people_see_are_told_from_code() {
        let source = r#"import { Button } from '@kit';
const PEOPLE = [{ id: 'p-1', who: 'Priya Raman', color: 'teal' }, { id: 'p-2', who: 'Leon' }];
const card = { display: 'grid', gap: 'var(--space-2)' };
const hero = { title: 'Summer', style: { display: 'grid' } };
const LOGO = 'data:image/png;base64,iVBORw0KGgo';
const more = 'Every' + ' week';
const HOURS = [9, 10].map((h) => String(h).padStart(2, '0') + ':00');
const DAY = { opens: '08:30' };
export default function Offsite() {
  return (
    <main className="wide page" style={card}>
      <h1>Team
        offsite</h1>
      <p>Food &amp; drinks for {PEOPLE.length} people {'by Friday'}</p>
      <input placeholder="Search" type="email" />
      <Button variant="secondary" hint="Send">{`Ask ${PEOPLE[0].who} first`}</Button>
      <section style={hero.style}>{hero.title}</section>
      <Tabs items={['Overview', 'Billing']} rows={[{ who: 'Maya', tone: 'x' }]} />
      <path d="M0 0 L10 10" />
      <Icon name="wrench" />
      <RadioGroup defaultValue="bench"><RadioGroupItem value="deck" />On deck</RadioGroup>
      <Input defaultValue="Two seats" />
      <CommandInput value="Invite someone" />
      <option value="Lisbon" /><option value="pt">Porto</option>
      <TextWithIcon name="truck" text="Delivery" />
      <Button icon="plus" aria-label="Tools on loan">Lend</Button>
      <Nav items={[{ icon: 'inbox', label: 'Loans' }]} />
    </main>
  );
}
"#;
        let mut words = tidy(said(&code::read("offsite", source).unwrap()));
        words.sort();
        let shown = [
            "08:30",
            "Ask first",
            "Billing",
            "Delivery",
            "Every",
            "Food & drinks for",
            "Invite someone",
            "Lend",
            "Leon",
            "Lisbon",
            "Loans",
            "Maya",
            "On deck",
            "Overview",
            "Porto",
            "Priya Raman",
            "Search",
            "Send",
            "Summer",
            "Team offsite",
            "Two seats",
            "by Friday",
            "people",
            "week",
            "x",
        ];
        assert_eq!(words, shown);
    }

    #[test]
    fn what_does_not_fit_hides_nothing_after_it() {
        let all = ["one", &"a ".repeat(MOST), "two", " one "].map(String::from);
        assert_eq!(tidy(all.to_vec()), ["one", "two"]);
    }
}
