use design_model::{
    Board, End, Item, ItemKind, ItemSuggestion, ReadError, Rect, Shape, Thread, date_of, read_day,
};
use serde_json::Value;

const EXAMPLE: &[u8] = include_bytes!("../../../examples/onboarding/board.jsonl");
const HEAD: &str = r#"{"type":"board","version":1,"title":"Plan"}"#;

fn read(lines: &str) -> Result<Board, ReadError> {
    Board::read(format!("{HEAD}\n{lines}").as_bytes())
}

fn placed(id: &str, kind: ItemKind, rect: Rect) -> (String, Item) {
    let mut item = Item::new(id, kind);
    item.set_rect(rect);
    (id.into(), item)
}

#[test]
fn the_example_reads_and_writes_back_the_same_bytes() {
    let board = Board::read(EXAMPLE).unwrap();
    assert_eq!(board.head.title, "Onboarding plan");
    assert_eq!(board.items["ready"].shape, Some(Shape::Diamond));
    assert_eq!(board.problems(), [""; 0]);
    assert_eq!(String::from_utf8(board.to_file()).unwrap(), String::from_utf8_lossy(EXAMPLE));
    let sections = board.sections();
    assert_eq!(sections["setup"], "plan");
    assert_eq!(sections["who-helps"], "questions");
    assert!(!sections.contains_key("plan") && !sections.contains_key("setup-to-ready"));
}

#[test]
fn the_files_beside_the_example_read_and_write_back_the_same() {
    let same = |was: &[u8], now: Vec<u8>| {
        let read = |bytes: &[u8]| serde_json::from_slice::<Value>(bytes).unwrap();
        assert_eq!(read(was), read(&now));
    };
    let bytes = include_bytes!("../../../examples/onboarding/comments/name-owners.json");
    let thread = Thread::read(bytes).unwrap();
    assert_eq!(thread.anchor.area, Some(Rect::new(40.0, 80.0, 600.0, 200.0)));
    same(bytes, thread.to_file());
    let bytes =
        include_bytes!("../../../examples/onboarding/suggestions/who-pays-20261222091519000.json");
    let suggestion = ItemSuggestion::read(bytes).unwrap();
    assert_eq!(suggestion.kind(), "add");
    same(bytes, suggestion.to_file());
}

