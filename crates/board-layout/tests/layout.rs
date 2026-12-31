use std::collections::BTreeSet;

use board_layout::{
    Direction, Group, LayoutError, Scale, cut_at, fit_text, flow, grid, place_new, place_quietly,
    refit, stays_small, themes, timeline, tree, widen_text,
};
use design_model::{Board, End, Item, ItemKind, Rect, Shape};

fn add(board: &mut Board, id: &str, kind: ItemKind, rect: Rect) {
    let mut item = Item::new(id, kind);
    item.set_rect(rect);
    item.text = id.into();
    board.items.insert(id.into(), item);
}

fn note(board: &mut Board, id: &str, x: f64, y: f64) {
    add(board, id, ItemKind::Note, Rect::new(x, y, 200.0, 200.0));
}

fn section(board: &mut Board, id: &str, rect: Rect) {
    add(board, id, ItemKind::Section, rect);
}

fn arrow(board: &mut Board, from: &str, to: &str) {
    let mut item = Item::new(&format!("{from}-{to}"), ItemKind::Arrow);
    (item.from, item.to) = (Some(End::on(from)), Some(End::on(to)));
    board.items.insert(item.id.clone(), item);
}

fn at(board: &Board, id: &str) -> Rect {
    board.items[id].rect().unwrap()
}

fn ids<const N: usize>(ids: [&str; N]) -> Vec<String> {
    ids.map(String::from).to_vec()
}

fn all(board: &Board) -> Vec<String> {
    board.items.values().filter(|i| !i.is_arrow()).map(|i| i.id.clone()).collect()
}

fn new_id(board: &Board, name: &str) -> String {
    let base = name.to_lowercase().replace([' ', ','], "-");
    let mut ids = std::iter::once(base.clone()).chain((2..).map(|n| format!("{base}-{n}")));
    ids.find(|id| !board.items.contains_key(id)).unwrap()
}

/// Nothing lies on anything else, but for what is in a section, and that wholly.
fn check_tidy(board: &Board) {
    let sections = board.sections();
    let up = |id: &str| -> BTreeSet<&str> {
        std::iter::successors(sections.get(id).copied(), |s| sections.get(s).copied()).collect()
    };
    let rides =
        |i: &&Item| !matches!(i.kind, ItemKind::Arrow | ItemKind::Sticker | ItemKind::Stroke);
    let items: Vec<(&str, Rect, BTreeSet<&str>)> = board
        .items
        .values()
        .filter(rides)
        .map(|i| (i.id.as_str(), i.rect().unwrap(), up(&i.id)))
        .collect();
    for (n, (a, ra, in_a)) in items.iter().enumerate() {
        for (b, rb, in_b) in &items[n + 1..] {
            let fine = if in_a.contains(b) {
                rb.holds(ra)
            } else if in_b.contains(a) {
                ra.holds(rb)
            } else {
                !ra.meets(rb)
            };
            assert!(fine, "{a} {ra:?} and {b} {rb:?}");
        }
    }
}

#[test]
fn a_flow_runs_along_its_arrows_inside_sections_and_between_them() {
    for direction in [Direction::Right, Direction::Down] {
        let mut board = Board::new("Plan");
        section(&mut board, "first", Rect::new(0.0, 0.0, 500.0, 500.0));
        section(&mut board, "then", Rect::new(1000.0, 0.0, 500.0, 500.0));
        for (id, x) in [("a", 100.0), ("b", 110.0), ("c", 1100.0), ("d", 1100.0), ("end", 3000.0)] {
            note(&mut board, id, x, 100.0);
        }
        for (from, to) in [("a", "b"), ("b", "c"), ("c", "d"), ("d", "end"), ("d", "a")] {
            arrow(&mut board, from, to);
        }
        // An arrow from a section to what is in it does not stop the rest.
        arrow(&mut board, "first", "a");
        let every = ids(["first", "then", "end"]);
        flow(&mut board, &every, direction).unwrap();
        check_tidy(&board);
        let sections = board.sections();
        assert_eq!(["a", "b", "c", "d"].map(|i| sections[i]), ["first", "first", "then", "then"]);
        let place = |id| match direction {
            Direction::Right => at(&board, id).x,
            Direction::Down => at(&board, id).y,
        };
        let order = ["a", "b", "c", "d", "end"].map(place);
        assert!(order.is_sorted_by(|a, b| a < b), "{direction:?} {order:?}");
        let before = board.clone();
        flow(&mut board, &every, direction).unwrap();
        assert_eq!(board, before, "the same again changes nothing");
    }
}

#[test]
fn what_a_flow_puts_in_a_section_begins_where_notes_do() {
    let mut board = Board::new("Plan");
    section(&mut board, "outer", Rect::new(0.0, 0.0, 900.0, 900.0));
    section(&mut board, "inner", Rect::new(40.0, 80.0, 700.0, 500.0));
    for (id, x) in [("a", 100.0), ("b", 400.0)] {
        note(&mut board, id, x, 200.0);
    }
    arrow(&mut board, "a", "b");
    flow(&mut board, &ids(["outer"]), Direction::Right).unwrap();
    check_tidy(&board);
    let (outer, inner, a, b) =
        (at(&board, "outer"), at(&board, "inner"), at(&board, "a"), at(&board, "b"));
    assert_eq!((a.x - inner.x, a.y - inner.y), (40.0, 80.0));
    assert_eq!((inner.x - outer.x, inner.y - outer.y), (40.0, 80.0));
    assert_eq!((inner.right() - b.right(), inner.bottom() - a.bottom()), (40.0, 40.0));
}

