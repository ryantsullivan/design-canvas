// A line of words with a look of their own in it, such as one bold word: how it is read from the code, and
// how it is written back. To a person it is one text.
import { alignedTo } from './mergeWords.ts';
import type { Lettered, Lettering } from './protocol';
import type { SourceElement, StyleValues, Written } from './studio';
import { PIECE, saysOf } from './wordPieces.ts';

/** Words as they stand in the code: written there, or in an element that holds nothing else. */
export type Said = string | { id: string; words: Said[] };

/** An element around words: one that is there, or a new one. */
export interface Around {
  id?: string;
  name?: string;
  props?: Record<string, string | number | boolean>;
  style?: StyleValues;
}

/** Words that look alike, as an edit takes them. */
export interface SomeWords {
  text: string;
  in?: Around[];
}

/** One of the lines of an element: where it is, what is not typed over, and what it was. */
export interface Line {
  at: number;
  skip: [number, number];
  was: string;
  /** How many there were. */
  of: number;
}

export const LETTERINGS = ['bold', 'italic', 'underline'] as const;
export const STYLE_OF = {
  bold: 'fontWeight',
  italic: 'fontStyle',
  underline: 'textDecoration',
} as const satisfies Record<Lettering, string>;

/** The lines of an element. One that holds nothing yet has an empty one. */
export function linesOf(e: SourceElement): Said[][] {
  if (e.lines?.length) return e.lines;
  return e.texts.length > 0 ? e.texts.map((text) => [text]) : [[]];
}

export const flat = (said: Said[]): string =>
  said.map((s) => (typeof s === 'string' ? s : flat(s.words))).join('');

const without = (said: Said[] | undefined, [before, after]: Line['skip']): Said[] | null =>
  !said || before + after > said.length || (before + after === said.length && before + after > 0)
    ? null
    : said.slice(before, said.length - after);

/** What the line has now, whose words were last `there`; null when it is gone. */
export function lineIn(
  e: SourceElement,
  { at, skip, was, of }: Line,
  there?: string,
): { at: number; said: Said[] } | null {
  const lines = linesOf(e);
  const last = (there ?? was).trim();
  const has = (line: number) => {
    const said = without(lines[line], skip);
    return said && { at: line, said };
  };
  const same = (line: number) => {
    const found = has(line);
    return found && flat(found.said).trim() === last ? found : null;
  };
  const here = same(at);
  if (here) return here;
  const moved = lines.findIndex((_, line) => !!same(line));
  if (moved >= 0) return has(moved);
  // Among as many as before it is still at its place, with other words.
  return lines.length === of ? has(at) : null;
}

/** Which of the texts of an element a line is, when it is no more than that. */
export function runOf(e: SourceElement, line: number, [before]: Line['skip']): number {
  const own = (said: Said[]) => said.filter((s) => typeof s === 'string').length;
  const lines = linesOf(e);
  return lines
    .slice(0, line)
    .reduce((n, said) => n + own(said), own(lines[line]!.slice(0, before)));
}

/** The words of a line with the elements they stand in, which are all there. */
export const wordsIn = (said: Said[], around: Around[] = []): SomeWords[] =>
  said.flatMap((s) =>
    typeof s === 'string' ? [{ text: s, in: around }] : wordsIn(s.words, [...around, { id: s.id }]),
  );

/** What has to be known of the elements in the line to write it. */
export interface Setting {
  /** The element that is written in, as it was opened. */
  e: SourceElement;
  /** Those in its line, as they were then, by their ids. */
  pieces: Map<string, SourceElement>;
  /** The id that one of them has now, or null when it is gone. */
  now: (id: string) => string | null;
  /** The value of a look, by the names of the kit. */
  value: (what: Lettering, on: boolean) => string | number;
  /** Whether the line is all that the element says, so that what counts for all of it is the element's. */
  whole: boolean;
  /** The styles of the element that this writing has changed. They are added to. */
  styled: Set<string>;
}

/** Tags that look as the words around them without a style. */
const PLAIN = /^(p|span|div|li|a|label|td)$/;

