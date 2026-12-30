// The live design as the page reads and writes it: the Yjs document in docs/FORMAT.md.
import * as Y from 'yjs';
import { readReview, type Review } from './decisions';
import { flowOf, newId, type Flow } from './flows';
import type { With } from './along';
import type { Box } from './geometry';
import { rewrite } from './merge';

export interface Artboard {
  id: string;
  name: string;
  kind?: 'screen' | 'state' | 'variant' | 'visual';
  x: number;
  y: number;
  width: number;
  height: number;
  of?: string;
  state?: string;
  /** For a variant that was mixed from others: their ids. Some may be gone. */
  mixes?: string[];
  fidelity?: 'full' | 'wireframe';
  /** What it was drawn from. */
  cites?: Cite[];
  /** For an animation: how long a video of it is. */
  animation?: { seconds: number };
  [field: string]: unknown;
}

/** What an artboard took from a reference. */
export interface Cite {
  reference: string;
  /** Where in it, such as `Slide 3`. */
  at?: string;
  /** What was taken from it. */
  used?: string;
}

/** Something the design is drawn from, shown as a card on the canvas. */
export interface Reference {
  id: string;
  /** What the file was called. */
  name: string;
  kind: string;
  /** The file, from the design's folder. */
  file: string;
  /** How many pages, slides or sheets it has. */
  parts?: number;
  x: number;
  y: number;
  width: number;
  height: number;
  [field: string]: unknown;
}

export interface Note {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

/** An artboard with everything that makes it: its entry and its code. */
export interface Whole {
  board: Artboard;
  source: string;
}

/** A change to one artboard that waits for the person. */
export interface Suggestion {
  id: string;
  author: { kind: string; name: string };
  createdAt: string;
  /** Why, in a sentence. */
  reason: string;
  /** The same on suggestions that belong together. */
  batch?: string;
  /** The commit it brings the artboard back from, on one that a person made. */
  from?: string;
  artboard: string;
  /** The artboard it was made for. Missing when it adds one. */
  before?: Whole;
  /** The artboard as suggested. Missing when it removes it. */
  after?: Whole;
  /** What goes with an artboard that is brought back. */
  with?: With;
  /** The changes before the last one, oldest first, when it holds several. */
  steps?: { reason: string; after: Whole }[];
}

/** How Claude's edits land. */
export type Mode = 'auto' | 'suggest' | 'direct';

export interface Design {
  title: string;
  kit: string;
  mode: Mode;
  /** In canvas order: the order of Tab and of the layers panel. */
  artboards: Artboard[];
  flows: Flow[];
  notes: Note[];
  references: Reference[];
  /** The chosen tweak values, by artboard and then by name. */
  tweaks: Map<string, Record<string, unknown>>;
  /** The open ones, in the order of the artboards they change; the ones that add one come last. */
  suggestions: Suggestion[];
  review: Review;
}

/** Changes the person makes on the page carry this origin, and undo takes back only those. */
export const PERSON = 'person';

export function parsed<T>(value: unknown): T | undefined {
  try {
    return typeof value === 'string' ? (JSON.parse(value) as T) : undefined;
  } catch {
    return undefined;
  }
}

const all = <T>(map: Y.Map<unknown>): T[] => [...map.values()].flatMap((v) => parsed<T>(v) ?? []);

const MODES: Mode[] = ['auto', 'suggest', 'direct'];

const orderOf = (doc: Y.Doc) => parsed<string[]>(doc.getMap('canvas').get('artboards')) ?? [];

const WHOLE = (w: unknown): boolean => {
  const { board, source } = (w ?? {}) as Partial<Whole>;
  return typeof source === 'string' && typeof board?.width === 'number';
};

/** The open suggestions that can be shown. One written by hand may say nothing, or half of it. */
function suggestionsOf(doc: Y.Doc, place: (id: string) => number): Suggestion[] {
  const list = [...doc.getMap('suggestions')].flatMap(([id, value]): Suggestion[] => {
    const s = parsed<Omit<Suggestion, 'id'>>(value);
    if (typeof s?.artboard !== 'string' || !(s.before ?? s.after)) return [];
    if ((s.before && !WHOLE(s.before)) || (s.after && !WHOLE(s.after))) return [];
    const { author, createdAt = '', reason = '' } = s;
    const who = { kind: author?.kind ?? 'person', name: author?.name ?? 'Someone' };
    return [{ ...s, id, author: who, createdAt, reason }];
  });
  const by = (a: Suggestion, b: Suggestion) =>
    place(a.artboard) - place(b.artboard) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id);
  return list.sort(by);
}