#[test]
fn what_is_beside_moves_over_and_a_sticker_goes_with_its_note() {
    let mut board = Board::new("Plan");
    for id in ["a", "b", "c"] {
        note(&mut board, id, 0.0, 0.0);
    }
    arrow(&mut board, "a", "b");
    arrow(&mut board, "a", "c");
    note(&mut board, "right", 220.0, 0.0);
    note(&mut board, "below", 0.0, 220.0);
    note(&mut board, "above", 0.0, -300.0);
    add(&mut board, "liked", ItemKind::Sticker, Rect::new(320.0, -20.0, 56.0, 56.0));
    flow(&mut board, &ids(["a", "b", "c"]), Direction::Right).unwrap();
    check_tidy(&board);
    assert_eq!(at(&board, "above"), Rect::new(0.0, -300.0, 200.0, 200.0));
    assert!(at(&board, "right").x > at(&board, "b").right());
    assert!(at(&board, "below").y > at(&board, "c").bottom());
    let (sticker, host) = (at(&board, "liked"), at(&board, "right"));
    assert_eq!((sticker.x - host.x, sticker.y - host.y), (100.0, -20.0));
}

#[test]
fn a_section_grows_with_what_is_in_it_and_so_does_the_one_around_it() {
    let mut board = Board::new("Plan");
    section(&mut board, "outer", Rect::new(0.0, 0.0, 700.0, 500.0));
    section(&mut board, "inner", Rect::new(40.0, 80.0, 300.0, 300.0));
    note(&mut board, "beside", 400.0, 100.0);
    note(&mut board, "outside", 720.0, 0.0);
    let notes = ids(["n0", "n1", "n2", "n3", "n4", "n5"]);
    for (n, id) in notes.iter().enumerate() {
        note(&mut board, id, 80.0 + n as f64, 140.0);
    }
    grid(&mut board, &notes, Some(3)).unwrap();
    check_tidy(&board);
    let sections = board.sections();
    assert!(notes.iter().all(|n| sections[n.as_str()] == "inner"));
    assert_eq!((sections["inner"], sections["beside"]), ("outer", "outer"));
    assert!(!sections.contains_key("outside"));
    // In the order given, row by row.
    assert_eq!(at(&board, "n0").y, at(&board, "n2").y);
    assert!(at(&board, "n3").y > at(&board, "n0").y && at(&board, "n3").x == at(&board, "n0").x);
}

#[test]
fn a_tree_has_each_parent_over_its_children() {
    let mut board = Board::new("Team");
    for id in ["root", "a", "b", "a1", "a2"] {
        note(&mut board, id, 0.0, 0.0);
    }
    for (from, to) in [("root", "a"), ("root", "b"), ("a", "a1"), ("a", "a2")] {
        arrow(&mut board, from, to);
    }
    let every = all(&board);
    tree(&mut board, &every, Direction::Down).unwrap();
    check_tidy(&board);
    assert_eq!(at(&board, "a").y, at(&board, "b").y);
    assert!(at(&board, "a1").y > at(&board, "a").y);
    arrow(&mut board, "b", "a1");
    let before = board.clone();
    let why = tree(&mut board, &every, Direction::Down).unwrap_err();
    assert!(why.to_string().contains("two items lead to the same one"), "{why}");
    assert_eq!(board, before);
}

fn group(title: &str, items: Vec<String>) -> Group {
    Group { title: title.into(), color: Some("blue".into()), items }
}

#[test]
fn forty_notes_become_labelled_themes_and_can_be_grouped_again() {
    let pick = |from: usize, to: usize| (from..to).map(|n| format!("n{n:02}")).collect::<Vec<_>>();
    let mut board = Board::new("Retro");
    for (n, id) in pick(0, 40).iter().enumerate() {
        note(&mut board, id, (n % 8) as f64 * 210.0, (n / 8) as f64 * 150.0);
    }
    note(&mut board, "aside", 400.0, 300.0);
    let groups =
        [group("Speed", pick(0, 13)), group("Trust", pick(13, 30)), group("Tools", pick(30, 40))];
    let made = themes(&mut board, &groups, new_id).unwrap();
    check_tidy(&board);
    assert_eq!(made.sections, ["speed", "trust", "tools"]);
    let sections = board.sections();
    assert_eq!(["n00", "n13", "n39"].map(|n| sections[n]), ["speed", "trust", "tools"]);
    assert!(!sections.contains_key("aside"));
    assert_eq!(board.items["speed"].color.as_deref(), Some("blue"));

    // A title that is there is used again, and the sections that are left empty go.
    let groups = [group("speed ", pick(0, 25)), group("The rest", pick(25, 40))];
    let made = themes(&mut board, &groups, new_id).unwrap();
    check_tidy(&board);
    assert_eq!(made.sections, ["speed", "the-rest"]);
    assert_eq!(made.removed, ["tools", "trust"]);
    let sections = board.sections();
    assert!(pick(0, 25).iter().all(|n| sections[n.as_str()] == "speed"));

    // The groups of items that are all in one section go inside it.
    let groups = [group("Early", pick(0, 10)), group("Late", pick(10, 24))];
    let made = themes(&mut board, &groups, new_id).unwrap();
    check_tidy(&board);
    assert_eq!(made.removed, [""; 0]);
    let sections = board.sections();
    assert_eq!(
        ["early", "late", "n24", "n00"].map(|i| sections[i]),
        ["speed", "speed", "speed", "early"]
    );

    let twice = [group("A", pick(0, 2)), group("B", pick(1, 3))];
    assert_eq!(themes(&mut board, &twice, new_id), Err(LayoutError::Twice("n01".into())));
}

