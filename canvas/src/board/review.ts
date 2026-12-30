// Suggestions on a board: what each would make of its item, how the board looks with them in it, and
// what the person decides. What a suggestion makes of an item follows the same rules as the engine.
import type * as Y from 'yjs';
import { holds, meets, type Point } from '../geometry';
import { equal } from '../json';
import type { Shows } from '../review';
import {
  boundTo,
  boxOf,
  readItem,
  removal,
  shifted,
  withContents,
  type Item,
  type Items,
} from './items';

export interface ItemSuggestion {
  id: string;
  author: { kind: string; name: string };
  createdAt: string;
  /** Why, in a sentence. */
  reason: string;
  item: string;
  /** The item it was made for. Missing when it adds one. */
  before?: Item;
  /** The item as suggested. Missing when it removes it. */
  after?: Item;
  /** The section it goes in as it has to be to hold it. */
  section?: Home;
}

export interface Home {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Marked = 'added' | 'changed' | 'removed';
/** How an item is drawn that a suggestion is about. */
export interface Mark {
  change: Marked;
  suggestion: string;
}

const itemOf = (value: unknown, id: string): Item | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  return readItem(JSON.stringify({ ...value, id })) ?? undefined;
};

const homeOf = (value: unknown): Home | null => {
  const home = value as Home | null | undefined;
  const sides = [home?.x, home?.y, home?.width, home?.height];
  return typeof home?.id === 'string' && sides.every(Number.isFinite) ? home : null;
};

/** The section that a suggestion goes in with the size it needs, unless it has it or was moved since, or
 * the item is now somewhere else. */
export function opened({ section }: ItemSuggestion, items: Items, item?: Item | null): Item | null {
  const now = section && items.get(section.id);
  if (!now || now.type !== 'section' || now.locked) return null;
  const at = item && boxOf(item);
  const to = { x: section.x, y: section.y, w: section.width, h: section.height };
  if (!at || !holds(to, at)) return null;
  const { x, y, w, h } = boxOf(now);
  if (x !== section.x || y !== section.y) return null;
  const [width, height] = [Math.max(w, section.width), Math.max(h, section.height)];
  if (width === w && height === h) return null;
  // Nor over something that was put beside it since.
  const [was, grown] = [boxOf(now), { x, y, w: width, h: height }];
  const inTheWay = [...items.values()].some((other) => {
    if (other.type === 'arrow' || other.id === now.id || other.id === item.id) return false;
    const b = boxOf(other);
    if (holds(at, b)) return false;
    if (other.type === 'section' && holds(b, was)) return !holds(b, grown);
    return meets(b, grown) && !meets(b, was);
  });
  return inTheWay ? null : { ...now, width, height };
}

/** The board with all that is suggested in it. */
const asSuggested = (items: Items, list: ItemSuggestion[]): Items =>
  withSuggestions(items, list, () => 'after').shown;

/** The suggestions that go along when sections are moved, by id: what is suggested in a section, or for
 * what is in it, stays where it was meant for. */
