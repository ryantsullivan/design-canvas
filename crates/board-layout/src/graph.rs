//! Items linked by arrows: flows in layers, and trees.

use std::collections::{BTreeMap, BTreeSet};

use design_model::{Board, Rect};
use graphlay::error::TreeReason;
use graphlay::options::LabelReservation;
use graphlay::{Edge, GraphBuilder, LayoutOptions, Node, NodeId, Size, TreeOptions};

use crate::groups::{in_cells, in_rows};
use crate::room::{Places, Plan};
use crate::text::label_size;
use crate::{GAP, LayoutError, PAD, TITLE, WIDE_GAP, section_around};

/// How much wider than high a screen is.
const SCREEN: f64 = 1.6;

/// How much longer an arrow is than its words. The one to one of several steps turns 24 after it leaves, and 16 of it
/// show before its words and after them.
const LINE_SHOWN: f64 = 56.0;

/// Which way the arrows run.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Direction {
    #[default]
    Right,
    Down,
}

impl From<Direction> for graphlay::Direction {
    fn from(direction: Direction) -> Self {
        match direction {
            Direction::Right => Self::LeftRight,
            Direction::Down => Self::TopBottom,
        }
    }
}

/// Lay items out in layers along the arrows between them. A section among them is laid out from the
/// inside, and grows or shrinks to what it holds. What no arrow joins is in rows, in its section or
/// near the flow.
pub fn flow(board: &mut Board, ids: &[String], direction: Direction) -> Result<(), LayoutError> {
    let plan = Plan::of(board);
    let top = plan.scope(board, ids)?;
    // The items in the order they were given, and those inside a section after it.
    let mut all: Vec<String> = Vec::new();
    let mut left: Vec<String> = top.iter().rev().cloned().collect();
    while let Some(id) = left.pop() {
        if plan.is_section(&id) {
            let inside: BTreeSet<&String> = plan.children(Some(&id)).collect();
            let mut seen = BTreeSet::new();
            let given = ids.iter().filter(|id| inside.contains(id) && seen.insert(*id));
            // The others in the order they are in now, so that steps that go round begin where they do.
            let mut rest: Vec<&String> =
                inside.iter().copied().filter(|id| !ids.contains(id)).collect();
            let at = |id: &String| {
                let at = board.items[id].rect().unwrap_or_default();
                if direction == Direction::Right { (at.x, at.y) } else { (at.y, at.x) }
            };
            rest.sort_by(|a, b| {
                let (a, b) = (at(a), at(b));
                a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1))
            });
            let inside: Vec<String> = given.chain(rest).cloned().collect();
            left.extend(inside.into_iter().rev());
        }
        all.push(id);
    }
    let within = |id: &str, of: &str| plan.around(id).any(|up| up == of);
    let given: BTreeSet<&str> = all.iter().map(String::as_str).collect();
    // An arrow from a section to something in it says nothing about where either goes.
    let arrows: Vec<(&str, &str, &str)> = links(board)
        .filter(|(from, to, _)| from != to && given.contains(from) && given.contains(to))
        .filter(|(from, to, _)| !within(from, to) && !within(to, from))
        .collect();
    let ends: BTreeSet<&str> = arrows.iter().flat_map(|(from, to, _)| [*from, *to]).collect();
    // The sections with something in them that an arrow leads to or from.
    let along: BTreeSet<&str> = ends.iter().flat_map(|id| plan.around(id)).collect();
    let is_loose = |id: &str| !ends.contains(id) && !along.contains(id);
    let mut held: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for id in &all {
        if let Some(section) = plan.section(id) {
            held.entry(section).or_default().push(id.clone());
        }
    }

    let mut graph = GraphBuilder::new();
    let mut nodes: BTreeMap<&str, NodeId> = BTreeMap::new();
    // What is laid out as one, and goes where its node goes.
    let mut blocks: Vec<(NodeId, Places)> = Vec::new();
    let mut add = |parent: Option<NodeId>, (width, height): (f64, f64)| {
        let size = Size::new(width.max(1.0), height.max(1.0));
        graph.add_node(Node { size, parent, ..Node::default() })
    };
    for id in &all {
        let up = plan.section(id).filter(|up| given.contains(up));
        if is_loose(id) || up.is_some_and(|up| !along.contains(up)) {
            continue;
        }
        let parent = up.and_then(|up| nodes.get(up)).copied();
        if along.contains(id.as_str()) {
            // As large as what is in it needs, with the items that no arrow joins together.
            let node = add(parent, (1.0, 1.0));
            nodes.insert(id, node);
            let loose = held[id.as_str()].iter().filter(|id| is_loose(id)).cloned();
            if let Some(rows) = rows(&plan, &held, &loose.collect::<Vec<_>>()) {
                blocks.push((add(Some(node), rows.size), rows.inside));
            }
        } else {
            let block = block(&plan, &held, id);
            let node = add(parent, block.size);
            nodes.insert(id, node);
            blocks.push((node, block.inside));
        }
    }
    let mut out = Places::new();
    if !nodes.is_empty() {
        let back = leading_back(&all, &arrows);
        for (i, (from, to, text)) in arrows.into_iter().enumerate() {
            let label_size = label_size(text).map(|(w, h)| Size::new(w, h));
            let reverse_for_ranking = back.contains(&i);
            let edge = Edge::new(nodes[from], nodes[to]);
            graph.add_edge(Edge { label_size, reverse_for_ranking, ..edge });
        }
        let mut options = LayoutOptions::layered_default();
        options.direction = direction.into();
        options.spacing.layer_gap = WIDE_GAP;
        options.spacing.narrow_layer_gap = WIDE_GAP;
        options.spacing.node_gap = GAP;
        options.spacing.isolated_gap = GAP;
        // Words lie on their arrow, and so much of that shows beside them.
        options.labels.reservation = LabelReservation::Always;
        options.spacing.edge_label_margin = LINE_SHOWN;
        // The room for a title is on every side. As a header of its own it would come out of the gap
        // to the section above.
        options.spacing.compound_padding = PAD + TITLE / 2.0;
        let layout = graphlay::layout(&graph.build(), &options)
            .map_err(|e| LayoutError::Failed(e.to_string()))?;
        out = places(&nodes, &layout);
        for (node, inside) in blocks {
            put_at(&mut out, inside, place(&layout, node));
        }
        // That room is all over the title in the end, so what is in a section begins under it at its
        // left edge, as in any other.
        for (id, rect) in &mut out {
            let depth = plan.around(id).filter(|up| along.contains(up)).count();
            rect.y += depth as f64 * TITLE / 2.0;
        }
        // The innermost first, since those around them are drawn around theirs.
        let mut sections: Vec<&str> =
            along.iter().copied().filter(|id| nodes.contains_key(id)).collect();
        sections.sort_by_key(|id| std::cmp::Reverse(plan.around(id).count()));
        for id in sections {
            let inside = held[id].iter().filter_map(|id| out.get(id)).copied();
            if let Some(inside) = Rect::around(inside) {
                out.insert(id.to_string(), section_around(inside));
            }
        }
    }

    // What no arrow joins goes below the flow, or beside one that is taller than wide, so that all of
    // it together is about as wide as a screen.
    let loose: Vec<String> = top.iter().filter(|id| is_loose(id)).cloned().collect();
    let flow = Rect::around(top.iter().filter_map(|id| out.get(id)).copied());
    let is_tall = flow.is_some_and(|flow| flow.height > flow.width);
    let at = match flow {
        Some(flow) if is_tall => Rect { x: flow.right() + WIDE_GAP, ..flow },
        Some(flow) => Rect { y: flow.bottom() + WIDE_GAP, ..flow },
        None => Rect::default(),
    };
    if loose.iter().any(|id| plan.is_section(id)) {
        let made: Vec<Block> = loose.iter().map(|id| block(&plan, &held, id)).collect();
        let sizes: Vec<(f64, f64)> = made.iter().map(|block| block.size).collect();
        // As many side by side as make all of it, the flow too, most like a screen.
        let off = |corners: &[(f64, f64)]| {
            let rects = corners.iter().zip(&sizes);
            let rects = rects.map(|((x, y), (w, h))| Rect::new(at.x + x, at.y + y, *w, *h));
            let all = Rect::around(rects.chain(flow)).unwrap_or_default();
            (all.width / all.height.max(1.0) / SCREEN).ln().abs()
        };
        let mut limit = 0.0;
        let tries = sizes.iter().map(|(width, _)| {
            limit += width + WIDE_GAP;
            in_rows(&sizes, limit)
        });
        let corners = tries.min_by(|a, b| off(a).total_cmp(&off(b))).unwrap_or_default();
        for ((id, block), (x, y)) in loose.into_iter().zip(made).zip(corners) {
            let rect = Rect::new(at.x + x, at.y + y, block.size.0, block.size.1);
            put_at(&mut out, block.inside, rect);
            out.insert(id, rect);
        }
    } else if let Some(rows) = rows(&plan, &held, &loose) {
        put_at(&mut out, rows.inside, at);
    }
    arrange(board, plan, &top, &out);
    Ok(())
}

