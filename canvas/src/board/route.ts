// The lines arrows take. Only what an arrow links is stored, so its line is worked out here, from
// where the items are now. An elbow runs along the axes, around the two items and what is in its way.
import { meets, type Box, type Point } from '../geometry';
import { boxOf, type End, type Item, type Items, type ItemSide } from './items';
import { AWAY, leaves, middle, outline, touch } from './shapes';

/** How far a line runs straight out before it turns, and how clear it stays of other items. */
const STUB = 24;
const CLEAR = 16;
/** A turn counts as this much more way, so a line with fewer of them wins. */
const TURN = 60;
/** The most items a line is led around. With more than these in its way it goes over the rest. */
const MOST = 14;

/** A straight piece of another line, which this one had better not run along. */
export type Run = readonly [Point, Point];

/** How much more it costs to run against another line than along with it: where one ends and the next
 * begins, the two would look like one. */
const AGAINST = 4;

/** The widest a line of an arrow's words gets. */
const LABEL = 180;

/** How much it costs to go through the words on another line, which would then seem to be on both. */
const OVER = 10 * TURN;

/** About where the words on an arrow with this line are. The engine makes the same of them. */
export function wordsOn({ text }: Item, path: Point[] | null): Box[] {
  const said = (text ?? '').trim();
  if (!said || !path) return [];
  // Letters from here on are mostly as wide as they are high.
  const lines = said
    .split('\n')
    .map((line) =>
      [...line].reduce((sum, letter) => sum + (letter.codePointAt(0)! >= 0x2e80 ? 14 : 8), 0),
    );
  const { x, y } = halfway(path);
  const w = Math.min(LABEL, Math.max(...lines)) + 12;
  // A little is left over at the end of a line that breaks.
  const h = 24 * lines.reduce((sum, long) => sum + Math.max(1, Math.ceil(long / (LABEL - 20))), 0);
  return [{ x: x - w / 2, y: y - h / 2, w, h }];
}

/** How much of the way from `a` to `b` lies along other lines. What runs against one counts `against`
 * times. */
function shares(a: Point, b: Point, busy: Run[], against = AGAINST): number {
  let out = 0;
  for (const [c, d] of busy) {
    const upright = Math.abs(a.x - b.x) < 0.05;
    if (upright !== Math.abs(c.x - d.x) < 0.05) continue;
    const [on, along] = upright ? (['x', 'y'] as const) : (['y', 'x'] as const);
    if (Math.abs(a[on] - c[on]) > 6) continue;
    const from = Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along]));
    const to = Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along]));
    if (to - from <= 1) continue;
    const same = b[along] > a[along] === d[along] > c[along];
    out += (to - from) * (same ? 1 : against);
  }
  return out;
}

const SIDES: ItemSide[] = ['right', 'left', 'bottom', 'top'];

/** Where one end of a line may start: at a place, or on some sides of an item. */
interface Port {
  /** Where it touches, and which way it goes from there; a free end goes any way. */
  at: Point;
  way: Point | null;
  /** What it costs to start here when another line does. */
  shared: number;
}

/** The side an end names; one that this version does not know counts as none. */
const sideOf = ({ side }: End): ItemSide | undefined =>
  side && Object.hasOwn(AWAY, side) ? side : undefined;

interface Placed {
  item: Item | null;
  box: Box;
  end: End;
}

/** The item an end is on, or its own place; nothing when the item is gone. */
export function placed(
  items: Items,
  end: End | undefined,
  boxes?: Map<string, Box>,
): Placed | null {
  if (!end) return null;
  if (end.item === undefined)
    return end.x === undefined || end.y === undefined
      ? null
      : { item: null, box: { x: end.x, y: end.y, w: 0, h: 0 }, end };
  const item = items.get(end.item);
  if (!item || item.type === 'arrow') return null;
  return { item, box: boxes?.get(item.id) ?? boxOf(item), end };
}

const grown = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  w: b.w + 2 * by,
  h: b.h + 2 * by,
});

const portsOf = ({ item, box, end }: Placed): Port[] => {
  if (!item) return [{ at: { x: box.x, y: box.y }, way: null, shared: TURN }];
  // The answers of a decision leave by corners of their own, where there are any left.
  const shared = item.type === 'shape' && item.shape === 'diamond' ? 5 * TURN : TURN;
  const named = sideOf(end);
  return (named ? [named] : SIDES).map((side) => ({
    at: touch(item, side, box),
    way: AWAY[side],
    shared,
  }));
};

/** The box a straight piece of a line takes up, thick enough to meet what it runs along. */
const piece = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x) - 0.01,
  y: Math.min(a.y, b.y) - 0.01,
  w: Math.abs(a.x - b.x) + 0.02,
  h: Math.abs(a.y - b.y) + 0.02,
});

