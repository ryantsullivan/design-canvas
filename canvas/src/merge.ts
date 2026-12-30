// Changing code and values so that what somebody else did to them stays, or saying that it cannot be done.
import type * as Y from 'yjs';
import { mergeWords } from './mergeWords';

/** Change a text with small edits where it differs, so what two people do in it merges. */
export function rewrite(text: Y.Text, next: string) {
  const now = text.toString();
  if (now === next) return;
  const change = () => {
    // From the end, so that the places before stay what they are.
    for (const [from, to, into] of splices(now, next).reverse()) {
      text.delete(from, to - from);
      text.insert(from, into);
    }
  };
  if (text.doc) text.doc.transact(change);
  else change();
}

/** Text to put in place of what is from one place to another. */
type Splice = [from: number, to: number, into: string];

/** The changes that make `next` of `now`, each without what stays at its start and end. */
const splices = (now: string, next: string): Splice[] =>
  hunks(now, next).map(([from, to, into]) => {
    const [head, tail] = shared(now.slice(from, to), into);
    return [from + head, to - tail, into.slice(head, into.length - tail)];
  });

/** How much two texts have in common at their start and at their end, in whole characters. */
function shared(now: string, next: string): [number, number] {
  let start = 0;
  const most = Math.min(now.length, next.length);
  while (start < most && now[start] === next[start]) start++;
  let tail = 0;
  while (tail < most - start && now.at(-1 - tail) === next.at(-1 - tail)) tail++;
  // Half of a character outside the basic plane, such as an emoji, is no character: take all of it.
  if (start > 0 && /[\uD800-\uDBFF]/.test(now[start - 1]!)) start--;
  if (tail > 0 && /[\uDC00-\uDFFF]/.test(now.at(-tail)!)) tail--;
  return [start, tail];
}

/** Comparing this many lines with each other takes a few milliseconds. */
const COMPARED = 4_000_000;

/**
 * What to put where to make `next` of `now`: from, to and the text. Lines that stay between two changes
 * are left alone, so that taking the change back leaves what somebody did there since.
 */
function hunks(now: string, next: string): Splice[] {
  const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let [a, b] = [lines(now), lines(next)];
  const most = Math.min(a.length, b.length);
  let head = 0;
  while (head < most && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < most - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
  const start = a.slice(0, head).join('').length;
  [a, b] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
  const width = b.length + 1;
  if (a.length * b.length > COMPARED) return [[start, start + a.join('').length, b.join('')]];
  // The most lines that both can keep from here to the end.
  const kept = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      kept[i * width + j] =
        a[i] === b[j]
          ? kept[(i + 1) * width + j + 1]! + 1
          : Math.max(kept[(i + 1) * width + j]!, kept[i * width + j + 1]!);
  const out: Splice[] = [];
  /** Lines in place of as many others are a change each. */
  const put = (from: number, old: string[], into: string[]) => {
    if (old.length !== into.length)
      return out.push([from, from + old.join('').length, into.join('')]);
    old.forEach((line, n) => {
      if (line !== into[n]) out.push([from, from + line.length, into[n]!]);
      from += line.length;
    });
  };
  let [i, j, at] = [0, 0, start];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      at += a[i++]!.length;
      j++;
      continue;
    }
    const [from, first, then] = [at, i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j]))
      if (j >= b.length || (i < a.length && kept[(i + 1) * width + j]! >= kept[i * width + j + 1]!))
        at += a[i++]!.length;
      else j++;
    put(from, a.slice(first, i), b.slice(then, j));
  }
  return out;
}

/** Between these a piece of code is one name or value. */
const ENDS = '<>{}()[]"\',;`';
const MARKS = '<>{}';

/** From the last of `ends` before a place to the next one after it. */
function between(text: string, at: number, ends: string): [number, number] {
  let [from, to] = [at, at];
  while (from > 0 && !ends.includes(text[from - 1]!)) from--;
  while (to < text.length && !ends.includes(text[to]!)) to++;
  return [from, to];
}