#[test]
fn a_plan_becomes_a_timeline_and_can_be_laid_out_again() {
    let mut board = Board::new("Launch");
    let plan = [
        ("draft", "Dana", "2027-01-11", ""),
        ("review", "Lee", "2027-01-20", ""),
        ("build", "dana", "2027-01-12", "2027-02-05"),
        ("test", "Dana", "2027-02-04", ""),
        ("launch", "", "2027-02-15", ""),
        ("party", "Lee", "", ""),
    ];
    for (n, (id, owner, date, until)) in plan.into_iter().enumerate() {
        note(&mut board, id, n as f64 * 50.0, 0.0);
        let item = board.items.get_mut(id).unwrap();
        let some = |text: &str| Some(text.to_string()).filter(|t| !t.is_empty());
        (item.owner, item.date, item.until) = (some(owner), some(date), some(until));
    }
    arrow(&mut board, "draft", "review");
    let every = all(&board);
    let made = timeline(&mut board, &every, new_id).unwrap();
    check_tidy(&board);
    assert_eq!(made.scale, Scale::Week);
    assert_eq!(made.undated, ["party"]);
    let titles: Vec<&str> = made.lanes.iter().map(|id| board.items[id].text.as_str()).collect();
    assert_eq!(titles, ["Dana", "Lee", "No owner"]);
    let x = |id| at(&board, id).x;
    assert_eq!(x("draft"), x("build"));
    assert!(x("draft") < x("review") && x("review") < x("test") && x("launch") < x("party"));
    // Four weeks, from the start of the first to the end of the last.
    assert_eq!(at(&board, "build").right(), at(&board, "test").right());
    let mut heads: Vec<&Item> = board.items.values().filter(|i| i.kind == ItemKind::Text).collect();
    heads.sort_by(|a, b| a.x.unwrap().total_cmp(&b.x.unwrap()));
    let heads: Vec<&str> = heads.iter().map(|i| i.text.as_str()).collect();
    assert_eq!(
        [heads[0], heads[5], heads[6]],
        ["Week of Jan 11, 2027", "Week of Feb 15", "No date"]
    );

    let before = board.clone();
    let again = timeline(&mut board, &all(&before), new_id).unwrap();
    check_tidy(&board);
    assert_eq!(again.removed, [""; 0]);
    assert_eq!(board, before, "laid out again, nothing changes");
    note(&mut board, "loose", 0.0, -900.0);
    assert_eq!(timeline(&mut board, &ids(["loose"]), new_id), Err(LayoutError::NoDates));
}

#[test]
fn a_longer_plan_has_coarser_columns() {
    for (until, scale, first) in [
        ("2027-01-20", Scale::Day, "Jan 11, 2027"),
        ("2027-06-01", Scale::Month, "Jan 2027"),
        ("2029-01-01", Scale::Quarter, "Q1 2027"),
        ("2036-01-01", Scale::Year, "2027"),
    ] {
        let mut board = Board::new("Plan");
        for (id, date) in [("a", "2027-01-11"), ("b", until)] {
            note(&mut board, id, 0.0, 0.0);
            board.items.get_mut(id).unwrap().date = Some(date.into());
        }
        assert_eq!(timeline(&mut board, &ids(["a", "b"]), new_id).unwrap().scale, scale);
        assert!(board.items.values().any(|i| i.text == first), "{first}");
        check_tidy(&board);
    }
}

#[test]
fn new_items_go_where_there_is_room() {
    let mut board = Board::new("Plan");
    for id in ["a", "b", "c"] {
        note(&mut board, id, 50.0, 60.0);
        place_new(&mut board, &ids([id]), None);
    }
    let places = ["a", "b", "c"].map(|id| (at(&board, id).x, at(&board, id).y));
    assert_eq!(places, [(0.0, 0.0), (280.0, 0.0), (0.0, 280.0)]);

    section(&mut board, "home", Rect::new(600.0, 0.0, 320.0, 340.0));
    note(&mut board, "beside", 940.0, 0.0);
    for id in ["n0", "n1", "n2", "n3"] {
        note(&mut board, id, 0.0, 0.0);
        place_new(&mut board, &ids([id]), Some("home"));
        assert_eq!(board.sections()[id], "home");
    }
    check_tidy(&board);
    assert!(!board.sections().contains_key("beside"));

    let mut free = Item::new("free", ItemKind::Arrow);
    let end = |x| Some(End { x: Some(x), y: Some(0.0), ..End::default() });
    (free.from, free.to) = (end(0.0), end(100.0));
    board.items.insert("free".into(), free);
    let was = Rect::around(all(&board).iter().map(|id| at(&board, id))).unwrap();
    place_new(&mut board, &ids(["free"]), None);
    let free = board.items["free"].from.as_ref().unwrap();
    assert!(!was.has((free.x.unwrap(), free.y.unwrap())));
}

