// What the ten colours of a board look like in light and in dark. Only words with nothing behind them differ.
// The words on each keep a contrast of at least 4.5 to 1, which a test checks.
import { boxOf, type Color, type Item } from './items';
import { lies } from './shapes';
import type { Marked } from './review';

export interface Shade {
  /** A note or a shape. */
  fill: string;
  /** Around it, and an arrow or a stroke of that colour. */
  edge: string;
  /** The words on it. */
  ink: string;
  /** Behind a section. */
  wash: string;
  /** Words of that colour with nothing of their own behind them. */
  words: string;
}

type Shades = Record<Color, Shade>;

/** The words on a note, a shape or a section. */
const INK = '#1f1e1c';

const all = (of: Record<Color, [string, string, string, string]>): Shades =>
  Object.fromEntries(
    Object.entries(of).map(([name, [fill, edge, wash, words]]) => [
      name,
      { fill, edge, wash, words, ink: INK },
    ]),
  ) as Shades;

export const LIGHT = all({
  yellow: ['#ffe58f', '#c99a1a', '#fdf7e1', '#82661b'],
  orange: ['#ffcf9f', '#cc7226', '#fdf0e4', '#9c5a23'],
  red: ['#ffbdb5', '#c4483d', '#fcebe9', '#b7453a'],
  pink: ['#fcc5dc', '#c0497d', '#fbecf3', '#b04573'],
  purple: ['#dccbfb', '#7f57c2', '#f3eefc', '#7d56bf'],
  blue: ['#bcdaf8', '#3572ad', '#eaf3fc', '#346da4'],
  teal: ['#b3e6e0', '#23827a', '#e6f6f4', '#23766f'],
  green: ['#c3e8bd', '#458a3b', '#ebf7e9', '#3e7735'],
  grey: ['#dedbd4', '#77736b', '#f4f3f0', '#6e6a63'],
  white: ['#ffffff', '#77736b', '#fbfaf8', '#1f1e1c'],
});

/** On the dark board. What is on it stays as it is, since a yellow note is yellow to everyone. Only words
 * that lie on the board itself are of another shade, to be read there. */
const WORDS: Record<Color, string> = {
  yellow: '#d9b23c',
  orange: '#e59650',
  red: '#ea8076',
  pink: '#e486af',
  purple: '#b296ea',
  blue: '#79aee4',
  teal: '#5fc0b6',
  green: '#82c476',
  grey: '#a5a199',
  white: '#f2f1ed',
};
export const DARK = Object.fromEntries(
  Object.entries(LIGHT).map(([name, shade]) => [name, { ...shade, words: WORDS[name as Color] }]),
) as Shades;

/** The colour a kind has when it names none. */
export const usual = (type: string): Color => (type === 'note' ? 'yellow' : 'white');

/** What has a fill, which is as light in dark as in light. */
export const hasFill = ({ type }: Item): boolean =>
  type === 'note' || type === 'shape' || type === 'section';

/** What an arrow of no colour is drawn in. In dark it is seen on the board and on a section alike. */
const LINE = { light: INK, dark: LIGHT.grey.edge };

/** What a colour is called and looks like for the items given. A line is stronger than the fill of the
 * same name, and one of no colour goes with what is behind it: `says` is what that comes to. */
export function shownOn(
  of: Item[],
  items: Iterable<Item>,
  dark: boolean,
): (color: Color) => { name: string; look: string; says?: string } {
  const named = (color: Color) =>
    color === 'grey' ? 'Gray' : color[0]!.toUpperCase() + color.slice(1);
  if (of.length === 0 || of.some(hasFill))
    return (color) => ({ name: named(color), look: (LIGHT[color] ?? LIGHT.white).fill });
  const words = of.every((i) => i.type === 'text');
  let plain = dark ? LINE.dark : LINE.light;
  let shades = LIGHT;
  if (dark && of.every((i) => i.type !== 'arrow')) {
    const fills = [...items].filter(hasFill).map((i) => [i, boxOf(i)] as const);
    // Some speak for all where there are a great many.
    const where = new Set(of.slice(0, 50).map((i) => lies(boxOf(i), fills)));
    if (where.size === 1 && where.has('on')) plain = INK;
    else if (words || (where.size === 1 && where.has('off'))) {
      shades = DARK;
      plain = DARK.white.words;
    }
  }
  const says = plain === INK ? 'Black' : plain === DARK.white.words ? 'White' : 'Gray';
  return (color) =>
    color === 'white'
      ? { name: 'Automatic', look: plain, says }
      : { name: named(color), look: (shades[color] ?? shades.white)[words ? 'words' : 'edge'] };
}

