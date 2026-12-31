// The comments on a canvas: a pin where each thread is, the card of the one that is open, and the list
// of them all. It draws what `Talk` holds and knows nothing of designs, so boards can use it too.
import { typesIn } from './commands';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  ASK_CLAUDE,
  Avatar,
  Button,
  CommentHeader,
  CommentItem,
  CommentList,
  CommentText,
  Composer,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  ThreadCard,
  ThreadQuote,
} from '@canvas/design';
import { common } from './beside';
import { byKeys, Choice, ContextMenu, type Opened } from './ContextMenu';
import { around, meets, type Box, type Point } from './geometry';
import {
  Check,
  Maximize,
  MessageSquare,
  MoreHorizontal,
  PencilLine,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from './icons';
import type { Asked } from './studio';
import type { Found, Talk, TalkState } from './talk';
import {
  ago,
  calledIn,
  sameName,
  goesToClaude,
  mentionsClaude,
  waitsOnClaude,
  type Anchor,
  type Comment,
  type Thread,
  MARKED,
  plainWords,
} from './threads';
import { toScreen, type Size, type View } from './view';

export const useTalk = (talk: Talk): TalkState =>
  useSyncExternalStore(talk.subscribe, talk.getState);

/** How wide a card and the list are, and the room around them. */
const [CARD, LIST, GAP] = [320, 288, 8];
/** Pins nearer to each other than this stand side by side, so that each has room for a press. */
const NEAR = 28;

const placed = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** The threads with a pin: those that are open, and the one being read. */
const pinnedIn = ({ met, threads, open }: TalkState) =>
  met ? threads.filter((t) => t.status === 'open' || t.id === open) : [];

const PIN = 30;

/** What a pin takes up. */
const pinBox = ({ x, y }: Point): Box => ({ x, y: y - PIN, w: PIN, h: PIN });

/** The place of a pin, or the nearest one that covers no artboard's name and none of `others`. */
function offNames(p: Point, names: Box[], others: Box[]): Point {
  const covered = (q: Point) => [...names, ...others].filter((b) => meets(b, pinBox(q)));
  const [first] = names.filter((b) => meets(b, pinBox(p)));
  if (!first) return p;
  const { x, y, w, h } = first;
  const far = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y);
  const ways = [
    { x: x - PIN, y: p.y },
    { x: x + w, y: p.y },
    { x: p.x, y },
    { x: p.x, y: y + h + PIN },
  ];
  return ways.filter((q) => covered(q).length === 0).sort((a, b) => far(a) - far(b))[0] ?? p;
}

/**
 * Says where each pin goes on the screen: on its own artboard and no other one, off the names, and beside the
 * ones already there.
 */
function pinner(view: View, names: Box[] = []) {
  const taken: { x: number; y: number }[] = [];
  return (f: Found): { x: number; y: number } | null => {
    if (!f.at) return null;
    const at = toScreen(view, { ...f.at, w: 0, h: 0 });
    const others = f.ground?.others.map((b) => toScreen(view, b)) ?? [];
    const strays = (q: Point) => others.some((b) => meets(b, pinBox(q)));
    const usual = { x: at.x + (f.corner ? 4 : 0), y: at.y - (f.corner ? 4 : 0) };
    if (f.ground && strays(usual)) {
      const own = toScreen(view, f.ground.own);
      usual.x = Math.max(own.x, Math.min(usual.x, own.x + own.w - PIN));
      // The other one can be above it as well.
      if (strays(usual)) usual.y = Math.max(usual.y, own.y + PIN);
    }
    const first = offNames(usual, names, others);
    /** The nearest free place that way, which passes names and never goes back, so there is an end to it. */
    const beside = (way: 'right' | 'left' | 'down'): Point => {
      const p = { ...first };
      while (taken.some((t) => Math.abs(t.x - p.x) < NEAR && Math.abs(t.y - p.y) < NEAR)) {
        if (way === 'down') p.y += 28;
        else p.x += way === 'right' ? 28 : -28;
        for (const b of names) {
          if (!meets(b, pinBox(p))) continue;
          if (way === 'down') p.y = b.y + b.h + PIN;
          else p.x = way === 'right' ? b.x + b.w : b.x - PIN;
        }
      }
      return p;
    };
    const far = (q: Point) => Math.hypot(q.x - first.x, q.y - first.y);
    const right = beside('right');
    const [other] = [beside('left'), beside('down')]
      .filter((q) => !strays(q))
      .sort((a, b) => far(a) - far(b));
    const p = strays(right) ? (other ?? right) : right;
    taken.push(p);
    return p;
  };
}

