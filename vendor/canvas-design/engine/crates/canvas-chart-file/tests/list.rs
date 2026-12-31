//! The list holds together: every chart has an example, every setting that was asked for is somewhere, and no part ever has
//! more than five choices beside it.

use std::collections::HashSet;

use canvas_chart_file::*;
use serde_json::{Map, Value, json};

fn examples() -> Vec<Value> {
    serde_json::from_str(include_str!("examples.json")).unwrap()
}

fn kind_of(file: &Fields) -> Kind {
    Kind::from_word(file["kind"].as_str().unwrap()).unwrap()
}

fn fields(chart: &Chart) -> impl Iterator<Item = &Field> {
    chart.needs.iter().chain(chart.may)
}

#[test]
fn there_are_40_charts_of_which_21_are_new() {
    assert_eq!(CHARTS.len(), 40);
    assert_eq!(CHARTS.iter().filter(|c| c.stage == Stage::Today).count(), 19);
    let mut added: Vec<u8> = CHARTS.iter().filter_map(|c| c.added).collect();
    added.sort();
    assert_eq!(added, (1..=21).collect::<Vec<u8>>());
    let ids: HashSet<&str> = CHARTS.iter().map(|c| c.id).collect();
    assert_eq!(ids.len(), 40);
    // Every kind can be picked.
    for kind in Kind::ALL {
        assert!(CHARTS.iter().any(|c| c.kinds.contains(kind)), "{kind:?}");
        assert_eq!(Kind::from_word(kind.word()), Some(*kind));
    }
}

#[test]
fn every_chart_has_an_example_that_is_right_and_known_again() {
    let examples = examples();
    let id_of = |example: &Value| example["chart"].as_str().unwrap().to_string();
    // A chart can have more than one, next to each other.
    let mut ids: Vec<String> = examples.iter().map(id_of).collect();
    ids.dedup();
    assert_eq!(ids, CHARTS.iter().map(|c| c.id).collect::<Vec<_>>());
    for example in &examples {
        let chart = CHARTS.iter().find(|c| c.id == id_of(example)).unwrap();
        let id = chart.id;
        let file = example["file"].as_object().unwrap();
        let kind = kind_of(file);
        assert_eq!(check(kind, file), [], "{id}");
        assert!(chart.kinds.contains(&kind), "{id}");

        let words = example["fields"].as_object().unwrap();
        let used: Vec<Field> =
            Field::ALL.iter().filter(|f| words.contains_key(f.word())).copied().collect();
        assert_eq!(used.len(), words.len(), "{id} has a field with an unknown word");
        if id == "small-charts" {
            assert_eq!(which(kind, file, &used).unwrap().id, "line");
        } else {
            assert_eq!(which(kind, file, &used).unwrap().id, id);
            assert!(used.iter().all(|f| fields(chart).any(|c| c == f)), "{id}");
        }

        // Written again one by one, the same is saved: nothing in an example is a default.
        let mut again = Fields::new();
        for (key, value) in file {
            match value {
                Value::Object(part) => {
                    for (rest, value) in part {
                        set(&mut again, &Map::new(), &format!("{key}.{rest}"), value.clone())
                            .unwrap();
                    }
                }
                value => set(&mut again, &Map::new(), key, value.clone()).unwrap(),
            }
        }
        assert_eq!(&again, file, "{id}");

        // Every setting of an example does something on its kind.
        for (key, value) in file {
            let keys: Vec<String> = match value {
                Value::Object(part) => part.keys().map(|rest| format!("{key}.{rest}")).collect(),
                _ => vec![key.clone()],
            };
            for key in keys.iter().filter(|key| !key.starts_with("marks.")) {
                assert!(setting(key).unwrap().fits(kind), "{id} does not use {key}");
            }
        }
    }
}