const uniq = (all: number[]) =>
  [...new Set(all.map((n) => Math.round(n * 100) / 100))].sort((a, b) => a - b);

/** What it costs an end on this port that its piece from `a` to `b` is on other lines, `usual` when they run
 * the same way. Against each other they look like one arrow with two heads, so another corner of a decision is
 * worth a longer way. */
function atEnd(a: Point, b: Point, busy: Run[], usual: number, { shared: apart }: Port): number {
  const shared = shares(a, b, busy, 1);
  if (shared === 0) return 0;
  return shares(a, b, busy) > shared ? Math.max(AGAINST * TURN, 2 * apart) : usual;
}

/** The shortest line along the axes with the fewest turns, on a grid through all that matters. */
function find(from: Port[], to: Port[], blocks: Box[], busy: Run[], words: Box[]): Point[] | null {
  const out = (p: Port): Point =>
    p.way ? { x: p.at.x + p.way.x * STUB, y: p.at.y + p.way.y * STUB } : p.at;
  const starts = from.map(out);
  const ends = to.map(out);
  const walls = blocks.map((b) => grown(b, CLEAR - 1));
  // Beside the words on another line there is a way too.
  const edges = [...blocks.map((b) => grown(b, CLEAR)), ...words.map((b) => grown(b, 6))];
  const some = [...starts, ...ends];
  // Halfway between the two is where most lines turn.
  const half = (axis: 'x' | 'y') => {
    const [a, b] = [starts.map((p) => p[axis]), ends.map((p) => p[axis])];
    const [low, high] = Math.max(...a) < Math.min(...b) ? [a, b] : [b, a];
    const [from, to] = [Math.max(...low), Math.min(...high)];
    return from < to ? [Math.round((from + to) * 50) / 100] : [];
  };
  const [halfX, halfY] = [half('x'), half('y')];
  const xs = uniq([...some.map((p) => p.x), ...edges.flatMap((e) => [e.x, e.x + e.w]), ...halfX]);
  const ys = uniq([...some.map((p) => p.y), ...edges.flatMap((e) => [e.y, e.y + e.h]), ...halfY]);
  const [cols, rows] = [xs.length, ys.length];
  const col = new Map(xs.map((x, i) => [x, i]));
  const row = new Map(ys.map((y, i) => [y, i]));
  const spot = (p: Point) =>
    row.get(Math.round(p.y * 100) / 100)! * cols + col.get(Math.round(p.x * 100) / 100)!;

  // A place on the grid, and whether the line came to it along x (0) or y (1).
  const cost = new Float64Array(cols * rows * 2).fill(Infinity);
  const came = new Int32Array(cols * rows * 2).fill(-1);
  const goal = new Map<number, { extra: number; port: number }>();
  ends.forEach((p, port) => {
    const way = to[port]!.way;
    for (const along of [0, 1]) {
      const turns = way && (way.x !== 0) !== (along === 0);
      const extra = (turns ? TURN : 0) + atEnd(p, to[port]!.at, busy, TURN, to[port]!);
      const at = spot(p) * 2 + along;
      const now = goal.get(at);
      if (!now || extra < now.extra) goal.set(at, { extra, port });
    }
  });

  // The queue is short, so a plain binary heap by cost is all it takes.
  const heap: [number, number][] = [];
  const push = (c: number, at: number) => {
    let i = heap.push([c, at]) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up]![0] <= heap[i]![0]) break;
      [heap[up], heap[i]] = [heap[i]!, heap[up]!];
      i = up;
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let i = 0; ;) {
        let least = i;
        for (const down of [2 * i + 1, 2 * i + 2])
          if (down < heap.length && heap[down]![0] < heap[least]![0]) least = down;
        if (least === i) break;
        [heap[least], heap[i]] = [heap[i]!, heap[least]!];
        i = least;
      }
    }
    return top;
  };
  const startOf = new Map<number, number>();
  starts.forEach((p, port) => {
    const way = from[port]!.way;
    for (const along of way ? [way.x !== 0 ? 0 : 1] : [0, 1]) {
      const at = spot(p) * 2 + along;
      const c = atEnd(from[port]!.at, p, busy, from[port]!.shared, from[port]!);
      if (cost[at]! <= c) continue;
      cost[at] = c;
      startOf.set(at, port);
      push(c, at);
    }
  });

  let best = Infinity;
  let last = -1;
  while (heap.length > 0) {
    const [c, at] = pop();
    if (c >= best) break;
    if (c > cost[at]!) continue;
    const end = goal.get(at);
    if (end && c + end.extra < best) [best, last] = [c + end.extra, at];
    const here = at >> 1;
    const [i, j] = [here % cols, Math.floor(here / cols)];
    const p = { x: xs[i]!, y: ys[j]! };
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const [ni, nj] = [i + di, j + dj];
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
      const q = { x: xs[ni]!, y: ys[nj]! };
      const along = di !== 0 ? 0 : 1;
      const next = (nj * cols + ni) * 2 + along;
      const turn = halfX.includes(p.x) || halfY.includes(p.y) ? TURN - 1 : TURN;
      const way = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
      const step = c + way + (along === (at & 1) ? 0 : turn);
      if (step >= cost[next]!) continue;
      const shared = shares(p, q, busy);
      const run = piece(p, q);
      const over = words.some((w) => meets(w, run)) ? OVER : 0;
      const full = (shared > 0 ? step + shared + TURN / 2 : step) + over;
      if (full >= cost[next]!) continue;
      if (walls.some((w) => meets(w, run))) continue;
      cost[next] = full;
      came[next] = at;
      push(full, next);
    }
  }
  if (last < 0) return null;
  const path: Point[] = [to[goal.get(last)!.port]!.at];
  let at = last;
  for (; at >= 0; at = came[at]!) {
    const here = at >> 1;
    path.push({ x: xs[here % cols]!, y: ys[Math.floor(here / cols)]! });
    if (came[at]! < 0) break;
  }
  path.push(from[startOf.get(at)!]!.at);
  return straightened(path.reverse());
}

