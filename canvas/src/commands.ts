// Every action of the canvas as one list: the command menu shows it, and one key handler runs it.
import { useEffect, useRef } from 'react';

export interface Command {
  id: string;
  title: string;
  /** What it is, in a few words under its name, for one that is called after a thing in the file. */
  about?: string;
  group:
    | 'File'
    | 'Insert'
    | 'Components'
    | 'Prototype'
    | 'Share'
    | 'Edit'
    | 'Arrange'
    | 'Look'
    | 'Review'
    | 'View'
    | 'Panels'
    | 'Designs and boards';
  /** The key, in the form "Mod-Shift-Z"; Mod is Command on a Mac and Control elsewhere. Empty for none. */
  keys: string;
  /** Other keys that do the same. */
  also?: string[];
  /** Keys that do the same while the person is typing in a field too. */
  anywhere?: string[];
  /** Other words people may look for it by. */
  keywords?: string[];
  /** Works while the person is typing in a field too. */
  whileTyping?: boolean;
  /** Works in a field too as long as nothing is being typed there, and on a slider. */
  onSettled?: boolean;
  /** The browser runs it by its key, since only then does it share the clipboard. */
  native?: boolean;
  /** Where the key stays the browser's own. */
  leaves?: (at: Element | null) => boolean;
  /** What the key does where that is not the same as choosing it from a list. */
  onKey?: () => void;
  /** One of many alike, so it is only in the command menu once something typed finds it. */
  searched?: boolean;
  /** Holding the key down runs it only once. */
  once?: boolean;
  enabled: boolean;
  run: () => void;
}

/** Settling every suggestion at once, as the bar over them does. */
export const settleAll = ({
  count,
  editable,
  fits,
  accept,
  reject,
}: {
  count: number;
  editable: boolean;
  /** Whether one of them can still go in. */
  fits: boolean;
  accept: () => void;
  reject: () => void;
}): Command[] => {
  const all = { group: 'Review' as const, keys: '', keywords: ['suggestions', 'review', 'every'] };
  return [
    {
      ...all,
      id: 'suggestions.accept',
      title: 'Accept all suggestions',
      enabled: editable && count > 0 && fits,
      run: accept,
    },
    {
      ...all,
      id: 'suggestions.reject',
      title: 'Reject all suggestions',
      enabled: editable && count > 0,
      run: reject,
    },
  ];
};

const ARROWS: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
};

/** The keys as they are shown, with arrows for the arrow keys. */
export const shownKeys = (keys: string): string =>
  keys.replace(/Arrow\w+/, (key) => ARROWS[key] ?? key);

export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The keys that find words, which also work while some are typed on an artboard. */
export const FIND = 'Mod-F';
export const UNDO = 'Mod-Z';

const CODES: Record<string, string> = {
  '\\': 'Backslash',
  '/': 'Slash',
  '.': 'Period',
  ',': 'Comma',
  '[': 'BracketLeft',
  ']': 'BracketRight',
};

/** Keys that go by what they type, on any layout, with Shift or without, and on the number pad. */
const TYPED: Record<string, string[]> = {
  Minus: ['-', '_'],
  '=': ['=', '+'],
  '?': ['?'],
};

/** Whether a key event presses exactly `keys`. */
export function pressed(e: KeyboardEvent, keys: string, mac = MAC): boolean {
  // A key on a touch screen can come without a code, which must not run a command without keys.
  if (!keys) return false;
  const parts = keys.split('-');
  const key = parts.pop()!;
  const has = (m: string) => parts.includes(m);
  // Some layouts type these with Option or AltGr, which is no other key then.
  if (key === '[' || key === ']') {
    const typed = e.key === key && !e.metaKey && (!e.ctrlKey || e.getModifierState('AltGraph'));
    if (!has('Mod') || typed) return typed && !has('Mod');
  }
  if (e.metaKey !== (has('Mod') && mac) || e.ctrlKey !== (has('Mod') && !mac)) return false;
  if (TYPED[key]) return TYPED[key].includes(e.key) && !e.altKey;
  if (e.altKey !== has('Alt') || e.shiftKey !== has('Shift')) return false;
  if (e.key.toLowerCase() === key.toLowerCase()) return true;
  // Alt and Shift change what a key types, and some layouts type no Latin letters at all; then the
  // key's place decides. A Latin letter always means itself, wherever the layout puts it.
  if (/^[A-Z]$/.test(key) && !e.altKey && /^[a-z]$/i.test(e.key)) return false;
  if (/^[A-Z]$/.test(key)) return e.code === `Key${key}`;
  if (/^[0-9]$/.test(key)) return e.code === `Digit${key}`;
  // The key in that place types what another shortcut goes by: Ctrl and + is zoom in German too.
  if (CODES[key] && Object.values(TYPED).flat().includes(e.key)) return false;
  return e.code === (CODES[key] ?? key);
}