#[test]
fn a_new_note_leaves_those_in_a_section_drawn_by_hand_where_they_are() {
    let mut board = Board::new("Shelf");
    section(&mut board, "home", Rect::new(0.0, 0.0, 670.0, 260.0));
    for (n, id) in ["a", "b", "c"].into_iter().enumerate() {
        note(&mut board, id, 15.0 + 220.0 * n as f64, 45.0);
    }
    let was: Vec<Rect> = ["a", "b", "c"].map(|id| at(&board, id)).to_vec();
    for id in ["d", "e", "f"] {
        note(&mut board, id, 0.0, 0.0);
        place_new(&mut board, &ids([id]), Some("home"));
    }
    assert_eq!(["a", "b", "c"].map(|id| at(&board, id)).to_vec(), was);
    let places = ["d", "e", "f"].map(|id| (at(&board, id).x, at(&board, id).y));
    // The next row starts under the first note, and is filled before a third one begins.
    assert_eq!(places.map(|(x, _)| x), [15.0, 235.0, 455.0]);
    assert!(places.iter().all(|(_, y)| *y == places[0].1), "{places:?}");
    assert_eq!(at(&board, "home").width, 670.0);
    assert!(at(&board, "home").holds(&at(&board, "f")));

    // Not on the arrow between two that are far apart.
    let mut board = Board::new("Flow");
    section(&mut board, "home", Rect::new(0.0, 0.0, 760.0, 340.0));
    note(&mut board, "a", 40.0, 80.0);
    note(&mut board, "b", 520.0, 80.0);
    arrow(&mut board, "a", "b");
    note(&mut board, "c", 0.0, 0.0);
    place_new(&mut board, &ids(["c"]), Some("home"));
    assert_eq!((at(&board, "c").x, at(&board, "c").y), (40.0, 320.0));

    // An arrow from one corner to the other leaves the room beside it.
    let mut board = Board::new("Corners");
    section(&mut board, "home", Rect::new(0.0, 0.0, 1160.0, 1000.0));
    note(&mut board, "a", 40.0, 80.0);
    note(&mut board, "b", 920.0, 760.0);
    arrow(&mut board, "a", "b");
    note(&mut board, "c", 0.0, 0.0);
    place_new(&mut board, &ids(["c"]), Some("home"));
    assert!(at(&board, "home").holds(&at(&board, "c")));
    assert_eq!(at(&board, "home").height, 1000.0);

    // One that lies across the edge at the top is no reason to cover the title.
    let mut board = Board::new("Edge");
    section(&mut board, "home", Rect::new(0.0, 0.0, 800.0, 400.0));
    note(&mut board, "across", 560.0, -100.0);
    note(&mut board, "c", 0.0, 0.0);
    place_quietly(&mut board, &ids(["c"]), "home");
    assert_eq!((at(&board, "c").x, at(&board, "c").y), (40.0, 80.0));
}

#[test]
fn an_item_is_made_large_enough_for_its_words() {
    let mut item = Item::new("a", ItemKind::Note);
    let square = Rect::new(0.0, 0.0, 200.0, 200.0);
    item.set_rect(square);
    item.text = "Short".into();
    fit_text(&mut item);
    assert_eq!(item.rect(), Some(square));
    item.text = "A much longer thought that goes on. ".repeat(12);
    fit_text(&mut item);
    let long = item.rect().unwrap();
    assert!(long.width > 200.0 && long.height > 200.0 && long.height < 600.0, "{long:?}");
    let mut diamond = Item::new("d", ItemKind::Shape);
    diamond.shape = Some(Shape::Diamond);
    diamond.set_rect(Rect::new(0.0, 0.0, 200.0, 100.0));
    diamond.text = "Is the order over the limit?".into();
    fit_text(&mut diamond);
    assert!(diamond.height.unwrap() > 200.0);
    // No word breaks, but for one that is as long as a web address.
    diamond.set_rect(Rect::new(0.0, 0.0, 160.0, 100.0));
    diamond.text = "Membership?".into();
    fit_text(&mut diamond);
    assert!(diamond.width.unwrap() > 200.0);
    diamond.set_rect(Rect::new(0.0, 0.0, 160.0, 400.0));
    diamond.text = "fair.example/".repeat(6);
    fit_text(&mut diamond);
    assert!(diamond.width.unwrap() <= 320.0);
}

#[test]
fn a_heading_without_a_width_stays_on_one_line() {
    let made = |text: &str, size: f64| {
        let mut item = Item::new("t", ItemKind::Text);
        item.set_rect(Rect::new(0.0, 0.0, 320.0, 40.0));
        item.font_size = Some(size);
        item.text = text.into();
        widen_text(&mut item);
        fit_text(&mut item);
        item.rect().unwrap()
    };
    let title = made("Spring concert, May 21", 48.0);
    assert!(title.width > 480.0 && title.width < 720.0 && title.height < 70.0, "{title:?}");
    assert_eq!(made("Plan", 16.0).width, 320.0);
    let long = made("Everything we want to have done before the first guests come in", 48.0);
    assert!(long.width < 700.0 && long.height > 120.0, "{long:?}");
}

#[test]
fn a_heading_stands_above_what_comes_with_it() {
    let mut board = Board::new("Plan");
    for (id, width, height) in [("head", 560.0, 65.0), ("a", 200.0, 200.0), ("b", 200.0, 200.0)] {
        let kind = if id == "head" { ItemKind::Text } else { ItemKind::Note };
        let mut item = Item::new(id, kind);
        item.set_rect(Rect::new(0.0, 0.0, width, height));
        item.font_size = (id == "head").then_some(48.0);
        board.items.insert(id.into(), item);
    }
    grid(&mut board, &ids(["head", "a", "b"]), None).unwrap();
    let (head, a, b) = (at(&board, "head"), at(&board, "a"), at(&board, "b"));
    assert_eq!((a.x, a.y), (head.x, head.bottom() + 40.0));
    assert_eq!((b.x, b.y), (a.right() + 40.0, a.y));

    // A paragraph is one of them.
    board.items.get_mut("head").unwrap().font_size = None;
    grid(&mut board, &ids(["head", "a", "b"]), None).unwrap();
    assert_eq!(at(&board, "a").y, at(&board, "head").y);
    board.items.get_mut("head").unwrap().font_size = Some(48.0);

    // Whatever is under it and however many columns that has, but a picture is no heading.
    board.items.get_mut("b").unwrap().set_rect(Rect::new(0.0, 0.0, 200.0, 40.0));
    grid(&mut board, &ids(["head", "a", "b"]), Some(1)).unwrap();
    let (head, a, b) = (at(&board, "head"), at(&board, "a"), at(&board, "b"));
    assert_eq!((a.y, b.y), (head.bottom() + 40.0, a.bottom() + 40.0));
    board.items.get_mut("head").unwrap().kind = ItemKind::Image;
    grid(&mut board, &ids(["head", "a", "b"]), None).unwrap();
    assert_eq!(at(&board, "a").y, at(&board, "head").y);
}

