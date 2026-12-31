//! The lines arrows take, as the page's `route.ts` finds them. An elbow runs along the axes, around the
//! two items and what is in its way.

use std::collections::{BTreeMap, HashMap};

use design_model::{Board, End, Item, ItemKind, ItemSide, Rect, Route, Shape};

use crate::label::{Spot, is_over, place_words};
use crate::shapes::{SIDES, away, leaves, outline, touch};

/// Across and down, in CSS pixels.
pub type Point = (f64, f64);

/// How far a line runs straight out before it turns, and how clear it stays of other items.
const STUB: f64 = 24.0;
const CLEAR: f64 = 16.0;
/// A turn counts as this much more way, so a line with fewer of them wins.
const TURN: f64 = 60.0;
/// The most items a line is led around. With more than these in its way it goes over the rest.
const MOST: usize = 14;
/// How many straight pieces a curve is drawn with.
const STEPS: usize = 24;
/// A line with more points than this is a curve, which nothing can run along.
pub(crate) const FEW: usize = 12;

/// A straight piece of another line, which this one had better not run along.
pub(crate) type Run = (Point, Point);

/// The axes, to read one of the two numbers of a point.
fn on(axis: usize, p: Point) -> f64 {
    if axis == 0 { p.0 } else { p.1 }
}

/// How much more it costs to run against another line than along with it: where one ends and the next
/// begins, the two would look like one.
const AGAINST: f64 = 4.0;

/// How much of the way from `a` to `b` lies along other lines. What runs against one counts `against`
/// times.
fn shares(a: Point, b: Point, busy: &[Run], against: f64) -> f64 {
    let mut out = 0.0;
    let upright = (a.0 - b.0).abs() < 0.05;
    for &(c, d) in busy {
        if upright != ((c.0 - d.0).abs() < 0.05) {
            continue;
        }
        let (across, along) = if upright { (0, 1) } else { (1, 0) };
        if (on(across, a) - on(across, c)).abs() > 6.0 {
            continue;
        }
        let ends = |p, q| (on(along, p).min(on(along, q)), on(along, p).max(on(along, q)));
        let same = (on(along, b) > on(along, a)) == (on(along, d) > on(along, c));
        let ((a, b), (c, d)) = (ends(a, b), ends(c, d));
        let both = b.min(d) - a.max(c);
        if both > 1.0 {
            out += both * if same { 1.0 } else { against };
        }
    }
    out
}

/// How much it costs to go over another line.
const CROSSING: f64 = TURN;

/// How many other lines are crossed on the way from `a` to `b`, where the last place counts and the first does not.
fn crossings(a: Point, b: Point, busy: &[Run]) -> f64 {
    let (across, along) = if (a.0 - b.0).abs() < 0.05 { (0, 1) } else { (1, 0) };
    let (from, to, own) = (on(along, a), on(along, b), on(across, a));
    let crossed = |&&(c, d): &&Run| {
        let at = on(along, c);
        (at - on(along, d)).abs() <= 0.05
            && own > on(across, c).min(on(across, d))
            && own < on(across, c).max(on(across, d))
            && if to > from { from < at && at <= to } else { to <= at && at < from }
    };
    busy.iter().filter(crossed).count() as f64
}

/// How much it costs to go through the words on another line, which would then seem to be on both.
const OVER: f64 = 10.0 * TURN;

/// What it costs an end that its piece from `a` to `b` is on other lines, `usual` when they run the
/// same way.
fn at_end(a: Point, b: Point, busy: &[Run], usual: f64, port: &Port) -> f64 {
    let shared = shares(a, b, busy, 1.0);
    if shared == 0.0 {
        0.0
    } else if shares(a, b, busy, AGAINST) > shared {
        // Against each other they look like one arrow with two heads, so another corner of a decision is worth
        // a longer way.
        (AGAINST * TURN).max(2.0 * port.shared)
    } else {
        usual
    }
}

/// Where one end of a line may start: at a place, or on some sides of an item.
struct Port {
    at: Point,
    /// Which way it goes from there. A free end goes any way.
    way: Option<Point>,
    /// For a free end of a line that goes mostly one way: whether its piece there should be level.
    level: Option<bool>,
    /// What it costs to start here when another line does.
    shared: f64,
}

struct Placed<'a> {
    item: Option<&'a Item>,
    area: Rect,
    end: &'a End,
}

impl Placed<'_> {
    /// The way out of the side that the end names.
    fn way(&self) -> Option<Point> {
        self.end.side.as_ref().and_then(away)
    }

    /// The same, or only `stem`, the side by which the lines to several children leave.
    fn ports(&self, other: &Rect, stem: Option<&ItemSide>) -> Vec<Port> {
        let Some(item) = self.item else {
            let at = (self.area.x, self.area.y);
            let level = main_of(&self.area, other);
            return vec![Port { at, way: None, level, shared: TURN }];
        };
        // The answers of a decision leave by corners of their own, where there are any left.
        let decision = is_decision(item);
        let shared = if decision { 5.0 * TURN } else { TURN };
        let ways = match stem.and_then(away).or_else(|| self.way()) {
            Some(way) => vec![way],
            None => SIDES.iter().filter_map(away).collect(),
        };
        let port =
            |way| Port { at: touch(item, way, &self.area), way: Some(way), level: None, shared };
        ways.into_iter().map(port).collect()
    }
}

