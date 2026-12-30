// The lines of a board's arrows, kept until something near them changes. Finding one takes a moment,
// so a large board finds them a few at a time and draws the others straight until then.
import { meets, type Box, type Point } from '../geometry';
import { boundTo, boxOf, type Item, type Items } from './items';
import { placed, routeOf, wordsOn, type Run } from './route';
import { middle } from './shapes';

const CELL = 400;
/** An item this near a line may change the way it takes. */
const NEAR = 48;

interface Kept {
  arrow: Item;
  path: Point[] | null;
  area: Box;
  /** The lines that it keeps off, as they were when it was found, and when that was last looked at. */
  off: (Point[] | null)[];
  /** The words on those lines. */
  said: string;
  at: number;
}

/** The smallest box around a line, with room for what is beside it. */
function areaOf(path: Point[]): Box {
  let [x, y, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of path) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  return { x: x - NEAR, y: y - NEAR, w: right - x + 2 * NEAR, h: bottom - y + 2 * NEAR };
}

const isSame = (a: Point[] | null, b: Point[] | null) =>
  a === b ||
  (!!a && a.length === b?.length && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y));

/** After all that are led from a decision. */
const LATER = 1e9;

/** How far apart the two ends of an arrow are, and more for one that is not an answer of a decision. */
function long(items: Items, arrow: Item, boxes?: Map<string, Box>): number {
  const [a, b] = [placed(items, arrow.from, boxes)?.box, placed(items, arrow.to, boxes)?.box];
  if (!a || !b) return 0;
  const across = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
  const down = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
  const from = arrow.from?.item === undefined ? undefined : items.get(arrow.from.item);
  const answers = from?.type === 'shape' && from.shape === 'diamond';
  return Math.max(0, across) + Math.max(0, down) + (answers ? 0 : LATER);
}

/** What an arrow goes around: everything but sections, arrows, strokes and stickers. */
const isInWay = (item: Item) => !['section', 'arrow', 'stroke', 'sticker'].includes(item.type);

/** The arrows on an item, in the order in which their lines are found. */
type Order = Map<string, Item[]>;

export class Lines {
  private items: Items = new Map();
  private kept = new Map<string, Kept>();
  private cells: Map<string, Item[]> | null = null;
  /** Goes up with each change. */
  private at = 0;

  /** Take the items as they are now, and forget the lines that what changed may have touched. */
  update(items: Items) {
    const was = this.items;
    if (items === was) return;
    this.items = items;
    const changed: { id: string; boxes: Box[] }[] = [];
    const note = (id: string, a: Item | undefined, b: Item | undefined) => {
      if (a === b) return;
      const boxes = [a, b].flatMap((i) => (i && isInWay(i) ? [boxOf(i)] : []));
      changed.push({ id, boxes });
    };
    for (const [id, item] of items) note(id, was.get(id), item);
    for (const [id, item] of was) if (!items.has(id)) note(id, item, undefined);
    if (changed.length === 0) return;
    this.cells = this.arrows = null;
    this.order = new Map();
    this.waits.clear();
    this.at++;
    const ids = new Set(changed.map((c) => c.id));
    const boxes = changed.flatMap((c) => c.boxes);
    for (const [id, k] of this.kept)
      if (
        ids.has(id) ||
        boundTo(k.arrow).some((on) => ids.has(on)) ||
        boxes.some((b) => meets(b, k.area))
      )
        this.kept.delete(id);
  }

  private inWay = (run: Box, but: (string | undefined)[]): Box[] => {
    if (!this.cells) {
      this.cells = new Map();
      for (const item of this.items.values())
        if (isInWay(item))
          for (const key of keysOf(boxOf(item))) {
            const cell = this.cells.get(key);
            if (cell) cell.push(item);
            else this.cells.set(key, [item]);
          }
    }
    const met = new Set<Item>();
    for (const key of keysOf(run))
      for (const item of this.cells.get(key) ?? [])
        if (!but.includes(item.id) && meets(boxOf(item), run)) met.add(item);
    return [...met].map((item) => this.boxOf(item));
  };

  /** One box for each item, so that the same item is the same box. */
  private boxes = new WeakMap<Item, Box>();
  private boxOf(item: Item): Box {
    let box = this.boxes.get(item);
    if (!box) this.boxes.set(item, (box = boxOf(item)));
    return box;
  }

  /** The lines worked out for one place of what is dragged. */
  private dragged: {
    boxes: Map<string, Box>;
    paths: Map<string, [Item, Point[] | null]>;
    order: Order;
  } | null = null;

  /** The line of an arrow while the items in `boxes` are being moved there. */
  moving(arrow: Item, boxes: Map<string, Box>, extra: Item[] = []): Point[] | null {
    const inWay = (run: Box, but: (string | undefined)[]) =>
      this.inWay(run, [...but, ...boxes.keys()]);
    // The items at its ends, which may be copies that are not there yet.
    const ends = boundTo(arrow).flatMap((id) => {
      const item = extra.find((i) => i.id === id) ?? this.items.get(id);
      return item ? [[id, item] as const] : [];
    });
    // It keeps off the same arrows as it will once it is dropped, where they are then.
    if (this.dragged?.boxes !== boxes) this.dragged = { boxes, paths: new Map(), order: new Map() };
    const { paths, order } = this.dragged;
    // The board is drawn again at the same place too, as when a picture comes in.
    const before = paths.get(arrow.id);
    if (before?.[0] === arrow) return before[1];
    const stays = (id: string) => {
      const other = this.items.get(id);
      return !other || !boundTo(other).some((on) => boxes.has(on));
    };
    const pathOf = (other: Item) =>
      stays(other.id) ? (this.kept.get(other.id)?.path ?? null) : this.moving(other, boxes, extra);
    const many = boxes.size > 30;
    const others = many ? [] : this.before(arrow, order, boxes);
    const lines = others.map(pathOf);
    const words = others.flatMap((other, i) => wordsOn(other, lines[i]!));
    const [on, around] = [new Map(ends), many ? () => [] : inWay];
    const path = routeOf(arrow, on, around, boxes, runsOf(lines), words);
    // Also when it has none, since those after it ask again.
    paths.set(arrow.id, [arrow, path]);
    return path;
  }