#[test]
fn a_shape_has_room_for_wide_letters() {
    // Three lines on the page, where an average letter would make it two.
    for text in ["Worth more than $50?", "Wind above 20 knots?", "Can they come back?"] {
        for shape in [Shape::Diamond, Shape::Triangle] {
            let mut item = Item::new("d", ItemKind::Shape);
            item.shape = Some(shape);
            item.set_rect(Rect::new(0.0, 0.0, 240.0, 160.0));
            item.text = text.into();
            fit_text(&mut item);
            assert!(item.height.unwrap() >= 208.0, "{text}: {item:?}");
        }
    }
}

#[test]
fn words_that_do_not_fit_are_cut_where_their_lines_end() {
    let item = Item::new("a", ItemKind::Shape);
    let cut = |text, most| cut_at(&item, text, 16.0, 100.0, most).map(|at| &text[..at]);
    assert_eq!(cut("Two words", 1), None);
    assert_eq!(cut("The first line and more", 1), Some("The first li"));
    assert_eq!(cut("The first\nand the rest", 1), Some("The first"));
    assert_eq!(cut("The first\n\n", 1), None);
    // What only may be too wide is left to be drawn as it is.
    assert_eq!(cut("čččččččč", 1), None);
    // A long word breaks, and leaves room for the sign that there is more.
    assert_eq!(cut("wwwwwwwwwwwwwwwwwwww", 1), Some("wwwwww"));
}

#[test]
fn a_full_board_is_laid_out_in_a_moment() {
    let mut board = Board::new("Big");
    for s in 0..60 {
        let y = s as f64 * 4000.0;
        section(&mut board, &format!("s{s}"), Rect::new(0.0, y, 3000.0, 3900.0));
        for n in 0..24 {
            let id = format!("s{s}-{n}");
            note(&mut board, &id, 100.0, y + 100.0 + n as f64);
            if n > 0 {
                arrow(&mut board, &format!("s{s}-{}", (n - 1) / 2), &id);
            }
        }
        if s > 0 {
            arrow(&mut board, &format!("s{}-23", s - 1), &format!("s{s}-0"));
        }
    }
    assert!(board.items.len() > 2800);
    let start = std::time::Instant::now();
    let every = all(&board);
    flow(&mut board, &every, Direction::Right).unwrap();
    let took = start.elapsed();
    check_tidy(&board);
    println!("{took:?}");
    // The limit only catches work that grows out of hand.
    assert!(took.as_secs() < 20, "{took:?}");
}

fn dated(board: &mut Board, id: &str, owner: &str, date: &str, until: &str) {
    note(board, id, 0.0, 0.0);
    let item = board.items.get_mut(id).unwrap();
    let some = |text: &str| Some(text.to_string()).filter(|t| !t.is_empty());
    (item.owner, item.date, item.until) = (some(owner), some(date), some(until));
}

fn made(board: &Board) -> usize {
    board.items.values().filter(|i| i.extra.contains_key("timeline")).count()
}

#[test]
fn a_section_that_is_given_with_its_notes_goes_as_a_whole() {
    let mut board = Board::new("Plan");
    section(&mut board, "s", Rect::new(0.0, 0.0, 400.0, 400.0));
    note(&mut board, "n", 60.0, 100.0);
    note(&mut board, "out", 900.0, 0.0);
    let made = themes(&mut board, &[group("All", ids(["s", "n", "out"]))], new_id).unwrap();
    check_tidy(&board);
    assert_eq!(made.removed, [""; 0]);
    let sections = board.sections();
    assert_eq!(["n", "s", "out"].map(|i| sections[i]), ["s", "all", "all"]);
}

#[test]
fn a_new_section_takes_nothing_from_the_ones_there_are() {
    let mut board = Board::new("Plan");
    section(&mut board, "s", Rect::new(-1000.0, 0.0, 1350.0, 1000.0));
    note(&mut board, "stay", 50.0, 100.0);
    dated(&mut board, "go", "", "2027-01-11", "");
    board.items.get_mut("go").unwrap().set_rect(Rect::new(-900.0, 100.0, 200.0, 200.0));
    note(&mut board, "out", 3000.0, 0.0);
    let mut lanes = board.clone();
    let made = themes(&mut board, &[group("New", ids(["go", "out"]))], new_id).unwrap();
    check_tidy(&board);
    assert_eq!(made.removed, [""; 0]);
    assert_eq!(board.sections()["stay"], "s");
    timeline(&mut lanes, &ids(["go"]), new_id).unwrap();
    check_tidy(&lanes);
}

#[test]
fn what_moves_over_moves_whole() {
    let mut board = Board::new("Plan");
    for id in ["a", "b", "c"] {
        note(&mut board, id, 0.0, 0.0);
    }
    section(&mut board, "below", Rect::new(0.0, 400.0, 1000.0, 400.0));
    note(&mut board, "in-it", 400.0, 500.0);
    section(&mut board, "beside", Rect::new(300.0, 0.0, 600.0, 300.0));
    let mut free = Item::new("free", ItemKind::Arrow);
    let end = |x| Some(End { x: Some(x), y: Some(100.0), ..End::default() });
    (free.from, free.to) = (end(350.0), end(700.0));
    board.items.insert("free".into(), free);
    grid(&mut board, &ids(["a", "b", "c"]), None).unwrap();
    check_tidy(&board);
    assert_eq!(at(&board, "in-it").x - at(&board, "below").x, 400.0);
    let free = &board.items["free"];
    let from = |end: &Option<End>| end.as_ref().unwrap().x.unwrap() - at(&board, "beside").x;
    assert_eq!((from(&free.from), from(&free.to)), (50.0, 400.0));
    assert!(at(&board, "beside").x > 300.0);
}