/// The item an end is on, or its own place. Nothing when the item is gone.
fn placed<'a>(board: &'a Board, end: Option<&'a End>) -> Option<Placed<'a>> {
    let end = end?;
    let Some(on) = &end.item else {
        let area = Rect::new(end.x?, end.y?, 0.0, 0.0);
        return Some(Placed { item: None, area, end });
    };
    let item = board.items.get(on)?;
    Some(Placed { item: Some(item), area: area(item)?, end })
}

/// Where an item is. One written by hand may have no place, and is at the corner of the board then.
pub(crate) fn area(item: &Item) -> Option<Rect> {
    if item.is_arrow() {
        return None;
    }
    let (w, h) = item.kind.size();
    let of = |given: Option<f64>, usual| given.unwrap_or(usual);
    Some(Rect::new(of(item.x, 0.0), of(item.y, 0.0), of(item.width, w), of(item.height, h)))
}

/// The box a straight piece of a line takes up, thick enough to meet what it runs along.
fn piece(a: Point, b: Point) -> Rect {
    Rect::new(
        a.0.min(b.0) - 0.01,
        a.1.min(b.1) - 0.01,
        (a.0 - b.0).abs() + 0.02,
        (a.1 - b.1).abs() + 0.02,
    )
}

/// A length in hundredths, which is how finely the grid tells places apart.
fn cents(n: f64) -> i64 {
    (n * 100.0 + 0.5).floor() as i64
}

/// The places on one axis, in order and each once.
fn uniq(all: impl Iterator<Item = f64>) -> Vec<i64> {
    let mut all: Vec<i64> = all.map(cents).collect();
    all.sort_unstable();
    all.dedup();
    all
}

/// What is still to be looked at, the cheapest first, in the same order as on the page.
#[derive(Default)]
struct Queue(Vec<(f64, usize)>);

impl Queue {
    fn push(&mut self, cost: f64, at: usize) {
        let heap = &mut self.0;
        heap.push((cost, at));
        let mut i = heap.len() - 1;
        while i > 0 {
            let up = (i - 1) / 2;
            if heap[up].0 <= heap[i].0 {
                break;
            }
            heap.swap(up, i);
            i = up;
        }
    }

    fn pop(&mut self) -> Option<(f64, usize)> {
        let heap = &mut self.0;
        if heap.is_empty() {
            return None;
        }
        let top = heap.swap_remove(0);
        let mut i = 0;
        loop {
            let mut least = i;
            for down in [2 * i + 1, 2 * i + 2] {
                if down < heap.len() && heap[down].0 < heap[least].0 {
                    least = down;
                }
            }
            if least == i {
                return Some(top);
            }
            heap.swap(least, i);
            i = least;
        }
    }
}

/// Halfway between the two, which is where most lines turn.
fn half(axis: usize, starts: &[Point], ends: &[Point]) -> Option<f64> {
    let least = |of: &[Point]| of.iter().map(|p| on(axis, *p)).fold(f64::INFINITY, f64::min);
    let most = |of: &[Point]| of.iter().map(|p| on(axis, *p)).fold(f64::NEG_INFINITY, f64::max);
    let (from, to) = if most(starts) < least(ends) {
        (most(starts), least(ends))
    } else {
        (most(ends), least(starts))
    };
    (from < to).then(|| ((from + to) * 50.0 + 0.5).floor() / 100.0)
}

/// How much room there is between two across and down.
fn apart(a: &Rect, b: &Rect) -> Point {
    let x = (a.x - (b.x + b.width)).max(b.x - (a.x + a.width)).max(0.0);
    let y = (a.y - (b.y + b.height)).max(b.y - (a.y + a.height)).max(0.0);
    (x, y)
}

/// Whether a line between two goes mostly level, when it goes far more one way than the other.
fn main_of(a: &Rect, b: &Rect) -> Option<bool> {
    let (x, y) = apart(a, b);
    if x > 2.0 * y {
        Some(true)
    } else if y > 2.0 * x {
        Some(false)
    } else {
        None
    }
}

/// What it costs a free end that its piece runs along x (0) or y (1): more than the two turns with which it runs
/// the way that the line goes, so that its head points there.
fn astray(port: &Port, along: usize) -> f64 {
    if port.level.is_some_and(|level| level != (along == 0)) { 2.0 * TURN } else { 0.0 }
}

