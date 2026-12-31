//! A file that is read in parts side by side has to give the same as one that is read from start to end: the same types and
//! doubts, the same values, the same notes and the same words about what is wrong.

use std::fs::File;
use std::sync::Arc;

use canvas_values::files::{DataColumn, SourceFile};
use parquet::basic::{Compression, Encoding};
use parquet::data_type::{ByteArray, ByteArrayType, DoubleType, Int32Type, Int64Type};
use parquet::file::properties::{EnabledStatistics, WriterProperties, WriterVersion};
use parquet::file::writer::SerializedFileWriter;
use parquet::schema::parser::parse_message_type;

use super::*;

/// Made-up numbers that are the same each time.
struct Dice(u64);

impl Dice {
    fn below(&mut self, most: usize) -> usize {
        self.0 =
            self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        ((self.0 >> 33) as usize) % most
    }

    fn one<'a>(&mut self, of: &[&'a str]) -> &'a str {
        of[self.below(of.len())]
    }
}

fn take(made: &mut [Vec<CellValue>], column: usize, value: Cell) -> u32 {
    let own = &mut made[column];
    own.push(match value {
        Cell::Value(value) => owned(&value),
        Cell::Again(place) => own[place as usize].clone(),
    });
    own.len() as u32 - 1
}

/// The values of all parts, one after the other.
fn whole(parts: Vec<Vec<Vec<CellValue>>>, wide: usize) -> Vec<Vec<CellValue>> {
    let mut all = vec![Vec::new(); wide];
    for part in parts {
        all.iter_mut().zip(part).for_each(|(own, next)| own.extend(next));
    }
    all
}

type Got = Result<(Vec<Vec<CellValue>>, Vec<String>), String>;

/// All values of a file, each part with at least so many bytes, and into how many parts it was cut.
fn read(root: &Path, from: &Reads, least: u64) -> (Got, usize) {
    let wanted: Vec<String> = from.columns.iter().map(|c| c.name.clone()).collect();
    let start = || vec![Vec::<CellValue>::new(); wanted.len()];
    let cell = |made: &mut Vec<_>, column: usize, value: Cell| take(made, column, value);
    match parts_of(root, from, &wanted, least, &start, &cell) {
        Err(unread) => (Err(unread.why), 0),
        Ok((parts, notes)) => {
            let count = parts.len();
            (Ok((whole(parts, wanted.len()), notes)), count)
        }
    }
}

/// Finding out and reading in one go gives the same as one after the other. Says whether it could.
fn same_at_once(root: &Path, source: &SourceFile, what: &str) -> bool {
    let empty = ["n/a".to_string()];
    let mut could = false;
    // Also with a kind that the file does not hold, and with nothing that stands for a blank.
    for (empty, kind) in [
        (&empty[..], None),
        (&[], None),
        (&[], Some(DataType::Number)),
        (&empty, Some(DataType::Date)),
    ] {
        let settle = |found: &Found| {
            let mut reads = found.reads(empty);
            reads.columns.iter_mut().for_each(|column| column.kind = kind.unwrap_or(column.kind));
            reads
        };
        let start = |from: &Reads| vec![Vec::<CellValue>::new(); from.columns.len()];
        let cell = |made: &mut Vec<_>, column: usize, value: Cell| take(made, column, value);
        let Some(all) = at_once(root, source, empty, 1, &settle, &start, &cell) else { continue };
        could = true;
        let found = discover(root, source, empty).unwrap();
        assert_eq!(format!("{found:?}"), format!("{:?}", all.found), "{what}, {kind:?}");
        let (parts, notes) = all.parts;
        let got = Ok((whole(parts, all.reads.columns.len()), notes));
        let one = read(root, &all.reads, u64::MAX).0;
        assert!(one == got, "{what}, {kind:?}: {one:?} is not {got:?}");
    }
    could
}

fn source(path: &str) -> SourceFile {
    SourceFile {
        path: path.into(),
        format: format_of(path).unwrap(),
        delimiter: None,
        decimal: None,
        skip: None,
        sheet: None,
        other: Default::default(),
    }
}

fn reads(source: SourceFile, columns: &[(String, DataType)]) -> Reads {
    let column = |(name, kind): &(String, DataType)| {
        serde_json::from_value::<DataColumn>(serde_json::json!({ "name": name, "type": kind }))
    };
    Reads {
        source,
        columns: columns.iter().map(|one| column(one).unwrap()).collect(),
        empty: vec!["n/a".into()],
    }
}

