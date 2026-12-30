// The lines of the Flow view: from what is pressed to the artboard it opens, in the window's pixels.
import { meets, type Box, type Point } from './geometry';

export interface Connector {
  start: Point;
  /** Where the curve leaves the start and reaches the end. */
  bend: [Point, Point];
  end: Point;
}

/** How far a line goes straight out before it turns, at least. */
const OUT = 40;
/** How far a line keeps from the corners of what it reaches. */
const CORNER = 24;
/** How far the way there and the way back keep apart, and links that share both ends. */
const [BESIDE, LANE] = [12, 28];

const middleOf = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const within = (n: number, from: number, size: number): number => {
  const room = Math.min(CORNER, size / 2);
  return Math.min(Math.max(n, from + room), from + size - room);
};

/** The line between two boxes. `lane` counts the links before it that share both. */
export function connect(from: Box, to: Box, lane = 0): Connector {
  const [a, b] = [middleOf(from), middleOf(to)];
  const beside = to.x >= from.x + from.w || to.x + to.w <= from.x;
  const above = to.y >= from.y + from.h || to.y + to.h <= from.y;
  // One over the other is joined top to bottom, and anything else side to side.
  const upright = above && !beside;
  const way = (upright ? b.y >= a.y : b.x >= a.x) ? 1 : -1;
  const by = way * BESIDE + lane * LANE;
  let start: Point, end: Point;
  if (upright) {
    start = { x: within(a.x + by, from.x, from.w), y: way > 0 ? from.y + from.h : from.y };
    end = { x: within(start.x, to.x, to.w), y: way > 0 ? to.y : to.y + to.h };
  } else {
    start = { x: way > 0 ? from.x + from.w : from.x, y: within(a.y + by, from.y, from.h) };
    end = { x: way > 0 ? to.x : to.x + to.w, y: within(start.y, to.y, to.h) };
  }
  // Links from one small thing would lie on each other, so they reach their target apart.
  if (upright) end.x = within(end.x + lane * LANE, to.x, to.w);
  else end.y = within(end.y + lane * LANE, to.y, to.h);
  return bent(start, end, upright, way);
}

/** The line from a box to a point, while it is drawn. */
export function reach(from: Box, at: Point): Connector {
  return connect(from, { ...at, w: 0, h: 0 });
}

function bent(start: Point, end: Point, upright: boolean, way: 1 | -1): Connector {
  const far = Math.hypot(end.x - start.x, end.y - start.y);
  const out = way * Math.max(Math.min(OUT, far), far * 0.4);
  const off = (p: Point, by: number): Point =>
    upright ? { x: p.x, y: p.y + by } : { x: p.x + by, y: p.y };
  const bend: [Point, Point] = [off(start, out), off(end, -out)];
  return { start, bend, end };
}

const at = (p: Point) => `${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`;

export const pathOf = ({ start, bend, end }: Connector): string =>
  `M ${at(start)} C ${at(bend[0])}, ${at(bend[1])}, ${at(end)}`;

/** The two strokes of the arrow where the line ends. */
export function headOf({ bend, end }: Connector, size = 7): string {
  const turn = Math.atan2(end.y - bend[1].y, end.x - bend[1].x);
  const side = (by: number): Point => ({
    x: end.x - size * Math.cos(turn + by),
    y: end.y - size * Math.sin(turn + by),
  });
  return `M ${at(side(0.6))} L ${at(end)} L ${at(side(-0.6))}`;
}

/** A point of the line, from 0 at its start to 1 at its end. */
export function pointOn({ start, bend, end }: Connector, t: number): Point {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  const mid = (axis: 'x' | 'y') =>
    a * start[axis] + b * bend[0][axis] + c * bend[1][axis] + d * end[axis];
  return { x: mid('x'), y: mid('y') };
}

/** Where the label of a line goes, and whether only its icon has room there. */
export interface Spot extends Point {
  small: boolean;
}

/** The height of a label, which is also the width of an icon alone. */
export const LABEL = 24;
/** The places along a line, those nearest to its middle first. */
const ALONG = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];

/** The places around the middle of a line that is too short for its label, the nearest first. */
const AROUND = [1, 2, 3, 4].flatMap((far) =>
  [0, 180, 90, 270, 45, 135, 225, 315].map((turn) => ({
    x: Math.round(Math.sin((turn * Math.PI) / 180) * far * (LABEL / 2 + 2)),
    y: Math.round(Math.cos((turn * Math.PI) / 180) * far * (LABEL / 2 + 2)),
  })),
);

/**
 * A place for each label on its line, off the artboards and off each other where that can be. One with no
 * room for its words there shows its icon.
 */
export function spots(
  lines: { line: Connector; width: number }[],
  artboards: Box[],
  /** What else lies there, such as the pins of comments. */
  others: Box[] = [],
): Spot[] {
  const taken: Box[] = [...others];
  const boxAt = (p: Point, w: number): Box => ({
    x: p.x - w / 2,
    y: p.y - LABEL / 2,
    w,
    h: LABEL,
  });
  const free = (box: Box, off: Box[]) => !off.some((o) => meets(box, o));
  return lines.map(({ line, width }) => {
    const points = ALONG.map((t) => pointOn(line, t));
    const find = (w: number, off: Box[]) => points.find((p) => free(boxAt(p, w), off));
    const said = find(width, [...artboards, ...taken]);
    const at =
      said ??
      find(LABEL, [...artboards, ...taken]) ??
      find(LABEL, taken) ??
      AROUND.map(({ x, y }) => ({ x: points[0]!.x + x, y: points[0]!.y + y })).find((p) =>
        free(boxAt(p, LABEL), taken),
      ) ??
      points[0]!;
    taken.push(boxAt(at, said ? width : LABEL));
    return { ...at, small: !said };
  });
}
