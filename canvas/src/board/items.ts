// The items of a live board as the page reads and writes them: the Yjs document `board:<folder>` in
// docs/FORMAT.md. Where an item belongs and what lies over what follow the same rules as the engine.
import type * as Y from 'yjs';
import { PERSON } from '../design';
import { meets, type Box, type Point } from '../geometry';
import { boldsKept, type BoldWords } from './bolds';
import { boldWidth, isRtl } from './letters';

export type Kind =
  'note' | 'shape' | 'text' | 'arrow' | 'section' | 'image' | 'video' | 'stroke' | 'sticker';
export type Color =
  'yellow' | 'orange' | 'red' | 'pink' | 'purple' | 'blue' | 'teal' | 'green' | 'grey' | 'white';
export type Shape =
  | 'rectangle'
  | 'rounded'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'parallelogram'
  | 'hexagon'
  | 'cylinder';
export type ItemSide = 'top' | 'right' | 'bottom' | 'left';

/** One end of an arrow: on an item, or at a place. */
export interface End {
  item?: string;
  side?: ItemSide;
  x?: number;
  y?: number;
}

export interface Item {
  id: string;
  type: Kind;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  color?: Color;
  /** How large the words of a note, a shape or a text are. Without it, those of a note fill it. */
  fontSize?: number;
  bold?: boolean;
  /** When not all of its words are bold: those that are. */
  boldWords?: BoldWords[];
  shape?: Shape;
  from?: End;
  to?: End;
  route?: 'elbow' | 'straight' | 'curved';
  heads?: 'end' | 'both' | 'none';
  dashed?: boolean;
  src?: string;
  alt?: string;
  points?: [number, number][];
  sticker?: string;
  owner?: string;
  date?: string;
  until?: string;
  /** On the lanes and headings a timeline layout makes: the same on all of one timeline. */
  timeline?: string;
  /** The same on items that are picked and moved together. */
  group?: string;
  /** Whether nothing changes it until someone unlocks it. */
  locked?: boolean;
  z?: number;
  by?: string;
  [field: string]: unknown;
}

export type Items = ReadonlyMap<string, Item>;

/** The size each kind has when none is given. */
export const SIZES: Record<Kind, { w: number; h: number }> = {
  note: { w: 200, h: 200 },
  shape: { w: 200, h: 100 },
  text: { w: 320, h: 40 },
  section: { w: 720, h: 480 },
  image: { w: 400, h: 300 },
  video: { w: 400, h: 300 },
  stroke: { w: 100, h: 100 },
  sticker: { w: 56, h: 56 },
  arrow: { w: 0, h: 0 },
};

export function readItem(value: unknown): Item | null {
  if (typeof value !== 'string') return null;
  try {
    const item = JSON.parse(value) as Item | null;
    return item && typeof item.id === 'string' && typeof item.type === 'string' ? item : null;
  } catch {
    return null;
  }
}

export function boxOf(item: Item): Box {
  // A kind from a later version is drawn as a plain box.
  const usual = SIZES[item.type] ?? SIZES.shape;
  return {
    x: item.x ?? 0,
    y: item.y ?? 0,
    w: item.width ?? usual.w,
    h: item.height ?? usual.h,
  };
}

const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const area = (b: Box) => b.w * b.h;

/** The most a side of an item may be. */
export const MOST = 20_000;

/** Whether a place is in a section, its edges included, as the engine sees it. */
const holds = (b: Box, p: Point) =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

/** The section each item is in: the smallest that holds its middle, and for a section a larger one. */
export function sectionsOf(items: Items): Map<string, string> {
  const sections = [...items.values()]
    .filter((i) => i.type === 'section')
    .map((i) => ({ id: i.id, box: boxOf(i) }))
    .sort((a, b) => area(a.box) - area(b.box));
  const out = new Map<string, string>();
  if (sections.length === 0) return out;
  for (const item of items.values()) {
    if (item.type === 'arrow') continue;
    const box = boxOf(item);
    const at = middle(box);
    const home = sections.find(
      (s) => holds(s.box, at) && (item.type !== 'section' || area(s.box) > area(box)),
    );
    if (home) out.set(item.id, home.id);
  }
  return out;
}

