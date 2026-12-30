// How words look: bold, italic and underlined, for an element or for some of its words.
import type { Editor, State } from './editor';
import { plain } from './Fields';
import { pixelsOf, type InUse } from './inUse';
import { lookOf } from './PickedLook';
import type { Lettering } from './protocol';
import type { StyleValues } from './studio';
import { tokensOf, type Token } from './tokens';
import { piecesOf, saysOf } from './wordPieces';
import { STYLE_OF } from './line';

/** From here on, words count as bold. */
const BOLD = 600;
const HEADS = /^(h[1-6]|b|strong|th)$/;

/** The kit's own weight that is nearest, by its name, which the check asks for. */
function weightNear(kit: State['kit'], wanted: number): string | number {
  const far = (shows: string) => Math.abs((pixelsOf(shows) ?? Number(shows)) - wanted);
  const [near] = tokensOf(kit, 'weight').sort((a, b) => far(a.shows) - far(b.shows));
  return near && far(near.shows) <= 100 ? near.value : wanted;
}

/** What makes words look one way or the other. */
export function valueOf(kit: State['kit'], what: Lettering, on: boolean): string | number {
  if (what === 'bold') return weightNear(kit, on ? 700 : 400);
  if (what === 'italic') return on ? 'italic' : 'normal';
  return on ? 'underline' : 'none';
}

/** Whether only some of the picked words look that way. */
function isMixed(editor: Editor, state: State, what: Lettering): boolean {
  const { artboard, elements } = editor.picked() ?? {};
  if (!artboard || !elements) return false;
  const name = STYLE_OF[what];
  const all = state.drawn[artboard]?.elements ?? [];
  const look = lookOf(editor, state);
  const is = (value: string | number | boolean | null | undefined, usual: boolean) => {
    if (value === null || value === undefined) return usual;
    const token = tokensOf(state.kit, 'weight').find((t) => t.value === value)?.shows;
    const css = String(token ?? value);
    if (what === 'bold') return css === 'bold' || Number(css) >= BOLD;
    return what === 'italic' ? /italic|oblique/.test(css) : css.includes('underline');
  };
  const shown = new Set<boolean>();
  for (const e of elements) {
    const css = look?.of(e.id, what === 'underline' ? 'textDecorationLine' : name);
    const own = is(css ?? plain(e.style[name] ?? null), what === 'bold' && HEADS.test(e.name));
    // Those of a bold word count, and the line under a text goes on under all that is in it.
    const pieces = what === 'underline' && own ? [] : piecesOf(e, all);
    if (pieces.length === 0 || e.texts.some((t) => t.trim())) shown.add(own);
    for (const p of pieces) {
      const says = saysOf(p, name);
      if (says && 'code' in says) continue;
      if (p.texts.some((t) => t.trim()) || says) shown.add(is(says && plain(says), own));
    }
  }
  return shown.size > 1;
}

/** Which of them the picked element has, and the styles that turn each around. */
export function letteringOf(editor: Editor, state: State) {
  const look = lookOf(editor, state);
  const elements = editor.picked()?.elements ?? [];
  // Until the frame has said how heavy they are, headings are as bold as a browser makes them.
  const heads = elements.length > 0 && elements.every((e) => HEADS.test(e.name));
  const written = look && plain(look.style('fontWeight'));
  // What is written is known at once, and how it is drawn a moment later.
  const token = tokensOf(state.kit, 'weight').find((t) => t.value === written)?.shows;
  const said = Number(token ?? written ?? undefined);
  const weight = said || Number(look?.laid('fontWeight') ?? (heads ? 700 : 0));
  const now = (name: 'fontStyle' | 'textDecoration', laid: string) =>
    String((look && plain(look.style(name))) ?? look?.laid(laid) ?? '');
  const all: Record<Lettering, boolean> = {
    bold: weight >= BOLD,
    italic: /italic|oblique/.test(now('fontStyle', 'fontStyle')),
    underline: now('textDecoration', 'textDecorationLine').includes('underline'),
  };
  // Those that only some words have can be given to all.
  const on = Object.fromEntries(
    Object.entries(all).map(([what, is]) => [
      what,
      isMixed(editor, state, what as Lettering) ? 'mixed' : is,
    ]),
  ) as Record<Lettering, boolean | 'mixed'>;
  // Without what is written, words are again as they are around it.
  const plainWords = elements.every((e) => /^(p|span|div|li|a|label|td)$/.test(e.name));
  const turned = (what: Lettering): StyleValues => {
    const clears = (name: string) => !!look?.writes(name) && plainWords;
    if (what === 'bold')
      return {
        fontWeight:
          on.bold === true && clears('fontWeight')
            ? null
            : weightNear(state.kit, on.bold === true ? 400 : 700),
      };
    if (what === 'italic')
      return {
        fontStyle: on.italic !== true ? 'italic' : clears('fontStyle') ? null : 'normal',
      };
    return {
      textDecoration:
        on.underline !== true ? 'underline' : clears('textDecoration') ? null : 'none',
    };
  };
  return { has: !!look?.holdsWords, on, turned };
}

const own = (value: string, label: string): Token => ({ value, name: label, label, shows: value });
/** The heights of a line and the spaces between letters to choose from, where the kit has none. */
const LEADING = [own('1', 'Tight'), own('1.2', 'Snug'), own('1.5', 'Normal'), own('2', 'Double')];
const TRACKING = [own('-0.02em', 'Tight'), own('0em', 'Normal'), own('0.05em', 'Wide')];
export function spacingTokens(state: State) {
  const from = (group: string, usual: Token[]) => {
    const tokens = tokensOf(state.kit, group);
    return tokens.length > 0 ? tokens : usual;
  };
  return { lineHeight: from('leading', LEADING), letterSpacing: from('tracking', TRACKING) };
}

/** What a line height or a letter spacing comes to, as a share of the size of the words. */
export function shareOf(css: string | undefined, size: string | undefined): number | null {
  const [px, of] = [css && pixelsOf(css), size && pixelsOf(size)];
  return typeof px !== 'number' || !of ? null : Math.round((px / of) * 100) / 100;
}

/** The same by the kit's name for it. */
export function shareInUse(
  css: string | undefined,
  size: string | undefined,
  tokens: Token[],
  unit: '' | 'em',
): InUse {
  const [px, of] = [css && pixelsOf(css), size && pixelsOf(size)];
  if (css === 'normal' && unit === 'em')
    return { token: tokens.find((t) => parseFloat(t.shows) === 0), text: 'Normal' };
  if (typeof px !== 'number' || !of) return { text: css === 'normal' ? 'Normal' : 'Default' };
  const share = Math.round((px / of) * 1000) / 1000;
  const token = tokens.find((t) => Math.abs(parseFloat(t.shows) - share) < 0.004);
  return { token, text: `${Math.round(share * 100) / 100}${unit && ` ${unit}`}` };
}