/** The words of an element, the text in quotes, or the name or value that a place is in. */
function part(text: string, at: number): [number, number] {
  const [left, right] = between(text, at, MARKS);
  const inside = text.slice(left, right);
  const words =
    text[left - 1] === '>'
      ? text[left - 2] !== '='
      : text[left - 1] === '}' && !/[;=)]/.test(inside);
  if (words && (text[right] === '<' || text[right] === '{')) return [left, right];
  let [open, quote] = [-1, ''];
  for (let i = left; i < at; i++) {
    const c = text[i]!;
    if (open >= 0) open = c === quote || (c === '\n' && quote !== '`') ? -1 : open;
    else if (c === '"' || c === "'" || c === '`') [open, quote] = [i + 1, c];
  }
  // One that does not end on its line is an apostrophe, as in a comment.
  const [rest = ''] = text.slice(at, right).split(quote === '`' ? /$/ : '\n');
  const close = open < 0 ? -1 : rest.indexOf(quote);
  return close < 0 ? between(text, at, ENDS) : [open, at + close];
}

/** All of the words or the value that a change is in: half of it from one hand is not what either meant. */
function whole(text: string, [from, to]: Splice): [number, number] {
  let [start, end] = [part(text, from)[0], part(text, to)[1]];
  while (start < from && /\s/.test(text[start]!)) start++;
  while (end > to && /\s/.test(text[end - 1]!)) end--;
  return [start, end];
}

/** A change that only writes down the id of an element, as for a comment on it, right behind its name. */
function idIn(text: string, [from, to, into]: Splice): Splice | null {
  if (from !== to) return null;
  // The same change can be said to begin a few letters later.
  while (from > 0 && text[from - 1] === into.at(-1)) {
    into = into.at(-1)! + into.slice(0, -1);
    from--;
  }
  return /^\s+data-dc-id="[^"]*"$/.test(into) ? [from, from, into] : null;
}

/** Whether a piece of code is one element or several, none of them cut. */
function elements(code: string): boolean {
  const text = code.trim();
  if (!/^<[\w.>]/.test(text) || !/(\/>|<\/[\w.]*>)$/.test(text)) return false;
  const count = (mark: RegExp) => text.match(mark)?.length ?? 0;
  return count(/<[\w.>]/g) === count(/\/>|<\/[\w.]*>/g);
}

/**
 * A change that only takes something out or puts something in can be said to begin at several places when
 * the same stands beside it, as with a copy. This is the last of them where it is whole elements, since a
 * copy goes behind.
 */
function late(text: string, one: Splice, others: Splice[]): Splice {
  const [from, to, into] = one;
  if (from !== to && into !== '') return one;
  const turning = into || text.slice(from, to);
  const size = turning.length;
  /** What it is when it begins some characters later, or earlier. */
  const moved = (by: number): Splice => {
    const cut = ((by % size) + size) % size;
    return [from + by, to + by, into && into.slice(cut) + into.slice(0, cut)];
  };
  const free = (at: number) => !others.some(([a, b]) => a <= at && at <= b);
  let [first, last] = [0, 0];
  while (to + last < text.length && text[to + last] === turning[last % size] && free(to + last + 1))
    last++;
  const before = (by: number) => turning[(((by - 1) % size) + size) % size];
  while (from + first > 0 && text[from + first - 1] === before(first) && free(from + first - 1))
    first--;
  for (let by = last; by >= first; by--) {
    const then = moved(by);
    if (elements(then[2] || text.slice(then[0], then[1]))) return then;
  }
  return one;
}

/**
 * Put an id into the change that writes its element anew, such as one that wraps it. Says whether the id is
 * where it belongs: on the element, or gone with it.
 */
