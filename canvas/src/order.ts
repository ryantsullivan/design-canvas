// Which of the things on an artboard lies over which. What is placed freely lies over what stands in
// the flow, whatever their order in the code, and a `zIndex` below nothing puts it under that.
import type { Op } from './studio.ts';

export type Way = 'front' | 'forward' | 'backward' | 'back';

/** Something straight inside a container, as its code has it. */
export interface Layer {
  id: string;
  free: boolean;
  /** Its `zIndex`, which is 0 when none is written. */
  z: number;
}

/**
 * The moves that put `moving`, in their order, before the one that is at `at` among the others, or last.
 * Each says a place among all the others at that time, as an edit counts.
 */
export function moves(
  all: string[],
  moving: string[],
  at: number,
): { id: string; index: number }[] {
  const next = all.filter((id) => !moving.includes(id))[at];
  const now = [...all];
  return moving.flatMap((id) => {
    const from = now.indexOf(id);
    if (from >= 0) now.splice(from, 1);
    const index = next === undefined ? now.length : now.indexOf(next);
    now.splice(index, 0, id);
    return from === index ? [] : [{ id, index }];
  });
}

/** Stands for all that is in the flow, which lies in one plane. */
const FLOW: Layer = { id: '', free: false, z: 0 };

/** The edits that change where some layers of a container lie. The outermost ones may have none around
 * them. Null when they are there already. */
export function restack(
  parent: { id: string; isolated: boolean } | null,
  layers: Layer[],
  picked: string[],
  way: Way,
): Op[] | null {
  const free = layers.filter((l) => l.free).sort((a, b) => a.z - b.z);
  // From the bottom up.
  const pile: Layer[] = [
    ...free.filter((l) => l.z < 0),
    ...(layers.some((l) => !l.free) ? [FLOW] : []),
    ...free.filter((l) => l.z >= 0),
  ];
  const isMoving = (l: Layer) => l.free && picked.includes(l.id);
  const moving = pile.filter(isMoving);
  if (moving.length === 0) return null;
  const rest = pile.filter((l) => !isMoving(l));
  let at = way === 'front' ? rest.length : 0;
  if (way === 'forward') {
    const over = pile[pile.indexOf(moving.at(-1)!) + 1];
    at = over === undefined ? rest.length : rest.indexOf(over) + 1;
  } else if (way === 'backward') {
    const under = pile[pile.indexOf(moving[0]!) - 1];
    at = under === undefined ? 0 : rest.indexOf(under);
  }
  if ([...rest.slice(0, at), ...moving, ...rest.slice(at)].every((l, i) => l === pile[i]))
    return null;

  const [under, over] = [rest[at - 1], rest[at]];
  const ids = layers.map((l) => l.id);
  const still = ids.filter((id) => !picked.includes(id) || !moving.some((l) => l.id === id));
  // Beside another free one, it takes the plane of that one and stands next to it in the code.
  // With no free one beside it, it is first in the code under the flow and last over it, since a press
  // goes to the last one that is drawn at a place.
  const [z, place] = under?.free
    ? [under.z, still.indexOf(under.id) + 1]
    : over?.free
      ? [over.z, still.indexOf(over.id)]
      : over
        ? [-1, 0]
        : [0, still.length];
  const styles = moving
    .filter((l) => l.z !== z)
    .map((l): Op => ({ op: 'setStyle', id: l.id, style: { zIndex: z === 0 ? null : z } }));
  const order = moves(
    ids,
    moving.map((l) => l.id),
    place,
  );
  return [
    // So that what is under everything in it still lies over its own background.
    ...(z < 0 && parent && !parent.isolated
      ? [{ op: 'setStyle' as const, id: parent.id, style: { isolation: 'isolate' } }]
      : []),
    ...styles,
    ...order.map((m): Op => ({ op: 'move', ...m })),
  ];
}