/** Whether a key sends what is written. With Alt it is for the suggestion that is open. */
export const sendsWords = (
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>,
): boolean => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey;

const keysOf = ({ keys, also = [], anywhere = [] }: Command) => [keys, ...also, ...anywhere];

/** Whether keys pressed there are the field's own. */
export function typesIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.matches('input[type="checkbox"]')) return false;
  return target.isContentEditable || target.matches('input, textarea, select');
}

/** Whether somebody is in the middle of typing there. A field says itself when it is not. */
export const isTyping = (target: EventTarget | null): boolean =>
  typesIn(target) && !(target as HTMLElement).matches('[data-settled], input[type="range"]');

/** Run the commands by their keys, wherever focus is on the page. `off` hears of one that is not possible now. */
export function useCommandKeys(commands: Command[], off?: () => void) {
  const latest = useRef({ commands, off });
  latest.current = { commands, off };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      // An open menu or dialog has its own keys.
      const at = e.target instanceof Element ? e.target : null;
      // One that covers the page keeps every key from it, wherever the keyboard is.
      const modal = document.querySelector('dialog:modal');
      // A menu that is closing still has the keyboard for a moment, and nothing left to do with it.
      const own = at?.closest('[role="menu"]:not([data-state="closed"]), [role="dialog"]') ?? modal;
      // It can name commands that work in it as well.
      if (modal) {
        const names = modal.getAttribute('data-commands')?.split(' ') ?? [];
        const one = latest.current.commands.find(
          (c) => names.includes(c.id) && keysOf(c).some((k) => pressed(e, k)),
        );
        if (own !== modal || !one || typesIn(e.target)) return;
        e.preventDefault();
        if (one.enabled) one.run();
        return;
      }
      // A card on the canvas keeps only the keys that would do something to what is picked.
      const card = own?.matches('[data-card]');
      // What covers the page can leave the enabled commands their keys, and has every other key itself.
      const cover = own?.matches('[data-commands]');
      // One that belongs to a field has only the steps back and forth of the page.
      const field = own?.matches('[data-undoes]');
      if (own && !card && !cover && !field) return;
      const mine = latest.current.commands.filter(
        (c) => !c.native && keysOf(c).some((keys) => pressed(e, keys)),
      );
      // Two may share a key when they are never both possible.
      const command = mine.find((c) => c.enabled) ?? mine[0];
      if (command?.leaves?.(at)) return;
      if (!command || (cover && !command.enabled) || (field && !command.onSettled)) return;
      const slides = e.target instanceof Element && e.target.matches('input[type="range"]');
      // Letters do nothing in a slider.
      const letter = [...e.key].length === 1 && e.key !== ' ';
      const works =
        command.whileTyping ||
        command.anywhere?.some((keys) => pressed(e, keys)) ||
        (slides && letter);
      const settled = command.onSettled && !card && !isTyping(e.target);
      if ((card || typesIn(e.target)) && !works && !settled) return;
      // The key is ours even when the command has nothing to do, so the browser never takes it.
      e.preventDefault();
      if (!command.enabled) latest.current.off?.();
      else if (!(command.once && e.repeat)) (command.onKey ?? command.run)();
    };
    // A button that has a list opens it with Enter whatever is held with it, so a command goes first.
    const first = (e: KeyboardEvent) => {
      const held = e.ctrlKey || e.metaKey || e.altKey;
      const at = e.target instanceof Element ? e.target : null;
      if (e.key === 'Enter' && held && at?.closest('[aria-haspopup], [role="combobox"]')) onKey(e);
    };
    addEventListener('keydown', first, true);
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', first, true);
      removeEventListener('keydown', onKey);
    };
  }, []);
}