function carry(text: string, [at, , id]: Splice, over: Splice): boolean {
  if (over[2] === '') return true;
  // It can begin in the middle of a tag.
  const tagAt = text.lastIndexOf('<', over[0] - 1);
  if (tagAt >= 0 && over[0] > 0 && !text.slice(tagAt, over[0]).includes('>')) {
    over[2] = text.slice(tagAt, over[0]) + over[2];
    over[0] = tagAt;
  }
  const [from, to, into] = over;
  const name = /<([\w.]+)$/.exec(text.slice(from, at))?.[1];
  if (!name) return false;
  const all = (some: string) => [...some.matchAll(new RegExp(`<${name}(?![\\w.])`, 'g'))];
  const then = all(into);
  if (then.length === 0) return true;
  if (then.length !== all(text.slice(from, to)).length) return false;
  const tag = then[all(text.slice(from, at + 1)).length - 1]!;
  const end = tag.index + tag[0].length;
  if (!/^\s+data-dc-id=/.test(into.slice(end))) over[2] = into.slice(0, end) + id + into.slice(end);
  return true;
}

/** Words with a call or an expression among them, of which half is not what either meant. */
const WORKED = /[\w)]\(|[<>{}`$]/;

/**
 * What two changes make of the same words, by whole words: such as the end that one gave a sentence and the
 * start that the other did. Null when both changed the same ones, or when it is no text but a value.
 */
function wordsOfBoth(was: string, ours: string, theirs: string): string | null {
  if ([was, ours, theirs].some((text) => WORKED.test(text) || !/\p{L}{2}/u.test(text))) return null;
  // One word is a name as often as it is text.
  if (![was, ours, theirs].some((text) => /\S\s+\S/.test(text))) return null;
  const { text, over } = mergeWords(was, was, ours, theirs);
  return over ? null : text;
}

/** Whether a stretch of code is words: what stands in an element, or in quotes. */
function isText(code: string, from: number, to: number): boolean {
  const [left, right] = [part(code, from)[0], part(code, to)[1]];
  const [before, after] = [code[left - 1] ?? '', code[right] ?? ''];
  if (/["'`]/.test(before)) {
    if (before !== after) return false;
    const [, prop] = /([\w-]+)=$/.exec(code.slice(0, left - 1)) ?? [];
    if (prop) return !/^(className|style|src|href|d|points|transform|viewBox)$/.test(prop);
    // A text in the code, such as in a list. A look is a value, wherever it is.
    const style = code.lastIndexOf('style={{', left);
    if (style >= 0 && !code.slice(style, left).includes('}}')) return false;
    return !/\d(px|r?em|%|v[hw]|m?s|fr)\b/.test(code.slice(left, right));
  }
  return /[<{]/.test(after) && (before === '>' ? code[left - 2] !== '=' : before === '}');
}

/** Where both changed the words of one text, one change that has both, in place of theirs. */
function wordsJoined(base: string, mine: Splice[], others: Splice[]): [Splice[], Splice[]] | null {
  let [own, their] = [mine, others];
  for (const m of mine) {
    const [from, to] = whole(base, m);
    const inside = (some: Splice[]) => some.filter(([a, b]) => from <= a && b <= to);
    const [a, b] = [inside(own), inside(their)];
    if (a.length === 0 || b.length === 0) continue;
    if (!isText(base, from, to)) return null;
    const text = (some: Splice[]) => {
      let out = base.slice(from, to);
      for (const [x, y, into] of [...some].sort((p, q) => q[0] - p[0]))
        out = out.slice(0, x - from) + into + out.slice(y - from);
      return out;
    };
    const both = wordsOfBoth(base.slice(from, to), text(a), text(b));
    if (both === null) return null;
    own = [...own.filter((one) => !a.includes(one)), [from, to, both]];
    their = their.filter((one) => !b.includes(one));
  }
  return [own, their];
}

/**
 * `ours` with what `theirs` changed since `base`, or null when both changed the same words or the same
 * value. text.rs has the same for suggestions. An id that was written down is no change of what it is on,
 * and goes with it. With `words`, two changes of the same words are joined where each is about others of them.
 */
