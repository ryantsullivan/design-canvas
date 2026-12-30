// A toolbar that is pressed gives the keys back: what is pressed on next acts on the selection.
import {
  useCallback,
  useEffect,
  useRef,
  type FocusEvent,
  type PointerEvent,
  type MouseEvent,
} from 'react';

const TYPED = 'input, textarea, select, [contenteditable]';
/** What opens over the page from a button, and gives the button the keyboard once it closes. */
const OPENED = '[role="menu"], [role="dialog"], [role="listbox"]';

/** Give a key that was pressed on nothing to what has the keyboard now. */
function passOn(e: KeyboardEvent) {
  const at = document.activeElement;
  if (!at || at === document.body) return;
  e.stopImmediatePropagation();
  if (!at.dispatchEvent(new KeyboardEvent(e.type, e))) e.preventDefault();
}

/** For the element around a toolbar. Whoever goes to it with Tab stays on it. */
export function useHandBack(focusCanvas: () => void) {
  const pressed = useRef(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // One that was passed on below.
      if (!e.isTrusted) return;
      if (pressed.current && e.target === document.body) {
        // What was opened is gone and the button has yet to get the keyboard, which is the canvas's by now.
        focusCanvas();
        return passOn(e);
      }
      if (!(e.target instanceof Element && e.target.closest(OPENED))) pressed.current = false;
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [focusCanvas]);
  // React also tells of what happens in a menu of the toolbar, which is drawn elsewhere.
  const own = (e: { currentTarget: Element; target: EventTarget }) =>
    e.target instanceof Element && e.currentTarget.contains(e.target) && !e.target.closest(TYPED);
  return {
    onPointerDown: (e: PointerEvent) => {
      if (!own(e)) return;
      pressed.current = true;
      // Before the button does its work, which may give the keyboard to something else.
      focusCanvas();
    },
    onMouseDown: (e: MouseEvent) => {
      if (own(e)) e.preventDefault();
    },
    onFocus: (e: FocusEvent) => {
      if (pressed.current && own(e)) focusCanvas();
    },
  };
}

/**
 * For a dialog that opens with a key and has no button to go back to: once it closes, the keyboard is where
 * it was, or on the canvas.
 */
export function useKeysBack() {
  const from = useRef<Element | null>(null);
  /** From when it opens until the keyboard is back. */
  const away = useRef(false);
  const goBack = useCallback(() => {
    away.current = false;
    // The dialog is gone by now, so whatever has the keyboard was opened after it.
    const now = document.activeElement;
    if (now && now !== document.body) return;
    const at = from.current;
    const there = at instanceof HTMLElement && at.isConnected && at !== document.body;
    const to = there ? at : document.getElementById('dz-stage');
    to?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    // `back` comes a moment after the dialog is gone, and a key can be pressed in between.
    const key = (e: KeyboardEvent) => {
      if (!away.current || !e.isTrusted || e.target !== document.body) return;
      if (document.querySelector(OPENED)) return;
      goBack();
      passOn(e);
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [goBack]);
  return {
    /** To call as it opens, before anything in it takes the keyboard. */
    leave: () => {
      from.current = document.activeElement;
      away.current = true;
    },
    /** To call as it closes when the keyboard goes elsewhere. */
    done: () => (away.current = false),
    back: (e: Event) => {
      e.preventDefault();
      goBack();
    },
  };
}
