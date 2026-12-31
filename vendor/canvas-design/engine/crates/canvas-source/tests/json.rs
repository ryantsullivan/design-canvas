//! Reading JSON files: the ways the rows can be written, and what does not fit a table.

use canvas_data::{Datum, Reads};
use canvas_source::{Found, Unread, count, discover, format_of, scan};
use canvas_values::files::{DataType, SourceFile};
use canvas_values::{CellValue, ErrorCode};

struct Project(tempfile::TempDir, String);

impl Project {
    fn with(path: &str, content: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(path), content).unwrap();
        Self(dir, path.into())
    }

    fn source(&self, sheet: Option<&str>) -> SourceFile {
        SourceFile {
            path: self.1.clone(),
            format: format_of(&self.1).unwrap(),
            delimiter: None,
            decimal: None,
            skip: None,
            sheet: sheet.map(str::to_string),
            other: Default::default(),
        }
    }

    fn found(&self) -> Found {
        discover(self.0.path(), &self.source(None), &[]).unwrap()
    }

    fn unread(&self, sheet: Option<&str>) -> String {
        discover(self.0.path(), &self.source(sheet), &[]).unwrap_err().why
    }

    fn rows(&self, from: &Reads) -> Result<(Vec<Vec<CellValue>>, Vec<String>), Unread> {
        let names: Vec<String> = from.columns.iter().map(|c| c.name.clone()).collect();
        let mut rows = Vec::new();
        let notes = scan(self.0.path(), from, &names, &mut |row| {
            rows.push(row.iter().map(owned).collect());
            true
        })?;
        assert_eq!(count(self.0.path(), from).unwrap(), rows.len() as u64);
        Ok((rows, notes))
    }
}

fn owned(value: &Datum) -> CellValue {
    match value {
        Datum::Blank => CellValue::Blank,
        Datum::Number(n) => CellValue::number(*n),
        Datum::Bool(b) => CellValue::Bool(*b),
        Datum::Text(text) => CellValue::Text(text.to_string()),
        Datum::Error(error) => CellValue::error(*error),
    }
}

fn kinds(found: &Found) -> Vec<(&str, DataType)> {
    found.columns.iter().map(|(name, column)| (name.as_str(), column.kind)).collect()
}

fn text(text: &str) -> CellValue {
    CellValue::Text(text.into())
}

use CellValue::{Blank, Number as N};
use DataType::{Boolean, Date, Number, Text};

