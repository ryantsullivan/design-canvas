//! A board as a doc in Markdown: a heading for each section, and under it the steps, the dates and the
//! notes that are in it.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::ops::Range;

use design_model::{Heads, Item, ItemKind};

use crate::outline::{Outline, Part, Steps, end, name, start};

/// What a doc needs to know of the files around it. The paths begin at the doc's folder.
#[derive(Default)]
pub struct Around {
    /// The board's folder.
    pub board: String,
    /// The folder with the doc's own pictures.
    pub assets: String,
    /// What each picture of the board is called there, by its name on the board.
    pub images: BTreeMap<String, String>,
    /// What the picture of a part is called there, by the part's place in the outline.
    pub drawn: BTreeMap<usize, String>,
}

/// A path in a Markdown link.
pub fn address(path: &str) -> String {
    let safe = |c: char| c.is_alphanumeric() || "-_./@~+".contains(c);
    let mut out = String::new();
    for c in path.chars() {
        if safe(c) {
            out.push(c);
        } else {
            let mut bytes = [0; 4];
            c.encode_utf8(&mut bytes).bytes().for_each(|b| {
                let _ = write!(out, "%{b:02X}");
            });
        }
    }
    out
}

/// A word that a person wrote, letter by letter, with nothing in it that Markdown would take for its own.
/// `n` is which word of its line it is.
fn letters(n: usize, word: &str) -> Vec<String> {
    if word.starts_with("https://") || word.starts_with("http://") {
        // It becomes a link by itself, and only these would end it or start something else.
        let safe = |c| match c {
            '<' => "%3C".into(),
            '>' => "%3E".into(),
            '|' => "%7C".into(),
            c => String::from(c),
        };
        return word.chars().map(safe).collect();
    }
    let letters: Vec<char> = word.chars().collect();
    let within = |n: usize| letters.get(n).is_some_and(|c| c.is_alphanumeric());
    let marks = |at: usize, c: char| match c {
        '\\' | '`' | '*' | '[' | ']' | '<' | '|' | '~' => true,
        '_' => at == 0 || !within(at - 1) || !within(at + 1),
        '&' => word[word.find('&').unwrap_or(0)..].contains(';'),
        // What starts a heading, a list, a rule or a block when it is first on a line.
        '#' | '+' | '-' | '=' | ':' | '>' => n == 0 && at == 0,
        '.' | ')' => n == 0 && at > 0 && letters[..at].iter().all(char::is_ascii_digit),
        _ => false,
    };
    let safe = |(at, c): (usize, &char)| {
        if marks(at, *c) { format!("\\{c}") } else { c.to_string() }
    };
    letters.iter().enumerate().map(safe).collect()
}

/// Words that a person wrote, with nothing in them that Markdown would take for its own.
fn plain(text: &str) -> String {
    let words = text.split_whitespace().enumerate().map(|(n, word)| letters(n, word).concat());
    words.collect::<Vec<_>>().join(" ")
}

/// The same with the words in `bold` in bold. `start` is where `text` begins in what `bold` counts in.
fn rich(text: &str, start: usize, bold: &[Range<usize>]) -> String {
    let mut out = String::new();
    // Whether what is written last is bold, and what there is between the words.
    let (mut open, mut space) = (false, "");
    for (n, word) in text.split_whitespace().enumerate() {
        let from = start + (word.as_ptr() as usize - text.as_ptr() as usize);
        for ((at, _), letter) in word.char_indices().zip(letters(n, word)) {
            let is_bold = bold.iter().any(|range| range.contains(&(from + at)));
            // The marks are right beside the words, or Markdown reads them as stars.
            if open && !is_bold {
                out.push_str("**");
            }
            out.push_str(std::mem::take(&mut space));
            if is_bold && !open {
                out.push_str("**");
            }
            out.push_str(&letter);
            open = is_bold;
        }
        space = " ";
    }
    if open {
        out.push_str("**");
    }
    out
}

/// The lines of an item's words, with those in bold that are so on the board, and none of them empty.
fn lines(item: &Item) -> Vec<String> {
    let text = item.text.as_str();
    let all =
        if item.is_bold() { std::iter::once(0..text.len()).collect() } else { item.bold_in() };
    let place = |line: &str| line.as_ptr() as usize - text.as_ptr() as usize;
    let lines = text.lines().map(|line| rich(line, place(line), &all));
    lines.filter(|line| !line.is_empty()).collect()
}