#[test]
fn a_big_number_can_have_a_target_and_a_change_beside_it() {
    use Field::*;
    let number = CHARTS.iter().find(|c| c.id == "number").unwrap();
    assert_eq!(number.needs, [Value]);
    let file = Fields::new();
    for beside in [&[][..], &[Target], &[Change], &[Target, Change]] {
        assert!(beside.iter().all(|field| number.may.contains(field)));
        let fields = [&[Value], beside].concat();
        assert_eq!(which(Kind::BigNumber, &file, &fields).unwrap().id, "number");
    }
    // No other chart shows one: there it is a value like the rest.
    assert!(CHARTS.iter().all(|c| c.id == "number" || !fields(c).any(|f| *f == Change)));
    let examples = examples();
    assert!(
        examples
            .iter()
            .any(|e| !e["fields"]["target"].is_null() && !e["fields"]["change"].is_null())
    );
}

#[test]
fn a_chart_is_known_by_what_it_sets() {
    for chart in CHARTS {
        let base = chart.base();
        assert_eq!(check(chart.kinds[0], &base), [], "{}", chart.id);
        if chart.id != "small-charts" {
            for kind in chart.kinds {
                assert_eq!(which(*kind, &base, chart.needs).unwrap().id, chart.id);
            }
        }
        assert!(!chart.fits.is_empty() && !chart.words.is_empty(), "{}", chart.id);
    }
}

#[test]
fn settings_are_well_formed() {
    let mut names = HashSet::new();
    for one in SETTINGS {
        let name = one.name();
        assert!(names.insert(name.clone()), "{name} is there twice");
        assert!(!one.words.is_empty() && !one.at.is_empty() && !one.on.is_empty(), "{name}");
        // The live document of a dashboard has a key for each step, and only two of them.
        assert!(one.key.split('.').count() + usize::from(one.each.is_some()) <= 2, "{name}");
        assert!(one.key.bytes().all(|b| b.is_ascii_lowercase() || b == b'.'), "{name}");
        if let Unset::Is(_) = one.default {
            let value = one.default_value().unwrap_or_else(|| panic!("{name}: no JSON"));
            assert_eq!(one.refuses(&value), None, "{name}");
        }
        let key = if one.each.is_some() { format!("{}.x", one.key) } else { one.key.to_string() };
        assert_eq!(setting(&key).unwrap().key, one.key);
    }
    // A key is a value or a group, never both.
    for one in SETTINGS {
        let first = one.key.split('.').next().unwrap();
        let is_group = |s: &Setting| s.each.is_some() || s.key.contains('.');
        let same = SETTINGS.iter().filter(|s| s.key.split('.').next() == Some(first));
        assert!(same.map(is_group).all(|g| g == is_group(one)), "{first}");
    }
}

/// What can be true of a chart at one moment, for one kind and one part.
fn choices(kind: Kind, part: Part, truths: &[When]) -> HashSet<&'static str> {
    let shown = SETTINGS.iter().filter(|s| {
        s.reach == Reach::Beside && s.fits(kind) && s.at.contains(&part) && truths.contains(&s.when)
    });
    shown.map(|s| s.choice).collect()
}

#[test]
fn at_most_five_choices_stand_beside_a_part() {
    use Part::*;
    for kind in Kind::ALL {
        for part in [CategoryAxis, ValueAxis, Shape, Label, Legend, Words, Empty, Charts] {
            for series in [vec![When::OneSeries], vec![When::ManySeries, When::Stacked]] {
                for picked in [When::OnePicked, When::TwoPicked] {
                    let truths = [&series[..], &[When::Always, When::Dates, picked]].concat();
                    let choices = choices(*kind, part, &truths);
                    assert!(choices.len() <= 5, "{kind:?} {part:?}: {choices:?}");
                }
            }
        }
    }
}

