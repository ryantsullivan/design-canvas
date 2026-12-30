// Where the next note goes when notes are written one after another: beside the last one, in rows
// inside a section.
import { holds, meets, type Box, type Point } from '../geometry';
import {
  HEAD,
  MOST,
  PAD,
  SIZES,
  boxOf,
  insideOf,
  movedWith,
  sectionsOf,
  shifted,
  type End,
  type Item,
  type Items,
} from './items';
import { SIZE } from './letters';
import { fitted, pointed, sizeOf } from './words';

/** The space between two notes, and between two shapes, which need some for the arrow. Where there are
 * others of their kind already, theirs is kept instead. */
const GAP = { note: 20, shape: 80 };

export const hasNext = (item: Item): item is Item & { type: 'note' | 'shape' } =>
  item.type === 'note' || item.type === 'shape';

/** The size of the next one: that of `item`, without what only its words gave it. */
function sizeAfter(item: Item): { w: number; h: number } {
  const { w, h } = boxOf(item);
  // One that comes to a point gets wider for its words too.
  if (pointed(item) && w > SIZES.shape.w) {
    const first = boxOf(fitted({ ...item, width: SIZES.shape.w, height: SIZES.shape.h }));
    if (first.w === w && first.h === h) return SIZES.shape;
  }
  const usual = item.type === 'note' ? w : SIZES.shape.h;
  // Words that fill a note without being large there may have made it as high as it is, here or in the engine.
  const full = item.type === 'note' && !isEmpty(item) && sizeOf(item) <= SIZE;
  const grown = h > usual && (full || fitted({ ...item, height: usual }).height === h);
  return { w, h: grown ? usual : h };
}

// Notes that people lay by hand are never quite in line.
const inRow = (a: Box, b: Box) => Math.abs(a.y - b.y) < Math.min(a.h, b.h) / 2;
const inColumn = (a: Box, b: Box) => Math.abs(a.x - b.x) < Math.min(a.w, b.w) / 2;

const isEmpty = (item: Item) => !item.text?.trim();

/** The one that waits to be written after `item`: the next empty note of its section, row by row, or
 * right beside it where there is no section, and the empty shape that its arrow goes to. */
export function emptyAfter(items: Items, item: Item): Item | undefined {
  if (item.type === 'shape') {
    for (const { type, from, to } of items.values()) {
      const other = type === 'arrow' && from?.item === item.id && items.get(to?.item ?? '');
      if (
        other &&
        other.id !== item.id &&
        other.type === 'shape' &&
        isEmpty(other) &&
        !other.locked
      )
        return other;
    }
    return undefined;
  }
  const homes = sectionsOf(items);
  const home = homes.get(item.id);
  const from = boxOf(item);
  let next: { item: Item; box: Box } | undefined;
  for (const other of items.values()) {
    if (other.type !== 'note' || other.id === item.id || !isEmpty(other) || other.locked) continue;
    if (homes.get(other.id) !== home) continue;
    const box = boxOf(other);
    const beside = inRow(from, box);
    if (beside ? box.x <= from.x : box.y < from.y) continue;
    if (!home && !(beside && box.x - from.x - from.w <= from.w / 2)) continue;
    const sooner = !next || (inRow(box, next.box) ? box.x < next.box.x : box.y < next.box.y);
    if (sooner) next = { item: other, box };
  }
  return next?.item;
}

/** The space between those of its kind that are there already, side by side and one under another. */
function spaces(items: Items, item: Item & { type: 'note' | 'shape' }, home?: string) {
  const from = boxOf(item);
  const homes = sectionsOf(items);
  const peers = [...items.values()]
    .filter((i) => i.type === item.type && homes.get(i.id) === home)
    .map(boxOf)
    .filter((b) => Math.abs(b.w - from.w) <= from.w / 4);
  /** The space after the nearest one that has another close after it. */
  const between = (
    inLine: (a: Box, b: Box) => boolean,
    space: (a: Box, b: Box) => number,
    most: number,
  ) => {
    let found: { space: number; off: number } | undefined;
    for (const a of peers) {
      // Loose ones only tell of the one they stand beside.
      const near = home ? peers : inRow(a, from) ? [from] : [];
      const spaces = near.filter((b) => b !== a && inLine(a, b)).map((b) => space(a, b));
      const nearest = Math.min(...spaces.filter((n) => n >= 0));
      if (nearest > most) continue;
      const off = Math.hypot(a.x - from.x, 2 * (a.y - from.y));
      if (!found || off < found.off) found = { space: nearest, off };
    }
    return found?.space;
  };
  const across = between(inRow, (a, b) => b.x - a.x - a.w, home ? from.w : from.w / 2);
  const down = home ? between(inColumn, (a, b) => b.y - a.y - a.h, from.h) : undefined;
  return {
    // An arrow needs its space, so rows of shapes say nothing of how far apart they are in one.
    across: across ?? (item.type === 'note' ? down : undefined) ?? GAP[item.type],
    down: down ?? across ?? GAP[item.type],
    // At the bottom of the section as much is left as beside them.
    edge: (around: Box) =>
      Math.min(3 * PAD, Math.max(PAD, Math.min(...peers.map((b) => b.x)) - around.x)),
  };
}