/// The arrows that lead back to a step on the way to them, such as from the last one to the start. The way begins
/// at what no arrow leads to, and otherwise at what was given first, so that the steps stay in their order.
fn leading_back(all: &[String], arrows: &[(&str, &str, &str)]) -> BTreeSet<usize> {
    let place: BTreeMap<&str, usize> =
        all.iter().enumerate().map(|(i, id)| (id.as_str(), i)).collect();
    let mut out: Vec<Vec<(usize, usize)>> = vec![Vec::new(); all.len()];
    let mut is_led_to = vec![false; all.len()];
    for (i, (from, to, _)) in arrows.iter().enumerate() {
        out[place[from]].push((place[to], i));
        is_led_to[place[to]] = true;
    }
    for ways in &mut out {
        ways.sort_unstable();
    }
    let (rest, starts): (Vec<usize>, Vec<usize>) = (0..all.len()).partition(|i| is_led_to[*i]);
    let mut back = BTreeSet::new();
    let (mut seen, mut on_the_way) = (vec![false; all.len()], vec![false; all.len()]);
    for start in starts.into_iter().chain(rest) {
        if std::mem::replace(&mut seen[start], true) {
            continue;
        }
        on_the_way[start] = true;
        // Each step of the way with how many of its arrows were followed.
        let mut way = vec![(start, 0)];
        while let Some((at, next)) = way.last_mut() {
            let at = *at;
            let Some(&(to, arrow)) = out[at].get(*next) else {
                on_the_way[at] = false;
                way.pop();
                continue;
            };
            *next += 1;
            if on_the_way[to] {
                back.insert(arrow);
            } else if !std::mem::replace(&mut seen[to], true) {
                on_the_way[to] = true;
                way.push((to, 0));
            }
        }
    }
    back
}

