// What the page of a design and the page of a board have in common.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** A setting this browser remembers. It is only a convenience, so a full or blocked store is fine. */
export function useKept(name: string, start: boolean): [boolean, () => void] {
  const [on, setOn] = useState(() => {
    try {
      return (localStorage.getItem(name) ?? String(start)) === 'true';
    } catch {
      return start;
    }
  });
  return [
    on,
    () => {
      setOn(!on);
      try {
        localStorage.setItem(name, String(!on));
      } catch {
        // It still holds until the page closes.
      }
    },
  ];
}

/** Have the browser ask before the page goes, while something typed is only on it. */
export function useUnwritten(some: boolean) {
  useEffect(() => {
    if (!some) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [some]);
}

/**
 * Whether an empty canvas still offers ways to begin, and how to close the offer. It leaves for good
 * once the canvas has something on it, so that undoing the first thing does not bring it back.
 * `things` is how much is on it, or null while that is not known.
 */
export function useOffer(name: string, things: number | null): [boolean, () => void] {
  const [open, toggle] = useKept(name, true);
  const seen = useRef(false);
  useEffect(() => {
    if (things === 0) seen.current = true;
    else if (things && seen.current && open) toggle();
  });
  return [open, toggle];
}

// Where the page changes as the window narrows, and canvas.css with it. `useFolds` folds the top bar.
/** The panel on the right lies over the canvas. */
export const NARROW = '(width < 1000px)';
/** The one on the left does too. */
export const NARROWER = '(width < 800px)';

/**
 * What the top bar gives up as it gets less room, in this order: the words on its buttons, the canvas's
 * own views with redo, the word beside the way home, the word "Saved", and last the way to share.
 */
const FOLDS = ['words', 'views', 'home', 'saved', 'share'] as const;
export type Fold = (typeof FOLDS)[number];
/** The bar folds until this much of the title shows. A longer one is cut before the buttons go. */
const TITLE = 240;
/** From `home` on the title gets shorter first, down to this. */
const SHORT = 96;

/**
 * Folds the top bar that `inside` is in, and says what is folded. It goes by what fits and not by the
 * width of the window, since titles differ. canvas.css hides what `data-fold` names.
 */
export function useFolds(inside: RefObject<HTMLElement | null>): readonly Fold[] {
  const [folds, setFolds] = useState(0);
  useLayoutEffect(() => {
    const bar = inside.current?.closest<HTMLElement>('.dc-topbar');
    const actions = bar?.querySelector<HTMLElement>('.dc-topbar-actions');
    if (!bar || !actions) return;
    const fits = (least: number) => {
      const title = bar.querySelector('.dz-title-name, .dz-title-field');
      return (
        bar.scrollWidth <= bar.clientWidth &&
        // Both are rounded, each its own way.
        (!title || title.clientWidth + 1 >= Math.min(title.scrollWidth, least))
      );
    };
    const fold = () => {
      // The buttons stay where they are while the title is renamed.
      if (bar.querySelector('.dz-title-field') && bar.scrollWidth <= bar.clientWidth) return;
      let n = 0;
      for (; n <= FOLDS.length; n++) {
        bar.dataset.fold = FOLDS.slice(0, n).join(' ');
        if (fits(n <= FOLDS.indexOf('home') ? TITLE : SHORT)) break;
      }
      setFolds(Math.min(n, FOLDS.length));
    };
    fold();
    const sizes = new ResizeObserver(fold);
    sizes.observe(bar);
    sizes.observe(actions);
    const words = new MutationObserver(fold);
    words.observe(bar, { childList: true, characterData: true, subtree: true });
    return () => {
      sizes.disconnect();
      words.disconnect();
    };
  }, [inside]);
  return FOLDS.slice(0, folds);
}

/**
 * Escape goes to the canvas also while nothing has the keyboard, as when a file was just opened, or while a
 * button of the top bar has it, as when its menu was just closed. So do the arrows, but for a design that is
 * played, which has them itself.
 */
export function useEscape(stage: RefObject<HTMLElement | null>, playing = false) {
  useEffect(() => {
    let tip = false;
    let covered = false;
    // A tooltip takes an Escape for itself, and nobody knows that it is in the way.
    const first = () => {
      const open = '[role="menu"], [role="listbox"], [role="dialog"][data-state="open"]';
      tip = !!document.querySelector('[role="tooltip"]') && !document.querySelector(open);
      // What has the whole window leaves with this key, and may be gone before `pass` hears it.
      covered = !!stage.current?.closest('[inert]');
    };
    const pass = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.defaultPrevented && !tip) || e.isComposing || !e.isTrusted)
        return;
      const at = e.target instanceof Element ? e.target : null;
      if (at !== document.body && !at?.closest('.dz-top button')) return;
      if (covered || document.querySelector('dialog:modal, [role="menu"]')) return;
      stage.current?.focus({ preventScroll: true });
      stage.current?.dispatchEvent(
        // Not cancelable, so that a tooltip that is still leaving cannot take this one as well.
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    };
    // With the keyboard on nothing, as when a page has just opened or a button that was pressed went dim, the
    // arrows are for what is selected, as every other key is.
    const arrows = (e: KeyboardEvent) => {
      if (!e.key.startsWith('Arrow') || !e.isTrusted || e.target !== document.body) return;
      if (playing || !stage.current || stage.current.closest('[inert]')) return;
      if (document.querySelector('dialog:modal, [role="menu"], [role="listbox"]')) return;
      stage.current.focus({ preventScroll: true });
      e.stopImmediatePropagation();
      if (!stage.current.dispatchEvent(new KeyboardEvent('keydown', e))) e.preventDefault();
    };
    window.addEventListener('keydown', arrows, true);
    window.addEventListener('keydown', first, true);
    document.addEventListener('keydown', pass);
    return () => {
      window.removeEventListener('keydown', arrows, true);
      window.removeEventListener('keydown', first, true);
      document.removeEventListener('keydown', pass);
    };
  }, [stage, playing]);
}

