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
    if (top === own.top) return;
    // Or at the foot, when it covers less of the artboards and their names there.
    const things = [
      ...here.parentElement!.querySelectorAll('.dz-artboard, .dz-label, .dz-suggestion-at'),
    ].map((one) => one.getBoundingClientRect());
    const covers = (y: number) =>
      things.reduce((sum, b) => {
        const w = Math.min(b.right, own.right) - Math.max(b.left, own.left);
        const h = Math.min(b.bottom, y + own.height) - Math.max(b.top, y);
        return sum + Math.max(0, w) * Math.max(0, h);
      }, 0);
    const foot = room.bottom - FOOT - own.height;
    const free = !cards.some(
      (c) =>
        c.left < own.right && c.right > own.left && c.top < foot + own.height && c.bottom > foot,
    );
    const under = top < foot;
    if (under && (!free || covers(top) <= covers(foot)))
      here.style.marginTop = `${top - own.top}px`;
    else if (free && foot > own.top) here.style.marginTop = `${foot - own.top}px`;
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