/** Whether `b` begins under the edge at `bottom`, or lies across that and mostly under it. */
const isUnder = (b: Box, grown: Box, bottom: number) =>
  b.y >= bottom || (b.y + b.h / 2 > bottom && meets(b, grown));

/** The section each item is in, and for a sticker or a stroke that is on an item, that item. */
function homesOf(items: Items): Map<string, string> {
  const homes = sectionsOf(items);
  const area = (b: Box) => b.w * b.h;
  const rides = ({ type }: Item) => type === 'sticker' || type === 'stroke';
  const hosts = [...items.values()]
    .filter((i) => !rides(i) && i.type !== 'arrow' && i.type !== 'section')
    .map((i) => ({ id: i.id, box: boxOf(i) }))
    .sort((a, b) => area(a.box) - area(b.box));
  for (const item of items.values()) {
    if (!rides(item)) continue;
    const b = boxOf(item);
    const middle = { x: b.x + b.w / 2, y: b.y + b.h / 2, w: 0, h: 0 };
    // A sticker is often put on a corner.
    const on = hosts.find((h) => holds(h.box, middle)) ?? hosts.find((h) => meets(h.box, b));
    if (on) homes.set(item.id, on.id);
  }
  return homes;
}

/** What changes when a section gets a larger height: what is under it moves down when it is in the way,
 * and the sections around it grow to hold that. Nothing when one would be too large, or
 * one that is locked would have to change. */
function growing(items: Items, section: Item, height: number): Item[] | null {
  const homes = homesOf(items);
  const put = new Map<string, Item>();
  const now = (item: Item) => boxOf(put.get(item.id) ?? item);
  for (let home: Item | undefined = section; home;) {
    if (height > MOST || home.locked) return null;
    const around = boxOf(home);
    const grown = { ...around, h: height };
    const bottom = around.y + around.h;
    put.set(home.id, { ...home, height });
    const outer: Item | undefined = items.get(homes.get(home.id) ?? '');
    const beside = [...items.values()].filter(
      (i) => i.type !== 'arrow' && i !== home && homes.get(i.id) === outer?.id,
    );
    const under = beside.filter((i) => isUnder(boxOf(i), grown, bottom));
    const near = { ...grown, h: height + 2 * PAD };
    if (under.some((i) => meets(boxOf(i), near))) {
      if (under.some((i) => i.locked)) return null;
      // One that lies across the edge comes to be wholly under it.
      const across = under.map(boxOf).filter((b) => b.y < bottom);
      const clear = around.y + height + PAD - Math.min(...across.map((b) => b.y));
      const by = { x: 0, y: Math.max(height - around.h, clear) };
      const moves = new Set(under.map((i) => i.id));
      const isMoved = (id?: string): boolean =>
        id !== undefined && (moves.has(id) || isMoved(homes.get(id)));
      const still = beside.filter((i) => i.type === 'section' && !moves.has(i.id));
      const goes = (e: End | undefined) =>
        e?.item === undefined &&
        e?.x !== undefined &&
        e.y !== undefined &&
        e.y >= bottom &&
        (!outer || holds(boxOf(outer), { x: e.x, y: e.y, w: 0, h: 0 })) &&
        !still.some((s) => holds(boxOf(s), { x: e.x!, y: e.y!, w: 0, h: 0 }));
      for (const item of items.values())
        if (item.type !== 'arrow') {
          if (isMoved(item.id)) put.set(item.id, shifted(item, by));
        } else if (!item.locked && (goes(item.from) || goes(item.to))) {
          const was = put.get(item.id) ?? item;
          const moved = shifted(was, by);
          put.set(item.id, {
            ...was,
            from: goes(item.from) ? moved.from : was.from,
            to: goes(item.to) ? moved.to : was.to,
          });
        }
    }
    if (!outer) break;
    const box = boxOf(outer);
    const held: Item[] = [home, ...beside];
    const end = (of: (item: Item) => Box) => Math.max(...held.map(of).map((b) => b.y + b.h));
    const left = Math.min(2 * PAD, Math.max(PAD, box.y + box.h - end(boxOf)));
    const needs = end(now) - box.y;
    if (needs + PAD <= box.h || end(now) === end(boxOf)) break;
    [home, height] = [outer, needs + left];
  }
  return [...put.values()];
}

