// Where the dots beside an item are, from which an arrow is drawn.
import { contains, meets, type Box, type Point } from '../geometry';
import { toScreen, type Size, type View } from '../view';
import { canHoldArrow } from './editor';
import { boundTo, boxOf, type Item, type ItemSide } from './items';
import type { Lines } from './lines';
import { AWAY, distanceTo, isOn, middle, outline, touch } from './shapes';

const SIDES: ItemSide[] = ['top', 'right', 'bottom', 'left'];
/** From the item, or closer by where there is little room. */
const FAR = [20, 10];
/** From the middle of a side, for one that has an arrow there already. */
const ALONG = [0, 24, -24, 40, -40, 14, -14];
const SIZE = 10;
/** From an arrow, clear of the widest part of its head. */
const CLEAR = 12;

export interface Dot {
  side: ItemSide;
  /** On the screen, as all here. */
  at: Point;
  close: boolean;
}

/** The places of the dots: on no other item and no arrow. A side without such a place has none. */
export function dotsBeside(
  item: Item,
  order: Item[],
  lines: Pick<Lines, 'known' | 'of'>,
  view: View,
  room: Size,
): Dot[] {
  const own = boxOf(item);
  const box = toScreen(view, own);
  const reach = FAR[0]! + CLEAR;
  const around = { x: box.x - reach, y: box.y - reach, w: box.w + 2 * reach, h: box.h + 2 * reach };
  if (!meets(around, { x: 0, y: 0, ...room })) return [];
  const near: Box[] = [];
  const paths: Point[][] = [];
  const toPoint = (p: Point): Point => {
    const { x, y } = toScreen(view, { ...p, w: 0, h: 0 });
    return { x, y };
  };
  // An item with a great many arrows is not held up by them.
  const until = performance.now() + 8;
  for (const other of order) {
    if (other === item) continue;
    if (other.type === 'arrow') {
      // Its own arrows have moved along with it, maybe before they were drawn again.
      const line = boundTo(other).includes(item.id)
        ? lines.of(other, until)
        : lines.known(other.id);
      if (line?.path && line.area && meets(toScreen(view, line.area), around))
        paths.push(line.path.map(toPoint));
    } else if (canHoldArrow(other)) {
      const b = boxOf(other);
      // One that it lies on is no neighbor.
      if (!contains(b, middle(own)) && meets(toScreen(view, b), around))
        near.push(toScreen(view, b));
    }
  }
  const edge = outline(item).map(toPoint);
  edge.push(edge[0]!);
  return SIDES.flatMap((side) => {
    const from = toPoint(touch(item, side));
    const way = AWAY[side];
    const half = (way.x ? box.h : box.w) / 2 - SIZE;
    const free = (at: Point) => {
      const dot = { x: at.x - SIZE / 2, y: at.y - SIZE / 2, w: SIZE, h: SIZE };
      return !near.some((b) => meets(b, dot));
    };
    for (const along of ALONG) {
      if (Math.abs(along) > Math.max(0, half)) continue;
      for (const far of FAR) {
        const at = {
          x: from.x + way.x * far + Math.abs(way.y) * along,
          y: from.y + way.y * far + Math.abs(way.x) * along,
        };
        // The side of a triangle goes outward, so along it there may be the shape itself.
        const out = !along || (!isOn(item, at, box) && distanceTo(edge, at) >= SIZE);
        if (!out || !free(at)) continue;
        if (paths.some((path) => distanceTo(path, at) < CLEAR)) continue;
        return [{ side, at, close: far < FAR[0]! }];
      }
    }
    // Where an arrow leaves no room on a small item, the dot is better on it than nowhere.
    for (const far of FAR) {
      const at = { x: from.x + way.x * far, y: from.y + way.y * far };
      if (free(at)) return [{ side, at, close: far < FAR[0]! }];
    }
    return [];
  });
}
