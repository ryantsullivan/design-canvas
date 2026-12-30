//! What comes out of each kind of file. The Office files are made here, part by part.

use std::io::{Cursor, Write};

use file_reader::{Contents, Kind, kind_of, read};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::webp::WebPEncoder;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, Rgb, RgbImage};
use zip::write::SimpleFileOptions;

fn zipped(parts: &[(&str, &[u8])]) -> Vec<u8> {
    let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in parts {
        out.start_file(*name, SimpleFileOptions::default()).unwrap();
        out.write_all(bytes).unwrap();
    }
    out.finish().unwrap().into_inner()
}

/// A picture that is red on the left and blue on the right.
fn picture(width: u32, height: u32) -> DynamicImage {
    let color = |x, _| if x < width / 2 { Rgb([200, 30, 30]) } else { Rgb([30, 30, 200]) };
    RgbImage::from_fn(width, height, color).into()
}

fn png(width: u32, height: u32) -> Vec<u8> {
    let mut out = Cursor::new(Vec::new());
    picture(width, height).write_to(&mut out, ImageFormat::Png).unwrap();
    out.into_inner()
}

/// A photo from a phone held upright: stored on its side, with where it was taken.
fn photo(width: u32, height: u32, turned: u8) -> Vec<u8> {
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, 90);
    encoder.set_exif_metadata(exif(turned)).unwrap();
    picture(width, height).write_with_encoder(encoder).unwrap();
    out
}

fn opened(name: &str, bytes: Vec<u8>) -> Contents {
    read(kind_of(name, &bytes).unwrap(), bytes).unwrap()
}

fn holds(bytes: &[u8], what: &[u8]) -> bool {
    bytes.windows(what.len()).any(|w| w == what)
}

const RELS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

