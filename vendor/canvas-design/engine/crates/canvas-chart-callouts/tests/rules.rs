//! What a callout does when the data under it changes.

mod common;

use canvas_chart_callouts::{
    Category, Data, Shape, Value, Why, callouts, find, has_live_values, pin, previews,
};
use canvas_chart_file::{Fields, Kind, Place, Point, Rule};
use common::*;
use serde_json::json;

const YEAR: [f64; 6] = [40.0, 46.0, 30.0, 35.0, 52.0, 48.0];

#[test]
fn each_rule_finds_its_point() {
    let mut data = months(&YEAR);
    data.targets = values(&[40.0, 45.0, 32.0, 30.0, 50.0, 50.0]);
    for (line, says) in [
        ("callout highest", "May: 52"),
        ("callout lowest", "March: 30"),
        ("callout first", "January: 40"),
        ("callout last", "June: 48"),
        ("callout biggest rise", "May: +17"),
        ("callout biggest drop", "March: −16"),
        ("callout first below target", "March: 30"),
        ("callout first below target \"{gap} to {target}\"", "−2 to 32"),
        ("callout biggest drop \"Biggest drop\"", "Biggest drop"),
        ("callout biggest drop \"{month}: {change} ({growth})\"", "March: −16 (−34.78%)"),
        ("callout at Month = 2026-04 \"New window display\"", "New window display"),
        ("callout at Month = 2026-04", "April: 35"),
        ("callout at April", "April: 35"),
    ] {
        assert_eq!(say(&data, line), says, "{line}");
    }
}

#[test]
fn a_filter_moves_a_rule_and_hides_a_name() {
    let mut data = months(&YEAR);
    let lines =
        ["callout highest \"{month}: {value}\"", "callout at Month = 2026-05 \"New display\""];
    assert_eq!(all(&data, &lines).shown.len(), 2);
    // Only the first three months.
    data.categories.truncate(3);
    data.series[0].values.truncate(3);
    let found = all(&data, &lines);
    assert_eq!(found.shown[0].text, "February: 46");
    assert_eq!(found.hidden[0].why, Why::NotShown("2026-05".into()));
    assert_eq!(found.hidden[0].id, "m1");
}

#[test]
fn months_become_quarters() {
    let quarter = |at: i64| Category {
        name: format!("2026-Q{}", at + 1),
        text: format!("Q{}", at + 1),
        order: Some(at),
        ..Category::default()
    };
    let data = Data {
        category_field: Some("Calendar[Quarter]".into()),
        categories: (0..2).map(quarter).collect(),
        series: vec![series("Revenue", &[116.0, 135.0])],
        ..Data::default()
    };
    // The words were written for months and still say which period it is.
    assert_eq!(say(&data, "callout highest \"{month}: {value}\""), "Q2: 135");
    assert_eq!(say(&data, "callout at Month = 2026-04"), "The chart is not divided by Month now.");
    assert_eq!(say(&data, "callout at Quarter = Q1"), "Q1: 116");
}

#[test]
fn order_in_time_counts_and_not_order_on_the_chart() {
    // Largest first.
    let mut data = months(&YEAR);
    let order = [4, 5, 1, 0, 3, 2];
    data.categories = order.map(month).to_vec();
    data.series[0].values = order.map(|at| Value::Known(YEAR[at])).to_vec();
    assert_eq!(say(&data, "callout biggest drop"), "March: −16");
    assert_eq!(say(&data, "callout first"), "January: 40");
    // Without March nobody knows the step to April.
    data.categories.truncate(5);
    data.series[0].values.truncate(5);
    assert_eq!(say(&data, "callout biggest drop"), "June: −4");
    // From one shop to the next nothing drops.
    data.categories.iter_mut().for_each(|one| one.order = None);
    assert_eq!(
        say(&data, "callout biggest drop"),
        "The points have no order in which they rise or drop."
    );
    assert_eq!(say(&data, "callout first"), "May: 52");
}

#[test]
fn ties_are_counted() {
    assert_eq!(say(&months(&[3.0, 7.0, 7.0, 7.0]), "callout highest"), "February: 7 and 2 more");
    // The same but for how numbers are kept.
    let nearly = months(&[0.1 + 0.2, 0.3, 0.1]);
    assert_eq!(say(&nearly, "callout highest"), "January: 0.3 and 1 more");
    assert_eq!(say(&months(&[1e9, 1e9 + 0.01]), "callout highest"), "February: 1000000000.01");
    let steps = months(&[0.3, 0.2, 0.1]);
    assert_eq!(say(&steps, "callout biggest drop"), "February: −0.1 and 1 more");
}

