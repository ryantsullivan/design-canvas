// Where things settle on an artboard: on the edges and centres of what is around them, at gaps equal
// to their neighbours', or else on the kit's spacing step. Everything is in the artboard's pixels.
import type { Box } from './protocol';

export type { Box };
export interface Point {
  x: number;
  y: number;
}
export type Axis = 'x' | 'y';

/** A line shown while dragging: what an edge or a centre lines up with, or an equal gap. */
export interface Guide {
  kind: 'line' | 'gap';
  /** The axis the guide holds a place on: `x` is an upright line, and a gap from left to right. */
  axis: Axis;
  /** The place on that axis; for a gap, where it starts. */
  at: number;
  /** For a gap, how wide it is. */
  size: number;
  /** Where the line runs on the other axis; a gap is drawn at `from`. */
  from: number;
  to: number;
}

export interface Around {
  /** What sits beside it. */
  others: Box[];
  /** What it sits in, whose edges and centre it can line up with. */
  within?: Box;
}

export interface Settling {
  /** How near an edge comes to a line before it settles on it. */
  reach: number;
  /** The step places fall on when nothing is near, and where that grid starts. */
  step: number;
  origin: Point;
}

const SIZE = { x: 'w', y: 'h' } as const;
const CROSS = { x: 'y', y: 'x' } as const;
const AXES = ['x', 'y'] as const;

const start = (b: Box, axis: Axis) => b[axis];
const end = (b: Box, axis: Axis) => b[axis] + b[SIZE[axis]];
const middle = (b: Box, axis: Axis) => b[axis] + b[SIZE[axis]] / 2;
const close = (a: number, b: number) => Math.abs(a - b) < 0.05;

export const contains = (b: Box, p: Point): boolean =>
  p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h;

/**
 * Where a card about something goes: at `usual`, or beside or over what it is about when it would hide it
 * there. `marks` is what it is about, and `around` what that is on. With no room anywhere it is at `usual`, or
 * under `bar`, which lies at the top and is never covered. It lies on none of `also` where it can.
 */
export function clearOf(
  usual: Box,
  marks: Box[],
  around: Box,
  room: { w: number; h: number },
  bar?: Box,
  also: Box[] = [],
): Box {
  const lies = (b: Box) => !!bar && meets(b, bar);
  const hides = (b: Box) => lies(b) || marks.some((m) => meets(b, m));
  const isClear = (b: Box) => !also.some((a) => meets(a, b));
  if (!hides(usual) && isClear(usual)) return usual;
  const top = Math.min(...marks.map((m) => m.y));
  const y = Math.max(8, Math.min(top, room.h - usual.h));
  const ways = [
    { ...usual, x: around.x + around.w + 8, y },
    { ...usual, x: around.x - usual.w - 8, y },
    { ...usual, y: top - usual.h - 8 },
  ];
  const fits = (b: Box) => b.x >= 8 && b.y >= 8 && b.x + b.w <= room.w - 8 && !hides(b);
  const best = ways.find((b) => fits(b) && isClear(b));
  if (best) return best;
  if (!hides(usual)) return usual;
  const under = (b: Box) => (bar && lies(b) ? { ...b, y: bar.y + bar.h + 8 } : b);
  const lower = [usual, ...ways].map(under).filter((b) => b.y + b.h <= room.h);
  return ways.find(fits) ?? (bar && lower.find(fits)) ?? under(usual);
}

/** Whether two boxes are the same, or there is none on either side. */
export const sameBox = (a: Box | null, b: Box | null): boolean =>
  a && b ? a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h : a === b;

export const meets = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Whether a box lies in another, up to its edges. */
export const holds = (a: Box, b: Box): boolean =>
  b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;

/** The place nearest to where `box` is that has it `gap` away from every other box, or where it is when
 * it lies on none. */
