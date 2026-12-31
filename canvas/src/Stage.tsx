import { flipOf, laysAs } from './insert';
import { useBarPlace } from './barPlace';
import { ClaudeTag } from './ClaudeTag';
import { standOff } from './handles';
import { lineSaid, shownBetween, type Ends, type Straight } from './straight';
import { straightened } from './drawing';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { useEscape } from './shell';
import { BrokenArtboard, BrokenLabel } from './Broken';
import { ArtboardFrame } from './ArtboardFrame';
import { boxOf, variantNumber, type Artboard, type Reference } from './design';
import { MAC } from './commands';
import { byKeys } from './ContextMenu';
import { isLayout, isPiece, PAGE, pressAt, touched } from './pieces';
import type { Places } from './dragged';
import { type Editor, type Lands, type State } from './editor';
import { pinsOf, useTalk } from './Comments';
import {
  elementAt,
  between,
  around as wholeOf,
  contains,
  distances,
  dropIndex,
  dropLine,
  holds,
  meets,
  mirrored,
  resized,
  stretched,
  settleMove,
  settleResize,
  type Axis,
  type Box,
  type Guide,
  type Point,
  type Sides,
} from './geometry';
import { idOf, type LaidOut } from './protocol';
import { NoteBar, Sketches, StickyNote, useDrawing } from './DrawingView';
import { marksOf } from './findings';
import { Findings } from './FindingsView';
import { MarkedBar } from './MarkedBar';
import { FloatingBar } from './FloatingBar';
import { reach } from './connectors';
import { Play } from './icons';
import { VariantNumber } from './Layers';
import { Connectors, Line, NoLinks, Port } from './Links';
import type { DesignMenuOn } from './DesignMenu';
import { Landing } from './Dropping';
import type { Aim } from './incoming';
import { landingFor, landingOn, leaves, SLIP, writtenIn } from './landing';
import { kindOf } from './names';
import { cardOf, References } from './References';
import { PlayHere } from './Play';
import { cardsOf, lyingIn, SuggestedArtboard, SuggestedMarks } from './Suggestions';
import { Lying } from './Side';
import { namesOf } from './labels';
import { pinches } from './pinch';
import { LABEL, revealed, slack, SLACK, toCanvas, toScreen, wheeled } from './view';

/** How near an edge comes to a line before it settles. */
const REACH = 6;
/** How long after a press another one makes it a double click, in milliseconds. */
const DOUBLE = 500;

const HANDLES: { name: string; sides: Sides }[] = [
  { name: 'nw', sides: { left: true, top: true } },
  { name: 'n', sides: { top: true } },
  { name: 'ne', sides: { right: true, top: true } },
  { name: 'e', sides: { right: true } },
  { name: 'se', sides: { right: true, bottom: true } },
  { name: 's', sides: { bottom: true } },
  { name: 'sw', sides: { left: true, bottom: true } },
  { name: 'w', sides: { left: true } },
];

/** What a drag asks of the pointer, and of the keys that are held with it. */
type Pointer = Pick<
  PointerEvent,
  'clientX' | 'clientY' | 'pointerType' | 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey'
> & { nativeEvent?: globalThis.PointerEvent; target?: EventTarget };

interface Press {
  /** Where the pointer went down, in the window. */
  from: Point;
  /** The same place on the canvas, which may be scrolled or zoomed during the drag. */
  start: Point;
  moved: boolean;
  /** The version of the artboard that the keys in it are from. */
  rev: number;
  /** The element that a press without a drag picks, when more than that would be dragged. Null for none. */
  click?: string | null;
  what:
    | { kind: 'pan'; view: State['view'] }
    /** Selects the things on `artboard`, or artboards, besides those to `keep` and `things` on one of them. */
    | { kind: 'marquee'; artboard: Artboard | null; keep: string[]; things?: string[] }
    | {
        kind: 'move';
        artboard: Artboard;
        nodes: LaidOut[];
        /** All that goes along to another artboard, in the order of the code. */
        all: LaidOut[];
        box: Box;
      }
    | {
        kind: 'reorder';
        artboard: Artboard;
        /** The one under the pointer. */
        node: LaidOut;
        /** All that changes places with it, itself included, in the order of the code. */
        nodes: LaidOut[];
        all: LaidOut[];
        /** What is beside it and stays. */
        siblings: LaidOut[];
        lays: 'row' | 'column' | 'grid';
        /** The axis along which the container shows its elements in the opposite order. */
        flip: Axis | null;
      }
    /** `box` is around all that is picked. `nodes` get the size: what a group holds in place of the group. */
    | {
        kind: 'resize';
        artboard: Artboard;
        picked: LaidOut[];
        nodes: LaidOut[];
        box: Box;
        sides: Sides;
      }
    /** One end of a straight line. */
    | { kind: 'end'; artboard: Artboard; line: Straight; end: 0 | 1 }
    | {
        kind: 'artboards';
        artboards: Artboard[];
        pressed: string;
        again: boolean;
        /** What on the artboard is picked when it is no drag. */
        key?: string | undefined;
      }
    | { kind: 'references'; references: Reference[]; pressed: string; again: boolean }
    | { kind: 'artboard-size'; artboard: Artboard; sides: Sides }
    /** A link that is drawn from something, or one whose end is taken elsewhere. */
    | { kind: 'link'; artboard: Artboard; key: string | null; flow?: string }
    /** A press that picks something but cannot drag it. */
    | { kind: 'still'; note?: string };
}

/** What a drag shows while it goes on. */
interface Showing {
  guides?: { guides: Guide[]; origin: Point };
  marquee?: Box;
  /** Where something in the flow would be dropped, on the canvas. */
  drop?: Box;
  /** A label by the pointer: a size, or a place. */
  said?: string;
  /** Which sides of something get another size by hand. The other one can follow, as that of words does. */
  dragged?: { w: boolean; h: boolean };
  /** Artboards as they would be, by id. */
  boxes?: Record<string, Box>;
  /** Elements as they would be in what they are in, by key. */
  places?: Places;
  /** Whether a copy is dragged, and where copies of artboards would be. */
  copies?: Box[];
  /** Where a link that is drawn is, and the artboard it would open. */
  link?: { at: Point; to: Artboard | null };
  /** What a dragged element would go into, on the canvas. */
  into?: Box;
  lands?: Lands;
  /** What is dragged over another artboard than its own, which its own does not show there. */
  carried?: Box[];
  /** Where the ends of a line would be. */
  ends?: Ends;
  /** What the drag does when it ends. */
  index?: number;
  by?: Point;
  to?: Box;
  /** The artboard that dragged pictures would go on, and where the pointer is on the canvas. */
  aim?: Aim & { at: Point };
}

const round = Math.round;
const NOWHERE: Box = { x: 0, y: 0, w: -1, h: -1 };

/** From how small on a name makes way for the artboard under it. */
const TIGHT = 0.25;
/** How wide that row may get where the artboard is narrower. */
const NAME = 200;

/** The least height a name can be read at. */
const LEAST = 12;
/** Up to this much room for a name, it is worth more than the mark of the check beside it. */
const BARE = 96;

/** How far apart two artboards are at most that people see as one row. */
const BESIDE = 200;

/** How high the row of a name may be, up to the edge of what is above it. */
const heightOf = (row: Box, others: Box[]) =>
  Math.min(row.h, ...others.filter((b) => meets(b, row)).map((b) => row.y + row.h - (b.y + b.h)));

/** A name goes on past the edge of a narrow artboard as far as nothing else is there, up to `end` of the window. */
function labelWidth(row: Box, others: Box[], end: number): number {
  // The names of the others are over them.
  const beside = others.filter(
    (b) => b.x > row.x && b.y - LABEL < row.y + row.h && b.y + b.h > row.y,
  );
  // One that goes out of the window itself has its name as if there was no end.
  const last = row.x + row.w <= end ? end - row.x - 8 : NAME;
  const room = Math.min(NAME, last, ...beside.map((b) => b.x - row.x - 8));
  return Math.max(row.w, room);
}

/** How many artboards start at the same time to be looked through. */
const AT_ONCE = 6;