#[test]
fn nothing_is_guessed() {
    let mut data = months(&YEAR);
    data.series[0].values[1] = Value::Unknown;
    let unsure = Why::Unsure.message();
    for rule in ["highest", "lowest", "biggest rise", "biggest drop", "at Month = 2026-02"] {
        assert_eq!(say(&data, &format!("callout {rule}")), unsure, "{rule}");
    }
    assert_eq!(say(&data, "callout last"), "June: 48");
    assert_eq!(say(&data, "callout at April"), "April: 35");
    data.series[0].values[1] = Value::Known(f64::NAN);
    assert_eq!(say(&data, "callout highest"), unsure);
    // A blank is nothing. It is not the lowest, and no step leads to it or from it.
    data.series[0].values[1] = Value::Blank;
    assert_eq!(say(&data, "callout lowest"), "March: 30");
    assert_eq!(say(&data, "callout biggest drop"), "June: −4");
    assert_eq!(say(&data, "callout at February"), "The point has no value now.");
    assert_eq!(say(&data, "callout at March \"{value}, {change}\""), "30, –");

    assert_eq!(say(&data, "callout first below target"), "The chart has no target.");
    data.targets = values(&[1.0; 6]);
    assert_eq!(say(&data, "callout first below target"), "Nothing is below target now.");
    assert_eq!(say(&months(&[1.0, 2.0]), "callout biggest drop"), "Nothing drops now.");
    assert_eq!(say(&months(&[2.0, 2.0]), "callout biggest rise"), "Nothing rises now.");
    assert_eq!(say(&months(&[]), "callout highest"), "The chart has no values now.");
    assert_eq!(say(&Data::default(), "callout highest"), "The chart has no values now.");
    assert_eq!(say(&Data::default(), "callout at April"), "April is not on the chart now.");
}

#[test]
fn a_month_that_is_not_over_is_no_drop() {
    let mut data = months(&[40.0, 46.0, 44.0, 9.0]);
    data.targets = values(&[40.0; 4]);
    data.categories[3].is_partial = true;
    assert_eq!(say(&data, "callout biggest drop"), "March: −2");
    assert_eq!(say(&data, "callout lowest"), "January: 40");
    assert_eq!(say(&data, "callout first below target"), "Nothing is below target now.");
    assert_eq!(say(&data, "callout last"), "April: 9");
    // It can be the highest already.
    data.series[0].values[3] = Value::Known(60.0);
    assert_eq!(say(&data, "callout highest"), "April: 60");
}

#[test]
fn the_rest_as_one_is_never_picked() {
    let mut data = months(&[5.0, 4.0, 30.0]);
    data.categories[2] = Category {
        name: "Other".into(),
        text: "Other".into(),
        is_rest: true,
        ..Category::default()
    };
    assert_eq!(say(&data, "callout highest"), "January: 5");
    assert_eq!(say(&data, "callout biggest drop"), "February: −1");
    assert_eq!(say(&data, "callout last"), "February: 4");
    assert_eq!(say(&data, "callout at Other"), "Other: 30");
}

#[test]
fn a_waterfall_goes_by_its_steps() {
    // A start, five months, and the end.
    let mut data = months(&[100.0, 20.0, -15.0, 30.0, -40.0, 5.0, 100.0]);
    data.shape = Shape::Waterfall;
    data.totals = vec![0, 6];
    assert_eq!(say(&data, "callout biggest drop"), "May: −40");
    assert_eq!(say(&data, "callout biggest rise"), "April: +30");
    // The levels are 100, 120, 105, 135, 95 and 100.
    assert_eq!(say(&data, "callout highest"), "April: 135");
    assert_eq!(say(&data, "callout lowest"), "May: 95");
    assert_eq!(
        say(&data, "callout at May \"{change} to {value} ({growth})\""),
        "−40 to 95 (−29.63%)"
    );
    assert_eq!(say(&data, "callout at May"), "May: −40");
    assert_eq!(say(&data, "callout last"), "July: 100");
    // The total at the end does not tie with the step before it.
    data.series[0].values = values(&[100.0, 20.0, 5.0, 5.0, 5.0, 5.0, 140.0]);
    assert_eq!(say(&data, "callout highest"), "June: 140");
    // After an error no level is known until the next total.
    data.series[0].values[2] = Value::Unknown;
    assert_eq!(say(&data, "callout highest"), Why::Unsure.message());
    assert_eq!(say(&data, "callout at April"), Why::Unsure.message());
    assert_eq!(say(&data, "callout last"), "July: 140");
}

