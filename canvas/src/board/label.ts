// Where the words of an arrow stand: on its line where enough of that still shows on both sides of them, and
// beside it otherwise. They keep off items and other lines. The engine does the same in `label.rs`.
import { meets, type Box, type Point } from '../geometry';
import type { Item } from './items';

/** The widest a line of an arrow's words gets. */
export const LABEL = 180;
/** What is around them on their ground. */
const PAD = 12;
const LINE = 24;
/** How much of a line shows at least before and after the words on it. */
const SHOWN = 16;
/** How far words are from the line that they stand beside. */
const BESIDE = 4;
/** The narrowest that words are set, to go between two items. */
const NARROW = 48;
/** A line with this many points is a curve. */
const CURVE = 12;

/** The middle of the words, and how wide their lines may get. */
export interface Spot extends Point {
  room: number;
}

/** A straight piece of a line. */
type Run = readonly [Point, Point];

// Letters from here on are mostly as wide as they are high.
const wide = (words: string) =>
  [...words].reduce((sum, letter) => sum + (letter.codePointAt(0)! >= 0x2e80 ? 14 : 8), 0);

/** About how large words are in lines of this width; none when a word of theirs is wider than that. */
function sized(said: string, room: number): { w: number; h: number } | null {
  let [w, lines] = [0, 0];
  for (const line of said.split('\n')) {
    let used = 0;
    lines++;
    for (const word of line.split(' ').filter(Boolean)) {
      const long = wide(word);
      if (long > room && room < LABEL) return null;
      if (used > 0 && used + 8 + long > room) {
        lines++;
        used = 0;
      }
      // One that is wider than any line breaks.
      lines += Math.ceil(long / LABEL) - 1;
      used += (used > 0 ? 8 : 0) + Math.min(long, LABEL);
      w = Math.max(w, used);
    }
  }
  return { w: w + PAD, h: lines * LINE };
}

/** The middle of a line, by the way along it. */
export function halfway(path: Point[]): Point {
  return middleOf(path)[0];
}

/** The same with the piece that it is on. */
function middleOf(path: Point[]): [Point, number] {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));
  let left = lengths.reduce((a, b) => a + b, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (left <= length) {
      const [a, b] = [path[i]!, path[i + 1]!];
      const t = length ? left / length : 0;
      return [{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, i];
    }
    left -= length;
  }
  return [path[0]!, 0];
}