/** Without the points that lie on the way between their neighbours. */
function straightened(path: Point[]): Point[] {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.05;
  const out: Point[] = [];
  for (const p of path) {
    const [a, b] = [out.at(-2), out.at(-1)];
    if (b && near(b.x, p.x) && near(b.y, p.y)) continue;
    if (a && b && ((near(a.x, b.x) && near(b.x, p.x)) || (near(a.y, b.y) && near(b.y, p.y))))
      out.pop();
    out.push(p);
  }
  return out;
}

/** The largest step to one side that looks like a mistake, between two that are nearly in line. */
const JOG = 8;

/** A line that would step aside a little on its way goes straight, from the middle of the side that comes to a point. */
function unbent(path: Point[], from: Placed, to: Placed): Point[] {
  const [a, b, c, d] = path;
  if (path.length !== 4 || !a || !b || !c || !d) return path;
  const [on, aside] = Math.abs(a.y - b.y) < 0.05 ? (['x', 'y'] as const) : (['y', 'x'] as const);
  const step = Math.abs(d[aside] - a[aside]);
  // One that turns back is something else.
  if (step > JOG || c[on] - a[on] > 0 !== d[on] - c[on] > 0) return path;
  // Clear of the corners.
  const long = aside === 'y' ? 'h' : 'w';
  const isFlat = ({ item, box }: Placed) =>
    !!item &&
    box[long] >= 2 * step + 32 &&
    (item.type !== 'shape' || ['rectangle', 'rounded'].includes(item.shape ?? 'rectangle'));
  if (isFlat(to)) return [a, { ...d, [aside]: a[aside] }];
  if (isFlat(from)) return [{ ...a, [aside]: d[aside] }, d];
  return [a, d];
}

/** The side of `a` that faces `b` most. */
function facing(a: Box, b: Box): ItemSide {
  const [m, n] = [middle(a), middle(b)];
  const d = { x: n.x - m.x, y: n.y - m.y };
  const across = Math.abs(d.x) - (a.w + b.w) / 2 >= Math.abs(d.y) - (a.h + b.h) / 2;
  return across ? (d.x >= 0 ? 'right' : 'left') : d.y >= 0 ? 'bottom' : 'top';
}

/** How far the handles of a curve go aside where its ends face each other. */
const BOW = 48;

function curve(from: Placed, to: Placed): Point[] {
  const side = (a: Placed, b: Placed) => sideOf(a.end) ?? facing(a.box, b.box);
  const at = (p: Placed, s: ItemSide) => (p.item ? touch(p.item, s, p.box) : middle(p.box));
  const [s, t] = [side(from, to), side(to, from)];
  const [a, d] = [at(from, s), at(to, t)];
  const pull = Math.max(40, Math.hypot(d.x - a.x, d.y - a.y) / 2.5);
  const handle = (p: Point, way: Point) => ({ x: p.x + way.x * pull, y: p.y + way.y * pull });
  // Between ends that face each other it would be a straight line. It goes to the left of its way
  // instead, so that one back lies on the other side.
  const way = AWAY[s];
  const face = way.x === -AWAY[t].x && way.y === -AWAY[t].y;
  const off = Math.abs(way.x ? d.y - a.y : d.x - a.x);
  const bow = face ? Math.max(0, BOW - off) : 0;
  const aside = (p: Point) => ({ x: p.x + way.y * bow, y: p.y - way.x * bow });
  const [b, c] = [aside(handle(a, way)), aside(handle(d, AWAY[t]))];
  const steps = 24;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const u = i / steps;
    const v = 1 - u;
    const mix = (k: 'x' | 'y') =>
      v * v * v * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u * u * u * d[k];
    return { x: mix('x'), y: mix('y') };
  });
}

