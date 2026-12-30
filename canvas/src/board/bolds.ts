// Which of an item's words are bold: all of them, or some. Those are kept as words with the place they
// have among the same ones, so that a change to the others loses nothing. `crates/design-model` reads
// them in the same way.
import { holdsWords, type Item } from './items';

/** Some words that are bold, and which of the places they are in, from 1, which is also the usual. */
export interface BoldWords {
  words: string;
  nth?: number;
}
/** From one letter up to another. */
export type Range = [from: number, to: number];

/** Where `words` begin in `text` for the time `nth`, or -1. */
function placeOf(text: string, { words, nth = 1 }: BoldWords): number {
  let at = words ? text.indexOf(words) : -1;
  for (let n = 1; n < nth && at >= 0; n++) at = text.indexOf(words, at + 1);
  return at;
}

/** In order, without the spaces at their ends, and as one where only spaces are between them. */
function joined(text: string, ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const words = text.slice(start, end);
    const from = start + words.length - words.trimStart().length;
    const to = from + words.trim().length;
    if (to <= from) continue;
    const last = out.at(-1);
    if (last && !text.slice(last[1], from).trim()) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The bold letters of an item that is not bold as a whole. */
export function boldIn(item: Item): Range[] {
  const { text = '', bold, boldWords } = item;
  if (bold || !boldWords?.length || !holdsWords(item)) return [];
  return joined(
    text,
    boldWords.flatMap((one): Range[] => {
      const at = placeOf(text, one);
      return at < 0 ? [] : [[at, at + one.words.length]];
    }),
  );
}

/** An item with just these letters bold. */
export function withBolds({ bold: _, boldWords: _was, ...item }: Item, ranges: Range[]): Item {
  const { text = '' } = item;
  const all = joined(text, ranges);
  if (all.length === 0) return item;
  if (all.length === 1 && text.slice(...all[0]!) === text.trim()) return { ...item, bold: true };
  const boldWords = all.map(([from, to]): BoldWords => {
    const words = text.slice(from, to);
    let nth = 1;
    for (let at = text.indexOf(words); at < from; at = text.indexOf(words, at + 1)) nth++;
    return nth > 1 ? { words, nth } : { words };
  });
  return { ...item, boldWords };
}

/** An item with the letters between two places bold, or not bold when all of them were. */
export function turnedBold(item: Item, from: number, to: number): Item {
  const { text = '' } = item;
  const were: Range[] = item.bold ? [[0, text.length]] : boldIn(item);
  const [now] = joined(text, [[from, to]]);
  if (!now) return item;
  if (!were.some(([a, b]) => a <= now[0] && b >= now[1])) return withBolds(item, [...were, now]);
  return withBolds(
    item,
    were.flatMap(([a, b]): Range[] => [
      [a, Math.min(b, now[0])],
      [Math.max(a, now[1]), b],
    ]),
  );
}

/** An item with other words, in which those that were bold still are. */
export function boldsKept(was: Item, item: Item): Item {
  const ranges = boldIn(was);
  if (ranges.length === 0) return item;
  const [before, after] = [was.text ?? '', item.text ?? ''];
  const least = Math.min(before.length, after.length);
  let start = 0;
  while (start < least && before[start] === after[start]) start++;
  let end = 0;
  while (end < least - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  const by = after.length - before.length;
  // What is put in or taken out in the middle of bold words is bold as they are.
  const moved = (at: number) =>
    at <= start ? at : at >= before.length - end ? at + by : Math.min(at, after.length - end);
  return withBolds(
    item,
    ranges.map(([from, to]) => [
      from === start && from >= before.length - end ? from + by : moved(from),
      moved(to),
    ]),
  );
}

/** A line in pieces that are bold or not, for a line that begins at `at` in the words. */
export function piecesOf(
  line: string,
  at: number,
  ranges: Range[],
): { words: string; bold: boolean }[] {
  const out: { words: string; bold: boolean }[] = [];
  let done = 0;
  const put = (to: number, bold: boolean) => {
    if (to > done) out.push({ words: line.slice(done, to), bold });
    done = Math.max(done, to);
  };
  for (const [from, to] of ranges) {
    put(Math.min(line.length, from - at), false);
    put(Math.min(line.length, to - at), true);
  }
  put(line.length, false);
  return out;
}