/// The shortest line along the axes with the fewest turns, on a grid through all that matters.
fn find(
    from: &[Port],
    to: &[Port],
    blocks: &[Rect],
    busy: &[Run],
    words: &[Rect],
    stem: Option<&ItemSide>,
) -> Option<Vec<Point>> {
    let out = |p: &Port| match p.way {
        Some(way) => (p.at.0 + way.0 * STUB, p.at.1 + way.1 * STUB),
        None => p.at,
    };
    let starts: Vec<Point> = from.iter().map(out).collect();
    let ends: Vec<Point> = to.iter().map(out).collect();
    let walls: Vec<Rect> = blocks.iter().map(|b| b.grown(CLEAR - 1.0)).collect();
    // Beside the words on another line there is a way too.
    let beside = words.iter().map(|b| b.grown(6.0));
    let edges: Vec<Rect> = blocks.iter().map(|b| b.grown(CLEAR)).chain(beside).collect();
    // The lines to several children turn off their stem right after they leave.
    let halves = match stem {
        Some(ItemSide::Left | ItemSide::Right) => [Some(cents(starts[0].0) as f64 / 100.0), None],
        Some(_) => [None, Some(cents(starts[0].1) as f64 / 100.0)],
        None => [half(0, &starts, &ends), half(1, &starts, &ends)],
    };
    let some = || starts.iter().chain(&ends);
    let xs = edges.iter().flat_map(|e| [e.x, e.right()]).chain(halves[0]);
    let xs = uniq(some().map(|p| p.0).chain(xs));
    let ys = edges.iter().flat_map(|e| [e.y, e.bottom()]).chain(halves[1]);
    let ys = uniq(some().map(|p| p.1).chain(ys));
    let (cols, rows) = (xs.len(), ys.len());
    // Every place that is looked for is on the grid.
    let spot = |p: Point| {
        let col = xs.binary_search(&cents(p.0)).unwrap_or_default();
        ys.binary_search(&cents(p.1)).unwrap_or_default() * cols + col
    };
    let place = |here: usize| (xs[here % cols] as f64 / 100.0, ys[here / cols] as f64 / 100.0);

    // A place on the grid, and whether the line came to it along x (0) or y (1).
    let mut cost = vec![f64::INFINITY; cols * rows * 2];
    let mut came: Vec<Option<usize>> = vec![None; cols * rows * 2];
    let mut goal: HashMap<usize, (f64, usize)> = HashMap::new();
    for (port, p) in ends.iter().enumerate() {
        for along in [0, 1] {
            let turns = to[port].way.is_some_and(|way| (way.0 != 0.0) != (along == 0));
            let extra = if turns { TURN } else { 0.0 }
                + astray(&to[port], along)
                + at_end(*p, to[port].at, busy, TURN, &to[port]);
            let one = goal.entry(spot(*p) * 2 + along).or_insert((extra, port));
            if extra < one.0 {
                *one = (extra, port);
            }
        }
    }
    let mut queue = Queue::default();
    let mut start_of: HashMap<usize, usize> = HashMap::new();
    for (port, p) in starts.iter().enumerate() {
        let ways: &[usize] = match from[port].way {
            Some(way) if way.0 != 0.0 => &[0],
            Some(_) => &[1],
            None => &[0, 1],
        };
        for along in ways {
            let at = spot(*p) * 2 + along;
            let c = astray(&from[port], *along)
                + at_end(from[port].at, *p, busy, from[port].shared, &from[port]);
            if cost[at] <= c {
                continue;
            }
            cost[at] = c;
            start_of.insert(at, port);
            queue.push(c, at);
        }
    }

    let mut best = f64::INFINITY;
    let mut last = None;
    while let Some((c, at)) = queue.pop() {
        if c >= best {
            break;
        }
        if c > cost[at] {
            continue;
        }
        if let Some((extra, _)) = goal.get(&at)
            && c + extra < best
        {
            (best, last) = (c + extra, Some(at));
        }
        let here = at / 2;
        let (i, j) = (here % cols, here / cols);
        let p = place(here);
        let middle = halves[0] == Some(p.0) || halves[1] == Some(p.1);
        let turn = if middle { TURN - 1.0 } else { TURN };
        let next = [
            (i + 1 < cols).then(|| (here + 1, 0)),
            (i > 0).then(|| (here - 1, 0)),
            (j + 1 < rows).then(|| (here + cols, 1)),
            (j > 0).then(|| (here - cols, 1)),
        ];
        for (there, along) in next.into_iter().flatten() {
            let q = place(there);
            let next = there * 2 + along;
            let way = (q.0 - p.0).abs() + (q.1 - p.1).abs();
            let step = c + way + if along == at % 2 { 0.0 } else { turn };
            if step >= cost[next] {
                continue;
            }
            let shared = shares(p, q, busy, AGAINST);
            let full = if shared > 0.0 { step + shared + TURN / 2.0 } else { step };
            let run = piece(p, q);
            let over = if words.iter().any(|w| w.meets(&run)) { OVER } else { 0.0 };
            let full = full + (CROSSING * crossings(p, q, busy) + over);
            if full >= cost[next] || walls.iter().any(|w| w.meets(&run)) {
                continue;
            }
            cost[next] = full;
            came[next] = Some(at);
            queue.push(full, next);
        }
    }
    let mut at = last?;
    let mut path = vec![to[goal[&at].1].at];
    loop {
        path.push(place(at / 2));
        match came[at] {
            Some(before) => at = before,
            None => break,
        }
    }
    path.push(from[start_of[&at]].at);
    path.reverse();
    Some(straightened(&path))
}

