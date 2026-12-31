// The lines of a board's arrows, kept until something near them changes. Finding one takes a moment,
// so a large board finds them a few at a time and draws the others straight until then.
import { meets, type Box, type Point } from '../geometry';
import { boundTo, boxOf, isTwin, type Item, type Items, type ItemSide } from './items';
import { halfway, isOver, LABEL, placeWords, type Said, type Spot } from './label';
import { apart, branchOf, placed, routeOf, stemOf, type Run } from './route';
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
  /** The side of the parent that it leaves with the lines to other children. */
  stem: ItemSide | null;
  at: number;
}

/** Where the words on a line stand. They belong to that line, so one with other words is another. */
const words = new WeakMap<Point[], Said>();

/** Where the words of the arrow with this line go. */
export const spotOn = (path: Point[]): Spot =>
  words.get(path)?.spot ?? { ...halfway(path), room: LABEL };
const saidOn = (path: Point[] | null | undefined): Box[] => {
  const on = path && words.get(path);
  return on ? [on.box] : [];
};

const around = (a: Box, b: Box | undefined): Box => {
  if (!b) return a;
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  const [right, bottom] = [Math.max(a.x + a.w, b.x + b.w), Math.max(a.y + a.h, b.y + b.h)];
  return { x, y, w: right - x, h: bottom - y };
};

/** How long a line is, in whole pixels. */
const lengthOf = (path: Point[]) =>
  Math.round(
    path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y), 0),
  );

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

const isSame = (a: Point[] | null, b: Point[] | null) => {
  if (a === b) return true;
  if (!a || a.length !== b?.length) return false;
  const [on, now] = [words.get(a)?.box, words.get(b)?.box];
  const stays =
    on === now ||
    (!!on && !!now && on.x === now.x && on.y === now.y && on.w === now.w && on.h === now.h);
  return stays && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y);
};

/** After all that are led from a decision. */
const LATER = 1e9;

const isAnswer = (items: Items, { from }: Item): boolean => {
  const at = from?.item === undefined ? undefined : items.get(from.item);
  return at?.type === 'shape' && at.shape === 'diamond';
};

/** Whether an arrow goes on as people read: down to what lies lower, and else to the right. What is far more to
 * one side than it is lower lies beside it. */
function goesOn(items: Items, arrow: Item, boxes?: Map<string, Box>): boolean {
  const [a, b] = [placed(items, arrow.from, boxes)?.box, placed(items, arrow.to, boxes)?.box];
  if (!a || !b) return true;
  const { x, y } = apart(a, b);
  const [m, n] = [middle(a), middle(b)];
  return y > 0 && 2 * y >= x ? n.y >= m.y : n.x >= m.x;
}

/** Whether `b` was there before `a`, of two between the same items: the lower one, and where neither is, the
 * one that goes on and does not lead back. */
function isAfterTwin(items: Items, a: Item, b: Item, boxes?: Map<string, Box>): boolean {
  const by =
    (a.z ?? 0) - (b.z ?? 0) || Number(goesOn(items, b, boxes)) - Number(goesOn(items, a, boxes));
  return by > 0 || (by === 0 && a.id > b.id);
}

/** How far apart the two ends of an arrow are, and more for one that is not an answer of a decision, or that
 * has a twin before it. */
function long(items: Items, arrow: Item, isBack: boolean, boxes?: Map<string, Box>): number {
  const [a, b] = [placed(items, arrow.from, boxes)?.box, placed(items, arrow.to, boxes)?.box];
  if (!a || !b) return 0;
  const { x, y } = apart(a, b);
  const isFirst = isAnswer(items, arrow) && !isBack;
  return x + y + (isFirst ? 0 : LATER);
}

/** What an arrow goes around: everything but sections, arrows, strokes and stickers. */
const isInWay = (item: Item) => !['section', 'arrow', 'stroke', 'sticker'].includes(item.type);

/** The most lines between other items that one keeps off. */
const OTHERS = 24;

/** An arrow with what says when its line is found, and where that can be. */
interface Ranked {
  item: Item;
  far: number;
  /** How many twins it has before it. */
  back: number;
  reach: Box | null;
}

const isBefore = (a: Ranked, b: Ranked) =>
  (a.far - b.far || a.back - b.back || (a.item.id < b.item.id ? -1 : 1)) < 0;

/** Around both ends of an arrow, with room for the ways between them. */
function reachOf(items: Items, arrow: Item, boxes?: Map<string, Box>): Box | null {
  const [a, b] = [placed(items, arrow.from, boxes)?.box, placed(items, arrow.to, boxes)?.box];
  if (!a || !b) return null;
  const all = around(a, b);
  return { x: all.x - NEAR, y: all.y - NEAR, w: all.w + 2 * NEAR, h: all.h + 2 * NEAR };
}