/// The 52 settings that were asked for, by the part of its table where each sits. A name is that of a setting.
const ON_THE_PART: [(&str, &[&str]); 29] = [
    ("Top and bottom end", &["value.min", "value.max", "category.min", "category.max"]),
    ("Axis title", &["value.title", "category.title"]),
    ("Show or hide the axis", &["value.show", "category.show"]),
    ("Axis break", &["value.break"]),
    ("Second axis", &["axis"]),
    ("Same scale on several charts", &["value.same"]),
    ("Side by side, stacked, or to 100%", &["stack"]),
    ("Order by size", &["sort"]),
    ("Top few, and the rest as Other", &["top.count", "top.rest"]),
    ("One small chart each", &[]), // A field, and not a setting.
    ("Group dates by month, quarter or year", &["category.group"]),
    ("Group numbers into ranges", &["category.ranges"]),
    ("Color of a series or a part", &["color"]),
    ("Pick one out and gray the rest", &["highlight"]),
    ("Good and bad colors", &["good"]),
    ("Show the values", &["labels.show"]),
    ("What a label says", &["labels.say"]),
    ("Which ones show", &["labels.show"]),
    ("Decimals, units, thousands and millions", &["numbers.decimals", "numbers.unit"]),
    ("Move one label", &["moved"]),
    ("Totals on stacks", &["labels.totals"]),
    ("Place of the legend", &["legend.place"]),
    ("Title, subtitle and source", &["title", "subtitle", "source"]),
    ("Line at a value", &["marks line"]),
    ("Line at the average or median", &["marks line"]),
    ("Shaded band", &["marks band"]),
    ("Difference and growth arrows", &["marks compare"]),
    ("Note on a point", &["marks callout"]),
    ("Gap between bars", &["bars.gap"]),
];
const IN_THE_SEARCH: [(&str, &[&str]); 13] = [
    ("Log scale", &["value.scale", "category.scale"]),
    ("Reversed", &["value.reverse", "category.reverse"]),
    ("Step between numbers", &["value.step"]),
    ("Gridlines", &["value.grid", "category.grid"]),
    ("Missing values", &["missing"]),
    ("Color by a rule or a scale", &["shade.by", "shade.colors", "shade.rules"]),
    ("Line pattern and markers", &["line", "markers"]),
    ("Smooth lines", &["curve"]),
    ("Size of the words", &["text.size"]),
    ("Trend line", &["marks trend"]),
    ("Error bars", &["errors"]),
    ("Forecast", &["marks forecast"]),
    ("Table under the chart", &["table.under"]),
];
/// Six that need no setting of their own, and what overrules a rule where something does.
const BY_ITSELF: [(&str, &[&str]); 6] = [
    ("Start at zero", &["value.min"]),
    ("Real distance between dates", &["category.spacing"]),
    ("Fiscal year and first day of the week", &[]), // In the model.
    ("Running total, share of total", &[]),         // In the metric.
    ("Names at the line ends", &["legend.place"]),
    ("Details on hover", &[]),
];
const LEFT_OUT: [&str; 4] =
    ["The set of colors", "Font", "Slider for zooming", "Background, border and shadow"];

#[test]
fn the_52_settings_of_the_study_are_there() {
    let find = |name: &str| {
        let mut all = SETTINGS.iter();
        all.find(|s| s.name() == name).unwrap_or_else(|| panic!("{name} is not in the list"))
    };
    for (row, names) in ON_THE_PART {
        for name in names {
            assert!(matches!(find(name).reach, Reach::Beside | Reach::Drag), "{row}: {name}");
        }
    }
    for (row, names) in IN_THE_SEARCH {
        assert!(names.iter().all(|name| find(name).reach == Reach::Search), "{row}");
    }
    for (_, names) in BY_ITSELF {
        names.iter().for_each(|name| _ = find(name));
    }
    assert_eq!(ON_THE_PART.len() + IN_THE_SEARCH.len() + BY_ITSELF.len() + LEFT_OUT.len(), 52);
}

