// What a suggestion changes on an artboard, element by element, to outline it where it is drawn.
import type { SourceElement } from './studio';

export type Change = 'added' | 'changed' | 'removed';

export interface Changes {
  /** By element id, in the artboard as it is now: what changes, and what goes. */
  before: Map<string, Change>;
  /** By element id, in the artboard as suggested: what changed, and what is new. */
  after: Map<string, Change>;
}

/** Compare two versions of an artboard. `ids` gives the new id of each element that is still there. */
export function changesOf(
  before: SourceElement[],
  after: SourceElement[],
  ids: Record<string, string>,
): Changes {
  const out: Changes = { before: new Map(), after: new Map() };
  const old = new Map(before.map((e) => [e.id, e]));
  const was = new Map(Object.entries(ids).map(([from, to]) => [to, from]));
  const own = (e: SourceElement) => JSON.stringify([e.name, e.texts, e.props, e.style]);
  const change = (from: string, to: string) => {
    out.before.set(from, 'changed');
    out.after.set(to, 'changed');
  };

  // Something new or gone counts once, with everything in it.
  const fresh = (e: SourceElement) => !old.has(was.get(e.id) ?? '');
  const isNew = new Set(after.filter(fresh).map((e) => e.id));
  const there = new Set(after.map((e) => e.id));
  const isGone = new Set(before.filter((e) => !there.has(ids[e.id] ?? '')).map((e) => e.id));
  for (const e of before)
    if (isGone.has(e.id) && !isGone.has(e.parent ?? '')) out.before.set(e.id, 'removed');

  /** The elements that stay, in the order each parent now holds them, by where they were. */
  const held = new Map<string, number[]>();
  const place = new Map(before.map((e, i) => [e.id, i]));
  for (const e of after) {
    if (isNew.has(e.id)) {
      if (!isNew.has(e.parent ?? '')) out.after.set(e.id, 'added');
      continue;
    }
    const from = old.get(was.get(e.id)!)!;
    const { parent } = e;
    const moved = from.parent !== undefined && ids[from.parent] !== parent;
    // An element that something new was put around is still where it was.
    if (own(from) !== own(e) || (moved && !isNew.has(parent ?? '') && !isGone.has(from.parent!)))
      change(from.id, e.id);
    else if (parent !== undefined)
      held.set(parent, [...(held.get(parent) ?? []), place.get(from.id)!]);
  }
  // Put in another order, what changed is what holds them.
  for (const [parent, places] of held) {
    const from = was.get(parent);
    if (from && places.some((at, i) => i > 0 && at < places[i - 1]!)) change(from, parent);
  }
  return out;
}

/** The changes in a few words, such as "2 changed, 1 added". */
export function counted({ before, after }: Changes): string {
  const count = (map: Map<string, Change>, what: Change) =>
    [...map.values()].filter((c) => c === what).length;
  const parts: [number, Change][] = [
    [count(after, 'changed'), 'changed'],
    [count(after, 'added'), 'added'],
    [count(before, 'removed'), 'removed'],
  ];
  return parts.flatMap(([n, what]) => (n > 0 ? [`${n} ${what}`] : [])).join(', ');
}