/// The lines of one item under each other, `indent` deep after the first.
fn broken(lines: &[String], indent: &str) -> String {
    lines.join(&format!("\\\n{indent}"))
}

struct Writer<'o, 'a> {
    outline: &'o Outline<'a>,
    around: &'o Around,
    blocks: Vec<String>,
}

/// The board of `outline` as a doc.
pub fn doc(outline: &Outline, title: &str, around: &Around) -> String {
    let mut writer = Writer { outline, around, blocks: Vec::new() };
    writer.blocks.push(format!("# {}", plain(title)));
    let board = format!("{}/board.jsonl", around.board);
    let from = plain(&outline.board.head.title);
    writer.blocks.push(format!("From the board [{from}]({}).", address(&board)));
    for (at, part) in outline.parts.iter().enumerate() {
        // The one section that is asked for is what the title says.
        if !part.title.is_empty() && !(at == 0 && part.title == title) {
            let level = "#".repeat((part.depth + 2).min(6));
            writer.blocks.push(format!("{level} {}", plain(&part.title)));
        }
        writer.part(at, part);
    }
    writer.blocks.join("\n\n") + "\n"
}

impl Writer<'_, '_> {
    fn picture(&mut self, says: &str, file: &str) {
        let src = address(&format!("{}/{file}", self.around.assets));
        self.blocks.push(format!("![{}]({src})", plain(says)));
    }

    fn part(&mut self, at: usize, part: &Part) {
        if let Some(file) = self.around.drawn.get(&at) {
            let says = if part.title.is_empty() { "The board" } else { &part.title };
            self.picture(&format!("{says}, as it is drawn on the board"), file);
        }
        for steps in &part.steps {
            let text = self.steps(steps);
            self.blocks.push(text);
            for item in steps.items.iter().filter(|item| item.src.is_some()) {
                self.media(item);
            }
        }
        if !part.dated.is_empty() {
            let text = self.plan(&part.dated);
            self.blocks.push(text);
            let to = part.dated.iter().flat_map(|item| {
                let what = plain(&name(item));
                self.leads(item).into_iter().map(move |to| format!("- {what}. {to}"))
            });
            let mut to = to.collect();
            self.list(&mut to);
        }
        let mut notes: Vec<String> = Vec::new();
        for item in &part.rest {
            let words = lines(item);
            match &item.kind {
                ItemKind::Text => {
                    self.list(&mut notes);
                    let words = self.with_aside(item, broken(&words, ""));
                    self.blocks.push(words);
                    self.leads_under(item);
                }
                ItemKind::Arrow => notes.push(format!("- {}", plain(&self.outline.words(item)))),
                ItemKind::Image | ItemKind::Video => {
                    self.list(&mut notes);
                    self.media(item);
                    self.leads_under(item);
                }
                _ => {
                    let words = self.with_aside(item, broken(&words, "  "));
                    notes.push(format!("- {words}"));
                    notes.extend(self.leads(item).into_iter().map(|to| format!("  - {to}")));
                }
            }
        }
        self.list(&mut notes);
        if let Some(section) = part.section {
            for to in self.leads(section) {
                self.blocks.push(to);
            }
        }
    }

    fn list(&mut self, notes: &mut Vec<String>) {
        if !notes.is_empty() {
            self.blocks.push(std::mem::take(notes).join("\n"));
        }
    }

    fn media(&mut self, item: &Item) {
        let says = match self.outline.aside(item) {
            aside if aside.is_empty() => name(item),
            aside => format!("{} ({aside})", name(item)),
        };
        let src = item.src.as_deref().unwrap_or_default();
        if let Some(file) = self.around.images.get(src).cloned() {
            return self.picture(&says, &file);
        }
        let file = address(&format!("{}/{src}", self.around.board));
        let what = if item.kind == ItemKind::Video { "Video" } else { "Picture" };
        self.blocks.push(format!("{what}: [{}]({file})", plain(&says)));
    }

