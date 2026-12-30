//! Excel files.

use std::io::Cursor;

use calamine::{Data, Reader as _, SheetVisible, Xlsx};

use crate::Contents;
use crate::archive::{Archive, Pictures};
use crate::markdown::{block, table};

/// The most rows and columns of a sheet that are written out.
const MAX_ROWS: usize = 200;
const MAX_COLUMNS: usize = 40;

pub(crate) fn read(bytes: Vec<u8>) -> Result<Contents, String> {
    let (mut out, mut notes) = (String::new(), vec![]);
    let archive = Archive::open(&bytes)?;
    let mut book: Xlsx<_> =
        Xlsx::new(Cursor::new(&bytes)).map_err(|e| format!("The Excel file is damaged: {e}."))?;
    let sheets: Vec<(String, bool)> = book
        .sheets_metadata()
        .iter()
        .map(|sheet| (sheet.name.clone(), sheet.visible == SheetVisible::Visible))
        .collect();
    for (name, seen) in &sheets {
        block(&mut out, &format!("## Sheet: {name}{}", if *seen { "" } else { " (hidden)" }));
        let Ok(range) = book.worksheet_range(name) else {
            notes.push(format!("The sheet “{name}” could not be read."));
            continue;
        };
        let (rows, columns) = range.get_size();
        let mut lines: Vec<Vec<String>> = range
            .rows()
            .take(MAX_ROWS)
            .map(|row| row.iter().take(MAX_COLUMNS).map(shown).collect())
            .collect();
        lines.retain(|row| row.iter().any(|cell| !cell.is_empty()));
        if lines.is_empty() {
            block(&mut out, "This sheet is empty.");
            continue;
        }
        block(&mut out, &table(&lines));
        if rows > MAX_ROWS || columns > MAX_COLUMNS {
            notes.push(format!(
                "The sheet “{name}” has {rows} rows and {columns} columns. The first {} rows and {} columns are here.",
                rows.min(MAX_ROWS),
                columns.min(MAX_COLUMNS),
            ));
        }
    }
    let mut pictures = Pictures::default();
    let mut shown = vec![];
    for at in 1.. {
        // Excel numbers them in one row.
        let endings = ["png", "jpeg", "jpg", "gif", "svg", "emf", "wmf"];
        let parts = endings.map(|ending| format!("xl/media/image{at}.{ending}"));
        let Some(part) = parts.iter().find(|part| archive.has(part)) else { break };
        shown.extend(pictures.show(&archive, part, ""));
    }
    if !shown.is_empty() {
        block(&mut out, "## Pictures");
        block(&mut out, &shown.join("\n"));
    }
    notes.extend(pictures.notes());
    Ok(Contents {
        text: Some(out),
        parts: Some(sheets.len()),
        pictures: pictures.taken,
        notes,
        ..Default::default()
    })
}

/// A cell as it reads. A number is the one that is stored, without the look the sheet gives it.
fn shown(cell: &Data) -> String {
    match cell {
        Data::Float(n) => {
            // Without the last digits, which come from counting in twos.
            let short = format!("{n:.12}");
            short.trim_end_matches('0').trim_end_matches('.').to_string()
        }
        Data::DateTime(when) if when.is_datetime() => {
            let (year, month, day, hour, minute, ..) = when.to_ymd_hms_milli();
            let date = format!("{year:04}-{month:02}-{day:02}");
            if (hour, minute) == (0, 0) { date } else { format!("{date} {hour:02}:{minute:02}") }
        }
        cell => cell.to_string(),
    }
}