#[test]
fn a_sticker_stays_on_its_note_inside_a_section() {
    let mut board = Board::new("Plan");
    section(&mut board, "s", Rect::new(0.0, 0.0, 400.0, 900.0));
    note(&mut board, "a", 60.0, 100.0);
    note(&mut board, "b", 60.0, 500.0);
    arrow(&mut board, "a", "b");
    add(&mut board, "liked", ItemKind::Sticker, Rect::new(100.0, 600.0, 56.0, 56.0));
    flow(&mut board, &ids(["s"]), Direction::Right).unwrap();
    let (sticker, host) = (at(&board, "liked"), at(&board, "b"));
    assert_eq!((sticker.x - host.x, sticker.y - host.y), (40.0, 100.0));
}

#[test]
fn a_section_never_grows_over_what_is_above_it() {
    let mut board = Board::new("Plan");
    note(&mut board, "above", 0.0, -240.0);
    section(&mut board, "s", Rect::new(0.0, 0.0, 500.0, 300.0));
    note(&mut board, "high", 10.0, 20.0);
    note(&mut board, "n", 260.0, 90.0);
    grid(&mut board, &ids(["n"]), None).unwrap();
    check_tidy(&board);
    assert_eq!((at(&board, "s").x, at(&board, "s").y), (0.0, 0.0));
}

#[test]
fn sections_with_no_arrow_between_them_are_apart() {
    for direction in [Direction::Right, Direction::Down] {
        let mut board = Board::new("Plan");
        for s in 0..3 {
            let (id, y) = (format!("s{s}"), s as f64 * 1000.0);
            section(&mut board, &id, Rect::new(0.0, y, 900.0, 900.0));
            for n in 0..3 {
                let rect = Rect::new(60.0, y + 100.0 + n as f64 * 220.0, 200.0, 200.5 - n as f64);
                add(&mut board, &format!("{id}-{n}"), ItemKind::Note, rect);
            }
            arrow(&mut board, &format!("{id}-0"), &format!("{id}-1"));
        }
        let every = ids(["s0", "s1", "s2"]);
        flow(&mut board, &every, direction).unwrap();
        check_tidy(&board);
        for (a, b) in [("s0", "s1"), ("s1", "s2"), ("s0", "s2")] {
            let (a, b) = (at(&board, a), at(&board, b));
            assert!(!a.grown(20.0).meets(&b), "{direction:?} {a:?} {b:?}");
        }
    }
}

#[test]
fn a_tree_leads_to_the_section_an_item_is_in() {
    let mut board = Board::new("Plan");
    section(&mut board, "s", Rect::new(0.0, 0.0, 400.0, 400.0));
    note(&mut board, "n", 60.0, 100.0);
    note(&mut board, "m", 0.0, 900.0);
    arrow(&mut board, "n", "m");
    tree(&mut board, &ids(["s", "m"]), Direction::Right).unwrap();
    assert!(at(&board, "m").x > at(&board, "s").right());
    // One section alone stands for what is in it.
    note(&mut board, "n2", 60.0, 110.0);
    arrow(&mut board, "n", "n2");
    tree(&mut board, &ids(["s"]), Direction::Right).unwrap();
    check_tidy(&board);
    assert!(at(&board, "n2").x > at(&board, "n").right());
}

#[test]
fn part_of_a_timeline_is_laid_out_with_the_rest_of_it() {
    let mut board = Board::new("Plan");
    for (id, owner, date) in
        [("a", "Dana", "2027-01-11"), ("c", "Lee", "2027-01-13"), ("e", "Kim", "2027-01-14")]
    {
        dated(&mut board, id, owner, date, "");
    }
    timeline(&mut board, &ids(["a", "c", "e"]), new_id).unwrap();
    let first = board.clone();
    // An arrow to a lane does not keep it from being used again.
    note(&mut board, "why", -900.0, 0.0);
    arrow(&mut board, "why", "lane-lee");
    let mut now = board.clone();
    let again = timeline(&mut now, &ids(["a"]), new_id).unwrap();
    assert_eq!(now, board);
    assert_eq!((again.lanes.len(), made(&now)), (3, made(&first)));

    // Another timeline never shares its mark, also when the name is free again.
    now.remove(&ids(["lane-dana"]));
    dated(&mut now, "other", "Dana", "2028-01-01", "");
    timeline(&mut now, &ids(["other"]), new_id).unwrap();
    let marks = ["lane-dana", "lane-lee"].map(|id| now.items[id].extra["timeline"].clone());
    assert_ne!(marks[0], marks[1]);
}

#[test]
fn a_timeline_of_one_owner_can_be_laid_out_again() {
    let mut board = Board::new("Plan");
    dated(&mut board, "a", "Dana", "2027-01-11", "");
    dated(&mut board, "b", "Dana", "2027-01-12", "");
    timeline(&mut board, &ids(["a", "b"]), new_id).unwrap();
    let before = board.clone();
    timeline(&mut board, &ids(["a", "b"]), new_id).unwrap();
    assert_eq!(board, before);
}

