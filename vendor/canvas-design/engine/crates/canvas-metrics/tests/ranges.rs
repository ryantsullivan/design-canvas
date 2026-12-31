//! Numbers in ranges, for a histogram: the edges, the counts, the gaps, and the rows behind one range.

use canvas_metrics::{Code, Engine, Model, Question};
use serde_json::{Value, json};

const MODEL: &str = r#"
table Orders date:Placed
link Orders[Shop] -> Shops[Shop]
Orders[Net] = Orders[Value] / 3
orders = COUNT(Orders)
revenue = SUM(Orders[Value])
usual = MEDIAN(Orders[Value])
returned = COUNT(Returns)
"#;

fn engine(orders: Value) -> Engine {
    let mut engine = Engine::new();
    engine.set_model(Model::read(MODEL).unwrap()).unwrap();
    let count = orders.as_array().unwrap().len();
    let shops: Vec<&str> = (0..count).map(|i| ["North", "South"][i % 2]).collect();
    let days: Vec<String> = (0..count).map(|i| format!("2026-0{}-10", 1 + i % 3)).collect();
    for table in [
        json!({ "name": "Orders", "columns": [
            { "name": "Placed", "kind": "date", "values": days },
            { "name": "Shop", "kind": "text", "values": shops },
            { "name": "Value", "kind": "number", "values": orders },
        ] }),
        json!({ "name": "Shops", "columns": [
            { "name": "Shop", "kind": "text", "values": ["North", "South"] },
            { "name": "Size", "kind": "number", "values": [80, 210] },
        ] }),
        json!({ "name": "Returns", "columns": [
            { "name": "Why", "kind": "text", "values": ["Late"] },
        ] }),
    ] {
        engine.set_table(serde_json::from_value(table).unwrap()).unwrap();
    }
    engine
}

fn answer(engine: &mut Engine, question: Value) -> Value {
    let question: Question = serde_json::from_value(question).unwrap();
    serde_json::to_value(engine.ask(&question).unwrap()).unwrap()
}

fn rows(engine: &mut Engine, question: Value) -> Value {
    answer(engine, question)["rows"].clone()
}

fn refused(engine: &mut Engine, question: Value) -> Code {
    let question: Question = serde_json::from_value(question).unwrap();
    engine.ask(&question).unwrap_err().code
}

fn range(least: impl Into<Value>, below: impl Into<Value>) -> Value {
    json!({ "least": least.into(), "below": below.into() })
}

fn by(ranges: impl Into<Value>) -> Value {
    json!([{ "field": "Orders[Value]", "ranges": ranges.into() }])
}

#[test]
fn an_edge_belongs_to_the_range_it_begins_and_a_gap_shows() {
    let mut e = engine(json!([0, 49.99, 50, 75, 99, 210, null, 12]));
    let all = answer(&mut e, json!({ "metrics": ["orders", "revenue", "usual"], "by": by(50) }));
    assert_eq!(
        all["columns"][0],
        json!({ "field": { "name": "Orders[Value]", "ranges": { "width": 50 } } })
    );
    assert_eq!(
        all["rows"],
        json!([
            [range(0, 50), 3, 61.99, 12.0],
            [range(50, 100), 3, 224.0, 75.0],
            [range(100, 150), 0, null, null],
            [range(150, 200), 0, null, null],
            [range(200, 250), 1, 210.0, 210.0],
            [null, 1, null, null],
        ])
    );
}

#[test]
fn numbers_below_zero_and_with_decimals_stay_exact() {
    let mut e = engine(json!([-0.3, -0.1, 0.1, 0.2, 0.3, 0.30000000001]));
    assert_eq!(
        rows(&mut e, json!({ "metrics": ["orders"], "by": by(0.1) })),
        json!([
            [range(-0.3, -0.2), 1],
            [range(-0.2, -0.1), 0],
            [range(-0.1, 0.0), 1],
            [range(0.0, 0.1), 0],
            [range(0.1, 0.2), 1],
            [range(0.2, 0.3), 1],
            [range(0.3, 0.4), 2],
        ])
    );
}

