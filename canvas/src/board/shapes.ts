// The outlines of what is on a board: what is drawn, what a press lands on, and where an arrow ends.
import { contains, meets, type Box, type Point } from '../geometry';
import { boxOf, type Item, type ItemSide } from './items';

const ROUND = 36;

/** The corners of an item's outline, in order. A curve is many short sides. */
export function outline(item: Item, box: Box = boxOf(item)): Point[] {
  const { x, y, w, h } = box;
  const at = (places: [number, number][]) =>
    places.map(([a, b]) => ({ x: x + a * w, y: y + b * h }));
  switch (item.type === 'shape' ? item.shape : undefined) {
    case 'ellipse':
      return Array.from({ length: ROUND }, (_, i) => {
        const turn = (i / ROUND) * 2 * Math.PI;
        return { x: x + (w / 2) * (1 + Math.cos(turn)), y: y + (h / 2) * (1 + Math.sin(turn)) };
      });
    case 'diamond':
      return at([
        [0.5, 0],
        [1, 0.5],
        [0.5, 1],
        [0, 0.5],
      ]);
    case 'triangle':
      return at([
        [0.5, 0],
        [1, 1],
        [0, 1],
      ]);
    case 'parallelogram':
      return at([
        [0.2, 0],
        [1, 0],
        [0.8, 1],
        [0, 1],
      ]);
    case 'hexagon':
      return at([
        [0.2, 0],
        [0.8, 0],
        [1, 0.5],
        [0.8, 1],
        [0.2, 1],
        [0, 0.5],
      ]);
    default:
      return at([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]);
  }
}

/** The part of an item's box that its words have. */
export function room(item: Item, box: Box = boxOf(item)): Box {
  const inset = item.type === 'text' ? 0 : 16;
  const [across, down] =
    item.type !== 'shape'
      ? [1, 1]
      : item.shape === 'diamond' || item.shape === 'triangle'
        ? [0.5, 0.5]
        : item.shape === 'ellipse'
          ? [0.7, 0.7]
          : item.shape === 'parallelogram' || item.shape === 'hexagon'
            ? [0.75, 1]
            : item.shape === 'cylinder'
              ? [1, 0.7]
              : [1, 1];
  const [w, h] = [box.w * across, box.h * down];
  // The widest part of a triangle is at its foot.
  const low = item.shape === 'triangle' ? box.h - h : (box.h - h) / 2;
  return {
    x: box.x + (box.w - w) / 2 + inset,
    y: box.y + low + inset,
    w: Math.max(0, w - 2 * inset),
    h: Math.max(0, h - 2 * inset),
  };
}

/** Where a line from the middle of an outline towards `to` leaves it. */
export function leaves(points: Point[], from: Point, to: Point): Point {
  const d = { x: to.x - from.x, y: to.y - from.y };
  let best = Infinity;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    const side = { x: b.x - a.x, y: b.y - a.y };
    const cross = d.x * side.y - d.y * side.x;
    if (Math.abs(cross) < 1e-9) return;
    const along = ((a.x - from.x) * side.y - (a.y - from.y) * side.x) / cross;
    const on = ((a.x - from.x) * d.y - (a.y - from.y) * d.x) / cross;
    if (along > 0 && on >= -1e-9 && on <= 1 + 1e-9) best = Math.min(best, along);
  });
  return Number.isFinite(best) ? { x: from.x + d.x * best, y: from.y + d.y * best } : from;
}

export const AWAY: Record<ItemSide, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

export const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Where an arrow on one side of an item touches it: straight out from the middle. */
export function touch(item: Item, side: ItemSide, box: Box = boxOf(item)): Point {
  const from = middle(box);
  const way = AWAY[side];
  return leaves(outline(item, box), from, { x: from.x + way.x, y: from.y + way.y });
}

/** Whether a press at `p` is on the item. */
export function isOn(item: Item, p: Point, box: Box = boxOf(item)): boolean {
  if (!contains(box, p)) return false;
  const points = outline(item, box);
  if (points.length === 4 && item.shape !== 'diamond' && item.shape !== 'parallelogram')
    return true;
  let inside = false;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  });
  return inside;
}

/** Whether a box is wholly on one of the items given, on none of them, or partly on one. */
export function lies(b: Box, on: Iterable<readonly [Item, Box]>): 'on' | 'off' | 'across' {
  let found: 'off' | 'across' = 'off';
  for (const [item, box] of on) {
    if (!meets(box, b)) continue;
    let [hits, all] = [0, 0];
    for (const across of [0, 0.25, 0.5, 0.75, 1])
      for (const down of [0, 0.5, 1]) {
        all++;
        if (isOn(item, { x: b.x + across * b.w, y: b.y + down * b.h }, box)) hits++;
      }
    if (hits === all) return 'on';
    // One that is smaller than the box can lie between those places.
    if (hits > 0 || contains(b, middle(box))) found = 'across';
  }
  return found;
}

/** How far `p` is from the line through `points`. */
export function distanceTo(points: Point[], p: Point): number {
  let least = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const d = { x: b.x - a.x, y: b.y - a.y };
    const length = d.x * d.x + d.y * d.y;
    const t = length ? ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / length : 0;
    const on = Math.max(0, Math.min(1, t));
    least = Math.min(least, Math.hypot(p.x - a.x - on * d.x, p.y - a.y - on * d.y));
  }
  return least;
}
