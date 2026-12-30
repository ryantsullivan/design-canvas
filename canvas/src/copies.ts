// Which one is meant of what a loop draws several times, by its words and those of its row.
import type { LaidOut } from './protocol';
import type { OneOf } from './threads';

/** One of them as it is drawn now. */
export interface Copy {
  node: LaidOut;
  words?: string;
  /** The words of the row that it is in, when that has more. */
  row?: string;
}

/** Each of `all`, which are the same element, with its words and those of its row. */
export function copiesOf(all: LaidOut[], nodes: LaidOut[]): Copy[] {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const around = (one: LaidOut) => {
    const out: LaidOut[] = [];
    for (let n: LaidOut | undefined = one; n; n = n.parent ? byKey.get(n.parent) : undefined)
      out.push(n);
    return out;
  };
  // How many of them each thing around them holds.
  const holds = new Map<LaidOut, number>();
  for (const n of all.flatMap(around)) holds.set(n, (holds.get(n) ?? 0) + 1);
  return all.map((node) => {
    // The largest thing around it that holds no other of them.
    const row = around(node).findLast((n) => holds.get(n) === 1)?.says;
    const words = node.says;
    return { node, ...(words ? { words } : {}), ...(row && row !== words ? { row } : {}) };
  });
}

/** How much two rows have in common, from 0 to 1. */
function alike(a: string, b: string): number {
  const [had, has] = [a.split(/\s+/), b.split(/\s+/)];
  const left = [...has];
  let same = 0;
  for (const word of had) {
    const at = left.indexOf(word);
    if (at < 0) continue;
    left.splice(at, 1);
    same++;
  }
  return same / Math.max(had.length, has.length);
}

/**
 * The one that was meant, wherever it is in the list now, or null when it is gone. A row that was reworded counts as
 * the same one while the list is no shorter. In a shorter one it may be another that is like it, unless the comment is
 * on what the row begins with, which names it.
 */
export function sameCopy(copies: Copy[], was: OneOf): LaidOut | null {
  const row = was.row ?? was.words;
  const there = copies[was.n - 1]?.node ?? null;
  // Without words nothing else tells them apart.
  if (!row) return there;
  const [only] = copies;
  if (copies.length === 1 && !(only!.row ?? only!.words)) return only!.node;
  const all = copies.map((c, i) => {
    const now = c.row ?? c.words ?? '';
    return {
      node: c.node,
      far: Math.abs(i + 1 - was.n),
      same: now === row && c.words === was.words,
      named: !!was.words && c.words === was.words && row.startsWith(was.words),
      alike: alike(row, now),
    };
  });
  const nearest = (some: typeof all) => some.sort((a, b) => a.far - b.far)[0]?.node ?? null;
  const same = nearest(all.filter((c) => c.same));
  if (same) return same;
  const like = all.filter((c) => c.alike > 0.5 && (copies.length >= was.of || c.named));
  const most = Math.max(...like.map((c) => c.alike));
  const found = nearest(like.filter((c) => c.alike === most));
  return found ?? (copies.length === was.of ? there : null);
}
