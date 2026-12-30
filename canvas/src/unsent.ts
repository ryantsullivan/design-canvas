// What the person changed that was not yet in the files when the connection dropped. The engine may have
// stopped with it, also with what it had confirmed. The page starts again on a fresh document, so those
// changes are made again there, wherever nobody else changed the same thing meanwhile.
import * as Y from 'yjs';
import { rewrite } from './merge';
import { inOneOrder } from './json';

const MAPS = [
  'artboards',
  'board',
  'canvas',
  'flows',
  'items',
  'notes',
  'references',
  'sources',
  'suggestions',
  'tweaks',
  'threads',
  'comments',
  'review',
  'decisions',
] as const;

/** Everything in a design or a board, as plain text by map and key. */
export type Snapshot = Record<(typeof MAPS)[number], Map<string, string>>;

export const snapshot = (doc: Y.Doc): Snapshot =>
  Object.fromEntries(
    MAPS.map((name) => [name, new Map([...doc.getMap(name)].map(([k, v]) => [k, String(v)]))]),
  ) as Snapshot;

export interface Unsent {
  /** As it was in the files when the page last knew. */
  before: Snapshot;
  after: Snapshot;
  /** What each thing was on the way there, by `nameOf`: one of these may be in the files. */
  own?: Map<string, Set<string | undefined>>;
  /** The names of the things whose change the engine had. If they are another now, somebody changed them. */
  known?: Set<string>;
}

type MapName = (typeof MAPS)[number];
const nameOf = (map: string, key: string) => `${map}/${key}`;

/** Remembers what the person changed on a page until it is in the files. */
export class Unsaved {
  private now: Snapshot;
  private version = 0;
  /** The last change that the engine has. */
  private confirmed = 0;
  private changed = new Map<
    string,
    { map: MapName; key: string; was: string | undefined; steps: [number, string | undefined][] }
  >();

  constructor(private readonly doc: Y.Doc) {
    this.now = snapshot(doc);
  }

  get some(): boolean {
    return this.changed.size > 0;
  }

  /** Take in what a change to the document did. Of what is not the person's own, only that to things
   * they changed is remembered. */
  took(change: Y.Transaction, own: boolean) {
    // One that did nothing is not sent, so the engine never confirms it.
    if (own && change.changed.size > 0) this.version++;
    const maps = new Map<unknown, MapName>(MAPS.map((name) => [this.doc.getMap(name), name]));
    const touched = new Map<string, [MapName, string]>();
    for (const [type, keys] of change.changed) {
      const name = maps.get(type);
      if (name) {
        for (const key of keys) if (key) touched.set(nameOf(name, key), [name, key]);
      } else {
        // The words of a text, which is what a map has under a key.
        const at = maps.get(type.parent);
        const key = type._item?.parentSub;
        if (at && key) touched.set(nameOf(at, key), [at, key]);
      }
    }
    for (const [name, [map, key]] of touched) {
      const value = this.doc.getMap(map).get(key);
      const [was, is] = [this.now[map].get(key), value === undefined ? undefined : String(value)];
      if (was === is) continue;
      if (is === undefined) this.now[map].delete(key);
      else this.now[map].set(key, is);
      const known = this.changed.get(name);
      if (known) known.steps.push([this.version, is]);
      else if (own) this.changed.set(name, { map, key, was, steps: [[this.version, is]] });
      // Where nothing can be saved, only the first and the last ones say much.
      if (known && known.steps.length > MANY) known.steps.splice(MANY / 2, 1);
    }
  }

  /** The engine has every change until now. */
  confirm() {
    this.confirmed = this.version;
  }
  /** What to give `saved` once the files have all that the engine has now. */
  get mark(): number {
    return this.confirmed;
  }
  saved(mark: number) {
    for (const [name, change] of this.changed) {
      const later = change.steps.filter(([version]) => version > mark);
      if (later.length === 0) this.changed.delete(name);
      else if (later.length < change.steps.length) {
        change.was = change.steps[change.steps.length - later.length - 1]![1];
        change.steps = later;
      }
    }
  }

  /** What a page that starts again has to look after, or null when all is in the files. */
  left(): Unsent | null {
    if (!this.some) return null;
    const after = this.now;
    const before = Object.fromEntries(MAPS.map((name) => [name, new Map(after[name])])) as Snapshot;
    const own = new Map<string, Set<string | undefined>>();
    const known = new Set<string>();
    for (const [name, { map, key, was, steps }] of this.changed) {
      if (was === undefined) before[map].delete(key);
      else before[map].set(key, was);
      own.set(name, new Set(steps.map(([, value]) => value)));
      if (steps.at(-1)![0] <= this.confirmed) known.add(name);
    }
    return { before, after, own, known };
  }
}
/** How many steps of one thing are kept. */
const MANY = 400;

/** The artboard a suggestion is about, or the item on a board. */
const aboutOf = (suggestion: string): string => {
  const about = JSON.parse(suggestion) as { artboard?: string; item?: string };
  return about.artboard ?? about.item ?? '';
};

/** The state a decision gave the design, if it did. */
const stateIn = (decision: string): string | undefined =>
  (JSON.parse(decision) as { state?: string }).state;

/**
 * Make the changes again in `doc`. Returns false when some could not be. A suggestion stays open when
 * what accepting it changed could not be made again.
 */
export function resend(doc: Y.Doc, { before, after, own, known }: Unsent): boolean {
  let whole = true;
  const now = snapshot(doc);
  /** The artboards and items someone else changed too, so that what was made of them here is lost. */
  const lost = new Set<string>();
  /** Whether someone else moved the design to another review state. */
  let moved = false;
  // A design whose state was never set is a draft, and its file says so.
  const unset = JSON.stringify('draft');
  for (const name of MAPS) {
    const map = doc.getMap(name);
    const passed = [...(own?.keys() ?? [])].filter((named) => named.startsWith(`${name}/`));
    const keys = [
      ...before[name].keys(),
      ...after[name].keys(),
      // One that was made and taken away again may be in the files too.
      ...passed.map((named) => named.slice(name.length + 1)),
    ];
    for (const key of new Set(keys)) {
      const none = name === 'review' && key === 'state' ? unset : undefined;
      const same = (value: string | undefined) =>
        name === 'items' && value ? inOneOrder(JSON.parse(value)) : value;
      const [was, mine, there] = [before, after, now].map((all) =>
        same(all[name].get(key) ?? none),
      );
      // The files may have it as it was on the way.
      const named = nameOf(name, key);
      const midway = [...(own?.get(named) ?? [])].some((step) => same(step) === there);
      if (there === mine || (was === mine && !midway)) continue;
      // The page only changes one by settling it, or one of its changes.
      const settled = name === 'suggestions' && was;
      // Said in a thread that someone deleted meanwhile.
      const alone = name === 'comments' && mine && !doc.getMap('threads').has(key.split('/')[0]!);
      // Says that the design got a state it did not get.
      const untrue = name === 'decisions' && moved && mine && stateIn(mine);
      if (!(there === was || midway) || alone || untrue || (settled && lost.has(aboutOf(was)))) {
        if (!known?.has(named)) whole = false;
        if (['artboards', 'items', 'sources'].includes(name)) lost.add(key);
        if (name === 'review' && key === 'state') moved = true;
      } else if (mine === undefined) map.delete(key);
      else if (name !== 'sources') map.set(key, mine);
      else {
        const text = map.get(key);
        if (text instanceof Y.Text) rewrite(text, mine);
        else map.set(key, new Y.Text(mine));
      }
    }
  }
  return whole;
}