#[test]
fn a_file_written_by_hand_is_put_in_order_and_filled_in() {
    let text = format!(
        "{}\n\n{HEAD}\r\n{}\n",
        r#"{"type":"note","id":"b","text":"Hi"}"#, r#"{"id":"a","type":"arrow","x":3}"#
    );
    let board = Board::read(text.as_bytes()).unwrap();
    assert_eq!(board.items["b"].rect(), Some(Rect::new(0.0, 0.0, 200.0, 200.0)));
    let file = String::from_utf8(board.to_file()).unwrap();
    let starts: Vec<&str> = file.lines().map(|l| &l[..10]).collect();
    assert_eq!(starts, [r#"{"type":"b"#, r#"{"id":"a","#, r#"{"id":"b","#]);
    assert_eq!(Board::read(file.as_bytes()).unwrap(), board);
}

#[test]
fn what_a_newer_version_wrote_is_kept_or_refused() {
    let line = r#"{"id":"a","type":"table","x":0,"y":0,"width":9,"height":9,"shape":"star","route":"loop","cells":[1]}"#;
    let board = read(line).unwrap();
    assert_eq!(board.items["a"].kind, ItemKind::Other("table".into()));
    assert_eq!(String::from_utf8(board.to_file()).unwrap().lines().nth(1), Some(line));
    assert!(board.problems()[0].contains("`table`"));
    // One with no place we know of gets none.
    let group = r#"{"id":"g","type":"group","members":["a"]}"#;
    let kept = String::from_utf8(read(group).unwrap().to_file()).unwrap();
    assert_eq!(kept.lines().nth(1), Some(group));
    let newer = Board::read(b"{\"id\":\"a\",\"type\":{}}\n{\"type\":\"board\",\"version\":2}");
    assert!(matches!(newer, Err(ReadError::Newer { found: 2, .. })));
}

#[test]
fn what_would_lose_work_is_refused_with_its_place() {
    for (lines, says) in [
        (r#"{"id":"a","type":"note"}"#.repeat(2), "line 2"),
        ("<<<<<<< ours".into(), "line 2: expected value"),
        ([r#"{"id":"a","type":"note"}"#; 2].join("\n"), "two items have the id `a`"),
        (r#"{"id":"../a","type":"note"}"#.into(), "`../a`"),
        (HEAD.into(), "2 lines have the type `board`"),
    ] {
        let why = read(&lines).unwrap_err().to_string();
        assert!(why.contains(says), "{why}");
    }
    let why = Board::read(br#"{"id":"a","type":"note"}"#).unwrap_err().to_string();
    assert!(why.contains("no line has the type `board`"), "{why}");
}

#[test]
fn an_item_is_in_the_smallest_section_around_its_middle() {
    let mut board = Board::new("Plan");
    board.items.extend([
        placed("big", ItemKind::Section, Rect::new(0.0, 0.0, 1000.0, 1000.0)),
        placed("small", ItemKind::Section, Rect::new(100.0, 100.0, 300.0, 300.0)),
        // The same size and place as another, so neither is in the other.
        placed("twin", ItemKind::Section, Rect::new(100.0, 100.0, 300.0, 300.0)),
        placed("in", ItemKind::Note, Rect::new(300.0, 300.0, 190.0, 190.0)),
        placed("out", ItemKind::Note, Rect::new(950.0, 0.0, 200.0, 200.0)),
    ]);
    let sections = board.sections();
    assert_eq!((sections["small"], sections["twin"]), ("big", "big"));
    assert_eq!(sections["in"], "small");
    assert!(!sections.contains_key("out") && !sections.contains_key("big"));
}

#[test]
fn an_item_takes_the_arrows_bound_to_it_along_when_it_goes() {
    let mut board = Board::read(EXAMPLE).unwrap();
    assert_eq!(board.remove(&["setup".into()]), ["invite-to-setup", "setup", "setup-to-ready"]);
    assert_eq!(board.problems(), [""; 0]);
    let mut loose = Item::new("loose", ItemKind::Arrow);
    (loose.from, loose.to) = (Some(End::on("setup")), None);
    board.items.insert("loose".into(), loose);
    let problems = board.problems();
    assert!(problems[0].contains("`setup`, which is not on the board"), "{problems:?}");
    assert!(problems[1].contains("no place in its `to`"), "{problems:?}");
}

#[test]
fn a_level_stroke_is_fine_and_a_picture_from_elsewhere_is_not() {
    let stroke = r#"{"id":"a","type":"stroke","x":0,"y":0,"width":120,"height":0,"points":[[0,0],[120,0]],"z":1.004}"#;
    let board = read(stroke).unwrap();
    assert_eq!(board.problems(), [""; 0]);
    assert_eq!(String::from_utf8(board.to_file()).unwrap().lines().nth(1), Some(stroke));
    for src in ["https://pictures.example/p.png", "assets/../../secret.png", "p.png"] {
        let line = format!(r#"{{"id":"a","type":"image","src":"{src}"}}"#);
        assert!(read(&line).unwrap().problems()[0].contains(src));
    }
}

#[test]
fn both_sides_of_a_suggestion_are_the_item_it_is_about() {
    let file = r#"{"version":1,"author":{"kind":"claude","name":"Claude"},"createdAt":"2026-12-22T09:15:19Z",
        "reason":"Why","item":"a","after":{"id":"../b","type":"note"}}"#;
    let after = ItemSuggestion::read(file.as_bytes()).unwrap().after.unwrap();
    assert_eq!((after.id.as_str(), after.width), ("a", Some(200.0)));
    let bad = file.replace(r#""item":"a""#, r#""item":"../b""#);
    assert!(ItemSuggestion::read(bad.as_bytes()).is_err());
}

#[test]
fn days_are_counted_and_read() {
    for (text, day) in [("1970-01-01", 0), ("2000-02-29", 11_016), ("2027-01-11", 20_829)] {
        assert_eq!(read_day(text), Some(day));
        let (y, m, d) = date_of(day);
        assert_eq!(format!("{y:04}-{m:02}-{d:02}"), text);
    }
    for text in ["2027-02-29", "2027-13-01", "2027-1-1", "11-01-2027", "é027-01-1", ""] {
        assert_eq!(read_day(text), None, "{text}");
    }
    let late = read(r#"{"id":"a","type":"note","date":"soon"}"#).unwrap();
    assert!(late.problems()[0].contains("`soon`"));
}

#[test]
fn some_words_are_bold_where_they_stand() {
    let read = |text: &str, bold: &str| {
        let line = format!(
            r#"{{"id":"n","type":"note","text":{},"boldWords":{bold}}}"#,
            serde_json::to_string(text).unwrap()
        );
        let item: design_model::Item = serde_json::from_str(&line).unwrap();
        assert_eq!(serde_json::to_value(&item).unwrap()["boldWords"].to_string(), bold);
        item.bold_in().into_iter().map(|range| item.text[range].to_string()).collect::<Vec<_>>()
    };
    let two = "the cat and the dog";
    assert_eq!(read(two, r#"[{"words":"the"}]"#), ["the"]);
    assert_eq!(read(two, r#"[{"words":"the","nth":2},{"words":"dog"}]"#), ["the dog"]);
    assert_eq!(read(two, r#"[{"words":"the","nth":3},{"words":"cow"}]"#), [""; 0]);
    assert_eq!(read("é é é", r#"[{"words":"é","nth":3},{"words":"é"}]"#), ["é", "é"]);
}
