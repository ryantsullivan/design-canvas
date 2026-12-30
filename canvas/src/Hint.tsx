// The tooltip of everything that carries `data-hint`. There is one for the whole page, so a list of a hundred
// things needs no more than one thing does, and it looks as the design system's own.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Kbd } from '@canvas/design';

/** As long as the tooltips of the bars wait, and how soon after one the next comes at once. */
const WAIT = 500;
const SOON = 200;
/** How long the pointer has to go from a thing to its tooltip. */
const GRACE = 100;
/** The room between the two, and to the edge of the window. */
const GAP = 6;
const EDGE = 8;
const ID = 'dz-hint';

interface Shown {
  on: HTMLElement;
  text: string;
  keys?: string;
}

const hinted = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>('[data-hint]') : null;

/** What to say of it. Nothing when it only repeats words that can be read in full. */
function saidOf(on: HTMLElement): Shown | null {
  const { hint: text, hintKeys: keys } = on.dataset;
  if (!text) return null;
  // Cut at the end of the line, or after a number of lines. Letters can stand out of a line by a pixel or two.
  const whole =
    on.clientWidth === 0 ||
    (on.scrollWidth <= on.clientWidth && on.scrollHeight <= on.clientHeight + 4);
  const words = on instanceof HTMLInputElement ? on.value : on.textContent;
  return whole && words === text ? null : { on, text, keys };
}

export function Hint() {
  const [shown, setShown] = useState<Shown | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    /** What the pointer or the keyboard is on, and whether its tooltip shows. */
    let now: HTMLElement | null = null;
    let shows = false;
    let went = -Infinity;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const show = (on: HTMLElement) => {
      const said = on.isConnected ? saidOf(on) : null;
      now = on;
      shows = !!said;
      setShown(said);
    };
    const hide = () => {
      clearTimeout(wait);
      if (shows) went = performance.now();
      now = null;
      shows = false;
      setShown(null);
    };
    const over = (e: PointerEvent) => {
      // A finger has nothing to rest with.
      if (e.pointerType === 'touch') return;
      const on = hinted(e.target);
      // On its way to the tooltip, or back before that was gone.
      if (box.current?.contains(e.target as Node) || (on && on === now && shows))
        return clearTimeout(wait);
      if (on && on === now) return;
      if (!on) {
        clearTimeout(wait);
        if (shows) wait = setTimeout(hide, GRACE);
        else now = null;
        return;
      }
      const soon = shows || performance.now() - went < SOON;
      hide();
      now = on;
      if (soon) show(on);
      else wait = setTimeout(() => show(on), WAIT);
    };
    const focus = (e: FocusEvent) => {
      const on = hinted(e.target);
      // Only what has the focus itself, reached with the keyboard.
      if (!on || on !== e.target || !on.matches(':focus-visible')) return;
      hide();
      show(on);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    const out = (e: PointerEvent) => !e.relatedTarget && hide();
    const done = new AbortController();
    // Before anything that is pressed keeps the press to itself.
    const how = { capture: true, passive: true, signal: done.signal };
    document.addEventListener('pointerover', over, how);
    document.addEventListener('pointerout', out, how);
    document.addEventListener('focusin', focus, how);
    for (const type of ['pointerdown', 'dragstart', 'focusout', 'scroll', 'wheel'])
      document.addEventListener(type, hide, how);
    window.addEventListener('keydown', key, how);
    return () => {
      clearTimeout(wait);
      done.abort();
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !shown) return;
    const { on } = shown;
    // Above everything, a dialog too.
    if (!el.matches(':popover-open')) el.showPopover();
    const a = on.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const under = a.bottom + GAP;
    const top = under + h + EDGE <= innerHeight ? under : Math.max(EDGE, a.top - GAP - h);
    const middle = a.left + a.width / 2 - w / 2;
    el.style.left = `${Math.max(EDGE, Math.min(middle, innerWidth - w - EDGE))}px`;
    el.style.top = `${top}px`;
    const before = on.getAttribute('aria-describedby');
    on.setAttribute('aria-describedby', before ? `${before} ${ID}` : ID);
    return () => {
      if (before) on.setAttribute('aria-describedby', before);
      else on.removeAttribute('aria-describedby');
    };
  }, [shown]);

  if (!shown) return null;
  return (
    <div ref={box} id={ID} role="tooltip" popover="manual" className="dc-tooltip dz-hint">
      {shown.text}
      {shown.keys && <Kbd keys={shown.keys} />}
    </div>
  );
}