/** How the words of an item look while it is open, for a style. */
export function inkOf(
  item: Item,
  items: Iterable<Item>,
): { color?: string; backgroundColor?: string } {
  // The title of a section can go over its edge, so it has the same behind it as in there.
  if (item.type === 'section')
    return { color: INK, backgroundColor: (LIGHT[item.color ?? 'white'] ?? LIGHT.white).wash };
  if (hasFill(item)) return { color: INK };
  if (item.type !== 'text') return {};
  const color = item.color ?? 'white';
  const { words } = LIGHT[color] ?? LIGHT.white;
  const fills = [...items].filter(hasFill).map((i) => [i, boxOf(i)] as const);
  const where = lies(boxOf(item), fills);
  if (where === 'on') return { color: words };
  return {
    color: `light-dark(${words}, ${(DARK[color] ?? DARK.white).words})`,
    // Partly on a note, they have the board behind them.
    ...(where === 'across'
      ? { backgroundColor: 'light-dark(transparent, var(--color-surface-sunken))' }
      : {}),
  };
}

/** What the board itself is drawn with, from the page's own tokens. */
export interface Look {
  dark: boolean;
  shades: Shades;
  paper: string;
  ink: string;
  muted: string;
  /** An arrow of no colour. It is seen on the board and on a section alike. */
  line: string;
  dots: string;
  /** Around what a suggestion adds, changes or takes away. */
  marks: Record<Marked, string>;
  /** Around what is selected. */
  picked: string;
}

/** With forced colours the browser has its own for what it draws, and here they are asked for. */
function forcedLook(el: HTMLElement): Look {
  const probe = el.ownerDocument.createElement('span');
  el.append(probe);
  const system = (name: string) => {
    probe.style.color = name;
    return getComputedStyle(probe).color;
  };
  const [paper, ink, line] = ['Canvas', 'CanvasText', 'GrayText'].map(system) as [
    string,
    string,
    string,
  ];
  const mark = system('Highlight');
  probe.remove();
  const [r = 0, g = 0, b = 0] = (paper.match(/[\d.]+/g) ?? []).map(Number);
  const dark = 0.3 * r + 0.6 * g + 0.1 * b < 128;
  const shades = Object.fromEntries(
    Object.entries(dark ? DARK : LIGHT).map(([name, shade]) => [name, { ...shade, words: ink }]),
  ) as Shades;
  return {
    dark,
    shades,
    paper,
    ink,
    muted: ink,
    // Sections and shapes stay light, so on a dark board it is seen on them and beside them.
    line: dark ? LINE.dark : ink,
    dots: line,
    marks: { added: mark, changed: mark, removed: mark },
    picked: mark,
  };
}

export function lookOf(el: HTMLElement): Look {
  const css = getComputedStyle(el);
  const token = (name: string) => css.getPropertyValue(`--color-${name}`).trim();
  if (matchMedia('(forced-colors: active)').matches) return forcedLook(el);
  const dark = css.colorScheme.includes('dark');
  return {
    dark,
    shades: dark ? DARK : LIGHT,
    paper: token('surface-sunken'),
    ink: token('text'),
    muted: token('text-muted'),
    line: dark ? LINE.dark : LINE.light,
    dots: token('border'),
    marks: { added: token('insert'), changed: token('claude'), removed: token('delete') },
    picked: css.getPropertyValue('--selection-mark').trim(),
  };
}
