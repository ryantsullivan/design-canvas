// The kit as the kit panel shows and changes it. A kit is files in the project, not part of the live
// design, so a change goes to the studio and has an undo of its own.
import { cssValue, flattenTokens, type TokenGroup } from '@canvas/design/kit';
import {
  Refused,
  type KitAbout,
  type KitInfo,
  type Studio,
  type TokenChange,
  type TokenValue,
} from './studio';
import { FOR_CANVASES, colourWords, words } from './tokens';
import type { Beside } from './undo';

/** A token of the kit in the theme on show. */
export interface KitToken {
  /** The file it stands in. */
  theme: TokenChange['theme'];
  /** Its path in that file, such as `color.accent`. */
  path: string;
  label: string;
  /** Its CSS variable. */
  name: string;
  value: TokenValue;
  /** The value as CSS. */
  shows: string;
  colour: boolean;
}

export interface KitGroup {
  id: string;
  title: string;
  tokens: KitToken[];
}

const TITLES: Record<string, string> = {
  color: 'Colors',
  chart: 'Chart colors',
  wire: 'Wireframe colors',
  canvases: 'Colors for comments, code and selection',
  font: 'Fonts',
  size: 'Text sizes',
  weight: 'Text weights',
  leading: 'Line heights',
  tracking: 'Letter spacing',
  measure: 'Line lengths',
  space: 'Spacing',
  radius: 'Corners',
  control: 'Control heights',
  container: 'Page widths',
  breakpoint: 'Screen widths',
  shadow: 'Shadows',
  duration: 'Motion times',
  easing: 'Motion curves',
};

/** The part of the panel a token stands in. */
function placeOf(path: string[]): string {
  if (path[0] !== 'color') return path[0]!;
  const name = path.slice(1).join('-');
  if (FOR_CANVASES.test(name)) return 'canvases';
  return /^(chart|wire)(-|$)/.exec(name)?.[1] ?? 'color';
}

function* walk(group: TokenGroup, path: string[] = []): Generator<[string[], TokenValue]> {
  for (const [key, node] of Object.entries(group)) {
    if (key.startsWith('$') || !node || typeof node !== 'object') continue;
    const here = [...path, key];
    if ('$value' in node) yield [here, node.$value as TokenValue];
    else yield* walk(node as TokenGroup, here);
  }
}

/** Every token of the kit as one theme shows it, in the kit's own order, colours first. */
export function groupsOf(kit: KitInfo, dark: boolean): KitGroup[] {
  const found = new Map<string, KitToken>();
  // The later file wins, as in the kit's stylesheet.
  for (const theme of dark ? (['base', 'light', 'dark'] as const) : (['base', 'light'] as const))
    for (const [path, value] of walk(kit.tokens[theme])) {
      const key = path.join('.');
      const [name, shows] = flattenTokens({ [path.join('-')]: { $value: value } })[0]!;
      const own = path.slice(1).join(' ');
      const label = path[0] === 'color' ? colourWords(own) : words(own);
      found.set(key, { theme, path: key, label, name, value, shows, colour: path[0] === 'color' });
    }
  const groups = new Map<string, KitGroup>();
  for (const token of found.values()) {
    const id = placeOf(token.path.split('.'));
    if (!groups.has(id)) groups.set(id, { id, title: TITLES[id] ?? words(id), tokens: [] });
    groups.get(id)!.tokens.push(token);
  }
  const first = ['color', 'chart', 'wire', 'canvases'];
  const late = (g: KitGroup) => (g.id === 'color' ? 0 : first.includes(g.id) ? 2 : 1);
  return [...groups.values()].sort((a, b) => late(a) - late(b));
}

/** The value a token file holds for a token at that path, if there is one. */
function valueAt(group: TokenGroup, path: string): TokenValue | undefined {
  let node: unknown = group;
  for (const key of path.split('.')) node = (node as TokenGroup | undefined)?.[key];
  return (node as { $value?: TokenValue } | undefined)?.$value;
}