/// Reads a file both ways, and says whether the second time it was cut into parts.
fn same(root: &Path, source: &SourceFile, what: &str) -> bool {
    let empty = ["n/a".to_string()];
    let file = root.join(&source.path);
    let found = |least| match source.format {
        SourceFormat::Parquet => discover(root, source, &empty),
        _ => delimited::discover(&file, source, &empty, least),
    };
    let whole = found(u64::MAX).map_err(|e| e.why);
    let parts = found(1).map_err(|e| e.why);
    assert_eq!(format!("{whole:?}"), format!("{parts:?}"), "{what}");
    let Ok(found) = whole else { return false };
    let own: Vec<_> = found.columns.iter().map(|(name, c)| (name.clone(), c.kind)).collect();
    // By their own types, and all of them as something they are not.
    let mut cut = false;
    for kind in [None, Some(DataType::Number), Some(DataType::Date), Some(DataType::Text)] {
        let columns: Vec<_> =
            own.iter().map(|(name, own)| (name.clone(), kind.unwrap_or(*own))).collect();
        let reads = reads(found.source.clone(), &columns);
        let (whole, one) = read(root, &reads, u64::MAX);
        assert!(one <= 1);
        let (parts, count) = read(root, &reads, 1);
        assert!(whole == parts, "{what}, as {kind:?}: {whole:?} is not {parts:?}");
        cut |= count > 1;
    }
    cut
}

const USUAL: [&str; 12] =
    ["7", "12.50", "-3", "Shop 4", "North", "", "2026-03-01", "n/a", "true", "1e3", "Zoë", "x y"];
const ODD: [&str; 14] = [
    "\"a, b\"",
    "\"two\nlines\"",
    "\"two\r\nlines\"",
    "\"say \"\"hi\"\"\"",
    "\"\"",
    "a\"b",
    "\"c\"d",
    "€ 1.204,50",
    "31/12/2025",
    "01/02/2025",
    " 5 ",
    "(20)",
    "12%",
    "\"\n\n\"",
];

#[test]
fn a_delimited_file_in_parts_is_the_same() {
    let root = tempfile::tempdir().unwrap();
    let mut dice = Dice(7);
    let (mut cut, mut whole, mut at_once) = (0, 0, 0);
    for round in 0..600 {
        // From quite plain to quite odd.
        let oddity = [0, 0, 1, 12][round % 4];
        let wide = 1 + dice.below(4);
        let ending =
            ["\n", "\r\n", "\n", "\r"][if oddity > 1 { dice.below(4) } else { dice.below(2) }];
        let mark = [",", ";", "\t", ","][dice.below(4)];
        let mut text = String::new();
        let mut source = source("a.csv");
        if dice.below(6) == 0 {
            source.skip = Some(1);
            text.push_str("Made on Monday\n");
        } else if dice.below(6) == 0 {
            text.push('\u{feff}');
        }
        let names: Vec<String> = (0..wide).map(|i| format!("Field {i}")).collect();
        text.push_str(&names.join(mark));
        text.push_str(ending);
        // Most columns hold one kind of value.
        let kinds: Vec<usize> = (0..wide).map(|_| dice.below(5)).collect();
        for _ in 0..dice.below(120) {
            let values = kinds.iter().map(|kind| {
                if dice.below(60) < oddity {
                    return dice.one(&ODD).to_string();
                }
                match (kind, dice.below(9)) {
                    (0, _) | (_, 0) => dice.one(&USUAL).to_string(),
                    (1, _) => format!("{}.{}", dice.below(2000), dice.below(100)),
                    (2, _) => format!("2026-{:02}-{:02}", 1 + dice.below(12), 1 + dice.below(28)),
                    (3, _) => format!("\"Customer {}\"", dice.below(9)),
                    _ => format!("{}", dice.below(5000)),
                }
            });
            let mut values: Vec<String> = values.collect();
            match dice.below(4000) {
                n if n < oddity => drop(values.pop()),
                n if n < 2 * oddity => values.push("more".into()),
                n if n < 40 * oddity => values = vec![String::new()],
                _ => {}
            }
            text.push_str(&values.join(mark));
            text.push_str(ending);
        }
        if dice.below(3) == 0 {
            text.truncate(text.trim_end().len());
        }
        if dice.below(200) < oddity {
            text.push_str("\"never closed");
        }
        let bytes = match dice.below(8) {
            0 => encoding_rs::WINDOWS_1252.encode(&text).0.into_owned(),
            1 if oddity > 1 => {
                let wide = text.encode_utf16().flat_map(u16::to_le_bytes);
                [0xff, 0xfe].into_iter().chain(wide).collect()
            }
            _ => text.clone().into_bytes(),
        };
        std::fs::write(root.path().join("a.csv"), bytes).unwrap();
        let what = format!("round {round}: {text:?}");
        at_once += u32::from(same_at_once(root.path(), &source, &what));
        match same(root.path(), &source, &what) {
            true => cut += 1,
            false => whole += 1,
        }
    }
    let counts = format!("{cut} were cut into parts, {whole} were not, {at_once} read in one go");
    assert!(cut > 200 && whole > 40 && at_once > 160, "{counts}");
}