export function carried(
  items: Items,
  list: ItemSuggestion[],
  put: Item[],
): Map<string, ItemSuggestion> {
  const out = new Map<string, ItemSuggestion>();
  if (list.length === 0) return out;
  const to = new Map(put.map((item) => [item.id, item]));
  const by = (id: string): Point | null => {
    const [was, now] = [items.get(id), to.get(id)];
    if (!was || !now) return null;
    if (was.type === 'arrow') {
      const free = (['from', 'to'] as const).find((end) => was[end]?.x !== undefined);
      const [p, q] = [free && was[free], free && now[free]];
      if (p?.x === undefined || q?.x === undefined) return null;
      const d = { x: q.x - p.x, y: (q.y ?? 0) - (p.y ?? 0) };
      return d.x !== 0 || d.y !== 0 ? d : null;
    }
    const [a, b] = [boxOf(was), boxOf(now)];
    const d = { x: b.x - a.x, y: b.y - a.y };
    return (d.x !== 0 || d.y !== 0) && a.w === b.w && a.h === b.h ? d : null;
  };
  const area = (item: Item) => (item.width ?? 0) * (item.height ?? 0);
  // What is in two goes with the inner one.
  const moved = put.filter((i) => i.type === 'section' && by(i.id));
  if (moved.length === 0) return out;
  // What is in them where they are now, also when another place is suggested for them.
  const shown = new Map(asSuggested(items, list));
  for (const { id } of moved) {
    const [now, as] = [items.get(id)!, shown.get(id)];
    if (!as || as.x !== now.x || as.y !== now.y) shown.set(id, now);
  }
  for (const section of moved.sort((a, b) => area(a) - area(b))) {
    const d = by(section.id)!;
    const there = withContents(shown, [section.id]);
    const now = items.get(section.id)!;
    const goes = ({ after, section: home }: ItemSuggestion) => {
      if (!after) return false;
      if (home?.id === now.id && home.x === now.x && home.y === now.y) return true;
      if (after.type !== 'arrow') return there.has(after.id) && after.id !== section.id;
      const ends = [after.from, after.to];
      const box = boxOf(shown.get(section.id)!);
      return ends.every((end) =>
        end?.item !== undefined
          ? there.has(end.item)
          : holds(box, { x: end?.x ?? 0, y: end?.y ?? 0, w: 0, h: 0 }),
      );
    };
    /** Whether it leaves its item where it is. */
    const stays = ({ before, after }: ItemSuggestion) =>
      !!before && !!after && before.x === after.x && before.y === after.y;
    for (const s of list) {
      if (out.has(s.id)) continue;
      const own = by(s.item);
      const along = own && own.x === d.x && own.y === d.y;
      const [before, after, home] = [
        s.before && along ? shifted(s.before, d) : s.before,
        goes(s) || (along && stays(s)) ? shifted(s.after!, d) : s.after,
        s.section?.id === section.id
          ? { ...s.section, x: s.section.x + d.x, y: s.section.y + d.y }
          : s.section,
      ];
      if (before === s.before && after === s.after && home === s.section) continue;
      out.set(s.id, {
        ...s,
        ...(before && { before }),
        ...(after && { after }),
        ...(home && { section: home }),
      });
    }
  }
  return out;
}

/** The sections that show more room than they have, for what is suggested in them, and get it now that
 * something of the person's is put there. */
export function roomTaken(items: Items, shown: Items, put: Item[]): Item[] {
  if (shown === items) return [];
  const to = new Map(put.map((item) => [item.id, item]));
  return [...items.values()].flatMap((section) => {
    const as = shown.get(section.id);
    if (section.type !== 'section' || section.locked || !as) return [];
    const now = to.get(section.id) ?? section;
    const [has, a, b] = [boxOf(now), boxOf(section), boxOf(as)];
    if (a.x !== b.x || a.y !== b.y || has.x !== a.x || has.y !== a.y) return [];
    const room = { ...has, w: Math.max(has.w, b.w), h: Math.max(has.h, b.h) };
    if (room.w === has.w && room.h === has.h) return [];
    const takes = put.some((item) => {
      if (item.type === 'arrow' || item.id === section.id) return false;
      const at = boxOf(item);
      const was = items.get(item.id);
      if (was && equal(boxOf(was), at)) return false;
      const middle = { x: at.x + at.w / 2, y: at.y + at.h / 2, w: 0, h: 0 };
      // A sticker is often put on an edge.
      const loose = item.type === 'sticker' || item.type === 'stroke';
      return holds(room, middle) && !holds(has, loose ? middle : at);
    });
    return takes ? [{ ...now, width: room.w, height: room.h }] : [];
  });
}

/** Write the places that suggestions got, and nothing else of them. */
export function writePlaces(map: Y.Map<unknown>, list: Iterable<ItemSuggestion>) {
  const placed = (was: object | undefined, item: Item | undefined) => {
    if (!was || !item) return was;
    const { x, y, from, to } = item;
    const place = item.type === 'arrow' ? { from, to } : { x, y };
    return { ...was, ...place };
  };
  for (const { id, before, after, section } of list) {
    const was = JSON.parse(map.get(id) as string) as Partial<ItemSuggestion>;
    const next = {
      ...was,
      before: placed(was.before, before),
      after: placed(was.after, after),
      section:
        section && was.section ? { ...was.section, x: section.x, y: section.y } : was.section,
    };
    map.set(id, JSON.stringify(next));
  }
}