/// Something laid out by itself: how large it is, and where what is in it goes from its corner on.
struct Block {
    size: (f64, f64),
    inside: Places,
}

/// An item, or a section with rows of what it holds.
fn block(plan: &Plan, held: &BTreeMap<&str, Vec<String>>, id: &str) -> Block {
    let ids = held.get(id).filter(|_| plan.is_section(id));
    if let Some(rows) = ids.and_then(|ids| rows(plan, held, ids)) {
        let mut inside = Places::new();
        put_at(&mut inside, rows.inside, Rect::new(PAD, PAD + TITLE, 0.0, 0.0));
        let (width, height) = rows.size;
        return Block { size: (width + 2.0 * PAD, height + 2.0 * PAD + TITLE), inside };
    }
    let rect = plan.rect(id);
    Block { size: (rect.width, rect.height), inside: Places::new() }
}

/// Items in rows, with what is in them.
fn rows(plan: &Plan, held: &BTreeMap<&str, Vec<String>>, ids: &[String]) -> Option<Block> {
    let blocks: Vec<Block> = ids.iter().map(|id| block(plan, held, id)).collect();
    let rects: Vec<Rect> = blocks.iter().map(|b| Rect::new(0.0, 0.0, b.size.0, b.size.1)).collect();
    let cells = in_cells(&rects, None, plan.headed(ids, &rects));
    let all = Rect::around(cells.iter().copied())?;
    let mut inside = Places::new();
    for ((id, block), cell) in ids.iter().zip(blocks).zip(cells) {
        put_at(&mut inside, block.inside, cell);
        inside.insert(id.clone(), cell);
    }
    Some(Block { size: (all.width, all.height), inside })
}