#[test]
fn a_click_on_a_range_leaves_the_rows_that_it_counts() {
    // Exact ones, thirds, and a width with more decimals than the numbers.
    let some: Vec<Value> = (0..400)
        .map(|i| if i % 9 == 0 { json!(null) } else { json!((i * 37 % 211 - 60)) })
        .collect();
    let mut e = engine(json!(some));
    for (field, width) in [
        ("Orders[Value]", json!(10)),
        ("Orders[Value]", json!(2.5)),
        ("Orders[Value]", json!("auto")),
        ("Orders[Value]", json!({ "width": 10, "from": 0, "to": 90 })),
        ("Orders[Net]", json!({ "width": 0.7, "from": -7, "to": 21 })),
        ("Orders[Net]", json!(0.7)),
        ("Orders[Net]", json!(1)),
        ("Orders[Net]", json!("auto")),
    ] {
        let by = json!([{ "field": field, "ranges": width }]);
        let all = rows(&mut e, json!({ "metrics": ["orders", "revenue"], "by": by }));
        let mut sum = 0;
        for row in all.as_array().unwrap() {
            let one = json!({ "metrics": ["orders", "revenue"], "where": [{ "field": field, "is": [row[0]] }] });
            assert_eq!(rows(&mut e, one), json!([[row[1], row[2]]]), "{field} {width} {row}");
            sum += row[1].as_i64().unwrap();
        }
        assert_eq!(sum, 400);
    }
}

#[test]
fn several_ranges_and_the_blank_can_be_picked_together() {
    let mut e = engine(json!([5, 15, 25, 35, null, 10]));
    let is = json!([range(10, 20), range(30, 40), null]);
    let question =
        json!({ "metrics": ["orders"], "where": [{ "field": "Orders[Value]", "is": is }] });
    assert_eq!(rows(&mut e, question), json!([[4]]));
    // The same in words.
    let words = "Orders[Value] >= 10 AND Orders[Value] < 20";
    assert_eq!(rows(&mut e, json!({ "metrics": ["orders"], "where": [words] })), json!([[2]]));
}

#[test]
fn a_filter_moves_no_edge() {
    let values: Vec<i64> = (0..300).map(|i| i * 7 % 1000).collect();
    let mut e = engine(json!(values));
    let question =
        |filters: Value| json!({ "metrics": ["orders"], "by": by("auto"), "where": filters });
    let all = answer(&mut e, question(json!([])));
    let few = answer(&mut e, question(json!(["Orders[Value] < 200"])));
    assert_eq!(all["columns"], few["columns"]);
    assert_eq!(all["columns"][0]["field"]["ranges"], json!({ "width": 50 }));
    assert_eq!(few["rows"].as_array().unwrap().len(), 4);
    assert_eq!(few["rows"][0][0], all["rows"][0][0]);
}

#[test]
fn a_width_suits_most_numbers_and_the_far_ones_share_an_open_range() {
    let picked = |values: Vec<f64>| {
        let mut e = engine(json!(values));
        let all = answer(&mut e, json!({ "metrics": ["orders"], "by": by("auto") }));
        let rows = all["rows"].as_array().unwrap().clone();
        (all["columns"][0]["field"]["ranges"].clone(), rows)
    };
    let mut values: Vec<f64> = (0..500).map(|i| f64::from(i % 100)).collect();
    let (ranges, rows) = picked(values.clone());
    assert_eq!((ranges, rows.len()), (json!({ "width": 5 }), 20));
    values.extend([110.0, 90_000.0, -4000.0]);
    let (ranges, rows) = picked(values);
    assert_eq!(ranges, json!({ "width": 5, "from": 0, "to": 100 }));
    assert_eq!(rows.first(), Some(&json!([{ "below": 0 }, 1])));
    assert_eq!(rows.last(), Some(&json!([{ "least": 100 }, 2])));
    // A small table, where one value is more than a hundredth.
    let mut few: Vec<f64> = (0..20).map(f64::from).collect();
    few.push(1e6);
    let (ranges, rows) = picked(few);
    assert_eq!((ranges, rows.len()), (json!({ "width": 1, "to": 20 }), 21));
    let only = |values: Vec<f64>| {
        let (ranges, rows) = picked(values);
        (ranges["width"].clone(), rows.len())
    };
    assert_eq!(only(vec![3.0; 20]), (json!(1), 1));
    // Whole numbers are not cut into parts, and small ones get small ranges.
    assert_eq!(only(vec![1.0, 2.0, 3.0, 4.0]), (json!(1), 4));
    assert_eq!(only((0..100).map(|i| f64::from(i) / 10_000.0).collect()), (json!(0.0005), 20));
    assert_eq!(only(Vec::new()), (json!(1), 0));
}

