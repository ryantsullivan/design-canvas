// Where the bar over what is selected lies, for what makes way for it, such as Claude's name.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Box as Edges } from '@canvas/design';
import { sameBox, type Box } from './geometry';

type Tell = (box: Box | null) => void;

/** The place that such a bar told last, and what tells it. */
export function useBarPlace(): [Box | null, Tell] {
  const [bar, setBar] = useState<Box | null>(null);
  const place = useCallback<Tell>((box) => setBar((was) => (sameBox(was, box) ? was : box)), []);
  return [bar, place];
}

/** What a bar holds on to itself with, to tell where it lies each time that it is drawn. */
export function useTellsPlace(onPlace: Tell) {
  const shown = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = shown.current;
    if (!el || el.style.visibility === 'hidden') return onPlace(null);
    onPlace({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
  });
  useLayoutEffect(() => () => onPlace(null), [onPlace]);
  return shown;
}

/** A box of the canvas on the screen, for what opens from `bar`, which stands over it. */
export function onScreen(bar: HTMLElement | null, { x, y, w, h }: Box): Edges | null {
  const from = bar?.offsetParent?.getBoundingClientRect();
  if (!from) return null;
  const [left, top] = [from.left + x, from.top + y];
  return { left, top, right: left + w, bottom: top + h };
}