fn put_at(out: &mut Places, inside: Places, at: Rect) {
    let moved = |(id, r): (String, Rect)| (id, Rect { x: r.x + at.x, y: r.y + at.y, ..r });
    out.extend(inside.into_iter().map(moved));
}

/// Lay items out as a tree, each over or before the ones its arrows lead to.
pub fn tree(board: &mut Board, ids: &[String], direction: Direction) -> Result<(), LayoutError> {
    let plan = Plan::of(board);
    let top = plan.contents(board, ids)?;
    let mut graph = GraphBuilder::new();
    let mut nodes: BTreeMap<&str, NodeId> = BTreeMap::new();
    for id in &top {
        let rect = plan.rect(id);
        nodes.insert(id, graph.add_box(Size::new(rect.width.max(1.0), rect.height.max(1.0))));
    }
    let mut seen = BTreeSet::new();
    // Between a parent and its children the longest words on an arrow fit, with some of the line on both sides.
    let mut said: f64 = 0.0;
    for (from, to, text) in links(board) {
        // An arrow to something in a section leads to the section.
        let node = |id: &str| {
            nodes.get(id).or_else(|| plan.around(id).find_map(|up| nodes.get(up))).copied()
        };
        let (a, b) = (node(from), node(to));
        // Two arrows between the same items are one branch.
        if let (Some(a), Some(b)) = (a, b)
            && (a != b || from == to)
            && seen.insert((a, b))
        {
            graph.connect(a, b);
        }
        if let (Some(_), Some(_), Some((width, height))) = (a, b, label_size(text)) {
            said = said.max(if direction == Direction::Right { width } else { height });
        }
    }
    let options = TreeOptions {
        direction: direction.into(),
        sibling_gap: GAP,
        subtree_gap: GAP,
        row_gap: WIDE_GAP.max(said + LINE_SHOWN),
        ..TreeOptions::default()
    };
    let layout = graphlay::tree::layout(&graph.build(), &options).map_err(|e| match e {
        graphlay::LayoutError::NotATree { reason, .. } => LayoutError::NotATree(match reason {
            TreeReason::SelfLoop => "an arrow leads from an item to itself",
            TreeReason::MultipleParents => "arrows from two items lead to the same one",
            _ => "the arrows go round in a circle",
        }),
        e => LayoutError::Failed(e.to_string()),
    })?;
    let places = places(&nodes, &layout);
    arrange(board, plan, &top, &places);
    Ok(())
}

/// The arrows with an item at both ends, as the ids of those and the label.
fn links(board: &Board) -> impl Iterator<Item = (&str, &str, &str)> {
    board.items.values().filter(|i| i.is_arrow()).filter_map(|arrow| {
        let (from, to) = (arrow.from.as_ref()?, arrow.to.as_ref()?);
        Some((from.item.as_deref()?, to.item.as_deref()?, arrow.text.as_str()))
    })
}

fn places(nodes: &BTreeMap<&str, NodeId>, layout: &graphlay::Layout) -> Places {
    nodes.iter().map(|(id, node)| (id.to_string(), place(layout, *node))).collect()
}

fn place(layout: &graphlay::Layout, node: NodeId) -> Rect {
    let at = &layout.nodes[node.index()];
    // Each edge by itself, so two that are apart stay apart.
    let ends = |center: f64, size: f64| {
        let start = (center - size / 2.0).round();
        // One of whole pixels stays as large as it is.
        if size.fract() == 0.0 {
            return (start, size.max(1.0));
        }
        (start, ((center + size / 2.0).round() - start).max(1.0))
    };
    let (x, width) = ends(at.center.x, at.size.width);
    let (y, height) = ends(at.center.y, at.size.height);
    Rect::new(x, y, width, height)
}

/// Put items at new places, where they were together.
pub(crate) fn arrange(board: &mut Board, mut plan: Plan, units: &[String], places: &Places) {
    let was = plan.area(units).unwrap_or_default();
    let section = plan.common(units);
    plan.put(units, section.as_deref(), was, places);
    plan.write(board);
}