  /** The arrows on each item. */
  private arrows: Map<string, string[]> | null = null;
  private linked(): Map<string, string[]> {
    if (this.arrows) return this.arrows;
    this.arrows = new Map();
    for (const item of this.items.values())
      if (item.type === 'arrow')
        for (const id of boundTo(item)) {
          const all = this.arrows.get(id);
          if (all) all.push(item.id);
          else this.arrows.set(id, [item.id]);
        }
    return this.arrows;
  }

  /**
   * The arrows on one of the same items that are found before this one, which keeps off them: the answers
   * of a decision, which each need a corner, and then those between things that are nearer to each other,
   * since they have the least choice. That goes by the board alone, so
   * a board looks the same however it came to be as it is. The engine does the same.
   */
  private before(arrow: Item, order = this.order, boxes?: Map<string, Box>): Item[] {
    // One that is on both of the same items counts twice.
    return boundTo(arrow).flatMap((on) => {
      let all = order.get(on);
      if (!all) {
        const far = (this.linked().get(on) ?? []).map((id) => {
          const item = this.items.get(id)!;
          return { item, far: long(this.items, item, boxes) };
        });
        far.sort((a, b) => a.far - b.far || (a.item.id < b.item.id ? -1 : 1));
        order.set(on, (all = far.map((a) => a.item)));
      }
      const at = all.findIndex((other) => other.id === arrow.id);
      // One that is not on the board yet, such as a copy, comes last.
      return at < 0 ? all : all.slice(0, at);
    });
  }
  private order: Order = new Map();

  /** What each arrow without a line yet was last seen to wait for. */
  private waits = new Map<string, Item>();

  /** Whether the line of an arrow is as the board is now. Until then it finds it, and those before it. */
  private settle(arrow: Item, until: number): boolean {
    const isNow = (item: Item) => this.kept.get(item.id)?.at === this.at;
    const wait = this.waits.get(arrow.id);
    if (wait && !isNow(wait) && performance.now() > until) return false;
    const todo = [arrow];
    while (todo.length > 0) {
      const one = todo.at(-1)!;
      const before = isNow(one) ? [] : this.before(one);
      const first = before.filter((other) => !isNow(other));
      if (first.length > 0) {
        // The first of all goes on top, so that those after it find it done.
        todo.push(...first.reverse());
        continue;
      }
      todo.pop();
      if (isNow(one)) continue;
      const off = before.map((other) => this.kept.get(other.id)!.path);
      const said = before.map((other) => other.text ?? '').join('\n');
      const was = this.kept.get(one.id);
      if (
        was?.said === said &&
        was.off.length === off.length &&
        was.off.every((path, i) => path === off[i])
      ) {
        was.at = this.at;
        continue;
      }
      if (performance.now() > until) {
        this.waits.set(arrow.id, one);
        return false;
      }
      const words = before.flatMap((other, i) => wordsOn(other, off[i]!));
      const found = routeOf(one, this.items, this.inWay, undefined, runsOf(off), words);
      // The same line stays the same, so that nothing is found again for it.
      const path = was && isSame(was.path, found) ? was.path : found;
      const area = path ? areaOf(path) : { x: 0, y: 0, w: 0, h: 0 };
      this.kept.set(one.id, { arrow: one, path, area, off, said, at: this.at });
    }
    return true;
  }

  /** Whether the line of an arrow is found already, so that it takes no time. */
  ready(arrow: Item): boolean {
    return this.settle(arrow, -1);
  }

  known(id: string): Kept | undefined {
    return this.kept.get(id);
  }

  /** The line of an arrow; before `until` it is worked out, and later it is only straight, or as it was. */
  of(arrow: Item, until = Infinity): { path: Point[] | null; area: Box | null; rough: boolean } {
    const isFound = this.settle(arrow, until);
    const known = this.kept.get(arrow.id);
    // One that another change may lead elsewhere stays as it was for now.
    if (known) return { path: known.path, area: known.area, rough: !isFound };
    const [from, to] = [placed(this.items, arrow.from), placed(this.items, arrow.to)];
    const path = from && to ? [middle(from.box), middle(to.box)] : null;
    return { path, area: path && areaOf(path), rough: true };
  }
}

/** The pieces of some lines. */
const runsOf = (paths: (Point[] | null)[]): Run[] =>
  paths.flatMap((path) =>
    // A curve is many short pieces that nothing can run along.
    path && path.length < 12 ? path.slice(1).map((p, i): Run => [path[i]!, p]) : [],
  );

function* keysOf(b: Box): Generator<string> {
  for (let i = Math.floor(b.x / CELL); i <= Math.floor((b.x + b.w) / CELL); i++)
    for (let j = Math.floor(b.y / CELL); j <= Math.floor((b.y + b.h) / CELL); j++)
      yield `${i} ${j}`;
}