export function readDesign(doc: Y.Doc): Design {
  const canvas = doc.getMap('canvas');
  const order = orderOf(doc);
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const mode = parsed<string>(canvas.get('mode')) ?? 'auto';
  const tweaks: Design['tweaks'] = new Map();
  for (const [key, value] of doc.getMap('tweaks')) {
    const [artboard, name] = key.split('/') as [string, string];
    tweaks.set(artboard, { ...tweaks.get(artboard), [name]: parsed(value) });
  }
  return {
    title: parsed<string>(canvas.get('title')) ?? '',
    kit: parsed<string>(canvas.get('kit')) ?? 'starter',
    // As the engine reads it: a mode this version does not know asks for the most care.
    mode: MODES.find((m) => m === mode) ?? 'suggest',
    artboards: all<Artboard>(doc.getMap('artboards')).sort((a, b) => place(a.id) - place(b.id)),
    flows: [...doc.getMap('flows')].flatMap(([id, value]) => flowOf(id, parsed(value)) ?? []),
    notes: all<Note>(doc.getMap('notes')),
    references: all<Reference>(doc.getMap('references')).sort((a, b) => a.id.localeCompare(b.id)),
    tweaks,
    suggestions: suggestionsOf(doc, place),
    review: readReview(doc),
  };
}

/** The variants of an artboard, in the order they are numbered. */
export const variantsOf = (design: Design, of: string): Artboard[] =>
  design.artboards.filter((a) => a.kind === 'variant' && a.of === of);

/** The number people call a variant by, from 1. None for any other artboard. */
export const variantNumber = (design: Design, a: Artboard): number | null =>
  (a.of && variantsOf(design, a.of).findIndex((x) => x.id === a.id) + 1) || null;

/** The artboards drawn from a reference, each with what it took. */
export const drawnFrom = (
  design: Design,
  reference: string,
): { artboard: Artboard; cite: Cite }[] =>
  design.artboards.flatMap((artboard) =>
    (artboard.cites ?? [])
      .filter((cite) => cite.reference === reference)
      .map((cite) => ({ artboard, cite })),
  );

export const boxOf = (a: Pick<Artboard, 'x' | 'y' | 'width' | 'height'>): Box => ({
  x: a.x,
  y: a.y,
  w: a.width,
  h: a.height,
});

export const sourceOf = (doc: Y.Doc, id: string): Y.Text | undefined => {
  const text = doc.getMap('sources').get(id);
  return text instanceof Y.Text ? text : undefined;
};

/** The longest side an artboard may have. */
export const MOST_SIDE = 20_000;

export function setArtboard(doc: Y.Doc, id: string, fields: Partial<Artboard>) {
  const map = doc.getMap('artboards');
  const now = parsed<Artboard>(map.get(id));
  if (!now) return;
  const next = { ...now, ...fields };
  const side = (n: number) => Math.min(MOST_SIDE, Math.max(1, n));
  map.set(id, JSON.stringify({ ...next, width: side(next.width), height: side(next.height) }));
}

/** Move an artboard down that is only suggested, by its suggestion. */
export function moveAdded(doc: Y.Doc, suggestion: string, by: number) {
  const map = doc.getMap('suggestions');
  const now = parsed<Suggestion>(map.get(suggestion));
  if (!now?.after) return;
  const moved = (whole: Whole): Whole => ({
    ...whole,
    board: { ...whole.board, y: whole.board.y + by },
  });
  const steps = now.steps?.map((step) => ({ ...step, after: moved(step.after) }));
  map.set(suggestion, JSON.stringify({ ...now, after: moved(now.after), ...(steps && { steps }) }));
}