    fn with_aside(&self, item: &Item, words: String) -> String {
        match self.outline.aside(item) {
            aside if aside.is_empty() => words,
            aside => format!("{words} ({})", plain(&aside)),
        }
    }

    /// Where the arrows from an item lead that leave its part of the board.
    fn leads(&self, item: &Item) -> Vec<String> {
        self.outline.leads(item).iter().map(|to| plain(to)).collect()
    }

    /// Where something leads that is a block of its own, as a list under it.
    fn leads_under(&mut self, item: &Item) {
        let mut to = self.leads(item).into_iter().map(|to| format!("- {to}")).collect();
        self.list(&mut to);
    }

    /// Steps as a numbered list, which says at each where it leads unless that is only the next one.
    fn steps(&self, steps: &Steps) -> String {
        let mut out = Vec::new();
        let is_line = steps.is_line();
        let number = |id: &str| steps.items.iter().position(|item| item.id == id).map(|n| n + 1);
        for (n, item) in steps.items.iter().enumerate() {
            let words = match lines(item) {
                none if none.is_empty() => vec![plain(&name(item))],
                words => words,
            };
            let mark = format!("{}. ", n + 1);
            let indent = " ".repeat(mark.len());
            out.push(format!("{mark}{}", self.with_aside(item, broken(&words, &indent))));
            let mut more = Vec::new();
            if !is_line {
                for arrow in steps.from(&item.id) {
                    let to = steps.items.iter().find(|to| Some(&*to.id) == end(arrow));
                    let Some((to, at)) = to.and_then(|to| Some((to, number(&to.id)?))) else {
                        continue;
                    };
                    let to = format!("step {at}, {}", plain(&name(to)));
                    more.push(match arrow.heads {
                        Heads::Both => said(arrow, &format!("goes to {to}, and back")),
                        Heads::None => said(arrow, &format!("goes with {to}")),
                        _ => said(arrow, &format!("goes to {to}")),
                    });
                }
                let leads_on = steps.arrows.iter().any(|arrow| {
                    let back = arrow.heads != Heads::End && end(arrow) == Some(&item.id);
                    start(arrow) == Some(&item.id) || back
                });
                if !leads_on && n + 1 < steps.items.len() && self.outline.out(&item.id).is_empty() {
                    more.push("Ends here".into());
                }
            }
            more.extend(self.leads(item));
            out.extend(more.into_iter().map(|more| format!("{indent}- {more}")));
        }
        out.join("\n")
    }

    /// Items with dates as a table.
    fn plan(&self, items: &[&Item]) -> String {
        let has_owner = items.iter().any(|item| item.owner.is_some());
        let mut rows = vec![["When", "What", "Who"].map(String::from)];
        for item in items {
            let mut words = lines(item).join(" ");
            let said = self.outline.said(item);
            if !said.is_empty() {
                let _ = write!(words, " ({})", plain(&said));
            }
            let who = plain(item.owner.as_deref().unwrap_or_default());
            rows.push([plain(&when(item)), words, who]);
        }
        let columns = if has_owner { 3 } else { 2 };
        // As wide as the widest, as doc-canvas writes a table.
        let wide = |at: usize| rows.iter().map(|row| row[at].chars().count()).max().unwrap_or(0);
        let wide: Vec<usize> = (0..columns).map(|at| wide(at).max(3)).collect();
        let line = |cell: &dyn Fn(usize) -> String| {
            let cells: Vec<String> = (0..columns).map(cell).collect();
            format!("| {} |", cells.join(" | "))
        };
        let mut out: Vec<String> =
            rows.iter().map(|row| line(&|at| format!("{:1$}", row[at], wide[at]))).collect();
        out.insert(1, line(&|at| "-".repeat(wide[at])));
        out.join("\n")
    }
}

/// When an item is, in words. A board leaves the year out, but what is made of it is read later.
pub(crate) fn when(item: &Item) -> String {
    let year = |date: &str| date.split_once('-').map(|(year, _)| year.to_string());
    let whole = |date: &str| match board_draw::day(date) {
        day if day == date => day,
        day => format!("{day}, {}", year(date).unwrap_or_default()),
    };
    match (item.date.as_deref(), item.until.as_deref()) {
        (Some(from), Some(until)) if year(from) == year(until) => {
            format!("{} to {}", board_draw::day(from), whole(until))
        }
        (Some(from), Some(until)) => format!("{} to {}", whole(from), whole(until)),
        (Some(from), None) => whole(from),
        (None, _) => String::new(),
    }
}

