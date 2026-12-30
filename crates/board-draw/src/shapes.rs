//! The outlines of what is on a board, as in the page's `shapes.ts`.

use design_model::{Item, ItemKind, ItemSide, Rect, Shape};

use crate::route::Point;

/// The sides of a curve.
const ROUND: usize = 36;

fn shape(item: &Item) -> Option<&Shape> {
    item.shape.as_ref().filter(|_| item.kind == ItemKind::Shape)
}

/// The corners of an item's outline, in order. A curve is many short sides.
pub(crate) fn outline(item: &Item, b: &Rect) -> Vec<Point> {
    let at = |places: &[(f64, f64)]| -> Vec<Point> {
        places.iter().map(|(x, y)| (b.x + x * b.width, b.y + y * b.height)).collect()
    };
    match shape(item) {
        Some(Shape::Ellipse) => (0..ROUND)
            .map(|i| {
                let turn = i as f64 / ROUND as f64 * std::f64::consts::TAU;
                let (x, y) =
                    (b.width / 2.0 * (1.0 + turn.cos()), b.height / 2.0 * (1.0 + turn.sin()));
                (b.x + x, b.y + y)
            })
            .collect(),
        Some(Shape::Diamond) => at(&[(0.5, 0.0), (1.0, 0.5), (0.5, 1.0), (0.0, 0.5)]),
        Some(Shape::Triangle) => at(&[(0.5, 0.0), (1.0, 1.0), (0.0, 1.0)]),
        Some(Shape::Parallelogram) => at(&[(0.2, 0.0), (1.0, 0.0), (0.8, 1.0), (0.0, 1.0)]),
        Some(Shape::Hexagon) => {
            at(&[(0.2, 0.0), (0.8, 0.0), (1.0, 0.5), (0.8, 1.0), (0.2, 1.0), (0.0, 0.5)])
        }
        _ => at(&[(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]),
    }
}

/// The part of an item's box that its words have.
pub(crate) fn room(item: &Item, b: &Rect) -> Rect {
    let inset = if item.kind == ItemKind::Text { 0.0 } else { 16.0 };
    let (across, down) = match shape(item) {
        Some(Shape::Diamond | Shape::Triangle) => (0.5, 0.5),
        Some(Shape::Ellipse) => (0.7, 0.7),
        Some(Shape::Parallelogram | Shape::Hexagon) => (0.75, 1.0),
        Some(Shape::Cylinder) => (1.0, 0.7),
        _ => (1.0, 1.0),
    };
    let (w, h) = (b.width * across, b.height * down);
    // The widest part of a triangle is at its foot.
    let triangle = shape(item) == Some(&Shape::Triangle);
    let low = if triangle { b.height - h } else { (b.height - h) / 2.0 };
    Rect::new(
        b.x + (b.width - w) / 2.0 + inset,
        b.y + low + inset,
        (w - 2.0 * inset).max(0.0),
        (h - 2.0 * inset).max(0.0),
    )
}

/// Whether a place is on an item.
fn is_on(item: &Item, b: &Rect, p: Point) -> bool {
    if !b.has(p) {
        return false;
    }
    let slanted = matches!(
        shape(item),
        Some(
            Shape::Ellipse
                | Shape::Diamond
                | Shape::Triangle
                | Shape::Parallelogram
                | Shape::Hexagon
        )
    );
    if !slanted {
        return true;
    }
    let points = outline(item, b);
    let mut inside = false;
    for (i, a) in points.iter().enumerate() {
        let b = points[(i + 1) % points.len()];
        let across = (a.1 > p.1) != (b.1 > p.1);
        if across && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
            inside = !inside;
        }
    }
    inside
}

/// How a box lies to the items under it.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Lies {
    /// Wholly on one of them.
    On,
    /// On none of them.
    Off,
    /// Partly on one.
    Across,
}

/// Whether a box is wholly on one of the items given, on none of them, or partly on one.
pub(crate) fn lies(b: &Rect, on: &[(&Item, Rect)]) -> Lies {
    let mut found = Lies::Off;
    for (item, r) in on {
        let apart = r.x >= b.right() || b.x >= r.right() || r.y >= b.bottom() || b.y >= r.bottom();
        if apart {
            continue;
        }
        let places = [0.0, 0.25, 0.5, 0.75, 1.0].into_iter().flat_map(|across| {
            [0.0, 0.5, 1.0].map(|down| (b.x + across * b.width, b.y + down * b.height))
        });
        let hits = places.map(|p| is_on(item, r, p)).collect::<Vec<_>>();
        if hits.iter().all(|hit| *hit) {
            return Lies::On;
        }
        // One that is smaller than the box can lie between those places.
        if hits.contains(&true) || b.has(r.center()) {
            found = Lies::Across;
        }
    }
    found
}

/// Where a line from the middle of an outline towards `to` leaves it.
pub(crate) fn leaves(points: &[Point], from: Point, to: Point) -> Point {
    let d = (to.0 - from.0, to.1 - from.1);
    let mut best = f64::INFINITY;
    for (i, a) in points.iter().enumerate() {
        let b = points[(i + 1) % points.len()];
        let side = (b.0 - a.0, b.1 - a.1);
        let cross = d.0 * side.1 - d.1 * side.0;
        if cross.abs() < 1e-9 {
            continue;
        }
        let along = ((a.0 - from.0) * side.1 - (a.1 - from.1) * side.0) / cross;
        let on = ((a.0 - from.0) * d.1 - (a.1 - from.1) * d.0) / cross;
        if along > 0.0 && (-1e-9..=1.0 + 1e-9).contains(&on) {
            best = best.min(along);
        }
    }
    if best.is_finite() { (from.0 + d.0 * best, from.1 + d.1 * best) } else { from }
}

pub(crate) const SIDES: [ItemSide; 4] =
    [ItemSide::Right, ItemSide::Left, ItemSide::Bottom, ItemSide::Top];

/// The way out of a side. None for one that this version does not know.
pub(crate) fn away(side: &ItemSide) -> Option<Point> {
    Some(match side {
        ItemSide::Top => (0.0, -1.0),
        ItemSide::Right => (1.0, 0.0),
        ItemSide::Bottom => (0.0, 1.0),
        ItemSide::Left => (-1.0, 0.0),
        ItemSide::Other(_) => return None,
    })
}

/// Where an arrow on the side of an item that lies `way` touches it: straight out from the middle.
pub(crate) fn touch(item: &Item, way: Point, b: &Rect) -> Point {
    let from = b.center();
    leaves(&outline(item, b), from, (from.0 + way.0, from.1 + way.1))
}
