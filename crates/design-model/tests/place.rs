use design_model::{ArtboardKind, GAP, Manifest, empty_source, is_empty_source};
use serde_json::json;

fn design() -> Manifest {
    let board = |id: &str, x: i32| json!({ "id": id, "name": id, "x": x, "y": 0, "width": 400, "height": 800 });
    let file = json!({ "version": 1, "title": "x", "artboards": [board("inbox", 0), board("detail", 480)] });
    Manifest::read(file.to_string().as_bytes()).unwrap()
}

#[test]
fn a_screen_goes_at_the_end_of_the_row() {
    let place = |d: &Manifest| d.free_place(&ArtboardKind::Screen, None, 400.0, 800.0);
    assert_eq!(place(&Manifest::new("x")), (0.0, 0.0));
    assert_eq!(place(&design()), (960.0, 0.0));
}

#[test]
fn many_screens_go_in_rows() {
    let fill = |width: f64, height: f64, n: usize| {
        let mut design = Manifest::new("x");
        for i in 0..n {
            let (x, y) = design.free_place(&ArtboardKind::Screen, None, width, height);
            let mut one = self::design().artboards[0].clone();
            (one.id, one.x, one.y) = (format!("a{i}"), x, y);
            (one.width, one.height) = (width, height);
            design.artboards.push(one);
        }
        design
    };
    let desktop = fill(1440.0, 900.0, 20);
    let at = |i: usize| (desktop.artboards[i].x, desktop.artboards[i].y);
    assert_eq!([at(4), at(5), at(6)], [(6080.0, 0.0), (0.0, 1020.0), (1520.0, 1020.0)]);
    assert_eq!(at(19), (6080.0, 3.0 * 1020.0));
    let phones = fill(390.0, 844.0, 11);
    assert_eq!((phones.artboards[10].x, phones.artboards[10].y), (0.0, 964.0));

    // What hangs below the full row is left alone, and a state still goes under its screen.
    let mut design = fill(1440.0, 900.0, 5);
    let mut state = design.artboards[2].clone();
    (state.id, state.kind, state.y) = ("empty".into(), ArtboardKind::State, 1020.0);
    design.artboards.push(state);
    let place = |kind, of| design.free_place(&kind, of, 1440.0, 900.0);
    assert_eq!(place(ArtboardKind::Screen, None), (0.0, 2.0 * 1020.0));
    assert_eq!(place(ArtboardKind::State, Some("a1")), (1520.0, 1020.0));

    // Under the rows, and not at the end of the next one.
    let rows = fill(1440.0, 900.0, 10);
    let state = rows.free_place(&ArtboardKind::State, Some("a0"), 1440.0, 900.0);
    assert_eq!(state, (0.0, 2.0 * 1020.0));

    // With only one of the two said, the other one is clear of what is there.
    let full = fill(1440.0, 900.0, 5);
    let free = full.free_place(&ArtboardKind::Screen, None, 1440.0, 900.0);
    assert_eq!(free, (0.0, 1020.0));
    let with = |x, y| full.free_with((x, y), free, 1440.0, 900.0);
    assert_eq!(with(None, Some(0.0)), (7600.0, 0.0));
    assert_eq!(with(Some(1520.0), None), (1520.0, 1020.0));
    assert_eq!(with(Some(5.0), Some(6.0)), (5.0, 6.0));
}

#[test]
fn a_state_goes_below_past_what_is_there() {
    let mut design = design();
    let (x, y) = design.free_place(&ArtboardKind::State, Some("inbox"), 400.0, 800.0);
    assert_eq!((x, y), (0.0, 800.0 + 120.0));
    let mut state = design.artboards[0].clone();
    (state.id, state.kind, state.x, state.y) = ("empty".into(), ArtboardKind::State, x, y);
    design.artboards.push(state);
    let next = design.free_place(&ArtboardKind::State, Some("inbox"), 400.0, 800.0);
    assert_eq!(next, (480.0, 920.0));
    // A state does not start the next row of screens.
    assert_eq!(design.free_place(&ArtboardKind::Screen, None, 400.0, 800.0), (960.0, 0.0));
}

#[test]
fn variants_make_one_row_beside_or_below() {
    let add = |design: &mut Manifest, of: &str| {
        let (x, y) = design.free_place(&ArtboardKind::Variant, Some(of), 400.0, 800.0);
        let mut board = design.artboards[0].clone();
        (board.id, board.x, board.y) = (format!("v{}", design.artboards.len()), x, y);
        (board.kind, board.of) = (ArtboardKind::Variant, Some(of.into()));
        design.artboards.push(board);
        (x, y)
    };
    // The next screen is beside the first, so its variants start a row below.
    let mut design = design();
    assert_eq!(add(&mut design, "inbox"), (0.0, 880.0));
    assert_eq!(add(&mut design, "inbox"), (480.0, 880.0));
    assert_eq!(add(&mut design, "detail"), (960.0, 0.0));
    assert_eq!(add(&mut design, "detail"), (1440.0, 0.0));
    assert_eq!(add(&mut design, "inbox"), (960.0, 880.0));
    assert_eq!(design.variant_number("v3"), Some(2));
    assert_eq!(design.variant_number("v4"), Some(1));
    assert_eq!(design.variant_number("inbox"), None);
}

#[test]
fn a_block_of_variants_goes_below_when_it_does_not_fit_beside() {
    let mut design = design();
    design.artboards[1].x = 1500.0;
    let place = |n: f64| {
        let width = n * 400.0 + (n - 1.0) * GAP;
        design.free_place(&ArtboardKind::Variant, Some("inbox"), width, 800.0)
    };
    assert_eq!(place(2.0), (480.0, 0.0));
    assert_eq!(place(3.0), (0.0, 880.0));
}

#[test]
fn ids_come_from_names() {
    let design = design();
    assert_eq!(design.free_id("Inbox", &[]), "inbox-2");
    assert_eq!(design.free_id("Inbox", &["inbox-2".into()]), "inbox-3");
    assert_eq!(design.free_id("  Sign in, step 1 ", &[]), "sign-in-step-1");
    assert_eq!(design.free_id("受信箱", &[]), "artboard");
    assert_eq!(design.free_id("Con", &[]), "con-2", "Windows keeps `con` for itself");
}

#[test]
fn an_empty_artboard_names_its_component() {
    assert!(empty_source("sign-in-2").contains("function SignIn2()"));
    assert!(is_empty_source(&empty_source("sign-in-2")));
    assert!(!is_empty_source("export default function A() {\n  return <div>Hi</div>;\n}\n"));
    assert!(empty_source("404").contains("function Artboard404()"));
}
