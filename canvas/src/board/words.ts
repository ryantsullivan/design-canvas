// Words on a board: how they break into lines, and how tall that makes an item.
import { MOST, boxOf, holdsWords, isBold, type End, type Item } from './items';
import { boldIn, piecesOf } from './bolds';
import type { Box, Point, Sides } from '../geometry';
import { LABEL, type Spot } from './label';
import { endsAfter, LEAST_SIZE, LINE, MOST_SIZE, SIZE, lineOf, sizeFor } from './letters';
import { room } from './shapes';

export const FONT = "'Inter Variable', system-ui, sans-serif";
/** The line under the words of an item with its owner and its dates. */
export const FOOT = 24;

export const fontOf = (size: number, bold: boolean): string =>
  `${bold ? 600 : 400} ${size}px ${FONT}`;

/** How wide some of the words are, which begin at a place in them. */
type Measure = (text: string, at: number) => number;

/** The words of a line, each with the space after it, and in parts where a line may end inside one. */
const partsOf = (line: string): string[] =>
  line.split(/(?<=\s)(?=\S)/).flatMap((word) => {
    const letters = [...word];
    const parts = [''];
    letters.forEach((letter, i) => {
      parts[parts.length - 1] += letter;
      const next = letters[i + 1];
      if (next !== undefined && endsAfter(letters[i - 1] ?? '', letter, next)) parts.push('');
    });
    return parts;
  });

/** `text` in lines no wider than `width`, up to `most` of them. A word longer than a line breaks. */
export function wrapped(text: string, width: number, measure: Measure, most = Infinity): string[] {
  const out: string[] = [];
  // Where the line begins in the words, and `now` in the line.
  let start = 0;
  for (const line of text.split('\n')) {
    if (out.length >= most) return out;
    let now = '';
    let at = start;
    for (const word of partsOf(line)) {
      if (out.length >= most) return out;
      if (now && measure((now + word).trimEnd(), at) > width) {
        out.push(now.trimEnd());
        at += now.length;
        now = '';
      }
      now += word;
      while (now.trimEnd().length > 1 && measure(now.trimEnd(), at) > width) {
        const letters = [...now];
        let fits = 1;
        while (fits < letters.length && measure(letters.slice(0, fits + 1).join(''), at) <= width)
          fits++;
        const long = letters.slice(0, fits).join('');
        out.push(long);
        at += long.length;
        now = letters.slice(fits).join('');
      }
    }
    out.push(now.trimEnd());
    start += line.length + 1;
  }
  return out;
}

let pen: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();