/** Plain values of what is written on an element, to write one like it. */
const plainly = <T>(all: Record<string, Written>) =>
  Object.fromEntries(
    Object.entries(all).flatMap(([name, w]) =>
      'value' in w && w.value !== null ? [[name, w.value]] : [],
    ),
  ) as T;

/** An element around words while its style is worked out. */
interface Piece {
  id: string;
  was: SourceElement;
  name: string;
  style: StyleValues;
}

/**
 * What a line is in the code: its words with the elements around them, and what changes in the style of the
 * element that holds it.
 */
export function written(
  { bits, own, pieces: looks }: Lettered,
  { e, pieces, now, value, whole, styled }: Setting,
): { words: SomeWords[]; style: StyleValues } {
  // How the element itself looks in the end.
  const all = { ...own };
  const style: StyleValues = {};
  for (const what of LETTERINGS) {
    const name = STYLE_OF[what];
    const was = e.style[name];
    const seen = new Set(bits.filter((b) => b.text.trim()).map((b) => b.look[what]));
    // A line under all of the words goes on under each, so it is given to the others instead.
    const to = seen.size === 1 ? [...seen][0]! : what === 'underline' ? false : own[what];
    if (whole && to !== own[what] && !(was && 'code' in was)) {
      all[what] = to;
      styled.add(name);
      style[name] = !to && was && PLAIN.test(e.name) ? null : value(what, to);
    } else if (styled.has(name))
      style[name] = was && 'value' in was ? (was.value as string | number | null) : null;
  }

  const words = bits.map((bit): SomeWords => {
    const around = bit.in.flatMap((id): Piece[] => {
      const was = pieces.get(id);
      return was ? [{ id, was, name: was.name, style: {} }] : [];
    });
    const extra: StyleValues = {};
    const give = (name: string, to: string | number) => {
      const inner = around.at(-1);
      (inner?.name === 'span' ? inner.style : extra)[name] = to;
    };
    for (const what of LETTERINGS) {
      const name = STYLE_OF[what];
      const want = bit.look[what];
      const saying = around.filter((p) => saysOf(p.was, name));
      const shows = (p: Piece | undefined) => (p ? !!looks[p.id]?.[what] : all[what]);
      // A line under words goes on under all that is in them, whatever that says.
      const is =
        what === 'underline'
          ? all[what] || around.some(shows)
          : shows(saying.at(-1) ?? around.findLast((p) => looks[p.id]?.[what] !== own[what]));
      const needless = saying.length > 0 && want === all[what] && all[what] !== own[what];
      if (is === want && !needless) continue;
      const other = around.filter((p) => shows(p) !== want);
      if (want !== all[what]) give(name, value(what, want));
      else if (saying.length === 0) for (const p of other) p.style[name] = value(what, want);
      else
        for (const p of saying) {
          // One that code works out stays, and the words in it say otherwise.
          if ('code' in saysOf(p.was, name)!) give(name, value(what, want));
          else if (p.was.style[name]) p.style[name] = null;
          else p.name = 'span';
        }
    }
    const kept = around.flatMap((p): Around[] => {
      const { was, name } = p;
      const changed = name !== was.name || Object.keys(p.style).length > 0;
      const left = { ...plainly<StyleValues>(was.style), ...p.style };
      for (const [n, v] of Object.entries(left)) if (v === null) delete left[n];
      const code = Object.values(was.style).some((w) => 'code' in w);
      const more = code || Object.keys(left).length + Object.keys(was.props).length > 0;
      if (changed && name === 'span' && !more && !was.pinned) return [];
      const id = now(p.id);
      if (id === null) return [{ name, props: plainly(was.props), style: left }];
      return [
        {
          id,
          ...(name === was.name ? {} : { name }),
          ...(Object.keys(p.style).length > 0 ? { style: p.style } : {}),
        },
      ];
    });
    if (bit.link) kept.push({ name: 'a', props: { href: bit.link } });
    if (Object.keys(extra).length > 0) kept.push({ style: extra });
    return { text: bit.text, in: kept };
  });
  return { words: joined(words), style };
}