/** The space inside the edge of a section, and at its top, where the title is. */
export const PAD = 20;
export const HEAD = 60;

/** The least size of a title on the screen, however small the board is there. */
const LEAST = 12;

/** The size of the letters of a title, and where their line is. Letters that are larger than usual on
 * the board, to be read from far away, grow up from there and over the edge, off what is in it. */
export function titleLine(b: Box, zoom = 1): { size: number; y: number; h: number } {
  const size = Math.max(20, LEAST / zoom);
  const h = 1.4 * size;
  return { size, y: b.y + 48 + Math.min(HEAD - 48, size - 20) - h, h };
}
/** The space beside a title. A larger one goes on almost to the other edge. */
export const besideTitle = (zoom: number): number => (isFar(zoom) ? 56 : 80);
/** Whether titles are larger than usual on the board, and on top of everything. */
export const isFar = (zoom: number): boolean => zoom * 20 < LEAST;

/** Where the title of a section is, or nothing when it has none. */
export function titleBox(section: Item, b: Box = boxOf(section), zoom = 1): Box | null {
  const text = section.text?.trim();
  if (!text) return null;
  const { size, y, h } = titleLine(b, zoom);
  const w = Math.max(1, Math.min(b.w - besideTitle(zoom), boldWidth(text) * size));
  return { x: isRtl(text) ? b.x + b.w - 40 - w : b.x + 40, y, w, h };
}

/** The titles that are on top of the board from far away: those with room to say something, and of two
 * that would meet the one that comes first, which is of the larger section. */
export function farTitles(
  order: Iterable<Item>,
  zoom: number,
  boxes?: ReadonlyMap<string, Box> | null,
): { at: Box; item: Item; box: Box }[] {
  const out: { at: Box; item: Item; box: Box }[] = [];
  for (const item of order) {
    if (item.type !== 'section') continue;
    const box = boxes?.get(item.id) ?? boxOf(item);
    const at = (box.w - besideTitle(zoom)) * zoom >= 2 * LEAST && titleBox(item, box, zoom);
    if (at && !out.some((other) => meets(other.at, at))) out.push({ at, item, box });
  }
  return out;
}

/** Where a box at a place in a section goes so that it is wholly in it and clear of its title, or null
 * when the section is too small for it. */
export function insideOf(section: Box, box: Box): Box | null {
  if (box.w + 2 * PAD > section.w || box.h + 2 * PAD > section.h) return null;
  const head = Math.min(HEAD, section.h - PAD - box.h);
  const within = (at: number, from: number, to: number) => Math.min(Math.max(at, from), to);
  return {
    ...box,
    x: within(box.x, section.x + PAD, section.x + section.w - PAD - box.w),
    y: within(box.y, section.y + head, section.y + section.h - PAD - box.h),
  };
}

/** A section that is drawn around things, begun high enough that its title is clear of them. What is larger
 * than it, such as a section it is drawn in, is not one of them. */
export function titled(section: Box, items: Iterable<Item>): Box {
  const tops = [...items].flatMap((i) => {
    const box = boxOf(i);
    return i.type !== 'arrow' && area(box) < area(section) && holds(section, middle(box))
      ? [box.y]
      : [];
  });
  const y = Math.min(section.y, ...tops.map((top) => top - HEAD));
  return { ...section, y, h: section.h + section.y - y };
}

