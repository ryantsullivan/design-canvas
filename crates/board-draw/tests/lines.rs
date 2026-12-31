//! The lines of arrows are the ones the page finds. `lines.json` has made-up boards with the lines
//! that the page's own code finds on them: `canvas/test/board-draw.test.ts` writes and checks it.

use std::collections::BTreeMap;

use board_draw::lines;
use design_model::Board;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
struct Known {
    items: Vec<Value>,
    /// The corners of each line one after another, in hundredths of a pixel.
    lines: BTreeMap<String, Option<Vec<f64>>>,
    /// The middle of the words of each, and how wide they may get.
    words: BTreeMap<String, Vec<f64>>,
}

#[test]
fn arrows_take_the_way_they_take_on_the_page() {
    let boards: Vec<Known> = serde_json::from_str(include_str!("lines.json")).unwrap();
    let (mut arrows, mut spots) = (0, 0);
    for (n, known) in boards.iter().enumerate() {
        let mut file = String::from("{\"type\":\"board\",\"version\":1,\"title\":\"Made up\"}\n");
        for item in &known.items {
            file.push_str(&format!("{item}\n"));
        }
        let board = Board::read(file.as_bytes()).unwrap();
        let found = lines(&board);
        for (id, line) in &known.lines {
            let own = found.get(id.as_str());
            assert_eq!(own.is_some(), line.is_some(), "board {n}, {id}");
            let (Some(own), Some(line)) = (own, line) else { continue };
            let own: Vec<f64> = own.path.iter().flat_map(|p| [p.0 * 100.0, p.1 * 100.0]).collect();
            let near =
                own.len() == line.len() && own.iter().zip(line).all(|(a, b)| (a - b).abs() <= 1.0);
            assert!(near, "board {n}, {id}\n  here: {own:?}\n  page: {line:?}");
            arrows += 1;
        }
        let own: BTreeMap<&str, Vec<f64>> = found
            .iter()
            .filter_map(|(id, line)| Some((*id, line.words?)))
            .map(|(id, on)| (id, [on.at.0, on.at.1, on.room].map(|n| n * 100.0).to_vec()))
            .collect();
        assert_eq!(own.len(), known.words.len(), "board {n}");
        for (id, on) in &known.words {
            let near = own[id.as_str()].iter().zip(on).all(|(a, b)| (a - b).abs() <= 1.0);
            assert!(near, "board {n}, {id}\n  here: {:?}\n  page: {on:?}", own[id.as_str()]);
            spots += 1;
        }
    }
    assert!(arrows > 300 && spots > 150, "{arrows}, {spots}");
}

#[test]
fn notes_are_the_same_in_dark_and_what_lies_on_one_is_as_dark() {
    let head = r#"{"type":"board","version":1,"title":"Plan"}"#;
    let lines = [
        r#"{"id":"a","type":"note","x":0,"y":0,"text":"Call"}"#,
        r#"{"id":"on","type":"text","x":20,"y":150,"width":100,"height":24,"text":"On it"}"#,
        r#"{"id":"off","type":"text","x":400,"y":0,"width":100,"height":24,"text":"Beside"}"#,
        r#"{"id":"ab","type":"text","x":150,"y":60,"width":100,"height":24,"text":"Across"}"#,
        r#"{"id":"d","type":"shape","shape":"diamond","x":0,"y":400,"width":200,"height":200}"#,
        r#"{"id":"no","type":"text","x":160,"y":570,"width":36,"height":24,"text":"Yes"}"#,
    ];
    let board = design_model::Board::read(format!("{head}\n{}", lines.join("\n")).as_bytes());
    let html = board_draw::draw(&board.unwrap(), None, true).unwrap().html;
    assert!(html.contains("#ffe58f") && html.contains("#191918"), "{html}");
    let ink = |words: &str| {
        let before = &html[..html.find(words).unwrap()];
        before[before.rfind("color:#").unwrap() + 6..][..7].to_string()
    };
    assert_eq!([ink("On it"), ink("Beside")], ["#1f1e1c", "#f2f1ed"]);
    // What is partly on it has the board behind it, and the corner beside a diamond is the board.
    assert_eq!([ink("Across"), ink("Yes")], ["#f2f1ed"; 2]);
    assert_eq!(html.matches("height:24px;background:#191918").count(), 1, "{html}");
}

#[test]
fn the_title_of_a_section_shows_over_what_lies_on_it_without_words() {
    let head = r#"{"type":"board","version":1,"title":"Plan"}"#;
    let html = |y: i32, words: &str| {
        let section =
            r#"{"id":"s","type":"section","x":0,"y":0,"width":600,"height":400,"text":"Ideas"}"#;
        let note = format!(r#"{{"id":"a","type":"note","x":20,"y":{y},"text":"{words}"}}"#);
        let board = design_model::Board::read(format!("{head}\n{section}\n{note}").as_bytes());
        board_draw::draw(&board.unwrap(), None, false).unwrap().html
    };
    assert_eq!(html(60, "Call").matches("Ideas").count(), 1);
    // Words that lie on it are not written over.
    assert_eq!(html(10, "Call").matches("Ideas").count(), 1);
    assert_eq!(html(10, "").matches("Ideas").count(), 2);
}

#[test]
fn words_that_read_from_the_right_start_there() {
    let lines = [
        r#"{"type":"board","version":1,"title":"Plan"}"#,
        r#"{"id":"s","type":"section","x":0,"y":0,"width":600,"height":400,"text":"أفكار"}"#,
        r#"{"id":"a","type":"note","x":20,"y":100,"text":"1. שלום world"}"#,
        r#"{"id":"b","type":"note","x":300,"y":100,"text":"Hello مرحبا"}"#,
    ];
    let board = design_model::Board::read(lines.join("\n").as_bytes()).unwrap();
    let html = board_draw::draw(&board, None, false).unwrap().html;
    let turned = |words: &str| {
        let before = html.split(words).next().unwrap();
        before[before.rfind("<div").unwrap()..].contains("direction:rtl")
    };
    assert_eq!([turned("أفكار"), turned("1. שלום"), turned("Hello")], [true, true, false]);
}

#[test]
fn a_note_has_an_edge_in_the_shade_of_its_color() {
    let of = |color: &str| {
        let head = r#"{"type":"board","version":1,"title":"Plan"}"#;
        let note = format!(r#"{{"id":"a","type":"note","x":0,"y":0,"color":"{color}"}}"#);
        let board = Board::read(format!("{head}\n{note}").as_bytes()).unwrap();
        board_draw::draw(&board, None, false).unwrap().html
    };
    assert!(of("yellow").contains("border:1px solid #c99a1a80"), "{}", of("yellow"));
    assert!(of("blue").contains("border:1px solid #3572ad80"), "{}", of("blue"));
}