fn links(list: &[(&str, &str, &str)]) -> String {
    let link = |(id, what, to): &(&str, &str, &str)| {
        format!(r#"<Relationship Id="{id}" Type="{RELS}/{what}" Target="{to}"/>"#)
    };
    format!("<Relationships>{}</Relationships>", list.iter().map(link).collect::<String>())
}

#[test]
fn a_photo_is_turned_upright_made_smaller_and_forgets_where_it_was_taken() {
    let bytes = photo(4000, 3000, 6);
    assert!(holds(&bytes, b"41.8781"));
    let out = opened("IMG_1.JPG", bytes);
    assert_eq!((out.size, out.ending.as_str()), (Some((1920, 2560)), "jpg"));
    let file = out.file.unwrap();
    assert!(!holds(&file, b"41.8781"));
    let shown = image::load_from_memory(&file).unwrap().to_rgb8();
    // A quarter turn clockwise takes the left to the top.
    assert!(shown.get_pixel(960, 100)[0] > 150 && shown.get_pixel(960, 2400)[2] > 150);

    // One that is small and upright keeps its picture byte for byte.
    let bytes = photo(400, 300, 1);
    let out = opened("a.jpg", bytes.clone());
    let file = out.file.unwrap();
    assert!(!holds(&file, b"41.8781"));
    let start = |b: &[u8]| b.windows(2).position(|w| w == [0xff, 0xda]).unwrap();
    assert_eq!(file[start(&file)..], bytes[start(&bytes)..]);
}

#[test]
fn a_screenshot_stays_a_png_and_a_small_one_stays_as_it_is() {
    let out = opened("shot.png", png(3000, 1500));
    assert_eq!((out.size, out.ending.as_str()), (Some((2560, 1280)), "png"));
    let out = opened("shot.png", png(300, 150));
    assert_eq!((out.size, out.file), (Some((300, 150)), None));
    assert!(read(Kind::Png, png(300, 150)[..200].to_vec()).is_ok(), "only its size is read");
    assert!(read(Kind::Png, png(3000, 150)[..200].to_vec()).unwrap_err().contains("damaged"));
}

/// Exif that asks for a quarter turn and says where it was taken.
fn exif(turned: u8) -> Vec<u8> {
    let mut exif = b"MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0".to_vec();
    exif.extend([turned, 0, 0, 0, 0, 0, 0]);
    exif.extend(b"41.8781 N");
    exif
}

fn webp(turned: u8) -> Vec<u8> {
    let mut plain = Vec::new();
    WebPEncoder::new_lossless(&mut plain)
        .encode(picture(30, 20).to_rgb8().as_raw(), 30, 20, image::ExtendedColorType::Rgb8)
        .unwrap();
    let mut out = b"RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0\x08\0\0\0\x1d\0\0\x13\0\0".to_vec();
    out.extend(&plain[12..]);
    let notes = exif(turned);
    out.extend(b"EXIF");
    out.extend((notes.len() as u32).to_le_bytes());
    out.extend(&notes);
    out.extend(vec![0; notes.len() % 2]);
    let long = (out.len() - 8) as u32;
    out[4..8].copy_from_slice(&long.to_le_bytes());
    out
}

#[test]
fn every_kind_of_picture_forgets_where_it_was_taken() {
    let same = |a: &[u8], b: &[u8]| {
        let pixels = |bytes| image::load_from_memory(bytes).unwrap().to_rgba8();
        assert_eq!(pixels(a), pixels(b));
    };

    // A phone puts more pictures behind the first, with notes of their own.
    let mut bytes = photo(400, 300, 1);
    let first = bytes.len();
    bytes.extend(photo(40, 30, 1));
    let file = opened("a.jpg", bytes.clone()).file.unwrap();
    assert!(file.len() < first && !holds(&file, b"41.8781"));
    same(&file, &bytes);

    let mut bytes = Vec::new();
    let mut encoder = PngEncoder::new(&mut bytes);
    encoder.set_exif_metadata(exif(1)).unwrap();
    picture(30, 20).write_with_encoder(encoder).unwrap();
    assert!(holds(&bytes, b"41.8781"));
    let file = opened("a.png", bytes.clone()).file.unwrap();
    assert!(!holds(&file, b"41.8781"));
    same(&file, &bytes);

    let bytes = webp(1);
    let out = opened("a.webp", bytes.clone());
    let file = out.file.unwrap();
    assert!(!holds(&file, b"41.8781") && out.ending == "webp");
    same(&file, &bytes);
    // One on its side is turned, small as it is.
    let out = opened("a.webp", webp(6));
    assert_eq!((out.size, out.ending.as_str()), (Some((20, 30)), "jpg"));

    // An animated one cannot be turned, so it goes on saying which way is up, and only that.
    let mut bytes = webp(6);
    bytes[20] |= 0b10;
    let still = 8 + u32::from_le_bytes(bytes[34..38].try_into().unwrap()) as usize;
    let mut head = b"ANIM\x06\0\0\0\0\0\0\0\0\0ANMF".to_vec();
    head.extend((16 + still as u32 + still as u32 % 2).to_le_bytes());
    head.extend(b"\0\0\0\0\0\0\x1d\0\0\x13\0\0\x64\0\0\0");
    bytes.splice(30..30, head);
    let long = (bytes.len() - 8) as u32;
    bytes[4..8].copy_from_slice(&long.to_le_bytes());
    let file = read(Kind::Webp, bytes).unwrap().file.unwrap();
    assert!(!holds(&file, b"41.8781"));
    let says = image::codecs::webp::WebPDecoder::new(Cursor::new(&file)).unwrap().orientation();
    assert_eq!(says.unwrap(), Orientation::Rotate90);

    let mut bytes = Cursor::new(Vec::new());
    picture(30, 20).write_to(&mut bytes, ImageFormat::Gif).unwrap();
    let plain = bytes.into_inner();
    let mut bytes = plain[..plain.len() - 1].to_vec();
    bytes.extend(b"\x21\xfe\x0941.8781 N\0\x3b");
    let file = opened("a.gif", bytes.clone()).file.unwrap();
    assert!(!holds(&file, b"41.8781"));
    same(&file, &bytes);

    let mut avif = b"\0\0\0\x10ftypavif\0\0\0\0".to_vec();
    assert!(read(Kind::Avif, avif.clone()).is_ok());
    avif.extend(b"\0\0\0\x10meta\0\0Exif\0\0");
    assert!(read(Kind::Avif, avif).unwrap_err().contains("JPEG"));
}

#[test]
fn a_photo_that_is_a_little_off_keeps_its_picture_but_not_its_place() {
    let start =
        |bytes: &[u8], what: &[u8]| bytes.windows(what.len()).position(|w| w == what).unwrap();
    // A few bytes between two parts, which every reader passes over.
    let whole = photo(400, 300, 1);
    let mut bytes = whole.clone();
    let at = start(&bytes, b"\xff\xc0");
    bytes.splice(at..at, [0, 0]);
    let file = opened("a.jpg", bytes).file.unwrap();
    assert!(!holds(&file, b"41.8781"));
    assert_eq!(file[start(&file, b"\xff\xda")..], whole[start(&whole, b"\xff\xda")..]);

    // One that ends inside a part after its first scan, as half a download can.
    let mut bytes = whole[..whole.len() - 2].to_vec();
    bytes.extend(b"\xff\xc4\x01\x00\x00");
    let file = opened("a.jpg", bytes).file.unwrap();
    assert!(!holds(&file, b"41.8781") && file.len() > whole.len() / 2);

    // A PNG that says only at its end that it lies on its side.
    let mut bytes = png(30, 20);
    let notes = exif(6);
    let mut part = (notes.len() as u32).to_be_bytes().to_vec();
    part.extend(b"eXIf");
    part.extend(&notes);
    part.extend([0; 4]);
    let end = bytes.len() - 12;
    bytes.splice(end..end, part);
    let out = opened("a.png", bytes);
    assert_eq!((out.size, out.ending.as_str()), (Some((20, 30)), "png"));
}

#[test]
fn a_small_document_cannot_unpack_into_a_huge_one() {
    let mut svg = b"<svg viewBox='0 0 90 90'>".to_vec();
    svg.resize(20 << 20, b' ');
    svg.extend(b"</svg>");
    let names: Vec<_> = (1..=4).map(|n| (format!("r{n}"), format!("word/media/{n}.svg"))).collect();
    let targets: Vec<_> = names.iter().map(|(id, part)| (&**id, "image", &part[5..])).collect();
    let shown: String =
        names.iter().map(|(id, _)| format!(r#"<w:p><a:blip r:embed="{id}"/></w:p>"#)).collect();
    let body = format!(
        r#"<w:document xmlns:w="w" xmlns:r="{RELS}" xmlns:a="a"><w:body>{shown}</w:body></w:document>"#
    );
    let links = links(&targets);
    let mut parts = vec![
        ("word/document.xml", body.as_bytes()),
        ("word/_rels/document.xml.rels", links.as_bytes()),
    ];
    parts.extend(names.iter().map(|(_, part)| (&**part, &svg[..])));
    let file = zipped(&parts);
    assert!(file.len() < 1 << 20);
    let out = opened("a.docx", file);
    assert_eq!(out.pictures.len(), 2);
    assert_eq!(out.notes, ["2 more pictures in it are left out."]);
}

#[test]
fn an_svg_says_its_size_or_not() {
    let size = |svg: &str| opened("a.svg", svg.into()).size;
    assert_eq!(size(r#"<svg width="40px" height="20" viewBox="0 0 4 2"/>"#), Some((40, 20)));
    assert_eq!(size(r#"<?xml version="1.0"?><svg viewBox="0 0 120,60"/>"#), Some((120, 60)));
    assert_eq!(size("<svg width='100%' height='100%'/>"), None);
    assert!(read(Kind::Svg, b"<svg><g></svg>".to_vec()).unwrap_err().contains("damaged"));
}

#[test]
fn a_file_is_what_is_in_it_whatever_its_name() {
    let kind = |name: &str, bytes: &[u8]| kind_of(name, bytes);
    assert_eq!(kind("a.txt", &png(1, 1)), Ok(Kind::Png));
    assert_eq!(kind("notes.md", b"# Hi"), Ok(Kind::Text));
    assert_eq!(kind("a.bin", b"\0\0\0\x18ftypisom"), Ok(Kind::Mp4));
    assert_eq!(kind("a.mp4", b"\0\0\0\x18ftypXAVC\0\0\0\0mp42iso2"), Ok(Kind::Mp4));
    assert_eq!(kind("a.mkv", b"\x1a\x45\xdf\xa3\x42\x82\x84webm"), Ok(Kind::Webm));
    for (name, bytes, says) in [
        ("a.jpg", &b"\0\0\0\x18ftypheic"[..], "HEIC"),
        ("a.mp4", b"\0\0\0\x18ftypM4A \0\0\0\0isommp42", "MP3"),
        ("a.mp4", b"\0\0\0\x18ftypcrx \0\0\0\0crx isom", "Raw photos"),
        ("a.webm", b"\x1a\x45\xdf\xa3\x42\x82\x88matroska", "Matroska"),
        ("a.doc", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", "older format"),
        ("a.exe", b"MZ", "cannot be used"),
        ("a.png", b"", "empty"),
        ("a.docx", b"PK\x03\x04", "damaged"),
    ] {
        let why = kind(name, bytes).unwrap_err();
        assert!(why.contains(says), "{name}: {why}");
    }
    let why = kind("a.zip", &zipped(&[("a.txt", b"x")])).unwrap_err();
    assert!(why.contains("archive"), "{why}");
}

#[test]
fn a_word_file_becomes_headings_lists_tables_and_pictures() {
    let body = format!(
        r#"<w:document xmlns:w="w" xmlns:r="{RELS}" xmlns:mc="mc" xmlns:wp="wp" xmlns:a="a"><w:body>
        <w:p><w:pPr><w:pStyle w:val="H1"/></w:pPr><w:r><w:t>Approvals</w:t></w:r></w:p>
        <w:p><w:r><w:t xml:space="preserve">Leads </w:t></w:r><w:ins><w:r><w:t>approve</w:t></w:r></w:ins><w:del><w:r><w:delText>sign</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> requests.</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Open</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Read</w:t></w:r></w:p>
        <w:sdt><w:sdtContent><w:p><w:r><w:t>In a control</w:t></w:r></w:p></w:sdtContent></w:sdt>
        <w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><wp:inline><wp:docPr id="7" descr="The [old] inbox"/><a:blip r:embed="rId1"/></wp:inline></w:drawing></mc:Choice>
        <mc:Fallback><w:t>twice</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Field</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>A|B</w:t></w:r></w:p></w:tc></w:tr>
        <w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>one</w:t></w:r></w:p><w:p><w:r><w:t>two</w:t></w:r></w:p></w:tc></w:tr>
        <w:sdt><w:sdtContent><w:tr><w:sdt><w:sdtContent><w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc></w:sdtContent></w:sdt><w:tc><w:p><w:r><w:t>500</w:t></w:r></w:p></w:tc></w:tr></w:sdtContent></w:sdt></w:tbl>
        </w:body></w:document>"#
    );
    let styles = r#"<w:styles xmlns:w="w"><w:style w:styleId="H1"><w:name w:val="heading 1"/></w:style></w:styles>"#;
    let numbers = r#"<w:numbering xmlns:w="w"><w:abstractNum w:abstractNumId="5"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="2"><w:abstractNumId w:val="5"/></w:num></w:numbering>"#;
    let file = zipped(&[
        ("word/document.xml", body.as_bytes()),
        ("word/styles.xml", styles.as_bytes()),
        ("word/numbering.xml", numbers.as_bytes()),
        ("word/_rels/document.xml.rels", links(&[("rId1", "image", "media/a.png")]).as_bytes()),
        ("word/media/a.png", &png(100, 50)),
    ]);
    let out = opened("brief.docx", file);
    let expected = "# Approvals\n\nLeads approve requests.\n\n1. Open\n  - Read\n\nIn a control\n\n\
        ![The  old  inbox](pictures/1.png)\n\n| Field | A\\|B |\n| --- | --- |\n| one two |  |\n| Owner | 500 |";
    assert_eq!(out.text.unwrap(), expected);
    assert_eq!(out.pictures.len(), 1);
    assert_eq!(out.pictures[0].1, png(100, 50));
}

#[test]
fn slides_come_in_the_order_they_are_shown_with_notes_and_numbers() {
    let ns = format!(r#"xmlns:p="p" xmlns:a="a" xmlns:c="c" xmlns:r="{RELS}""#);
    let show = format!(
        r#"<p:presentation {ns}><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>"#
    );
    let first = format!(
        r#"<p:sld {ns}><p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Three </a:t></a:r><a:r><a:t>steps</a:t></a:r></a:p></p:txBody></p:sp>
        <p:grpSp><p:sp><p:nvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Ask</a:t></a:r></a:p><a:p><a:pPr lvl="1"/><a:r><a:t>Why</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld><a:t>1</a:t></a:fld></a:p></p:txBody></p:sp>
        <p:pic><p:nvPicPr><p:cNvPr id="4" descr="Sketch"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId9"/></p:blipFill></p:pic>
        </p:spTree></p:cSld></p:sld>"#
    );
    let second = format!(
        r#"<p:sld {ns} show="0"><p:cSld><p:spTree><p:graphicFrame><a:graphic><a:graphicData><c:chart r:id="rId3"/></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>"#
    );
    let chart = r#"<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:title><a:t>Volume</a:t></c:title><c:ser><c:tx><c:v>Requests</c:v></c:tx><c:cat><c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt></c:cat><c:val><c:pt idx="1"><c:v>140</c:v></c:pt></c:val></c:ser></c:chart></c:chartSpace>"#;
    let notes = format!(
        r#"<p:notes {ns}><p:sp><p:nvPr><p:ph type="body"/></p:nvPr><p:txBody><a:p><a:r><a:t>Slow today.</a:t></a:r></a:p></p:txBody></p:sp></p:notes>"#
    );
    let photo = png(60, 60);
    let shown =
        links(&[("r1", "slide", "slides/slide1.xml"), ("r2", "slide", "/ppt/slides/slide2.xml")]);
    let of_first = links(&[("rId3", "chart", "../charts/chart1.xml")]);
    let of_second = links(&[
        ("rId9", "image", "../media/image1.png"),
        ("rId8", "notesSlide", "../notesSlides/notesSlide1.xml"),
    ]);
    let file = zipped(&[
        ("ppt/presentation.xml", show.as_bytes()),
        ("ppt/_rels/presentation.xml.rels", shown.as_bytes()),
        ("ppt/slides/slide2.xml", first.as_bytes()),
        ("ppt/slides/_rels/slide2.xml.rels", of_second.as_bytes()),
        ("ppt/slides/slide1.xml", second.as_bytes()),
        ("ppt/slides/_rels/slide1.xml.rels", of_first.as_bytes()),
        ("ppt/charts/chart1.xml", chart.as_bytes()),
        ("ppt/notesSlides/notesSlide1.xml", notes.as_bytes()),
        ("ppt/media/image1.png", &photo),
    ]);
    let out = opened("deck.pptx", file);
    assert_eq!(out.parts, Some(2));
    let expected = "## Slide 1: Three steps\n\n- Ask\n  - Why\n\n![Sketch](pictures/1.png)\n\nNotes: Slow today.\n\n\
        ## Slide 2 (hidden)\n\nChart: Volume\n\n|  | Requests |\n| --- | --- |\n| Q1 |  |\n| Q2 | 140 |";
    assert_eq!(out.text.unwrap(), expected);
}

#[test]
fn a_workbook_becomes_a_table_for_each_sheet() {
    let main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    let book = format!(
        r#"<workbook xmlns="{main}" xmlns:r="{RELS}"><sheets><sheet name="Requests" sheetId="1" r:id="rId1"/><sheet name="Lists" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>"#
    );
    let long: String =
        (3..=250).map(|n| format!(r#"<row r="{n}"><c r="A{n}"><v>{n}</v></c></row>"#)).collect();
    let sheet = format!(
        r#"<worksheet xmlns="{main}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Id</t></is></c><c r="B1" t="inlineStr"><is><t>Due</t></is></c></row><row r="2"><c r="A2"><v>0.30000000000000004</v></c><c r="B2" s="1"><v>46380</v></c></row>{long}</sheetData></worksheet>"#
    );
    let empty = format!(r#"<worksheet xmlns="{main}"><sheetData/></worksheet>"#);
    let styles = format!(
        r#"<styleSheet xmlns="{main}"><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>"#
    );
    // Calamine goes by the namespace.
    let linked = |list: &[(&str, &str, &str)]| {
        let ns = "http://schemas.openxmlformats.org/package/2006/relationships";
        links(list).replace("<Relationships>", &format!(r#"<Relationships xmlns="{ns}">"#))
    };
    let top = linked(&[("rId1", "officeDocument", "xl/workbook.xml")]);
    let rels = linked(&[
        ("rId1", "worksheet", "worksheets/sheet1.xml"),
        ("rId2", "worksheet", "worksheets/sheet2.xml"),
        ("rId3", "styles", "styles.xml"),
    ]);
    let file = zipped(&[
        ("_rels/.rels", top.as_bytes()),
        ("xl/workbook.xml", book.as_bytes()),
        ("xl/_rels/workbook.xml.rels", rels.as_bytes()),
        ("xl/worksheets/sheet1.xml", sheet.as_bytes()),
        ("xl/worksheets/sheet2.xml", empty.as_bytes()),
        ("xl/styles.xml", styles.as_bytes()),
    ]);
    let out = opened("data.xlsx", file);
    let text = out.text.unwrap();
    assert!(
        text.starts_with(
            "## Sheet: Requests\n\n| Id | Due |\n| --- | --- |\n| 0.3 | 2026-12-24 |\n"
        ),
        "{text}"
    );
    assert!(
        text.ends_with("| 200 |  |\n\n## Sheet: Lists (hidden)\n\nThis sheet is empty."),
        "{text}"
    );
    assert_eq!(
        out.notes,
        [
            "The sheet “Requests” has 250 rows and 2 columns. The first 200 rows and 2 columns are here."
        ]
    );
}

#[test]
fn a_pdf_gives_its_words_by_page_and_its_photos() {
    let photo = photo(200, 100, 1);
    let mut file = b"%PDF-1.4\n".to_vec();
    let mut places = vec![];
    let mut object = |file: &mut Vec<u8>, head: &str, stream: Option<&[u8]>| {
        places.push(file.len());
        file.extend(format!("{} 0 obj\n{head}\n", places.len()).as_bytes());
        if let Some(stream) = stream {
            file.extend(b"stream\n");
            file.extend(stream);
            file.extend(b"\nendstream\n");
        }
        file.extend(b"endobj\n");
    };
    let page = |n: u8| {
        format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents {n} 0 R /Resources << /Font << /F 7 0 R >> /XObject << /P 8 0 R >> >> >>"
        )
    };
    object(&mut file, "<< /Type /Catalog /Pages 2 0 R >>", None);
    object(&mut file, "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>", None);
    object(&mut file, &page(5), None);
    object(&mut file, &page(6), None);
    for text in [
        "BT /F 20 Tf 72 700 Td (Use blue for actions) Tj ET",
        "BT /F 20 Tf 72 700 Td (Second page) Tj ET",
    ] {
        object(&mut file, &format!("<< /Length {} >>", text.len()), Some(text.as_bytes()));
    }
    object(&mut file, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", None);
    let head = format!(
        "<< /Type /XObject /Subtype /Image /Width 200 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>",
        photo.len()
    );
    object(&mut file, &head, Some(&photo));
    let start = file.len();
    file.extend(format!("xref\n0 {}\n0000000000 65535 f \n", places.len() + 1).as_bytes());
    for place in &places {
        file.extend(format!("{place:010} 00000 n \n").as_bytes());
    }
    file.extend(
        format!("trailer << /Size {} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF", places.len() + 1)
            .as_bytes(),
    );

    let mut broken = file.clone();
    let out = opened("guide.pdf", file);
    assert_eq!(out.parts, Some(2));
    assert_eq!(
        out.text.as_deref(),
        Some("## Page 1\n\nUse blue for actions\n\n## Page 2\n\nSecond page")
    );
    assert_eq!(out.pictures.len(), 1);
    assert_eq!(out.pictures[0].0, "pictures/1.jpg");
    assert!(!holds(&out.pictures[0].1, b"41.8781"));

    // A page that cannot be read costs only its own words, and is named.
    let at = broken.windows(9).position(|w| w == b"/MediaBox").unwrap();
    broken[at..at + 9].copy_from_slice(b"/MediaBix");
    let out = opened("guide.pdf", broken);
    assert_eq!(out.text.as_deref(), Some("## Page 2\n\nSecond page"));
    assert_eq!(out.notes, ["The words of page 1 could not be read."]);
    assert!(read(Kind::Pdf, b"%PDF-1.4 and no more".to_vec()).unwrap_err().contains("damaged"));
}