/** How wide words are in the size boards are set in. */
export const measured = (text: string, bold = false): number => {
  const key = bold ? `b ${text}` : `  ${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  // Without a page, as in a test, an average has to do.
  pen ??= globalThis.document?.createElement('canvas').getContext('2d');
  if (!pen) return text.length * 8.6;
  pen.font = fontOf(SIZE, bold);
  const { width } = pen.measureText(text);
  if (widths.size > 50_000) widths.clear();
  widths.set(key, width);
  return width;
};

/** Whether any of its words are bold, for which it needs more room. */
const hasBold = (item: Item) => isBold(item) || boldIn(item).length > 0;

let broken = new WeakMap<Item, { width: number; most: number; lines: string[] }>();

/** Measure again, once the font is there. */
export function forget() {
  widths.clear();
  broken = new WeakMap();
}

/** Whether the lines of an item are known, so that asking for them takes no time. */
export const isBroken = (item: Item, width: number, most = Infinity): boolean => {
  const known = broken.get(item);
  return known?.width === width && known.most >= most;
};

/** The words of an item in lines: all of them, or at least the first `most`. */
export function linesOf(item: Item, width: number, most = Infinity): string[] {
  const known = broken.get(item);
  if (known?.width === width && known.most >= most) return known.lines;
  const [bold, some] = [isBold(item), boldIn(item)];
  const measure = (text: string, at: number) =>
    some.length === 0
      ? measured(text, bold)
      : piecesOf(text, at, some).reduce((sum, p) => sum + measured(p.words, p.bold), 0);
  const lines = wrapped(item.text ?? '', width, measure, most);
  broken.set(item, { width, most, lines });
  return lines;
}

/** The widest a line of an arrow's label gets, at its smaller size. The engine leaves this much room. */
const LABEL_SIZE = 14;
export function labelOf(item: Item, room = LABEL): { lines: string[]; width: number } {
  const share = LABEL_SIZE / SIZE;
  const lines = linesOf(item, room / share);
  return { lines, width: Math.max(...lines.map((line) => measured(line))) * share };
}

/** The ground that the label of an arrow stands on. */
export function labelBox(item: Item, { x, y, room }: Spot): Box {
  const { lines, width } = labelOf(item, room);
  const h = lines.length * LINE;
  return { x: x - width / 2 - 6, y: y - h / 2, w: width + 12, h };
}

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const day = (date: string) => {
  const at = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(at.getTime()) ? date : DAY.format(at);
};

/** Who does an item and when, in one line. */
export function footOf(item: Item): string {
  const when =
    item.date && (item.until ? `${day(item.date)} to ${day(item.until)}` : day(item.date));
  return [item.owner, when].filter(Boolean).join(', ');
}

const sizes = new WeakMap<Item, { w: number; h: number; size: number }>();

/** The size that the words of an item were given, if they were. */
export const givenSize = ({ fontSize, ...item }: Item): number | undefined =>
  fontSize && fontSize >= LEAST_SIZE && fontSize <= MOST_SIZE && holdsWords(item)
    ? fontSize
    : undefined;

/** How large the words of an item are set. In a note they are as large as it has room for, unless they
 * were given a size. */
export function sizeOf(item: Item, box: Box = boxOf(item)): number {
  const given = givenSize(item);
  if (given) return given;
  if (item.type !== 'note' || !item.text) return SIZE;
  const known = sizes.get(item);
  if (known?.w === box.w && known.h === box.h) return known.size;
  const { w, h } = room(item, box);
  const free = { w, h: h - (footOf(item) ? FOOT : 0) };
  const size = sizeFor(item.text, free, Math.min(box.w, box.h), hasBold(item));
  sizes.set(item, { w: box.w, h: box.h, size });
  return size;
}

/** The width that words have at the usual size, when they are set at another in `width`. */
export const widthAt = (width: number, size: number): number =>
  size === SIZE ? width : (width * SIZE) / size;

/** The least width there is for words: a few letters. Narrower than that, they would make a column. */
const NARROW = 48;

/** How wide, or tall, an item has to be for its words to have `need` on that axis. */
function sideFor(item: Item, axis: 'w' | 'h', need: number): number {
  // Seen from a size at which there is room, since a flat item has none however flat it is.
  const at = (n: number) => room(item, { x: 0, y: 0, w: 1000, h: 1000, [axis]: n })[axis];
  return Math.ceil(1000 + (need - at(1000)) / ((at(2000) - at(1000)) / 1000));
}

/** The box an item gets when it is made that size: within what a board allows, with some room for
 * words, and with the sides that are not dragged where they were. */
export function kept(item: Item, to: Box, sides: Sides): Box {
  const least = item.type === 'stroke' ? 1 : 8;
  const narrow = holdsWords(item) ? sideFor(item, 'w', NARROW) : least;
  const w = Math.min(MOST, Math.max(least, narrow, Math.round(to.w)));
  const h = Math.min(MOST, Math.max(least, Math.round(to.h)));
  return {
    x: Math.round(sides.left ? to.x + to.w - w : to.x),
    y: Math.round(sides.top ? to.y + to.h - h : to.y),
    w,
    h,
  };
}

/** How tall the words of an item are at a size, in the lines they break into at that width. */
const tallAt = (item: Item, width: number, size: number): number =>
  linesOf(item, widthAt(width, size)).length * lineOf(size);

/** The widest word for which a shape gets wider, in the size boards are set in. A longer one, such as a web
 * address, breaks. */
const WHOLE = 240;

/** How wide a shape has to be so that no word in it breaks. */
function wholeWords(item: Item): number {
  if (item.type !== 'shape') return 0;
  const words = (item.text ?? '').split(/\s+/).map((word) => measured(word, hasBold(item)));
  const widest = Math.max(0, ...words.filter((w) => w <= WHOLE));
  const share = (givenSize(item) ?? SIZE) / SIZE;
  return widest > 0 ? sideFor(item, 'w', Math.ceil(widest * share) + 1) : 0;
}

/** How much wider such a shape gets at a time. */
const WIDER = 20;

/** Whether a shape gets narrower to its ends, both across and down. */
export const pointed = (item: Item): boolean => {
  const inside = room(item, { x: 0, y: 0, w: 1000, h: 1000 });
  return item.type === 'shape' && inside.w < 900 && inside.h < 900;
};

/** An item made as large as its words need, never smaller than it is. */
export function fitted(item: Item): Item {
  if (!holdsWords(item) || !item.text) return item;
  const box = boxOf(item);
  const w = Math.min(MOST, Math.max(box.w, sideFor(item, 'w', NARROW), wholeWords(item)));
  const inside = room(item, { ...box, w });
  // Words without a size of their own get smaller first, in a note down to the smallest there is.
  const size = givenSize(item) ?? (item.type === 'note' ? LEAST_SIZE : SIZE);
  const need = tallAt(item, inside.w, size) + (footOf(item) ? FOOT : 0);
  // One that comes to a point has so little room for them that it would become a needle, so it gets wider before
  // it is higher than it is wide, as `fit_text` in board-layout has it.
  if (pointed(item) && sideFor(item, 'h', need) > Math.max(box.h, w) && w < MOST) {
    const width = Math.min(MOST, w + WIDER);
    return fitted({ ...item, x: box.x - (width - box.w) / 2, width });
  }
  // A shape stays in line with what is above and below it.
  const x = item.type === 'shape' ? Math.round(box.x - (w - box.w) / 2) : box.x;
  const wide = w > box.w ? { ...item, x, width: w } : item;
  if (need <= inside.h) return wide;
  return { ...wide, height: Math.min(MOST, sideFor(item, 'h', need)) };
}

/** The widest that a note gets by itself for many words. */
const WIDEST = 640;

/** A new note for `item`, wide enough for many words to be read without coming closer. */
export function roomy(item: Item): Item {
  const box = boxOf(item);
  let next = item;
  for (let side = Math.max(box.w, box.h); side < WIDEST && sizeOf(next) < SIZE;) {
    side += 40;
    next = { ...item, width: side, height: side };
  }
  if (next === item) return fitted(item);
  // Not much higher than they need, with a line to spare, as not every line is measured alike.
  const need = tallAt(next, room(next, boxOf(next)).w, sizeOf(next)) + lineOf(sizeOf(next));
  return fitted({ ...next, height: Math.min(boxOf(next).h, sideFor(next, 'h', need)) });
}

/** Words alone have no edge to see, so their box is just as high as they are. */
export const hugged = (item: Item): Item =>
  item.type === 'text'
    ? { ...item, height: Math.min(MOST, tallAt(item, boxOf(item).w, sizeOf(item))) }
    : item;

/** An item with its words set in another way. It gets wider where a word would break that did not, and
 * words alone keep the lines they have. */
export function reset(item: Item, set: { fontSize?: number | undefined; bold?: boolean }): Item {
  const next: Item = { ...item, ...set };
  if (next.fontSize === undefined) delete next.fontSize;
  // For all of them, one way or the other.
  if (set.bold !== undefined) delete next.boldWords;
  return widened(item, next);
}
/** `next` with room for the lines or the words that `item` has. */
export function widened(item: Item, next: Item): Item {
  const size = givenSize(next);
  if (!size || !item.text) return hugged(fitted(next));
  const box = boxOf(item);
  const lines =
    item.type === 'text'
      ? linesOf(item, widthAt(box.w, sizeOf(item)))
      : item.text.split(/\s+/).filter(Boolean);
  const wide = Math.max(...lines.map((line) => measured(line, hasBold(next)))) * (size / SIZE);
  const w = Math.min(MOST, Math.max(box.w, sideFor(item, 'w', Math.ceil(wide) + 1)));
  return hugged(fitted({ ...next, width: w }));
}

/** Items that are all made that much larger or smaller, with their words, from one place. */
export function resizedBy(items: Item[], by: number, from: Point, to: Point): Item[] {
  const at = (x: number, y: number) => ({
    x: Math.round(to.x + (x - from.x) * by),
    y: Math.round(to.y + (y - from.y) * by),
  });
  const end = (e: End | undefined) =>
    e && e.item === undefined && e.x !== undefined && e.y !== undefined
      ? { ...e, ...at(e.x, e.y) }
      : e;
  return items.map((item) => {
    if (item.type === 'arrow') return { ...item, from: end(item.from), to: end(item.to) };
    const { x, y, w, h } = boxOf(item);
    const next: Item = {
      ...item,
      ...at(x, y),
      width: Math.max(1, Math.round(w * by)),
      height: Math.max(1, Math.round(h * by)),
    };
    if (item.points)
      next.points = item.points.map(([x, y]) => [
        Math.round(x * by * 10) / 10,
        Math.round(y * by * 10) / 10,
      ]);
    // The words of a note fill it, whatever its size.
    if (!holdsWords(item)) return next;
    if (item.type === 'note' && !givenSize(item)) return fitted(next);
    const size = Math.round(sizeOf(item) * by * 10) / 10;
    next.fontSize = Math.min(MOST_SIZE, Math.max(LEAST_SIZE, size));
    return hugged(fitted(next));
  });
}

/** How much larger or smaller items can be made together, so that each keeps a size there can be. */
export function range(items: Item[]): [number, number] {
  let [least, most] = [0.05, 20];
  for (const item of items) {
    if (item.type === 'arrow') continue;
    const { w, h } = boxOf(item);
    if (item.type !== 'stroke') least = Math.max(least, 8 / Math.min(w, h));
    most = Math.min(most, MOST / Math.max(w, h, 1));
    if (!holdsWords(item)) continue;
    least = Math.max(least, sideFor(item, 'w', NARROW) / w);
    if (item.type === 'note' && !givenSize(item)) continue;
    least = Math.max(least, LEAST_SIZE / sizeOf(item));
    most = Math.min(most, MOST_SIZE / sizeOf(item));
  }
  return [Math.min(1, least), Math.max(1, most)];
}

/** Words alone, made larger or smaller by a corner of their box. */
export function scaled(item: Item, to: Box, sides: Sides): Item {
  const size = Math.floor((sizeOf(item) * to.w) / boxOf(item).w + 0.01);
  const fontSize = Math.min(MOST_SIZE, Math.max(LEAST_SIZE, size));
  const next = hugged({ ...item, x: to.x, y: to.y, width: to.w, fontSize });
  return sides.top ? { ...next, y: to.y + to.h - (next.height ?? to.h) } : next;
}

/** Where the first web address in some words starts, and what it is. */
function firstLink(text: string): { at: number; link: string } | null {
  const found = /https?:\/\/[^\s<>"]+/i.exec(text);
  // The full stop or bracket after one is not part of it.
  const link = found?.[0].replace(/[.,;:!?'’”)\]]+$/, '');
  return link && URL.canParse(link) ? { at: found!.index, link } : null;
}

/** The first web address in some words. */
export function linkIn(text = ''): URL | null {
  const found = firstLink(text);
  return found && new URL(found.link);
}

/** Where each of the lines that `text` breaks into begins in it. */
export function startsOf(text: string, lines: string[]): number[] {
  let next = 0;
  return lines.map((words) => {
    const start = Math.max(next, text.indexOf(words, next));
    next = start + words.length;
    return start;
  });
}

/** Which letters of the lines that `text` breaks into are its first web address, for each line it is on. */
export function linkedIn(
  text: string,
  lines: string[],
): { line: number; from: number; to: number }[] {
  const found = firstLink(text);
  if (!found) return [];
  const end = found.at + found.link.length;
  return startsOf(text, lines).flatMap((start, line) => {
    const to = Math.min(end - start, lines[line]!.length);
    const from = Math.max(found.at - start, 0);
    return from < to ? [{ line, from, to }] : [];
  });
}

/** The most notes that one paste makes. */
export const MOST_NOTES = 1000;
const LONG = 160;

/** Words from elsewhere as the notes they make, in rows: one for each cell of a table and for each line of
 * a list. Null for what is read as one, such as a paragraph, and `many` for more than can be pasted. */
export function notesOf(text: string): string[][] | 'many' | null {
  const lines = text.split(/\r?\n/);
  const table = lines.some((l) => l.includes('\t'));
  const bare = (line: string) => line.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim();
  const rows = table
    ? lines.map((l) => l.split('\t').map((cell) => cell.trim()))
    : lines.filter((l) => l.trim()).map((l) => [bare(l)]);
  const all = rows.flat().filter(Boolean);
  if (all.length < 2) return null;
  if (table) return all.length > MOST_NOTES ? 'many' : rows;
  // Longer lines, or groups of them with room between, are written to be read together.
  if (all.some((l) => l.length > LONG) || /\n\s*\n/.test(text.trim())) return null;
  if (all.length > MOST_NOTES) return 'many';
  // As near to a square as they go.
  const across = Math.ceil(Math.sqrt(all.length));
  return Array.from({ length: Math.ceil(all.length / across) }, (_, i) =>
    all.slice(i * across, (i + 1) * across),
  );
}