/// Without the points that lie on the way between their neighbours.
fn straightened(path: &[Point]) -> Vec<Point> {
    let near = |a: f64, b: f64| (a - b).abs() < 0.05;
    let mut out: Vec<Point> = Vec::new();
    for &p in path {
        if let Some(&b) = out.last() {
            if near(b.0, p.0) && near(b.1, p.1) {
                continue;
            }
            let on_the_way =
                |a: Point| (near(a.0, b.0) && near(b.0, p.0)) || (near(a.1, b.1) && near(b.1, p.1));
            if out.len() > 1 && on_the_way(out[out.len() - 2]) {
                out.pop();
            }
        }
        out.push(p);
    }
    out
}

/// The way out of the side of `a` that faces `b` most.
fn facing(a: &Rect, b: &Rect) -> Point {
    let (m, n) = (a.center(), b.center());
    let d = (n.0 - m.0, n.1 - m.1);
    let (apart, below) =
        (d.0.abs() - (a.width + b.width) / 2.0, d.1.abs() - (a.height + b.height) / 2.0);
    let sign = |n: f64| if n >= 0.0 { 1.0 } else { -1.0 };
    if apart >= below { (sign(d.0), 0.0) } else { (0.0, sign(d.1)) }
}

/// How far the handles of a curve go aside where its ends face each other.
const BOW: f64 = 48.0;

fn curve(from: &Placed, to: &Placed) -> Vec<Point> {
    let side = |a: &Placed, b: &Placed| a.way().unwrap_or_else(|| facing(&a.area, &b.area));
    let at = |p: &Placed, way| match p.item {
        Some(item) => touch(item, way, &p.area),
        None => p.area.center(),
    };
    let (s, t) = (side(from, to), side(to, from));
    let (a, d) = (at(from, s), at(to, t));
    let pull = ((d.0 - a.0).hypot(d.1 - a.1) / 2.5).max(40.0);
    let handle = |p: Point, way: Point| (p.0 + way.0 * pull, p.1 + way.1 * pull);
    // Between ends that face each other it would be a straight line. It goes to the left of its way
    // instead, so that one back lies on the other side.
    let face = s.0 == -t.0 && s.1 == -t.1;
    let off = if s.0 == 0.0 { d.0 - a.0 } else { d.1 - a.1 }.abs();
    let bow = if face { (BOW - off).max(0.0) } else { 0.0 };
    let aside = |p: Point| (p.0 + s.1 * bow, p.1 - s.0 * bow);
    let (b, c) = (aside(handle(a, s)), aside(handle(d, t)));
    let mix = |i: usize, axis: usize| {
        let u = i as f64 / STEPS as f64;
        let v = 1.0 - u;
        let [a, b, c, d] = [a, b, c, d].map(|p| on(axis, p));
        v * v * v * a + 3.0 * v * v * u * b + 3.0 * v * u * u * c + u * u * u * d
    };
    (0..=STEPS).map(|i| (mix(i, 0), mix(i, 1))).collect()
}

/// Between two that overlap: from an edge of one to the same edge of the other, where the way between
/// is shortest but can still be seen.
fn between(a: &Item, s: &Rect, b: &Item, t: &Rect) -> Option<Vec<Point>> {
    let (x, y) = (s.x.max(t.x), s.y.max(t.y));
    let both = Rect::new(x, y, s.right().min(t.right()) - x, s.bottom().min(t.bottom()) - y);
    let p = both.center();
    let mut ways: Vec<(f64, [Point; 2])> = SIDES
        .iter()
        .filter_map(away)
        .map(|way| {
            let to = (p.0 + way.0, p.1 + way.1);
            let ends = [leaves(&outline(a, s), p, to), leaves(&outline(b, t), p, to)];
            ((ends[0].0 - ends[1].0).hypot(ends[0].1 - ends[1].1), ends)
        })
        .collect();
    ways.sort_by(|v, w| v.0.total_cmp(&w.0));
    let (long, ends) = ways.iter().find(|way| way.0 >= STUB).or(ways.last())?;
    (*long > 0.0).then(|| ends.to_vec())
}

/// What an arrow goes around: everything but sections, arrows, strokes and stickers.
fn in_way(item: &Item) -> bool {
    use ItemKind::{Arrow, Section, Sticker, Stroke};
    !matches!(item.kind, Section | Arrow | Stroke | Sticker)
}

/// The largest step to one side that looks like a mistake, between two that are nearly in line.
const JOG: f64 = 8.0;
/// The same for a line with a free end, which a hand put there and nothing else shows the place of.
const HAND: f64 = 24.0;