export interface Next {
  box: Box;
  /** What changes to make room for it: the section it is in, those around that, and what moved down. */
  along: Item[];
}

/** An item that got larger as it was written in. A shape grows around its middle, so that arrows to what is beside
 * it stay straight, and no further over the edges of its section than it was. */
export function besideEdge(items: Items, before: Item, after: Item): Item {
  const home = items.get(sectionsOf(items).get(before.id) ?? '');
  const [was, now] = [boxOf(before), boxOf(after)];
  if (after.type === 'shape' && now.h > was.h) {
    // What is above it stays clear, with room for an arrow.
    const above = [...items.values()].flatMap((other) => {
      const box = boxOf(other);
      const inWay = !['section', 'arrow', 'stroke', 'sticker'].includes(other.type);
      const over = box.y + box.h <= was.y && box.x < was.x + was.w && was.x < box.x + box.w;
      return inWay && over ? [Math.min(was.y, box.y + box.h + GAP.shape / 2)] : [];
    });
    const title = home ? [Math.min(was.y, boxOf(home).y + HEAD)] : [];
    const top = Math.max(...above, ...title);
    now.y = Math.max(top, was.y - Math.round((now.h - was.h) / 2));
    after = { ...after, y: now.y };
  }
  if (!home || now.w <= was.w) return after;
  const { x, w } = boxOf(home);
  const least = Math.min(was.x, x);
  const most = Math.max(was.x + was.w, x + w) - now.w;
  return least > most ? after : { ...after, x: Math.min(most, Math.max(least, now.x)) };
}

/** What goes down when a note gets lower, since it would lie over that: what is right under it, and what is under
 * that in turn, with all that goes along with it. Nothing when something of that is locked. */
function pushed(items: Items, before: Item, after: Item): Item[] {
  const homes = homesOf(items);
  const home = homes.get(before.id);
  const [was, now] = [boxOf(before), boxOf(after)];
  const under = [...items.values()]
    .filter((i) => !['arrow', 'sticker', 'stroke'].includes(i.type) && i.id !== before.id)
    .filter((i) => homes.get(i.id) === home && boxOf(i).y >= was.y + was.h)
    .sort((a, b) => boxOf(a).y - boxOf(b).y);
  const put = new Map<string, Item>();
  const lies = [{ was, now }];
  for (const item of under) {
    const box = boxOf(item);
    const by = Math.max(
      0,
      ...lies
        .filter((l) => meets({ ...l.now, h: l.now.h + 1 }, box))
        .map((l) => l.now.y + l.now.h + Math.min(GAP.note, box.y - l.was.y - l.was.h) - box.y),
    );
    if (by <= 0) continue;
    const moves = [...movedWith(items, [item.id])].flatMap((id) => items.get(id) ?? []);
    if (moves.some((one) => one.locked)) return [];
    for (const one of moves) put.set(one.id, shifted(one, { x: 0, y: by }));
    lies.push({ was: box, now: { ...box, y: box.y + by } });
  }
  return [...put.values()];
}

/** What changes for an item that got lower as it was written in: what a note would come to lie on goes down, and
 * the section it is in grows, as for a new one. Not for one that went over the edge before. */
