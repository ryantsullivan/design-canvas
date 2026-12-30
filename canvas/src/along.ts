// What goes with an artboard that comes back from a saved direction or a version, beside what is in it: its links,
// its tweaks, the states that belong to it, and its place among the others.
import type * as Y from 'yjs';
import { addLinks, boxOf, orderArtboards, parsed, type Artboard, type Whole } from './design';
import type { Flow } from './flows';
import { meets } from './geometry';
import type { Direction } from './studio';

type Link = Direction['flows'][number];

/** Saved in a suggestion that brings an artboard back, as `with`. */
export interface With {
  /** Those from it, and those to it when it was gone. */
  links: Link[];
  tweaks: Record<string, unknown>;
  /** The artboards that were its states, when it was gone. */
  states?: string[];
  /** The artboards that stood before it, when it was gone. */
  earlier?: string[];
}

/** What makes an artboard what it is, each under what it is called in a sentence. Where it stands does not count. */
export type Looks = Record<string, string>;

const inOrder = (value: object) =>
  JSON.stringify(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));

export function looksOf(
  whole: Whole,
  kit: string,
  tweaks: Record<string, unknown> = {},
  flows: Partial<Flow>[] = [],
): Looks {
  const { id, name, width, height, of, x: _, y: __, ...rest } = whole.board;
  // git may keep other line ends than the ones on disk.
  const content = whole.source
    .replaceAll('\r\n', '\n')
    // The ids that comments and links write into it change nothing that shows.
    .replace(/\s*data-dc-id="[^"]*"/g, '');
  const links = flows
    .filter((f) => f.from?.artboard === id)
    .map((f) => JSON.stringify([f.from!.element, f.to, f.trigger, f.delay, f.transition]))
    .sort();
  // What the engine writes for those that were never set, and leaves out when they are empty.
  const settled = Object.fromEntries(
    Object.entries({ kind: 'screen', fidelity: 'full', ...rest }).filter(
      ([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0),
    ),
  );
  return {
    'its content': content,
    'its name': name,
    'its size': `${width} ${height}`,
    'its tweaks': inOrder(tweaks),
    'its links': links.join(),
    'the artboard it is a state of': of ?? '',
    'its settings': inOrder(settled),
    'the kit': kit,
  };
}

/** What differs between two of the same artboard, as in “its content and its links”, or null when nothing does. */
export function differing(a: Looks, b: Looks): string | null {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
  return names.length > 0 ? listed(names) : null;
}
const listed = (names: string[]) =>
  [names.slice(0, -1).join(', '), ...names.slice(-1)].filter(Boolean).join(' and ');

/** The room between an artboard that is brought back and the others. */
const GAP = 80;

/** Where an artboard comes back among those there are: where it is now, or was, or beside them. */
export function placed(board: Artboard, artboards: Artboard[]): Artboard {
  const now = artboards.find((a) => a.id === board.id);
  const { of, ...rest } = board;
  const kept = of && !artboards.some((a) => a.id === of) ? rest : board;
  if (now) return { ...kept, x: now.x, y: now.y };
  const box = boxOf(board);
  const room = { x: box.x - GAP / 2, y: box.y - GAP / 2, w: box.w + GAP, h: box.h + GAP };
  if (!artboards.some((a) => meets(boxOf(a), room))) return kept;
  return { ...kept, x: Math.max(...artboards.map((a) => a.x + a.width)) + GAP };
}

type Now = {
  artboards: Artboard[];
  kit: string;
  flows: Partial<Flow>[];
  tweaks: Map<string, Record<string, unknown>>;
};

/** What an artboard of a saved design would come back as. */
export interface Coming {
  whole: Whole;
  with: With;
  /** Whether that is anything else than what is there. */
  changes: boolean;
  /** What stays away, as sentences. Null when it all comes. */
  stays: string | null;
}

/** What becomes of the artboard `id` when it is brought back as it was `then`. Null when it was not there. */
export function comingBack(
  then: Direction,
  id: string,
  now: Now,
  wholeNow: (id: string) => Whole | null,
): Coming | null {
  const was = then.artboards.find((w) => w.board.id === id);
  if (!was) return null;
  const here = wholeNow(id);
  const there = (other: string) => now.artboards.some((a) => a.id === other);
  // An element is known by an id in the code, or by its place in code that is the same as it was.
  const holds = (artboard: string, element: string | undefined) => {
    const source = wholeNow(artboard)?.source;
    const old = then.artboards.find((w) => w.board.id === artboard)?.source;
    return !element || source === old || !!source?.includes(`data-dc-id="${element}"`);
  };
  const from = then.flows.filter((f) => f.from?.artboard === id && f.to !== undefined);
  const links = from.filter((f) => f.to === id || there(f.to!));
  const to = then.flows.filter(
    ({ from, to }) =>
      to === id &&
      from !== undefined &&
      from.artboard !== id &&
      there(from.artboard) &&
      holds(from.artboard, from.element),
  );
  const order = then.artboards.map((w) => w.board.id);
  const tweaks = then.tweaks[id] ?? {};
  const whole = { board: placed(was.board, now.artboards), source: was.source };
  const states = then.artboards.filter((w) => w.board.of === id).map((w) => w.board.id);
  const nameOf = (other: string) =>
    then.artboards.find((w) => w.board.id === other)?.board.name ?? other;
  const lost = [...new Set(from.filter((f) => !links.includes(f)).map((f) => nameOf(f.to!)))];
  const stays = [
    ...(lost.length > 0
      ? [
          `Its links to ${listed(lost)} stay away, because ${lost.length === 1 ? 'that artboard is' : 'those artboards are'} not on the canvas.`,
        ]
      : []),
    ...(was.board.of && !whole.board.of
      ? [`It is no longer a state of ${nameOf(was.board.of)}, which is not on the canvas.`]
      : []),
    ...(then.kit !== now.kit ? ['It takes the kit that the design has now.'] : []),
  ];
  return {
    whole,
    with: {
      links: here ? links : [...links, ...to],
      tweaks,
      ...(here ? {} : { states, earlier: order.slice(0, order.indexOf(id)) }),
    },
    changes:
      !here ||
      !!differing(
        looksOf(here, '', now.tweaks.get(id), now.flows),
        looksOf(whole, '', tweaks, links),
      ),
    stays: stays.join(' ') || null,
  };
}

/** Put what goes with an artboard on the canvas, once the artboard is there. Since it was written down, others
 * may have gone, or have got a link of their own. */
export function putWith(doc: Y.Doc, id: string, { links, tweaks, states, earlier }: With) {
  const artboards = doc.getMap('artboards');
  const values = doc.getMap('tweaks');
  for (const key of [...values.keys()]) if (key.startsWith(`${id}/`)) values.delete(key);
  for (const [name, value] of Object.entries(tweaks))
    values.set(`${id}/${name}`, JSON.stringify(value));

  const flows = doc.getMap('flows');
  for (const [key, value] of [...flows])
    if (parsed<Flow>(value)?.from?.artboard === id) flows.delete(key);
  const ends = links.filter(
    (f) => f.from && f.to && artboards.has(f.from.artboard) && artboards.has(f.to),
  );
  addLinks(doc, ends as Flow[]);

  for (const state of states ?? []) {
    const board = parsed<Artboard>(artboards.get(state));
    if (board && !board.of) artboards.set(state, JSON.stringify({ ...board, of: id }));
  }
  if (!earlier) return;
  const order = (parsed<string[]>(doc.getMap('canvas').get('artboards')) ?? []).filter(
    (x) => x !== id,
  );
  const before = earlier.findLast((x) => order.includes(x));
  order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
  orderArtboards(doc, order);
}
