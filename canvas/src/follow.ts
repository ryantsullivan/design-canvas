// Which element is which after an artboard's code changed. Ids go by place, so when Claude or another
// person adds something, the elements after it get other ids. What the person has picked, or is
// dragging, has to stay the same element.
import { holderOf } from './line';
import type { SourceElement } from './studio';

/** For every element that is surely still there: the id it had, and the one it has now. */
export function followed(before: SourceElement[], after: SourceElement[]): Record<string, string> {
  const ids: Record<string, string> = {};
  const pair = (a: SourceElement, b: SourceElement) => {
    ids[a.id] = b.id;
  };
  // A word that is bold now is still one of the words of the text around it.
  const words = (e: SourceElement) => e.whole ?? e.texts.join('');
  const whole = (e: SourceElement) => JSON.stringify([e.name, words(e), e.props, e.style]);
  const [old, now] = [before.map(whole), after.map(whole)];

  // What is the same from the start and from the end is itself; most changes are in one place.
  let start = 0;
  const most = Math.min(old.length, now.length);
  while (start < most && old[start] === now[start]) start++;
  let tail = 0;
  while (tail < most - start && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
  for (let i = 0; i < start; i++) pair(before[i]!, after[i]!);
  for (let i = 1; i <= tail; i++) pair(before.at(-i)!, after.at(-i)!);

  // Between them, the longest run of unchanged elements in the same order.
  const rows = old.length - start - tail;
  const cols = now.length - start - tail;
  const same = (r: number, c: number) => old[start + r] === now[start + c];
  const best = Array.from({ length: rows + 1 }, () => new Uint16Array(cols + 1));
  for (let r = rows - 1; r >= 0; r--)
    for (let c = cols - 1; c >= 0; c--)
      best[r]![c] = same(r, c)
        ? best[r + 1]![c + 1]! + 1
        : Math.max(best[r + 1]![c]!, best[r]![c + 1]!);

  /** Elements that changed in place: as many as before, and each the same kind of thing. */
  const changed = (r0: number, r1: number, c0: number, c1: number) => {
    const [from, to] = [before.slice(start + r0, start + r1), after.slice(start + c0, start + c1)];
    const alike = (from: SourceElement[], to: SourceElement[]) => {
      if (from.length !== to.length || !from.every((e, i) => e.name === to[i]!.name)) return false;
      from.forEach((e, i) => pair(e, to[i]!));
      return true;
    };
    const things = (some: SourceElement[], all: SourceElement[]) =>
      some.filter((e) => !holderOf(e, all));
    if (!alike(from, to)) alike(things(from, before), things(to, after));
  };
  let [r, c, r0, c0] = [0, 0, 0, 0];
  while (r < rows && c < cols) {
    if (same(r, c)) {
      changed(r0, r, c0, c);
      pair(before[start + r]!, after[start + c]!);
      [r0, c0] = [++r, ++c];
    } else if (best[r + 1]![c]! >= best[r]![c + 1]!) r++;
    else c++;
  }
  changed(r0, rows, c0, cols);
  return ids;
}