const isNewLink = ({ id, name }: Around) => name === 'a' && id === undefined;
/** Whether words stand in a link that is new. */
export const leads = ({ in: around = [] }: SomeWords): boolean => around.some(isNewLink);
/** The same, with the kit's own component for each new link. */
export const withKitLinks = (words: SomeWords[]): SomeWords[] =>
  words.map(({ text, in: around = [] }) => ({
    text,
    in: around.map((one) => (isNewLink(one) ? { ...one, name: 'Link' } : one)),
  }));

/** Words beside each other with the same around them are one. */
export function joined(words: SomeWords[]): SomeWords[] {
  const all: SomeWords[] = [];
  for (const { text, in: around = [] } of words) {
    const before = all.at(-1);
    if (!text) continue;
    if (before && JSON.stringify(before.in) === JSON.stringify(around)) before.text += text;
    else all.push({ text, in: around });
  }
  return all;
}

/** Words with some of them changed by others: whoever wrote a word says how it looks. */
export function dressed(text: string, mine: SomeWords[], theirs: SomeWords[]): SomeWords[] {
  const all = (words: SomeWords[]) => words.map((w) => w.text).join('');
  const lookAt = (words: SomeWords[], at: number) => {
    let end = 0;
    return (words.find((w) => (end += w.text.length) > at) ?? words.at(-1))?.in ?? [];
  };
  const [own, other] = [alignedTo(all(mine), text), alignedTo(all(theirs), text)];
  let last: Around[] = [];
  return joined(
    own.flatMap(({ text: piece, at }, i) => {
      const there = other[i]!.at;
      // A word can be half bold.
      return piece.split('').map((letter, n) => {
        last = at >= 0 ? lookAt(mine, at + n) : there >= 0 ? lookAt(theirs, there + n) : last;
        return { text: letter, in: last };
      });
    }),
  );
}

const idsIn = (said: Said[]): string[] =>
  said.flatMap((s) => (typeof s === 'string' ? [] : [s.id, ...idsIn(s.words)]));

type Find = (id: string) => SourceElement | undefined;

/** What holds words and nothing else. */
const TEXT = /^(p|h[1-6]|li|td|th|a|label|blockquote|figcaption|button|span)$/;
/** Whether an element is there only for how its words look. */
const isLook = (e: SourceElement | undefined): boolean =>
  !!e &&
  PIECE.test(e.name) &&
  Object.keys(e.props).length === 0 &&
  Object.keys(e.style).every((name) => LETTERINGS.some((what) => STYLE_OF[what] === name));

/** Whether a line is one text to a person: words stand between its elements, or all that is in it is there
 * for how the words look. A row of labels is not, where each is a text of its own. */
const isText = (e: SourceElement, said: Said[], find: Find): boolean => {
  if (said.some((s) => typeof s === 'string' && s.trim())) return true;
  const ids = said.flatMap((s) => (typeof s === 'string' ? [] : [s.id]));
  if (ids.length < 2 || !TEXT.test(e.name)) return false;
  return ids.every((id) => isLook(find(id)));
};

/** The elements that are only words of an element, such as a bold one. */
export const amongWords = (e: SourceElement | undefined, find: Find): string[] =>
  !e?.lines ? [] : e.lines.filter((said) => isText(e, said, find)).flatMap(idsIn);

/** Whether every word of an element is in one that is there for its look, as with a bold and an italic one
 * and nothing else. */
export const isBare = (e: SourceElement, find: Find): boolean =>
  !e.texts.some((t) => t.trim()) && amongWords(e, find).length > 0;

/** The elements in the lines of an element, by their ids. */
export const piecesIn = (e: SourceElement, elements: SourceElement[]) => {
  const ids = new Set(linesOf(e).flatMap(idsIn));
  return new Map(elements.filter((p) => ids.has(p.id)).map((p) => [p.id, p]));
};

/** The element whose line an element stands in, when it is one of its words to a person. */
export function holderOf(e: SourceElement, elements: SourceElement[]): SourceElement | null {
  const around = e.parent ? elements.find((x) => x.id === e.parent) : undefined;
  if (!around) return null;
  return (
    holderOf(around, elements) ??
    (amongWords(around, (id) => elements.find((x) => x.id === id)).includes(e.id) ? around : null)
  );
}
