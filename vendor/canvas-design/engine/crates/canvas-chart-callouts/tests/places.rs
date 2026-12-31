//! Which callouts show, get shorter or become a dot.

mod common;

use canvas_chart_callouts::{Area, Callout, Form, Placed, Scene, Why, place};
use common::*;

const ROOM: Area = Area { left: 0.0, top: 0.0, right: 600.0, bottom: 300.0 };

/// Every character six wide, at a size of 12.
fn width(text: &str) -> f64 {
    text.chars().count() as f64 * 6.0
}

fn scene(room: Area, taken: &[Area]) -> Scene<'_> {
    Scene { room, taken, size: 12.0, width: &width, is_sideways: false }
}

fn made(lines: &[&str]) -> Vec<Callout> {
    all(&months(&[40.0, 46.0, 30.0, 35.0, 52.0, 48.0]), lines).shown
}

fn forms(placed: &[Placed]) -> Vec<Form> {
    placed.iter().map(|one| one.form).collect()
}

#[test]
fn words_stand_beside_their_point() {
    let callouts = made(&["callout highest", "callout lowest"]);
    let (placed, hidden) =
        place(&callouts, &[Some((400.0, 100.0)), Some((200.0, 200.0))], &scene(ROOM, &[]));
    assert_eq!((forms(&placed), hidden.len()), (vec![Form::Full; 2], 0));
    assert!(placed[0].area.bottom < 100.0 && placed[0].line.is_none());
    assert!(placed[1].area.top > 200.0, "the lowest has its words below");
    // At the edge they move in.
    let (placed, _) = place(&callouts[..1], &[Some((598.0, 100.0))], &scene(ROOM, &[]));
    assert!(placed[0].area.right <= 600.0 && placed[0].area.bottom < 100.0);
    // Bars on their side have room beside them.
    let sideways = Scene { is_sideways: true, ..scene(ROOM, &[]) };
    let (placed, _) = place(&callouts[..1], &[Some((400.0, 100.0))], &sideways);
    assert!(placed[0].area.left > 400.0);
}

#[test]
fn what_is_in_the_way_moves_them_off_with_a_line() {
    let callouts = made(&["callout highest"]);
    // Labels all around the point.
    let taken = [Area { left: 340.0, top: 80.0, right: 460.0, bottom: 120.0 }];
    let (placed, _) = place(&callouts, &[Some((400.0, 100.0))], &scene(ROOM, &taken));
    assert_eq!(placed[0].form, Form::Full);
    let (from, to) = placed[0].line.expect("a line leads to the words");
    assert_eq!(from, (400.0, 100.0));
    assert!(to.1 <= 80.0 && !placed[0].area.overlaps(&taken[0]));
}

#[test]
fn a_small_chart_shortens_and_a_full_one_leaves_a_dot() {
    let lines = ["callout highest \"The best month of the year: {value}\"", "callout at April"];
    let callouts = made(&lines);
    let spots = [Some((60.0, 60.0)), Some((62.0, 62.0))];
    let small = Area { left: 0.0, top: 0.0, right: 120.0, bottom: 90.0 };
    let (placed, _) = place(&callouts, &spots, &scene(small, &[]));
    assert_eq!((placed[0].form, &placed[0].lines[..]), (Form::Short, &["52".to_string()][..]));
    // Nothing is free. All that it says is still there to open.
    let taken = [small];
    let (placed, _) = place(&callouts, &spots, &scene(small, &taken));
    assert_eq!(forms(&placed), [Form::Dot, Form::Dot]);
    assert!(!placed[0].area.overlaps(&placed[1].area), "both dots can be pointed at");
    assert_eq!(callouts[0].text, "The best month of the year: 52");
}

