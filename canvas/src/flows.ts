// Links between artboards: the `flows` of docs/FORMAT.md, and what they do when a design is played.
import type { Artboard } from './design';

export type Transition = 'instant' | 'slide' | 'fade' | 'push';
export type Trigger = 'click' | 'hover' | 'delay';

export interface Flow {
  id: string;
  from: { artboard: string; element?: string };
  to: string;
  trigger: Trigger;
  /** For the `delay` trigger, in milliseconds. */
  delay?: number;
  transition: Transition;
}

/** A link that goes along with a copy: where in the element it is on, counted in the order of the code, and all
 * but where it leads from. */
export interface Carried {
  at: number;
  link: Omit<Flow, 'id' | 'from'>;
}

export const TRIGGERS: { value: Trigger; label: string }[] = [
  { value: 'click', label: 'Click' },
  { value: 'hover', label: 'Hover' },
  { value: 'delay', label: 'After a delay' },
];
export const TRANSITIONS: { value: Transition; label: string }[] = [
  { value: 'instant', label: 'Instant' },
  { value: 'slide', label: 'Slide over' },
  { value: 'push', label: 'Push' },
  { value: 'fade', label: 'Fade' },
];

/** How long a link waits that does not say so. */
export const WAIT = 1000;

/**
 * A flow as it is read from the document, or null when it is no link at all. A trigger or transition
 * this version does not know counts as the plain one.
 */
export function flowOf(id: string, value: unknown): Flow | null {
  const { from, to, trigger, delay, transition } = (value ?? {}) as {
    [K in keyof Flow]?: unknown;
  };
  const { artboard, element } = (from ?? {}) as Record<string, unknown>;
  if (typeof artboard !== 'string' || typeof to !== 'string') return null;
  return {
    id,
    from: { artboard, ...(typeof element === 'string' && element ? { element } : {}) },
    to,
    trigger: TRIGGERS.find((t) => t.value === trigger)?.value ?? 'click',
    transition: TRANSITIONS.find((t) => t.value === transition)?.value ?? 'instant',
    ...(typeof delay === 'number' && delay >= 0 ? { delay: Math.min(delay, 60_000) } : {}),
  };
}

/** The links that lead somewhere from an artboard. */
export const linksFrom = (flows: Flow[], artboards: Artboard[], id: string): Flow[] =>
  flows.filter(
    (f) => f.from.artboard === id && f.to !== id && artboards.some((a) => a.id === f.to),
  );

/** The artboards that can be got to from one of them by links, itself included. */
export const reachedFrom = (flows: Flow[], artboards: Artboard[], id: string): Set<string> =>
  along(waysOf(flows, artboards).on, id);

/** Where the links of each artboard lead, and where those to it come from. */
function waysOf(flows: Flow[], artboards: Artboard[]) {
  const [on, back] = [0, 1].map(() => new Map(artboards.map((a) => [a.id, [] as string[]])));
  for (const { from, to } of flows)
    if (from.artboard !== to && on!.has(from.artboard) && on!.has(to)) {
      on!.get(from.artboard)!.push(to);
      back!.get(to)!.push(from.artboard);
    }
  return { on: on!, back: back! };
}

function along(ways: Map<string, string[]>, id: string): Set<string> {
  const ids = new Set([id]);
  // What is added on the way is gone through too.
  for (const at of ids) for (const next of ways.get(at) ?? []) ids.add(next);
  return ids;
}

/** Where a design is played from, as the exported prototype does: the first artboard that others are linked
 * from and that is linked to by none, except those that it leads to itself. Without links it is the first. A
 * state or a variant of another is never it while there is a screen, and what it leads to is no later for it. */
export function startOf(flows: Flow[], artboards: Artboard[]): Artboard | undefined {
  const { on, back } = waysOf(flows, artboards);
  const screens = artboards.filter((a) => !a.of);
  const isScreen = new Set(screens.map((a) => a.id));
  const begins = ({ id }: Artboard) => {
    const to = along(on, id);
    return (
      to.size > 1 && [...along(back, id)].every((before) => to.has(before) || !isScreen.has(before))
    );
  };
  return screens.find(begins) ?? screens[0] ?? artboards[0];
}

