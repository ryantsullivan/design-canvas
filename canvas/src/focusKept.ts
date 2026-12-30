// What a person uses in a panel can go away by it: a list that became a link, a button that did its work.
// The browser then gives the keyboard to nothing. Here it goes on from the place where that was, or on the
// canvas when nothing around it is left: then the panel is about something else, and the next key is not
// meant for its first field.
import { useEffect, useRef, type RefObject } from 'react';

const TAKES = 'button, input, select, textarea, a[href], [tabindex]';
/** What opens over the page from something in the panel. */
const OPENED = '[role="menu"], [role="dialog"], [role="listbox"]';
/** Something that closes gives the keyboard back a moment later. */
const SOON = 30;

const first = (within: Element): HTMLElement | undefined =>
  [...within.querySelectorAll<HTMLElement>(TAKES)].find(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0,
  );

export function useFocusKept(panel: RefObject<HTMLElement | null>, toCanvas: () => void) {
  const leave = useRef(toCanvas);
  leave.current = toCanvas;
  useEffect(() => {
    const all = panel.current;
    if (!all) return;
    /** What had the keyboard last in the panel, and all that it was in. */
    let had: Element[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const came = ({ target }: FocusEvent) => {
      if (!(target instanceof Element)) return;
      if (all.contains(target)) {
        had = [];
        for (let el: Element | null = target; el && el !== all; el = el.parentElement) had.push(el);
      } else if (!target.closest(OPENED)) had = [];
    };
    // A press on nothing, or a call that takes the keyboard away, is the person leaving it. What is taken
    // out of the page is not there any more by the time this looks, and a button that is at work is off.
    const went = ({ target, relatedTarget }: FocusEvent) => {
      if (relatedTarget || !had[0] || target !== had[0]) return;
      const [left] = had;
      setTimeout(() => {
        const there = left.isConnected && !left.matches(':disabled');
        if (had[0] === left && there && document.activeElement === document.body) had = [];
      });
    };
    const look = () => {
      if (!had[0] || had[0].isConnected) return;
      const at = document.activeElement;
      if (at?.closest(OPENED)) return void (timer = setTimeout(look, SOON));
      if (at && at !== document.body) return;
      const left = had.filter((el) => el.isConnected);
      had = [];
      for (const el of left) {
        const next = first(el);
        if (next) return next.focus({ preventScroll: false });
      }
      leave.current();
    };
    const watch = new MutationObserver(() => {
      if (!had[0] || had[0].isConnected) return;
      clearTimeout(timer);
      timer = setTimeout(look, SOON);
    });
    watch.observe(all, { childList: true, subtree: true });
    document.addEventListener('focusin', came);
    all.addEventListener('focusout', went);
    return () => {
      clearTimeout(timer);
      watch.disconnect();
      document.removeEventListener('focusin', came);
      all.removeEventListener('focusout', went);
    };
  }, [panel]);
}