#[test]
fn only_what_differs_is_saved() {
    let (mut chart, none) = (Fields::new(), Fields::new());
    set(&mut chart, &none, "sort", json!("down")).unwrap();
    set(&mut chart, &none, "second.max", json!(0.4)).unwrap();
    set(&mut chart, &none, "curve.*", json!("smooth")).unwrap();
    set(&mut chart, &none, "curve.Plan", json!("straight")).unwrap();
    let saved = json!({
        "sort": "down", "second": { "max": 0.4 }, "curve": { "*": "smooth", "Plan": "straight" }
    });
    assert_eq!(Value::Object(chart.clone()), saved);

    // The same as all others say.
    set(&mut chart, &none, "curve.Plan", json!("smooth")).unwrap();
    set(&mut chart, &none, "sort", json!("data")).unwrap();
    reset(&mut chart, "second.max");
    assert_eq!(Value::Object(chart), json!({ "curve": { "*": "smooth" } }));
}

#[test]
fn what_the_sentence_says_is_not_said_again_and_can_be_overruled() {
    let pareto = CHARTS.iter().find(|c| c.id == "pareto").unwrap().base();
    let mut chart = Fields::new();
    set(&mut chart, &pareto, "sort", json!("down")).unwrap();
    assert!(chart.is_empty());
    // The usual default differs here, so it is saved.
    set(&mut chart, &pareto, "sort", json!("data")).unwrap();
    assert_eq!(get(&chart, "sort"), Some(&json!("data")));
    let drawn = with_base(&chart, &pareto);
    assert_eq!(Value::Object(drawn), json!({ "sort": "data", "running": "share" }));
}

#[test]
fn what_cannot_be_used_is_said_and_kept() {
    let file = json!({
        "sort": "sideways",
        "sparkle": { "much": true },
        "value": { "break": [900, 200], "max": "500" },
        "highlight": ["row 3"],
        "color": { "Revenue": "#12", "Cost": "accent" },
        "marks": { "a": "subtotal after Q2", "b": "glow highest" },
        "stack": "share",
    });
    let problems = check(Kind::Pie, file.as_object().unwrap());
    let mut keys: Vec<&str> = problems.iter().map(|p| p.key.as_str()).collect();
    keys.sort();
    let wrong = [
        "color.Revenue",
        "highlight",
        "marks.a",
        "marks.b",
        "sort",
        "sparkle.much",
        "value.break",
        "value.max",
    ];
    assert_eq!(keys, wrong);
    for problem in problems {
        assert!(problem.message.ends_with('.') && !problem.message.contains(".."), "{problem}");
    }
}

#[test]
fn there_are_at_most_five_callouts() {
    let marks: Fields = (0..6).map(|i| (format!("m{i}"), json!("callout highest"))).collect();
    let file = json!({ "marks": marks });
    let problems = check(Kind::Column, file.as_object().unwrap());
    assert_eq!(problems.len(), 1);
}

#[test]
fn a_refused_change_leaves_the_chart_as_it_was() {
    let mut chart = json!({ "value": { "max": 5 } }).as_object().unwrap().clone();
    let before = chart.clone();
    for (key, value) in [
        ("value.max", json!("5")),
        ("nothing", json!(1)),
        ("color", json!({ "a": "accent" })),
        ("numbers.decimals", json!(1.5)),
        ("marks.a", json!("callout")),
        ("value.max", json!(1e301)),
    ] {
        let error = set(&mut chart, &Fields::new(), key, value).unwrap_err();
        assert!(error.ends_with('.'), "{error}");
        assert_eq!(chart, before);
    }
}

#[test]
fn old_names_are_known() {
    assert_eq!(from_old_kind(Canvas::Sheet, "bar-stacked-100"), Some((Kind::Bar, Some("share"))));
    assert_eq!(from_old_kind(Canvas::Deck, "stackedColumn"), Some((Kind::Column, Some("stacked"))));
    assert_eq!(from_old_kind(Canvas::Doc, "stackedColumn"), None);
    let of = |canvas| OLD_KINDS.iter().filter(|(of, ..)| *of == canvas).count();
    assert_eq!((of(Canvas::Sheet), of(Canvas::Deck), of(Canvas::Doc)), (14, 15, 6));
}