#[test]
fn the_first_and_the_last_range_can_be_open() {
    let mut e = engine(json!([-70, 5, 60, 149, 150, 9_000_000, null]));
    let by = json!([{ "field": "Orders[Value]", "ranges": { "width": 50, "from": 0, "to": 150 } }]);
    let all = answer(&mut e, json!({ "metrics": ["orders"], "by": by }));
    assert_eq!(
        all["rows"],
        json!([
            [{ "below": 0 }, 1],
            [range(0, 50), 1],
            [range(50, 100), 1],
            [range(100, 150), 1],
            [{ "least": 150 }, 2],
            [null, 1],
        ])
    );
    // The column's ranges are a question's too, and an end between two edges moves outwards.
    let shown = |ranges: Value, e: &mut Engine| {
        let by = json!([{ "field": "Orders[Value]", "ranges": ranges }]);
        answer(e, json!({ "metrics": ["orders"], "by": by }))["columns"][0]["field"]["ranges"]
            .clone()
    };
    let own = all["columns"][0]["field"]["ranges"].clone();
    assert_eq!(shown(own.clone(), &mut e), own);
    let between = json!({ "width": 50, "from": -20, "to": 101 });
    assert_eq!(shown(between, &mut e), json!({ "width": 50, "from": -50, "to": 150 }));
    // A width for the ends that somebody gave.
    let ends = json!({ "from": 0, "to": 1000 });
    assert_eq!(shown(ends, &mut e), json!({ "width": 50, "from": 0, "to": 1000 }));
}

#[test]
fn other_groups_stand_beside_ranges() {
    let mut e = engine(json!([5, 15, 6, 35]));
    assert_eq!(
        rows(&mut e, json!({ "metrics": ["orders"], "by": ["Orders[Shop]", by(10)[0]] })),
        json!([
            ["North", range(0, 10), 2],
            ["North", range(10, 20), 0],
            ["North", range(20, 30), 0],
            ["North", range(30, 40), 0],
            ["South", range(0, 10), 0],
            ["South", range(10, 20), 1],
            ["South", range(20, 30), 0],
            ["South", range(30, 40), 1],
        ])
    );
    let monthly = json!({ "metrics": ["orders"], "by": [{ "field": "Calendar[Date]", "each": "month" }, by(100)[0]] });
    let monthly = rows(&mut e, monthly);
    assert_eq!(monthly.as_array().unwrap().len(), 3);
    assert_eq!(monthly[0][1], range(0, 100));
    // A field of a linked table.
    let far = json!({ "metrics": ["orders"], "by": [{ "field": "Shops[Size]", "ranges": 100 }] });
    assert_eq!(
        rows(&mut e, far),
        json!([[range(0, 100), 2], [range(100, 200), 0], [range(200, 300), 2]])
    );
}

#[test]
fn what_has_no_ranges_says_so() {
    let mut e = engine(json!([5, 15, 1_000_000]));
    let ask = |by: Value| json!({ "metrics": ["orders"], "by": by });
    let one = |field: &str| json!([{ "field": field, "ranges": 5 }]);
    assert_eq!(refused(&mut e, ask(one("Orders[Shop]"))), Code::WrongType);
    assert_eq!(refused(&mut e, ask(one("Orders[Placed]"))), Code::WrongType);
    assert_eq!(refused(&mut e, ask(one("Calendar[Year]"))), Code::WrongType);
    for width in [json!(0), json!(-5), json!(1), json!(100), json!(1e-300), json!(1e300)] {
        let refused = serde_json::from_value::<Question>(ask(by(width.clone())))
            .map(|question| e.ask(&question).map(|_| ()).map_err(|p| p.code));
        assert!(matches!(refused, Ok(Err(Code::Unsupported))), "{width} {refused:?}");
    }
    let turned = json!({ "width": 5, "from": 10, "to": 5 });
    assert_eq!(refused(&mut e, ask(by(turned))), Code::Unsupported);
    for wrong in
        [json!("wide"), json!({}), json!({ "width": 5, "till": 9 }), json!({ "width": "5" })]
    {
        assert!(serde_json::from_value::<Question>(ask(by(wrong))).is_err());
    }
    for wrong in [json!({}), json!({ "least": 1, "most": 5 }), json!({ "least": null, "below": 5 })]
    {
        let filter = json!({ "field": "Orders[Value]", "is": [wrong] });
        let question = json!({ "metrics": ["orders"], "where": [filter] });
        assert_eq!(refused(&mut e, question), Code::WrongType);
    }
    let top = json!({ "metrics": ["orders"], "by": by(100_000),
        "top": { "field": "Orders[Value]", "count": 2, "by": "orders" } });
    assert_eq!(refused(&mut e, top), Code::Unsupported);
}