export function freePlace(box: Box, taken: Box[], gap: number): Point {
  if (!taken.some((b) => meets(b, box))) return { x: box.x, y: box.y };
  const far = (y: number) => Math.abs(y - box.y);
  const ys = new Set([box.y, ...taken.flatMap((b) => [b.y - box.h - gap, b.y + b.h + gap])]);
  let best = { x: box.x, y: box.y, far: Infinity };
  for (const y of [...ys].sort((a, b) => far(a) - far(b))) {
    if (far(y) >= best.far) break;
    // Between which places it would lie on something at this height, from left to right.
    const blocks = taken
      .filter((b) => b.y < y + box.h + gap && b.y + b.h + gap > y)
      .map((b) => ({ from: b.x - box.w - gap, to: b.x + b.w + gap }))
      .sort((a, b) => a.from - b.from);
    // The run of them that it is in ends in a free place on either side.
    let run = { from: box.x, to: box.x };
    let next = { from: -Infinity, to: -Infinity };
    for (const b of [...blocks, { from: Infinity, to: Infinity }]) {
      if (b.from < next.to) next.to = Math.max(next.to, b.to);
      else {
        if (next.from < box.x && next.to > box.x) run = next;
        next = { ...b };
      }
    }
    for (const x of [run.from, run.to]) {
      const away = Math.hypot(x - box.x, y - box.y);
      if (away < best.far) best = { x, y, far: away };
    }
  }
  return { x: best.x, y: best.y };
}

/** The smallest box around some others. */
export function around(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}

/** The box between two corners, whichever way round they are. */
export const between = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

function lines({ others, within }: Around, axis: Axis) {
  const all = within ? [...others, within] : others;
  return {
    edges: all.flatMap((b) => [
      { at: start(b, axis), of: b },
      { at: end(b, axis), of: b },
    ]),
    centres: all.map((b) => ({ at: middle(b, axis), of: b })),
  };
}

function matches(
  box: Box,
  near: Around,
  axis: Axis,
  places: { at: number; centre?: boolean }[],
): Guide[] {
  const { edges, centres } = lines(near, axis);
  const cross = CROSS[axis];
  return places.flatMap(({ at, centre }) => {
    const met = (centre ? centres : edges).filter((l) => close(l.at, at)).map((l) => l.of);
    if (met.length === 0) return [];
    const from = Math.min(...[box, ...met].map((b) => start(b, cross)));
    const to = Math.max(...[box, ...met].map((b) => end(b, cross)));
    return [{ kind: 'line' as const, axis, at, size: 0, from, to }];
  });
}

/** One line for each place, as long as all that are there. The sides of something flat are in one. */
const joined = (guides: Guide[]): Guide[] =>
  guides.reduce<Guide[]>((all, g) => {
    const same = all.findIndex(
      (o) => g.kind === 'line' && o.kind === g.kind && o.axis === g.axis && close(o.at, g.at),
    );
    if (same < 0) return [...all, g];
    const o = all[same]!;
    all[same] = { ...o, from: Math.min(o.from, g.from), to: Math.max(o.to, g.to) };
    return all;
  }, []);

function nearest(steps: number[], reach: number): number | null {
  const near = steps.filter((d) => Math.abs(d) <= reach);
  return near.length > 0 ? near.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) : null;
}

/** The gaps between neighbours in the row (or column) `box` is in, and the ones beside it. */
function gaps(box: Box, others: Box[], axis: Axis) {
  const cross = CROSS[axis];
  const row = others
    .filter((b) => start(b, cross) < end(box, cross) && end(b, cross) > start(box, cross))
    .sort((a, b) => start(a, axis) - start(b, axis));
  const before = row.filter((b) => middle(b, axis) < middle(box, axis)).at(-1);
  const after = row.find((b) => middle(b, axis) > middle(box, axis));
  const inRow = row.slice(1).flatMap((b, i) => {
    const size = start(b, axis) - end(row[i]!, axis);
    // The gap the box is dragged into is not one to match.
    return size > 0.5 && row[i] !== before ? [{ at: end(row[i]!, axis), size }] : [];
  });
  return { before, after, inRow };
}

function gapStep(box: Box, others: Box[], axis: Axis, reach: number): number | null {
  const { before, after, inRow } = gaps(box, others, axis);
  const steps = inRow.flatMap(({ size }) => [
    ...(before ? [end(before, axis) + size - start(box, axis)] : []),
    ...(after ? [start(after, axis) - size - end(box, axis)] : []),
  ]);
  if (before && after) steps.push((end(before, axis) + start(after, axis)) / 2 - middle(box, axis));
  return nearest(steps, reach);
}