#[test]
fn a_task_is_as_wide_as_its_time_and_no_wider_later() {
    let mut board = Board::new("Plan");
    dated(&mut board, "task", "", "2027-01-01", "2027-01-14");
    dated(&mut board, "end", "", "2027-01-14", "");
    timeline(&mut board, &ids(["task", "end"]), new_id).unwrap();
    assert!(at(&board, "task").width > 3000.0);
    board.items.get_mut("end").unwrap().date = Some("2027-09-01".into());
    timeline(&mut board, &ids(["task", "end"]), new_id).unwrap();
    check_tidy(&board);
    assert_eq!((at(&board, "task").width, at(&board, "end").width), (200.0, 200.0));

    board.items.get_mut("end").unwrap().date = Some("0202-01-01".into());
    let before = board.clone();
    let why = timeline(&mut board, &ids(["task", "end"]), new_id).unwrap_err().to_string();
    assert!(why.contains("0202-01-01"), "{why}");
    assert_eq!(board, before);
}

#[test]
fn themes_take_the_place_of_a_timeline() {
    let mut board = Board::new("Plan");
    dated(&mut board, "a", "Dana", "2027-01-11", "");
    dated(&mut board, "b", "Lee", "2027-01-12", "");
    timeline(&mut board, &ids(["a", "b"]), new_id).unwrap();
    let laid_out = board.clone();
    themes(&mut board, &[group("Dana", ids(["a", "b"]))], new_id).unwrap();
    check_tidy(&board);
    assert_eq!(all(&board), ["a", "b", "lane-dana"]);
    assert_eq!(made(&board), 0);
    let mut board = laid_out;
    note(&mut board, "why", -900.0, 0.0);
    arrow(&mut board, "why", "lane-lee");
    let groups = [group("Dana", ids(["a"])), group("Other", ids(["b"]))];
    themes(&mut board, &groups, new_id).unwrap();
    check_tidy(&board);
    assert_eq!(all(&board), ["a", "b", "lane-dana", "lane-lee", "other", "why"]);
}

#[test]
fn sections_of_notes_stay_grids_beside_a_flow() {
    for direction in [Direction::Right, Direction::Down] {
        let mut board = Board::new("Plan");
        for step in ["ask", "check", "pay", "ship"] {
            add(&mut board, step, ItemKind::Shape, Rect::new(0.0, -500.0, 200.0, 100.0));
        }
        for s in 0..3 {
            let (id, y) = (format!("s{s}"), s as f64 * 3000.0);
            section(&mut board, &id, Rect::new(0.0, y, 300.0, 2900.0));
            for n in 0..9 {
                note(&mut board, &format!("{id}-{n}"), 40.0, y + 100.0 + n as f64 * 220.0);
            }
        }
        arrow(&mut board, "ask", "check");
        arrow(&mut board, "check", "pay");
        arrow(&mut board, "pay", "ship");
        let every = ids(["ask", "check", "pay", "ship", "s0", "s1", "s2"]);
        flow(&mut board, &every, direction).unwrap();
        check_tidy(&board);
        for s in 0..3 {
            // Four across, as without the arrows.
            let rect = at(&board, &format!("s{s}"));
            assert_eq!((rect.width, rect.height), (1000.0, 800.0), "{direction:?}");
            let first = at(&board, &format!("s{s}-0"));
            assert_eq!((first.x - rect.x, first.y - rect.y), (40.0, 80.0));
        }
        let whole = Rect::around(every.iter().map(|id| at(&board, id))).unwrap();
        let shape = whole.width / whole.height;
        assert!((0.8..2.5).contains(&shape), "{direction:?} {whole:?}");
    }
}

#[test]
fn notes_that_no_arrow_joins_are_rows_in_a_section_with_a_flow() {
    let mut board = Board::new("Plan");
    section(&mut board, "s", Rect::new(0.0, 0.0, 400.0, 3000.0));
    for n in 0..8 {
        note(&mut board, &format!("n{n}"), 40.0, 100.0 + n as f64 * 220.0);
    }
    note(&mut board, "after", 1000.0, 0.0);
    arrow(&mut board, "n0", "n1");
    // One to the section itself leaves what is in the other in rows too.
    section(&mut board, "t", Rect::new(2000.0, 0.0, 400.0, 3000.0));
    for n in 0..8 {
        note(&mut board, &format!("m{n}"), 2040.0, 100.0 + n as f64 * 220.0);
    }
    arrow(&mut board, "after", "t");
    flow(&mut board, &ids(["s", "after", "t"]), Direction::Right).unwrap();
    check_tidy(&board);
    for id in ["s", "t"] {
        let rect = at(&board, id);
        assert!(rect.width > 0.8 * rect.height, "{id} {rect:?}");
    }
    assert!(at(&board, "after").right() < at(&board, "t").x);
}

#[test]
fn a_shape_that_grows_covers_nothing_on_its_left() {
    let shape = |board: &mut Board, id: &str, x| {
        add(board, id, ItemKind::Shape, Rect::new(x, 0.0, 160.0, 80.0));
    };
    let long = "A much longer step that has to say all of what is done here. ".repeat(3);
    let mut alone = Board::new("Plan");
    shape(&mut alone, "b", 200.0);
    alone.items.get_mut("b").unwrap().text = long.clone();
    refit(&mut alone, "b");
    assert!(at(&alone, "b").x < 200.0);
    let mut beside = Board::new("Plan");
    shape(&mut beside, "a", 0.0);
    shape(&mut beside, "b", 200.0);
    beside.items.get_mut("b").unwrap().text = long;
    refit(&mut beside, "b");
    assert_eq!((at(&beside, "a").x, at(&beside, "b").x), (0.0, 200.0));
    assert!(at(&beside, "b").width > 160.0);
}