/// Whether a line can end this far from the middle of a side, clear of the corners.
fn is_wide(at: &Placed, level: bool, step: f64) -> bool {
    let long = if level { at.area.height } else { at.area.width };
    long >= 2.0 * step.abs() + 32.0
        && at.item.is_some_and(|item| {
            item.kind != ItemKind::Shape
                || matches!(item.shape, None | Some(Shape::Rectangle | Shape::Rounded))
        })
}

/// A line that would step aside a little on its way goes straight, from the middle of the side that comes to a point.
fn unbent(path: &[Point], from: &Placed, to: &Placed) -> Vec<Point> {
    let &[a, b, c, d] = path else { return path.to_vec() };
    let level = (a.1 - b.1).abs() < 0.05;
    let split = |p: Point| if level { p } else { (p.1, p.0) };
    let ((a_on, a_aside), (d_on, d_aside)) = (split(a), split(d));
    let c_on = split(c).0;
    // One that turns back is something else.
    let step = (d_aside - a_aside).abs();
    let most = if from.item.is_some() && to.item.is_some() { JOG } else { HAND };
    if step > most || (c_on > a_on) != (d_on > c_on) {
        return path.to_vec();
    }
    let flat = |p: &Placed| is_wide(p, level, d_aside - a_aside);
    if flat(to) {
        vec![a, split((d_on, a_aside))]
    } else if flat(from) {
        vec![split((a_on, d_aside)), d]
    } else if step > 2.0 * JOG {
        path.to_vec()
    } else {
        // Between two free ends, or from a shape that comes to a point, it leans.
        vec![a, d]
    }
}

/// The least of a line that is left before its first turn and after its last one when a step is taken out.
const LEFT: f64 = 16.0;

/// Take out the little steps between two pieces that run the same way, where `is_free` finds nothing there.
fn evened(
    mut path: Vec<Point>,
    ends: [&Placed; 2],
    is_free: impl Fn(Point, Point) -> bool,
) -> Vec<Point> {
    let mut i = 1;
    // One with a single step is for `unbent`.
    while path.len() > 4 && i + 2 < path.len() {
        let (a, b, c, d) = (path[i - 1], path[i], path[i + 1], path[i + 2]);
        let level = (a.1 - b.1).abs() < 0.05;
        let (along, aside) = if level { (0, 1) } else { (1, 0) };
        let step = on(aside, c) - on(aside, b);
        let same = (on(along, b) > on(along, a)) == (on(along, d) > on(along, c));
        i += 1;
        if step.abs() > JOG || !same {
            continue;
        }
        // The piece before it goes as far as the one after it, or the other way round.
        let stays = |end: Option<&Point>, to: f64, was: f64, at: &Placed| {
            end.map_or(is_wide(at, level, step), |end| {
                let end = on(aside, *end);
                (to - end).abs() >= LEFT && (to > end) == (was > end)
            })
        };
        let first = i.checked_sub(3).and_then(|at| path.get(at));
        let ways = [
            (stays(first, on(aside, c), on(aside, a), ends[0]), on(aside, c)),
            (stays(path.get(i + 2), on(aside, b), on(aside, d), ends[1]), on(aside, b)),
        ];
        let put = |p: Point, to: f64| if level { (p.0, to) } else { (to, p.1) };
        let found = ways
            .into_iter()
            .filter(|(stays, _)| *stays)
            .map(|(_, to)| (put(a, to), put(d, to)))
            .find(|(from, to)| is_free(*from, *to));
        if let Some((from, to)) = found {
            path.splice(i - 2..i + 2, [from, to]);
            i = 1;
        }
    }
    path
}

/// The other side of an item.
fn opposite(side: &ItemSide) -> ItemSide {
    match side {
        ItemSide::Right => ItemSide::Left,
        ItemSide::Left => ItemSide::Right,
        ItemSide::Top => ItemSide::Bottom,
        _ => ItemSide::Top,
    }
}

/// The least room between a parent and its children in which their lines have a common stem.
const STEM: f64 = 2.0 * STUB;

/// How far `b` is beyond this side of `a`.
fn beyond(a: &Rect, b: &Rect, side: &ItemSide) -> f64 {
    match side {
        ItemSide::Right => b.x - a.right(),
        ItemSide::Left => a.x - b.right(),
        ItemSide::Bottom => b.y - a.bottom(),
        _ => a.y - b.bottom(),
    }
}

/// The side by which an arrow leaves a parent, when `own` is one of several children: the one that most of
/// them lie beyond, and then the one that they are nearest to. All of those leave there and arrive on the side
/// across from it, so that equal children look equal.
fn stem_of(parent: &Rect, own: &Rect, children: &[Rect]) -> Option<ItemSide> {
    let mut best: Option<(ItemSide, usize, f64)> = None;
    for side in SIDES {
        if beyond(parent, own, &side) < STEM {
            continue;
        }
        let gaps = children.iter().map(|b| beyond(parent, b, &side)).filter(|gap| *gap >= STEM);
        let (many, near) = gaps.fold((0, f64::INFINITY), |(n, near), gap| (n + 1, near.min(gap)));
        let is_better =
            best.as_ref().is_none_or(|(_, n, far)| many > *n || (many == *n && near < *far));
        if many > 1 && is_better {
            best = Some((side, many, near));
        }
    }
    best.map(|(side, ..)| side)
}