export function roomFor(items: Items, before: Item, after: Item): Item[] {
  const [was, now] = [boxOf(before), boxOf(after)];
  if (now.y + now.h <= was.y + was.h) return [];
  const down = before.type === 'note' ? pushed(items, before, after) : [];
  const lowest = down.map(boxOf).reduce((a, b) => (b.y + b.h > a.y + a.h ? b : a), now);
  // Out of a section that cannot get higher, they would lie on what is around it.
  const grown = grownFor(items, before, lowest);
  return grown ? [...down, ...grown] : [];
}

/** The section around `before` made to reach under `now`, and what that changes. Null when it cannot. */
function grownFor(items: Items, before: Item, now: Box): Item[] | null {
  const home = items.get(sectionsOf(items).get(before.id) ?? '');
  if (!home) return [];
  const was = boxOf(before);
  const around = boxOf(home);
  const { edge } = spaces(items, before as Item & { type: 'note' | 'shape' }, home.id);
  const height = now.y + now.h + edge(around) - around.y;
  if (height <= around.h || was.y + was.h > around.y + around.h) return [];
  return growing(items, home, height);
}

/** The place for the next one after `item`: to its right, or in the first gap from there on. In a
 * section the rows go on below, as far apart as those above, and the section grows for them. */
export function nextTo(items: Items, item: Item & { type: 'note' | 'shape' }): Next {
  const { w, h } = sizeAfter(item);
  let from = boxOf(item);
  const home = items.get(sectionsOf(items).get(item.id) ?? '');
  const around = home && boxOf(home);
  const { across, down, edge } = spaces(items, item, home?.id);
  const taken = [...items.values()].flatMap((other) => {
    if (['arrow', 'stroke', 'sticker'].includes(other.type)) return [];
    const box = boxOf(other);
    // The sections that it is in are no hindrance.
    return other.type === 'section' && (other === home || holds(box, from)) ? [] : [box];
  });
  // From one that lies across the edge, the rows go on as if it was inside.
  if (around && !holds(around, from)) {
    const inside = insideOf(around, from);
    if (inside) from = inside;
    // There is no room in it, so the next one goes past it.
    else taken.push(around);
  }
  const at = ({ x, y }: Point): Box => ({ x, y, w, h });
  // Beside a shape that grew around its middle, so that the arrow is straight.
  const line = item.type === 'shape' ? from.y + Math.round((from.h - h) / 2) : from.y;

  const outside = (start: number): Box => {
    let box = at({ x: start, y: line });
    for (;;) {
      const blocks = taken.filter((t) => meets(t, box));
      if (blocks.length === 0) return box;
      box = { ...box, x: Math.max(...blocks.map((t) => t.x + t.w)) + across };
    }
  };
  if (!around || !holds(around, from)) return { box: outside(from.x + from.w + across), along: [] };

  // As far to the right as the last one, also when that is nearer to the edge than usual.
  const right = Math.max(around.x + around.w - PAD, from.x + from.w);
  const step = w + across;
  const left = from.x - Math.max(0, Math.floor((from.x - around.x - PAD) / step)) * step;
  const inside = taken.filter((b) => holds(around, b));
  const place = (taken: Box[]): Box => {
    const free = (b: Box) => !taken.some((t) => meets(t, b));
    // An arrow to the start of the next row would run back over all that comes before.
    if (item.type === 'shape' && from.x + step + w > right) {
      const below = { x: from.x, y: from.y + from.h + down };
      if (free(at(below))) return at(below);
    }
    let x = from.x + step;
    for (let y = line; ; x = left) {
      for (; x + w <= right; x += step) if (free(at({ x, y }))) return at({ x, y });
      // The next row is under the tallest in this one.
      const row = inside.filter((b) => b.y < y + h && b.y + b.h > y);
      y = Math.max(y + h, ...row.map((b) => b.y + b.h)) + down;
    }
  };
  const fits = place(taken);
  // Room under the first row is not asked for, since the last one had none either.
  if (fits.y === line && holds(around, fits)) return { box: fits, along: [] };
  if (fits.y + h + PAD <= around.y + around.h) return { box: fits, along: [] };
  // What is under the section makes room.
  const bottom = around.y + around.h;
  const endless = { ...around, h: MOST };
  const box = place(taken.filter((b) => holds(around, b) || !isUnder(b, endless, bottom)));
  const along = growing(items, home, Math.max(around.h, box.y + h + edge(around) - around.y));
  return along ? { box, along } : { box: outside(around.x + around.w + across), along: [] };
}