/** An id that nothing on the canvas has: `stem`, or with a number from 2 on. */
export function freeId(doc: Y.Doc, stem: string): string {
  const suggested = new Set(suggestionsOf(doc, () => 0).map((s) => s.artboard));
  const taken = (id: string) => doc.getMap('artboards').has(id) || suggested.has(id);
  if (!taken(stem)) return stem;
  for (let n = 2; ; n++) if (!taken(`${stem}-${n}`)) return `${stem}-${n}`;
}

export const putNote = (doc: Y.Doc, note: Note) =>
  void doc.getMap('notes').set(note.id, JSON.stringify(note));
export const removeNote = (doc: Y.Doc, id: string) => doc.getMap('notes').delete(id);

/** An id for a copy: the name it copies with a number, short enough to be a file name. */
function copyId(doc: Y.Doc, id: string, also: string[] = []): string {
  const map = doc.getMap('artboards');
  // An artboard that is only suggested has its id already.
  const suggested = new Set(suggestionsOf(doc, () => 0).map((s) => s.artboard));
  const stem = id.replace(/-\d+$/, '').slice(0, 56);
  for (let n = 2; ; n++) {
    const made = `${stem}-${n}`;
    if (!map.has(made) && !suggested.has(made) && !also.includes(made)) return made;
  }
}

/** An id for an artboard from elsewhere: its own when that is free here, and `also` are not. */
export const idLike = (doc: Y.Doc, id: string, also: string[]): string =>
  freeId(doc, id) === id && !also.includes(id) ? id : copyId(doc, id, also);