#[test]
fn the_same_rows_in_each_way_of_writing_them() {
    let one = r#"{"Shop":"Old Mill","Sales":10.5,"Day":"2027-01-05","Open":true}"#;
    let two = r#"{"Shop":"Zürich","Sales":null,"Day":"2027-02-28","Open":false}"#;
    for (name, content, sheet) in [
        ("a.json", format!("\u{feff} [{one},\n{two}]\n"), None),
        ("a.jsonl", format!("{one}\n{two}\n"), None),
        ("a.ndjson", format!("{one}\r\n\r\n{two}"), None),
        ("a.json", format!(r#"{{"rows":[{one},{two}]}}"#), Some("rows")),
        (
            "a.json",
            format!(r#"{{"ok":true,"n":[1,2],"data":{{"sales":[{one},{two}],"next":null}}}}"#),
            Some("data.sales"),
        ),
    ] {
        let project = Project::with(name, &content);
        let found = project.found();
        assert_eq!(
            kinds(&found),
            [("Shop", Text), ("Sales", Number), ("Day", Date), ("Open", Boolean)]
        );
        assert_eq!((found.rows, found.source.sheet.as_deref()), (2, sheet));
        assert_eq!(found.columns[1].1.blanks, 1);
        let (rows, notes) = project.rows(&found.reads(&[])).unwrap();
        assert_eq!(rows[0], [text("Old Mill"), N(10.5), N(46_392.0), CellValue::Bool(true)]);
        assert_eq!(rows[1], [text("Zürich"), Blank, N(46_446.0), CellValue::Bool(false)]);
        assert!(notes.is_empty());
    }
}

#[test]
fn fields_that_only_some_rows_have() {
    let project = Project::with("a.json", r#"[{"a":1},{"b":2,"a":3},{"c":"x"},{}]"#);
    let found = project.found();
    assert_eq!(kinds(&found), [("a", Number), ("b", Number), ("c", Text)]);
    let blanks: Vec<u64> = found.columns.iter().map(|(_, c)| c.blanks).collect();
    assert_eq!(blanks, [2, 3, 3]);
    let (rows, _) = project.rows(&found.reads(&[])).unwrap();
    let expected = [
        [N(1.0), Blank, Blank],
        [N(3.0), N(2.0), Blank],
        [Blank, Blank, text("x")],
        [Blank, Blank, Blank],
    ];
    assert_eq!(rows, expected);

    // One that no row has any more is no column of blanks.
    let mut from = found.reads(&[]);
    from.columns[0].from = Some("gone".into());
    let why = project.rows(&from).unwrap_err().why;
    assert!(why.contains("has no column `gone` any more; its columns are a, b, c"), "{why}");
}

#[test]
fn objects_inside_become_columns_and_lists_are_named() {
    let project = Project::with(
        "a.json",
        r#"[{"id":1,"shop":{"city":"Bern","at":{"x":1}},"tags":["a"]},{"id":2,"shop":null,"tags":[]}]"#,
    );
    let found = project.found();
    assert_eq!(kinds(&found), [("id", Number), ("shop.city", Text), ("shop.at.x", Number)]);
    assert_eq!(found.notes, ["Left out, because a cell cannot hold what is in them: tags."]);
    let (rows, _) = project.rows(&found.reads(&[])).unwrap();
    assert_eq!(rows, [[N(1.0), text("Bern"), N(1.0)], [N(2.0), Blank, Blank]]);
}

#[test]
fn a_list_among_values_is_an_error_in_its_place() {
    let project = Project::with("a.json", r#"[{"a":1},{"a":[1,2]},{"a":{"b":3}}]"#);
    let found = project.found();
    assert_eq!(kinds(&found), [("a", Number), ("a.b", Number)]);
    assert!(found.columns[0].1.doubt.as_ref().unwrap().contains("lists"));
    let (rows, notes) = project.rows(&found.reads(&[])).unwrap();
    let error = CellValue::error(ErrorCode::Value);
    assert_eq!(rows, [[N(1.0), Blank], [error.clone(), Blank], [error, N(3.0)]]);
    assert_eq!(notes, ["a: `[…]` in row 2 is not a number, and 1 more"]);
}

#[test]
fn long_codes_keep_every_digit() {
    let project = Project::with(
        "a.json",
        r#"[{"id":1},{"id":9007199254740993},{"id":12345678901234567890123}]"#,
    );
    let found = project.found();
    assert_eq!(kinds(&found), [("id", Text)]);
    let column = &found.columns[0].1;
    assert!(column.doubt.as_ref().unwrap().contains("`9007199254740993`"), "{column:?}");
    assert_eq!(column.examples[..2], ["1", "9007199254740993"]);
    let mut from = found.reads(&[]);
    let (rows, _) = project.rows(&from).unwrap();
    assert_eq!(rows, [[text("1")], [text("9007199254740993")], [text("12345678901234567890123")]]);
    from.columns[0].kind = Number;
    let (rows, notes) = project.rows(&from).unwrap();
    assert_eq!(rows[1], [N(9_007_199_254_740_992.0)]);
    assert!(notes[0].contains("too long to be kept exactly"));
}

#[test]
fn names_that_differ_only_in_capitals_are_two_columns() {
    let project = Project::with("a.json", r#"[{"id":1,"ID":2,"":3}]"#);
    let found = project.found();
    assert_eq!(kinds(&found), [("id", Number), ("ID 2", Number), ("Column", Number)]);
    let (rows, _) = project.rows(&found.reads(&[])).unwrap();
    assert_eq!(rows, [[N(1.0), N(2.0), N(3.0)]]);
}

#[test]
fn what_is_no_table_says_why() {
    for (content, why) in [
        ("", "a.json is empty"),
        ("7", "holds no list of objects"),
        ("[1,2]", "row 1 of a.json cannot be read: it is not an object with named fields"),
        ("[]", "has no columns"),
        (r#"{"n":0,"rows":[]}"#, "has no columns"),
        (r#"[{"a":1},{"a":1,"a":2}]"#, "row 2 of a.json cannot be read: it has `a` twice"),
        (r#"[{"a":1},{"a":NaN}]"#, "cannot be read as JSON: expected value at line 1"),
        (r#"[{"a":1}"#, "cannot be read as JSON"),
        (r#"[{"a":1}] x"#, "cannot be read as JSON"),
        ("{\"a\":1}\n{\"a\":", "cannot be read as JSON"),
        (
            r#"{"orders":[{"a":1}],"shops":[{"b":1}]}"#,
            "has several lists: orders, shops; set `sheet` to the one to read",
        ),
    ] {
        let found = Project::with("a.json", content).unread(None);
        assert!(found.contains(why), "{content}: {found}");
    }
    let project = Project::with("a.json", r#"{"orders":[{"a":1}],"shops":[{"b":1}]}"#);
    assert!(
        project.unread(Some("x")).contains("no list of objects `x`; its lists are orders, shops")
    );
    let found = discover(project.0.path(), &project.source(Some("shops")), &[]).unwrap();
    assert_eq!(kinds(&found), [("b", Number)]);
    // Far too deep to go into.
    let deep = format!("[{}1{}]", r#"{"a":"#.repeat(50_000), "}".repeat(50_000));
    assert!(Project::with("a.json", &deep).unread(None).contains("has no columns"));
    let names: Vec<String> = (0..3000).map(|n| format!(r#""c{n}":{{"n":1}}"#)).collect();
    let wide = Project::with("a.json", &format!("[{{{}}}]", names.join(",")));
    assert!(wide.unread(None).contains("different fields"));
}