function gapGuides(box: Box, others: Box[], axis: Axis): Guide[] {
  const { before, after, inRow } = gaps(box, others, axis);
  const own = [
    ...(before ? [{ at: end(before, axis), size: start(box, axis) - end(before, axis) }] : []),
    ...(after ? [{ at: end(box, axis), size: start(after, axis) - end(box, axis) }] : []),
  ].filter((g) => g.size > 0.5);
  const all = [...own, ...inRow];
  const at = middle(box, CROSS[axis]);
  return all
    .filter(
      (g) =>
        own.some((o) => close(o.size, g.size)) && all.some((o) => o !== g && close(o.size, g.size)),
    )
    .map((g) => ({ kind: 'gap', axis, ...g, from: at, to: at }));
}

const onStep = (v: number, axis: Axis, { step, origin }: Settling) =>
  Math.round((v - origin[axis]) / step) * step + origin[axis];

/** How far a box dragged by `d` really goes, and the guides that say why. */
export function settleMove(
  box: Box,
  d: Point,
  near: Around,
  how: Settling,
): { delta: Point; guides: Guide[] } {
  const now: Box = { ...box, x: box.x + d.x, y: box.y + d.y };
  const met = { x: false, y: false };
  const even = { x: false, y: false };
  for (const axis of AXES) {
    // Something moved along one axis only stays where it is on the other.
    if (d[axis] === 0) continue;
    const { edges, centres } = lines(near, axis);
    const step = nearest(
      [
        ...edges.flatMap((l) => [l.at - start(now, axis), l.at - end(now, axis)]),
        ...centres.map((l) => l.at - middle(now, axis)),
      ],
      how.reach,
    );
    if (step !== null) {
      now[axis] += step;
      met[axis] = true;
    }
  }
  for (const axis of AXES) {
    if (met[axis] || d[axis] === 0) continue;
    const step = gapStep(now, near.others, axis, how.reach);
    even[axis] = step !== null;
    now[axis] = step !== null ? now[axis] + step : onStep(now[axis], axis, how);
  }
  const guides = AXES.flatMap((axis) => {
    if (!met[axis]) return even[axis] ? gapGuides(now, near.others, axis) : [];
    const sides = matches(now, near, axis, [{ at: start(now, axis) }, { at: end(now, axis) }]);
    // Between two sides that line up, the middle does too, and says nothing new.
    const centre = matches(now, near, axis, [{ at: middle(now, axis), centre: true }]);
    return [...sides, ...(sides.length === 2 ? [] : centre), ...gapGuides(now, near.others, axis)];
  });
  return { delta: { x: now.x - box.x, y: now.y - box.y }, guides: joined(guides) };
}

/** Which sides of a box a handle moves. */
export interface Sides {
  left?: boolean;
  right?: boolean;
  top?: boolean;
  bottom?: boolean;
}

export const LEAST = 4;

/** A box with some of its sides moved, never smaller than it may be. */
export function resized(box: Box, d: Point, sides: Sides, ratio = false): Box {
  let w = box.w + (sides.left ? -d.x : sides.right ? d.x : 0);
  let h = box.h + (sides.top ? -d.y : sides.bottom ? d.y : 0);
  w = Math.max(LEAST, w);
  h = Math.max(LEAST, h);
  if (ratio && box.w > 0 && box.h > 0) {
    const across = sides.left || sides.right;
    const down = sides.top || sides.bottom;
    const scale =
      across && down
        ? Math.abs(w / box.w - 1) >= Math.abs(h / box.h - 1)
          ? w / box.w
          : h / box.h
        : across
          ? w / box.w
          : h / box.h;
    w = Math.max(LEAST, box.w * scale);
    h = Math.max(LEAST, box.h * scale);
  }
  return {
    x: sides.left ? box.x + box.w - w : box.x,
    y: sides.top ? box.y + box.h - h : box.y,
    w,
    h,
  };
}

/** Where something in `from` is once that has become `to`. */
export function stretched(box: Box, from: Box, to: Box): Box {
  const [x, y] = [from.w > 0 ? to.w / from.w : 1, from.h > 0 ? to.h / from.h : 1];
  return {
    x: to.x + (box.x - from.x) * x,
    y: to.y + (box.y - from.y) * y,
    w: Math.max(1, box.w * x),
    h: Math.max(1, box.h * y),
  };
}

