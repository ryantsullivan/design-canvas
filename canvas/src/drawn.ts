// What the drawing tools write: each thing as the JSX of one element, placed freely on its artboard.
import { isRtl } from './board/letters';
import type { Box, Point } from './geometry';
import type { RichWords } from './richWords';

/** Room around a line inside its box, so a flat one still has a box that can be caught. */
const AROUND = 6;
const round = Math.round;

type Style = Record<string, string | number>;

/** What says that words go from right to left. */
const way = (words: string) => (isRtl(words) ? ' dir="rtl"' : '');

const styled = (style: Style, indent: string) => {
  const parts = Object.entries(style).map(
    ([k, v]) => `${k}: ${typeof v === 'number' ? v : `'${v}'`}`,
  );
  const flat = `style={{ ${parts.join(', ')} }}`;
  if (flat.length < 72) return flat;
  return `style={{\n${parts.map((p) => `${indent}    ${p},\n`).join('')}${indent}  }}`;
};

const placed = (b: Box): Style => ({
  position: 'absolute',
  left: round(b.x),
  top: round(b.y),
  width: Math.max(1, round(b.w)),
  height: Math.max(1, round(b.h)),
});

export const NEW_TEXT = 'Text';

/** Words as code. */
const worded = (words: string) =>
  /^[\p{L}\p{N} .,!?;:'’()-]+$/u.test(words) ? words : `{${JSON.stringify(words)}}`;

/** What a link is written with: the kit's own component, or the plain element. */
export type LinkTag = 'Link' | 'a';

/** Words that were bold, in italics, underlined or a link where they came from. */
const richly = (rich: RichWords[], tag: LinkTag) =>
  rich
    .map(({ text, bold, italic, underline, link }) => {
      let code = worded(text);
      if (underline) code = `<u>${code}</u>`;
      if (italic) code = `<em>${code}</em>`;
      if (bold) code = `<strong>${code}</strong>`;
      return link ? `<${tag} href={${JSON.stringify(link)}}>${code}</${tag}>` : code;
    })
    .join('');
const written = (words: string, rich: RichWords[] | null, tag: LinkTag) =>
  rich ? richly(rich, tag) : worded(words);

/** Words that stand in the flow, line by line as they came. */
export function wordsJsx(
  words: string,
  rich: RichWords[] | null = null,
  tag: LinkTag = 'a',
): string {
  const style = { margin: 0, ...(words.includes('\n') ? { whiteSpace: 'pre-line' } : {}) };
  return `<p${way(words)} ${styled(style, '')}>${written(words, rich, tag)}</p>`;
}

/** Words at a place, or in a box as wide as it was drawn. */
export function textJsx(
  at: Point,
  width?: number,
  words = NEW_TEXT,
  rich: RichWords[] | null = null,
  tag: LinkTag = 'a',
): string {
  const style: Style = {
    position: 'absolute',
    left: round(at.x),
    top: round(at.y),
    ...(width ? { width: round(width) } : {}),
    margin: 0,
    fontSize: 'var(--size-h5)',
    ...(words.includes('\n') ? { whiteSpace: 'pre-line' } : {}),
  };
  return `<p${way(words)}\n  ${styled(style, '')}\n>\n  ${written(words, rich, tag)}\n</p>`;
}

export function shapeJsx(shape: 'rectangle' | 'ellipse', box: Box): string {
  const style = {
    ...placed(box),
    borderRadius: shape === 'ellipse' ? '50%' : 'var(--radius-md)',
    background: 'var(--color-border-strong)',
  };
  return `<div\n  ${styled(style, '')}\n/>`;
}

const near = (n: number) => String(round(n * 10) / 10);
const said = (p: Point) => `${near(p.x)} ${near(p.y)}`;

/** One smooth line through `points`: each is a bend, and the line passes halfway between them. */
export function pathOf(points: Point[]): string {
  const [first, ...rest] = points;
  if (!first) return '';
  const last = rest.pop();
  // A dot, which the round ends of the line make.
  if (!last) return `M${said(first)}h0.1`;
  const bends = rest.map((p, i) => {
    const next = rest[i + 1];
    const to = next ? { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 } : last;
    return `Q${said(p)} ${said(to)}`;
  });
  return `M${said(first)}${bends.length > 0 ? bends.join('') : `L${said(last)}`}`;
}

/** The box of a line, in whole pixels. */
export function lineBox(points: Point[]): Box {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const x = Math.floor(Math.min(...xs)) - AROUND;
  const y = Math.floor(Math.min(...ys)) - AROUND;
  const w = Math.ceil(Math.max(...xs)) + AROUND - x;
  const h = Math.ceil(Math.max(...ys)) + AROUND - y;
  return { x, y, w, h };
}

/** A line, straight or drawn by hand. Its color is that of the words where it is
 * drawn, so that it can be seen on a dark artboard too. */
export function lineJsx(points: Point[], width: number): string {
  const { x, y, w, h } = lineBox(points);
  const path = pathOf(points.map((p) => ({ x: p.x - x, y: p.y - y })));
  const style = placed({ x, y, w, h });
  return [
    '<svg',
    '  aria-hidden="true"',
    `  viewBox="0 0 ${w} ${h}"`,
    '  preserveAspectRatio="none"',
    '  fill="none"',
    '  stroke="currentColor"',
    `  strokeWidth={${width}}`,
    '  strokeLinecap="round"',
    '  strokeLinejoin="round"',
    `  ${styled(style, '')}`,
    '>',
    `  <path d="${path}" vectorEffect="non-scaling-stroke" />`,
    '</svg>',
  ].join('\n');
}