/**
 * The line of an arrow, from its start to its end; nothing when what it links is not there, or when
 * it goes nowhere. `inWay`
 * gives the boxes that meet a piece of a line, but for those of the two items. `busy` is where other
 * lines run and `words` where theirs stand, which this one keeps off where it can.
 */
export function routeOf(
  arrow: Item,
  items: Items,
  inWay: (run: Box, but: (string | undefined)[]) => Box[],
  boxes?: Map<string, Box>,
  busy: Run[] = [],
  words: Box[] = [],
): Point[] | null {
  const [from, to] = [placed(items, arrow.from, boxes), placed(items, arrow.to, boxes)];
  if (!from || !to) return null;
  if (arrow.route === 'curved') return curve(from, to);
  const [m, n] = [middle(from.box), middle(to.box)];
  /** Between two that overlap: from an edge of one to the same edge of the other, where the way between
   * is shortest but can still be seen. From middle to middle, the two ends would have passed each other. */
  const between = (a: Item, b: Item): Point[] | null => {
    const [s, t] = [from.box, to.box];
    const [x, y] = [Math.max(s.x, t.x), Math.max(s.y, t.y)];
    const both = {
      x,
      y,
      w: Math.min(s.x + s.w, t.x + t.w) - x,
      h: Math.min(s.y + s.h, t.y + t.h) - y,
    };
    const p = middle(both);
    const ways = SIDES.map((side) => {
      const on = { x: p.x + AWAY[side].x, y: p.y + AWAY[side].y };
      const ends = [leaves(outline(a, s), p, on), leaves(outline(b, t), p, on)] as const;
      return { ends, long: Math.hypot(ends[0].x - ends[1].x, ends[0].y - ends[1].y) };
    }).sort((v, w) => v.long - w.long);
    const best = ways.find((way) => way.long >= STUB) ?? ways.at(-1)!;
    return best.long > 0 ? [...best.ends] : null;
  };
  // Straight from the edge of one to the edge of the other.
  const direct = (): Point[] | null => {
    const edge = (p: Placed, at: Point, other: Point) => {
      const side = sideOf(p.end);
      if (!p.item) return at;
      return side ? touch(p.item, side, p.box) : leaves(outline(p.item, p.box), at, other);
    };
    const [a, b] = [edge(from, m, n), edge(to, n, m)];
    return a.x === b.x && a.y === b.y ? null : [a, b];
  };
  // An item inside the other, or on it, has no way round: a straight line says enough.
  const over = from.item && to.item && meets(from.box, to.box);
  if (over && !sideOf(from.end) && !sideOf(to.end)) return between(from.item!, to.item!);
  if (arrow.route === 'straight' || over) return direct();
  const own = [from, to].flatMap((p) => (p.item ? [p.box] : []));
  const [starts, ends] = [portsOf(from), portsOf(to)];
  const but = [from.item?.id, to.item?.id];
  let blocks = own;
  const first = find(starts, ends, blocks, busy, words);
  // Too close together for a line with turns.
  if (!first) return direct();
  let path = first;
  // Led around what the last try ran into, until it runs into nothing new.
  for (let tries = 0; tries < 6; tries++) {
    const hit = path.slice(1).flatMap((p, i) => inWay(piece(path[i]!, p), but));
    const more = hit.filter((b, i) => hit.indexOf(b) === i && !blocks.includes(b));
    if (more.length === 0 || blocks.length >= MOST) break;
    blocks = [...blocks, ...more].slice(0, MOST);
    const next = find(starts, ends, blocks, busy, words);
    // Boxed in: the line that goes over something is better than none.
    if (!next) break;
    path = next;
  }
  // From a place to that same place there is nothing to draw.
  if (path.length < 2) return null;
  const straight = unbent(path, from, to);
  if (straight === path) return path;
  const run = piece(straight[0]!, straight[1]!);
  return inWay(run, but).length > 0 || words.some((w) => meets(w, run)) ? path : straight;
}

/** The middle of a line, by the way along it: where its label goes. */
export function halfway(path: Point[]): Point {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (left <= length) {
      const [a, b] = [path[i]!, path[i + 1]!];
      const t = length ? left / length : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= length;
  }
  return path[0]!;
}
