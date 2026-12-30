// Where a toolbar goes beside what it is about.
import { meets, type Point } from './geometry';
import type { Box } from './protocol';
import type { Size } from './view';

/** How far from its usual place it may go for free room, and in what steps, in pixels of the screen. */
const REACH = 160;
const STEP = 8;
/** More than any distance, so what lies in the way decides first. */
const COVERS = 300;
const ON_IT = 2000;
const HIDES = 5000;
/** More than anything that is only in the way, and less than a place where it could not be used. */
const SPOILS = 1000;

/** How much of the two boxes is the same. */
export const common = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

interface Beside {
  /** How far from `box` it goes. */
  lift: number;
  /** Whether it may go below. */
  below?: boolean;
  /** How much further above it may go before it goes below. */
  further?: number;
  inTheWay: Box[];
  /** What it goes elsewhere for, onto anything else: cards and bars with buttons of their own. */
  keepOff?: Box[];
  /** What the person came to see. It lies on that only when there is no other place. */
  wanted?: Box[];
  /** The name of what it is about, which counts for more than anything else in the way. */
  name?: Box;
}

/**
 * The top left corner for a toolbar of `size` about `box`: above it, below it when there is no room,
 * and otherwise the nearest place that covers neither it nor what is `inTheWay`, when there is one.
 * Everything is in pixels of the screen, and `room` is what may be used of it.
 */
export function beside(
  box: Box,
  size: Size,
  room: Box,
  { lift, below = true, further = STEP * 2, inTheWay, keepOff = [], wanted = [], name }: Beside,
): Point {
  // One that is wider than the room runs over it on the right.
  const [w, h] = [Math.min(size.w, room.w), size.h];
  const clampX = (x: number) => Math.max(room.x, Math.min(x, room.x + room.w - w));
  const clampY = (y: number) => Math.max(room.y, Math.min(y, room.y + room.h - h));
  const middle = clampX(box.x + box.w / 2 - w / 2);
  const over = box.y - h - lift;
  const under = box.y + box.h + lift;

  let best: { at: Point; cost: number } | null = null;
  const consider = (x: number, y: number, cost: number) => {
    if (x < room.x || y < room.y || x + w > room.x + room.w || y + h > room.y + room.h) return;
    if (best && cost >= best.cost) return;
    const here = { x, y, w, h };
    if (meets(here, box)) cost += ON_IT;
    if (keepOff.some((b) => meets(here, b))) cost += HIDES;
    if (wanted.some((b) => meets(here, b))) cost += SPOILS;
    if (name && meets(here, name)) cost += ON_IT + COVERS;
    const covered = inTheWay.reduce((sum, b) => sum + common(here, b), 0);
    if (covered > 0) cost += COVERS + Math.min(COVERS, covered / 20);
    if (!best || cost < best.cost) best = { at: { x, y }, cost };
  };
  const across: [number, number][] = [
    [middle, 0],
    [clampX(box.x), 6],
    [clampX(box.x + box.w - w), 6],
  ];
  for (let far = 0; far <= REACH; far += STEP)
    for (const [x, more] of across) {
      consider(x, over - far, far + more);
      if (below) consider(x, under + far, far + more + further);
    }
  // Beside it, level with its top or as near to that as there is room.
  for (let far = 0; far <= REACH; far += STEP)
    for (const y of [clampY(box.y) - far, clampY(box.y) + far])
      for (const x of [box.x - w - lift, box.x + box.w + lift]) consider(x, y, far + STEP * 5);
  // It fills the view, so the toolbar lies on it, where the least is in the way.
  if (!best || (best as { cost: number }).cost >= ON_IT)
    for (let y = clampY(box.y + 12); y <= room.y + room.h - h; y += STEP)
      for (const [x, more] of across)
        consider(x, y, Math.min(COVERS - 10, (y - room.y) / 4) + more);
  return (best as { at: Point } | null)?.at ?? { x: middle, y: clampY(box.y + 12) };
}