/** Cut a list at its commas, but not at those in quotes or brackets. */
function listed(text: string): string[] {
  return (text.match(/(?:"[^"]*"|'[^']*'|\([^)]*\)|[^,"'(])+/g) ?? [])
    .map((part) => part.trim())
    .filter(Boolean);
}

/** What the person typed, as the kind of value the token had: a number, a list of fonts, a curve. */
export function typedValue(text: string, was: TokenValue): TokenValue {
  const typed = text.trim();
  if (typeof was === 'number')
    return typed && Number.isFinite(Number(typed)) ? Number(typed) : typed;
  if (!Array.isArray(was)) return typed;
  const curve = /^cubic-bezier\((.*)\)$/i.exec(typed);
  if (was.every((v) => typeof v === 'number')) {
    const numbers = listed(curve?.[1] ?? typed).map(Number);
    return numbers.length === 4 && numbers.every(Number.isFinite) ? numbers : typed;
  }
  return listed(typed).map((part) => part.replace(/^(["'])(.*)\1$/, '$2'));
}

/** The value one step up or down, for one that is a number with or without a unit. */
export function steppedValue(text: string, by: number): string | null {
  const [, number, unit] = /^(-?\d*\.?\d+)([a-z%]*)$/.exec(text.trim()) ?? [];
  if (number === undefined || unit === undefined) return null;
  const now = Number(number);
  // A step is about a pixel, a weight or a twentieth of a line.
  const step =
    { rem: 0.0625, em: 0.005, s: 0.05, ms: 10 }[unit] ?? (unit ? 1 : now >= 100 ? 100 : 0.05);
  const next = Math.round((now + by * step) * 1e4) / 1e4;
  return `${now >= 0 ? Math.max(0, next) : next}${unit}`;
}

/** A property that takes what tokens of a group hold, so the browser can say what is one. */
const TAKES: Record<string, string> = {
  color: 'color',
  font: 'font-family',
  weight: 'font-weight',
  leading: 'line-height',
  tracking: 'letter-spacing',
  shadow: 'box-shadow',
  duration: 'transition-duration',
  easing: 'transition-timing-function',
};
const LENGTHS = /^(size|measure|space|radius|control|container|breakpoint)$/;

/** Why a value cannot be this token's, in words for the person; null when it can. */
export function refusal(
  token: KitToken,
  value: TokenValue,
  supports = (property: string, css: string) => CSS.supports(property, css),
): string | null {
  const group = token.path.split('.')[0]!;
  const property = LENGTHS.test(group) ? 'padding-left' : TAKES[group];
  const css = cssValue(value);
  if (!property || supports(property, css)) return null;
  return group === 'color'
    ? `“${css}” is not a color. Write one such as #0b5d4b.`
    : `“${css}” cannot be used here. Write a value such as ${token.shows}.`;
}

/** A rule that shows a token with another value in a frame, before it is written. */
export function trialCss({ theme, name }: KitToken, value: string, dark: boolean): string {
  const root = ":root:root:root:not([data-fidelity='wireframe'])";
  const line = `{${name}:${value}}`;
  // The dark theme shows what only the light one has.
  if (theme === 'base' || (theme === 'light' && dark)) return root + line;
  // A part of an artboard can have the other theme.
  const at = `[data-theme='${theme}']`;
  return `${root}${at}${line}${root} ${at}${line}`;
}

export interface DeskState {
  about: KitAbout | null;
  /** The specimen is being made. */
  making: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

type Past = TokenChange;
type Way = 'undo' | 'redo';

/** A change that was made here, and what takes it back, or makes it again once it was taken back. */
interface Made {
  kit: string;
  past: Past;
  /** Takes it as a step of the page, or says null when it is not among those. */
  step?: ReturnType<Step>;
}

/** Makes a change to the kit a step of the page as well. */
type Step = (
  undo: () => Promise<Beside>,
  redo: () => Promise<Beside>,
) => (way: Way) => Promise<void> | null;

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The kit of the open design: what there is to say about it, and the changes made to it here. */
export class KitDesk {
  private state: DeskState = { about: null, making: false, canUndo: false, canRedo: false };
  private listeners = new Set<() => void>();
  private undos: Made[] = [];
  private redos: Made[] = [];
  /** The kit those changes were made to. */
  private kit = '';
  private queue: Promise<unknown> = Promise.resolve();
  /** Undo and redo from the panel, one after the other. */
  private turns: Promise<unknown> = Promise.resolve();
  private asked = 0;
  /** A value changed, and the specimen was not told to follow it yet. */
  private stale = false;
  private refresh: ReturnType<typeof setTimeout> | undefined;
  private again: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly studio: Studio,
    private readonly page: {
      kit: () => KitInfo | null;
      /** Get the kit again and show it. */
      reload: () => Promise<void>;
      tell: (note: string) => void;
      speak: (text: string) => void;
      step?: Step;
      /** Once the page has the kit that the design names now. */
      settled?: () => Promise<void>;
    },
    private readonly supports?: (property: string, css: string) => boolean,
  ) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): DeskState => this.state;
  private set(patch: Partial<DeskState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Read about the kit again, once the page has another version of it. */
  read = async () => {
    const turn = ++this.asked;
    try {
      const about = await this.studio.about();
      if (turn !== this.asked) return;
      this.of(about.id);
      this.set({ about, ...this.can() });
      this.renew();
    } catch {
      if (turn !== this.asked) return;
      clearTimeout(this.again);
      this.again = setTimeout(() => void this.read(), 3000);
    }
  };

  /** Before the design takes another kit: the changes made to this one are done with. */
  leave = () => {
    this.of('');
    this.stale = false;
    this.set(this.can());
  };

  /** Forget the changes made to another kit. */
  private of(kit: string) {
    if (kit === this.kit) return;
    this.kit = kit;
    this.undos = [];
    this.redos = [];
  }

  private can() {
    return { canUndo: this.undos.length > 0, canRedo: this.redos.length > 0 };
  }

  private run<T>(work: () => Promise<T>): Promise<T | undefined> {
    const done = this.queue.then(work).catch((e: unknown) => {
      this.page.tell(said(e));
      return undefined;
    });
    this.queue = done;
    return done;
  }

  /** Write a value, and give the change that takes it back. */
  private async write(change: Past): Promise<Past> {
    const { theme, path } = change;
    let were: (TokenValue | null)[];
    try {
      were = await this.studio.changeTokens(this.kit, [change]);
    } catch (e) {
      // Refused, so the page shows an old value. A studio that is away is not waited for.
      if (e instanceof Refused) await this.page.reload();
      else void this.page.reload();
      throw e;
    }
    await this.page.reload();
    const kit = this.page.kit();
    // One that was taken out has the value of the kit this one borrows from.
    const from = change.to ?? (kit && valueAt(kit.tokens[theme], path)) ?? change.from;
    return { theme, path, from, to: were[0] ?? null };
  }

  /** True once the kit has the value. What went wrong is said. */
  change = (token: KitToken, to: TokenValue): Promise<true | undefined> => {
    const done = this.changeNow(token, to);
    this.changing = done;
    void done.then(() => this.changing === done && (this.changing = null));
    return done;
  };
  /** The change that is on its way to the files. Undo has to wait for it, as it is what was done last. */
  changing: Promise<unknown> | null = null;

  private changeNow = (token: KitToken, to: TokenValue): Promise<true | undefined> =>
    this.run(async () => {
      const kit = this.page.kit();
      const why = refusal(token, to, this.supports);
      if (why) throw new Error(why);
      const { theme, path } = token;
      const from = kit && valueAt(kit.tokens[theme], path);
      if (!kit || from == null || JSON.stringify(from) === JSON.stringify(to)) return true as const;
      this.of(kit.id);
      const made: Made = { kit: kit.id, past: await this.write({ theme, path, from, to }) };
      this.undos.push(made);
      this.redos = [];
      this.asStep(made);
      this.changed(`${token.label} changed.`);
      return true as const;
    });

  /** The undo of the panel. The page takes the same changes back in turn with everything else. */
  undo = (way: Way): Promise<void> => {
    const done = this.turns.then(() => this.last(way));
    this.turns = done;
    return done;
  };

  private async last(way: Way) {
    // What was changed just before is there to be taken back.
    await this.queue;
    this.of(this.page.kit()?.id ?? '');
    const last = (way === 'undo' ? this.undos : this.redos).at(-1);
    if (!last) return this.set(this.can());
    const taken = last.step?.(way);
    if (taken) return taken;
    // Once the page has done something else it knows only of what comes now.
    if ((await this.take(last, way)) === 'done' && way === 'redo') this.asStep(last);
  }

  private asStep(made: Made) {
    const step = this.page.step?.(
      () => this.take(made, 'undo'),
      () => this.take(made, 'redo'),
    );
    if (step) made.step = step;
  }

  /** Take a change back or make it again, and say what came of it. */
  private async take(made: Made, way: Way): Promise<Beside> {
    let came: Beside = 'not';
    await this.run(async () => {
      // The page can still be on its way back to that kit.
      if (made.kit !== this.page.kit()?.id) await this.page.settled?.();
      if (made.kit !== this.page.kit()?.id) {
        came = 'never';
        throw new Error('The last change was to another kit, which stays as it is.');
      }
      this.of(made.kit);
      const [from, onto] = way === 'undo' ? [this.undos, this.redos] : [this.redos, this.undos];
      if (onto.includes(made)) return void (came = 'done');
      const drop = () => from.includes(made) && from.splice(from.indexOf(made), 1);
      try {
        made.past = await this.write(made.past);
      } catch (e) {
        // Somebody changed it since, so theirs stays, and the change before can still be undone.
        if (e instanceof Refused && e.stale) {
          drop();
          came = 'never';
        }
        this.set(this.can());
        throw e;
      }
      drop();
      onto.push(made);
      came = 'done';
      this.changed('');
      // What it colors can be out of sight, and so can the panel.
      this.page.tell(`Change to the kit ${way === 'undo' ? 'undone' : 'made again'}.`);
    });
    return came;
  }

  private changed(text: string) {
    this.set(this.can());
    if (text) this.page.speak(text);
    this.stale = true;
    this.renew();
  }

  /**
   * The boards of a specimen write values out, so they are made new, once the person pauses. The page
   * may not know yet that it shows a specimen, so this is asked again when it does.
   */
  private renew() {
    const { about } = this.state;
    if (!about || !this.stale) return;
    this.stale = false;
    if (!about.specimen) return;
    clearTimeout(this.refresh);
    this.refresh = setTimeout(() => void this.specimen(), 1000);
  }

  /** Make the specimen of this kit, or make it new. Gives the design it is in. */
  specimen = async (): Promise<string | null> => {
    this.set({ making: true });
    const path = await this.run(() => this.studio.specimen());
    this.set({ making: false });
    return path ?? null;
  };

  close() {
    clearTimeout(this.refresh);
    clearTimeout(this.again);
    this.asked++;
  }
}
