//! The tables of `docs/CHARTS.md` are written from the list. After changing the list, run
//! `UPDATE_CHARTS=1 cargo test -p canvas-chart-file --test page` and commit the page.

use canvas_chart_file::*;

fn table(head: &[&str], rows: Vec<Vec<String>>) -> String {
    let head: Vec<String> = head.iter().map(|cell| cell.to_string()).collect();
    let all = || std::iter::once(&head).chain(&rows);
    let wide: Vec<usize> = (0..head.len())
        .map(|i| all().map(|r| r[i].chars().count()).max().unwrap().max(3))
        .collect();
    let line = |cells: &[String]| {
        let cells = cells.iter().zip(&wide).map(|(cell, wide)| format!(" {cell:<wide$} |"));
        format!("|{}\n", cells.collect::<String>())
    };
    let rule: Vec<String> = wide.iter().map(|wide| "-".repeat(*wide)).collect();
    let rows: String = rows.iter().map(|row| line(row)).collect();
    format!("{}{}{rows}", line(&head), line(&rule))
}

fn code(text: &str) -> String {
    format!("`{text}`")
}

fn list(all: impl Iterator<Item = String>) -> String {
    all.collect::<Vec<_>>().join(", ")
}

fn charts() -> String {
    let rows = CHARTS.iter().map(|chart| {
        let kinds = match chart.kinds.len() {
            0..=2 => chart.kinds.iter().map(|k| code(k.word())).collect::<Vec<_>>().join(" or "),
            _ => "any chart".into(),
        };
        let sets = list(
            chart
                .sets
                .iter()
                .map(|(key, json)| code(&format!("{key}: {}", json.trim_matches('"')))),
        );
        let when = match chart.stage {
            Stage::Today => "Today",
            Stage::First => "Step 1",
            Stage::Round => "Chart round",
            Stage::Later => "Step 4",
            Stage::Slides => "Slides",
        };
        vec![
            chart.added.map_or(String::new(), |n| n.to_string()),
            chart.label.into(),
            kinds,
            sets,
            list(chart.needs.iter().map(|f| f.word().into())),
            when.into(),
        ]
    });
    table(
        &["New", "Chart", "Kind", "What makes it this one", "Fields it needs", "When"],
        rows.collect(),
    )
}

fn settings() -> String {
    let rows = SETTINGS.iter().map(|one| {
        let name = match (one.each, one.takes) {
            (Some(Names::Marks), Takes::Mark(kind)) => format!("marks.<id>: {} …", kind.word()),
            (Some(names), _) => {
                let name = match names {
                    Names::Columns => "column",
                    Names::Points => "point",
                    _ => "series",
                };
                format!("{}.<{name}>", one.key)
            }
            _ => one.key.into(),
        };
        let takes = match one.takes {
            Takes::OneOf(_) if one.key == "kind" => "a kind, see above".into(),
            Takes::OneOf(words) => list(words.iter().map(|(word, _)| code(word))),
            Takes::SomeOf(words) => {
                format!("some of {}", list(words.iter().map(|(word, _)| code(word))))
            }
            Takes::YesNo => "true or false".into(),
            Takes::Number(least, most) if most > 1e9 => {
                if least == 0.0 {
                    "a number from 0".into()
                } else {
                    "a number".into()
                }
            }
            Takes::Number(least, most) => format!("{least} to {most}"),
            Takes::Whole(least, most) => format!("{least} to {most}, whole"),
            Takes::Pair => "`[from, to]`".into(),
            Takes::Move => "`[right, down]`, as shares".into(),
            Takes::Text => "text".into(),
            Takes::Texts => "a list of names".into(),
            Takes::Format => "a number format".into(),
            Takes::Color => "a color".into(),
            Takes::Colors => "two or three colors".into(),
            Takes::Points => "a list of points".into(),
            Takes::Mark(_) => "a line".into(),
        };
        let default = match one.default {
            Unset::Nothing => "nothing".into(),
            Unset::Is(json) => code(json.trim_matches('"')),
            Unset::Rule(rule) => rule.into(),
            Unset::Kit(name) => format!("the kit: {name}"),
        };
        let part = |part: &Part| match part {
            Part::CategoryAxis => "category axis",
            Part::ValueAxis => "value axis",
            Part::Shape => "bar, line or dot",
            Part::Label => "label",
            Part::Legend => "legend",
            Part::Words => "words",
            Part::Empty => "empty part",
            Part::Charts => "several charts",
        };
        let reach = match one.reach {
            Reach::Beside => "Beside",
            Reach::Drag => "Drag or type",
            Reach::Pick => "Pick or drop",
            Reach::Search => "Search",
            Reach::Automatic => "By a rule",
        };
        let parts = list(one.at.iter().map(|p| part(p).into()));
        vec![code(&name), one.label.into(), takes, default, format!("{reach}: {parts}")]
    });
    table(&["Name", "On the screen", "Values", "Default", "Where"], rows.collect())
}

fn kit() -> String {
    let from_kit = SETTINGS.iter().filter_map(|one| match one.default {
        Unset::Kit(name) => Some(vec![code(one.key), one.label.into(), name.into()]),
        _ => None,
    });
    table(&["Name", "On the screen", "In the sheet add-on today"], from_kit.collect())
}

/// What becomes of each setting in an Office file.
fn office() -> String {
    let rows = [
        (Office::Same, "The chart there has the same setting"),
        (Office::WorkedOut, "Worked out in its rows, labels, colors or axis ends"),
        (Office::Drawn, "Drawn on top, and grouped with the chart"),
        (Office::InPicture, "Part of a chart drawn as shapes, or of a table"),
        (Office::Nothing, "Nothing"),
    ];
    let rows = rows.map(|(office, words)| {
        let of = SETTINGS.iter().filter(|one| one.office == office);
        vec![words.into(), list(of.map(|one| code(&one.name())))]
    });
    table(&["In the file", "Settings"], rows.into())
}

/// Puts a table between its two marks.
fn put(page: &mut String, name: &str, table: &str) {
    let (open, close) = (format!("<!-- {name} -->\n"), format!("<!-- /{name} -->"));
    let start = page.find(&open).expect("the page has the mark") + open.len();
    let end = page.find(&close).expect("the page has the closing mark");
    page.replace_range(start..end, &format!("\n{table}\n"));
}

#[test]
fn the_page_has_the_list_as_it_is() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../docs/CHARTS.md");
    // Git may have given it the line ends of Windows.
    let had = std::fs::read_to_string(path).unwrap().replace("\r\n", "\n");
    let mut page = had.clone();
    put(&mut page, "charts", &charts());
    put(&mut page, "settings", &settings());
    put(&mut page, "kit", &kit());
    put(&mut page, "office", &office());
    if std::env::var_os("UPDATE_CHARTS").is_some() {
        std::fs::write(path, page).unwrap();
        return;
    }
    assert!(page == had, "docs/CHARTS.md is behind the list: see the top of this test");
}