/** What a copy is called, where no other of these has that name: “Inbox copy”, and then “Inbox copy 2”. */
export function copyName(name: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  const stem = `${name.replace(/ copy(?: \d+)?$/, '')} copy`;
  if (!names.has(stem)) return stem;
  for (let n = 2; ; n++) if (!names.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

/** Copy an artboard to `at`, just after itself in the order, or `after` another one. */
export function copyArtboard(
  doc: Y.Doc,
  id: string,
  at: { x: number; y: number },
  /** The id it gets when that is free, and what else is different about it. */
  as: { id?: string; board?: Partial<Artboard>; after?: string | undefined } = {},
): string | null {
  const from = parsed<Artboard>(doc.getMap('artboards').get(id));
  const source = sourceOf(doc, id);
  if (!from || !source) return null;
  const made = as.id ? freeId(doc, as.id) : copyId(doc, id);
  const names = [...doc.getMap('artboards').values()].map((v) => parsed<Artboard>(v)?.name ?? '');
  const order = orderOf(doc).filter((x) => x !== made);
  order.splice(order.indexOf(as.after ?? id) + 1 || order.length, 0, made);
  doc.getMap('sources').set(made, new Y.Text(source.toString()));
  doc
    .getMap('artboards')
    .set(
      made,
      JSON.stringify({ ...from, name: copyName(from.name, names), ...as.board, ...at, id: made }),
    );
  doc.getMap('canvas').set('artboards', JSON.stringify(order));
  for (const [key, value] of [...doc.getMap('tweaks')])
    if (key.startsWith(`${id}/`)) doc.getMap('tweaks').set(made + key.slice(id.length), value);
  return made;
}

/** Add links, each with its own id where that is free, but for what has a link already: what is cut and put back
 * does. */
export function addLinks(doc: Y.Doc, links: (Omit<Flow, 'id'> & { id?: string })[]) {
  const map = doc.getMap('flows');
  const there = [...map.keys()].map((id) => ({ id }));
  const spot = (link?: Partial<Flow> | null) =>
    [link?.from?.artboard, link?.from?.element, link?.trigger ?? 'click'].join('\n');
  const linked = new Set([...map.values()].map((value) => spot(parsed<Flow>(value))));
  for (const { id: own, ...link } of links) {
    if (linked.has(spot(link))) continue;
    const id = own && !map.has(own) ? own : newId(there, link.from.artboard, link.to);
    there.push({ id });
    map.set(id, JSON.stringify({ id, ...link }));
  }
}

/** Give copies of artboards the links of what they are copies of. Those from one of them to another lead to
 * the copy. */
export function copyLinks(doc: Y.Doc, copies: Map<string, string>) {
  const links = [...doc.getMap('flows')].flatMap(([, value]) => {
    const flow = parsed<Flow>(value);
    const artboard = copies.get(flow?.from?.artboard ?? '');
    if (!flow || !artboard) return [];
    const { id: _, ...rest } = flow;
    return [{ ...rest, from: { ...flow.from, artboard }, to: copies.get(flow.to) ?? flow.to }];
  });
  addLinks(doc, links);
}

/** Put artboards in another order. Those it does not name stay at the end. */
export function orderArtboards(doc: Y.Doc, ids: string[]) {
  const now = orderOf(doc);
  const next = [...ids.filter((id) => now.includes(id)), ...now.filter((id) => !ids.includes(id))];
  if (next.join() !== now.join()) doc.getMap('canvas').set('artboards', JSON.stringify(next));
}

export function wholeOf(doc: Y.Doc, id: string): Whole | null {
  const board = parsed<Artboard>(doc.getMap('artboards').get(id));
  const source = sourceOf(doc, id);
  return board && source ? { board, source: source.toString() } : null;
}

/** Make an artboard what `to` says: change it, add it last, or take it away. */
export function putArtboard(doc: Y.Doc, id: string, to: Whole | null) {
  if (!to) return removeArtboard(doc, id);
  const text = sourceOf(doc, id);
  if (text) rewrite(text, to.source);
  else doc.getMap('sources').set(id, new Y.Text(to.source));
  const board = JSON.stringify({ ...to.board, id });
  if (doc.getMap('artboards').get(id) !== board) doc.getMap('artboards').set(id, board);
  const order = orderOf(doc);
  if (!order.includes(id)) doc.getMap('canvas').set('artboards', JSON.stringify([...order, id]));
}

/** Take an artboard away, with everything that points at it. */
export function removeArtboard(doc: Y.Doc, id: string) {
  doc.getMap('artboards').delete(id);
  doc.getMap('sources').delete(id);
  doc.getMap('canvas').set('artboards', JSON.stringify(orderOf(doc).filter((x) => x !== id)));
  const flows = doc.getMap('flows');
  for (const [key, value] of [...flows]) {
    const flow = parsed<{ from?: { artboard?: string }; to?: string }>(value);
    if (flow?.from?.artboard === id || flow?.to === id) flows.delete(key);
  }
  const artboards = doc.getMap('artboards');
  for (const [key, value] of [...artboards]) {
    const { of, ...rest } = parsed<Artboard>(value) ?? {};
    if (of === id) artboards.set(key, JSON.stringify(rest));
  }
  const tweaks = doc.getMap('tweaks');
  for (const key of [...tweaks.keys()]) if (key.startsWith(`${id}/`)) tweaks.delete(key);
}

export function setReference(doc: Y.Doc, id: string, fields: Partial<Reference>) {
  const map = doc.getMap('references');
  const now = parsed<Reference>(map.get(id));
  if (now) map.set(id, JSON.stringify({ ...now, ...fields }));
}

/** Take a reference off the canvas, and out of what artboards say they are drawn from. */
export function removeReference(doc: Y.Doc, id: string) {
  doc.getMap('references').delete(id);
  const artboards = doc.getMap('artboards');
  for (const [key, value] of [...artboards]) {
    const { cites, ...rest } = parsed<Artboard>(value) ?? ({} as Artboard);
    const kept = cites?.filter((cite) => cite.reference !== id);
    if (!kept || kept.length === cites!.length) continue;
    artboards.set(key, JSON.stringify(kept.length > 0 ? { ...rest, cites: kept } : rest));
  }
}