#[test]
fn a_delimited_file_larger_than_a_block_is_the_same() {
    let root = tempfile::tempdir().unwrap();
    let mut dice = Dice(3);
    let mut text = String::from("Day,Shop,Amount\n");
    for i in 0..100_000 {
        let long = if i % 30_000 == 7 { "long ".repeat(30_000) } else { String::new() };
        text.push_str(&format!(
            "2026-01-{:02},\"Shop é{}{long}\",{}.5\n",
            1 + dice.below(28),
            dice.below(40),
            dice.below(900)
        ));
    }
    std::fs::write(root.path().join("a.csv"), text).unwrap();
    assert!(same(root.path(), &source("a.csv"), "a large one"));
    assert!(same_at_once(root.path(), &source("a.csv"), "a large one"));
}

#[test]
fn a_parquet_file_in_parts_is_the_same() {
    let schema = "message rows {
        required binary shop (UTF8); optional binary name (UTF8); optional int32 day (DATE);
        optional double amount; required int64 id; optional binary note;
    }";
    let schema = Arc::new(parse_message_type(schema).unwrap());
    let root = tempfile::tempdir().unwrap();
    let mut dice = Dice(5);
    for round in 0..120 {
        let version = [WriterVersion::PARQUET_1_0, WriterVersion::PARQUET_2_0][round % 2];
        let about = WriterProperties::builder()
            .set_writer_version(version)
            .set_compression([Compression::SNAPPY, Compression::UNCOMPRESSED][round / 2 % 2])
            .set_statistics_enabled(EnabledStatistics::Chunk)
            .set_dictionary_enabled(round % 5 != 4)
            // With a short list, a column goes over to the texts themselves halfway.
            .set_dictionary_page_size_limit([1 << 20, 60][round / 4 % 2])
            .set_data_page_size_limit(400)
            .set_write_batch_size(16)
            .set_column_encoding("id".into(), Encoding::PLAIN);
        let file = File::create(root.path().join("a.parquet")).unwrap();
        let mut writer =
            SerializedFileWriter::new(file, schema.clone(), Arc::new(about.build())).unwrap();
        // With one text only, a list needs no bits for its numbers.
        let many = [1, 2, 7, 300][dice.below(4)];
        for _ in 0..1 + dice.below(6) {
            let rows = dice.below(700);
            let mut group = writer.next_row_group().unwrap();
            for place in 0..6 {
                let blanks = [0, 1, 5, 10][dice.below(4)];
                let levels: Vec<i16> =
                    (0..rows).map(|_| i16::from(dice.below(10) >= blanks)).collect();
                let count = match place {
                    0 | 4 => rows,
                    _ => levels.iter().filter(|level| **level == 1).count(),
                };
                let levels = (place != 0 && place != 4).then_some(&levels[..]);
                let mut texts = |odd: bool| -> Vec<ByteArray> {
                    let one = |dice: &mut Dice| match dice.below(many) {
                        3 => "n/a".into(),
                        4 => "".into(),
                        5 => "2026-03-01".into(),
                        6 if odd => ByteArray::from(vec![0xff, 0xfe]),
                        n => format!("{n}").as_str().into(),
                    };
                    (0..count).map(|_| one(&mut dice)).collect()
                };
                let mut column = group.next_column().unwrap().unwrap();
                match place {
                    0 | 1 | 5 => {
                        let texts = texts(place == 5);
                        column.typed::<ByteArrayType>().write_batch(&texts, levels, None)
                    }
                    2 => {
                        let days: Vec<i32> =
                            (0..count).map(|_| dice.below(40_000) as i32 - 9000).collect();
                        column.typed::<Int32Type>().write_batch(&days, levels, None)
                    }
                    3 => {
                        let all: Vec<f64> =
                            (0..count).map(|_| dice.below(4000) as f64 / 8.0).collect();
                        column.typed::<DoubleType>().write_batch(&all, levels, None)
                    }
                    _ => {
                        let all: Vec<i64> = (0..count).map(|_| dice.below(90) as i64).collect();
                        column.typed::<Int64Type>().write_batch(&all, levels, None)
                    }
                }
                .unwrap();
                column.close().unwrap();
            }
            group.close().unwrap();
        }
        let groups = writer.close().unwrap().num_row_groups();
        let cut = same(root.path(), &source("a.parquet"), &format!("round {round}"));
        assert_eq!(cut, groups > 1, "round {round} has {groups} groups");
    }
}