#[test]
fn the_less_important_one_makes_room() {
    // Room for one line of words, and no more.
    let callouts = made(&["callout first", "callout at May \"New display\""]);
    let strip = [
        Area { left: 0.0, top: 45.0, right: 200.0, bottom: 200.0 },
        Area { left: 0.0, top: 0.0, right: 60.0, bottom: 45.0 },
        Area { left: 140.0, top: 0.0, right: 200.0, bottom: 45.0 },
    ];
    let room = Area { left: 0.0, top: 0.0, right: 200.0, bottom: 200.0 };
    let spots = [Some((85.0, 45.0)), Some((100.0, 45.0))];
    let (placed, _) = place(&callouts, &spots, &scene(room, &strip));
    assert_eq!(placed[1].form, Form::Full, "a note on a point comes before the first");
    assert_ne!(placed[0].form, Form::Full);
}

#[test]
fn a_point_out_of_sight_hides_its_callout() {
    let callouts = made(&["callout highest", "callout at May", "callout last"]);
    let (placed, hidden) = place(&callouts, &[Some((400.0, -50.0)), None], &scene(ROOM, &[]));
    assert!(placed.is_empty());
    assert_eq!(hidden.iter().map(|one| &one.id[..]).collect::<Vec<_>>(), ["m0", "m1", "m2"]);
    assert!(hidden.iter().all(|one| one.why == Why::OutOfSight));
}

/// On charts of every size: nothing overlaps, nothing leaves the picture, no point is covered, each callout has a place.
#[test]
fn nothing_ever_overlaps() {
    let callouts = made(&[
        "callout highest",
        "callout lowest \"The slowest month, with the shop closed for a week\"",
        "callout at April \"New window display\"",
        "callout first",
        "callout last",
    ]);
    assert_eq!(callouts.len(), 5);
    let mut seed = 3_u64;
    let mut next = |most: f64| {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        ((seed >> 33) % 1000) as f64 / 1000.0 * most
    };
    let mut seen = [0; 3];
    for _ in 0..3000 {
        let room =
            Area { left: 0.0, top: 0.0, right: 90.0 + next(700.0), bottom: 60.0 + next(400.0) };
        let step = room.right / 6.0;
        // Columns, with their points on top.
        let tops: Vec<f64> = (0..6).map(|_| next(room.bottom)).collect();
        let taken: Vec<Area> = (0..6)
            .map(|at| Area {
                left: step * (at as f64 + 0.2),
                top: tops[at],
                right: step * (at as f64 + 0.8),
                bottom: room.bottom,
            })
            .collect();
        let spots: Vec<_> = (callouts.iter())
            .map(|one| one.found.category)
            .map(|at| Some((step * (at as f64 + 0.5), tops[at])))
            .collect();
        let scene = Scene { is_sideways: false, ..scene(room, &taken) };
        let (placed, hidden) = place(&callouts, &spots, &scene);
        assert_eq!((placed.len(), hidden.len()), (5, 0));
        assert_eq!(place(&callouts, &spots, &scene).0, placed, "the same each time");
        for (at, one) in placed.iter().enumerate() {
            assert_eq!(one.callout, at);
            seen[one.form as usize] += 1;
            if one.form == Form::Dot {
                continue;
            }
            assert!(one.area.left >= -0.01 && one.area.right <= room.right + 0.01, "{one:?}");
            assert!(one.area.top >= -0.01 && one.area.bottom <= room.bottom + 0.01, "{one:?}");
            assert!(!taken.iter().any(|taken| taken.overlaps(&one.area)), "{one:?}");
            for other in &placed[at + 1..] {
                assert!(!one.area.overlaps(&other.area), "{one:?} {other:?}");
            }
            for spot in spots.iter().flatten() {
                let is_in = one.area.left < spot.0
                    && spot.0 < one.area.right
                    && one.area.top < spot.1
                    && spot.1 < one.area.bottom;
                assert!(!is_in, "{one:?} covers {spot:?}");
            }
        }
    }
    println!("full, short, dot: {seen:?}");
    assert!(seen.iter().all(|count| *count > 100), "{seen:?}");
}