#[test]
fn series_and_stacks() {
    let of: &[(&str, &[f64])] =
        &[("Old Mill", &[10.0, 12.0, 20.0]), ("Harbor", &[30.0, 40.0, 25.0])];
    let mut lines = shops(Shape::Plain, of);
    assert_eq!(say(&lines, "callout highest"), "March, Old Mill: 20");
    assert_eq!(say(&lines, "callout highest of Harbor"), "February, Harbor: 40");
    assert_eq!(
        say(&lines, "callout at Month = 2026-02, Shop = \"Old Mill\" \"{shop} in {month}\""),
        "Old Mill in February"
    );
    assert_eq!(say(&lines, "callout at March of Harbor"), "March, Harbor: 25");
    assert_eq!(say(&lines, "callout highest of Mill"), "Mill is not on the chart now.");
    assert_eq!(say(&lines, "callout at Shop = Harbor"), "More than one point is called Harbor.");
    // The target of the whole is none of a single shop's.
    lines.targets = values(&[100.0; 3]);
    assert_eq!(say(&lines, "callout first below target"), "The chart has no target.");
    lines.series[0].targets = values(&[5.0, 15.0, 5.0]);
    assert_eq!(say(&lines, "callout first below target"), "February, Old Mill: 12");

    let mut stack = shops(Shape::Stacked, of);
    assert_eq!(say(&stack, "callout highest"), "February: 52");
    assert_eq!(say(&stack, "callout highest of Harbor \"{share}\""), "76.92%");
    stack.targets = values(&[40.0, 50.0, 50.0]);
    assert_eq!(say(&stack, "callout first below target"), "March: 45");
    // Without one of its parts nobody knows the stack, and it is not drawn.
    stack.series[0].values[1] = Value::Unknown;
    assert_eq!(say(&stack, "callout highest of Harbor"), Why::Unsure.message());
    stack.series[0].values[1] = Value::Blank;
    assert_eq!(say(&stack, "callout highest"), "March: 45");
}

#[test]
fn a_chart_to_100_percent_goes_by_shares() {
    // Harbor sells more in March, and is a smaller part of it.
    let data =
        shops(Shape::Share, &[("Old Mill", &[10.0, 10.0, 60.0]), ("Harbor", &[30.0, 40.0, 60.0])]);
    assert_eq!(say(&data, "callout highest of Harbor"), "February, Harbor: 80%");
    assert_eq!(say(&data, "callout biggest drop of Harbor"), "March, Harbor: −30 points");
    assert_eq!(say(&data, "callout highest"), "Every bar goes to 100%. Pick a series.");
    assert_eq!(say(&data, "callout last \"{value} in all\""), "120 in all");
    let mut pie = months(&[1.0, 3.0]);
    pie.shape = Shape::Parts;
    assert_eq!(say(&pie, "callout highest \"{name}: {share}\""), "February: 75%");
}

#[test]
fn a_filter_can_say_the_shop() {
    let mut data = months(&YEAR);
    let line = "callout at Month = 2026-04, Shop = \"Old Mill\"";
    assert_eq!(say(&data, line), "The chart is not divided by Shop now.");
    data.only = vec![("Shops[Shop]".into(), "Old Mill".into())];
    assert_eq!(say(&data, line), "April: 35");
    assert_eq!(say(&data, "callout highest \"{shop}, {month}\""), "Old Mill, May");
    data.only[0].1 = "Harbor".into();
    assert_eq!(say(&data, line), "Old Mill is not on the chart now.");
}

#[test]
fn a_name_that_fits_two_is_not_guessed() {
    let mut data = months(&[1.0, 2.0]);
    data.categories[0] = Category { name: "2025-Q4".into(), text: "Q4".into(), ..month(0) };
    data.categories[1] = Category { name: "2026-Q4".into(), text: "Q4".into(), ..month(1) };
    assert_eq!(say(&data, "callout at Q4"), "More than one point is called Q4.");
    assert_eq!(say(&data, "callout at 2026-Q4"), "Q4: 2");
}

#[test]
fn words() {
    let data = months(&YEAR);
    let found = all(&data, &["callout highest \"{Month} {weather} {open {value} \u{7d}\""]);
    assert_eq!(found.shown[0].text, "May {weather} {open 52 }");
    assert_eq!(found.shown[0].unknown, ["weather"]);
    // In little room a callout says the number it is about.
    let short = |line: &str| all(&data, &[line]).shown[0].short.clone();
    assert_eq!(short("callout highest \"{month}: {change}\""), "+17");
    assert_eq!(short("callout biggest drop \"Biggest drop\""), "−16");
    assert_eq!(short("callout at April \"New display\""), "35");
    assert_eq!(say(&data, "callout highest \" \""), "May: 52");
    // What rounds to zero has no sign.
    assert_eq!(say(&months(&[1.0, 0.9999]), "callout biggest drop"), "February: 0");
    assert!(has_live_values("In {month}") && !has_live_values("In {May"));
}

