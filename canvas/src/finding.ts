// The words that a person looks for in a design: where they are, and which of them comes next.
import type { Note } from './design';
import { meets, type Box } from './geometry';
import { hasWords } from './matching';
import type { Has, LaidOut } from './protocol';

/** An artboard that is searched, as it shows. */
export interface Ground {
  /** Its frame: the id of the artboard, or `suggestion` and the id of the one that shows. */
  id: string;
  suggestion: string | null;
  artboard: string;
  name: string;
  /** Where it is on the canvas. */
  box: Box;
  /** What its frame said last. Nothing before it is drawn. */
  layout: { nodes: LaidOut[]; has?: Has | undefined } | undefined;
  /** Whether it cannot be drawn, so its frame may never answer. */
  broken: boolean;
}

/** Something that has the words: a note, an artboard by its name, or an element on one. */
export type Hit = { note: string } | { on: string; key: string | null };

export const sameHit = (a: Hit, b: Hit): boolean =>
  'note' in a
    ? 'note' in b && a.note === b.note
    : !('note' in b) && a.on === b.on && a.key === b.key;

/** Top to bottom, and left to right among those that stand beside each other. */
export function inOrder<T>(all: T[], boxOf: (one: T) => Box): T[] {
  const rows: { box: Box; ones: T[] }[] = [];
  for (const one of [...all].sort((a, b) => boxOf(a).y - boxOf(b).y)) {
    const box = boxOf(one);
    const row = rows.at(-1);
    // In a row with the first of it: its middle is beside that one.
    if (row && box.y + box.h / 2 < row.box.y + row.box.h) row.ones.push(one);
    else rows.push({ box, ones: [one] });
  }
  return rows.flatMap((r) => r.ones.sort((a, b) => boxOf(a).x - boxOf(b).x));
}

const noteBox = (n: Note): Box => ({ x: n.x, y: n.y, w: n.width, h: n.height });

/** Every place that has the words, in the order they are read. `words` have no spaces around them. */
export function hitsOf(grounds: Ground[], notes: Note[], words: string): Hit[] {
  if (!words) return [];
  const all = [
    ...grounds.map((ground) => ({ box: ground.box, ground, note: null })),
    ...notes.map((note) => ({ box: noteBox(note), ground: null, note })),
  ];
  return inOrder(all, (one) => one.box).flatMap(({ ground, note }): Hit[] => {
    if (note) return hasWords(note.text, words) ? [{ note: note.id }] : [];
    const { id, name, box, layout } = ground;
    const seen = new Map(layout?.nodes.map((n) => [n.key, n.seen]));
    // What is hidden, cut off or beyond the edge cannot be shown.
    const shows = (f: Has['found'][number]) => {
      if (!seen.has(f.key) || f.box.w === 0 || f.box.h === 0) return false;
      const part = seen.get(f.key);
      return (
        (!part || (part.w > 0 && part.h > 0 && meets(f.box, part))) &&
        meets(f.box, { x: 0, y: 0, w: box.w, h: box.h })
      );
    };
    const has = layout?.has?.words === words ? layout.has.found : [];
    return [
      ...(hasWords(name, words) ? [{ on: id, key: null }] : []),
      ...has.filter(shows).map(({ key }) => ({ on: id, key })),
    ];
  });
}

/** Where a hit is on the canvas: the words themselves, all of a note, or an artboard with that name. */
export function placeOf(grounds: Ground[], notes: Note[], hit: Hit): Box | null {
  if ('note' in hit) {
    const note = notes.find((n) => n.id === hit.note);
    return note ? noteBox(note) : null;
  }
  const on = grounds.find((g) => g.id === hit.on);
  if (!on || hit.key === null) return on?.box ?? null;
  const box = on.layout?.has?.found.find((f) => f.key === hit.key)?.box;
  return box ? { ...box, x: box.x + on.box.x, y: box.y + on.box.y } : null;
}

/** How an artboard stands: it said where the words are, it has yet to, or it is not even drawn. */
export type Standing = 'said' | 'asked' | 'undrawn';
export function standingOf({ layout, broken }: Ground, words: string): Standing {
  // One that cannot be drawn may still show what it did before, but its frame is not heard any more.
  if (broken || layout?.has?.words === words) return 'said';
  return layout ? 'asked' : 'undrawn';
}
