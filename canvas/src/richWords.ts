// How words looked where they were copied: which were bold, in italics, underlined or a link. All else that a
// page gives its words, such as its colors and fonts, stays behind.
export interface RichWords {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  /** Where it leads, for a link. */
  link: string | null;
}
type Look = Omit<RichWords, 'text'>;

const PLAIN: Look = { bold: false, italic: false, underline: false, link: null };
const SKIPPED = /^(style|script|title|template|noscript)$/i;
/** Where a link may lead. Others could run code or mean nothing here. */
const LEADS = /^(https?:\/\/|mailto:|tel:)/i;

/** What an element makes of the look around it. */
function within(el: Element, around: Look): Look {
  const look = { ...around };
  const tag = el.localName;
  const style = el instanceof HTMLElement ? el.style : null;
  if (tag === 'b' || tag === 'strong') look.bold = true;
  if (tag === 'i' || tag === 'em') look.italic = true;
  if (tag === 'u') look.underline = true;
  if (tag === 'a') {
    const href = el.getAttribute('href')?.trim() ?? '';
    if (LEADS.test(href)) look.link = href;
  }
  // A heading is as heavy as headings are, and no word of it was made bold.
  const weight = /^h[1-6]$/.test(tag) ? '' : (style?.fontWeight ?? '');
  if (weight) look.bold = /^bold/.test(weight) || Number(weight) >= 600;
  if (style?.fontStyle) look.italic = /^(italic|oblique)/.test(style.fontStyle);
  const line = `${style?.textDecoration ?? ''} ${style?.textDecorationLine ?? ''}`;
  if (line.includes('underline')) look.underline = true;
  // Links have a line under them as it is.
  if (look.link) look.underline = false;
  return look;
}

function* lettersIn(node: Node, look: Look): Generator<[string, Look]> {
  for (const n of node.childNodes)
    if (n instanceof Text) for (const letter of n.data) yield [letter, look];
    else if (n instanceof Element && !SKIPPED.test(n.localName))
      yield* lettersIn(n, within(n, look));
}

const alike = (a: Look, b: Look) =>
  a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.link === b.link;

/**
 * The words of `text`, which is what was copied without looks, with the looks they have in `html`. Null when
 * they all look the same, or when the two do not say the same.
 */
export function richWords(html: string, text: string): RichWords[] | null {
  if (!html) return null;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const looks = [...lettersIn(body, PLAIN)].filter(([letter]) => letter.trim());
  const all: RichWords[] = [];
  let at = 0;
  for (const letter of text) {
    let look = all.at(-1) ?? PLAIN;
    if (letter.trim()) {
      const next = looks[at];
      // The sign before an entry of a list is only in the words.
      if (next?.[0] === letter) {
        look = next[1];
        at++;
      } else look = PLAIN;
    } else if (letter === '\n') look = PLAIN;
    // A space is part of what is around it, and otherwise plain.
    else if (!looks[at] || !alike(looks[at]![1], look)) look = PLAIN;
    const last = all.at(-1);
    if (last && alike(last, look)) last.text += letter;
    else {
      const { bold, italic, underline, link } = look;
      all.push({ text: letter, bold, italic, underline, link });
    }
  }
  if (at < looks.length) return null;
  return all.some((w) => w.text.trim() && !alike(w, PLAIN)) ? all : null;
}