/** The same for a line drawn by hand, which keeps its form and is held by a corner. Its longer side says
 * how much it grows: the other may be a pixel, and would make it many times its size. */
export function grownBy(box: Box, d: Point, sides: Sides): Box {
  const [was, by] =
    box.w >= box.h ? [box.w, sides.left ? -d.x : d.x] : [box.h, sides.top ? -d.y : d.y];
  const scale = Math.max(8, was + by) / Math.max(1, was);
  const [w, h] = [Math.max(1, box.w * scale), Math.max(1, box.h * scale)];
  return {
    x: sides.left ? box.x + box.w - w : box.x,
    y: sides.top ? box.y + box.h - h : box.y,
    w,
    h,
  };
}

/** The same settling for a side or a corner that is dragged. */
export function settleResize(
  box: Box,
  d: Point,
  sides: Sides,
  near: Around,
  how: Settling,
): { delta: Point; guides: Guide[] } {
  const delta = { ...d };
  const met: { axis: Axis; at: number }[] = [];
  for (const axis of AXES) {
    const first = axis === 'x' ? sides.left : sides.top;
    const last = axis === 'x' ? sides.right : sides.bottom;
    if (!first && !last) {
      delta[axis] = 0;
      continue;
    }
    const edge = first ? start(box, axis) : end(box, axis);
    const step = nearest(
      lines(near, axis).edges.map((l) => l.at - edge - d[axis]),
      how.reach,
    );
    if (step !== null) {
      delta[axis] += step;
      met.push({ axis, at: edge + delta[axis] });
    } else {
      const size = box[SIZE[axis]];
      delta[axis] = first
        ? onStep(edge + d[axis], axis, how) - edge
        : Math.round((size + d[axis]) / how.step) * how.step - size;
    }
  }
  const now = resized(box, delta, sides);
  const guides = met.flatMap(({ axis, at }) => matches(now, near, axis, [{ at }]));
  return { delta, guides: joined(guides) };
}

export type Side = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** How far each box moves to line up on one side, inside `frame`. */
export function aligned(boxes: Box[], side: Side, frame: Box): Point[] {
  const share = { left: 0, center: 0.5, right: 1, top: 0, middle: 0.5, bottom: 1 }[side];
  const across = side === 'left' || side === 'center' || side === 'right';
  return boxes.map((b) =>
    across
      ? { x: frame.x + (frame.w - b.w) * share - b.x, y: 0 }
      : { x: 0, y: frame.y + (frame.h - b.h) * share - b.y },
  );
}

/** How far each box moves so the gaps between them are even. The outer two stay. */
export function distributed(boxes: Box[], axis: Axis): Point[] {
  const moves = boxes.map(() => ({ x: 0, y: 0 }));
  if (boxes.length < 3) return moves;
  const order = boxes
    .map((_, i) => i)
    .sort((a, b) => middle(boxes[a]!, axis) - middle(boxes[b]!, axis));
  const [first, last] = [boxes[order[0]!]!, boxes[order.at(-1)!]!];
  const taken = boxes.reduce((sum, b) => sum + b[SIZE[axis]], 0);
  const gap = (end(last, axis) - start(first, axis) - taken) / (boxes.length - 1);
  let at = start(first, axis);
  for (const i of order) {
    moves[i]![axis] = at - boxes[i]![axis];
    at += boxes[i]![SIZE[axis]] + gap;
  }
  return moves;
}

/** A distance shown between two boxes: from a side of one to the facing side of the other. */
export interface Distance {
  axis: Axis;
  from: number;
  to: number;
  /** Where the line is on the other axis. */
  at: number;
}

/** The distances from `box` to `other`: to its sides when it is inside, across the gap when beside. */
export function distances(box: Box, other: Box): Distance[] {
  return AXES.flatMap((axis) => {
    const cross = CROSS[axis];
    const overlap =
      (Math.max(start(box, cross), start(other, cross)) +
        Math.min(end(box, cross), end(other, cross))) /
      2;
    const at = close(overlap, Math.max(start(box, cross), Math.min(overlap, end(box, cross))))
      ? overlap
      : middle(box, cross);
    const out: Distance[] = [];
    const add = (from: number, to: number) => {
      if (to - from > 0.5) out.push({ axis, from, to, at });
    };
    if (end(box, axis) <= start(other, axis)) add(end(box, axis), start(other, axis));
    else if (end(other, axis) <= start(box, axis)) add(end(other, axis), start(box, axis));
    else {
      const [outer, inner] =
        start(other, axis) <= start(box, axis) && end(other, axis) >= end(box, axis)
          ? [other, box]
          : [box, other];
      add(start(outer, axis), start(inner, axis));
      add(end(inner, axis), end(outer, axis));
    }
    return out;
  });
}