/// The side by which an arrow leaves the parent of several children, with the lines to those.
fn stem<'a>(
    board: &'a Board,
    arrow: &'a Item,
    linked: &HashMap<&str, Vec<&'a Item>>,
) -> Option<ItemSide> {
    let parent = arrow.from.as_ref()?.item.as_deref()?;
    let at = board.items.get(parent)?;
    // The answers of a decision have corners of their own.
    if is_decision(at) {
        return None;
    }
    let child = |one: &Item| {
        let (from, to) = (one.from.as_ref()?, one.to.as_ref()?);
        let on = to.item.as_deref()?;
        let is_plain = from.side.is_none() && to.side.is_none();
        let is_elbow = !matches!(one.route, Route::Curved | Route::Straight);
        if from.item.as_deref() != Some(parent) || on == parent || !is_plain || !is_elbow {
            return None;
        }
        let into =
            |other: &&&Item| other.to.as_ref().is_some_and(|end| end.item.as_deref() == Some(on));
        let into = linked.get(on).into_iter().flatten().filter(into).count();
        (into == 1).then(|| area(board.items.get(on)?)).flatten()
    };
    let own = child(arrow)?;
    let children: Vec<Rect> =
        linked.get(parent).into_iter().flatten().filter_map(|one| child(one)).collect();
    if children.len() < 2 { None } else { stem_of(&area(at)?, &own, &children) }
}

/// The line of one arrow. `stem` is what `stem_of` gives. None when what it links is not there, or when it goes nowhere.
fn route(
    board: &Board,
    arrow: &Item,
    things: &[(&str, Rect)],
    busy: &[Run],
    words: &[Rect],
    stem: Option<&ItemSide>,
) -> Option<Vec<Point>> {
    let (from, to) = (placed(board, arrow.from.as_ref())?, placed(board, arrow.to.as_ref())?);
    if arrow.route == Route::Curved {
        return Some(curve(&from, &to));
    }
    let (m, n) = (from.area.center(), to.area.center());
    // Straight from the edge of one to the edge of the other.
    let direct = || {
        let edge = |p: &Placed, at: Point, other: Point| match (p.item, p.way()) {
            (None, _) => at,
            (Some(item), Some(way)) => touch(item, way, &p.area),
            (Some(item), None) => leaves(&outline(item, &p.area), at, other),
        };
        let (a, b) = (edge(&from, m, n), edge(&to, n, m));
        (a != b).then(|| vec![a, b])
    };
    // An item inside the other, or on it, has no way round: a straight line says enough.
    let over = match (from.item, to.item) {
        (Some(a), Some(b)) if from.area.meets(&to.area) => Some((a, b)),
        _ => None,
    };
    if let Some((a, b)) = over
        && from.way().is_none()
        && to.way().is_none()
    {
        return between(a, &from.area, b, &to.area);
    }
    if arrow.route == Route::Straight || over.is_some() {
        return direct();
    }
    let ids: Vec<&str> = arrow.bound().map(String::as_str).collect();
    let mut blocks: Vec<Rect> =
        [&from, &to].iter().filter(|p| p.item.is_some()).map(|p| p.area).collect();
    let mut known: Vec<&str> = Vec::new();
    let (starts, ends) =
        (from.ports(&to.area, stem), to.ports(&from.area, stem.map(opposite).as_ref()));
    // Too close together for a line with turns.
    let Some(mut path) = find(&starts, &ends, &blocks, busy, words, stem) else { return direct() };
    // Led around what the last try ran into, until it runs into nothing new.
    for _ in 0..6 {
        let mut more: Vec<(&str, Rect)> = Vec::new();
        for run in path.windows(2).map(|two| piece(two[0], two[1])) {
            let hit = things.iter().filter(|(id, area)| {
                !ids.contains(id)
                    && !known.contains(id)
                    && !more.iter().any(|(there, _)| there == id)
                    && area.meets(&run)
            });
            let hit: Vec<(&str, Rect)> = hit.copied().collect();
            more.extend(hit);
        }
        if more.is_empty() || blocks.len() >= MOST {
            break;
        }
        more.truncate(MOST - blocks.len());
        for (id, area) in more {
            known.push(id);
            blocks.push(area);
        }
        // Boxed in: the line that goes over something is better than none.
        let Some(next) = find(&starts, &ends, &blocks, busy, words, stem) else { break };
        path = next;
    }
    // From a place to that same place there is nothing to draw.
    if path.len() < 2 {
        return None;
    }
    let is_free = |a: Point, b: Point| {
        let run = piece(a, b);
        !words.iter().any(|w| w.meets(&run))
            && !things.iter().any(|(id, area)| !ids.contains(id) && area.meets(&run))
    };
    let path =
        evened(path, [&from, &to], |a, b| is_free(a, b) && shares(a, b, busy, AGAINST) == 0.0);
    let straight = unbent(&path, &from, &to);
    // Nor on another line, more than it is already.
    let shared = |path: &[Point]| -> f64 {
        path.windows(2).map(|two| shares(two[0], two[1], busy, AGAINST)).sum()
    };
    let hits = straight.len() < path.len()
        && (!is_free(straight[0], straight[1]) || shared(&straight) > shared(&path));
    Some(if hits { path } else { straight })
}