export function Stage({ editor, state }: { editor: Editor; state: State }) {
  const { design, view, layouts, selection, hovered, playing, retyping } = state;
  const talking = useTalk(editor.talk);
  const at = playing?.place === 'here' && editor.player.artboard(playing.at);
  const played = at ? toScreen(view, editor.player.placeOf(at)) : null;
  const { aiming } = talking;
  const lying = useContext(Lying);
  const { drawing } = editor;
  const { tool, now: sketch } = useDrawing(drawing);
  const draws = tool !== 'select' && tool !== 'hand';
  // Placing a comment takes the place of any tool, wherever it is started from.
  useLayoutEffect(() => {
    if (aiming) drawing.put();
  }, [aiming, drawing]);
  /** When and where a press last placed a comment. */
  const placed = useRef({ at: -Infinity, x: 0, y: 0 });
  /** Whether this is the rest of a double click that placed one. */
  const again = (e: { timeStamp: number; clientX: number; clientY: number }) => {
    const { at, x, y } = placed.current;
    const near = Math.hypot(e.clientX - x, e.clientY - y) < 6;
    return near && e.timeStamp - at < DOUBLE && !!editor.talk.getState().draft;
  };
  /** What a press picked where a suggestion showed it, which is not where it is without that. */
  const lent = useRef({ at: -Infinity, x: 0, y: 0, artboard: '', key: '' });
  /** The element that the first press of a double click picked there. */
  const lentAt = (e: { timeStamp: number; clientX: number; clientY: number }) => {
    const { at, x, y, artboard, key } = lent.current;
    const near = Math.hypot(e.clientX - x, e.clientY - y) < 6;
    return near && e.timeStamp - at < DOUBLE ? editor.node(artboard, key) : undefined;
  };
  const stage = useRef<HTMLDivElement>(null);
  const [press, drawPress] = useState<Press | null>(null);
  const [showing, drawShowing] = useState<Showing>({});
  // The pointer can move and let go before the canvas is drawn again, so its handlers read these.
  const live = useRef<{ press: Press | null; showing: Showing }>({ press: null, showing: {} });
  const setPress = (press: Press | null) => {
    live.current.press = press;
    drawPress(press);
  };
  const setShowing = (showing: Showing) => {
    live.current.showing = showing;
    drawShowing(showing);
    editor.dragged.set(showing.places ?? showing.boxes ?? {});
  };
  const [space, setSpace] = useState(false);
  const [alt, setAlt] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The row in the layers that a name was given from, which has the keyboard again after it. */
  const namedFrom = useRef<HTMLElement | null>(null);

  // The window's size, and the wheel, which React listens to too lightly to hold the page still.
  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => editor.resizedWindow({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    const wheel = (e: WheelEvent) => {
      // What scrolls on its own, such as a long thread, does; the page never zooms with it.
      const own = e.target instanceof Element && e.target.closest('[data-scrolls]');
      if (own && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (own) return;
      editor.look(wheeled(editor.getState().view, e, el.getBoundingClientRect()));
    };
    // Cards that lie over the canvas pan it too.
    const middle = el.parentElement!;
    middle.addEventListener('wheel', wheel, { passive: false });
    return () => {
      watch.disconnect();
      middle.removeEventListener('wheel', wheel);
    };
  }, [editor]);

  // The one of the last drawing, for what listens on the page itself.
  const giveUp = useRef(() => {});
  useLayoutEffect(
    () => pinches(stage.current!.parentElement!, stage.current!, editor, () => giveUp.current()),
    [editor],
  );

  useEscape(stage, !!playing);

  // The keyboard goes back to the label of the artboard the person is in, so Tab leads to the next.
  useEffect(() => {
    editor.focusCanvas = () => {
      const id = editor.getState().selection.artboards[0];
      const label = id && stage.current?.querySelector<HTMLElement>(`[data-label="${id}"]`);
      const [card] = editor.getState().references;
      const picked =
        card && stage.current?.querySelector<HTMLElement>(`[data-reference="${card}"]`);
      (label || picked || stage.current)?.focus({ preventScroll: true });
    };
  }, [editor]);

  // The ring goes along when something else is picked while the keyboard is on the name of an artboard.
  useEffect(() => {
    const at = document.activeElement;
    if (live.current.press || !at?.matches('[data-label]:focus-visible')) return;
    const { artboards, keys } = selection;
    if (artboards.length !== 1 || keys.length > 0) return;
    if ((at as HTMLElement).dataset.label !== artboards[0]) editor.focusCanvas();
  }, [editor, selection]);

  useEffect(() => {
    editor.rename = (id) => {
      namedFrom.current = document.activeElement?.closest<HTMLElement>('[data-row]') ?? null;
      editor.select({ artboards: [id], keys: [] });
      editor.reveal();
      setRenaming(id);
    };
  }, [editor]);

  /** Where the pointer was last, and what a drag does when Alt changes while it stays there. */
  const last = useRef<Pointer | null>(null);
  const goOn = useRef((_: Pointer) => {});

  useEffect(() => {
    editor.redrawn = (id) => {
      const { press } = live.current;
      const on = press?.moved && 'artboard' in press.what && press.what.artboard;
      if (on && on.id === id && last.current) goOn.current(last.current);
    };
  }, [editor]);

  // Space pans, and Alt shows distances, only while they are held.
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      setAlt(e.altKey);
      if (live.current.press?.moved && last.current && e.key === 'Alt') {
        // Alt by itself opens the menu of some browsers.
        e.preventDefault();
        goOn.current({ ...last.current, altKey: e.altKey });
      }
      if (e.type === 'keyup' && e.key === ' ') setSpace(false);
      const own = e.target instanceof Element && e.target.closest('[role="menu"], [role="dialog"]');
      if (e.type === 'keydown' && e.key === 'Escape' && !own) {
        editor.widths.close();
        editor.player.stop();
      }
    };
    const blur = () => {
      setSpace(false);
      setAlt(false);
      editor.forgetKeys();
    };
    const heard = (e: globalThis.KeyboardEvent) => editor.hearKey(e);
    addEventListener('keydown', heard, true);
    addEventListener('keyup', heard, true);
    addEventListener('keydown', key);
    addEventListener('keyup', key);
    addEventListener('blur', blur);
    return () => {
      removeEventListener('keydown', heard, true);
      removeEventListener('keyup', heard, true);
      removeEventListener('keydown', key);
      removeEventListener('keyup', key);
      removeEventListener('blur', blur);
    };
  }, [editor]);

  /** A frame starts once its artboard is near the window, and then stays. */
  const started = useRef(new Set<string>());
  // A frame that changes places in the page loads again and is empty then. So they stay in the order in
  // which they came, whatever their order in the design is.
  const turns = useRef(new Map<string, number>());
  for (const { id } of design.artboards)
    if (!turns.current.has(id)) turns.current.set(id, turns.current.size);
  const turn = (a: Artboard) => turns.current.get(a.id)!;
  const inTurn = design.artboards.toSorted((a, b) => turn(a) - turn(b));
  const near = (b: Box) => {
    const s = toScreen(view, b);
    const { w, h } = state.window;
    return w > 0 && meets(s, { x: -w / 2, y: -h / 2, w: 2 * w, h: 2 * h });
  };
  for (const a of design.artboards) if (near(boxOf(a))) started.current.add(a.id);
  const { review } = editor;
  for (const s of design.suggestions) {
    const box = review.boxOf(s);
    if (box && near(box)) started.current.add(`suggestion ${s.id}`);
  }
  // Words are looked for on the artboards far away too, and an export says what it leaves out of them. They
  // start a few at a time for it.
  if (state.sought || state.measuring) {
    const waiting = editor.grounds().filter((g) => !g.broken && !g.layout);
    let free = AT_ONCE - waiting.filter((g) => started.current.has(g.id)).length;
    for (const g of waiting)
      if (!started.current.has(g.id) && free-- > 0) started.current.add(g.id);
  }

  const inWindow = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const artboardAt = (p: Point): Artboard | null =>
    [...design.artboards].reverse().find((a) => contains(editor.shownBox(a), p)) ?? null;
  const within = (a: Point, p: Point): Point => ({ x: p.x - a.x, y: p.y - a.y });
  const elementOf = (a: Artboard) => (id: string) => editor.element(a.id, id);
  /** What a press at a point of an artboard picks. With Control or Command, the element itself. */
  const pressedAt = (a: Artboard, p: Point, deep = false): LaidOut | null => {
    const { selection } = editor.getState();
    return pressAt(editor.nodesShown(a.id), shownBox(a), within(shownBox(a), p), {
      picked: selection.artboards[0] === a.id ? selection.keys : [],
      element: elementOf(a),
      deep,
    });
  };
  /** The things on an artboard that a box on the canvas touches. */
  const thingsIn = (a: Artboard, box: Box): string[] =>
    touched(
      layouts[a.id]?.nodes ?? [],
      { w: a.width, h: a.height },
      { ...box, ...within(a, box) },
      elementOf(a),
    ).map((n) => n.key);
  /** Go into a group or a row: pick what is under the pointer in it. */
  const goInside = (a: Artboard, piece: LaidOut, p: Point) => {
    const nodes = editor.getState().layouts[a.id]?.nodes ?? [];
    const first = nodes.find((n) => n.parent === piece.key);
    if (!first) return void editor.retype(a.id, piece.key, false, within(a, p));
    // As if something in it were picked, which opens it.
    const next = pressAt(nodes, boxOf(a), within(a, p), {
      picked: [first.key],
      element: elementOf(a),
    });
    if (next && next.key !== piece.key) editor.select({ artboards: [a.id], keys: [next.key] });
    // Its own words, beside an icon for example.
    else editor.retype(a.id, piece.key, false, within(a, p));
  };

  const [byPointer, setByPointer] = useState(false);
  // The artboard that the keyboard went into, so that Escape comes back out to it.
  const wentIn = useRef<string | null>(null);
  // Whether the keyboard goes to the name of an artboard because of a press.
  const pressing = useRef(false);
  const begin = (e: PointerEvent, what: Press['what'], click?: string | null) => {
    stage.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
    const on =
      'artboard' in what ? what.artboard?.id : what.kind === 'artboards' ? what.pressed : null;
    const from = inWindow(e);
    const start = toCanvas(editor.getState().view, from);
    last.current = null;
    setPress({ from, start, moved: false, rev: on ? editor.revOf(on) : 0, click, what });
    setShowing({});
  };

  /** A field in a panel saves for the element it is about before anything else happens to it. */
  const leaveField = () => {
    const field = document.activeElement;
    if (field instanceof HTMLElement && !stage.current!.contains(field)) field.blur();
  };
  /** The keyboard goes with the pointer, so Escape gives the drag up. */
  const pressHandle = (e: PointerEvent, what: Press['what']) => {
    if (!editor.editable) return;
    leaveField();
    begin(e, what);
    editor.focusCanvas();
  };

  /** Whether a press is for what is under the pointer, and not to pan. */
  const presses = (e: PointerEvent) => e.button === 0 && !space && tool === 'select';

  const pressReference = (e: PointerEvent<HTMLElement>, r: Reference) => {
    if (e.button !== 0 || space) return;
    e.stopPropagation();
    if (playing) editor.player.stop();
    leaveField();
    const again = state.references.includes(r.id);
    const others = state.references.filter((id) => id !== r.id);
    const next = e.shiftKey
      ? again
        ? others
        : [...others, r.id]
      : again
        ? state.references
        : [r.id];
    // First, because a card that gets the keyboard is picked.
    if (again) e.currentTarget.focus({ preventScroll: true });
    if (e.shiftKey || !again) editor.selectReferences(next);
    const references = design.references.filter((x) => next.includes(x.id));
    const drags = !e.shiftKey && editor.editable;
    begin(e, drags ? { kind: 'references', references, pressed: r.id, again } : { kind: 'still' });
    e.currentTarget.focus({ preventScroll: true });
  };

  /** The last press of a double click that opened words, or of a quick row that goes on after it. */
  const opened = useRef({ at: -Infinity, x: 0, y: 0 });
  /** Whether a press goes on with that row. It comes here while the words open, and going back to the
   * canvas for it would close them. */
  const goesOn = (e: { button: number; timeStamp: number; clientX: number; clientY: number }) => {
    const { at, x, y } = opened.current;
    const near = Math.hypot(e.clientX - x, e.clientY - y) < 6;
    if (e.button !== 0 || !near || e.timeStamp - at > DOUBLE || !editor.getState().retyping)
      return false;
    opened.current = { at: e.timeStamp, x, y };
    return true;
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (goesOn(e)) return;
    const under = toCanvas(view, inWindow(e));
    const on = artboardAt(under);
    editor.rows.pointAt(on?.id, on ? pressedAt(on, under, true)?.key : undefined);
    if (e.button === 1 || (e.button === 0 && space)) return begin(e, { kind: 'pan', view });
    if (e.button !== 0) return;
    if (playing) return editor.player.stop();
    leaveField();
    const p = toCanvas(view, inWindow(e));
    const artboard = artboardAt(p);
    const node = artboard && pressedAt(artboard, p, e.ctrlKey || e.metaKey);
    const same = artboard && selection.artboards[0] === artboard.id;
    const several = selection.keys.length === 0 && selection.artboards.length > 0;
    if (artboard && e.shiftKey && several && selection.artboards.join() !== artboard.id) {
      // With whole artboards picked, it adds this one, or takes it out again.
      const others = selection.artboards.filter((id) => id !== artboard.id);
      const next = others.length < selection.artboards.length ? others : [...others, artboard.id];
      editor.select({ artboards: next, keys: [] });
      begin(e, { kind: 'still' });
      editor.focusCanvas();
      return;
    }
    const inside = !e.shiftKey && !e.ctrlKey && !e.metaKey && selection.artboards.length > 1;
    if (artboard && inside && editor.editable && selection.artboards.includes(artboard.id)) {
      // Several artboards move together from wherever one of them is dragged.
      const artboards = design.artboards.filter((a) => selection.artboards.includes(a.id));
      const pressed = artboard.id;
      begin(e, { kind: 'artboards', artboards, pressed, again: true, key: node?.key });
      editor.focusCanvas();
      return;
    }
    if (artboard && !node && review.covering(artboard.id)) {
      // What is only suggested is not in the design yet. All else on the artboard can be picked.
      editor.select({ artboards: [artboard.id], keys: [] });
      begin(e, { kind: 'still' });
      editor.focusCanvas();
      return;
    }
    const between = !e.shiftKey && betweenPicked(artboard, node ?? null, p);
    if (between) {
      begin(e, between, node?.key ?? null);
      editor.focusCanvas();
      return;
    }
    if (!artboard || !node) {
      const keep = e.shiftKey
        ? artboard
          ? same
            ? selection.keys
            : []
          : selection.artboards
        : [];
      if (artboard) editor.select({ artboards: [artboard.id], keys: keep });
      else if (!e.shiftKey) editor.select({ artboards: [], keys: [] });
      begin(e, { kind: 'marquee', artboard, keep, things: e.shiftKey ? selection.keys : [] });
      editor.focusCanvas();
      return;
    }
    const now = editor.node(artboard.id, node.key);
    const elsewhere = !!now && Math.hypot(now.box.x - node.box.x, now.box.y - node.box.y) > 1;
    if (!e.shiftKey && elsewhere) {
      // It goes to its own place now, so it is not under the pointer to be dragged.
      const { timeStamp: at, clientX: x, clientY: y } = e;
      lent.current = { at, x, y, artboard: artboard.id, key: node.key };
      editor.select({ artboards: [artboard.id], keys: [node.key] });
      begin(e, { kind: 'still' });
      editor.focusCanvas();
      return;
    }
    const again = !!same && selection.keys.includes(node.key);
    if (same && !again && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      // What is picked is dragged from anywhere on it. Without a drag, the press goes inside.
      const holder = holderOf(artboard, node, selection.keys);
      const what = holder && dragOf(artboard, holder);
      if (what && what.kind !== 'still') {
        begin(e, what, node.key);
        editor.focusCanvas();
        return;
      }
    }
    if (e.shiftKey) {
      const others = same ? selection.keys : [];
      const keys = again ? others.filter((k) => k !== node.key) : [...others, node.key];
      editor.select({ artboards: [artboard.id], keys });
      const drawn = isEmpty(artboard, node, { kind: 'still' });
      begin(e, drawn ? { kind: 'marquee', artboard, keep: others } : { kind: 'still' });
    } else {
      const keys = again ? selection.keys : [node.key];
      editor.select({ artboards: [artboard.id], keys });
      const drags = dragOf(artboard, node);
      // Once it is picked, a drag is its own, if it has one.
      const drawn = (!again || drags.kind === 'still') && isEmpty(artboard, node, drags);
      // A press on one of several picked things, without a drag, picks that one alone.
      begin(
        e,
        drawn ? { kind: 'marquee', artboard, keep: [] } : drags,
        keys.length > 1 ? node.key : undefined,
      );
    }
    editor.focusCanvas();
  };

  /** What a drag between several things that are picked moves: all of them. Null when it is not there, or on
   * something else than what they are in. */
  const betweenPicked = (
    artboard: Artboard | null,
    node: LaidOut | null,
    p: Point,
  ): Press['what'] | null => {
    const { artboards: ids, keys } = selection;
    if (!editor.editable) return null;
    if (!artboard) {
      const artboards = design.artboards.filter((a) => ids.includes(a.id));
      const box = keys.length > 0 || artboards.length < 2 ? null : wholeOf(artboards.map(boxOf));
      if (!box || !contains(box, p)) return null;
      return { kind: 'artboards', artboards, pressed: '', again: true };
    }
    if (ids[0] !== artboard.id || keys.length < 2) return null;
    const nodes = editor.freeNodes();
    const box = wholeOf(nodes.map((n) => n.box));
    const isIn = (n: LaidOut): boolean => {
      const holder = n.parent === null ? undefined : editor.node(artboard.id, n.parent);
      return !!holder && (holder.key === node?.key || isIn(holder));
    };
    if (nodes.length < 2 || !box || !contains(box, within(shownBox(artboard), p))) return null;
    if (node && !nodes.every(isIn)) return null;
    const what = dragOf(artboard, nodes[0]!);
    return what.kind === 'move' ? what : null;
  };

  /** Whether it is in something that a click at the same place picks, so that somebody went in to pick it. */
  const isInside = (id: string, node: LaidOut): boolean => {
    const a = design.artboards.find((x) => x.id === id);
    const { x, y, w, h } = node.box;
    const p = { x: x + w / 2, y: y + h / 2 };
    const how = { picked: [], element: elementOf(a!), deep: false };
    const whole = a && pressAt(editor.nodesShown(id), shownBox(a), p, how);
    const isIn = (key: string | null): boolean =>
      key !== null && (key === whole?.key || isIn(editor.node(id, key)?.parent ?? null));
    return isIn(node.parent);
  };

  /** The nearest thing around an element that is one of `keys`. */
  const holderOf = (a: Artboard, node: LaidOut, keys: string[]): LaidOut | null => {
    const around = node.parent === null ? undefined : editor.node(a.id, node.parent);
    return !around || keys.includes(around.key) ? (around ?? null) : holderOf(a, around, keys);
  };

  /** Whether a press on it is on an empty spot: it only lays out the page, or cannot be dragged by itself. */
  const isEmpty = (a: Artboard, node: LaidOut, drags: Press['what']): boolean => {
    // What is only suggested is not in the design yet.
    if (node.free || review.covering(a.id) || ('note' in drags && drags.note)) return false;
    if (drags.kind !== 'still' && node.box.w * node.box.h < a.width * a.height * PAGE) return false;
    const size = { w: a.width, h: a.height };
    return isLayout(node, layouts[a.id]?.nodes ?? [], size, elementOf(a));
  };

  /** What dragging an element does: a free one moves, one in the flow changes places. */
  const dragOf = (artboard: Artboard, node: LaidOut): Press['what'] => {
    // A drawing that failed shows an older version, where a drag would show the wrong thing.
    if (!editor.editable || state.failed[artboard.id]) return { kind: 'still' };
    const picked = editor.getState().selection.keys;
    // With what it is in picked as well, that is what moves.
    const holder = picked.includes(node.key) ? holderOf(artboard, node, picked) : null;
    if (holder) return dragOf(artboard, holder);
    const outer = editor.outermostNodes();
    if (node.free) {
      const free = editor.freeNodes();
      if (free.length === 0) return { kind: 'still' };
      const x = Math.min(...free.map((n) => n.box.x));
      const y = Math.min(...free.map((n) => n.box.y));
      const box = {
        x,
        y,
        w: Math.max(...free.map((n) => n.box.x + n.box.w)) - x,
        h: Math.max(...free.map((n) => n.box.y + n.box.h)) - y,
      };
      return { kind: 'move', artboard, nodes: free, all: outer, box };
    }
    const e = editor.element(artboard.id, node.key);
    if (!e?.parent) return { kind: 'still' };
    if (!e.direct)
      return {
        kind: 'still',
        note: 'Code decides where this element goes, so it cannot be dragged.',
      };
    const all = outer.some((n) => n.key === node.key) ? outer : [node];
    const { elements = [] } = state.drawn[artboard.id] ?? {};
    /** Whether something else that is picked can go beside it. */
    const joins = (n: LaidOut): boolean => {
      const o = editor.element(artboard.id, n.key);
      if (n.free || !o?.parent || !o.direct) return false;
      if (o.parent === e.parent) return true;
      return !o.repeated && !e.repeated && writtenIn(elements, o) === writtenIn(elements, e);
    };
    const nodes = all.filter((n) => n.key === node.key || joins(n));
    const moving = new Set(nodes.map((n) => idOf(n.key)));
    const parts = editor
      .siblings(artboard.id, e.id)
      .flatMap((s) => editor.node(artboard.id, s.id) ?? [])
      .filter((n) => !n.free && n.parent === node.parent);
    const siblings = parts.filter((n) => !moving.has(idOf(n.key)));
    const around = node.parent ? editor.node(artboard.id, node.parent) : undefined;
    // On several lines, places go in reading order, as in a grid.
    const lays = laysAs(around, parts);
    const flip = flipOf(around);
    return { kind: 'reorder', artboard, node, nodes, all, siblings, lays, flip };
  };

  /** Everything a dragged element can line up with: what is beside it, and what it sits in. */
  const aroundOf = (a: Artboard, node: LaidOut, moving: string[]) => ({
    others: (layouts[a.id]?.nodes ?? [])
      .filter((n) => n.parent === node.parent && !moving.includes(n.key))
      .map((n) => n.box),
    within: editor.frameOf(a.id, node),
  });
  const settling = (node?: LaidOut) => ({
    reach: REACH / view.zoom,
    step: editor.step,
    origin: node?.at ? { x: node.box.x - node.at.x, y: node.box.y - node.at.y } : { x: 0, y: 0 },
  });

  /** The key a dragged element has now, when someone changed the artboard since the press. */
  const keyNow = (a: Artboard, node: LaidOut) =>
    editor.now(a.id, node.key, live.current.press?.rev ?? 0) ?? node.key;

  const move = (e: Pointer) => {
    const { clientX, clientY, pointerType, altKey, shiftKey, ctrlKey, metaKey } = e;
    last.current = { clientX, clientY, pointerType, altKey, shiftKey, ctrlKey, metaKey };
    const at = inWindow(e);
    const { press } = live.current;
    const { view } = editor.getState();
    if (drawing.getState().now) {
      // The pen takes every place the pointer has been since the last time, not only where it is.
      const all = e.nativeEvent?.getCoalescedEvents?.() ?? [];
      const points = (all.length > 0 ? all : [e]).map((x) => toCanvas(view, inWindow(x)));
      const free = e.ctrlKey || e.metaKey;
      const enough = (tool === 'pen' ? SLACK : slack(e)) / view.zoom;
      return drawing.move(points, e.shiftKey, enough, free ? 0 : REACH / view.zoom);
    }
    if (!press) {
      if (state.menu || playing || retyping || tool !== 'select') return;
      const p = toCanvas(view, at);
      // A press on what lies over the canvas is for that, not for what is under it.
      const covered = e.target instanceof Element && !!e.target.closest('.dz-floating');
      const a = covered ? null : artboardAt(p);
      // What a comment would be about can lie deeper than what a press would pick.
      const key =
        a && (aiming ? editor.aimedAt(a.id, p) : pressedAt(a, p, e.ctrlKey || e.metaKey)?.key);
      const next = a && key ? { artboard: a.id, key } : null;
      if (next?.key !== hovered?.key || next?.artboard !== hovered?.artboard)
        editor.set({ hovered: next });
      return;
    }
    const { from, start, what } = press;
    const raw = { x: at.x - from.x, y: at.y - from.y };
    if (!press.moved) {
      if (Math.hypot(raw.x, raw.y) < slack(e)) return;
      setPress({ ...press, moved: true });
      editor.set({ hovered: null });
      if (what.kind === 'still' && what.note) editor.set({ note: what.note });
      // A suggestion may show it elsewhere or in another size than the one being changed.
      if (what.kind === 'artboards') for (const a of what.artboards) review.uncover(a.id);
      if (what.kind === 'artboard-size') review.uncover(what.artboard.id);
    }
    if (what.kind === 'pan') {
      editor.look({ ...what.view, x: what.view.x + raw.x, y: what.view.y + raw.y });
      return;
    }
    // Shift holds a move to one axis. Control or Command puts it exactly where the pointer is.
    const exact = e.ctrlKey || e.metaKey;
    const to = toCanvas(view, at);
    const d = { x: to.x - start.x, y: to.y - start.y };
    const moves = ['move', 'artboards', 'references'].includes(what.kind);
    // Alt drags a copy, and what is dragged stays.
    const copies = e.altKey && ['move', 'reorder', 'artboards'].includes(what.kind);
    if (moves && e.shiftKey) d[Math.abs(d.x) > Math.abs(d.y) ? 'y' : 'x'] = 0;
    if (what.kind === 'link') {
      const a = artboardAt(to);
      setShowing({ link: { at, to: a?.id === what.artboard.id ? null : a } });
    } else if (what.kind === 'marquee') {
      const box = between(start, to);
      setShowing({ marquee: box });
      if (what.artboard) {
        const a = what.artboard;
        editor.select({
          artboards: [a.id],
          keys: [...new Set([...what.keep, ...thingsIn(a, box)])],
        });
      } else {
        const met = design.artboards.filter((a) => meets(editor.shownBox(a), box));
        const all = [...new Set([...what.keep, ...met.map((a) => a.id)])];
        const [a] = met;
        const { things = [] } = what;
        // From beside an artboard, a box that reaches into that one alone is around things on it.
        const reaches =
          a &&
          all.length === 1 &&
          (what.keep.length === 0 || things.length > 0) &&
          !holds(box, editor.shownBox(a)) &&
          !review.covering(a.id);
        const keys = reaches ? [...new Set([...things, ...thingsIn(a, box)])] : a ? [] : things;
        editor.select({ artboards: all, keys });
      }
    } else if (what.kind === 'move') {
      const { artboard: a, nodes, box } = what;
      const keys = nodes.map((n) => n.key);
      const lands = landsAt(a, nodes[0]!, what, to, d, exact, copies);
      const around = aroundOf(a, nodes[0]!, keys);
      // The frame says where they are dragged to. What a copy leaves is where they were at the press.
      const others = [...around.others, ...(copies ? nodes.map((n) => n.box) : [])];
      const settled =
        exact || lands
          ? { delta: d, guides: [] }
          : settleMove(box, d, { ...around, others }, settling(nodes[0]));
      const by = { x: round(settled.delta.x), y: round(settled.delta.y) };
      editor.post(a.id, {
        type: 'preview',
        copies,
        styles: Object.fromEntries(
          nodes.map((n) => [
            keyNow(a, n),
            {
              left: `${n.at!.x + by.x}px`,
              top: `${n.at!.y + by.y}px`,
              right: 'auto',
              bottom: 'auto',
              // Seen over what it goes into, and else where it is among the others.
              ...layerOf(a, n, !!lands),
              ...(n.hugs && {
                width: typeof n.hugs.width === 'number' ? `${n.hugs.width}px` : n.hugs.width,
              }),
            },
          ]),
        ),
      });
      if (lands) return setShowing(lands);
      const first = nodes[0]!.at!;
      setShowing({
        by,
        ...(copies
          ? { copies: [] }
          : {
              places: Object.fromEntries(
                nodes.map((n) => [
                  keyNow(a, n),
                  { x: round(n.at!.x + by.x), y: round(n.at!.y + by.y) },
                ]),
              ),
            }),
        guides: { guides: settled.guides, origin: a },
        said: `${round(first.x + by.x)}, ${round(first.y + by.y)}`,
      });
    } else if (what.kind === 'resize') {
      const { artboard: a, nodes, box, sides } = what;
      const first = what.picked[0]!;
      const keys = what.picked.map((n) => n.key);
      const settled =
        exact || e.shiftKey
          ? { delta: d, guides: [] }
          : settleResize(box, d, sides, aroundOf(a, first, keys), settling(first));
      const to = resized(box, settled.delta, sides, e.shiftKey);
      const styles = nodes.map((n) => {
        const key = keyNow(a, n);
        const own = stretched(n.box, box, to);
        const place = n.free &&
          n.at && {
            left: `${round(n.at.x + own.x - n.box.x)}px`,
            top: `${round(n.at.y + own.y - n.box.y)}px`,
            right: 'auto',
            bottom: 'auto',
          };
        const style = {
          ...(to.w !== box.w
            ? { width: `${round(own.w)}px`, ...editor.unbound(a.id, n, { w: own.w }, key) }
            : {}),
          ...(to.h !== box.h
            ? { height: `${round(own.h)}px`, ...editor.unbound(a.id, n, { h: own.h }, key) }
            : {}),
          ...place,
        };
        return [key, style] as const;
      });
      editor.post(a.id, { type: 'preview', styles: Object.fromEntries(styles) });
      const places = what.picked.map((n) => {
        const own = stretched(n.box, box, to);
        const place = n.free &&
          n.at && {
            ...(own.x !== n.box.x ? { x: round(n.at.x + own.x - n.box.x) } : {}),
            ...(own.y !== n.box.y ? { y: round(n.at.y + own.y - n.box.y) } : {}),
          };
        const size = {
          ...(to.w !== box.w ? { w: round(own.w) } : {}),
          ...(to.h !== box.h ? { h: round(own.h) } : {}),
        };
        return [keyNow(a, n), { ...place, ...size }] as const;
      });
      setShowing({
        to,
        places: Object.fromEntries(places),
        guides: { guides: settled.guides, origin: a },
        dragged: { w: to.w !== box.w, h: to.h !== box.h },
        said: `${round(to.w)} × ${round(to.h)}`,
      });
    } else if (what.kind === 'end') {
      const { artboard: a, line, end } = what;
      const from = line.ends[end];
      const still = line.ends[end === 0 ? 1 : 0];
      const free = { x: from.x + d.x, y: from.y + d.y };
      // Shift holds it level, upright or halfway in between.
      const at = e.shiftKey ? straightened('line', still, free) : free;
      const ends: Ends = end === 0 ? [at, still] : [still, at];
      const styles = Object.entries(shownBetween(line, ends)).map(([key, style]) => [
        editor.now(a.id, key, press.rev) ?? key,
        style,
      ]);
      editor.post(a.id, { type: 'preview', styles: Object.fromEntries(styles) });
      setShowing({ ends, said: lineSaid(ends) });
    } else if (what.kind === 'reorder') {
      const { artboard: a, node, nodes, siblings, lays, flip } = what;
      const seen = <T extends Point>(b: T) => (flip ? mirrored(b, flip) : b);
      const p = seen(within(a, to));
      const boxes = siblings.map((n) => seen(n.box));
      const index = dropIndex(boxes, p, lays);
      const lands = landsAt(a, node, what, to, d, false, copies);
      editor.post(a.id, {
        type: 'preview',
        copies,
        styles: Object.fromEntries(
          nodes.map((n) => [
            keyNow(a, n),
            {
              transform: `translate(${d.x}px, ${d.y}px)`,
              filter: 'opacity(0.6)',
              position: 'relative',
              zIndex: '1',
            },
          ]),
        ),
      });
      if (lands) return setShowing(lands);
      // Beside every artboard there is no place for it.
      const by = SLIP / view.zoom;
      const own = shownBox(a);
      const near = { x: own.x - by, y: own.y - by, w: own.w + 2 * by, h: own.h + 2 * by };
      if (!contains(near, to)) return setShowing({ said: 'Stays where it was' });
      setShowing({
        index,
        ...(boxes.length > 0 ? { drop: moved(seen(dropLine(boxes, index, lays)), a) } : {}),
        ...(copies ? { copies: [] } : {}),
      });
    } else if (what.kind === 'artboards' || what.kind === 'references') {
      const list = what.kind === 'artboards' ? what.artboards : what.references;
      const still = [...design.artboards, ...design.references];
      const others = still.filter((x) => copies || !list.some((y) => y === x)).map(boxOf);
      const box = boxAround(list.map(boxOf));
      const settled = exact ? { delta: d, guides: [] } : settleMove(box, d, { others }, settling());
      const by = { x: round(settled.delta.x), y: round(settled.delta.y) };
      const aim = what.kind === 'references' ? aimOf(what.references, to, e.altKey) : null;
      setShowing({
        by,
        ...(aim ? { aim } : {}),
        guides: { guides: aim ? [] : settled.guides, origin: { x: 0, y: 0 } },
        ...(copies
          ? { copies: list.map((a) => moved(boxOf(a), by)) }
          : {
              boxes: Object.fromEntries(
                list.map((a) => [
                  what.kind === 'artboards' ? a.id : cardOf(a.id),
                  moved(boxOf(a), by),
                ]),
              ),
            }),
      });
    } else if (what.kind === 'artboard-size') {
      const { artboard: a, sides } = what;
      const others = design.artboards.filter((b) => b.id !== a.id).map(boxOf);
      const settled =
        exact || e.shiftKey
          ? { delta: d, guides: [] }
          : settleResize(boxOf(a), d, sides, { others }, settling());
      const b = resized(boxOf(a), settled.delta, sides, e.shiftKey);
      const to = { x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h) };
      setShowing({
        to,
        boxes: { [a.id]: to },
        guides: { guides: settled.guides, origin: { x: 0, y: 0 } },
        said: `${to.w} × ${to.h}`,
      });
    }
  };

  /** The layer of something that is dragged: over everything, or the one it has. One that the code works out
   * cannot be put back, so it stays. */
  const layerOf = (a: Artboard, n: LaidOut, over: boolean): { zIndex?: string } => {
    const layer = editor.element(a.id, n.key)?.style.zIndex;
    if (layer && !('value' in layer)) return {};
    return { zIndex: over ? '2147483647' : String(layer?.value ?? '') };
  };

  /** What to show, and what the drag does, where the things of `a` that are dragged by `d` with `node` leave what
   * they are in: into something else on their artboard, or, with `all` else, on another one. Null when they only
   * move. */
  const landsAt = (
    a: Artboard,
    node: LaidOut,
    { nodes: own, all }: { nodes: LaidOut[]; all: LaidOut[] },
    p: Point,
    d: Point,
    exact: boolean,
    copies: boolean,
  ): Showing | null => {
    const on = artboardAt(p);
    const other = on && on.id !== a.id ? on : null;
    const nodes = other ? all : own;
    const drawing = (b: Artboard) => ({
      elements: state.drawn[b.id]?.elements ?? [],
      nodes: layouts[b.id]?.nodes ?? [],
    });
    const over = other ?? a;
    // One that is only moved can hang over the edge of its artboard.
    if (node.free && exact) return null;
    const said = 'Stays where it was';
    const boxes = nodes.map((n) => moved(moved(n.box, d), a));
    if (!other && node.free && nodes.length > 1) return null;
    const takes = other && !state.failed[other.id] && editor.errorsOf(other.id).length === 0;
    if (other && !(takes && nodes.every((n) => leaves(editor.element(a.id, n.key)))))
      return { said, carried: boxes };
    const { elements, nodes: laid } = drawing(a);
    const now = editor.node(a.id, keyNow(a, node)) ?? node;
    const dragged = { ...now, box: node.box };
    const along = nodes.filter((n) => n.key !== node.key);
    const lands = other
      ? landingOn(drawing(a), dragged, drawing(other), boxOf(other), within(other, p), along)
      : landingFor(elements, laid, boxOf(a), dragged, within(a, p), 1 / view.zoom, along);
    if (!lands) return other ? { said, carried: boxes } : null;
    const { into, from, line, parent, before, row, column, width } = lands;
    const e = into.parent === null ? undefined : editor.element(over.id, into.key);
    const name = e ? kindOf(e).name : other ? other.name : 'the artboard';
    // A place in the code is that of the margin's edge.
    const { left = 0, top = 0 } = nodes[0]!.margins ?? {};
    const free = moved(boxes[0]!, { x: -over.x, y: -over.y });
    const at = from && { x: round(free.x - from.x - left), y: round(free.y - from.y - top) };
    const drop = line ?? (from ? free : null);
    const rev = editor.revOf(over.id);
    return {
      lands: { artboard: over.id, parent, before, at, name, rev, row, column, width },
      // What holds everything can be lower than its artboard, all of which is the place then.
      into: e ? moved(into.box, over) : boxOf(over),
      ...(drop ? { drop: moved(drop, over) } : {}),
      ...(other ? { carried: boxes } : {}),
      ...(copies ? { copies: [] } : {}),
      said: `Into ${name}`,
    };
  };

  useLayoutEffect(() => {
    goOn.current = move;
  });
  // A comment is about something else than a press would pick, so what is outlined changes with the tool.
  useEffect(() => {
    if (last.current && !live.current.press) goOn.current(last.current);
  }, [aiming]);

  /** Where cards would go on an artboard when they are let go at `at`. Null when they only move. */
  const aimOf = (cards: Reference[], at: Point, alt: boolean) => {
    if (alt || !editor.incoming.pictures(cards.map((r) => r.id))) return null;
    const aim = editor.incoming.aim(at, true, false);
    return aim.artboard && { ...aim, at };
  };

  const up = (e: PointerEvent) => {
    if (drawing.getState().now) return drawing.end(view.zoom);
    const { press, showing } = live.current;
    if (!press) return;
    const { what, moved, click } = press;
    const places = editor.dragged.get();
    /** The numbers stay what they were dragged to until the artboard is that way. */
    const until = (done: Promise<unknown>) => {
      editor.dragged.set(places);
      const end = () => editor.dragged.get() === places && editor.dragged.set({});
      void done.then(end, end);
    };
    setPress(null);
    setShowing({});
    if (!moved) {
      if (click && 'artboard' in what && what.artboard) {
        const key = editor.now(what.artboard.id, click, press.rev);
        if (key) editor.select({ artboards: [what.artboard.id], keys: [key] });
      } else if (click === null && 'artboard' in what && what.artboard)
        editor.select({ artboards: [what.artboard.id], keys: [] });
      if (what.kind === 'references' && what.again) editor.selectReferences([what.pressed]);
      if (what.kind === 'artboards' && what.again && selection.artboards.length > 1) {
        const key = what.key && editor.now(what.pressed, what.key, press.rev);
        editor.select({
          artboards: what.pressed ? [what.pressed] : [],
          keys: key ? [key] : [],
        });
      }
      return;
    }
    if (what.kind === 'link') {
      const { artboard, key, flow } = what;
      const to = showing.link?.to?.id;
      if (to && flow) editor.changeLink(flow, { to });
      else if (to) void editor.drawLink(artboard.id, key, to, press.rev);
    } else if ((what.kind === 'move' || what.kind === 'reorder') && showing.lands) {
      const { artboard, nodes, all } = what;
      if (showing.lands.artboard !== artboard.id)
        void editor.sendTo(artboard.id, all, showing.lands, press.rev, e.altKey);
      else void editor.land(artboard.id, nodes, showing.lands, press.rev, e.altKey);
    } else if (what.kind === 'move' && showing.carried)
      editor.post(what.artboard.id, { type: 'settle' });
    else if (what.kind === 'move')
      until(
        editor.move(
          what.artboard.id,
          what.nodes.map((node) => ({ node, by: showing.by ?? { x: 0, y: 0 } })),
          press.rev,
          e.altKey,
        ),
      );
    else if (what.kind === 'resize')
      until(
        editor.resize(
          what.artboard.id,
          what.nodes.map((node) => ({
            node,
            to: stretched(node.box, what.box, showing.to ?? what.box),
          })),
          press.rev,
        ),
      );
    else if (what.kind === 'end' && showing.ends)
      until(editor.straighten(what.artboard.id, what.line, showing.ends, press.rev));
    else if (what.kind === 'reorder' && showing.index !== undefined && what.siblings.length > 0) {
      const { artboard, nodes, siblings } = what;
      const keys = nodes.map((n) => n.key);
      const next = siblings[showing.index];
      const beside = (next ?? siblings.at(-1)!).key;
      void editor.reorder(artboard.id, keys, { beside, after: !next }, press.rev, e.altKey);
    } else if (what.kind === 'reorder') {
      // It stays where it was.
      editor.post(what.artboard.id, { type: 'settle' });
    } else if (what.kind === 'artboards' && showing.by)
      editor.moveArtboards(what.artboards, showing.by, e.altKey);
    else if (what.kind === 'references' && showing.by) {
      // Alt counts as it is now, also when it was pressed after the last move.
      const aim = aimOf(what.references, toCanvas(view, inWindow(e)), e.altKey);
      if (aim)
        void editor.incoming.putReferences(
          what.references.map((r) => r.id),
          aim.at,
        );
      else editor.incoming.moveReferences(what.references, showing.by);
    } else if (what.kind === 'artboard-size' && showing.to) {
      const { x, y, w, h } = showing.to;
      editor.changeArtboard(what.artboard.id, { x, y, width: w, height: h });
    }
  };

  /** Give up a drag, leaving everything as it was. */
  const cancel = () => {
    drawing.cancel();
    const { press } = live.current;
    if (press && 'artboard' in press.what && press.what.artboard)
      editor.post(press.what.artboard.id, { type: 'settle' });
    setPress(null);
    setShowing({});
  };
  useLayoutEffect(() => {
    giveUp.current = cancel;
  });

  /** What a right click at a place on the canvas is about. It is picked, unless it is already. */
  const pickAt = (p: Point): 'canvas' | 'selection' | 'suggestion' => {
    const { selection } = editor.getState();
    const artboard = artboardAt(p);
    const added = design.suggestions.find(
      (s) => review.adds(s) && contains(review.boxOf(s) ?? NOWHERE, p),
    );
    if (!artboard) {
      if (added) review.pick(added);
      else editor.select({ artboards: [], keys: [] });
      return added ? 'suggestion' : 'canvas';
    }
    const { id } = artboard;
    const node = pressedAt(artboard, p);
    const same = selection.artboards.includes(id);
    // Inside something that is picked, the click is about that.
    let around = same ? node : null;
    while (around && !selection.keys.includes(around.key))
      around = around.parent === null ? null : (editor.node(id, around.parent) ?? null);
    if (node && !around) editor.select({ artboards: [id], keys: [node.key] });
    else if (!node && (!same || selection.keys.length > 0))
      editor.select({ artboards: [id], keys: [] });
    return 'selection';
  };

  /** Open the menu of a right click, or of the key for it. */
  const openMenu = (e: MouseEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement;
    // A field, a card, and a design that is played or typed in have the browser's own menu.
    if (editor.copy || playing || !e.currentTarget.contains(at)) return;
    if (at.closest('input, textarea, .dz-floating, [role="dialog"]')) return;
    e.preventDefault();
    // In the middle of a drag it is a slip of the hand.
    if (live.current.press?.moved || drawing.getState().now?.sized) return;
    if (live.current.press || drawing.getState().now) cancel();
    leaveField();
    editor.talk.leave();
    const keyed = byKeys(e);
    if (keyed) editor.rows.pointsNoMore();
    const r = stage.current!.getBoundingClientRect();
    const note = at.closest<HTMLElement>('[data-note]');
    const link = at.closest<HTMLElement>('[data-link]')?.dataset.link;
    const card = at.closest<HTMLElement>('[data-reference]')?.dataset.reference;
    const label = at.closest<HTMLElement>('[data-label]')?.dataset.label;
    const to = toCanvas(view, inWindow(e));
    const { selection, references } = state;
    // With the keyboard it is about what is picked, or else about the card or name that has the focus.
    const own = !keyed || selection.artboards.length + references.length === 0;
    let on: DesignMenuOn = 'selection';
    if (note) {
      on = 'note';
      editor.select({ artboards: [], keys: [] });
      note.focus({ preventScroll: true });
    } else if (link || (keyed && state.link)) {
      on = 'link';
      if (link) editor.pickLink(link);
    } else if (card && own) {
      if (!references.includes(card)) editor.selectReferences([card]);
    } else if (label && own) {
      if (selection.keys.length > 0 || !selection.artboards.includes(label))
        editor.select({ artboards: [label], keys: [] });
    } else if (!keyed) {
      on = pickAt(to);
      const under = artboardAt(to);
      editor.rows.pointAt(under?.id, under ? pressedAt(under, to, true)?.key : undefined, true);
    } else if (selection.artboards.length + references.length === 0)
      on = review.active ? 'suggestion' : 'canvas';
    if (!note) editor.focusCanvas();
    let [x, y] = [e.clientX, e.clientY];
    if (keyed) {
      const about = (note ?? (link ? at : null))?.getBoundingClientRect();
      const picked = on === 'selection' ? editor.selectedBox() : null;
      const box = picked && toScreen(view, picked);
      // By the corner of what it is about, and inside the canvas.
      const { w, h } = state.window;
      x = about ? about.left + 16 : r.left + Math.min(w - 16, Math.max(16, (box?.x ?? w / 2) + 16));
      y = about ? about.top + 16 : r.top + Math.min(h - 16, Math.max(16, (box?.y ?? h / 2) + 16));
    }
    const place = toCanvas(view, { x: x - r.left, y: y - r.top });
    // With the keyboard no place says which suggestion it is.
    const id = note?.dataset.note ?? (keyed && on === 'suggestion' && review.active?.artboard);
    editor.set({ hovered: null, menu: { x, y, to: place, on, ...(id ? { id } : {}) } });
  };

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement;
    // The floating bar has its own keys, and so do its menus, which React tells the stage about too.
    if (!e.currentTarget.contains(at)) return;
    editor.rows.pointsNoMore();
    if (e.defaultPrevented || playing) return;
    if (at.matches('input, textarea') || at.closest('.dz-floating')) return;
    if (at.closest('.dz-link-label') && e.key !== 'Escape') return;
    // The name of an artboard keeps the keyboard when nothing is picked any more, and picks it again.
    const named = at.closest<HTMLElement>('[data-label]')?.dataset.label;
    const again = named && selection.artboards.length === 0 && tool === 'select' && !aiming;
    if (again && (e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      editor.select({ artboards: [named], keys: [] });
      return editor.tellPicked();
    }
    if (e.key === ' ' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      setSpace(true);
      return;
    }
    if (e.ctrlKey || e.metaKey || (e.altKey && e.key === 'Enter')) return;
    const { artboards, keys } = selection;
    const artboard = artboards.length === 1 ? artboards[0]! : null;
    const only = keys.length === 1 ? keys[0]! : null;
    if (tool !== 'select' && e.key === 'Escape') {
      if (sketch) drawing.cancel();
      else drawing.pick('select');
    } else if (draws && e.key === 'Enter') {
      const { w, h } = state.window;
      drawing.place(toCanvas(view, { x: w / 2, y: h / 2 }));
    } else if (aiming && (e.key === 'Escape' || (e.key === 'Enter' && artboard))) {
      if (e.key === 'Enter') editor.commentOnSelection();
      else editor.talk.aim(false);
    } else if (e.key === 'Escape') {
      if (live.current.press) cancel();
      else if (editor.talk.getState().open) editor.talk.close();
      else if (artboard && keys.length > 0) {
        // From inside of what one click picks it goes out a step, and from there to nothing.
        const node = only ? editor.node(artboard, only) : undefined;
        const out = node && isInside(artboard, node) ? node.parent : null;
        const back = wentIn.current === artboard;
        editor.select({ artboards: out || back ? artboards : [], keys: out ? [out] : [] });
        editor.tellPicked();
      } else {
        editor.select({ artboards: [], keys: [] });
        editor.tellPicked();
      }
    } else if (e.key === 'Enter' && state.references.length > 0) editor.fitSelection();
    else if (e.key === 'Enter' && artboard) {
      if (e.shiftKey) {
        const parent = only && editor.node(artboard, only)?.parent;
        if (parent) {
          editor.select({ artboards, keys: [parent] });
          editor.tellPicked();
        }
      } else if (only && editor.retype(artboard, only)) {
        // Its words are open for typing.
      } else {
        // In one step: to the first thing it holds.
        const nodes = layouts[artboard]?.nodes ?? [];
        const roots = nodes.filter((n) => n.parent === null);
        const inside = only ?? (roots.length === 1 ? roots[0]!.key : null);
        const first = nodes.find((n) => n.parent === inside);
        if (first) {
          if (!only) wentIn.current = artboard;
          editor.select({ artboards, keys: [first.key] });
          editor.tellPicked();
        }
      }
    } else if (e.key.startsWith('Arrow')) {
      const d = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
      }[e.key];
      if (d) editor.arrow(d, e.shiftKey);
    } else return;
    e.preventDefault();
  };

  /** The artboards that lead on to others. */
  const linked = new Set(design.flows.map((f) => f.from.artboard));
  const picked = selection.keys.length > 0 ? editor.current : null;
  const boxes = showing.boxes ?? {};
  /** What lies on the canvas besides the artboards, which a name keeps clear of. */
  const cards = design.references.map((r) => boxes[cardOf(r.id)] ?? boxOf(r));
  const shownBox = (a: Artboard) => boxes[a.id] ?? editor.shownBox(a);
  /** How high the names are that can be read, and the lowest of those in a row: beside each other they are level. */
  const widths = new Map<string, number>();
  /** Those with little room for their name between the others, wherever the window ends. */
  const narrow = new Set<string>();
  const heights = new Map(
    design.artboards.map((a) => {
      const s = toScreen(view, shownBox(a));
      const others = [
        ...design.artboards.filter((b) => b.id !== a.id).map(shownBox),
        ...editor.addedBoxes(),
      ];
      const row = { x: s.x, y: s.y - LABEL, w: s.w, h: LABEL };
      const near = others.map((b) => toScreen(view, b));
      const all = [...near, ...cards.map((b) => toScreen(view, b))];
      widths.set(a.id, labelWidth(row, all, state.window.w));
      if (labelWidth(row, all, Infinity) <= BARE) narrow.add(a.id);
      return [a.id, heightOf(row, near)] as const;
    }),
  );
  // Artboards of one size have a mark from the check or none has, whatever room the last in a row has. A mark on
  // that one alone would say that something is wrong with it and with no other.
  const bare = new Set(
    design.artboards
      .filter((a) => narrow.has(a.id) && marksOf(editor.foundOn(a)?.list ?? []).length > 0)
      .map((a) => Math.round(shownBox(a).w)),
  );
  const lows = new Map<string, number>();
  // One that is dragged is in no row until it lands.
  const sorted = design.artboards
    .filter((a) => !boxes[a.id])
    .map((a) => ({ ...shownBox(a), id: a.id }))
    .map((a) => ({ ...a, y: Math.round(a.y) }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  let row: typeof sorted = [];
  sorted.forEach((a, i) => {
    row.push(a);
    const next = sorted[i + 1];
    if (next && next.y === a.y && next.x - a.x - a.w <= BESIDE) return;
    const low = Math.min(...row.map((b) => heights.get(b.id)!).filter((h) => h >= LEAST));
    for (const b of row) lows.set(b.id, low);
    row = [];
  });
  const onScreen = (a: Artboard, b: Box) => {
    const at = shownBox(a);
    return toScreen(view, { ...b, x: b.x + at.x, y: b.y + at.y });
  };
  /** While words are typed the frame has the pointer, but only over them: all around is the canvas's. */
  const around = (a: Artboard) => {
    const key = retyping?.artboard === a.id && editor.now(a.id, retyping.key, retyping.rev);
    const node = key ? editor.node(a.id, key) : undefined;
    const words = node?.typing ?? node?.box;
    if (!words) return null;
    const { w, h } = shownBox(a);
    const [left, top] = [words.x - 2, words.y - 2];
    const hole = `M${left} ${top}h${words.w + 4}v${words.h + 4}h${-words.w - 4}z`;
    const clipPath = `path(evenodd, "M0 0h${w}v${h}h${-w}z${hole}")`;
    return <div className="dz-around" data-around style={{ clipPath }} />;
  };
  const place = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

  const only =
    picked && selection.keys.length === 1 ? editor.node(picked.id, selection.keys[0]!) : null;
  const sized = picked ? editor.sizable() : [];
  /** Where all that is picked is, when all of it can get another size. */
  const sizes =
    sized.length > 0 && (sized.length > 1 || selection.keys.length === 1)
      ? boxAround(sized.map((n) => n.box))
      : null;
  const line = picked && sized.length === 1 ? editor.straight(picked.id, sized[0]!) : null;
  /** While one side is dragged, the other is as it is by then. */
  const sizeSaid =
    showing.dragged && showing.to && sizes
      ? `${round(showing.dragged.w ? showing.to.w : sizes.w)} × ${round(showing.dragged.h ? showing.to.h : sizes.h)}`
      : null;
  const sizing = !picked && selection.artboards.length === 1 ? editor.current : null;
  const dragging = !!press?.moved && press.what.kind !== 'pan';
  const hoveredOn = hovered && design.artboards.find((a) => a.id === hovered.artboard);
  const hoveredNode =
    hoveredOn && editor.nodesShown(hoveredOn.id).find((n) => n.key === hovered.key);

  /** With Alt held: how far the picked element is from the one under the pointer, or its container. */
  const measured = useMemo(() => {
    if (!alt || !only || !picked || dragging) return [];
    const other =
      hoveredOn?.id === picked.id && hoveredNode && hoveredNode.key !== only.key
        ? hoveredNode.box
        : editor.frameOf(picked.id, only);
    return distances(only.box, other);
  }, [alt, only, picked, dragging, hoveredOn, hoveredNode, editor]);

  /** Where the bar over what is selected lies, which Claude's name keeps off. */
  const [bar, placeBar] = useBarPlace();
  const { claude } = state;
  const claudeOn = claude?.artboard && design.artboards.find((a) => a.id === claude.artboard);
  const claudeNodes =
    claudeOn && !review.covering(claudeOn.id)
      ? (claude.elements ?? []).flatMap((id) => {
          const all = (layouts[claudeOn.id]?.nodes ?? []).filter((n) => idOf(n.key) === id);
          // A loop draws an element several times, and a comment is on one of them.
          const one = claude.at && all.find((n) => contains(n.box, claude.at!));
          return one ? [one] : all;
        })
      : [];
  // The whole artboard when the elements are gone, or not drawn.
  const claudeBoxes = !claudeOn
    ? []
    : claudeNodes.length > 0
      ? claudeNodes.map((n) => onScreen(claudeOn, n.box))
      : [toScreen(view, shownBox(claudeOn))];
  /** What else lies over the canvas, which it keeps off too. */
  const marks = claudeOn
    ? [
        ...lyingIn(editor, state, lying),
        ...pinsOf(talking, editor.find, view, namesOf(editor, state)),
        ...(talking.card ? [talking.card] : []),
        ...namesOf(editor, state),
        ...(bar ? [bar] : []),
      ]
    : [];
  /** The words that Claude's name is not to cover. */
  const wordBoxes =
    claudeOn && claudeNodes.length > 0
      ? (layouts[claudeOn.id]?.nodes ?? [])
          .filter((n) => n.words)
          .map((n) => onScreen(claudeOn, n.seen ?? n.box))
      : [];

  const linkStart = ({ artboard, key }: { artboard: Artboard; key: string | null }): Box => {
    const node = key
      ? (editor.node(artboard.id, key) ??
        layouts[artboard.id]?.nodes.find((n) => idOf(n.key) === key))
      : undefined;
    return node ? onScreen(artboard, node.box) : toScreen(view, shownBox(artboard));
  };
  /** What a link can be drawn from: the one thing that is picked. */
  const from = selection.keys.length === 0 ? sizing : only && picked;
  const portOf = from && {
    artboard: from,
    key: only?.key ?? null,
    box: linkStart({ artboard: from, key: only?.key ?? null }),
  };

  return (
    <div
      ref={stage}
      id="dz-stage"
      className="dz-stage"
      role="region"
      aria-label="Canvas"
      data-region
      tabIndex={-1}
      data-pointer={byPointer || undefined}
      data-space={space || undefined}
      data-aiming={aiming || undefined}
      data-tool={tool === 'select' ? undefined : tool}
      data-press={press?.moved ? press.what.kind : undefined}
      data-copies={!!showing.copies || undefined}
      onKeyDown={keys}
      onKeyDownCapture={() => setByPointer(false)}
      onPointerDownCapture={(e) => {
        setByPointer(true);
        wentIn.current = null;
        // On a Mac, Control and a click are a right click.
        if (MAC && e.ctrlKey && e.button === 0) return e.stopPropagation();
        if (e.button !== 0 || space) return;
        if (again(e)) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        if (tool === 'select' && !e.shiftKey && lentAt(e)) {
          // The second press of a double click is for what the first one picked, also when the toolbar
          // came under the pointer meanwhile.
          e.stopPropagation();
          e.preventDefault();
          begin(e, { kind: 'still' });
          return editor.focusCanvas();
        }
        if (tool !== 'select') {
          e.stopPropagation();
          leaveField();
          if (tool === 'hand') return begin(e, { kind: 'pan', view });
          e.preventDefault();
          stage.current!.setPointerCapture(e.pointerId);
          editor.focusCanvas();
          return drawing.start(toCanvas(view, inWindow(e)));
        }
        if (!aiming) return editor.talk.leave();
        e.stopPropagation();
        e.preventDefault();
        const label = (e.target as Element).closest<HTMLElement>('[data-label]')?.dataset.label;
        placed.current = { at: e.timeStamp, x: e.clientX, y: e.clientY };
        editor.commentAt(toCanvas(view, inWindow(e)), label);
      }}
      onContextMenu={openMenu}
      onMouseDown={(e) => goesOn(e) && e.preventDefault()}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onPointerLeave={() => {
        if (press) return;
        last.current = null;
        if (hovered) editor.set({ hovered: null });
      }}
      onDoubleClick={(e) => {
        if (again(e) || tool !== 'select' || goesOn(e)) return;
        opened.current = { at: e.timeStamp, x: e.clientX, y: e.clientY };
        // The stage holds the pointer from the press on, so a label's own double click ends up here.
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const label = under?.closest<HTMLElement>('[data-label]')?.dataset.label;
        if (under?.closest('[data-reference]')) return editor.fitSelection();
        if (label) {
          namedFrom.current = null;
          if (editor.editable) setRenaming(label);
          return;
        }
        const p = toCanvas(view, inWindow(e));
        const a = artboardAt(p);
        const nodes = a ? layouts[a.id]?.nodes : [];
        const held = lentAt(e);
        if (held)
          return void editor.retype(
            lent.current.artboard,
            held.key,
            false,
            a ? within(a, p) : undefined,
          );
        const node = a && pressedAt(a, p);
        const around = selection.artboards[0] === a?.id ? selection.keys : [];
        // Words that are given to a part of the artboard have a field, and nothing in it has them as its own.
        const deep = a && node?.part && elementAt(nodes, boxOf(a), within(boxOf(a), p));
        if (deep && editor.leadToPart(a.id, deep.key)) return;
        if (
          a &&
          node &&
          around.includes(node.key) &&
          isPiece(node, nodes ?? [], boxOf(a), elementOf(a))
        )
          goInside(a, node, p);
        else if (a && node) editor.retype(a.id, node.key, false, within(a, p));
      }}
    >
      <div
        className="dz-references"
        // While they are dragged they are over the artboards, which cover them otherwise.
        data-dragged={(press?.moved && press.what.kind === 'references') || undefined}
        data-aimed={!!showing.aim || undefined}
      >
        <References editor={editor} state={state} boxes={boxes} onPress={pressReference} />
      </div>
      <div
        className="dz-world"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
      >
        {inTurn.map((a) => {
          const b = shownBox(a);
          return (
            <div
              key={a.id}
              className="dz-artboard"
              data-artboard={a.id}
              data-live={retyping?.artboard === a.id || undefined}
              // The screen that is played stands in its place, and can be a smaller one.
              data-played={(playing?.place === 'here' && playing.start === a.id) || undefined}
              // Behind what is drawn over all of them, and over those that come before it.
              // One that shows what is below its edge is over all of them.
              style={{
                ...place(b),
                zIndex:
                  state.reach?.artboard === a.id
                    ? -1
                    : design.artboards.indexOf(a) - design.artboards.length - 1,
              }}
            >
              {started.current.has(a.id) && (
                <ArtboardFrame
                  key={state.kitTurn}
                  host={editor}
                  id={a.id}
                  name={a.name}
                  width={b.w}
                  height={b.h}
                />
              )}
              {around(a)}
              {state.reach?.artboard === a.id && b.h > a.height && (
                <div
                  className="dz-edge"
                  style={{ top: a.height, borderTopWidth: 1.5 / view.zoom }}
                />
              )}
              {design.suggestions
                .filter((s) => s.artboard === a.id && started.current.has(`suggestion ${s.id}`))
                .map((s) => (
                  <SuggestedArtboard key={s.id} editor={editor} state={state} suggestion={s} />
                ))}
              {state.guides && <Columns width={b.w} step={editor.step} />}
            </div>
          );
        })}
        {design.suggestions
          .filter((s) => review.adds(s))
          .map((s) => (
            <div
              key={s.id}
              className="dz-artboard"
              style={place(review.boxOf(s)!)}
              onPointerDown={(e) => {
                if (e.button !== 0 || space) return;
                e.stopPropagation();
                review.pick(s);
              }}
            >
              {started.current.has(`suggestion ${s.id}`) && (
                <SuggestedArtboard editor={editor} state={state} suggestion={s} />
              )}
            </div>
          ))}
        {design.notes.map((n) => (
          <StickyNote key={n.id} editor={editor} note={n} still={space || !!playing} />
        ))}
        <PlayHere editor={editor} state={state} />
      </div>

      {design.artboards.map((a) => {
        const s = toScreen(view, shownBox(a));
        const errors = editor.errorsOf(a.id);
        const found = editor.foundOn(a);
        const on = selection.artboards.includes(a.id);
        const number = variantNumber(design, a);
        const row = { x: s.x, y: s.y - LABEL, w: s.w, h: LABEL };
        const width = widths.get(a.id)!;
        // Close under another artboard the name is smaller. With no room for that either it makes way.
        const own = heights.get(a.id)!;
        const height = own < LEAST ? own : Math.min(own, lows.get(a.id) ?? own);
        const tight =
          height >= LEAST && height < LABEL - 4 && errors.length === 0 && renaming !== a.id;
        // The screen that plays can be larger than the one it began on.
        const under = !!played && meets({ ...row, w: width }, played);
        const crowded = view.zoom < TIGHT && !on && errors.length === 0 && height < LEAST;
        return (
          <div
            key={a.id}
            className="dz-label"
            data-broken={errors.length > 0 || undefined}
            data-crowded={crowded || undefined}
            data-tight={tight || undefined}
            data-bare={width <= BARE || bare.has(Math.round(shownBox(a).w)) || undefined}
            // Another screen can show in its place, whose name is in the bar.
            data-played={
              (playing?.place === 'here' && playing.start === a.id) || under || undefined
            }
            style={{
              left: s.x,
              top: s.y,
              width,
              ...(tight && { '--dz-row': `${height}px` }),
            }}
          >
            {renaming === a.id ? (
              <input
                className="dz-rename"
                dir="auto"
                aria-label="Artboard name"
                defaultValue={a.name}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  const name = e.currentTarget.value.trim();
                  setRenaming(null);
                  if (name && name !== a.name) editor.changeArtboard(a.id, { name });
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') e.currentTarget.value = a.name;
                  if (e.key !== 'Escape' && e.key !== 'Enter') return;
                  e.preventDefault();
                  if (namedFrom.current?.isConnected) namedFrom.current.focus();
                  else editor.focusCanvas();
                }}
              />
            ) : (
              <button
                type="button"
                className="dz-label-name"
                dir="auto"
                data-label={a.id}
                data-on={on || undefined}
                data-inside={(on && selection.keys.length > 0) || undefined}
                aria-pressed={on}
                aria-label={`${number ? `Variant ${number} ` : ''}${a.name}, artboard, ${a.width} by ${a.height}`}
                onPointerDown={(e) => {
                  if (e.button !== 0 || space) return;
                  e.stopPropagation();
                  if (playing) editor.player.stop();
                  const all = selection.keys.length > 0 ? [] : selection.artboards;
                  const again = all.includes(a.id);
                  const next = e.shiftKey
                    ? again
                      ? all.filter((id) => id !== a.id)
                      : [...all, a.id]
                    : again
                      ? all
                      : [a.id];
                  editor.select({ artboards: next, keys: [] });
                  begin(
                    e,
                    e.shiftKey || !editor.editable
                      ? { kind: 'still' }
                      : {
                          kind: 'artboards',
                          artboards: design.artboards.filter((x) => next.includes(x.id)),
                          pressed: a.id,
                          again,
                        },
                  );
                  pressing.current = true;
                  e.currentTarget.focus({ preventScroll: true });
                  pressing.current = false;
                }}
                onFocus={(e) => {
                  // Reached with the keyboard: pick it and bring it into view. The state is read as it is
                  // now, because a press picks something and then moves the focus here at once.
                  // With Shift held, a press looks like the keyboard to the browser.
                  if (!e.currentTarget.matches(':focus-visible') || press || pressing.current)
                    return;
                  if (editor.getState().selection.artboards[0] === a.id) return;
                  editor.select({ artboards: [a.id], keys: [] });
                  editor.reveal();
                }}
              >
                {number && <VariantNumber n={number} />}
                <NameOf artboard={a} />
              </button>
            )}
            {found && (
              <Findings editor={editor} artboard={a} found={found} open={state.reading === a.id} />
            )}
            {errors[0] && <BrokenLabel editor={editor} artboard={a} errors={errors} />}
            {renaming !== a.id && (
              <button
                type="button"
                className="dz-label-play"
                data-on={on || linked.has(a.id) || undefined}
                aria-label={`Play from ${a.name}`}
                data-hint="Play from here"
                data-hint-keys="Alt-Enter"
                // The label is one stop on the way through the artboards; Alt and Enter plays it.
                tabIndex={-1}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => editor.player.play(a.id)}
              >
                <Play size={12} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}

      {!playing &&
        design.artboards.map((a) => {
          const errors = editor.errorsOf(a.id);
          // A suggestion that repairs it is shown in its place.
          if (errors.length === 0 || review.covering(a.id)) return null;
          return (
            <BrokenArtboard
              key={a.id}
              editor={editor}
              artboard={a}
              errors={errors}
              box={toScreen(view, shownBox(a))}
            />
          );
        })}

      {state.flowView && !playing && (
        <Connectors
          editor={editor}
          state={state}
          boxOf={shownBox}
          presses={presses}
          pins={[
            ...pinsOf(talking, editor.find, view, namesOf(editor, state)),
            ...cardsOf(editor, state, lying).rest,
          ]}
          onPick={(id) => {
            leaveField();
            editor.pickLink(id);
          }}
          onReach={(at) => {
            const box = { ...toCanvas(view, at), w: 0, h: 0 };
            editor.look(revealed(view, box, state.window, 80));
          }}
          onEnd={(e, flow, artboard) =>
            pressHandle(e, {
              kind: 'link',
              artboard,
              key: flow.from.element ?? null,
              flow: flow.id,
            })
          }
        />
      )}
      {/* What is picked and marked is behind a design that is played. */}
      <div className="dz-overlay" aria-hidden="true" hidden={!!playing}>
        {selection.keys.length === 0 &&
          design.artboards
            .filter((a) => selection.artboards.includes(a.id))
            .map((a) => (
              <div key={a.id} className="dz-picked" style={place(toScreen(view, shownBox(a)))} />
            ))}
        {!dragging && hoveredOn && hoveredNode && !selection.keys.includes(hoveredNode.key) && (
          <div
            className="dz-hovered"
            style={place(onScreen(hoveredOn, hoveredNode.opens ?? hoveredNode.box))}
          />
        )}
        {picked &&
          !retyping &&
          selection.keys.map((key) => {
            const n = editor.node(picked.id, key);
            return (
              n && (
                <div
                  key={key}
                  className="dz-picked"
                  data-element={key}
                  style={place(onScreen(picked, n.opens ?? n.box))}
                />
              )
            );
          })}
        {picked && !retyping && !dragging && sizes && sized.length > 1 && (
          <div className="dz-picked" style={place(onScreen(picked, sizes))} />
        )}
        <SuggestedMarks editor={editor} state={state} />
        <Sketches drawing={drawing} view={view} />
        {claudeBoxes.map((b, i) => (
          <div key={i} className="dz-claude" style={place(b)}>
            {i === 0 && <ClaudeTag box={b} window={state.window} words={wordBoxes} marks={marks} />}
          </div>
        ))}
        {showing.guides?.guides.map((g, i) => {
          const upright = (g.axis === 'x') === (g.kind === 'line');
          const long = g.kind === 'line' ? g.to - g.from : g.size;
          const [x, y] = g.axis === 'x' ? [g.at, g.from] : [g.from, g.at];
          const { origin } = showing.guides!;
          const b = toScreen(view, {
            x: x + origin.x,
            y: y + origin.y,
            w: upright ? 0 : long,
            h: upright ? long : 0,
          });
          return (
            <span
              // Two can be at the same place, of another size.
              key={i}
              className="dz-guide"
              data-kind={g.kind}
              data-axis={g.axis}
              style={place(b)}
            >
              {g.kind === 'gap' && <b>{round(g.size)}</b>}
            </span>
          );
        })}
        {picked &&
          measured.map((m, i) => {
            const across = m.axis === 'x';
            const b = onScreen(picked, {
              x: across ? m.from : m.at,
              y: across ? m.at : m.from,
              w: across ? m.to - m.from : 0,
              h: across ? 0 : m.to - m.from,
            });
            return (
              <span
                key={i}
                className="dz-guide"
                data-kind="gap"
                data-axis={m.axis}
                style={place(b)}
              >
                <b>{round(m.to - m.from)}</b>
              </span>
            );
          })}
        {showing.into && <div className="dz-into" style={place(toScreen(view, showing.into))} />}
        {showing.drop && <div className="dz-drop" style={place(toScreen(view, showing.drop))} />}
        {showing.carried?.map((b, i) => (
          <div key={i} className="dz-carried" style={place(toScreen(view, b))} />
        ))}
        {showing.copies?.map((b, i) => (
          <div key={i} className="dz-marquee" data-copy style={place(toScreen(view, b))} />
        ))}
        {showing.marquee && (
          <div className="dz-marquee" style={place(toScreen(view, showing.marquee))} />
        )}
        {!editor.copy &&
          picked &&
          sizes &&
          !retyping &&
          !state.flowView &&
          press?.what.kind !== 'reorder' &&
          (line ? (
            <Ends
              ends={(showing.ends ?? line.ends).map((p) => {
                const { x, y } = onScreen(picked, { ...p, w: 0, h: 0 });
                return { x, y };
              })}
              onPress={(e, end) => pressHandle(e, { kind: 'end', artboard: picked, line, end })}
            />
          ) : (
            <Handles
              box={onScreen(picked, sizes)}
              free={sized.every((n) => n.free)}
              leftward={sized.every((n) => n.leftward)}
              onPress={(e, sides) => {
                const nodes = editor.sized(picked.id, sized);
                const what = { artboard: picked, picked: sized, nodes, box: sizes, sides };
                pressHandle(e, { kind: 'resize', ...what });
              }}
            />
          ))}
        {!editor.copy && sizing && !state.flowView && press?.what.kind !== 'artboards' && (
          <Handles
            box={toScreen(view, shownBox(sizing))}
            free
            onPress={(e, sides) => {
              pressHandle(e, { kind: 'artboard-size', artboard: sizing, sides });
            }}
          />
        )}
        {state.flowView && editor.editable && portOf && !retyping && !press && (
          <Port
            presses={presses}
            at={{ x: portOf.box.x + portOf.box.w, y: portOf.box.y + portOf.box.h / 2 }}
            onPress={(e) =>
              pressHandle(e, { kind: 'link', artboard: portOf.artboard, key: portOf.key })
            }
          />
        )}
        {showing.link && press?.what.kind === 'link' && (
          <>
            {showing.link.to && (
              <div className="dz-target" style={place(toScreen(view, shownBox(showing.link.to)))} />
            )}
            <svg className="dz-connector" data-on>
              <Line line={reach(linkStart(press.what), showing.link.at)} />
            </svg>
          </>
        )}
        {showing.said && press && 'artboard' in press.what && press.what.artboard && (
          <Said
            text={sizeSaid ?? showing.said}
            box={
              press.what.kind === 'artboard-size'
                ? toScreen(view, shownBox(press.what.artboard))
                : showing.carried
                  ? toScreen(view, boxAround(showing.carried))
                  : onScreen(
                      press.what.artboard,
                      boxAround(
                        selection.keys.flatMap(
                          (k) => editor.node(selection.artboards[0]!, k)?.box ?? [],
                        ),
                      ),
                    )
            }
          />
        )}
      </div>

      {showing.aim?.artboard && (
        <Landing state={state} aim={showing.aim}>
          Drop to add to {showing.aim.artboard.name}. Hold Alt to only move it.
        </Landing>
      )}

      {state.flowView && !playing && !press && !aiming && design.flows.length === 0 && (
        <NoLinks editor={editor} />
      )}

      {!editor.copy &&
        !dragging &&
        !retyping &&
        !playing &&
        !aiming &&
        tool === 'select' &&
        state.references.length === 0 && (
          <>
            <FloatingBar editor={editor} state={state} onPlace={placeBar} />
            <NoteBar editor={editor} state={state} />
          </>
        )}
      {retyping && state.marking && <MarkedBar editor={editor} state={state} />}
    </div>
  );
}

function boxAround(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}

const moved = (b: Box, by: Point): Box => ({ ...b, x: b.x + by.x, y: b.y + by.y });

/** A handle at each end of a straight line, a little past it, so that the line itself can be dragged. */
function Ends({
  ends,
  onPress,
}: {
  ends: Point[];
  onPress: (e: PointerEvent, end: 0 | 1) => void;
}) {
  const [a, b] = ends as Ends;
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  const off = standOff(long);
  const by =
    long > 0 ? { x: ((b.x - a.x) / long) * off, y: ((b.y - a.y) / long) * off } : { x: off, y: 0 };
  return ([0, 1] as const).map((end) => (
    <span
      key={end}
      className="dz-handle"
      data-handle="end"
      style={{
        left: ends[end]!.x + (end === 0 ? -by.x : by.x),
        top: ends[end]!.y + (end === 0 ? -by.y : by.y),
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        onPress(e, end);
      }}
    />
  ));
}

/** The handles around one thing. In the flow only its far sides move, so only those have one. */
function Handles({
  box,
  free,
  leftward = false,
  onPress,
}: {
  box: Box;
  free: boolean;
  /** Whether its far side is the left one, in text from right to left. */
  leftward?: boolean;
  onPress: (e: PointerEvent, sides: Sides) => void;
}) {
  const small = box.w < 24 || box.h < 24;
  // Around something small they stand off, so that its middle can still be pressed and dragged.
  const [offX, offY] = [standOff(box.w), standOff(box.h)];
  return HANDLES.filter(({ name, sides }) => {
    if (!free && ((leftward ? sides.right : sides.left) || sides.top)) return false;
    // Side handles would cover something small; its corners still reach every size.
    return name.length === 2 || !small;
  }).map(({ name, sides }) => (
    <span
      key={name}
      className="dz-handle"
      data-handle={name}
      style={{
        left: box.x + (sides.left ? -offX : sides.right ? box.w + offX : box.w / 2),
        top: box.y + (sides.top ? -offY : sides.bottom ? box.h + offY : box.h / 2),
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        onPress(e, sides);
      }}
    />
  ));
}

function Said({ text, box }: { text: string; box: Box }) {
  return (
    <span className="dz-said" style={{ left: box.x + box.w / 2, top: box.y + box.h + 10 }}>
      {text}
    </span>
  );
}

/** The layout guides of one artboard: columns, with the kit's step for their margins and gaps. */
function Columns({ width, step }: { width: number; step: number }) {
  const columns = width >= 1000 ? 12 : width >= 600 ? 8 : 4;
  const [gap, margin] = width >= 600 ? [step * 6, step * 8] : [step * 4, step * 4];
  return (
    <div
      className="dz-columns"
      style={{ padding: `0 ${margin}px`, gap, gridTemplateColumns: `repeat(${columns}, 1fr)` }}
    >
      {Array.from({ length: columns }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}

/** The name of an artboard. What tells a state from its screen stays when the rest does not fit. */
function NameOf({ artboard: { kind, name } }: { artboard: Artboard }) {
  const at = kind === 'state' ? name.lastIndexOf(', ') + 1 : 0;
  if (at === 0) return <span className="dz-label-words">{name}</span>;
  return (
    <span className="dz-label-words dz-label-both">
      <span>{name.slice(0, at)}</span>
      <span>{name.slice(at)}</span>
    </span>
  );
}
