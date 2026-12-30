// Which elements of the artboard hold the words that a person looks for.
import { folded } from '../src/matching';
import type { Has } from '../src/protocol';

/** What never shows as words. */
const SILENT = 'script, style, noscript, template, title, desc, metadata';

/** The words a field shows: what is in it, or what it asks for while it is empty. */
function inField(el: Element): string | null {
  if (el instanceof HTMLSelectElement) return el.selectedOptions[0]?.text ?? '';
  if (el instanceof HTMLTextAreaElement) return el.value || el.placeholder;
  if (!(el instanceof HTMLInputElement)) return null;
  if (/^(hidden|checkbox|radio|range|color|file|image|password)$/.test(el.type)) return '';
  return el.value || el.placeholder;
}

/** Some words that show: those of a text, or of what stands for them, such as a field. */
interface Part {
  el: Element;
  node: Text | null;
  /** How many letters at its start were left out, since a space was there already. */
  less: number;
}

/** The place in a text that comes to `at` once it is folded, which can make it shorter or longer. */
function placeIn(text: string, at: number): number {
  let [low, high] = [0, text.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (folded(text.slice(0, middle)).length < at) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The smallest elements with a key that hold `typed`, once each, in the order they are read, and where
 * the words are. Words go on over what is in the same line, such as a link in a sentence, and end where a
 * block does.
 */
export function holding(typed: string, within: Element, keys: Map<Element, string>): Has['found'] {
  const sought = folded(typed).trim();
  if (!sought) return [];
  let all = '';
  const from: number[] = [];
  const parts: Part[] = [];
  const add = (words: string, el: Element, node: Text | null = null) => {
    const next = /\s$/.test(all) ? words.replace(/^ /, '') : words;
    if (!next) return;
    from.push(all.length);
    parts.push({ el, node, less: words.length - next.length });
    all += next;
  };
  const read = (el: Element) => {
    if (el.matches(SILENT)) return;
    const { display, visibility } = getComputedStyle(el);
    if (display === 'none') return;
    const apart = display !== 'inline' && display !== 'contents';
    // No words that are looked for have such a line break in them.
    if (apart) all += '\n';
    const field = inField(el);
    if (field !== null) {
      if (visibility === 'visible') add(folded(field), el);
    } else if (el.localName === 'br') add(' ', el);
    else
      for (const node of el.childNodes) {
        if (node instanceof Element) read(node);
        else if (node instanceof Text && visibility === 'visible') add(folded(node.data), el, node);
      }
    if (apart) all += '\n';
  };
  read(within);

  const partAt = (n: number) => {
    let [low, high] = [0, from.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (from[middle]! <= n) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  /** A drawing is picked as one, so what is written in it stands for all of it. */
  const picked = (el: Element) => keys.has(el) && !el.parentElement?.closest('svg');
  /** Where the words from `n` up to `end` are drawn. */
  const boxAt = (n: number, end: number) => {
    const [first, last] = [partAt(n), partAt(end - 1)];
    const range = document.createRange();
    const place = (at: number, k: number) => {
      const { node, less } = parts[k]!;
      return node && ([node, placeIn(node.data, at - from[k]! + less)] as const);
    };
    const [a, b] = [place(n, first), place(end, last)];
    if (a) range.setStart(...a);
    else range.setStartBefore(parts[first]!.el);
    if (b) range.setEnd(...b);
    else range.setEndAfter(parts[last]!.el);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, w: width, h: height };
  };
  const out = new Map<string, Has['found'][number]>();
  for (let n = all.indexOf(sought); n >= 0; n = all.indexOf(sought, n + sought.length)) {
    const last = parts[partAt(n + sought.length - 1)]!.el;
    let el: Element | null = parts[partAt(n)]!.el;
    while (el && !(el.contains(last) && picked(el))) el = el.parentElement;
    const key = el && keys.get(el);
    if (key && !out.has(key)) out.set(key, { key, box: boxAt(n, n + sought.length) });
  }
  return [...out.values()];
}
