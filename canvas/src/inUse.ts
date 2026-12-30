// The value something has when nothing is written on it, in the kit's own names: what the panel and the bar
// say in place of "not set".
import { hexOf } from './colours';
import type { Token } from './tokens';

/** `0.875rem` and `14px` as 14. Null for anything that is not one length. */
export function pixelsOf(css: string): number | null {
  const [, n, unit] = /^(-?[\d.]+)(px|rem)?$/.exec(css.trim()) ?? [];
  if (n === undefined || (!unit && Number(n) !== 0)) return null;
  return Math.round(Number(n) * (unit === 'rem' ? 16 : 1) * 100) / 100;
}

/** A length as people read it: `14 px`. Nothing for one that only means "as round as it goes". */
export function lengthOf(css: string): string {
  const n = pixelsOf(css);
  return n === null || n >= 500 ? '' : `${n} px`;
}

export interface InUse {
  /** The kit's token it is, when it is one. */
  token?: Token;
  /** What to say when it is none. */
  text: string;
  /** For a color: what it looks like. */
  swatch?: string;
  /** For what is no color itself, such as a gradient: the one to begin another color from. */
  from?: string;
}

const clear = (css: string) => hexOf(css).endsWith('00');

/** A computed color. `likely` names the tokens to think of first, since several can look the same. */
export function colourInUse(css: string | undefined, tokens: Token[], likely?: RegExp): InUse {
  if (!css) return { text: 'Default' };
  if (clear(css)) return { text: 'None', swatch: 'transparent' };
  const same = tokens.filter((t) => hexOf(t.shows) === hexOf(css));
  const token = same.find((t) => likely?.test(t.name)) ?? same[0];
  const hex = hexOf(css);
  return { token, text: hex.endsWith('ff') ? hex.slice(0, 7) : hex, swatch: css };
}

/** What fills something, by its computed color and the picture over that. */
export function fillInUse(
  css: string | undefined,
  picture: string | undefined,
  tokens: Token[],
  likely?: RegExp,
): InUse {
  if (!picture || picture === 'none') return colourInUse(css, tokens, likely);
  if (!/^(repeating-)?(linear|radial|conic)-gradient\(/.test(picture)) return { text: 'Picture' };
  const [from] = /\b(rgba?|color|oklch|oklab|lch|lab)\([^()]*\)/.exec(picture) ?? [];
  return { text: 'Gradient', swatch: picture, ...(from ? { from } : {}) };
}

/** A computed length, or several that a shorthand such as `padding` stands for. */
export function lengthInUse(css: (string | undefined)[], tokens: Token[]): InUse {
  const all = css.map((c) => (c === 'normal' ? 0 : c === undefined ? null : pixelsOf(c)));
  if (all.length === 0 || all.some((n) => n === null)) return { text: css[0] ?? 'Default' };
  const [top, right, bottom, left] = all as number[];
  if (all.some((n) => n !== top)) {
    const pairs = top === bottom && right === left;
    return { text: pairs ? `${top} and ${right} px` : 'Uneven' };
  }
  const token = tokens.find((t) => pixelsOf(t.shows) === top);
  return { token, text: top === 0 ? 'None' : `${top} px` };
}

let probe: HTMLElement | null = null;
const measured = new Map<string, string>();

/** A shadow as the browser writes it out. */
function shadowOf(css: string): string {
  const before = measured.get(css);
  if (before !== undefined) return before;
  probe ??= document.createElement('i');
  probe.style.boxShadow = css;
  document.body.append(probe);
  const said = getComputedStyle(probe).boxShadow;
  probe.remove();
  measured.set(css, said);
  return said;
}

export function shadowInUse(css: string | undefined, tokens: Token[]): InUse {
  if (!css || css === 'none') return { text: 'None' };
  return { token: tokens.find((t) => shadowOf(t.shows) === css), text: 'Its own' };
}