/** The name that something has where a suggestion would move it to. */
const THERE = ' as suggested';
/** Suggestions with the places that `ghosts` from `standing` came to have. */
export function placed(
  list: ItemSuggestion[],
  along: Map<string, ItemSuggestion>,
  ghosts: Item[],
): Map<string, ItemSuggestion> {
  const out = new Map(along);
  for (const { id, x = 0, y = 0 } of ghosts) {
    const item = id.endsWith(THERE) ? id.slice(0, -THERE.length) : id;
    const s = list.find((one) => one.item === item && one.after);
    const now = s && (out.get(s.id) ?? s);
    if (now) out.set(now.id, { ...now, after: { ...now.after!, x, y } });
  }
  return out;
}

/** What takes up room on the board as it shows: also what is only suggested, and where that would move
 * something to. */
export function standing(items: Items, shown: Items, marks: ReadonlyMap<string, Mark>): Items {
  if (shown === items) return items;
  const out = new Map(items);
  for (const [id, as] of shown) {
    const item = items.get(id);
    if (as === item || as.type === 'arrow') continue;
    if (!item || (as.type === 'section' && !marks.has(id))) out.set(id, as);
    else if (!equal(boxOf(as), boxOf(item))) out.set(id + THERE, { ...as, id: id + THERE });
  }
  return out;
}

/** Every open suggestion, the oldest first. */
export function readSuggestions(map: Y.Map<unknown>): ItemSuggestion[] {
  const list = [...map].flatMap(([id, value]): ItemSuggestion[] => {
    try {
      const s = JSON.parse(value as string) as Partial<ItemSuggestion>;
      if (typeof s?.item !== 'string') return [];
      const [before, after] = [itemOf(s.before, s.item), itemOf(s.after, s.item)];
      if (!before && !after) return [];
      const { author, createdAt = '', reason = '', item } = s;
      const section = homeOf(s.section);
      const who = { kind: author?.kind ?? 'person', name: author?.name ?? 'Someone' };
      const sides = {
        ...(before ? { before } : {}),
        ...(after ? { after } : {}),
        ...(section ? { section } : {}),
      };
      return [{ id, author: who, createdAt, reason, item, ...sides }];
    } catch {
      return [];
    }
  });
  return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export const adds = (s: ItemSuggestion): boolean => !s.before;
const isArrow = (s: ItemSuggestion) => (s.after ?? s.before)!.type === 'arrow';
/** What arrows link to comes before them, and what goes comes last, when the arrows that stay have
 * their new ends. */
export const inTurn = (list: ItemSuggestion[]): ItemSuggestion[] => {
  const stays = list.filter((s) => s.after);
  return [
    ...stays.filter((s) => !isArrow(s)),
    ...stays.filter(isArrow),
    ...list.filter((s) => !s.after),
  ];
};

/** What an item says and shows, wherever it is. */
const said = ({ x: _x, y: _y, width: _w, height: _h, z: _z, ...rest }: Item) => rest;

/** `now` with the fields that differ between `before` and `after`, or null when both changed one. */
function mergedFields(before: Item, now: Item, after: Item): Item | null {
  const out: Item = { ...now };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [was, to] = [before[key], after[key]];
    if (equal(was, to) || equal(now[key], to)) continue;
    if (!equal(now[key], was)) return null;
    if (to === undefined) delete out[key];
    else out[key] = to;
  }
  return out;
}

export type Merged = { item: Item | null } | { stale: string };

/** What a suggestion makes of its item among `items`: none when the item goes. */
export function merged({ item: id, before, after }: ItemSuggestion, items: Items): Merged {
  const now = items.get(id);
  if (now?.locked) return { stale: 'It is locked. Unlock it first.' };
  let item: Item | null;
  if (!before) {
    if (now && !equal(now, after)) return { stale: 'Another item has its name by now.' };
    item = after!;
  } else if (!after) {
    if (now && !equal(said(before), said(now)))
      return { stale: 'The item changed since this suggestion to remove it.' };
    return { item: null };
  } else {
    if (!now) return { stale: 'The item is not on the board any more.' };
    const to = { ...after };
    // Moved since, it stays where it is, and does not go halfway.
    const keep = (...keys: ('x' | 'y' | 'width' | 'height')[]) => {
      if (keys.every((key) => before[key] === now[key])) return;
      for (const key of keys)
        if (before[key] === undefined) delete to[key];
        else to[key] = before[key];
    };
    keep('x', 'y');
    keep('width', 'height');
    item = mergedFields(before, now, to);
    if (!item) return { stale: 'The same part of the item changed since this suggestion.' };
  }
  if (boundTo(item).some((on) => !items.has(on)))
    return { stale: 'The arrow links to something that is not on the board.' };
  return { item };
}