/** Whether a piece of a line goes through a box. */
function crosses([a, b]: Run, box: Box): boolean {
  let [from, to] = [0, 1];
  for (const [p, d, low, high] of [
    [a.x, b.x - a.x, box.x, box.x + box.w],
    [a.y, b.y - a.y, box.y, box.y + box.h],
  ] as const) {
    if (Math.abs(d) < 0.01) {
      if (p <= low || p >= high) return false;
      continue;
    }
    const [s, t] = [(low - p) / d, (high - p) / d];
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return from < to;
}

const boxAt = (p: Point, { w, h }: { w: number; h: number }): Box => ({
  x: p.x - w / 2,
  y: p.y - h / 2,
  w,
  h,
});

/** Whether words between two items lie over what is in one of them, further than its margin goes. */
export const isOver = (words: Box, ends: Box[]): boolean =>
  ends.some(({ x, y, w, h }) =>
    meets(words, { x: x + PAD, y: y + PAD, w: w - 2 * PAD, h: h - 2 * PAD }),
  );

export interface Said {
  spot: Spot;
  /** About where the words are. */
  box: Box;
  /** All that was looked at for them: what comes there can move them. */
  area: Box;
  /** How much is wrong with the place; 0 for a good one. */
  wrong: number;
}

/**
 * Where the words of an arrow go on or beside its line. `things` gives the items that a box meets, and `lines`
 * and `words` are the pieces of the other lines that are found already and where the words of those stand.
 */
export function placeWords(
  { text }: Item,
  path: Point[] | null,
  things: (box: Box) => Box[],
  lines: readonly Run[],
  words: readonly Box[],
): Said | null {
  const said = (text ?? '').trim();
  if (!said || !path || path.length < 2) return null;
  const usual = sized(said, LABEL)!;
  const [half, on] = middleOf(path);
  const own = path.slice(1).map((p, i): Run => [path[i]!, p]);
  const isCurve = path.length >= CURVE;
  const long = ([a, b]: Run) => Math.hypot(b.x - a.x, b.y - a.y);
  let pieces: { run: Run; at: Point[]; i: number }[];
  if (isCurve) {
    // As if it was straight where its middle is.
    const [a, b] = own[on]!;
    const [all, short] = [own.reduce((sum, run) => sum + long(run), 0), long(own[on]!) || 1];
    const by = { x: ((b.x - a.x) / short) * (all / 2), y: ((b.y - a.y) / short) * (all / 2) };
    const run = [
      { x: half.x - by.x, y: half.y - by.y },
      { x: half.x + by.x, y: half.y + by.y },
    ] as const;
    pieces = [{ run, at: [half], i: on }];
  } else {
    pieces = own.map((run, i) => {
      const middle = { x: (run[0].x + run[1].x) / 2, y: (run[0].y + run[1].y) / 2 };
      return { run, at: i === on ? [half, middle] : [middle], i };
    });
    // The one with the middle of the line first, and then the longest.
    pieces.sort((a, b) => Number(b.i === on) - Number(a.i === on) || long(b.run) - long(a.run));
  }

  let best: Said | null = null;
  let least = Infinity;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  /** Whether nothing is wrong with this place. The first with the least wrong is taken. */
  const tries = (
    p: Point,
    size: { w: number; h: number },
    room: number,
    i: number,
    hides: boolean,
  ) => {
    const box = boxAt(p, size);
    [left, top] = [Math.min(left, box.x), Math.min(top, box.y)];
    [right, bottom] = [Math.max(right, box.x + box.w), Math.max(bottom, box.y + box.h)];
    const through =
      lines.filter((run) => crosses(run, box)).length +
      (isCurve ? 0 : own.filter((run, k) => k !== i && crosses(run, box)).length) +
      words.filter((other) => meets(other, box)).length;
    const wrong =
      (hides ? 5 : 0) + 3 * through + 2 * things(box).filter((b) => meets(b, box)).length;
    if (wrong < least) {
      least = wrong;
      best = { spot: { ...p, room }, box, area: box, wrong };
    }
    return wrong === 0;
  };
  const found = () => {
    for (const { run, at, i } of pieces) {
      const [a, b] = run;
      const length = long(run) || 1;
      const [ux, uy] = [Math.abs(b.x - a.x) / length, Math.abs(b.y - a.y) / length];
      const covers = Math.min(
        ux > 0.001 ? usual.w / ux : Infinity,
        uy > 0.001 ? usual.h / uy : Infinity,
      );
      for (const p of at) {
        const near = Math.min(Math.hypot(p.x - a.x, p.y - a.y), Math.hypot(p.x - b.x, p.y - b.y));
        if (tries(p, usual, LABEL, i, near - covers / 2 < SHOWN)) return;
      }
    }
    for (const isNarrow of [false, true])
      for (const { run, at, i } of pieces) {
        const [a, b] = run;
        const [dx, dy] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
        const p = at.at(-1)!;
        const room = isNarrow ? Math.floor(Math.max(dx, dy) - PAD - 2 * BESIDE) : LABEL;
        if (isNarrow && (dx < dy || room < NARROW || room >= usual.w - PAD)) continue;
        const size = isNarrow ? sized(said, room) : usual;
        if (!size) continue;
        const flat = dx >= dy;
        const off = flat
          ? size.h / 2 + BESIDE + (dx ? (size.w / 2) * (dy / dx) : 0)
          : size.w / 2 + BESIDE + (size.h / 2) * (dx / dy);
        for (const by of flat ? [-off, off] : [off, -off]) {
          const to = flat ? { x: p.x, y: p.y + by } : { x: p.x + by, y: p.y };
          if (tries(to, size, room, i, false)) return;
        }
      }
  };
  found();
  const area = { x: left, y: top, w: right - left, h: bottom - top };
  return { ...best!, area };
}