/** The link that an artboard follows by itself, when it has one: the one that waits least. */
export const waiting = (links: Flow[]): Flow | undefined =>
  links
    .filter((f) => f.trigger === 'delay')
    .sort((a, b) => (a.delay ?? WAIT) - (b.delay ?? WAIT))[0];

/** How a link is followed and how it moves, in a few words. */
export const saysHow = ({ trigger, delay, transition }: Flow): string => {
  const on = trigger === 'delay' ? `After ${(delay ?? WAIT) / 1000} s` : labelOf(TRIGGERS, trigger);
  return `${on}, ${labelOf(TRANSITIONS, transition).toLowerCase()}`;
};
const labelOf = (all: { value: string; label: string }[], value: string): string =>
  all.find((x) => x.value === value)!.label;

/** What to do for the first link, or why there can be none. */
export function howToLink(editor: {
  editable: boolean;
  getState: () => { design: { artboards: Artboard[] }; selection: { artboards: string[] } };
}): string {
  const { design, selection } = editor.getState();
  if (!editor.editable) return 'This design has no links.';
  if (design.artboards.length < 2)
    return 'A link goes from one artboard to another, so add a second artboard first.';
  if (selection.artboards.length === 1)
    return 'No links yet. Drag the blue dot to the artboard that a press opens.';
  return 'No links yet. Select a button or an artboard, then drag its blue dot to the artboard it opens.';
}

const sameSpot = (a: Flow['from'], b: Flow['from']) =>
  a.artboard === b.artboard && a.element === b.element;

/**
 * What can still lead on from a hotspot: it has one link for each trigger. Only a whole artboard moves
 * on by itself. `but` is the link that is about to change.
 */
export const freeTriggers = (flows: Flow[], from: Flow['from'], but?: string): Trigger[] =>
  TRIGGERS.map((t) => t.value).filter(
    (t) =>
      !(t === 'delay' && from.element) &&
      !flows.some((f) => f.id !== but && f.trigger === t && sameSpot(f.from, from)),
  );

/** The link of a hotspot for a trigger. */
export const linkOf = (flows: Flow[], from: Flow['from'], trigger: Trigger): Flow | undefined =>
  flows.find((f) => f.trigger === trigger && sameSpot(f.from, from));

/** A name for a link that no other has. */
export function newId(flows: { id: string }[], from: string, to: string): string {
  // An id has 64 characters at most, and no dash at its end.
  const name = `${from}-to-${to}`.slice(0, 58).replace(/-+$/, '');
  for (let n = 1; ; n++) {
    const id = n === 1 ? name : `${name}-${n}`;
    if (!flows.some((f) => f.id === id)) return id;
  }
}

export type Device = 'phone' | 'tablet' | 'desktop' | 'none';

/** The screens of tablets that lie on their side. */
const TABLETS = new Set(
  '1024x768 1080x810 1112x834 1133x744 1180x820 1194x834 1210x834 1366x1024 1376x1032'.split(' '),
);

/** Whether an artboard is a picture, such as a poster, or a variant or a state of one. An export says so of each,
 * since what one is of may not be in it. */
export function isVisual(board: Artboard, all: Artboard[]): boolean {
  const seen = new Set<Artboard>();
  for (let at: Artboard | undefined = board; at && !seen.has(at);) {
    if (at.kind === 'visual' || at.visual === true) return true;
    seen.add(at);
    const of: string | undefined = at.of;
    at = of === undefined ? undefined : all.find((a) => a.id === of);
  }
  return false;
}

/** What an artboard is held in when it is presented among `all`. */
export function deviceOf(board: Artboard, all: Artboard[] = []): Device {
  if (isVisual(board, all)) return 'none';
  const { width, height } = board;
  const [short, long] = width < height ? [width, height] : [height, width];
  if (short <= 500 && long <= 1000) return 'phone';
  // The rest is a window, unless it has the size and the shape of a tablet. Laptops and windows are as large
  // as one that lies on its side, so there it has to be the size of one.
  const lies = width > height;
  const tablet = short >= 700 && long <= 1400 && long / short < 1.55;
  return tablet && (!lies || TABLETS.has(`${width}x${height}`)) ? 'tablet' : 'desktop';
}
