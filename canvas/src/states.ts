// The states of a screen: the artboards that show it empty, loading and so on, and the places of new ones.
import { boxOf, type Artboard, type Design } from './design';
import { meets, type Box } from './geometry';
import type { KitStates } from './studio';

/** The states most screens meet, in the order people meet them. A kit can ask for others. */
const USUAL = ['empty', 'loading', 'error', 'overflow', 'many'];
const LABELS: Record<string, string> = { overflow: 'Too much content', many: 'Many items' };

export const stateLabel = (state: string): string =>
  LABELS[state.toLowerCase()] ?? state.charAt(0).toUpperCase() + state.slice(1);

/** The screen an artboard shows a state of, or the artboard itself when it is a screen. */
export function screenOf(artboards: Artboard[], a: Artboard): Artboard | undefined {
  if (a.kind === 'state') return artboards.find((x) => x.id === a.of && x.id !== a.id);
  return (a.kind ?? 'screen') === 'screen' ? a : undefined;
}

export const statesOf = (artboards: Artboard[], screen: string): Artboard[] =>
  artboards.filter((a) => a.kind === 'state' && a.of === screen);

/** The artboards, with those that are only suggested, which have a place and a state already. */
export const withSuggested = ({ artboards, suggestions }: Design): Artboard[] => [
  ...artboards,
  ...suggestions.flatMap((s) => (!s.before && s.after ? [s.after.board] : [])),
];

/** Which of `states` a screen has no artboard for yet. */
const lacking = (artboards: Artboard[], screen: string, states: string[]): string[] => {
  const has = new Set(statesOf(artboards, screen).map((a) => a.state?.toLowerCase()));
  return states.filter((s) => !has.has(s.toLowerCase()));
};

/** The states that can be added to a screen: the ones its kit names, then the usual ones. */
export const missingStates = (artboards: Artboard[], screen: string, kit?: KitStates): string[] => {
  const all = [...(kit?.screen ?? []), ...(kit?.optional ?? []), ...USUAL];
  return lacking(artboards, screen, [...new Set(all.map((s) => s.toLowerCase()))]);
};

/**
 * What Claude is asked for: the states the kit wants that a screen has no artboard for, and those in
 * `copies`, which have one that is still a copy of the screen. Null when every state is drawn.
 */
export function statesToDraw(
  artboards: Artboard[],
  screen: string,
  copies: Artboard[],
  kit?: KitStates,
): string | null {
  const missing = lacking(artboards, screen, kit?.screen ?? USUAL);
  const begun = copies.map((a) => a.state ?? a.name);
  const all = [...missing, ...begun];
  if (all.length === 0) return null;
  const listed = (names: string[]) =>
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join('');
  const words = `Draw the ${listed(all)} ${all.length > 1 ? 'states' : 'state'} of this screen, each on its own artboard in the row below it.`;
  if (begun.length === 0) return words;
  const there = begun.length > 1 ? 'artboards that are' : 'artboard that is';
  return `${words} Use the ${there} already there for ${listed(begun)}, with nothing of the state drawn yet.`;
}

/** Code without the ids that links and comments write into it, which change nothing that shows. */
export const withoutIds = (source: string): string =>
  source
    .replace(/\s*data-dc-id="[^"]*"/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether nobody has drawn on this code yet: it is what a new artboard begins with. */
export const isEmptySource = (source: string): boolean =>
  /^export default function \w+\(\) \{ return <div \/>; \}$/.test(withoutIds(source));

/** What of the page's state says which data the artboards show. */
export interface Samples {
  /** The sets of data that the artboards bring, by name. */
  samples: Record<string, string[]>;
  /** The one the person chose. */
  sampled: Record<string, string>;
}

/** The names of an artboard's sets. They come from its own code, so they are held to what a list can show. */
export const sampleNames = (names: unknown): string[] =>
  (Array.isArray(names) ? names : [])
    .filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 40)
    .slice(0, 20);

/**
 * The set of data an artboard shows. A chosen one that its code no longer has is kept, and a frame
 * leaves it out, so it shows again when the code has it back.
 */
export function sampleOf({ samples, sampled }: Samples, id: string): string | undefined {
  // An artboard can be called `constructor`.
  const names = Object.hasOwn(samples, id) ? samples[id]! : [];
  return names.find((n) => n === sampled[id]) ?? names[0];
}

/** The space between two artboards, as the engine leaves it, and the space below one, where names stand. */
const GAP = 80;
const ROW = 120;

/** Where a new state goes: in the row below its screen, past whatever is there. */
export function placeForState(artboards: Artboard[], screen: Artboard): { x: number; y: number } {
  const at = { x: screen.x, y: screen.y + screen.height + ROW };
  const room = (): Box => ({
    x: at.x - GAP,
    y: at.y - GAP,
    w: screen.width + 2 * GAP,
    h: screen.height + 2 * GAP,
  });
  for (const _ of artboards) {
    const hit = artboards.find((a) => meets(boxOf(a), room()));
    if (!hit) break;
    at.x = hit.x + hit.width + GAP;
    // It is in line with the row that it joins.
    const down = hit.y - screen.y - screen.height;
    if (down >= GAP && down <= 2 * ROW) at.y = hit.y;
  }
  return at;
}