#[test]
fn five_show_and_the_same_words_show_once() {
    let data = months(&YEAR);
    let found = all(&data, &["callout highest", "callout at May", "callout last"]);
    assert_eq!(found.shown.len(), 2);
    assert_eq!((&found.shown[0].also[..], found.shown[0].rank), (&["m1".to_string()][..], 0));

    let six = all(&data, &["callout last"; 6]);
    assert_eq!(six.hidden.len(), 1);
    assert_eq!((&six.hidden[0].id[..], &six.hidden[0].why), ("m5", &Why::TooMany));

    let marks = json!({ "marks": { "a": "callout highest", "b": "line 5", "c": "callout what" } });
    let chart: Fields = marks.as_object().cloned().unwrap_or_default();
    assert_eq!(callouts(Kind::Table, &chart, &data, &write).hidden[0].why, Why::NotThisChart);
    assert_eq!(callouts(Kind::Line, &chart, &data, &write).shown.len(), 1);
}

#[test]
fn a_rule_can_stay_where_it_is() {
    let data = months(&YEAR);
    let highest = Point { at: Place::Rule(Rule::Highest), of: None };
    let found = find(&highest, &data).unwrap();
    let point = pin(&data, found.category, found.series).unwrap();
    assert_eq!(point.to_string(), "at Month = 2026-05");
    assert_eq!(find(&point, &data).unwrap(), found);

    let of: &[(&str, &[f64])] = &[("Old Mill", &[1.0, 2.0]), ("Harbor", &[3.0, 4.0])];
    for shape in [Shape::Plain, Shape::Stacked, Shape::Share] {
        for field in [Some("Shops[Shop]".to_string()), None] {
            let data = Data { series_field: field, ..shops(shape, of) };
            for at in 0..2 {
                for series in [Some(0), Some(1)] {
                    let point = pin(&data, at, series).unwrap();
                    let point: Point = point.to_string().parse().unwrap();
                    let found = find(&point, &data).unwrap();
                    assert_eq!((found.category, found.series), (at, series), "{point}");
                }
            }
        }
    }
    assert_eq!(pin(&data, 9, None), None);
}

#[test]
fn the_menu_previews_each_rule() {
    let shown = previews(&months(&YEAR), None, &write);
    assert_eq!(shown[3], (Rule::BiggestDrop, Ok("March: −16".into())));
    assert_eq!(shown[6], (Rule::FirstBelowTarget, Err(Why::NoTarget)));
}

/// The callout lands on the right month after each filter: over random sales, against sums made in the plainest way.
#[test]
fn the_right_month_after_each_filter() {
    let mut seed = 7_u64;
    let mut next = |most: u64| {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) % most
    };
    for round in 0..2000 {
        // Whole numbers, some of them the same, for three shops.
        let sales: Vec<Vec<i64>> =
            (0..3).map(|_| (0..12).map(|_| next(30) as i64).collect()).collect();
        let shops: Vec<usize> = (0..3).filter(|_| next(2) == 0).collect();
        let mut shown: Vec<usize> = (0..12).filter(|_| next(4) != 0).collect();
        let sum = |month: usize| shops.iter().map(|shop| sales[*shop][month]).sum::<i64>();
        let in_time = shown.clone();
        if round % 2 == 0 {
            shown.sort_by_key(|month| -sum(*month));
        }
        let mut data = months(&vec![0.0; shown.len()]);
        data.categories = shown.iter().map(|at| month(*at)).collect();
        data.series[0].values = shown.iter().map(|at| Value::Known(sum(*at) as f64)).collect();

        let expect = |rule: Rule, best: Option<i64>, fits: Vec<usize>| {
            let found = find(&Point { at: Place::Rule(rule), of: None }, &data).ok();
            let found = found.map(|found| (shown[found.category], found.more + 1));
            let wanted = best.map(|_| (fits[0], fits.len()));
            assert_eq!(found, wanted, "{rule:?} {shown:?} {sales:?} {shops:?}");
        };
        let highest = in_time.iter().map(|at| sum(*at)).max();
        let fits = in_time.iter().copied().filter(|at| Some(sum(*at)) == highest).collect();
        expect(Rule::Highest, highest, fits);
        let steps: Vec<(usize, i64)> = (in_time.iter())
            .filter(|at| **at > 0 && in_time.contains(&(**at - 1)))
            .map(|at| (*at, sum(*at) - sum(*at - 1)))
            .collect();
        let drop = steps.iter().map(|(_, step)| *step).min().filter(|step| *step < 0);
        let fits = steps.iter().filter(|(_, step)| Some(*step) == drop).map(|(at, _)| *at);
        expect(Rule::BiggestDrop, drop, fits.collect());
    }
}