/// Where an arrow leads, after what is written on it.
fn said(arrow: &Item, to: &str) -> String {
    match plain(&arrow.text) {
        words if words.is_empty() => {
            let mut letters = to.chars();
            letters.next().map(|c| c.to_uppercase().chain(letters).collect()).unwrap_or_default()
        }
        words => format!("{words}: {to}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::made_up;

    fn written(items: &str) -> String {
        let board = made_up(items);
        let around = Around {
            board: "../boards/refunds".into(),
            assets: "plan.canvas/assets".into(),
            images: [("assets/form.png".to_string(), "refunds.form.png".to_string())].into(),
            drawn: [(0, "refunds.how.png".to_string())].into(),
        };
        doc(&Outline::new(&board, None), "Refunds", &around)
    }

    #[test]
    fn each_section_is_a_heading_over_its_steps_its_dates_and_its_notes() {
        let out = written(
            r#"
{"id":"how","type":"section","x":0,"y":0,"width":900,"height":400,"text":"How it goes"}
{"id":"ask","type":"shape","x":50,"y":100,"width":200,"height":100,"text":"Ask"}
{"id":"check","type":"shape","x":350,"y":100,"width":200,"height":100,"text":"Is it right?","shape":"diamond"}
{"id":"pay","type":"shape","x":650,"y":100,"width":200,"height":100,"text":"Pay it back","owner":"Sam"}
{"id":"a1","type":"arrow","from":{"item":"ask"},"to":{"item":"check"}}
{"id":"a2","type":"arrow","from":{"item":"check"},"to":{"item":"pay"},"text":"yes"}
{"id":"a3","type":"arrow","from":{"item":"check"},"to":{"item":"ask"},"text":"no"}
{"id":"a4","type":"arrow","from":{"item":"pay"},"to":{"item":"n2"}}
{"id":"ideas","type":"section","x":0,"y":500,"width":900,"height":400,"text":"Ideas"}
{"id":"n1","type":"note","x":50,"y":610,"width":200,"height":200,"text":"One form\nfor *all*"}
{"id":"n2","type":"note","x":300,"y":600,"width":200,"height":200,"text":"Say when it comes"}
{"id":"s1","type":"sticker","x":230,"y":790,"width":40,"height":40,"sticker":"thumbs-up"}
{"id":"s2","type":"sticker","x":200,"y":790,"width":40,"height":40,"sticker":"thumbs-up"}
{"id":"in","type":"section","x":520,"y":560,"width":360,"height":300,"text":"Later"}
{"id":"pic","type":"image","x":540,"y":600,"width":200,"height":100,"src":"assets/form.png","alt":"The form"}
{"id":"clip","type":"video","x":540,"y":720,"width":200,"height":100,"src":"assets/a tour.mp4","alt":"A tour"}
{"id":"p1","type":"note","x":1000,"y":0,"width":200,"height":200,"text":"Ship","date":"2027-02-01","until":"2027-02-05","owner":"Dana"}
{"id":"p2","type":"note","x":1300,"y":0,"width":200,"height":200,"text":"Test","date":"2027-01-11"}
{"id":"t","type":"text","x":1000,"y":300,"width":200,"height":30,"text":"1. By spring"}
"#,
        );
        let wanted = r#"# Refunds

From the board [Refunds](../boards/refunds/board.jsonl).

## How it goes

![How it goes, as it is drawn on the board](plan.canvas/assets/refunds.how.png)

1. Ask
   - Goes to step 2, Is it right?
2. Is it right?
   - yes: goes to step 3, Pay it back
   - no: goes to step 1, Ask
3. Pay it back (Sam)
   - Leads to Say when it comes, in Ideas

## Ideas

- One form\
  for \*all\* (2 thumbs up)
- Say when it comes

### Later

![The form](plan.canvas/assets/refunds.form.png)

Video: [A tour](../boards/refunds/assets/a%20tour.mp4)

## Also on the board

| When                 | What | Who  |
| -------------------- | ---- | ---- |
| Jan 11, 2027         | Test |      |
| Feb 1 to Feb 5, 2027 | Ship | Dana |

1\. By spring
"#;
        assert_eq!(out, wanted);
    }

    #[test]
    fn steps_in_a_line_say_only_what_they_are() {
        let out = written(
            r#"
{"id":"b","type":"note","x":300,"y":0,"width":100,"height":100,"text":"Second"}
{"id":"a","type":"note","x":0,"y":0,"width":100,"height":100,"text":"First"}
{"id":"c","type":"note","x":0,"y":300,"width":100,"height":100,"text":"Third"}
{"id":"ab","type":"arrow","from":{"item":"a"},"to":{"item":"b"}}
{"id":"bc","type":"arrow","from":{"item":"b"},"to":{"item":"c"}}
"#,
        );
        assert!(out.ends_with("\n\n1. First\n2. Second\n3. Third\n"), "{out}");
    }

    #[test]
    fn a_timeline_is_one_plan_and_not_a_part_for_each_lane() {
        let out = written(
            r#"
{"id":"l1","type":"section","x":0,"y":0,"width":900,"height":300,"text":"Dana","timeline":"t"}
{"id":"l2","type":"section","x":0,"y":320,"width":900,"height":300,"text":"Sam","timeline":"t"}
{"id":"h1","type":"text","x":50,"y":-40,"width":200,"height":30,"text":"Jan","timeline":"t"}
{"id":"p1","type":"note","x":300,"y":50,"width":200,"height":200,"text":"Ship","date":"2027-02-01","owner":"Dana"}
{"id":"p2","type":"note","x":50,"y":350,"width":200,"height":200,"text":"Test","date":"2027-01-11","owner":"Sam"}
"#,
        );
        assert!(out.contains("## Timeline\n"), "{out}");
        assert!(
            out.ends_with("| Jan 11, 2027 | Test | Sam  |\n| Feb 1, 2027  | Ship | Dana |\n"),
            "{out}"
        );
        assert!(!out.contains("## Dana"), "{out}");
    }

    #[test]
    fn a_lane_by_itself_has_its_dates_with_their_years() {
        let board = made_up(
            r#"
{"id":"l","type":"section","x":0,"y":0,"width":900,"height":300,"text":"Dana","timeline":{}}
{"id":"a","type":"note","x":50,"y":60,"width":200,"height":200,"text":"Plan","date":"2026-11-30","until":"2027-02-01"}
{"id":"b","type":"note","x":350,"y":60,"width":200,"height":200,"text":"Build","date":"2027-03-01","until":"2027-03-09"}
"#,
        );
        let out = doc(&Outline::new(&board, Some("l")), "Dana", &Around::default());
        for says in ["Nov 30, 2026 to Feb 1, 2027", "Mar 1 to Mar 9, 2027"] {
            assert!(out.contains(says), "{out}");
        }
    }

    #[test]
    fn pictures_that_arrows_join_come_along() {
        let out = written(
            r#"
{"id":"a","type":"image","x":0,"y":0,"width":300,"height":200,"src":"assets/form.png","alt":"The form"}
{"id":"b","type":"shape","x":500,"y":0,"width":200,"height":100,"text":"Send"}
{"id":"c","type":"arrow","from":{"item":"a"},"to":{"item":"b"}}
"#,
        );
        assert!(out.contains("1. The form\n2. Send\n\n![The form]("), "{out}");
    }

    #[test]
    fn a_question_comes_before_the_correction_that_goes_back_to_it() {
        let out = written(
            r#"
{"id":"pick","type":"shape","x":0,"y":140,"width":200,"height":100,"text":"Pick"}
{"id":"safe","type":"shape","shape":"diamond","x":280,"y":110,"width":200,"height":160,"text":"Safe?"}
{"id":"change","type":"shape","x":560,"y":0,"width":200,"height":100,"text":"Change"}
{"id":"build","type":"shape","x":560,"y":140,"width":200,"height":100,"text":"Build"}
{"id":"a1","type":"arrow","from":{"item":"pick"},"to":{"item":"safe"}}
{"id":"a2","type":"arrow","from":{"item":"safe"},"to":{"item":"build"},"text":"Yes"}
{"id":"a3","type":"arrow","from":{"item":"safe"},"to":{"item":"change"},"text":"No"}
{"id":"a4","type":"arrow","from":{"item":"change"},"to":{"item":"safe"}}
"#,
        );
        let at = |step: &str| out.find(step).unwrap_or_else(|| panic!("{step} is not in {out}"));
        let steps = ["1. Pick", "2. Safe?", "3. Change", "4. Build"].map(at);
        assert!(steps.is_sorted(), "{out}");
    }

    #[test]
    fn no_words_on_arrows_and_no_votes_get_lost() {
        let out = written(
            r#"
{"id":"p","type":"section","x":0,"y":0,"width":900,"height":300,"text":"Plan"}
{"id":"a","type":"note","x":50,"y":60,"width":200,"height":200,"text":"Build","date":"2027-01-11"}
{"id":"b","type":"note","x":350,"y":60,"width":200,"height":200,"text":"Ship","date":"2027-02-01"}
{"id":"l","type":"section","x":0,"y":400,"width":900,"height":500,"text":"Launch"}
{"id":"c","type":"note","x":50,"y":460,"width":200,"height":200,"text":"Tell them"}
{"id":"i","type":"image","x":350,"y":460,"width":200,"height":200,"src":"assets/form.png","alt":"The form"}
{"id":"s","type":"sticker","x":400,"y":500,"width":40,"height":40,"sticker":"star"}
{"id":"a1","type":"arrow","from":{"item":"b"},"to":{"item":"c"},"text":"blocks"}
{"id":"a2","type":"arrow","from":{"item":"c"},"to":{"x":700,"y":700},"text":"needs a sign-off"}
{"id":"a3","type":"arrow","from":{"x":2000,"y":0},"to":{"x":2100,"y":0},"text":"some day"}
"#,
        );
        for says in [
            "- Ship. blocks: leads to Tell them, in Launch",
            "- From Tell them: needs a sign-off",
            "![The form (1 star)]",
            "## Also on the board\n\n- some day",
        ] {
            assert!(out.contains(says), "{says} is not in {out}");
        }
    }

    #[test]
    fn one_section_takes_only_the_arrows_in_its_picture() {
        let board = made_up(
            r#"
{"id":"s","type":"section","x":0,"y":0,"width":900,"height":300,"text":"Plan"}
{"id":"a","type":"note","x":50,"y":60,"width":200,"height":200,"text":"Build"}
{"id":"in","type":"arrow","from":{"item":"a"},"to":{"x":500,"y":100},"text":"inside"}
{"id":"out","type":"arrow","from":{"item":"a"},"to":{"x":500,"y":900},"text":"outside"}
"#,
        );
        let out = doc(&Outline::new(&board, Some("s")), "Plan", &Around::default());
        assert!(out.contains("inside") && !out.contains("outside"), "{out}");
    }

    #[test]
    fn words_never_become_markup() {
        for (words, wanted) in [
            ("# no heading", "\\# no heading"),
            ("- no list", "\\- no list"),
            ("a <b> | c_d _e_", "a \\<b> \\| c_d \\_e\\_"),
            (":::embed", "\\:::embed"),
            ("AT&T &amp; co", "AT&T \\&amp; co"),
            ("https://shop.example/a_b*c", "https://shop.example/a_b*c"),
            ("[x](y) ![z]", "\\[x\\](y) !\\[z\\]"),
        ] {
            assert_eq!(plain(words), wanted);
        }
    }

    #[test]
    fn bold_words_are_bold() {
        let out = written(
            r#"
{"id":"n1","type":"note","x":0,"y":0,"width":200,"height":200,"text":"Lights over\nthe long *table* again, 2 of them","boldWords":[{"words":"over\nthe"},{"words":"*table*"},{"words":"em"}]}
{"id":"n2","type":"note","x":300,"y":0,"width":200,"height":200,"text":"1. All of it","bold":true}
"#,
        );
        let wanted = "- Lights **over**\\\n  **the** long **\\*table\\*** again, 2 of th**em**";
        assert!(out.contains(wanted), "{out}");
        assert!(out.contains("- **1\\. All of it**"), "{out}");
    }
}