#[test]
fn a_new_note_is_as_near_as_the_others_whatever_their_heights() {
    let mut board = Board::new("Plan");
    section(&mut board, "home", Rect::new(0.0, 0.0, 1200.0, 420.0));
    note(&mut board, "a", 20.0, 80.0);
    add(&mut board, "b", ItemKind::Note, Rect::new(230.0, 80.0, 200.0, 248.0));
    note(&mut board, "c", 440.0, 80.0);
    note(&mut board, "new", 0.0, 0.0);
    place_new(&mut board, &ids(["new"]), Some("home"));
    assert_eq!((at(&board, "new").x, at(&board, "new").y), (650.0, 80.0));
}

#[test]
fn what_lies_on_notes_does_not_hide_how_far_apart_they_are() {
    let mut board = Board::new("Plan");
    section(&mut board, "home", Rect::new(0.0, 0.0, 1200.0, 420.0));
    add(&mut board, "words", ItemKind::Text, Rect::new(20.0, 56.0, 300.0, 20.0));
    for (id, on, x) in [("a", "on-a", 20.0), ("b", "on-b", 240.0)] {
        note(&mut board, id, x, 80.0);
        add(&mut board, on, ItemKind::Text, Rect::new(x + 20.0, 200.0, 60.0, 20.0));
    }
    note(&mut board, "new", 0.0, 0.0);
    place_new(&mut board, &ids(["new"]), Some("home"));
    assert_eq!(at(&board, "new").x, 460.0);
}

#[test]
fn a_note_that_somebody_filled_with_small_words_keeps_its_size() {
    let note = |text: &str| {
        let mut item = Item::new("a", ItemKind::Note);
        item.set_rect(Rect::new(0.0, 0.0, 200.0, 200.0));
        item.text = text.into();
        item
    };
    let (few, many) = (note("Bring towels"), note(&"word ".repeat(60)));
    let owned = Item { owner: Some("Dana".into()), ..many.clone() };
    assert!(stays_small(&many, &owned));
    // One with large words makes room for more, and so does one whose words no longer fit.
    assert!(!stays_small(&few, &many));
    assert!(!stays_small(&many, &note(&"word ".repeat(600))));
    assert!(!stays_small(&many, &Item { font_size: Some(24.0), ..many.clone() }));
}

#[test]
fn an_arrow_back_to_the_start_leaves_the_steps_in_their_order() {
    // By their ids they would be in another order.
    let steps = ["start", "out", "dig", "home"];
    let mut board = Board::new("");
    for id in steps {
        note(&mut board, id, 0.0, 0.0);
    }
    for (from, to) in [("start", "out"), ("out", "dig"), ("dig", "home"), ("home", "start")] {
        arrow(&mut board, from, to);
    }
    flow(&mut board, &ids(steps), Direction::Right).unwrap();
    for two in steps.windows(2) {
        assert!(at(&board, two[0]).right() < at(&board, two[1]).x, "{two:?}");
    }

    // One in the middle that waits, and what no arrow leads to comes first though it was given last.
    arrow(&mut board, "dig", "out");
    note(&mut board, "ask", 0.0, 0.0);
    arrow(&mut board, "ask", "start");
    flow(&mut board, &ids(["start", "out", "dig", "home", "ask"]), Direction::Right).unwrap();
    for two in ["ask", "start", "out", "dig", "home"].windows(2) {
        assert!(at(&board, two[0]).right() < at(&board, two[1]).x, "{two:?}");
    }
}

#[test]
fn a_tree_has_room_for_the_words_on_its_arrows() {
    let mut board = Board::new("");
    for id in ["lead", "pits", "tea"] {
        note(&mut board, id, 0.0, 0.0);
    }
    arrow(&mut board, "lead", "pits");
    arrow(&mut board, "lead", "tea");
    for item in board.items.values_mut().filter(|item| item.is_arrow()) {
        item.text = "on every dry day".into();
    }
    tree(&mut board, &ids(["lead", "pits", "tea"]), Direction::Right).unwrap();
    assert!(at(&board, "pits").x - at(&board, "lead").right() > 180.0);
}

#[test]
fn a_flow_has_room_for_the_words_on_its_arrows() {
    let mut board = Board::new("");
    for id in ["a", "b", "c"] {
        note(&mut board, id, 0.0, 0.0);
    }
    arrow(&mut board, "a", "b");
    arrow(&mut board, "b", "c");
    // Of one line, which goes on the arrow and not under it.
    board.items.values_mut().find(|item| item.is_arrow()).unwrap().text = "Not yet, ask".into();
    flow(&mut board, &ids(["a", "b", "c"]), Direction::Right).unwrap();
    let gap = |from, to| at(&board, to).x - at(&board, from).right();
    assert!(gap("a", "b") > 100.0 && gap("b", "c") < 100.0);
}

#[test]
fn steps_that_go_round_in_a_section_begin_where_they_did() {
    let steps = ["start", "out", "dig", "home"];
    let mut board = Board::new("");
    section(&mut board, "loop", Rect::new(0.0, 0.0, 1400.0, 400.0));
    for (i, id) in steps.iter().enumerate() {
        note(&mut board, id, 40.0 + 300.0 * i as f64, 80.0);
    }
    for (from, to) in [("start", "out"), ("out", "dig"), ("dig", "home"), ("home", "start")] {
        arrow(&mut board, from, to);
    }
    flow(&mut board, &ids(["loop"]), Direction::Right).unwrap();
    for two in steps.windows(2) {
        assert!(at(&board, two[0]).right() < at(&board, two[1]).x, "{two:?}");
    }
}