/** Why a suggestion cannot be accepted now, or null when it can. */
export function blocked(s: ItemSuggestion, items: Items, all: ItemSuggestion[]): string | null {
  const now = merged(s, items);
  if (!('stale' in now)) return null;
  const ends = s.after ? boundTo(s.after) : [];
  const waits = ends.some((on) => !items.has(on) && all.some((o) => o.item === on && adds(o)));
  return waits ? 'It links to another suggestion. Accept that one first.' : now.stale;
}

/** The board with the suggestions in it that show, and how to draw what they are about. */
export function withSuggestions(
  items: Items,
  list: ItemSuggestion[],
  shows: (s: ItemSuggestion) => Shows,
): { shown: Items; marks: Map<string, Mark> } {
  const marks = new Map<string, Mark>();
  if (list.length === 0) return { shown: items, marks };
  const shown = new Map(items);
  for (const s of inTurn(list)) {
    if (shows(s) === 'before') continue;
    const now = merged(s, shown);
    if ('stale' in now) continue;
    // One that may go is there until the person agrees.
    if (now.item) shown.set(s.item, now.item);
    else if (!shown.has(s.item)) continue;
    const section = opened(s, shown, now.item);
    if (section) shown.set(section.id, section);
    const change = !now.item ? 'removed' : adds(s) ? 'added' : 'changed';
    marks.set(s.item, { change, suggestion: s.id });
  }
  return { shown, marks };
}

export interface Settled {
  put: Map<string, Item>;
  gone: Set<string>;
  /** The suggestions that are settled with it. */
  done: string[];
  refused: { suggestion: ItemSuggestion; why: string }[];
}

/** What accepting suggestions does to the board. */
export function accepting(list: ItemSuggestion[], items: Items, all: ItemSuggestion[]): Settled {
  const now = new Map(items);
  const out: Settled = { put: new Map(), gone: new Set(), done: [], refused: [] };
  for (const s of inTurn(list)) {
    const to = merged(s, now);
    if ('stale' in to) {
      out.refused.push({ suggestion: s, why: blocked(s, now, all) ?? to.stale });
      continue;
    }
    out.done.push(s.id);
    if (to.item) {
      now.set(s.item, to.item);
      out.put.set(s.item, to.item);
      const section = opened(s, now, to.item);
      if (section) {
        now.set(section.id, section);
        out.put.set(section.id, section);
      }
      continue;
    }
    for (const id of removal(now, [s.item])) {
      now.delete(id);
      out.put.delete(id);
      out.gone.add(id);
    }
  }
  return out;
}

/** The ids of suggestions that go when these are rejected: arrows to an item that is not to come go
 * with it. */
export function rejecting(list: ItemSuggestion[], all: ItemSuggestion[]): string[] {
  const never = new Set(list.filter(adds).map((s) => s.item));
  const lost = all.filter((s) => adds(s) && boundTo(s.after!).some((on) => never.has(on)));
  return [...new Set([...list, ...lost].map((s) => s.id))];
}

/** What a suggestion does, in a few words. */
export function says(s: ItemSuggestion, name: string): string {
  if (!s.after) return `Removes this ${name}`;
  if (!s.before) return `A new ${name}`;
  const { before, after } = s;
  const differ = (...keys: string[]) => keys.some((key) => !equal(before[key], after[key]));
  const all = [
    differ('text') && 'new words',
    differ('owner', 'date', 'until') && 'who and when',
    differ('color') && 'another color',
    differ('fontSize', 'bold', 'boldWords') && 'another text size or weight',
    differ('shape', 'sticker', 'src', 'route', 'heads', 'dashed') && 'another look',
    differ('from', 'to') && 'other ends',
    differ('x', 'y') && 'moved',
    differ('width', 'height') && 'resized',
  ].filter((what) => what !== false);
  const words = all.length > 0 ? all.join(', ') : 'changed';
  return words[0]!.toUpperCase() + words.slice(1);
}
