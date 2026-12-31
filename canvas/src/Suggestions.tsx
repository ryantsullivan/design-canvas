// What a suggestion looks like: its artboard as suggested, outlines around what changes, and a card
// under it to compare, accept and reject. `SuggestionBar` and `ReviewAll` know nothing of designs, so
// boards can use them too.
import {
  useCallback,
  useContext,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { Button, IconButton, REVIEW_KEYS, ReviewBar } from '@canvas/design';
import { ArtboardFrame } from './ArtboardFrame';
import type { Artboard, Suggestion } from './design';
import type { Talk } from './talk';
import { menuAt, theirs } from './ContextMenu';
import { askedBy, type Anchor } from './threads';
import { namesOf } from './labels';
import { pinsOf, useTalk } from './Comments';
import { PICTURES, type Editor, type State } from './editor';
import { findBarIn } from './Find';
import type { Box, Point } from './geometry';
import { besidePanel, Lying } from './Side';
import { Check, Pencil, Sparkles, X } from './icons';
import type { Shows } from './review';
import type { OneChange } from './studio';
import { DOCK, isShort, LABEL, toCanvas, toScreen, type Size } from './view';

type Props = { editor: Editor; state: State };

/** The artboard as suggested, over the one there is. It stays ready while the other one shows. */
export function SuggestedArtboard({
  editor,
  state,
  suggestion: s,
}: Props & { suggestion: Suggestion }) {
  const { review } = editor;
  const preview = state.previews[s.id];
  const on = review.on(s.artboard)?.id === s.id && review.shows(s) === 'after';
  if (!s.after) return on ? <div className="dz-going" /> : null;
  const { width, height } = preview?.result?.board ?? s.after.board;
  return (
    <div
      className="dz-suggested-artboard"
      data-suggestion={s.id}
      data-on={(on && (preview?.loaded || review.adds(s))) || undefined}
    >
      <ArtboardFrame
        key={state.kitTurn}
        host={review}
        id={s.id}
        name={`${review.nameOf(s)}, as suggested`}
        width={width}
        height={height}
      />
    </div>
  );
}

const place = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** Whose suggestion it is: the AI's says so, since a color alone tells some people nothing. */
export const by = (s: { author: { kind: string } }): 'claude' | 'person' =>
  s.author.kind === 'claude' ? 'claude' : 'person';

export function By({ author, className }: { author: 'claude' | 'person'; className?: string }) {
  const look = { className, 'data-author': author, 'aria-hidden': true };
  return author === 'claude' ? (
    <b {...look} data-ai>
      AI
    </b>
  ) : (
    <Pencil size={12} {...look} />
  );
}

/** Outlines around what suggestions change, in screen pixels. */
export function SuggestedMarks({ editor, state }: Props) {
  const { review } = editor;
  return state.design.suggestions.flatMap((s) => {
    const box = review.boxOf(s);
    if (!box || (!review.adds(s) && review.on(s.artboard) !== s)) return [];
    if (review.adds(s) || (!s.after && review.shows(s) === 'after'))
      return (
        <div
          key={s.id}
          className="dz-change"
          data-author={by(s)}
          data-change={s.after ? 'added' : 'removed'}
          style={place(toScreen(state.view, box))}
        />
      );
    return review.marks(s).map((mark, i) => {
      const b = mark.box ? { ...mark.box, x: mark.box.x + box.x, y: mark.box.y + box.y } : box;
      return (
        <div
          key={`${s.id} ${i}`}
          className="dz-change"
          data-author={by(s)}
          data-change={mark.change}
          style={place(toScreen(state.view, b))}
        />
      );
    });
  });
}

/** Asking Claude once more for a suggestion that does not fit any longer. */
export interface Again {
  /** Whether that was done, and Claude has not answered. */
  asked: boolean;
  ask: () => void;
}

/** The same for a suggestion of Claude's, wherever `anchor` is. */
export function again(talk: Talk, s: { author: { kind: string } }, reason: string, anchor: Anchor) {
  if (s.author.kind !== 'claude') return undefined;
  const body = `This was changed since you suggested “${reason}” Look at it as it is now, and suggest it again.`;
  return { asked: talk.waits(anchor, body), ask: () => void talk.ask(anchor, body) };
}

export interface SuggestionBarProps {
  /** What it is about, for the names of the buttons. */
  name: string;
  /** Whether the card says what it is about, since that is hardly in view. */
  named?: boolean;
  author: string;
  claude: boolean;
  reason: string;
  /** What it does, in a few words. */
  says: string;
  /** Why it cannot be accepted, or null when it can. */
  blocked: string | null;
  /** What accepting it leaves out, or null when that is nothing. */
  leaves?: string | null;
  /** Whether what is there now shows only while the person works on it. */
  aside?: boolean;
  /** Ask Claude for it again, for what is there now. */
  again?: Again;
  /** Which version shows, or null when there is only one to show. */
  shows: Shows | null;
  /** Whether it is the one the person is at, which has the keys. */
  active: boolean;
  disabled: boolean;
  onShow: (shows: Shows) => void;
  onAccept: () => void;
  onReject: () => void;
  /** Why each of its changes is made, when it holds several that can be settled one by one. */
  changes?: string[];
  /** Which of them still fit as a whole, when not all of them do. */
  fits?: boolean[];
  /** What each comes to by itself. */
  parts?: Pick<OneChange, 'accept' | 'left_out'>[];
  onSettle?: (change: number, accept: boolean) => void;
  /** The change the person points at, or null when that is over. */
  onPoint?: (change: number | null) => void;
}

/** The changes in a suggestion, each with its own reason and its own two buttons. */
function OneByOne({
  changes,
  parts = [],
  name,
  disabled,
  onSettle,
  onPoint,
}: Pick<SuggestionBarProps, 'name' | 'disabled' | 'parts' | 'onSettle' | 'onPoint'> & {
  changes: string[];
}) {
  return (
    <ol className="dz-suggestion-changes" aria-label={`Changes to ${name}`}>
      {changes.map((reason, i) => (
        <li
          key={`${i} ${reason}`}
          onPointerEnter={() => onPoint?.(i)}
          onPointerLeave={() => onPoint?.(null)}
          onFocus={() => onPoint?.(i)}
          onBlur={() => onPoint?.(null)}
        >
          <span>
            {reason}
            {parts[i]?.left_out && (
              <small>{parts[i].accept ? 'Left out' : 'Partly left out'}</small>
            )}
          </span>
          <IconButton
            size="sm"
            label="Accept this change"
            aria-label={`Accept the change: ${reason}`}
            className="dc-suggestion-accept"
            disabled={disabled || !!(parts[i]?.left_out && parts[i].accept)}
            onClick={() => onSettle?.(i, true)}
          >
            <Check size={16} aria-hidden="true" />
          </IconButton>
          <IconButton
            size="sm"
            label="Reject this change"
            aria-label={`Reject the change: ${reason}`}
            className="dc-suggestion-reject"
            disabled={disabled}
            onClick={() => onSettle?.(i, false)}
          >
            <X size={16} aria-hidden="true" />
          </IconButton>
        </li>
      ))}
    </ol>
  );
}

/** One suggestion: who and why, before and after, accept and reject. */
export function SuggestionBar(p: SuggestionBarProps) {
  const hint = (keys: string) => (p.active ? { shortcut: keys } : {});
  const several = !!p.changes && p.changes.length > 1;
  const all = several ? ` all ${p.changes!.length}` : '';
  const fit = p.fits?.filter(Boolean).length ?? 0;
  const some = several && fit > 0 && fit < p.changes!.length;
  const accepts = some ? ` ${fit} of ${p.changes!.length}` : all;
  return (
    <article
      className="dz-suggestion"
      data-author={p.claude ? 'claude' : 'person'}
      data-active={p.active || undefined}
      aria-label={`${p.author === 'You' ? 'Your suggestion' : `Suggestion from ${p.author}`} for ${p.name}`}
    >
      <p className="dz-suggestion-reason">
        <span className="dc-suggestion-dot" aria-hidden="true" />
        <span>
          {/* What the person asked for themselves needs no name. */}
          {p.author !== 'You' && <b>{p.author}</b>}{' '}
          {several ? `suggests ${p.changes!.length} changes` : p.reason}
          {p.named && <small>On {p.name}</small>}
        </span>
      </p>
      {several && (
        <OneByOne
          changes={p.changes!}
          parts={p.parts}
          name={p.name}
          disabled={p.disabled || !!p.blocked}
          onSettle={p.onSettle}
          onPoint={p.onPoint}
        />
      )}
      {(p.blocked || p.leaves) && (
        <div className="dz-suggestion-blocked">
          <p>{p.blocked ? `This cannot be accepted. ${p.blocked}` : p.leaves}</p>
          {p.again && (
            <Button
              size="sm"
              variant="ghost"
              disabled={p.disabled || p.again.asked}
              onClick={p.again.ask}
            >
              <Sparkles size={14} aria-hidden="true" className="dz-ask" />
              {p.again.asked ? 'Waiting for the AI' : 'Ask AI again'}
            </Button>
          )}
        </div>
      )}
      {p.aside && <p className="dz-suggestion-aside">Shows Before while you edit.</p>}
      <div className="dz-suggestion-foot">
        {p.shows && (
          <div className="dc-mode-switch" role="group" aria-label={`Show ${p.name}`}>
            {(['before', 'after'] as const).map((shows) => (
              <button
                key={shows}
                type="button"
                className="dc-mode-item"
                data-state={p.shows === shows ? 'on' : 'off'}
                aria-pressed={p.shows === shows}
                onClick={() => p.onShow(shows)}
              >
                {shows === 'before' ? 'Before' : 'After'}
              </button>
            ))}
          </div>
        )}
        <span className="dz-suggestion-says" data-all={several || undefined}>
          {some ? `${accepts.trim()} fit` : several ? `All ${p.changes!.length}` : p.says}
        </span>
        <span className="dz-suggestion-answers">
          <IconButton
            size="sm"
            label={`Accept${accepts}`}
            aria-label={`Accept${accepts || ' the suggestion'} for ${p.name}`}
            className="dc-suggestion-accept"
            disabled={p.disabled || !!p.blocked}
            onClick={p.onAccept}
            {...hint(REVIEW_KEYS.accept)}
          >
            <Check size={16} aria-hidden="true" />
            <span>{`Accept${accepts}`}</span>
          </IconButton>
          <IconButton
            size="sm"
            label={`Reject${all}`}
            aria-label={`Reject${all || ' the suggestion'} for ${p.name}`}
            className="dc-suggestion-reject"
            disabled={p.disabled}
            onClick={p.onReject}
            {...hint(REVIEW_KEYS.reject)}
          >
            <X size={16} aria-hidden="true" />
            <span>{`Reject${all}`}</span>
          </IconButton>
        </span>
      </div>
    </article>
  );
}

/** Every open suggestion at once: how many, the way from one to the next, and settling them all. */
export function ReviewAll({
  count,
  changes = count,
  fits = changes,
  disabled,
  blocked,
  onGo,
  onAccept,
  onReject,
}: {
  count: number;
  /** How many changes they hold together, which is what the buttons settle. */
  changes?: number;
  /** How many of those can be accepted. */
  fits?: number;
  disabled: boolean;
  /** Whether none of them can be accepted. */
  blocked: boolean;
  onGo: (by: 1 | -1) => void;
  onAccept: () => void;
  onReject: () => void;
}) {
  return (
    <ReviewBar
      count={`${count === 1 ? '1 suggestion' : `${count} suggestions`}${changes === count ? '' : `, ${changes} changes`}`}
      onPrevious={() => onGo(-1)}
      onNext={() => onGo(1)}
      previousShortcut={REVIEW_KEYS.previous}
      nextShortcut={REVIEW_KEYS.next}
    >
      <Button size="sm" variant="primary" disabled={disabled || blocked} onClick={onAccept}>
        {changes === 1
          ? 'Accept'
          : fits < changes
            ? `Accept ${fits} of ${changes}`
            : `Accept all ${changes}`}
      </Button>
      <Button size="sm" variant="ghost" disabled={disabled} onClick={onReject}>
        {changes === 1 ? 'Reject' : `Reject all ${changes}`}
      </Button>
    </ReviewBar>
  );
}

/** Narrower than this on the screen, an artboard has a small mark in place of a card. */
const NARROW = 200;
const [LEAST, MOST] = [288, 440];
/** Kept clear at the bottom of the window for the dock, and for the review bar over it. */
const FOOT = { alone: DOCK + 8, bar: 116 };

/** How much the line takes up there that says what a press does, which has two rows where it does not fit in one. */
export const lineIn = (room: number, wide = 380): number => (room < wide + 16 ? 64 : 44);

/** How far apart the places on an artboard are that are looked at for a card. */
const STEP = 24;

/** How high a card is as long as it is not measured. */
const HEIGHT = 80;

/** What a card should keep off, and how much each point that it covers counts. */
type Kept = { box: Box; counts: number };
const COUNTS = { own: 1, other: 3, seen: 7, wanted: 8, pin: 9, bar: 90 };

const covered = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where the card of a suggestion goes, or null while its artboard is out of view: under the artboard, or
 * beside, over or inside it where it covers less of what is to be seen.
 */
export function cardAt(
  at: Box,
  room: Size,
  /** Kept clear at the bottom. */
  below: number,
  height = HEIGHT,
  keep: Kept[] = [],
): (Box & { covers: number }) | null {
  const foot = room.h - below;
  const out = at.x > room.w || at.y > foot || at.x + at.w < 0 || at.y + at.h < 0;
  if (out) return null;
  const w = Math.min(room.w - 16, MOST, Math.max(LEAST, at.w));
  const x = Math.max(8, Math.min(room.w - w - 8, at.x + at.w / 2 - w / 2));
  // Under the artboard, or inside it when its end is out of view.
  const usual = { x, y: Math.min(at.y + at.h + 8, foot - height), w, h: height };
  const wanted = keep.filter((k) => k.counts === COUNTS.wanted).map((k) => k.box);
  const first = Math.min(...(wanted.length > 0 ? wanted : [at]).map((b) => b.y));
  const beside = Math.max(8, Math.min(first, foot - height));
  const [from, to] = [Math.max(0, at.y), Math.min(foot, at.y + at.h)];
  const ways = [
    { ...usual, x: at.x + at.w + 8, y: beside },
    { ...usual, x: at.x - w - 8, y: beside },
    { ...usual, y: at.y - LABEL - height - 8 },
    { ...usual, y: at.y + at.h - height - 8 },
    { ...usual, y: at.y + 8 },
    { ...usual, y: first - height - 8 },
    // Anywhere else on what is in view of it, where nothing is.
    ...Array.from({ length: Math.max(0, Math.floor((to - from - height) / STEP)) }, (_, i) =>
      [x, at.x + 8, at.x + at.w - w - 8].map((x) => ({ ...usual, x, y: from + (i + 1) * STEP })),
    ).flat(),
  ].filter((b) => b.x >= 8 && b.y >= 8 && b.x + b.w <= room.w - 8 && b.y + b.h <= foot);
  // What is wanted is often only a word or two, and so is what was just found. Any part of that counts for more
  // than all else it could cover.
  const weighs = (k: Kept) =>
    k.counts === COUNTS.wanted ? COUNTS.bar : k.counts === COUNTS.bar ? 2 * COUNTS.bar : 0;
  const lost = (b: Box, k: Kept) =>
    weighs(k) * w * height * (covered(b, k.box) / Math.max(1, k.box.w * k.box.h));
  const over = (b: Box, kept: Kept[]) =>
    kept.reduce((sum, k) => sum + k.counts * covered(b, k.box) + lost(b, k), 0);
  const seen = keep.filter((k) => k.counts === COUNTS.seen);
  const rest = keep.filter((k) => k.counts !== COUNTS.seen);
  const all = [usual, ...ways].map((b) => ({ ...b, covers: over(b, rest), hides: over(b, seen) }));
  // The first of the best, so it only leaves its usual place for a better one.
  return all.reduce((best, b) => (b.covers + b.hides < best.covers + best.hides - 1 ? b : best));
}

/** Where all the parts that a suggestion changes are, on the screen. Pointing at one of them moves no card. */
function changed({ review }: Editor, { view }: State, s: Suggestion, on: Box): Box[] {
  return review
    .marks(s, true)
    .flatMap(({ box }) =>
      box ? [toScreen(view, { ...box, x: box.x + on.x, y: box.y + on.y })] : [],
    );
}

/** Where the words and the pictures of an artboard are, on the screen, without those of `but`. */
export function shownOn(
  editor: Editor,
  { layouts, view }: State,
  artboard: string,
  on: Box,
  but: ReadonlySet<string> = new Set(),
): Box[] {
  const nodes = layouts[artboard]?.nodes ?? [];
  const holders = new Set(nodes.map((n) => n.parent));
  /** What a component of the kit shows by itself is not in the artboard's code, so nothing in it is known. */
  const whole = (key: string) =>
    !holders.has(key) && /^[A-Z]/.test(editor.element(artboard, key)?.name ?? '');
  return nodes.flatMap((n) => {
    const part = n.seen ?? n.box;
    const shows = n.words || PICTURES.has(n.tag) || whole(n.key);
    if (!shows || but.has(n.key) || part.w <= 0 || part.h <= 0) return [];
    return [toScreen(view, { ...part, x: part.x + on.x, y: part.y + on.y })];
  });
}

/** On which side a panel lies over the canvas, if one does. */
type Lies = ComponentProps<typeof Lying>['value'];

/** Whether only the buttons of the review bar fit on one line. How many suggestions there are is on them too. */
export const isTight = (room: Size, lying: Lies): boolean => besidePanel(room.w, lying).w < 480;

/** About what the review bar takes up of the screen. */
export function reviewBarIn(room: Size, lying: Lies): Box {
  const free = besidePanel(room.w, lying);
  const w = Math.min(isTight(room, lying) ? 320 : 480, free.w - 16);
  const h = 44;
  return { x: free.x + (free.w - w) / 2, y: room.h - FOOT.bar, w, h };
}

const MARK = 24;

/** A suggestion on the screen: its artboard, and its card, or the mark in place of one. */
interface Placed {
  s: Suggestion;
  at: Box;
  card: Box | null;
  mark: Point;
  /** Whether enough of the artboard is in view to see what the card is about. */
  seen: boolean;
}

/** Whether the half of something is in view, or else a good part of the window shows it. */
const inSight = (at: Box, room: Size): boolean => {
  const part = covered(at, { x: 0, y: 0, ...room });
  return part >= (at.w * at.h) / 2 || part >= (room.w * room.h) / 3;
};

/**
 * The suggestion whose card shows in any case. A short window has room for one card and nothing beside it, so
 * there it is also the only one there is, and none while the person is at something on an artboard.
 */
function subjectOf({ review }: Editor, { window, selection, design }: State) {
  if (!isShort(window)) return review.active;
  if (selection.keys.length > 0) return undefined;
  const [only, ...more] = design.suggestions;
  return review.active ?? (more.length === 0 ? only : undefined);
}

/**
 * Where everything about the suggestions goes. The one the person is at has its card, and so has every other
 * one whose card covers nothing. The others have a mark, which leads to the card.
 */
function placed(editor: Editor, state: State, lying: Lies): Placed[] {
  // All of it goes beside a panel that lies over the canvas, as if that were the end of the window.
  const { x, w } = besidePanel(state.window.w, lying, LEAST + 16);
  const { view, window } = state;
  const beside = { ...state, view: { ...view, x: view.x - x }, window: { ...window, w } };
  const all = (low: boolean) =>
    placedAs(editor, beside, true, low) ?? placedAs(editor, beside, false, low)!;
  // The bars make way only for a card that is there.
  const lowest = isShort(window) && subjectOf(editor, state) ? all(true) : [];
  const both = isLow(editor, state, lowest) ? lowest : all(false);
  const back = <T extends Point>(b: T): T => ({ ...b, x: b.x + x });
  return both.map((p) => ({
    ...p,
    at: back(p.at),
    card: p.card && back(p.card),
    mark: back(p.mark),
  }));
}
/**
 * The same. `alone` is for the only suggestion, whose card says all, or null where that does not fit it. `low` is
 * without the bars at the bottom.
 */
function placedAs(editor: Editor, state: State, alone: boolean, low: boolean): Placed[] | null {
  const { design, view, window: room, selection, cardHeights: heights } = state;
  const { review } = editor;
  const artboards = design.artboards.map((a) => {
    const b = toScreen(view, editor.shownBox(a));
    // With the row of its name over it.
    return { id: a.id, box: { ...b, y: b.y - LABEL, h: b.h + LABEL } };
  });
  const shown = design.suggestions.flatMap((s) => {
    const box = review.boxOf(s);
    return box && (review.adds(s) || review.on(s.artboard) === s)
      ? [{ s, box, at: toScreen(view, box) }]
      : [];
  });
  const active = subjectOf(editor, state);
  const short = isShort(room);
  // The line of the comment tool is where the review bar was, and the one about links is over the bar.
  const { aiming } = editor.talk.getState();
  const unlinked = !aiming && state.flowView && design.flows.length === 0;
  const line = aiming ? lineIn(room.w) : unlinked ? lineIn(room.w, 620) : 0;
  const foot = (low ? 8 : alone || aiming ? FOOT.alone : FOOT.bar) + line;
  // Its card says all of it then, and there is no review bar.
  if (alone && short && !active) return null;
  if (alone && !(design.suggestions.length === 1 && shown[0] && shown[0].at.w >= NARROW))
    return null;
  const cards: Kept[] =
    alone || low ? [] : [{ box: reviewBarIn(room, null), counts: COUNTS.wanted }];
  // The buttons of a card are not to lie under a comment's pin.
  for (const box of pinsOf(editor.talk.getState(), editor.find, view, namesOf(editor, state)))
    cards.push({ box, counts: COUNTS.pin });
  if (state.finding) cards.push({ box: findBarIn(room, null), counts: COUNTS.bar });
  if (state.finding?.found)
    cards.push({ box: toScreen(view, state.finding.found), counts: COUNTS.bar });
  const out = new Map<string, Placed>();
  // The one the person is at goes first, and the others make way for it.
  for (const { s, box, at } of [...shown].sort(
    (a, b) => Number(b.s === active) - Number(a.s === active),
  )) {
    const picked = selection.artboards[0] === s.artboard ? selection.keys : [];
    const inIt = picked.flatMap((key) => {
      const node = editor.node(s.artboard, key);
      return node
        ? [toScreen(view, { ...node.box, x: node.box.x + box.x, y: node.box.y + box.y })]
        : [];
    });
    const others = artboards.filter((a) => a.id !== s.artboard);
    const card = cardAt(at, room, foot, heights[s.id], [
      ...cards,
      { box: at, counts: COUNTS.own },
      // The name of its own artboard, and all that it shows.
      {
        box: { x: at.x, y: at.y - LABEL, w: Math.min(at.w, 120), h: LABEL },
        counts: COUNTS.seen,
      },
      ...shownOn(editor, state, s.artboard, box).map((b) => ({ box: b, counts: COUNTS.seen })),
      ...others.map((a) => ({ box: a.box, counts: COUNTS.other })),
      ...[...changed(editor, state, s, box), ...inIt].map((b) => ({
        box: b,
        counts: COUNTS.wanted,
      })),
    ]);
    if (!card) continue;
    // Over another artboard it would seem to be about that one.
    const seen = inSight(at, room);
    if (alone && active !== s && (!seen || others.some((a) => covered(card, a.box) > 0)))
      return null;
    // Nor may it hide what the person works on, on a screen with no room beside that. Its mark leads back.
    const hides = inIt.some((b) => {
      const part = covered(b, { x: 0, y: 0, ...room });
      return part > 0 && covered(card, b) > part / 3;
    });
    const shows =
      (active === s && !hides) ||
      (!short && !hides && seen && at.w >= NARROW && (alone || card.covers <= covered(card, at)));
    const under = { x: at.x + at.w / 2, y: at.y + at.h + 6 };
    const spot = { x: under.x - MARK / 2, y: under.y, w: MARK, h: MARK };
    // Always in sight, since it is the way to the card.
    const x = Math.max(8 + MARK / 2, Math.min(room.w - 8 - MARK / 2, under.x));
    // On its own artboard where it would lie on the name of the one below, and above the review bar.
    const lies = others.some((a) => covered(spot, a.box) > 0) ? at.y + at.h - MARK - 6 : under.y;
    // The dock and the review bar are in the middle at the bottom.
    const bar = reviewBarIn(room, null);
    const beside = x + MARK / 2 < bar.x || x - MARK / 2 > bar.x + bar.w;
    const end = beside && !unlinked ? room.h - 8 : bar.y - 6 - (unlinked ? line : 0);
    const mark = { x, y: Math.max(8, Math.min(lies, end - MARK)) };
    if (shows) cards.push({ box: card, counts: COUNTS.wanted });
    out.set(s.id, { s, at, card: shows ? card : null, mark, seen });
  }
  return shown.flatMap(({ s }) => out.get(s.id) ?? []);
}

/** Whether the window is so low that the card of the suggestion the person is at takes the place of all bars. */
const isLow = (editor: Editor, state: State, all: Placed[]) => {
  const subject = subjectOf(editor, state);
  return isShort(state.window) && all.some(({ s, card }) => card && s === subject);
};

/** Whether the card of the only suggestion there is says all of it, so that no review bar is needed. */
const saysAll = ({ design }: State, all: Placed[]) =>
  design.suggestions.length === 1 && !!all[0]?.card && all[0].at.w >= NARROW;

/** Where the cards that show are, on the screen, and the marks in place of some, and the review bar. */
export function cardsOf(editor: Editor, state: State, lying: Lies): { cards: Box[]; rest: Box[] } {
  if (state.design.suggestions.length === 0) return { cards: [], rest: [] };
  const all = placed(editor, state, lying);
  return {
    cards: [
      ...all.flatMap(({ card }) => card ?? []),
      ...(saysAll(state, all) || isLow(editor, state, all)
        ? []
        : [reviewBarIn(state.window, lying)]),
    ],
    rest: all.flatMap(({ card, mark }) =>
      card ? [] : [{ x: mark.x - MARK / 2, y: mark.y, w: MARK, h: MARK }],
    ),
  };
}

/** Where the parts are that the suggestion the person is at changes on an artboard, on the screen. */
export function changedOn(editor: Editor, state: State, a: Artboard): Box[] {
  const s = editor.review.active;
  return s?.artboard === a.id ? changed(editor, state, s, editor.shownBox(a)) : [];
}

/** All of that together, and the bar to find words with. */
export const lyingIn = (editor: Editor, state: State, lying: Lies): Box[] => {
  const { cards, rest } = cardsOf(editor, state, lying);
  return [...cards, ...rest, ...(state.finding ? [findBarIn(state.window, lying)] : [])];
};

/** The cards under the artboards, and the review bar. */
export function Suggestions({ editor, state }: Props) {
  const { review } = editor;
  const { design, view, window: room } = state;
  const lying = useContext(Lying);
  // Its pins are what the cards keep off.
  useTalk(editor.talk);
  const measure = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      const id = el.dataset.for!;
      const watch = new ResizeObserver(() => {
        const { cardHeights } = editor.getState();
        if (cardHeights[id] !== el.offsetHeight)
          editor.set({ cardHeights: { ...cardHeights, [id]: el.offsetHeight } });
      });
      watch.observe(el);
      return () => watch.disconnect();
    },
    [editor],
  );
  const { suggestions } = design;
  if (suggestions.length === 0 || room.w === 0) return null;
  const { active } = review;
  const disabled = !editor.editable;
  /** Settling one takes its buttons away, and the keyboard goes back to the canvas. */
  const settle = (work: () => void) => {
    editor.focusCanvas();
    work();
  };

  const all = placed(editor, state, lying);
  // The card of the only one has all of it already.
  const said = saysAll(state, all);
  const low = isLow(editor, state, all);

  const openMenu = (e: MouseEvent<HTMLElement>, s: Suggestion) => {
    if (theirs(e.target)) return;
    e.preventDefault();
    const at = menuAt(e);
    const r = e.currentTarget.closest('.dz-suggestions')!.getBoundingClientRect();
    review.pick(s);
    const to = toCanvas(view, { x: at.x - r.left, y: at.y - r.top });
    editor.set({ hovered: null, menu: { ...at, to, on: 'suggestion', id: s.artboard } });
  };

  return (
    <div
      className="dz-suggestions"
      data-tight={isTight(room, lying) || undefined}
      data-low={low || undefined}
      role="region"
      aria-label="Suggestions"
      data-region
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        editor.focusCanvas();
      }}
    >
      {suggestions
        .filter((s) => review.adds(s))
        .map((s) => {
          const at = toScreen(view, review.boxOf(s)!);
          return (
            <div key={s.id} className="dz-label" style={{ left: at.x, top: at.y, width: at.w }}>
              <button
                type="button"
                className="dz-label-name"
                dir="auto"
                data-author={by(s)}
                onClick={() => review.pick(s)}
                onContextMenu={(e) => openMenu(e, s)}
              >
                {review.nameOf(s)}
              </button>
            </div>
          );
        })}
      {all.map(({ s, card, mark, seen }) => {
        const name = review.nameOf(s);
        if (!card)
          return (
            <button
              key={s.id}
              type="button"
              className="dz-suggestion-mark"
              data-author={by(s)}
              style={{ left: mark.x, top: mark.y }}
              aria-label={`Go to the suggestion for ${name}${by(s) === 'claude' ? ', by the AI' : ''}`}
              onClick={() => review.goTo(s)}
              onContextMenu={(e) => openMenu(e, s)}
            >
              <By author={by(s)} />
            </button>
          );
        return (
          <div
            key={s.id}
            ref={measure}
            data-for={s.id}
            className="dz-suggestion-at"
            style={{ left: card.x, top: card.y, width: card.w }}
            onFocus={() => active !== s && review.pick(s)}
            onContextMenu={(e) => openMenu(e, s)}
          >
            <SuggestionBar
              name={name}
              named={!seen}
              author={askedBy(s.author, editor.talk.getState().me)}
              claude={s.author.kind === 'claude'}
              reason={s.reason}
              says={review.says(s)}
              blocked={review.blocked(s)}
              leaves={review.leaves(s)}
              aside={review.steppedAside(s)}
              again={again(editor.talk, s, review.lost(s), { artboard: s.artboard })}
              shows={review.adds(s) ? null : review.shows(s)}
              active={active === s}
              disabled={disabled}
              onShow={(shows) => review.show(s, shows)}
              onAccept={() => settle(() => void review.accept([s]))}
              onReject={() => settle(() => review.reject([s]))}
              changes={state.previews[s.id]?.parts.map((part) => part.reason)}
              fits={review.fitting(s)}
              parts={state.previews[s.id]?.parts}
              onSettle={(change, accept) => settle(() => void review.settle(s, change, accept))}
              onPoint={(change) => review.point(s, change)}
            />
          </div>
        );
      })}
      {!said && !low && (
        <ReviewAll
          count={suggestions.length}
          changes={suggestions.reduce(
            (sum, s) => sum + Math.max(1, state.previews[s.id]?.parts.length ?? 1),
            0,
          )}
          disabled={disabled}
          blocked={suggestions.every((s) => review.blocked(s))}
          fits={suggestions.reduce(
            (sum, s) =>
              sum +
              (review.blocked(s)
                ? 0
                : review.fitting(s).filter(Boolean).length ||
                  Math.max(1, state.previews[s.id]?.parts.length ?? 1)),
            0,
          )}
          onGo={review.go}
          onAccept={() => settle(() => void review.accept(suggestions))}
          onReject={() => settle(() => review.reject(suggestions))}
        />
      )}
    </div>
  );
}