/** What the pins take up of the screen. */
export function pinsOf(
  state: TalkState,
  find: CommentsProps['find'],
  view: View,
  names?: Box[],
): Box[] {
  const pinned = pinner(view, names);
  const { draft, kept } = state;
  return [
    ...pinnedIn(state).map((t) => find(t.anchor)),
    ...(draft ? [draft, ...kept] : kept).map((k) => find(k.anchor, k.turn)),
  ].flatMap((f) => {
    const at = pinned(f);
    return at ? [pinBox(at)] : [];
  });
}

export interface CommentsProps {
  talk: Talk;
  /** Where the canvas says an anchor is. */
  find: (anchor: Anchor, turn?: number) => Found;
  view: View;
  room: Size;
  /** Whether nothing can be changed now. */
  disabled: boolean;
  /** How to say where a comment goes. */
  aim?: string;
  /** What else lies over the canvas, on the screen, which an open thread stays off where it can. */
  others?: Box[];
  /** The names on the canvas, on the screen, which pins stay off. */
  names?: Box[];
}

export function Comments({
  talk,
  find,
  view,
  room,
  disabled,
  aim = 'Press where the comment goes.',
  others = [],
  names,
}: CommentsProps) {
  const state = useTalk(talk);
  const { draft, open, listed } = state;
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<Opened<string> | null>(null);

  // Escape keeps words without a field, which would have asked by itself.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (talk.loses) e.preventDefault();
    };
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [talk]);

  const shown = pinnedIn(state);
  // A copy for review has no panels, so the list lies over it.
  const floats = listed && !!talk.copy;
  // With nothing in it, it is no part of the page to go to.
  const nothing =
    shown.length === 0 && state.kept.length === 0 && !draft && !floats && !state.aiming;
  if (room.w === 0 || nothing) return null;
  const found = new Map(shown.map((t) => [t.id, find(t.anchor)]));
  const drafted = draft && find(draft.anchor, draft.turn);
  const pinned = pinner(view, names);
  const pins = shown.flatMap((thread) => {
    const at = pinned(found.get(thread.id)!);
    return at ? [{ thread, at }] : [];
  });
  const draftAt = drafted && pinned(drafted);
  const kept = state.kept.flatMap(({ n, anchor, turn, words }) => {
    const place = find(anchor, turn);
    const at = pinned(place);
    return at ? [{ n, at, words, name: place.name }] : [];
  });

  const openMenu = (e: MouseEvent<HTMLElement>, id: string) => {
    const at = menuAt(talk, e, id);
    if (at) setMenu(at);
  };

  const thread = talk.thread(open);
  const at = drafted ? draftAt : pins.find((p) => p.thread.id === open)?.at;
  const about = drafted ?? (thread && found.get(thread.id));
  const lit = [about, over ? found.get(over) : undefined].flatMap((f) => f?.boxes ?? []);
  const fits = room.w >= LIST + CARD + 3 * GAP;
  const wide = room.w - (floats && fits ? LIST + GAP : 0);

  /** Close the card, and leave the keyboard on the pin it belongs to. */
  const closeCard = () => {
    talk.escape();
    if (thread) document.querySelector<HTMLElement>(`[data-thread="${thread.id}"]`)?.focus();
  };
  return (
    <div className="dz-comments" role="region" aria-label="Comments" data-region>
      {lit.map((b, i) => (
        <div
          key={i}
          className="dz-commented"
          aria-hidden="true"
          style={placed(toScreen(view, b))}
        />
      ))}
      {pins.map(({ thread: t, at }) => {
        const last = t.comments.at(-1)!;
        const first = t.comments[0]!;
        return (
          <button
            key={t.id}
            type="button"
            className="dz-pin"
            data-thread={t.id}
            data-kind={last.author.kind}
            data-unread={state.unread.includes(t.id) || undefined}
            data-active={t.id === open || undefined}
            aria-expanded={t.id === open}
            aria-label={`${describe(t, state.unread.includes(t.id), state.me)} On ${found.get(t.id)!.name}.`}
            style={{ left: at.x, top: at.y }}
            onClick={() => (t.id === open ? talk.close() : talk.show(t.id))}
            onContextMenu={(e) => openMenu(e, t.id)}
            onPointerEnter={() => setOver(t.id)}
            onPointerLeave={() => setOver(null)}
            onFocus={(e) => {
              setOver(t.id);
              const out = at.x < 0 || at.y < 0 || at.x > room.w - 30 || at.y > room.h;
              if (out && e.currentTarget.matches(':focus-visible')) talk.reveal(t.id);
            }}
            onBlur={() => setOver(null)}
            onKeyDown={(e) => {
              // With its card closed, these are for what is picked on the canvas.
              if (t.id === open || !/^(Escape|Arrow)/.test(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              if (talk.leavePin(e.key))
                document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', e.nativeEvent));
            }}
          >
            <Avatar
              name={calledIn((last.author.kind === 'claude' ? last : first).author, state.me)}
              kind={last.author.kind}
            />
          </button>
        );
      })}
      {kept.map(({ n, at, words, name }) => (
        <button
          key={`kept ${n}`}
          type="button"
          className="dz-pin"
          data-kept
          aria-label={`Your comment on ${name} is not sent. Go on with it.`}
          data-hint={`Not sent: ${words.length > 60 ? `${words.slice(0, 60).trimEnd()}…` : words}`}
          style={{ left: at.x, top: at.y }}
          onClick={() => talk.resume(n)}
        >
          <MessageSquare size={14} aria-hidden="true" />
        </button>
      ))}
      {draftAt && (
        <span
          className="dz-pin"
          data-draft
          aria-hidden="true"
          style={{ left: draftAt.x, top: draftAt.y }}
        >
          <MessageSquare size={14} />
        </span>
      )}
      {(draft ?? thread) && about && (
        <Card
          // A new card for each thread, so nothing typed in one ends up in another.
          key={draft ? `draft ${draft.n}` : thread!.id}
          at={at ?? null}
          // Something as large as an artboard is not kept free: the card stays by its pin.
          clear={about.whole ? null : around(about.boxes.map((b) => toScreen(view, b)))}
          room={{ w: wide, h: room.h }}
          view={view}
          others={others}
          onLies={talk.lay}
          onContextMenu={(e) => thread && !draft && openMenu(e, thread.id)}
          label={draft ? `New comment on ${about.name}` : `Comments on ${about.name}`}
          onClose={closeCard}
        >
          {draft ? (
            <NewThread
              talk={talk}
              state={state}
              about={about}
              quote={draft.anchor.quote}
              onClose={closeCard}
            />
          ) : (
            <OpenThread
              talk={talk}
              state={state}
              thread={thread!}
              about={about}
              disabled={disabled}
              onClose={closeCard}
            />
          )}
        </Card>
      )}
      {floats && (
        <ThreadList
          talk={talk}
          state={state}
          find={find}
          fits={fits}
          disabled={disabled}
          openMenu={openMenu}
        />
      )}
      <ThreadMenu
        talk={talk}
        at={menu}
        disabled={disabled}
        onClose={() => setMenu(null)}
        // The thread and the list have no room beside each other in a narrow window.
        onOpen={() => floats && !fits && talk.list(false)}
      />
      {state.aiming && (
        <div className="dz-aiming" aria-hidden="true">
          {aim} Escape stops.
        </div>
      )}
    </div>
  );
}

/** Where the menu of a thread opens, from its pin, its card or its row in the list. */
function menuAt(talk: Talk, e: MouseEvent<HTMLElement>, id: string): Opened<string> | null {
  // A copy, a field and words that are picked have the browser's own menu.
  if (talk.copy || (e.target as Element).closest('input, textarea')) return null;
  if (e.currentTarget.matches('.dz-thread') && String(getSelection())) return null;
  e.preventDefault();
  e.stopPropagation();
  e.currentTarget.focus({ preventScroll: true });
  const r = e.currentTarget.getBoundingClientRect();
  const [x, y] = byKeys(e) ? [r.left + 16, r.top + 16] : [e.clientX, e.clientY];
  return { x, y, to: { x: 0, y: 0 }, on: 'comment', id };
}

function ThreadMenu({
  talk,
  at,
  disabled,
  onClose,
  onOpen,
}: {
  talk: Talk;
  at: Opened<string> | null;
  disabled: boolean;
  onClose: () => void;
  /** The thread's card is about to open. */
  onOpen: () => void;
}) {
  const chosen = talk.thread(at?.id ?? null);
  return (
    <ContextMenu
      at={chosen ? at : null}
      label="Comment"
      commands={[]}
      onClose={onClose}
      focusCanvas={() => document.getElementById('dz-stage')?.focus({ preventScroll: true })}
    >
      {chosen && <ForThread talk={talk} thread={chosen} disabled={disabled} onOpen={onOpen} />}
    </ContextMenu>
  );
}

/** The list of comments in the place of the panel on the right. */
export function CommentsPanel({
  talk,
  find,
  over,
  disabled,
}: Pick<CommentsProps, 'talk' | 'find' | 'disabled'> & {
  /** Whether it lies over the canvas, so that a thread has no room beside it. */
  over: boolean;
}) {
  const state = useTalk(talk);
  const [menu, setMenu] = useState<Opened<string> | null>(null);
  return (
    <>
      <ThreadList
        panel
        talk={talk}
        state={state}
        find={find}
        fits={!over}
        disabled={disabled}
        openMenu={(e, id) => {
          const at = menuAt(talk, e, id);
          if (at) setMenu(at);
        }}
      />
      <ThreadMenu
        talk={talk}
        at={menu}
        disabled={disabled}
        onClose={() => setMenu(null)}
        onOpen={() => over && talk.list(false)}
      />
    </>
  );
}

/** What can be done with a thread. */
function ForThread({
  talk,
  thread: { id, status },
  disabled,
  onOpen,
}: {
  talk: Talk;
  thread: Thread;
  disabled: boolean;
  /** The thread's card is about to open. */
  onOpen: () => void;
}) {
  const resolved = status !== 'open';
  const opens = (then: (id: string) => void) => () => {
    onOpen();
    then(id);
  };
  return (
    <>
      <Choice Icon={MessageSquare} disabled={disabled} run={opens(talk.answer)}>
        Reply
      </Choice>
      <Choice Icon={Maximize} run={opens(talk.goTo)}>
        Go to it
      </Choice>
      <Choice
        Icon={resolved ? RotateCcw : Check}
        disabled={disabled}
        run={() => talk.resolve(id, resolved ? 'open' : 'resolved')}
      >
        {resolved ? 'Reopen' : 'Resolve'}
      </Choice>
      <MenuSeparator />
      <Choice Icon={Trash2} disabled={disabled} run={opens(talk.doubt)}>
        Delete the thread
      </Choice>
    </>
  );
}

/** A thread in one sentence, for its pin. */
function describe(t: Thread, unread: boolean, me: string): string {
  const [first] = t.comments;
  const more = t.comments.length - 1;
  // The pin shows the AI's sign when that wrote last.
  const byAi = t.comments.at(-1)!.author.kind === 'claude';
  const replies =
    more === 0
      ? ''
      : more === 1
        ? `, 1 reply${byAi ? ' by the AI' : ''}`
        : `, ${more} replies${byAi ? ', the last by the AI' : ''}`;
  return `${unread ? 'New answer. ' : ''}Comment from ${calledIn(first!.author, me)}: ${plainWords(first!.body).trim().replace(/\.$/, '')}${replies}.`;
}

/**
 * The top left corner of a card of `size` for the pin `at`: beside it, and off what it is about and all
 * `others` where there is room for that.
 */
export function besideAll(
  at: Point | null,
  { w, h }: Size,
  clear: Box | null,
  room: Size,
  others: Box[],
): { left: number; top: number } {
  const within = (n: number, size: number, all: number) =>
    Math.max(GAP, Math.min(all - size - GAP, n));
  if (!at) return { left: within(room.w, w, room.w), top: GAP };
  const y = at.y - 32;
  // From the best to the last resort.
  const ways: Point[] = [
    { x: at.x + 36, y },
    ...(clear
      ? [
          { x: at.x - w, y: clear.y + clear.h + GAP },
          { x: at.x - w, y: clear.y - h - GAP },
          { x: clear.x + clear.w + GAP, y: clear.y },
          { x: clear.x - w - GAP, y: clear.y },
        ]
      : []),
    { x: at.x - w - GAP, y },
  ];
  const off = clear ? [clear, ...others] : others;
  for (const b of off)
    for (const x of [at.x + 36, at.x - w, b.x + b.w + GAP, b.x - w - GAP])
      for (const down of [y, b.y - h - GAP, b.y + b.h + GAP]) ways.push({ x, y: down });
  const all = ways.map((p) => {
    // A little out of the window is put right. More than that is another place.
    const box = { x: within(p.x, w, room.w), y: within(p.y, h, room.h), w, h };
    const covers =
      [pinBox(at), ...others].reduce((sum, b) => sum + common(box, b), 0) * 3 +
      (clear ? common(box, clear) : 0);
    return { box, covers };
  });
  const free = all.filter((one) => one.covers === 0);
  const far = ({ x, y: top }: Box) => Math.hypot(x - at.x, top - y);
  // The first ways are the usual ones. Of the others, the nearest.
  const usual = clear ? 6 : 2;
  const best =
    all.slice(0, usual).find((one) => one.covers === 0) ??
    free.sort((a, b) => far(a.box) - far(b.box))[0] ??
    all.reduce((a, b) => (b.covers < a.covers ? b : a));
  return { left: best.box.x, top: best.box.y };
}

/** The box a thread is read and written in, beside its pin. The keyboard's Escape closes it. */
function Card({
  at,
  clear,
  room,
  view,
  others,
  label,
  onClose,
  onContextMenu,
  onLies,
  children,
}: {
  /** Where its pin is on the screen, or null when it has none; then it goes in the corner. */
  at: { x: number; y: number } | null;
  /** What it is about, on the screen, which it leaves in view where it can. */
  clear: Box | null;
  room: Size;
  view: View;
  others: Box[];
  /** Called with where it lies, and with nothing once it is gone. */
  onLies: (box: Box | null) => void;
  label: string;
  onClose: () => void;
  onContextMenu: (e: MouseEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  const [measured, setHeight] = useState<number | null>(null);
  const height = measured ?? 160;
  const box = useRef<HTMLDivElement>(null);
  const measure = useCallback((el: HTMLDivElement | null) => {
    box.current = el;
    if (!el) return;
    const watch = new ResizeObserver(() => setHeight(el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    // A new comment has its field; an open thread takes the keyboard itself.
    if (typesIn(document.activeElement)) return;
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
  }, []);
  const width = Math.min(CARD, room.w - 2 * GAP);
  // What Claude or anybody else does meanwhile does not move the field that somebody types in.
  const [typing, setTyping] = useState(false);
  const [held, setHeld] = useState({ key: '', left: 0, top: 0 });
  const key = [view.x, view.y, view.zoom, room.w, room.h].join();
  const free = besideAll(at, { w: width, h: height }, clear, room, others);
  // Once it is sent or emptied, nobody types here any more.
  const written = () =>
    [...(box.current?.querySelectorAll('textarea') ?? [])].some((field) => field.value);
  useEffect(() => {
    if (typing && !written()) setTyping(false);
  }, [typing, children]);
  // Where the card is as typing begins is where it stays.
  if (!typing && held.key) setHeld({ key: '', left: 0, top: 0 });
  const stays = typing && held.key === key;
  if (typing && measured !== null && !stays) setHeld({ key, ...free });
  const left = stays ? held.left : free.left;
  const top = stays ? Math.max(GAP, Math.min(room.h - height - GAP, held.top)) : free.top;
  useLayoutEffect(() => onLies({ x: left, y: top, w: width, h: height }));
  useLayoutEffect(() => () => onLies(null), [onLies]);
  return (
    <div
      ref={measure}
      className="dz-thread"
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      data-card
      data-scrolls
      style={{
        left,
        top,
        width,
        maxHeight: room.h - 2 * GAP,
      }}
      onContextMenu={onContextMenu}
      onInput={(e) => typesIn(e.target) && setTyping(written())}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      {children}
    </div>
  );
}

/** Whether what is written goes to Claude, at the foot of the field it is written in. */
function Write({
  talk,
  state,
  always,
  words,
  onEscape,
  children,
}: {
  talk: Talk;
  state: TalkState;
  /** What the words are kept under until they are sent. */
  words: string;
  /** Claude takes part in the thread already, so everything said in it goes there. */
  always: boolean;
  /** What Escape does where it keeps the words, unlike Cancel. */
  onEscape?: () => void;
  /** The field, which stays open while the keyboard is anywhere in here, with the choice at its foot. */
  children: (inside: boolean, choice: ReactNode) => ReactNode;
}) {
  const [inside, setInside] = useState(false);
  // Naming Claude sends it there whatever the box says, and the field says so.
  const [named, setNamed] = useState(() => mentionsClaude(talk.typed.get(words) ?? ''));
  const choice =
    talk.copy || (named && !always) ? null : always ? (
      <span className="dz-to-claude">Goes to the AI</span>
    ) : (
      // A press on it leaves the keyboard in the field.
      <label className="dz-to-claude" onMouseDown={(e) => e.preventDefault()}>
        <span className="dc-check">
          <input
            type="checkbox"
            checked={state.toClaude}
            onChange={(e) => talk.setToClaude(e.target.checked)}
          />
        </span>
        Send to the AI
      </label>
    );
  return (
    <div
      className="dz-write"
      onInput={(e) => {
        if (!(e.target instanceof HTMLTextAreaElement)) return;
        talk.typed.set(words, e.target.value);
        setNamed(mentionsClaude(e.target.value));
      }}
      onKeyDownCapture={(e) => {
        if (e.key !== 'Escape' || !onEscape || e.nativeEvent.isComposing) return;
        if (!(e.target instanceof HTMLTextAreaElement)) return;
        e.preventDefault();
        e.stopPropagation();
        onEscape();
      }}
      onFocus={() => setInside(true)}
      onBlur={(e) => setInside(e.currentTarget.contains(e.relatedTarget))}
    >
      {children(inside, choice)}
    </div>
  );
}

function NewThread({
  talk,
  state,
  about,
  quote,
  onClose,
}: {
  talk: Talk;
  state: TalkState;
  about: Found;
  quote?: string;
  onClose: () => void;
}) {
  return (
    <ThreadCard active claude={state.toClaude}>
      <header className="dz-thread-head">
        {state.toClaude && !talk.copy && (
          <Sparkles size={14} aria-hidden="true" className="dz-ask" />
        )}
        <span className="dz-thread-name">{about.name}</span>
      </header>
      {quote && <ThreadQuote>{quote}</ThreadQuote>}
      {state.draft?.sending !== undefined ? (
        <CommentText aria-busy="true">{state.draft.sending}</CommentText>
      ) : (
        <Write talk={talk} state={state} always={false} words="draft" onEscape={onClose}>
          {(_, choice) => (
            <Composer
              choice={choice}
              autoFocus
              label="Comment"
              stored
              placeholder={
                talk.copy
                  ? 'Say what you think'
                  : state.toClaude
                    ? ASK_CLAUDE.placeholder
                    : 'Leave a note for people'
              }
              submitLabel={state.toClaude ? ASK_CLAUDE.submit : 'Comment'}
              key={state.again}
              initial={talk.typed.get('draft')}
              toClaude={state.toClaude}
              mentionsClaude={talk.copy ? undefined : mentionsClaude}
              onSubmit={(body) => void talk.post(body)}
              onCancel={talk.dismiss}
            />
          )}
        </Write>
      )}
    </ThreadCard>
  );
}

/** How long a request can go without a sign of Claude before the card says why, in milliseconds. */
const PATIENCE = 45_000;
/** How often the card asks where a request stands, and how long new words take to reach the engine. */
const [ASK, ARRIVES] = [2000, 5000];

/** Where a request stands, in the words that every canvas has for it, and what the person can do. */
export function QuestionStatus({
  talk,
  thread,
  asked,
}: {
  talk: Talk;
  thread: string;
  asked: Comment;
}) {
  const [state, setState] = useState<Asked>('waiting');
  const [start] = useState(Date.now);
  const [now, setNow] = useState(start);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const look = async () => {
      // While the canvas is away it says so itself, and what was last known stays.
      const is = await talk.standing(thread).catch(() => null);
      if (closed) return;
      if (is) setState(is);
      setNow(Date.now());
      timer = setTimeout(() => void look(), ASK);
    };
    void look();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [talk, thread]);
  if (state === 'seen') return 'The AI has seen this.';
  if (state === 'away' && now - start > ARRIVES)
    return 'The AI is not listening now. Your question is kept until it is. Send Claude Code any message, and it reads this first.';
  if (now - Date.parse(asked.createdAt) > PATIENCE && talk.unheard(asked))
    return 'Waiting for the AI. It may be busy with something else. If nothing happens, send Claude Code any message, and it reads this first.';
  return 'Waiting for the AI.';
}

function OpenThread({
  talk,
  state,
  thread,
  about,
  disabled,
  onClose,
}: {
  talk: Talk;
  state: TalkState;
  thread: Thread;
  about: Found;
  disabled: boolean;
  onClose: () => void;
}) {
  const { id, comments, anchor } = thread;
  const [editing, setEditing] = useState<string | null>(null);
  const always = !talk.copy && goesToClaude(thread);
  const resolved = thread.status !== 'open';
  // Times are read again now and then, so "just now" does not stay.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  // The newest words are in view, also when they come in.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [comments.length]);
  /** What had the keyboard goes away, so the card takes it. */
  const home = () => end.current?.closest<HTMLElement>('.dz-thread')?.focus();
  const keep = () => {
    talk.doubt(null);
    home();
  };
  const finish = () => {
    home();
    setEditing(null);
  };
  const mine = (c: Comment) =>
    !c.via && c.author.kind === 'person' && sameName(c.author.name, state.me);

  const asked = talk.copy ? undefined : waitsOnClaude(thread);

  return (
    <ThreadCard
      active
      claude={always}
      status={resolved ? 'resolved' : 'open'}
      detached={about.gone}
    >
      <header className="dz-thread-head">
        <span className="dz-thread-name">{about.name}</span>
        {!talk.copy && (
          <IconButton
            size="sm"
            label={resolved ? 'Reopen' : 'Resolve'}
            disabled={disabled}
            onClick={() => talk.resolve(id, resolved ? 'open' : 'resolved')}
          >
            {resolved ? (
              <RotateCcw size={15} aria-hidden="true" />
            ) : (
              <Check size={15} aria-hidden="true" />
            )}
          </IconButton>
        )}
        <Menu
          align="end"
          label="Thread"
          trigger={
            <button type="button" className="dc-icon-button dc-icon-button-sm" aria-label="More">
              <MoreHorizontal size={15} aria-hidden="true" />
            </button>
          }
        >
          <MenuItem
            icon={<Trash2 size={15} aria-hidden="true" />}
            disabled={disabled}
            onSelect={() => talk.doubt(id)}
          >
            Delete the thread
          </MenuItem>
        </Menu>
        <IconButton size="sm" label="Close" onClick={talk.dismiss}>
          <X size={15} aria-hidden="true" />
        </IconButton>
      </header>
      {state.removing === id && (
        <Doubt
          label="Delete the thread"
          asks="Delete this thread and everything said in it?"
          onKeep={keep}
          onDelete={() => talk.remove(id)}
        />
      )}
      {anchor.quote && <ThreadQuote>{anchor.quote}</ThreadQuote>}
      {about.gone && <p className="dz-thread-gone">What this was on is gone.</p>}
      <CommentList>
        {comments.map((c) => (
          <CommentItem key={c.id} kind={c.author.kind}>
            <CommentHeader
              name={calledIn(c.author, state.me)}
              kind={c.author.kind}
              dateTime={c.createdAt}
              time={`${ago(c.createdAt, Math.max(now, Date.now()))}${c.via ? ', from a copy' : ''}`}
              actions={
                mine(c) &&
                editing !== c.id && (
                  <>
                    <IconButton
                      size="sm"
                      label="Edit the comment"
                      disabled={disabled}
                      onClick={() => {
                        talk.typed.delete('edit');
                        setEditing(c.id);
                      }}
                    >
                      <PencilLine size={14} aria-hidden="true" />
                    </IconButton>
                    {comments.length > 1 && (
                      <IconButton
                        size="sm"
                        label="Delete the comment"
                        disabled={disabled}
                        onClick={() => talk.doubt(id, c.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </IconButton>
                    )}
                  </>
                )
              }
            />
            {editing === c.id ? (
              <div onInput={(e) => talk.typed.set('edit', (e.target as HTMLTextAreaElement).value)}>
                <Composer
                  key={state.again}
                  autoFocus
                  label="Edit the comment"
                  placeholder=""
                  submitLabel="Save"
                  initial={talk.typed.get('edit') ?? c.body}
                  toClaude
                  onSubmit={(body) => {
                    if (talk.reword(id, c.id, body)) finish();
                  }}
                  onCancel={() => {
                    talk.typed.delete('edit');
                    finish();
                  }}
                />
              </div>
            ) : (
              <CommentText>
                <Body text={c.body} />
              </CommentText>
            )}
            {comments.length > 1 && state.removing === `${id}/${c.id}` && (
              <Doubt
                label="Delete the comment"
                asks="Delete this comment? It cannot be undone."
                onKeep={keep}
                onDelete={() => {
                  home();
                  talk.takeBack(id, c);
                }}
              />
            )}
          </CommentItem>
        ))}
      </CommentList>
      <p className="dz-thread-waits" role="status">
        {asked && (
          <QuestionStatus key={`${asked.id} ${asked.body}`} talk={talk} thread={id} asked={asked} />
        )}
      </p>
      {/* The keyboard is here from the start, so one Escape closes the card. */}
      <Write talk={talk} state={state} always={always} words={id} onEscape={onClose}>
        {(inside, choice) => (
          <Composer
            choice={choice}
            key={state.again}
            autoFocus={state.back === id}
            initial={talk.typed.get(id)}
            compact={!inside}
            label="Reply"
            stored
            placeholder={resolved ? 'Reply to open it again' : 'Reply'}
            submitLabel={always || state.toClaude ? ASK_CLAUDE.submit : 'Reply'}
            toClaude={always || state.toClaude}
            mentionsClaude={talk.copy ? undefined : mentionsClaude}
            onSubmit={(body) => void talk.reply(id, body)}
            onCancel={() => {
              talk.forget(id);
              home();
            }}
          />
        )}
      </Write>
      <div ref={end} />
    </ThreadCard>
  );
}

/** Asks before what cannot be undone. */
function Doubt({
  label,
  asks,
  onKeep,
  onDelete,
}: {
  label: string;
  asks: string;
  onKeep: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="dz-thread-ask"
      role="alertdialog"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onKeep();
      }}
    >
      <p>{asks}</p>
      <Button size="sm" variant="ghost" autoFocus onClick={onKeep}>
        Keep it
      </Button>
      <Button size="sm" variant="danger" onClick={onDelete}>
        Delete
      </Button>
    </div>
  );
}

/** A comment's words: paragraphs, with `code` and **strong** words as Claude writes them. */
function Body({ text }: { text: string }) {
  return text.split(/\n{2,}/).map((paragraph, i) => (
    <p key={i}>
      {paragraph.split(MARKED).map((part, j) => {
        if (j % 2 === 0) return part;
        return part.startsWith('`') ? (
          <code key={j}>{part.slice(1, -1)}</code>
        ) : (
          <strong key={j}>{part.slice(2, -2)}</strong>
        );
      })}
    </p>
  ));
}

/** Every thread, also the ones with no place on the canvas any more. */
function ThreadList({
  panel,
  talk,
  state,
  find,
  fits,
  disabled,
  openMenu,
}: {
  /** Whether it is a panel beside the canvas. */
  panel?: boolean;
  talk: Talk;
  state: TalkState;
  find: (anchor: Anchor) => Found;
  /** Whether a thread has room beside the list. */
  fits: boolean;
  disabled: boolean;
  openMenu: (e: MouseEvent<HTMLElement>, id: string) => void;
}) {
  const [resolved, setResolved] = useState(false);
  const shown = state.threads.filter((t) => (t.status !== 'open') === resolved);
  return (
    <aside
      className={panel ? 'dz-properties dz-threads' : 'dz-threads'}
      aria-label="All comments"
      tabIndex={-1}
      data-region={panel || undefined}
      data-scrolls
      style={panel ? undefined : { width: LIST }}
    >
      <header className="dz-kit-head">
        <h2>Comments</h2>
        <IconButton
          size="sm"
          label="Comment"
          shortcut="C"
          disabled={disabled}
          pressed={state.aiming}
          onClick={() => talk.aim()}
        >
          <MessageSquare size={15} aria-hidden="true" />
        </IconButton>
        <IconButton size="sm" label="Close the list" onClick={() => talk.list(false)}>
          <X size={15} aria-hidden="true" />
        </IconButton>
      </header>
      {!talk.copy && (
        <div className="dc-mode-switch" role="group" aria-label="Which comments show">
          {[false, true].map((which) => (
            <button
              key={String(which)}
              type="button"
              className="dc-mode-item"
              data-state={resolved === which ? 'on' : 'off'}
              aria-pressed={resolved === which}
              onClick={() => setResolved(which)}
            >
              {which ? 'Resolved' : 'Open'}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 && (
        <p className="dz-quiet">
          {resolved
            ? 'Nothing is resolved yet.'
            : 'No open comments. Press C, then press what a comment is about.'}
        </p>
      )}
      <ul>
        {shown.map((t) => {
          const first = t.comments[0]!;
          const last = t.comments.at(-1)!;
          const about = find(t.anchor);
          return (
            <li key={t.id}>
              <button
                type="button"
                className="dz-thread-item"
                aria-current={t.id === state.open || undefined}
                data-unread={state.unread.includes(t.id) || undefined}
                onClick={() => {
                  // Its card and the list have no room beside each other in a narrow window.
                  if (!fits) talk.list(false);
                  talk.goTo(t.id);
                }}
                onContextMenu={(e) => openMenu(e, t.id)}
              >
                <Avatar name={calledIn(first.author, state.me)} kind={first.author.kind} />
                <span className="dz-thread-what">
                  <span className="dz-thread-words">{plainWords(first.body)}</span>
                  <span className="dz-thread-where">
                    {about.gone ? 'What it was on is gone' : about.name}
                  </span>
                  <span className="dz-thread-where">
                    {t.comments.length > 1 &&
                      `${calledIn(last.author, state.me)} ${last.author.name === first.author.name && last.author.kind === first.author.kind ? 'wrote again' : 'answered'} `}
                    {ago(last.createdAt, Date.now())}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