/** The same boxes seen in a mirror, for what is laid out the other way round. */
export const mirrored = <T extends { x: number; y: number }>(b: T, axis: Axis): T => {
  const size = 'w' in b && 'h' in b ? (b[SIZE[axis] as keyof T] as number) : 0;
  return { ...b, [axis]: -b[axis] - size };
};

/** Where something dropped at `p` goes among its siblings: before which one, or after the last. */
export function dropIndex(siblings: Box[], p: Point, lays: 'row' | 'column' | 'grid'): number {
  const axis = lays === 'row' ? 'x' : 'y';
  if (lays !== 'grid') {
    const at = siblings.findIndex((b) => p[axis] < middle(b, axis));
    return at < 0 ? siblings.length : at;
  }
  // In a grid, reading order: the first one further along the same row, or on a later row.
  const at = siblings.findIndex((b) => p.y < b.y || (p.y < b.y + b.h && p.x < middle(b, 'x')));
  return at < 0 ? siblings.length : at;
}

/** The line where something in the flow would be dropped: halfway between its neighbours there. */
export function dropLine(siblings: Box[], index: number, lays: 'row' | 'column' | 'grid'): Box {
  const [before, after] = [siblings[index - 1], siblings[index]];
  const one = (after ?? before)!;
  const upright = lays !== 'column';
  if (upright) {
    const sameRow = before && after && Math.abs(before.y - after.y) < Math.max(before.h, after.h);
    const x = after
      ? sameRow
        ? (before.x + before.w + after.x) / 2
        : after.x - 4
      : before!.x + before!.w + 4;
    return { x, y: one.y, w: 0, h: one.h };
  }
  const y = after
    ? before
      ? (before.y + before.h + after.y) / 2
      : after.y - 4
    : before!.y + before!.h + 4;
  return { x: one.x, y, w: one.w, h: 0 };
}

/** The element under a point of an artboard: the last one drawn there, or null for its background. */
export function elementAt<T extends { box: Box; seen?: Box; parent: string | null }>(
  nodes: T[] = [],
  artboard: Box,
  p: Point,
): T | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!;
    if (!contains(n.seen ?? n.box, p)) continue;
    // What fills the artboard is its background: a press on it is a press on the artboard.
    const fills = n.box.w * n.box.h >= artboard.w * artboard.h * 0.98;
    if (n.parent === null && fills) return null;
    return n;
  }
  return null;
}

/** How far below something that grows the next thing stays, where it was as far away before. */
const APART = 120;

/**
 * How far each of `others` moves down when boxes get higher: what stands below one keeps its distance, and all
 * that is below that goes along. What is beside it stays.
 */
export function makeRoom(grown: { box: Box; height: number }[], others: Box[]): number[] {
  const all = [...grown.map(({ box }) => ({ ...box })), ...others.map((b) => ({ ...b }))];
  const foot = (b: Box) => b.y + b.h;
  const beneath = (a: Box, b: Box) => b.x < a.x + a.w && b.x + b.w > a.x && b.y >= foot(a) - 1;
  const order = grown.map((_, i) => i).sort((a, b) => all[a]!.y - all[b]!.y);
  for (const at of order) {
    const one = all[at]!;
    const next = all.filter((b) => b !== one && beneath(one, b));
    const more = grown[at]!.height - one.h;
    const by = Math.max(0, ...next.map((b) => more - Math.max(0, b.y - foot(one) - APART)));
    const along = new Set(by > 0 ? next : []);
    for (const moved of along)
      for (const b of all) if (b !== one && beneath(moved, b)) along.add(b);
    one.h = grown[at]!.height;
    for (const b of along) b.y += by;
  }
  return all.map((b, i) => Math.round(b.y - (grown[i]?.box ?? others[i - grown.length]!).y));
}