export function mergeText(
  base: string,
  ours: string,
  theirs: string,
  words = false,
): string | null {
  if (ours === base || ours === theirs) return theirs;
  if (theirs === base) return ours;
  const same = ([a, b, c]: Splice, [x, y, z]: Splice) => a === x && b === y && c === z;
  let mine = splices(base, ours);
  let others = splices(base, theirs).filter((t) => !mine.some((m) => same(m, t)));
  const joined = words && wordsJoined(base, mine, others);
  if (joined) [mine, others] = joined;
  for (const m of mine) {
    if (idIn(base, m)) continue;
    const [a, b] = whole(base, m);
    for (const t of others) {
      if (idIn(base, t)) continue;
      const [c, d] = whole(base, t);
      if ((a < d && c < b) || a === c || (a === b && c < a && a < d) || (c === d && a < c && c < b))
        return null;
    }
  }
  const ids: Splice[] = [];
  const rest = (some: Splice[]) => some.filter((one) => !idIn(base, one));
  const marks = [...mine, ...others].map((one) => idIn(base, one)).filter((id) => id !== null);
  if (marks.length > 0) {
    const [own, their] = [rest(mine), rest(others)];
    mine = own.map((one) => late(base, one, [...own.filter((o) => o !== one), ...their]));
    others = their.map((one) => late(base, one, [...their.filter((o) => o !== one), ...own]));
    for (const id of marks) {
      // Of two for one element, `ours` stays.
      if (ids.some(([at]) => at === id[0])) continue;
      const over = [...mine, ...others].find(([from, to]) => from < id[0] && id[0] < to);
      if (!over) ids.push(id);
      else if (!carry(base, id, over)) return null;
    }
  }
  // From the end, and an id before what else is put in at the same place.
  const all = [...ids, ...mine, ...others].map((one, n) => ({ one, id: n < ids.length }));
  all.sort((a, b) => b.one[0] - a.one[0] || +a.id - +b.id || b.one[1] - a.one[1]);
  let out = base;
  for (const { one } of all) out = out.slice(0, one[0]) + one[2] + out.slice(one[1]);
  return out;
}

type Texts = [was: string, ours: string, theirs: string];

const read = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether two values are the same, in whatever order their fields are. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isFields(a) || !isFields(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && same(a[k], b[k]));
}

/**
 * The same for a value as JSON, field by field. `undefined` is one that is not there. With `words`, two changes
 * of one text are joined as in code.
 */
export function mergeValue(
  base: string | undefined,
  ours: string | undefined,
  theirs: string | undefined,
  words = false,
): { is: string | undefined } | null {
  if (ours === base || ours === theirs) return { is: theirs };
  if (theirs === base) return { is: ours };
  if (base === undefined || ours === undefined) return null;
  const [was, now] = [read(base), read(ours)];
  if (same(now, was)) return { is: theirs };
  if (theirs === undefined) return null;
  const to = read(theirs);
  if (same(now, to)) return { is: theirs };
  if (Array.isArray(was) && Array.isArray(now) && Array.isArray(to)) {
    // Such as the order of the artboards: what came and went since stays so.
    const came = now.filter((x) => !was.some((y) => same(x, y)) && !to.some((y) => same(x, y)));
    const went = was.filter((x) => !now.some((y) => same(x, y)));
    const all = to.filter((x) => !went.some((y) => same(x, y)));
    return { is: JSON.stringify([...all, ...came]) };
  }
  if (!isFields(was) || !isFields(now) || !isFields(to)) return null;
  const out = { ...now };
  for (const key of new Set([...Object.keys(was), ...Object.keys(to)])) {
    if (same(was[key], to[key]) || same(now[key], to[key])) continue;
    if (!same(now[key], was[key])) {
      const all = [was[key], now[key], to[key]];
      const both =
        words && all.every((x) => typeof x === 'string') && wordsOfBoth(...(all as Texts));
      if (typeof both !== 'string') return null;
      out[key] = both;
      continue;
    }
    if (key in to) out[key] = to[key];
    else delete out[key];
  }
  return { is: JSON.stringify(out) };
}