/** The smallest section around a place that has room for a box, and where the box goes in it. */
export function settledIn(items: Iterable<Item>, p: Point, box: Box): [Box, Box] | null {
  const around = [...items]
    .filter((i) => i.type === 'section')
    .map(boxOf)
    .filter((b) => holds(b, p))
    .sort((a, b) => area(a) - area(b));
  // One that is too small is passed over only for what could not be in it anyway.
  for (const section of around) {
    const inside = insideOf(section, box);
    if (inside) return [section, inside];
  }
  return null;
}

/** The items given with everything in the sections among them. */
export function withContents(items: Items, ids: Iterable<string>): Set<string> {
  const out = new Set(ids);
  if (![...out].some((id) => items.get(id)?.type === 'section')) return out;
  const sections = sectionsOf(items);
  for (const id of sections.keys())
    for (let up = sections.get(id); up; up = sections.get(up))
      if (out.has(up)) {
        out.add(id);
        break;
      }
  return out;
}

/** Where `box` went, when all that was in it moved the same way together, and null when it did not, or
 * when some of it got another size. */
export function goneAlong(were: Items, items: Items, box: Box): Box | null {
  let by: Point | null = null;
  for (const item of were.values()) {
    if (item.type === 'arrow') continue;
    const was = boxOf(item);
    const inside =
      was.x >= box.x - 1 &&
      was.y >= box.y - 1 &&
      was.x + was.w <= box.x + box.w + 1 &&
      was.y + was.h <= box.y + box.h + 1;
    const now = items.get(item.id);
    if (!inside || !now) continue;
    const is = boxOf(now);
    if (is.w !== was.w || is.h !== was.h) return null;
    const to = { x: is.x - was.x, y: is.y - was.y };
    if (by && (by.x !== to.x || by.y !== to.y)) return null;
    by = to;
  }
  return by && (by.x !== 0 || by.y !== 0) ? { ...box, x: box.x + by.x, y: box.y + by.y } : null;
}

const layer = (item: Item) => (item.type === 'section' ? 0 : item.type === 'arrow' ? 1 : 2);

/** Whether two arrows are between the same two items, whichever way each goes. */
export function isTwin(a: Item, b: Item): boolean {
  const [from, to] = [a.from?.item, a.to?.item];
  if (a.id === b.id || b.type !== 'arrow' || from === undefined || to === undefined) return false;
  const [s, t] = [b.from?.item, b.to?.item];
  return (from === s && to === t) || (from === t && to === s);
}

/** An arrow with a `z` after those that are between the same two already, which keep their lines then. */
export function afterTwins(items: Items, arrow: Item): Item {
  let z = arrow.z ?? 0;
  for (const other of items.values()) if (isTwin(arrow, other)) z = Math.max(z, (other.z ?? 0) + 1);
  return z === (arrow.z ?? 0) ? arrow : { ...arrow, z };
}

