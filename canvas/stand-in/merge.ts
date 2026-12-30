// A stand-in for the engine's `/merge`, with the same answers and the same words when it refuses.
import type { Artboard, Suggestion, Whole } from '../src/design.ts';
import { followed } from '../src/follow.ts';
import { mergeText } from '../src/merge.ts';
import type { MergeResult } from '../src/studio.ts';
import { compile, edit } from './tsx.ts';

/** `to` with those ids of `from` that are written in its code and not in that of `to`. */
function withIdsOf(from: string, to: string): string {
  const [had, has] = [from, to].map((source) => compile(source).elements);
  const now = followed(had!, has!);
  const lost = had!.filter((e) => !/^n[\d.]+$/.test(e.id) && !has!.some((x) => x.id === e.id));
  return lost.reduce((source, { id }) => {
    const pinned = now[id] && edit(source, [{ op: 'pin', id: now[id], name: id }]);
    return pinned && pinned.ok ? pinned.source : source;
  }, to);
}

/** An id that was only written down since `before` is no change of the line it is on. */
function mergeSource(before: string, now: string, after: string): string | null {
  const merged = mergeText(before, now, after);
  if (merged !== null) return merged;
  const level = withIdsOf(now, before);
  return mergeText(level, now, withIdsOf(level, after));
}

function mergeBoard(before: Artboard, now: Artboard, after: Artboard): Artboard | null {
  const out: Artboard = { ...now };
  const text = JSON.stringify;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (text(before[key]) === text(after[key]) || text(now[key]) === text(after[key])) continue;
    if (text(now[key]) !== text(before[key])) return null;
    if (after[key] === undefined) delete out[key];
    else out[key] = after[key];
  }
  return out;
}

export function merge(
  { artboard: id, before, after }: Suggestion,
  now: Whole | null,
  /** Whether an artboard is on the canvas, or is to come with another suggestion. */
  about: (id: string) => 'there' | 'suggested' | 'none',
): MergeResult {
  const no = (message: string): MergeResult => ({ ok: false, message });
  if (!before) {
    if (now) return no(`There is an artboard \`${id}\` by now.`);
    const { of } = after!.board;
    if (!of || about(of) === 'there')
      return { ok: true, result: after!, ids: {}, changes: [], left_out: 0 };
    if (about(of) === 'suggested')
      return no(`It belongs to \`${of}\`, which is a suggestion too. Accept that one first.`);
    const { of: _, ...board } = after!.board;
    return {
      ok: true,
      result: { ...after!, board: board as Artboard },
      ids: {},
      changes: [],
      left_out: 0,
    };
  }
  if (!after) {
    if (!now || now.source === withIdsOf(now.source, before.source))
      return { ok: true, result: null, ids: {}, changes: [], left_out: 0 };
    return no('The artboard changed since this suggestion to remove it.');
  }
  if (!now) return no('The artboard is not on the canvas any more.');
  const source = mergeSource(before.source, now.source, after.source);
  if (source === null) return no('The same part of the artboard changed since this suggestion.');
  const board = mergeBoard(before.board, now.board, after.board);
  if (!board) return no('The same part of the artboard changed since this suggestion.');
  const ids = followed(compile(now.source).elements, compile(source).elements);
  return { ok: true, result: { board, source }, ids, changes: [], left_out: 0 };
}
