//! Writing Markdown.

/// Add a block with an empty line before it.
pub(crate) fn block(out: &mut String, text: &str) {
    let text = text.trim_end();
    if text.trim().is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push_str("\n\n");
    }
    out.push_str(text);
}

/// A table, with its first row as the head. Rows may differ in length.
pub(crate) fn table(rows: &[Vec<String>]) -> String {
    let wide = rows.iter().map(Vec::len).max().unwrap_or(0);
    let line = |row: &[String]| {
        let cells = (0..wide).map(|at| {
            let cell = row.get(at).map(String::as_str).unwrap_or_default();
            let words: Vec<&str> = cell.split_whitespace().collect();
            words.join(" ").replace('|', "\\|")
        });
        format!("| {} |\n", cells.collect::<Vec<_>>().join(" | "))
    };
    let mut out = String::new();
    for (at, row) in rows.iter().enumerate() {
        out.push_str(&line(row));
        if at == 0 {
            out.push_str(&format!("|{}\n", " --- |".repeat(wide)));
        }
    }
    out
}