/** From the back to the front: sections, larger ones first, then arrows, then the rest by `z`. */
export function inOrder(items: Items): Item[] {
  return [...items.values()].sort(
    (a, b) =>
      layer(a) - layer(b) ||
      (a.type === 'section' && b.type === 'section' ? area(boxOf(b)) - area(boxOf(a)) : 0) ||
      (a.z ?? 0) - (b.z ?? 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * How high things go that are moved to where `moved` has them, so that none slides under what it comes to
 * lie on. What is smaller and lies on one of them there, or did before, stays on top of it, and goes up
 * with it. `order` is as they were.
 */
export function raised(moved: Item[], order: Item[]): Map<string, number> {
  const out = new Map<string, number>();
  const at = new Map(order.map((item, i) => [item.id, i]));
  const mine = new Map(moved.map((item) => [item.id, item]));
  const still = order.filter((item) => layer(item) === 2 && !mine.has(item.id));
  const holds = (a: Box, b: Box) =>
    b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
  const done: Item[] = [];
  for (const { id } of order) {
    const item = mine.get(id);
    if (!item || layer(item) !== 2) continue;
    const box = boxOf(item);
    const was = boxOf(order[at.get(id)!]!);
    const over = still.filter((i) => at.get(i.id)! > at.get(id)! && meets(boxOf(i), box));
    const on = over.filter((i) => {
      const its = boxOf(i);
      return area(its) < area(box) && (holds(box, its) || meets(its, was));
    });
    const z = (i: Item) => out.get(i.id) ?? i.z ?? 0;
    // Things that are moved together keep their order.
    const under = done.filter((i) => out.has(i.id) && meets(boxOf(i), box));
    const least = Math.max(
      ...over.filter((i) => !on.includes(i)).map(z),
      ...under.map((i) => out.get(i.id)!),
    );
    if (least >= (item.z ?? 0)) {
      let top = least + 1;
      out.set(id, top);
      // Nothing may change one that is locked.
      for (const i of on)
        if (z(i) <= top && !i.locked) out.set(i.id, ++top);
        else top = Math.max(top, z(i));
    }
    done.push(item);
  }
  return out;
}

export const boundTo = (item: Item): string[] =>
  [item.from?.item, item.to?.item].filter((on) => on !== undefined);

/** Whether `item` is an arrow from one item to another, both of them in `part` when there is one. */
export const joinedBy = (items: Items, item: Item, part?: ReadonlySet<string> | null): boolean => {
  const [from, to, ...none] = item.type === 'arrow' ? boundTo(item) : [];
  if (!from || !to || none.length > 0 || from === to) return false;
  return [from, to].every((id) => items.has(id) && (!part || part.has(id)));
};

/** An arrow with each end free that was on something that is not `there`: in the middle of where it was. */
export function loosened(
  arrow: Item,
  there: (id: string) => boolean,
  were: ReadonlyMap<string, Item>,
): Item {
  const free = (end: Item['from']): Item['from'] => {
    if (!end?.item || there(end.item)) return end;
    const was = were.get(end.item);
    const b = was ? boxOf(was) : { x: 0, y: 0, w: 0, h: 0 };
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };
  if (boundTo(arrow).every(there)) return arrow;
  const next = { ...arrow };
  for (const end of ['from', 'to'] as const) if (arrow[end]) next[end] = free(arrow[end]);
  return next;
}

/** Where the ends of an arrow are that are on nothing. */
export const looseEnds = (item: Item): Box[] =>
  [item.from, item.to].flatMap((e) =>
    e && e.item === undefined && e.x !== undefined && e.y !== undefined
      ? [{ x: e.x, y: e.y, w: 0, h: 0 }]
      : [],
  );

/** Taken away with the arrows bound to them. */
export function removal(items: Items, ids: Iterable<string>): string[] {
  const gone = new Set(ids);
  for (const item of items.values())
    if (item.type === 'arrow' && boundTo(item).some((on) => gone.has(on))) gone.add(item.id);
  return [...gone];
}

/** The items given with the others of their groups, in the order given. */
export function withGroups(items: Items, ids: Iterable<string>): string[] {
  const out = new Set(ids);
  const groups = new Set([...out].flatMap((id) => items.get(id)?.group ?? []));
  if (groups.size > 0)
    for (const item of items.values()) if (item.group && groups.has(item.group)) out.add(item.id);
  return [...out];
}

/** An id for a new item. It is made up, so that two people never give theirs the same one. */
export function newId(items: { has(id: string): boolean }, type: Kind): string {
  for (;;) {
    // A type from a later version may have letters that an id cannot.
    const id = `${Object.hasOwn(SIZES, type) ? type : 'item'}-${Math.random().toString(36).slice(2, 7)}`;
    if (!items.has(id)) return id;
  }
}

/** Moved by `d`. Of an arrow, that is its ends that are on nothing. */
export function shifted(item: Item, d: Point): Item {
  if (item.type !== 'arrow')
    return { ...item, x: Math.round((item.x ?? 0) + d.x), y: Math.round((item.y ?? 0) + d.y) };
  const end = (e: End | undefined) =>
    e && e.item === undefined && e.x !== undefined && e.y !== undefined
      ? { ...e, x: Math.round(e.x + d.x), y: Math.round(e.y + d.y) }
      : e;
  return { ...item, from: end(item.from), to: end(item.to) };
}

/** What no sticker is put on. A section holds one that is in it. */
const BARE = ['section', 'arrow', 'stroke', 'sticker'];

/** What a sticker was put on: the one on top of what is under its middle, or under a good part of it when it
 * hangs over an edge. */
function under(sticker: Item, hosts: Item[]): Item | undefined {
  const b = boxOf(sticker);
  const middle = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const share = (o: Box) => {
    const w = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x);
    const h = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
    return w > 0 && h > 0 ? (w * h) / (b.w * b.h) : 0;
  };
  return (
    hosts.findLast((i) => holds(boxOf(i), middle)) ?? hosts.findLast((i) => share(boxOf(i)) >= 0.2)
  );
}

/** What moves with the items given: what is in the sections, arrows that end loose in them, and the
 * stickers that were put on any of it. */
export function movedWith(items: Items, ids: Iterable<string>): Set<string> {
  const out = withContents(items, ids);
  const loose = [...items.values()].filter((i) => i.type === 'sticker' && !out.has(i.id));
  if (loose.length > 0) {
    const hosts = inOrder(items).filter((i) => !BARE.includes(i.type));
    for (const sticker of loose) {
      const on = under(sticker, hosts);
      if (on && out.has(on.id)) out.add(sticker.id);
    }
  }
  const sections = [...out].flatMap((id) => {
    const item = items.get(id);
    return item?.type === 'section' ? [boxOf(item)] : [];
  });
  if (sections.length > 0)
    for (const item of items.values()) {
      if (item.type !== 'arrow') continue;
      const inside = (e: End | undefined) =>
        e?.item === undefined
          ? e?.x !== undefined &&
            e.y !== undefined &&
            sections.some((s) => holds(s, { x: e.x!, y: e.y! }))
          : out.has(e.item);
      if (inside(item.from) && inside(item.to)) out.add(item.id);
    }
  return out;
}

/** Places and sizes are kept to whole pixels, so the file stays easy to read. */
const WHOLE = ['x', 'y', 'width', 'height'] as const;

/** One change to the live board: items to write, and ids to take away. */
export function write(doc: Y.Doc, put: Item[], gone: string[] = []) {
  const map = doc.getMap('items');
  doc.transact(() => {
    for (const item of put) {
      const next = { ...item };
      // As the engine writes it: what is as usual is left out.
      if (next.route === 'elbow') delete next.route;
      if (next.heads === 'end') delete next.heads;
      if (!next.dashed) delete next.dashed;
      if (!next.bold) delete next.bold;
      if (next.bold || !next.boldWords?.length) delete next.boldWords;
      if (!next.locked) delete next.locked;
      if (!next.group) delete next.group;
      for (const key of WHOLE) if (next[key] !== undefined) next[key] = Math.round(next[key]);
      const text = JSON.stringify(next);
      if (map.get(item.id) !== text) map.set(item.id, text);
    }
    for (const id of gone) map.delete(id);
  }, PERSON);
}

/** The items whose words can have a size and be bold. */
export const holdsWords = (item: Item): boolean => ['note', 'shape', 'text'].includes(item.type);
export const isBold = (item: Item): boolean => !!item.bold && holdsWords(item);

/** Whether `text` is `words` with something put in at one place, so that none of `words` is lost. */
export function addsTo(words: string, text: string): boolean {
  let start = 0;
  while (start < words.length && words[start] === text[start]) start++;
  return text.length >= words.length && text.endsWith(words.slice(start));
}

/** With other words, an item is no longer only Claude's. */
export function reworded(item: Item, text: string): Item {
  const { by: _, text: _was, ...rest } = item;
  return boldsKept(item, text ? { ...rest, text } : rest);
}