/// The items of a board from the back to the front: sections, larger ones first, then arrows, then the
/// rest by `z` and `id`.
pub(crate) fn in_order(board: &Board) -> Vec<&Item> {
    let layer = |item: &Item| match item.kind {
        ItemKind::Section => 0,
        ItemKind::Arrow => 1,
        _ => 2,
    };
    let size = |item: &Item| match area(item) {
        Some(area) if item.is_section() => area.width * area.height,
        _ => 0.0,
    };
    let mut all: Vec<&Item> = board.items.values().collect();
    // The items come by id, and what is alike stays in that order.
    all.sort_by(|a, b| {
        let z = a.z.unwrap_or(0.0).total_cmp(&b.z.unwrap_or(0.0));
        layer(a).cmp(&layer(b)).then(size(b).total_cmp(&size(a))).then(z)
    });
    all
}

fn is_decision(item: &Item) -> bool {
    item.kind == ItemKind::Shape && item.shape == Some(Shape::Diamond)
}

/// After all that are led from a decision.
const LATER: f64 = 1e9;

/// Whether an arrow goes on as people read: down to what lies lower, and else to the right. What is far more to one
/// side than it is lower lies beside it.
fn goes_on(board: &Board, arrow: &Item) -> bool {
    let ends = placed(board, arrow.from.as_ref()).zip(placed(board, arrow.to.as_ref()));
    ends.is_none_or(|(from, to)| {
        let (x, y) = apart(&from.area, &to.area);
        let (m, n) = (from.area.center(), to.area.center());
        if y > 0.0 && 2.0 * y >= x { n.1 >= m.1 } else { n.0 >= m.0 }
    })
}

/// How many of the arrows between the same two items were there before this one: the lower ones, and where neither
/// is, those that go on and do not lead back.
fn twins(board: &Board, arrow: &Item, linked: &HashMap<&str, Vec<&Item>>) -> usize {
    let rank = |one: &Item| (one.z.unwrap_or(0.0), !goes_on(board, one));
    let own = rank(arrow);
    let is_first = |one: &&&Item| {
        let (z, leads_back) = rank(one);
        let order =
            z.total_cmp(&own.0).then(leads_back.cmp(&own.1)).then_with(|| one.id.cmp(&arrow.id));
        arrow.is_twin(one) && order.is_lt()
    };
    let on = arrow.from.as_ref().and_then(|end| linked.get(end.item.as_deref()?));
    on.into_iter().flatten().filter(is_first).count()
}

/// How far apart the two ends of an arrow are, and more for one that is not an answer of a decision, or that has
/// a twin before it.
fn long(board: &Board, arrow: &Item, is_back: bool) -> f64 {
    let (Some(from), Some(to)) =
        (placed(board, arrow.from.as_ref()), placed(board, arrow.to.as_ref()))
    else {
        return 0.0;
    };
    let (a, b) = (from.area, to.area);
    let (x, y) = apart(&a, &b);
    let answers = from.item.is_some_and(is_decision) && !is_back;
    x + y + if answers { 0.0 } else { LATER }
}

/// The most lines between other items that one keeps off.
const OTHERS: usize = 24;
/// An item this near a line may change the way it takes.
const NEAR: f64 = 48.0;

/// Around both ends of an arrow, with room for the ways between them.
fn reach(board: &Board, arrow: &Item) -> Option<Rect> {
    let (from, to) = (placed(board, arrow.from.as_ref())?, placed(board, arrow.to.as_ref())?);
    Rect::around([from.area, to.area]).map(|all| all.grown(NEAR))
}

/// The line of an arrow, and where its words go when it has any.
#[derive(Clone, Debug)]
pub struct Line {
    pub path: Vec<Point>,
    pub words: Option<Spot>,
}

/// An arrow with where its line can be, and that line once it is found.
struct Found<'a> {
    arrow: &'a Item,
    reach: Option<Rect>,
    line: Option<Line>,
}

fn runs(line: &Line) -> impl Iterator<Item = Run> + '_ {
    // A curve is many short pieces that nothing can run along.
    let path = if line.path.len() < FEW { &line.path[..] } else { &[] };
    path.windows(2).map(|two| (two[0], two[1]))
}

