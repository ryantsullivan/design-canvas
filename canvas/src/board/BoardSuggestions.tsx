// Claude's suggestions on a board: a small mark at each, the card of the one the person is at, and the
// bar to go through them and settle them all.
import { useCallback, useContext, type MouseEvent } from 'react';
import { menuAt, theirs } from '../ContextMenu';
import { again, By, by, isTight, lineIn, ReviewAll, SuggestionBar } from '../Suggestions';
import { clearOf, meets, type Box } from '../geometry';
import { findBarIn } from '../Find';
import { besidePanel, Lying } from '../Side';
import { askedBy } from '../threads';
import { isShort, toCanvas, toScreen } from '../view';
import type { BoardEditor, State } from './editor';
import { boxOf, holdsWords, type Item } from './items';
import { adds, blocked, says, type ItemSuggestion } from './review';

const WIDTH = 340;
/** Kept clear at the bottom of the window for the review bar and the tools. */
const FOOT = 128;

/** How wide a mark is. */
export const MARK = 24;

/** Where the suggestions in view are on the screen, and the middle of the mark of each. */
export function marksOf(editor: BoardEditor, { suggestions, view, window: room }: State) {
  // Many lines may still have to be found, which the page does not wait for.
  const until = performance.now() + 4;
  return suggestions.flatMap((s) => {
    const box = editor.placeOf(s, until);
    if (!box) return [];
    const at = toScreen(view, box);
    const out = at.x > room.w || at.y > room.h || at.x + at.w < 0 || at.y + at.h < 0;
    // At the corner of an item. On an arrow it is halfway, clear of its head, and over the words there.
    const middle = editor.middleOf(s.item, until);
    const on = middle && toScreen(view, middle);
    const spot = on ? { x: on.x, y: on.w > 0 ? on.y - 10 : on.y } : { x: at.x + at.w, y: at.y };
    return out ? [] : [{ s, at, spot }];
  });
}

/** Where the card of the suggestion that is looked at lies, on the screen: under what it is about, or beside
 * it when its end is out of view. */
export function cardOf(
  editor: BoardEditor,
  state: State,
  lying: 'left' | 'right' | null,
  on: Box | undefined,
): Box | undefined {
  if (!on) return undefined;
  const { window: room, cardHeight: h, finding, view, shown, suggestions } = state;
  // A panel over the board lies on its right.
  const wide = besidePanel(room.w, lying, WIDTH + 16).w;
  // The bars make way for it in so low a window, but not the line that says what a press does.
  const line = editor.talk.getState().aiming ? lineIn(wide) : 0;
  const foot = isShort(room) ? 8 + line : Math.max(FOOT, 72 + line);
  const usual = {
    x: Math.max(8, Math.min(wide - WIDTH - 8, on.x + on.w / 2 - WIDTH / 2)),
    y: Math.max(8, Math.min(on.y + on.h + 12, room.h - foot - h)),
    w: WIDTH,
    h,
  };
  const bar = finding ? findBarIn(room, lying) : undefined;
  // It covers no words where it can, and those of other suggestions least of all.
  const seen = { x: 0, y: 0, ...room };
  const wordsOf = (all: Iterable<Item>) =>
    [...all].flatMap((item) => {
      if (!holdsWords(item) || !item.text) return [];
      const at = toScreen(view, boxOf(item));
      // The one that it is about, and what that is on.
      return meets(at, seen) &&
        !meets(at, { ...on, x: on.x + 1, y: on.y + 1, w: on.w - 2, h: on.h - 2 })
        ? [at]
        : [];
    });
  const clear = (also: Box[]) => clearOf(usual, [on], on, { w: wide, h: room.h - foot }, bar, also);
  const best = clear(wordsOf(shown.values()));
  const others = wordsOf(suggestions.flatMap((s) => shown.get(s.item) ?? s.after ?? []));
  return { ...(others.some((at) => meets(at, best)) ? clear(others) : best), h };
}

