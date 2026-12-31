// The kit's tokens as the properties panel and the bar over a selection offer them.
import { flattenTokens } from '@canvas/design/kit';
import { lengthOf } from './inUse';
import type { KitInfo } from './studio';

export interface Token {
  /** The value to write: `var(--color-accent)`. */
  value: string;
  /** Its name in its group: `accent`. */
  name: string;
  label: string;
  /** What it stands for in the theme on show: a color, or a size. */
  shows: string;
  /** What to say after the name, when it is not how much it is. */
  detail?: string;
}

/** Colours for the canvas's own work, such as comments and code, which no design should use. */
export const FOR_CANVASES =
  /^(syntax|callout|claude|insert|delete|comment|selection|highlight|focus)(-|$)/;

/** What the short names that kits use stand for. */
const SHORT: Record<string, string> = {
  xs: 'extra small',
  sm: 'small',
  md: 'medium',
  lg: 'large',
  xl: 'extra large',
  h1: 'heading 1',
  h2: 'heading 2',
  h3: 'heading 3',
  h4: 'heading 4',
  h5: 'heading 5',
  h6: 'heading 6',
};

export const words = (name: string) => {
  // A token that is its whole group has no name of its own.
  const text =
    name
      .split(/[-\s]+/)
      .map((word) => SHORT[word] ?? word)
      .join(' ') || 'default';
  return text[0]!.toUpperCase() + text.slice(1);
};

/** The name of a color of the kit, where charts have scales with short names of their own. What is the AI's
 * says so to people, whatever the token is called. */
export const colourWords = (name: string) =>
  words(
    name
      .replace(/\bseq\b/, 'scale')
      .replace(/\bdiv\b/, 'two way')
      .replace(/\bclaude\b/, 'AI'),
  );

/** The tokens of one group of the kit, such as `space`, in the kit's own order. */
export function tokensOf(kit: KitInfo | null, group: string, dark = false): Token[] {
  if (!kit) return [];
  const themed = { ...kit.tokens.base, ...(dark ? kit.tokens.dark : kit.tokens.light) };
  const found = themed[group];
  if (!found || typeof found !== 'object') return [];
  return flattenTokens({ [group]: found }).flatMap(([name, shows]) => {
    const own = name.slice(group.length + 3);
    if (group === 'color' && FOR_CANVASES.test(own)) return [];
    return [
      {
        value: `var(${name})`,
        name: own,
        label: group === 'color' ? colourWords(own) : words(own),
        shows,
      },
    ];
  });
}

/** The kit's spaces by how large they are, since most kits only number them, and none before them. */
export function spacesOf(kit: KitInfo | null): Token[] {
  const all = tokensOf(kit, 'space').map((t) => {
    const size = /^[\d.-]+$/.test(t.name) && lengthOf(t.shows);
    return size ? { ...t, label: size, detail: `Step ${t.name}` } : t;
  });
  if (all.length === 0) return [];
  return [
    { value: '0', name: '0', label: 'None', shows: '0px' },
    ...all.filter((t) => t.name !== '0'),
  ];
}

/** The token that a value such as `var(--color-accent)` stands for, in whichever group of the kit it is. */
export function tokenOf(kit: KitInfo | null, value: unknown, dark = false): Token | undefined {
  const name = /^var\(--([\w-]+)\)$/.exec(String(value))?.[1];
  if (!kit || !name) return undefined;
  const groups = Object.keys({ ...kit.tokens.base, ...kit.tokens.light, ...kit.tokens.dark });
  return groups
    .filter((group) => name === group || name.startsWith(`${group}-`))
    .flatMap((group) => (group === 'space' ? spacesOf(kit) : tokensOf(kit, group, dark)))
    .find((t) => t.value === value);
}

/** One color to pick, which may have several names in the kit. */
export interface Swatch extends Token {
  also: Token[];
}

export interface SwatchRow {
  title: string;
  swatches: Swatch[];
}

/** The rows of the color grid, and which colors stand in each. */
const ROWS: [string, RegExp][] = [
  ['Brand', /^(brand|accent|primary|secondary)(-|$)/],
  ['Text', /^text(-|$)/],
  ['Surfaces', /^(canvas|surface|background|scrim)(-|$)/],
  ['Lines', /(^|-)border(-|$)/],
  ['Status', /^(danger|warning|success|info|error)(-|$)/],
  ['Charts', /^chart(-|$)/],
  ['Wireframe', /^wire(-|$)/],
];

/** `#FFF` and `#ffffffff` as `#ffffff`. */
const lookOf = (css: string) =>
  css
    .trim()
    .toLowerCase()
    .replace(/^#([\da-f])([\da-f])([\da-f])$/, '#$1$1$2$2$3$3')
    .replace(/^(#[\da-f]{6})ff$/, '$1');

/**
 * The kit's colors in rows by what they are for. One that has several names shows once, under the first of
 * them that is `likely` for what it is chosen for, since the names can part in the other theme.
 */
export function swatchRows(kit: KitInfo | null, dark = false, likely?: RegExp): SwatchRow[] {
  const now = tokensOf(kit, 'color', dark);
  const rowOf = (t: Token) => {
    const at = ROWS.findIndex(([, is]) => is.test(t.name));
    return at < 0 ? ROWS.length : at;
  };
  const rows: SwatchRow[] = [...ROWS.map(([title]) => title), 'Others'].map((title) => ({
    title,
    swatches: [],
  }));
  const known = new Map<string, Swatch>();
  const all = now.map((t) => ({ t, row: rowOf(t), late: likely?.test(t.name) ? 0 : 1 }));
  for (const { t, row } of all.sort((a, b) => a.late - b.late || a.row - b.row)) {
    const look = lookOf(t.shows);
    const same = known.get(look);
    if (same) {
      same.also.push(t);
      continue;
    }
    const swatch = { ...t, also: [] };
    known.set(look, swatch);
    rows[row]!.swatches.push(swatch);
  }
  return rows.filter((r) => r.swatches.length > 0);
}
