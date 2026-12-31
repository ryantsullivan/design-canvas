// A line that says what just happened, over the canvas. It leaves on its own.
import { useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { Button, IconButton } from '@canvas/design';
import { X } from 'lucide-react';
import { Sparkles } from './icons';

/** Something to do about a note, which goes with that note only. */
export interface Offer {
  note: string;
  label: string;
  run: () => void;
  /** Claude does it, which has its own mark everywhere. */
  claude?: boolean;
  /** It is about what is picked, and goes once something else is. */
  picked?: boolean;
}

/** What the bars at the bottom of the canvas take. */
const FOOT = 132;
/** How much more a name counts than as much of its artboard. */
const NAMED = 10;

/** How far a note at the foot of the canvas goes so that it covers none of the cards and bars there. */
export function clearAtFoot(own: Rect, room: Rect, cards: Rect[]): { x: number; y: number } {
  const meet = (left: number, top: number) =>
    cards.filter(
      (c) =>
        c.left < left + own.width && c.right > left && c.top < top + own.height && c.bottom > top,
    );
  const inTheWay = meet(own.left, own.top);
  if (inTheWay.length === 0) return { x: 0, y: 0 };
  // As far to a side as there is room on both, since a panel can lie over the rest.
  const slack = Math.min(own.left - room.left, room.right - own.right) - 8;
  const right = Math.max(...inTheWay.map((c) => c.right)) + 8;
  const left = Math.min(...inTheWay.map((c) => c.left)) - 8 - own.width;
  const [side] = [right, left]
    .filter((x) => Math.abs(x - own.left) <= slack && meet(x, own.top).length === 0)
    .sort((a, b) => Math.abs(a - own.left) - Math.abs(b - own.left));
  if (side !== undefined) return { x: side - own.left, y: 0 };
  let top = own.top;
  for (let on = inTheWay; on.length > 0; on = meet(own.left, top))
    top = Math.min(...on.map((c) => c.top)) - 8 - own.height;
  return { x: 0, y: Math.max(top, room.top + 8) - own.top };
}
type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;

export function Notice({
  note,
  offer,
  onClose,
  focusCanvas,
}: {
  note: string | null;
  offer: Offer | null;
  onClose: () => void;
  focusCanvas: () => void;
}) {
  const offered = offer?.note === note ? offer : null;
  // One with something to press stays long enough to get there.
  const stays = offered ? 20000 : 8000;
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(onClose, stays);
    return () => clearTimeout(timer);
    // `onClose` is made anew each time the page is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, offer, stays]);
  const at = useRef<HTMLDivElement>(null);
  // The card of a first draft can come or go under a note.
  const [, look] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const page = at.current?.closest('.dc-shell');
    if (!note || !page) return;
    const watch = new MutationObserver(look);
    watch.observe(page, { childList: true });
    return () => watch.disconnect();
  }, [note]);
  // Under the card of a suggestion that is just there, which it can be about, and under the bar of what is
  // selected.
  useLayoutEffect(() => {
    const here = at.current;
    if (!here || !note) return;
    here.style.marginTop = '';
    here.style.translate = '';
    const own = here.getBoundingClientRect();
    const room = here.parentElement!.getBoundingClientRect();
    const cards = [
      ...here.parentElement!.querySelectorAll<HTMLElement>('.dz-suggestion-at, .dz-floating'),
      ...document.querySelectorAll<HTMLElement>('.dc-first-version'),
    ]
      .filter((card) => card.style.visibility !== 'hidden')
      .map((card) => card.getBoundingClientRect());
    // At the foot it goes beside them, and above them when there is no room for that.
    if (own.top > room.top + room.height / 2) {
      const by = clearAtFoot(own, room, cards);
      if (by.x || by.y) here.style.translate = `${by.x}px ${by.y}px`;
      return;
    }
    let top = own.top;
    for (const c of cards.sort((a, b) => a.top - b.top))
      if (c.left < own.right && c.right > own.left && c.top < top + own.height && c.bottom > top)
        top = c.bottom + 8;
    const boxes = (which: string) =>
      [...here.parentElement!.querySelectorAll(which)].map((one) => one.getBoundingClientRect());
    const names = boxes('.dz-label:not([data-crowded]) .dz-label-name');
    const under = (box: Rect, all: Rect[]) =>
      all.reduce((sum, b) => {
        const w = Math.min(b.right, box.right) - Math.max(b.left, box.left);
        const h = Math.min(b.bottom, box.bottom) - Math.max(b.top, box.top);
        return sum + Math.max(0, w) * Math.max(0, h);
      }, 0);
    if (top === own.top && under(own, names) === 0) return;
    // Or at the foot, or as far to a side as there is room on both, where it covers less of the artboards and
    // their names.
    const things = boxes('.dz-artboard, .dz-suggestion-at');
    const foot = room.bottom - FOOT - own.height;
    const slack = Math.max(0, Math.min(own.left - room.left, room.right - own.right) - 8);
    const spots = [top, foot, own.top].flatMap((y) => [0, -slack, slack].map((x) => ({ x, y })));
    let best = { x: 0, y: top };
    let least = Infinity;
    for (const { x, y } of spots) {
      const left = own.left + x;
      const box = { left, right: left + own.width, top: y, bottom: y + own.height };
      if (y < own.top || y > foot || under({ ...own, ...box }, cards) > 0) continue;
      const cost = under({ ...own, ...box }, things) + NAMED * under({ ...own, ...box }, names);
      if (cost < least) [best, least] = [{ x, y }, cost];
    }
    if (best.y > own.top) here.style.marginTop = `${best.y - own.top}px`;
    if (best.x) here.style.translate = `${best.x}px 0`;
  });
  return (
    <div ref={at} className="dz-notes" role="status">
      {note && (
        <div className="dz-notice">
          <span>{note}</span>
          {offered && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onClose();
                focusCanvas();
                // Last, since it may open something that takes the keyboard.
                offered.run();
              }}
            >
              {offered.claude && <Sparkles size={14} aria-hidden="true" className="dz-ask" />}
              {offered.label}
            </Button>
          )}
          <IconButton label="Dismiss" size="sm" onClick={onClose}>
            <X size={14} aria-hidden="true" />
          </IconButton>
        </div>
      )}
    </div>
  );
}