/** The card and the bar to find words with, on the screen, which toolbars and Claude's name keep off. */
export function cardsOn(editor: BoardEditor, state: State, lying: 'left' | 'right' | null): Box[] {
  const { reviewed } = editor;
  const on = reviewed && marksOf(editor, state).find(({ s }) => s === reviewed)?.at;
  const card = on && cardOf(editor, state, lying, on);
  return [...(card ? [card] : []), ...(state.finding ? [findBarIn(state.window, lying)] : [])];
}

export function BoardSuggestions({ editor, state }: { editor: BoardEditor; state: State }) {
  const { suggestions, window: room, items } = state;
  const lying = useContext(Lying);
  const measure = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const watch = new ResizeObserver(() => editor.set({ cardHeight: el.offsetHeight }));
      watch.observe(el);
      return () => watch.disconnect();
    },
    [editor],
  );
  if (suggestions.length === 0 || room.w === 0) return null;
  const active = editor.reviewed;
  const disabled = !editor.editable;
  /** Settling one takes its buttons away, and the keyboard goes back to the board. */
  const settle = (work: () => void) => {
    editor.focusCanvas();
    work();
  };
  const placed = marksOf(editor, state);
  const on = placed.find(({ s }) => s === active)?.at;
  const spot = cardOf(editor, state, lying, on);
  const card = spot && { left: spot.x, top: spot.y, width: spot.w };
  const short = isShort(room);
  const openMenu = (e: MouseEvent<HTMLElement>, s: ItemSuggestion) => {
    if (theirs(e.target)) return;
    e.preventDefault();
    const at = menuAt(e);
    const r = e.currentTarget.closest('.dz-suggestions')!.getBoundingClientRect();
    editor.review(s);
    const to = toCanvas(state.view, { x: at.x - r.left, y: at.y - r.top });
    editor.set({ menu: { ...at, to, on: 'suggestion' } });
  };
  return (
    <div
      className="dz-suggestions"
      data-tight={isTight(room, lying) || undefined}
      data-low={(short && !!card) || undefined}
      data-short={short || undefined}
      role="region"
      aria-label="Suggestions"
      data-region
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        editor.review(null);
        editor.focusCanvas();
      }}
    >
      {placed
        .filter(({ s }) => s !== active)
        .map(({ s, spot }) => (
          <button
            key={s.id}
            type="button"
            className="dz-suggestion-mark"
            style={{ left: spot.x, top: spot.y - MARK / 2 }}
            aria-label={`Go to the suggestion for ${editor.whatIs(s)}${by(s) === 'claude' ? ', by the AI' : ''}`}
            onClick={() => {
              // The mark makes way for the card, so the keyboard goes to the board.
              editor.focusCanvas();
              editor.goTo(s);
            }}
            onContextMenu={(e) => openMenu(e, s)}
          >
            <By author={by(s)} />
          </button>
        ))}
      {active && card && (
        <div
          key={active.id}
          ref={measure}
          className="dz-suggestion-at"
          style={card}
          onContextMenu={(e) => openMenu(e, active)}
        >
          <SuggestionBar
            name={editor.whatIs(active)}
            author={askedBy(active.author, editor.talk.getState().me)}
            claude={active.author.kind === 'claude'}
            reason={active.reason}
            says={says(active, editor.kindOf(active))}
            blocked={blocked(active, items, suggestions)}
            again={again(editor.talk, active, active.reason, { elements: [active.item] })}
            shows={adds(active) ? null : editor.shows(active)}
            active
            disabled={disabled}
            onShow={(shows) => editor.show(active, shows)}
            onAccept={() => settle(() => editor.accept([active]))}
            onReject={() => settle(() => editor.reject([active]))}
          />
        </div>
      )}
      {/* A card has its own buttons, and in so low a window there is no room for both. */}
      {!(short && card) && (
        <ReviewAll
          count={suggestions.length}
          disabled={disabled}
          blocked={suggestions.every((s) => blocked(s, items, suggestions))}
          onGo={editor.goToNext}
          onAccept={() => settle(() => editor.accept(suggestions))}
          onReject={() => settle(() => editor.reject(suggestions))}
        />
      )}
    </div>
  );
}