/// Whether a line goes straight from one item to the next and is too short for its words, which hide some of what
/// the items say. The sides that it was drawn between face each other then, and give way.
fn is_short(board: &Board, arrow: &Item, line: &Line) -> bool {
    let (Some(from), Some(to), Some(spot), [a, b]) =
        (&arrow.from, &arrow.to, line.words, &line.path[..])
    else {
        return false;
    };
    if matches!(arrow.route, Route::Curved | Route::Straight)
        || from.item.is_none()
        || to.item.is_none()
        || (a.1 - b.1).abs() > (a.0 - b.0).abs()
    {
        return false;
    }
    let (Some(from), Some(to)) = (placed(board, Some(from)), placed(board, Some(to))) else {
        return false;
    };
    !from.area.meets(&to.area) && is_over(&spot.area, [from.area, to.area])
}

/// The lines of all arrows that lead somewhere, by id.
pub fn lines(board: &Board) -> BTreeMap<&str, Line> {
    let things: Vec<(&str, Rect)> = board
        .items
        .values()
        .filter(|item| in_way(item))
        .filter_map(|item| Some((item.id.as_str(), area(item)?)))
        .collect();
    let boxes: Vec<Rect> = things.iter().map(|(_, area)| *area).collect();
    let mut linked: HashMap<&str, Vec<&Item>> = HashMap::new();
    // The answers of a decision come first, which each need a corner, and then those between things that are
    // nearer to each other, since they have the least choice. The page does the same, and so a board has the same lines everywhere.
    for arrow in board.items.values().filter(|item| item.is_arrow()) {
        for id in arrow.bound() {
            linked.entry(id).or_default().push(arrow);
        }
    }
    let ranked = |arrow| {
        let back = twins(board, arrow, &linked);
        (long(board, arrow, back > 0), back, arrow)
    };
    let mut arrows: Vec<(f64, usize, &Item)> =
        board.items.values().filter(|item| item.is_arrow()).map(ranked).collect();
    arrows.sort_by(|(a, m, one), (b, n, other)| {
        a.total_cmp(b).then(m.cmp(n)).then_with(|| one.id.cmp(&other.id))
    });
    let mut found: Vec<Found> = Vec::new();
    for (_, _, arrow) in arrows {
        let reach = reach(board, arrow);
        // It keeps off all lines on the same items, and those of the last ones found that can be near it.
        let mut others = 0;
        let near = |other: &&Found| {
            if other.arrow.bound().any(|id| arrow.bound().any(|own| own == id)) {
                return true;
            }
            let meets = matches!((&reach, &other.reach), (Some(a), Some(b)) if a.meets(b));
            others += usize::from(meets);
            meets && others <= OTHERS
        };
        let before: Vec<&Found> = found.iter().rev().filter(near).collect();
        let stem = stem(board, arrow, &linked);
        let parent = |one: &Item| one.from.as_ref().and_then(|end| end.item.clone());
        let all: Vec<Run> =
            before.iter().filter_map(|one| one.line.as_ref()).flat_map(runs).collect();
        let words: Vec<Rect> =
            before.iter().filter_map(|one| Some(one.line.as_ref()?.words?.area)).collect();
        let branch = stem.and_then(|stem| {
            // Those to other children begin on the same stem.
            let others = before.iter().filter(|one| parent(one.arrow) != parent(arrow));
            let busy: Vec<Run> =
                others.filter_map(|one| one.line.as_ref()).flat_map(runs).collect();
            let path = route(board, arrow, &things, &busy, &words, Some(&stem))?;
            // Nothing where another line is in its way.
            let mut pieces = path.windows(2);
            let is_free = pieces.all(|two| shares(two[0], two[1], &busy, AGAINST) == 0.0);
            is_free.then_some(path)
        });
        let line = |arrow: &Item, path: Vec<Point>| {
            let words = place_words(&arrow.text, &path, &boxes, &all, &words);
            Line { path, words }
        };
        let around = |arrow: &Item| route(board, arrow, &things, &all, &words, None);
        let line = match branch {
            Some(path) => Some(line(arrow, path)),
            None => around(arrow).map(|path| {
                let near = line(arrow, path);
                if !is_short(board, arrow, &near) {
                    return near;
                }
                let long = |line: &Line| {
                    let all = runs(line).map(|(a, b)| (b.0 - a.0).hypot(b.1 - a.1));
                    all.sum::<f64>().round()
                };
                let wrong = |line: &Line| line.words.map_or(usize::MAX, |spot| spot.wrong);
                let mut best: Option<Line> = None;
                // Between two that are beside each other there is no room for the words, but there is below
                // or above.
                for side in [ItemSide::Bottom, ItemSide::Top] {
                    let mut other = arrow.clone();
                    for end in [&mut other.from, &mut other.to].into_iter().flatten() {
                        end.side = Some(side.clone());
                    }
                    let Some(there) = around(&other).map(|path| line(arrow, path)) else {
                        continue;
                    };
                    let is_better = match &best {
                        None => wrong(&there) < wrong(&near),
                        Some(best) => (wrong(&there), long(&there)) < (wrong(best), long(best)),
                    };
                    if is_better {
                        best = Some(there);
                    }
                }
                best.unwrap_or(near)
            }),
        };
        found.push(Found { arrow, reach, line });
    }
    found.into_iter().filter_map(|one| Some((one.arrow.id.as_str(), one.line?))).collect()
}
