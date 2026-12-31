// Words that were copied elsewhere, as a board can hold them: some of them bold, and an address that was behind
// a link after the words, since a board has links only where they can be read.
import { richWords, type RichWords } from '../richWords';
import type { Range } from './bolds';

export interface Pasted {
  text: string;
  bolds: Range[];
}

/** An address as people write it, to tell whether some words have it. */
const bare = (address: string) =>
  address
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(/\/$/, '')
    .toLowerCase();

/** The words from one place of what was copied up to another. */
function part(rich: RichWords[], from: number, to: number): Pasted {
  const bolds: Range[] = [];
  const links = new Set<string>();
  let at = 0;
  for (const { text, bold, link } of rich) {
    const [start, end] = [Math.max(at, from), Math.min(at + text.length, to)];
    at += text.length;
    if (start >= end) continue;
    if (bold) bolds.push([start - from, end - from]);
    if (link && /^https?:/i.test(link)) links.add(link);
  }
  const text = rich
    .map((one) => one.text)
    .join('')
    .slice(from, to);
  // Of several, nothing would say which is behind which words.
  const [link, more] = links;
  const isHidden = link && !more && !text.toLowerCase().includes(bare(link));
  return { text: isHidden ? `${text}\n${link}` : text, bolds };
}

/** What `text`, as it was copied without looks, is with those in `html`. */
export function pastedOf(html: string, text: string): Pasted {
  const rich = richWords(html, text);
  return rich ? part(rich, 0, text.length) : { text, bolds: [] };
}

/** The same for pieces of `text` that come one after the other in it. */
export function piecesPasted(html: string, text: string, rows: string[][]): Pasted[][] {
  const rich = richWords(html, text);
  let at = 0;
  return rows.map((row) =>
    row.map((words) => {
      const from = rich && words ? text.indexOf(words, at) : -1;
      if (!rich || from < 0) return { text: words, bolds: [] };
      at = from + words.length;
      return part(rich, from, at);
    }),
  );
}

const ESCAPED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** Some words of an item as HTML, with those that are bold, for what they are pasted into. */
export function htmlOf(text: string, bolds: Range[], from: number, to: number): string {
  const said = (a: number, b: number) =>
    text.slice(Math.max(a, from), Math.min(b, to)).replace(/[&<>"]/g, (c) => ESCAPED[c]!);
  let html = '';
  let at = from;
  for (const [a, b] of bolds) {
    if (b <= from || a >= to) continue;
    html += `${said(at, a)}<b>${said(a, b)}</b>`;
    at = b;
  }
  // As one that keeps its spaces and lines.
  return `<span style="white-space: pre-wrap">${html}${said(at, to)}</span>`;
}