/**
 * A panel that lies over the canvas: Escape, or a press on the canvas beside it, closes it. `panel`
 * finds it on the page, and is null while there is none.
 */
export function useOver(panel: string | null, close: () => void, focusCanvas: () => void) {
  const latest = useRef({ close, focusCanvas });
  latest.current = { close, focusCanvas };
  useEffect(() => {
    if (!panel) return;
    const el = () => document.querySelector<HTMLElement>(panel);
    // The keyboard goes with it, unless something in it has it already.
    if (!el()?.contains(document.activeElement)) el()?.focus({ preventScroll: true });
    const leave = (e: KeyboardEvent) => {
      // Not whether it was taken already: a tooltip takes it too, and is nothing to go back from.
      if (e.key !== 'Escape' || e.isComposing) return;
      // What is open over the panel closes first.
      if (document.querySelector('dialog:modal, [role="menu"], [role="dialog"]:not([data-card])'))
        return;
      // A comment's card has the key while the keyboard is in it.
      if (e.target instanceof Element && e.target.closest('[data-card]')) return;
      // A field gives up what is typed in it first, and stops the key when it does.
      const field =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable ||
          e.target.matches('textarea, input:not([type="checkbox"], [type="range"])'));
      if (field && e.eventPhase === Event.CAPTURING_PHASE) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current.close();
      latest.current.focusCanvas();
    };
    const beside = (e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      // A comment's card can stand beside the list of them.
      if (!at?.closest('.dz-middle') || at.closest('[data-card]') || el()?.contains(at)) return;
      // A field in it saves what was typed as it loses the keyboard, which it must while it is there.
      const typed = document.activeElement;
      if (typed instanceof HTMLElement && el()?.contains(typed)) typed.blur();
      latest.current.close();
    };
    addEventListener('keydown', leave, true);
    addEventListener('keydown', leave);
    addEventListener('pointerdown', beside, true);
    return () => {
      removeEventListener('keydown', leave, true);
      removeEventListener('keydown', leave);
      removeEventListener('pointerdown', beside, true);
    };
  }, [panel]);
}

/** Move the keyboard to the next part of the page, or the one before. */
export function nextRegion(by: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLElement>('[data-region]')];
  const at = all.findIndex((r) => r.contains(document.activeElement));
  const region =
    all[(at < 0 ? (by > 0 ? 0 : -1) : at + by + all.length) % all.length] ?? all.at(at);
  // The part picked in it, or the first thing it offers; an empty one takes the keyboard itself.
  const inside =
    region?.querySelector<HTMLElement>('[data-on]:is([data-label], [data-reference])') ??
    region?.querySelector<HTMLElement>('[data-label]') ??
    region?.querySelector<HTMLElement>(
      '[role="treeitem"][tabindex="0"], [data-label], a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled)',
    );
  (inside ?? region)?.focus();
}