const isElbow = ({ route }: Item) => route !== 'curved' && route !== 'straight';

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
    this.cells = this.arrows = this.reaches = null;
    this.ranks.clear();
    this.prior.clear();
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

  /** The lines worked out for one place of what is dragged, and the arrows on that. */
  private dragged: {
    boxes: Map<string, Box>;
    paths: Map<string, [Item, Point[] | null]>;
    ranks: Map<string, Ranked>;
    moved: Item[];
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
    const many = boxes.size > 30;
    // It keeps off the same arrows as it will once it is dropped, where they are then.
    if (this.dragged?.boxes !== boxes) {
      const ids = new Set(
        many ? [] : [...boxes.keys()].flatMap((id) => this.linked().get(id) ?? []),
      );
      const moved = [...ids].map((id) => this.items.get(id)!);
      this.dragged = { boxes, paths: new Map(), ranks: new Map(), moved };
    }
    const { paths } = this.dragged;
    // The board is drawn again at the same place too, as when a picture comes in.
    const before = paths.get(arrow.id);
    if (before?.[0] === arrow) return before[1];
    const stays = (other: Item) => !boundTo(other).some((on) => boxes.has(on));
    const pathOf = (other: Item) =>
      stays(other) ? (this.kept.get(other.id)?.path ?? null) : this.moving(other, boxes, extra);
    const items = new Map(ends);
    const stem = many ? null : this.stem(arrow, boxes);
    const off = many ? [] : this.before(arrow, boxes, items);
    const lines = off.map(pathOf);
    const around = many ? () => [] : inWay;
    const path = this.found(arrow, items, around, off, lines, stem, boxes);
    // Also when it has none, since those after it ask again.
    paths.set(arrow.id, [arrow, path]);
    return path;
  }

  /** The line of an arrow that keeps off `lines`, those of `off`, with a place for its words. */
  private found(
    arrow: Item,
    items: Items,
    inWay: (run: Box, but: (string | undefined)[]) => Box[],
    off: Item[],
    lines: (Point[] | null)[],
    stem: ItemSide | null,
    boxes?: Map<string, Box>,
  ): Point[] | null {
    // Those to other children begin on the same stem.
    const others = lines.filter((_, i) => !stem || off[i]!.from?.item !== arrow.from?.item);
    const [busy, texts] = [runsOf(others), lines.flatMap(saidOn)];
    const branch = stem && branchOf(arrow, items, inWay, boxes, busy, texts, stem);
    const route = (one: Item) => routeOf(one, items, inWay, boxes, runsOf(lines), texts);
    let path = branch || route(arrow);
    const lies = (id: string) => isInWay(items.get(id) ?? this.items.get(id) ?? arrow);
    const moved = [...(boxes ?? [])].flatMap(([id, box]) => (lies(id) ? [box] : []));
    const things = (box: Box) => [...inWay(box, []), ...moved.filter((b) => meets(b, box))];
    let said = placeWords(arrow, path, things, runsOf(lines), texts);
    if (said && !branch && path && this.isShort(arrow, items, path, said, boxes)) {
      // Between two that are beside each other there is no room for the words, but there is below or above.
      const near = path;
      for (const side of ['bottom', 'top'] as const) {
        const { from, to } = arrow;
        const way = route({ ...arrow, from: { ...from!, side }, to: { ...to!, side } });
        const there = placeWords(arrow, way, things, runsOf(lines), texts);
        if (!there) continue;
        // What this way goes around can move, and make it the better one.
        const area = around(around(said.area, there.area), areaOf(way!));
        const isBetter =
          there.wrong - said.wrong || (path === near ? 0 : lengthOf(way!) - lengthOf(path!));
        if (isBetter < 0) [path, said] = [way, there];
        said = { ...said, area };
      }
    }
    if (path && said) words.set(path, said);
    return path;
  }

  /** Whether a line goes straight from one item to the next and is too short for its words, which hide some of
   * what the items say. The sides that it was drawn between face each other then, and give way. */
  private isShort(
    { from, to, route }: Item,
    items: Items,
    path: Point[],
    { box }: Said,
    boxes?: Map<string, Box>,
  ): boolean {
    if (route === 'straight' || route === 'curved' || path.length !== 2) return false;
    if (!from?.item || !to?.item) return false;
    const [a, b] = path as [Point, Point];
    if (Math.abs(a.y - b.y) > Math.abs(a.x - b.x)) return false;
    const [one, other] = [placed(items, from, boxes)!.box, placed(items, to, boxes)!.box];
    return !meets(one, other) && isOver(box, [one, other]);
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

  /** The side by which an arrow leaves the parent of several children, with the lines to those. */
  private stem(arrow: Item, boxes?: Map<string, Box>): ItemSide | null {
    const parent = arrow.from?.item;
    const at = parent === undefined ? undefined : this.items.get(parent);
    // The answers of a decision have corners of their own.
    if (!at || (at.type === 'shape' && at.shape === 'diamond')) return null;
    // One whose end is being dragged goes by where that is now.
    const linked = (id: string): Item[] => {
      const all = (this.linked().get(id) ?? []).map((one) => this.items.get(one)!);
      if (this.items.get(arrow.id) === arrow) return all;
      const others = all.filter((one) => one.id !== arrow.id);
      return boundTo(arrow).includes(id) ? [...others, arrow] : others;
    };
    const child = (one: Item): Box | null => {
      const [from, to] = [one.from, one.to];
      if (from?.item !== parent || !to?.item || to.item === parent) return null;
      if (!isElbow(one) || from?.side || to.side) return null;
      const into = linked(to.item).filter((other) => other.to?.item === to.item);
      return into.length === 1 ? (placed(this.items, to, boxes)?.box ?? null) : null;
    };
    const own = child(arrow);
    if (!own) return null;
    const children = linked(parent!).flatMap((one) => child(one) ?? []);
    return children.length < 2 ? null : stemOf(boxes?.get(parent!) ?? boxOf(at), own, children);
  }

  private ranks = new Map<string, Ranked>();
  private rank(item: Item, boxes?: Map<string, Box>, items = this.items): Ranked {
    const ranks = boxes ? this.dragged!.ranks : this.ranks;
    let rank = ranks.get(item.id);
    if (rank?.item !== item) {
      const reach = reachOf(items, item, boxes);
      const on = (this.linked().get(item.from?.item ?? '') ?? []).map((id) => this.items.get(id)!);
      const back = on.filter((o) => isTwin(item, o) && isAfterTwin(items, item, o, boxes)).length;
      ranks.set(item.id, (rank = { item, far: long(items, item, back > 0, boxes), back, reach }));
    }
    return rank;
  }

  /** The arrows that can be in each part of the board, and those that can be in very many. */
  private reaches: { cells: Map<string, Item[]>; wide: Item[] } | null = null;
  private near(reach: Box): Set<Item> {
    if (!this.reaches) {
      this.reaches = { cells: new Map(), wide: [] };
      for (const item of this.items.values()) {
        const box = item.type === 'arrow' && this.rank(item).reach;
        if (!box) continue;
        if ((box.w / CELL) * (box.h / CELL) > 40) this.reaches.wide.push(item);
        else
          for (const key of keysOf(box)) {
            const cell = this.reaches.cells.get(key);
            if (cell) cell.push(item);
            else this.reaches.cells.set(key, [item]);
          }
      }
    }
    const { cells, wide } = this.reaches;
    const all = new Set(wide);
    if ((reach.w / CELL) * (reach.h / CELL) > cells.size)
      for (const cell of cells.values()) for (const item of cell) all.add(item);
    else for (const key of keysOf(reach)) for (const item of cells.get(key) ?? []) all.add(item);
    return all;
  }

  /**
   * The arrows near this one that are found before it, which it keeps off: the answers of a decision, which each
   * need a corner, and then those between things that are nearer to each other, since they have the least
   * choice. That goes by the board alone, so a board looks the same however it came to be as it is. The engine
   * does the same.
   */
  private before(arrow: Item, boxes?: Map<string, Box>, ends?: Items): Item[] {
    const known = boxes ? undefined : this.prior.get(arrow.id);
    if (known) return known;
    const isThere = this.items.has(arrow.id);
    // One that is not on the board yet, such as a copy, comes last.
    const own = this.rank(arrow, boxes, ends ?? this.items);
    const bound = boundTo(arrow);
    const linked = bound.flatMap((id) =>
      (this.linked().get(id) ?? []).map((i) => this.items.get(i)!),
    );
    const moves = (item: Item) => !!boxes && boundTo(item).some((id) => boxes.has(id));
    const all = new Set(linked);
    if (own.reach) for (const item of this.near(own.reach)) all.add(item);
    for (const item of boxes ? this.dragged!.moved : []) all.add(item);
    all.delete(arrow);
    const first: Ranked[] = [];
    const others: Ranked[] = [];
    for (const item of all) {
      if (item.id === arrow.id) continue;
      const rank = moves(item) ? this.rank(item, boxes) : this.rank(item);
      if (isThere && !isBefore(rank, own)) continue;
      if (boundTo(item).some((id) => bound.includes(id))) first.push(rank);
      else if (own.reach && rank.reach && meets(own.reach, rank.reach)) others.push(rank);
    }
    others.sort((a, b) => (isBefore(a, b) ? -1 : 1));
    const found = [...first, ...others.slice(-OTHERS)]
      .sort((a, b) => (isBefore(a, b) ? -1 : 1))
      .map((rank) => rank.item);
    if (!boxes) this.prior.set(arrow.id, found);
    return found;
  }
  private prior = new Map<string, Item[]>();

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
      const stem = this.stem(one);
      const was = this.kept.get(one.id);
      if (
        was?.stem === stem &&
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
      const found = this.found(one, this.items, this.inWay, before, off, stem);
      // The same line stays the same, so that nothing is found again for it.
      const path = was && isSame(was.path, found) ? was.path : found;
      const area = path ? around(areaOf(path), words.get(path)?.area) : { x: 0, y: 0, w: 0, h: 0 };
      this.kept.set(one.id, { arrow: one, path, area, off, stem, at: this.at });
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
