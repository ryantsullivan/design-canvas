// Where the bar over a selection goes.
import { common } from '../beside';
import { meets, type Box } from '../geometry';
import type { Size } from '../view';

/** From what is selected, clear of the dots that arrows are drawn from, which only one item has. */
const LIFT = { one: 32, several: 8 };
const EDGE = 8;
/** The dock lies over the bottom of the board. */
const DOCK = 72;
/** Further away than this, it would no longer be seen to belong to what is selected. */
const FAR = 160;
const STEP = 16;
/** Covering something else counts for more than going a little further, and what is selected for most. */
const COVERS = 200;
const ON_IT = 100_000;

/** The corner of the bar for what is selected at `at`: above or below it, wherever it covers none of
 * the `others`, and as near as it can. Where there is no such place it goes beside it, or over the least of
 * them. It covers `own`, what is to be seen of the selection, only when that leaves no room at all. All of
 * it is in the window's own pixels. */
export function barAt(
  size: Size,
  at: Box,
  others: Box[],
  room: Size,
  own: Box[] = [at],
): { left: number; top: number } {
  const lift = own.length > 1 ? LIFT.several : LIFT.one;
  const within = (x: number) => Math.max(EDGE, Math.min(room.w - size.w - EDGE, x));
  const left = within(at.x + at.w / 2 - size.w / 2);
  const above = at.y - size.h - lift;
  const below = at.y + at.h + lift;
  const fits = (y: number) => y >= EDGE && y + size.h <= room.h - DOCK;
  const clear = (start: number, up: boolean): number | null => {
    let y = start;
    while (Math.abs(y - start) <= FAR && fits(y)) {
      const hits = others.filter((b) => meets(b, { x: left, y, ...size }));
      if (hits.length === 0) return y;
      y = up
        ? Math.min(...hits.map((b) => b.y)) - size.h - EDGE
        : Math.max(...hits.map((b) => b.y + b.h)) + EDGE;
    }
    return null;
  };
  const [up, down] = [clear(above, true), clear(below, false)];
  // Anywhere around it or on it. What is selected is covered last of all, and the least of it.
  const lowest = room.h - DOCK - size.h;
  const inside = Math.max(EDGE, Math.min(at.y + 12, lowest));
  const homes = [above, below].filter(fits);
  const usual = homes[0] ?? inside;
  // The dots of one item lie in the room it is given.
  const dots = { x: at.x - lift, y: at.y - lift, w: at.w + 2 * lift, h: at.h + 2 * lift };
  const apart = (b: Box) =>
    Math.max(0, dots.x - b.x - b.w, b.x - dots.x - dots.w) +
    Math.max(0, dots.y - b.y - b.h, b.y - dots.y - dots.h);
  let best = { left, top: usual };
  let least = Infinity;
  /** Tries places at one height. Of a crowded board only what is there is looked at. */
  const consider = (xs: number[], y: number) => {
    const near = (b: Box) => b.y < y + size.h + EDGE && b.y + b.h > y - EDGE;
    let there: { own: Box[]; others: Box[] } | null = null;
    // How far it is from the selection counts in full, and how far from its usual place a little.
    const off = Math.min(...(homes[0] ? homes : [inside]).map((h) => Math.abs(y - h)));
    const all = size.w * size.h;
    next: for (const x of xs) {
      const here = { x, y, ...size };
      let cost = apart(here) + (Math.abs(x - left) + off) / 4;
      if (y !== usual) cost += 1;
      if (cost >= least) continue;
      there ??= { own: own.filter(near), others: others.filter(near) };
      let [mine, theirs, close] = [0, 0, false];
      // No more is added up than it takes to see that it is no better.
      for (const b of there.own) {
        mine += common(here, b);
        if (mine > 0 && cost + ON_IT + (mine / all) * ON_IT >= least) continue next;
      }
      for (const b of there.others) {
        theirs += common(here, b);
        if (theirs > 0 && cost + COVERS + (theirs / all) * 1000 >= least) continue next;
        close ||= b.x < x + size.w + EDGE && b.x + b.w > x - EDGE;
      }
      if (mine > 0) cost += ON_IT + (mine / all) * ON_IT;
      else if (meets(dots, here)) cost += COVERS;
      if (theirs > 0) cost += COVERS + (theirs / all) * 1000;
      // Not right against something either, where there is a place that is not.
      else if (close) cost += EDGE * 2;
      if (cost < least) [best, least] = [{ left: x, top: y }, cost];
    }
  };
  const [first, last] = [within(at.x - size.w - lift), within(at.x + at.w + lift)];
  const xs = [left, within(at.x), within(at.x + at.w - size.w), last];
  // All over a large selection, places further apart say as much.
  const wide = Math.max(STEP, (last - first) / 40);
  for (let x = first; x < last; x += wide) xs.push(x);
  const ys = [...homes, ...[up, down].filter((y) => y !== null), inside];
  const bottom = Math.min(lowest, below + FAR);
  const top = Math.max(EDGE, above - FAR);
  const high = Math.max(STEP, (bottom - top) / 30);
  for (let y = top; y <= bottom; y += high) ys.push(y);
  for (const y of ys) consider(xs, y);
  return best;
}
