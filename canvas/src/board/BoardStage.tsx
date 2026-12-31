// The board itself: a canvas element with everything on it, the marks of what is selected over that,
// and what the pointer and the keys do there.
import { useBarPlace } from '../barPlace';
import { ClaudeTag } from '../ClaudeTag';
import { flushSync } from 'react-dom';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { useEscape } from '../shell';
import {
  around,
  contains,
  between,
  meets,
  grownBy,
  resized,
  settleMove,
  settleResize,
  type Box,
  type Guide,
  type Point,
  type Sides,
} from '../geometry';
import { MAC } from '../commands';
import { useTalk } from '../Comments';
import { cardsOn } from './BoardSuggestions';
import { Lying } from '../Side';
import { byKeys } from '../ContextMenu';
import { BOARD_TOOLS } from '../tools';
import { pinches } from '../pinch';
import { slack, SLACK, toCanvas, toScreen, wheeled, type View } from '../view';
import type { ItemSuggestion } from './review';
import type { BoardMenuOn } from './BoardMenu';
import { lookOf, type Look } from './colors';
import { canHoldArrow, canWrite, places, scales, type BoardEditor, type State } from './editor';
import { dotsBeside } from './dots';
import { Ghost } from './Ghost';
import {
  afterTwins,
  boxOf,
  inOrder,
  movedWith,
  raised,
  withGroups,
  type End,
  type Item,
} from './items';
import { Picture } from './picture';
import { Videos } from './Videos';
import { SelectionBar } from './SelectionBar';
import { forget, kept, scaled } from './words';
import { WordsField } from './WordsField';

const REACH = 6;
/** Two presses further apart in time, in milliseconds, are no double one on any system. */
const DOUBLE = 1000;
/** The step places fall on when nothing is near. */
const STEP = 10;
/** More marks than this say no more than the one box around them all. */
const MARKS = 200;

const NOTHING: readonly string[] = [];

/** An item less than this on the screen has no room for all of its handles. */
const SMALL = 32;
const HANDLES: { name: string; sides: Sides }[] = [
  { name: 'nw', sides: { left: true, top: true } },
  { name: 'ne', sides: { right: true, top: true } },
  { name: 'se', sides: { right: true, bottom: true } },
  { name: 'sw', sides: { left: true, bottom: true } },
  { name: 'n', sides: { top: true } },
  { name: 'e', sides: { right: true } },
  { name: 's', sides: { bottom: true } },
  { name: 'w', sides: { left: true } },
];

/** Whether a key begins to write: any character, or what a language builds one from. Only the few signs that are
 * shown as keys of a command do what that says. */
const begins = (e: globalThis.KeyboardEvent): boolean => {
  if (/^[\p{L}\p{N}]$/u.test(e.key) || e.key === 'Process' || e.key === 'Dead') return true;
  if ('[]?'.includes(e.key) || !/^[^\s\p{C}]$/u.test(e.key)) return false;
  // Shift with one of these shows the whole board or what is selected, or all in its own size.
  return !(e.shiftKey && !e.getModifierState('AltGraph') && /^Digit[012]$/.test(e.code));
};

/** Whether an item has a handle there. A small one keeps its middle free, to be moved by. */
function holds(name: string, { w, h }: Box, item: Item): boolean {
  if (w < SMALL && h < SMALL) return name === 'se';
  // The box of words alone is as high as they are.
  if (name === 'n' || name === 's')
    return item.type !== 'stroke' && item.type !== 'text' && h >= SMALL;
  if (name === 'e' || name === 'w') return item.type !== 'stroke' && w >= SMALL;
  return true;
}

interface Press {
  /** The finger, pen or mouse it is with. Others wait until it ends. */
  pointer: number;
  from: Point;
  /** The same place on the board, which may move or scale during the drag. */
  start: Point;
  moved: boolean;
  what:
    | { kind: 'pan'; view: View }
    /** `on` is what is locked under it, which a press without a drag picks. */
    | { kind: 'marquee'; keep: string[]; on?: string }
    /** `pressed` is null between the things that are picked. */
    | {
        kind: 'move';
        ids: Set<string>;
        box: Box;
        others: Box[];
        pressed: string | null;
        again: boolean;
      }
    | { kind: 'resize'; id: string; box: Box; sides: Sides; others: Box[] }
    | { kind: 'together'; box: Box; sides: Sides }
    | { kind: 'draw' }
    | { kind: 'arrow'; from: End }
    | { kind: 'end'; id: string; key: 'from' | 'to' }
    | { kind: 'ink'; points: Point[] }
    | { kind: 'comment' }
    | { kind: 'still'; suggested?: ItemSuggestion };
}

/** What a drag shows while it goes on, and what it does when it ends. */
interface Showing {
  marquee?: Box;
  boxes?: Map<string, Box>;
  /** Items as they would be, drawn in place of those with their id. */
  extra?: Item[];
  /** Those that come to lie on top of others there. */
  up?: Map<string, number>;
  /** Whether it makes a copy of what is dragged. */
  copies?: boolean;
  guides?: Guide[];
  by?: Point;
  to?: Box;
  end?: End;
  said?: string;
}

const place = (b: Box): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** How long the board has to be still before it is drawn whole again. */
const STILL = 120;

export function BoardStage({ editor, state }: { editor: BoardEditor; state: State }) {
  const { view, selection, tool, writing, window: room } = state;
  const lying = useContext(Lying);
  const stage = useRef<HTMLDivElement>(null);
  useEscape(stage);
  const sheet = useRef<HTMLCanvasElement>(null);
  const [press, drawPress] = useState<Press | null>(null);
  const [showing, drawShowing] = useState<Showing>({});
  // The pointer can move and let go before the board is drawn again, so its handlers read these.
  const live = useRef<{ press: Press | null; showing: Showing }>({ press: null, showing: {} });
  const setPress = (press: Press | null) => {
    live.current.press = press;
    editor.pressing = press !== null;
    drawPress(press);
  };
  const setShowing = (showing: Showing) => {
    live.current.showing = showing;
    drawShowing(showing);
  };
  /** Where the pointer is in the window, while it is over the board and is no finger. */
  const pointer = useRef<Point | null>(null);
  const [, moved] = useReducer((n: number) => n + 1, 0);
  /** What the last press began. */
  const began = useRef<Press['what']['kind'] | null>(null);
  const talking = useTalk(editor.talk);
  const [bar, placeBar] = useBarPlace();
  const { aiming } = talking;
  const [space, setSpace] = useState(false);
  // What a press would select, as long as the board stays where it is. The same list while it is, so that the board is not drawn again.
  const [hovered, setHovered] = useState<{ ids: readonly string[]; view?: View }>({ ids: NOTHING });
  /** Whether Space was the last thing pressed, which can be the first of what is typed on an item. */
  const tapped = useRef(false);
  const [look, setLook] = useState<Look | null>(null);
  const [byPointer, setByPointer] = useState(false);

  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => editor.resizedWindow({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      tapped.current = false;
      editor.look(wheeled(editor.getState().view, e, el.getBoundingClientRect()));
    };
    const left = () => (tapped.current = false);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('blur', left);
    editor.focusCanvas = () => el.focus({ preventScroll: true });
    editor.pointer = () => pointer.current && toCanvas(editor.getState().view, pointer.current);
    return () => {
      watch.disconnect();
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('blur', left);
    };
  }, [editor]);

  /** When the board was pressed last, and whether that was soon after another time. */
  const last = useRef(-Infinity);
  const twice = useRef(false);

  // The one of the last drawing, for what listens on the page itself.
  const giveUp = useRef(() => {});
  useLayoutEffect(
    () => pinches(stage.current!, stage.current!, editor, () => giveUp.current()),
    [editor],
  );

  // The colours follow the theme of the page, and the words are measured again once the font is there.
  useEffect(() => {
    const read = () => setLook(lookOf(document.documentElement));
    read();
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    const forced = matchMedia('(forced-colors: active)');
    scheme.addEventListener('change', read);
    forced.addEventListener('change', read);
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    let here = true;
    void Promise.all(
      [400, 500, 600].map((weight) => document.fonts.load(`${weight} 16px 'Inter Variable'`)),
    ).then(() => {
      if (!here) return;
      forget();
      read();
    });
    return () => {
      here = false;
      scheme.removeEventListener('change', read);
      forced.removeEventListener('change', read);
      watch.disconnect();
    };
  }, []);

  useEffect(() => {
    const up = (e: globalThis.KeyboardEvent) => e.key === ' ' && setSpace(false);
    const blur = () => setSpace(false);
    addEventListener('keyup', up);
    addEventListener('blur', blur);
    return () => {
      removeEventListener('keyup', up);
      removeEventListener('blur', blur);
    };
  }, []);

  const pointed =
    press || space || aiming || tool !== 'select'
      ? NOTHING
      : hovered.view === view
        ? hovered.ids
        : NOTHING;
  const ratio = devicePixelRatio;
  const [picture] = useState(() => new Picture());
  const rough = useRef(false);
  const drawn = useRef<View | null>(null);
  // Drawn once for each frame, however much changed before it. Lines still to be found come after.
  useLayoutEffect(() => {
    if (!look || room.w === 0) return;
    let frame = 0;
    let still: ReturnType<typeof setTimeout> | undefined;
    const draw = () => {
      const pen = sheet.current?.getContext('2d', { alpha: false });
      if (!pen) return;
      // Another size empties the sheet, so it is given one only right before it is drawn on.
      const [w, h] = [Math.round(room.w * ratio), Math.round(room.h * ratio)];
      if (pen.canvas.width !== w) pen.canvas.width = w;
      if (pen.canvas.height !== h) pen.canvas.height = h;
      const aimed = editor.linking && state.target;
      const extra =
        showing.extra ??
        (aimed ? [editor.arrowBetween({ item: state.selection[0]! }, { item: aimed })] : []);
      const ids = new Set(extra.map((i) => i.id));
      const { up } = showing;
      const order = up?.size
        ? inOrder(
            new Map(state.layers.map((i) => [i.id, up.has(i.id) ? { ...i, z: up.get(i.id)! } : i])),
          )
        : state.layers;
      const more = picture.draw(pen, {
        order: ids.size > 0 ? order.filter((i) => !ids.has(i.id)) : order,
        marks: state.marks,
        picked: state.selection,
        hovered: pointed,
        boxes: showing.boxes ?? null,
        extra,
        view,
        moving: drawn.current !== view,
        size: room,
        media: editor.media,
        pictures: state.pictures,
        ratio,
        look,
        lines: editor.lines,
        writing,
      });
      drawn.current = view;
      // The marks of suggested arrows are on their lines, which are all known now.
      if (rough.current && more !== 'now' && state.marks.size > 0) editor.set({});
      rough.current = more === 'now';
      if (more === 'now') frame = requestAnimationFrame(draw);
      else if (more) still = setTimeout(draw, STILL);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(still);
    };
  }, [
    editor,
    picture,
    state.layers,
    state.marks,
    pointed,
    view,
    room,
    ratio,
    look,
    showing,
    writing,
    state.pictures,
    state.tool,
    state.target,
    state.selection,
  ]);

  const inWindow = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const another = (e: PointerEvent) =>
    live.current.press !== null && live.current.press.pointer !== e.pointerId;
  const begin = (e: PointerEvent, what: Press['what']) => {
    if (another(e)) return;
    tapped.current = false;
    // With Space held the board moves, wherever the press is.
    if (space && what.kind !== 'pan') return;
    began.current = what.kind;
    if (what.kind === 'move') editor.grip(what.ids);
    else editor.letGo();
    stage.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
    const from = inWindow(e);
    setPress({
      pointer: e.pointerId,
      from,
      start: toCanvas(editor.getState().view, from),
      moved: false,
      what,
    });
    setShowing({});
    editor.focusCanvas();
  };

  /** What a dragged thing lines up with: what is on the screen and stays where it is. */
  const beside = (moving: Set<string>): Box[] => {
    const { items } = editor.getState();
    const out: Box[] = [];
    for (const item of items.values()) {
      if (item.type === 'arrow' || item.type === 'stroke' || moving.has(item.id)) continue;
      const b = boxOf(item);
      if (meets(toScreen(view, b), { x: 0, y: 0, ...room })) out.push(b);
      if (out.length > 300) return [];
    }
    return out;
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (another(e)) return;
    twice.current = e.timeStamp - last.current < DOUBLE;
    last.current = e.timeStamp;
    if (e.button === 1 || (e.button === 0 && (space || (tool === 'hand' && !aiming))))
      return begin(e, { kind: 'pan', view });
    if (e.button !== 0) return;
    editor.stopWriting();
    editor.play(null);
    if (aiming) return begin(e, { kind: 'comment' });
    editor.talk.leave();
    const p = toCanvas(view, inWindow(e));
    const exact = e.ctrlKey || e.metaKey;
    if (tool === 'arrow')
      return begin(e, { kind: 'arrow', from: editor.endAt(p, undefined, exact) });
    if (tool === 'stroke') return begin(e, { kind: 'ink', points: [p] });
    if (tool !== 'select') return begin(e, { kind: 'draw' });
    const { selection: chosen, items } = editor.getState();
    // A press on what a suggestion is about shows its card. What is only suggested, or was somewhere else, is
    // not there to be picked.
    const suggested = editor.suggestionAt(p);
    const own = editor.ownOf(suggested);
    editor.review(suggested);
    if (suggested && !own) {
      if (!e.shiftKey) editor.select([]);
      return begin(e, { kind: 'still', suggested });
    }
    // What is locked is mostly there for other things to lie on, so a drag over it picks those.
    const item = own ?? editor.under(p, (i) => !i.locked);
    const picked = chosen.length > 1 && !e.shiftKey ? editor.selectedBox() : null;
    if (editor.editable && picked && contains(picked, p) && !chosen.includes(item?.id ?? '')) {
      // Between several things that are picked, a drag moves them, also on the section that they are in.
      const holds = item?.type === 'section' && around([boxOf(item), picked]);
      const free = !item || (holds && holds.w === item.width && holds.h === item.height);
      const ids = movedWith(
        items,
        chosen.filter((id) => !items.get(id)?.locked),
      );
      const pressed = item?.id ?? editor.under(p)?.id ?? null;
      if (free && ids.size > 0)
        return begin(e, {
          kind: 'move',
          ids,
          box: picked,
          others: beside(ids),
          pressed,
          again: true,
        });
    }
    if (!item) {
      const keep = e.shiftKey ? chosen : [];
      const on = editor.under(p)?.id;
      editor.select(keep);
      return begin(e, { kind: 'marquee', keep, ...(on ? { on } : {}) });
    }
    const again = chosen.includes(item.id);
    if (e.shiftKey) {
      const all = withGroups(items, [item.id]);
      editor.select(
        again ? chosen.filter((id) => !all.includes(id)) : [...new Set([...chosen, ...all])],
      );
      return begin(e, { kind: 'still' });
    }
    const next = again ? chosen : withGroups(items, [item.id]);
    editor.select(next);
    if (!editor.editable) return begin(e, { kind: 'still' });
    const ids = movedWith(
      items,
      next.filter((id) => !items.get(id)?.locked),
    );
    const box = editor.selectedBox();
    begin(
      e,
      box
        ? { kind: 'move', ids, box, others: beside(ids), pressed: item.id, again }
        : { kind: 'still' },
    );
  };

  /** Open the menu of a right click, or of the key for it. What the click is on is selected first. */
  const openMenu = (e: MouseEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement;
    // Words being written, a video that plays and the bar have the browser's own menu.
    if (!e.currentTarget.contains(at)) return;
    if (at.closest('input, textarea, video, .dz-floating')) return;
    e.preventDefault();
    // In the middle of a drag it is a slip of the hand.
    if (live.current.press?.moved) return;
    cancel();
    editor.stopWriting();
    editor.talk.leave();
    const r = stage.current!.getBoundingClientRect();
    const p = toCanvas(view, inWindow(e));
    const chosen = editor.getState().selection;
    const keyed = byKeys(e);
    let on: BoardMenuOn;
    if (keyed) on = chosen.length > 0 ? 'selection' : editor.reviewed ? 'suggestion' : 'board';
    else {
      const suggested = editor.suggestionAt(p);
      const item = suggested ? editor.ownOf(suggested) : editor.under(p);
      editor.review(suggested);
      if (!item) editor.select([]);
      else if (!chosen.includes(item.id)) editor.selectWhole([item.id]);
      on = item ? 'selection' : suggested ? 'suggestion' : 'board';
    }
    editor.focusCanvas();
    let [x, y] = [e.clientX, e.clientY];
    if (keyed) {
      const picked = on === 'selection' ? editor.selectedBox() : null;
      const box = picked && toScreen(view, picked);
      // By the corner of what it is about, and inside the board.
      x = r.left + Math.min(room.w - 16, Math.max(16, (box?.x ?? room.w / 2) + 16));
      y = r.top + Math.min(room.h - 16, Math.max(16, (box?.y ?? room.h / 2) + 16));
    }
    editor.set({ menu: { x, y, to: toCanvas(view, { x: x - r.left, y: y - r.top }), on } });
  };

  const hover = (e: PointerEvent<HTMLDivElement>) => {
    const { items, view } = editor.getState();
    const p = toCanvas(view, inWindow(e));
    // On a handle, a dot or a card the press is not for what is under it.
    const on = (e.target as Element).closest('.dz-sheet, .dz-stage') === e.target;
    const free = on && e.pointerType !== 'touch' && tool === 'select' && !aiming && !space;
    const suggested = free ? editor.suggestionAt(p) : null;
    const item = !free
      ? null
      : suggested
        ? editor.ownOf(suggested)
        : editor.under(p, (i) => !i.locked);
    const next = item ? withGroups(items, [item.id]) : NOTHING;
    setHovered((was) =>
      was.ids.length === next.length && was.ids.every((id, i) => id === next[i])
        ? was.view === view
          ? was
          : { ids: was.ids, view }
        : { ids: next, view },
    );
  };

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const { press } = live.current;
    pointer.current = e.pointerType === 'touch' ? null : inWindow(e);
    if (!press && places(tool)) moved();
    if (!press) hover(e);
    if (!press || another(e)) return;
    const at = inWindow(e);
    const { view, items } = editor.getState();
    const { from, start } = press;
    let { what } = press;
    const raw = { x: at.x - from.x, y: at.y - from.y };
    if (!press.moved) {
      // The pen keeps the shortest strokes.
      const least = what.kind === 'ink' ? SLACK : slack(e);
      if (Math.hypot(raw.x, raw.y) < least) return;
      // A thing with a suggestion is moved as it is now.
      const now = what.kind === 'still' && what.suggested && editor.goOnWith(what.suggested);
      const box = now && editor.selectedBox();
      if (box) {
        const next = editor.getState().selection;
        const ids = movedWith(
          items,
          next.filter((id) => !items.get(id)?.locked),
        );
        what = { kind: 'move', ids, box, others: beside(ids), pressed: next[0]!, again: false };
      }
      if (what.kind === 'move') {
        // Its card would stay behind.
        editor.review(null);
        editor.grip(what.ids);
      }
      if (what.kind === 'resize' && items.get(what.id)?.type !== 'section')
        editor.uncover([what.id]);
      setPress({ ...press, what, moved: true });
    }
    const exact = e.ctrlKey || e.metaKey;
    const to = toCanvas(view, at);
    const d = { x: to.x - start.x, y: to.y - start.y };
    const how = { reach: REACH / view.zoom, step: STEP, origin: { x: 0, y: 0 } };
    switch (what.kind) {
      case 'pan':
        editor.look({ ...what.view, x: what.view.x + raw.x, y: what.view.y + raw.y });
        break;
      case 'marquee': {
        const box = between(start, to);
        setShowing({ marquee: box });
        editor.selectWhole([...new Set([...what.keep, ...editor.within(box)])]);
        break;
      }
      case 'move': {
        if (e.shiftKey) d[Math.abs(d.x) > Math.abs(d.y) ? 'y' : 'x'] = 0;
        const settled = exact
          ? { delta: d, guides: [] }
          : settleMove(what.box, d, { others: what.others }, how);
        const by = { x: Math.round(settled.delta.x), y: Math.round(settled.delta.y) };
        const boxes = new Map<string, Box>();
        const extra: Item[] = [];
        if (e.altKey) {
          // The copies as they would be, and what they are copies of where it is.
          for (const item of editor.copiesBy(by)) {
            extra.push(item);
            if (item.type !== 'arrow') boxes.set(item.id, boxOf(item));
          }
          setShowing({ boxes, extra, by, guides: settled.guides, copies: true });
          break;
        }
        const put = editor.moved(what.ids, by);
        for (const item of put) {
          if (item.type === 'arrow') {
            extra.push(item);
            continue;
          }
          // As large as it is drawn, with the room and the words that are suggested.
          const was = items.get(item.id)!;
          const [at, now, as] = [boxOf(was), boxOf(item), editor.drawnAt(was)];
          boxes.set(item.id, { ...as, x: as.x + now.x - at.x, y: as.y + now.y - at.y });
        }
        for (const item of editor.going(put)) {
          if (item.type === 'arrow') extra.push(item);
          else boxes.set(item.id, boxOf(item));
        }
        const up = raised(put, state.order);
        setShowing({ boxes, extra, by, up, guides: settled.guides });
        break;
      }
      case 'resize': {
        const item = items.get(what.id);
        if (!item) break;
        const larger = scales(item, what.sides);
        const ratio =
          e.shiftKey || larger || ['image', 'video', 'sticker', 'stroke'].includes(item.type);
        const settled =
          exact || ratio
            ? { delta: d, guides: [] }
            : settleResize(what.box, d, what.sides, { others: what.others }, how);
        const next =
          item.type === 'stroke'
            ? grownBy(what.box, d, what.sides)
            : resized(what.box, settled.delta, what.sides, ratio);
        const whole = kept(item, next, what.sides);
        if (larger) {
          const as = scaled(item, whole, what.sides);
          setShowing({
            extra: [as],
            boxes: new Map([[what.id, boxOf(as)]]),
            to: whole,
            said: `Text size ${as.fontSize}`,
          });
          break;
        }
        setShowing({
          boxes: new Map([[what.id, whole]]),
          to: whole,
          guides: settled.guides,
          said: `${whole.w} by ${whole.h}`,
        });
        break;
      }
      case 'together': {
        const extra = editor.resizedTogether(what.box, d, what.sides);
        const boxes = new Map(extra.filter((i) => i.type !== 'arrow').map((i) => [i.id, boxOf(i)]));
        const to = around([...boxes.values()]) ?? what.box;
        const by = Math.round((100 * to.w) / (what.box.w || 1));
        setShowing({ extra, boxes, to, said: `${by}%` });
        break;
      }
      case 'comment':
      case 'draw':
        setShowing({ marquee: between(start, to) });
        break;
      case 'arrow': {
        const end = editor.endAt(to, what.from.item, exact);
        setShowing({ end, extra: [editor.arrowBetween(what.from, end)] });
        break;
      }
      case 'end': {
        const item = items.get(what.id);
        if (!item) break;
        const end = editor.endAt(to, item[what.key === 'from' ? 'to' : 'from']?.item, exact);
        setShowing({ end, extra: [afterTwins(items, { ...item, [what.key]: end })] });
        break;
      }
      case 'ink': {
        // Every place the pointer went since the last event, so a quick line stays round.
        const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const one of events.length > 0 ? events : [e])
          what.points.push(toCanvas(view, inWindow(one)));
        setShowing({ extra: [inkOf(what.points)] });
        break;
      }
    }
  };

  const up = (e: PointerEvent) => {
    if (another(e)) return;
    letDown(e);
    editor.letGo();
  };
  const letDown = (e: PointerEvent) => {
    const { press, showing } = live.current;
    setPress(null);
    setShowing({});
    if (!press) return;
    const { moved, start, what } = press;
    if (what.kind === 'comment') {
      if (moved && showing.marquee) editor.commentOnArea(showing.marquee);
      else editor.commentAt(start);
    } else if (what.kind === 'draw') editor.put(start, moved ? showing.marquee : undefined);
    else if (what.kind === 'move') {
      if (moved && showing.by) {
        const { x, y } = showing.by;
        // One that is brought back, or held in its row, stays there.
        const stays = (x === 0 && y === 0) || (e.shiftKey && y === 0);
        const exact = e.ctrlKey || e.metaKey || stays;
        const by = exact ? showing.by : editor.clearOfTitles(what.ids, showing.by);
        if (e.altKey) editor.copyTo(by);
        else editor.drop(what.ids, by);
      }
      // A press on one of several, without a drag, picks that one.
      // As in other programs, with the key that opens a link while words can be edited.
      else if (!moved && !what.pressed) editor.select([]);
      else if (!moved && (e.ctrlKey || e.metaKey) && editor.linkOf(what.pressed!))
        editor.openLink(what.pressed!);
      else if (!moved && what.again) editor.selectWhole([what.pressed!]);
    } else if (what.kind === 'marquee' && !moved && what.on) {
      const { keep, on } = what;
      const all = withGroups(editor.getState().items, [on]);
      editor.select(
        keep.includes(on)
          ? keep.filter((id) => !all.includes(id))
          : [...new Set([...keep, ...all])],
      );
    } else if (what.kind === 'arrow' && !moved && editor.linking && what.from.item) {
      // What the arrow from the selected one goes to.
      if (what.from.item !== selection[0])
        editor.connect({ item: selection[0]! }, { item: what.from.item });
    } else if (!moved) return;
    else if (what.kind === 'together' && showing.extra) editor.resizeTogether(showing.extra);
    else if (what.kind === 'resize' && showing.to) editor.resize(what.id, showing.to, what.sides);
    else if (what.kind === 'arrow' && showing.end) editor.connect(what.from, showing.end);
    else if (what.kind === 'end' && showing.end) editor.attach(what.id, what.key, showing.end);
    else if (what.kind === 'ink') editor.drawn(what.points);
  };
  const cancel = () => {
    editor.letGo();
    setPress(null);
    setShowing({});
  };
  useLayoutEffect(() => {
    giveUp.current = cancel;
  });

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== stage.current || e.nativeEvent.isComposing) return;
    const way = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    }[e.key];
    const spaced = tapped.current;
    // A letter after it can take another key to type, which comes first.
    if (!['Shift', 'AltGraph', 'Control', 'Alt', 'CapsLock'].includes(e.key))
      tapped.current = false;
    // What a key gives with AltGr. Some browsers say that of the Option key too, which is for commands.
    const typed = !MAC && e.getModifierState('AltGraph');
    const mod = MAC ? e.metaKey : e.ctrlKey;
    if (way && mod && !e.altKey && selection.length > 0 && tool === 'select') {
      const by = e.shiftKey ? STEP : 1;
      editor.grow({ x: way.x * by, y: way.y * by });
      return e.preventDefault();
    }
    if ((e.altKey || e.ctrlKey || e.metaKey) && !typed) return;
    if (aiming && (e.key === 'Escape' || (e.key === 'Enter' && selection.length > 0))) {
      if (live.current.press) cancel();
      if (e.key === 'Enter') editor.commentOnSelection();
      else editor.talk.aim(false);
    } else if (editor.linking && !aiming && (e.key === 'Tab' || e.key === 'Enter' || way)) {
      if (e.key === 'Enter') editor.land();
      else editor.aimAt(way ?? (e.shiftKey ? -1 : 1));
    } else if (e.key === ' ') {
      setSpace(true);
      tapped.current = !e.repeat;
    } else if (e.key === 'Tab') {
      // Past the last item, or the first, Tab leaves the board as anywhere else.
      if (!editor.step(e.shiftKey ? -1 : 1)) return editor.select([]);
    } else if (e.key === 'Escape') {
      if (live.current.press) cancel();
      else if (editor.talk.getState().open) editor.talk.close();
      else if (state.playing) editor.play(null);
      else if (state.reviewing) editor.review(null);
      else if (tool !== 'select') editor.take('select');
      else editor.select([]);
    } else if (e.key === 'Enter' && places(tool)) editor.putInMiddle();
    else if (e.key === 'Enter' && selection.length === 1) editor.startWriting(selection[0]!);
    else if (selection.length === 1 && tool === 'select' && !aiming && begins(e.nativeEvent)) {
      // The field is there before the letter comes, which then goes in it as any other does.
      flushSync(() => editor.startWriting(selection[0]!, true, spaced));
      // No command has this key. When nothing can be written, it does nothing.
      if (editor.getState().writing || canWrite(editor.item(selection[0]!)!))
        return e.stopPropagation();
      return;
    } else if (way) {
      const by = e.shiftKey ? STEP : 1;
      if (selection.length > 0) editor.nudge({ x: way.x * by, y: way.y * by });
      else editor.look({ ...view, x: view.x - way.x * 80, y: view.y - way.y * 80 });
    } else return;
    e.preventDefault();
  };

  const only = selection.length === 1 && !press?.moved ? editor.item(selection[0]!) : undefined;
  const boxNow = (item: Item) => showing.boxes?.get(item.id) ?? editor.drawnAt(item);
  const under = pointed.flatMap((id) => {
    const item = state.selection.includes(id) ? null : editor.item(id);
    return item && item.type !== 'arrow' ? [item] : [];
  });
  const marked = editor.picked.filter((i) => i.type !== 'arrow');
  // The arrows that are not drawn with handles of their own go along.
  const together = marked.length > 1 && marked.some((i) => !i.locked) ? editor.selectedBox() : null;
  const target = editor.item(showing.end?.item ?? (editor.linking ? state.target : null) ?? '');
  const cursor = BOARD_TOOLS.find((t) => t.id === tool)?.cursor;
  const free = editor.editable && !writing && tool === 'select' && !aiming;
  // What a press would put down, or the drag that goes on.
  const drawing = press?.what.kind === 'draw';
  const to = drawing ? press.start : pointer.current && toCanvas(view, pointer.current);
  const sketch =
    to && (drawing || !press) && editor.editable && !aiming && !space
      ? editor.sketch(to, drawing ? showing.marquee : undefined)
      : null;
  const path = only?.type === 'arrow' ? editor.lines.of(only).path : null;
  const onScreen = (p: Point) => {
    const s = toScreen(view, { ...p, w: 0, h: 0 });
    return { left: s.x, top: s.y };
  };
  const all = marked.length > 1 ? editor.selectedBox() : null;
  const dots =
    only && free && !only.locked && canHoldArrow(only)
      ? dotsBeside(only, state.order, editor.lines, view, room)
      : [];
  return (
    <div
      ref={stage}
      id="dz-stage"
      data-region
      className="dz-stage dz-board"
      role="application"
      aria-label="Board"
      aria-describedby="dz-board-help"
      tabIndex={0}
      data-tool={tool}
      data-space={space || undefined}
      data-aiming={aiming || undefined}
      data-press={press?.what.kind}
      data-copies={showing.copies || undefined}
      data-pointer={byPointer || undefined}
      style={cursor && !space && press?.what.kind !== 'pan' ? { cursor } : undefined}
      onKeyDown={keys}
      onKeyDownCapture={() => setByPointer(false)}
      onPointerDownCapture={(e) => {
        setByPointer(true);
        // On a Mac, Control and a click are a right click.
        if (MAC && e.ctrlKey && e.button === 0) e.stopPropagation();
      }}
      onContextMenu={openMenu}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerLeave={() => {
        pointer.current = null;
        setHovered({ ids: NOTHING });
        if (places(tool)) moved();
      }}
      onPointerCancel={(e) => another(e) || cancel()}
      onLostPointerCapture={(e) => another(e) || cancel()}
      onDoubleClick={(e) => {
        // The first of the two can have been on a card that the board took the place of.
        if (tool !== 'select' || aiming || !twice.current) return;
        const suggested = editor.suggestionAt(toCanvas(view, inWindow(e)));
        // What is only suggested has no words of its own yet.
        if (suggested) return editor.goOnWith(suggested)?.words();
        const p = toCanvas(view, inWindow(e));
        const item = editor.under(p, (i) => !i.locked) ?? editor.under(p);
        // One of a group by itself.
        if (item && !canWrite(item)) editor.select([item.id]);
        else if (item) editor.startWriting(item.id);
        // On the empty board, and not on a handle or a dot beside an item.
        else if (!item && began.current === 'marquee') editor.putAt('note', p);
      }}
    >
      <canvas ref={sheet} className="dz-sheet" aria-hidden="true" />
      {sketch && look && (
        <Ghost editor={editor} item={sketch} view={view} room={room} look={look} />
      )}
      <p id="dz-board-help" className="dc-sr-only">
        Tab goes through the items on the board, Enter or a letter writes in the one selected, and
        the arrow keys move it, or make it larger and smaller with Control or Command. Control or
        Command with Enter adds the next note beside it. Alt with L draws an arrow to another one.
        With a tool on, Enter puts one down in the middle. Escape selects nothing.
      </p>
      <div className="dz-overlay">
        {under.length <= MARKS ? (
          under.map((item) => (
            <div
              key={`over ${item.id}`}
              className="dz-hovered"
              data-item={item.id}
              style={place(toScreen(view, boxNow(item)))}
            />
          ))
        ) : (
          <div className="dz-hovered" style={place(toScreen(view, around(under.map(boxNow))!))} />
        )}
        {marked.length <= MARKS &&
          marked.map((item) => (
            <div
              key={item.id}
              className="dz-picked"
              data-item={item.id}
              data-locked={item.locked || undefined}
              style={place(toScreen(view, boxNow(item)))}
            />
          ))}
        {state.work && (
          <div className="dz-claude" style={place(toScreen(view, state.work))}>
            <ClaudeTag
              box={toScreen(view, state.work)}
              window={room}
              marks={[
                ...cardsOn(editor, state, lying),
                ...(talking.card ? [talking.card] : []),
                ...(bar ? [bar] : []),
              ]}
            />
          </div>
        )}
        {all && !press?.moved && (
          <div className="dz-picked dz-picked-all" style={place(toScreen(view, all))} />
        )}
        {together &&
          free &&
          !press?.moved &&
          HANDLES.filter(({ name }) => name.length === 2).map(({ name, sides }) => {
            const b = toScreen(view, together);
            return (
              <div
                key={name}
                className="dz-handle"
                data-handle={name}
                style={{ left: sides.left ? b.x : b.x + b.w, top: sides.top ? b.y : b.y + b.h }}
                onPointerDown={(e) => {
                  if (e.button === 0) begin(e, { kind: 'together', box: together, sides });
                }}
              />
            );
          })}
        {target && <div className="dz-drop" style={place(toScreen(view, boxOf(target)))} />}
        {showing.marquee && (
          <div
            className="dz-marquee"
            data-ghost={!!sketch || undefined}
            style={place(toScreen(view, showing.marquee))}
          />
        )}
        {(showing.guides ?? [])
          .filter((g) => g.kind === 'line')
          .map((g, i) => {
            const b =
              g.axis === 'x'
                ? { x: g.at, y: g.from, w: 0, h: g.to - g.from }
                : { x: g.from, y: g.at, w: g.to - g.from, h: 0 };
            return (
              <div
                key={i}
                className="dz-guide"
                data-axis={g.axis}
                data-kind="line"
                style={place(toScreen(view, b))}
              />
            );
          })}
        {showing.said && showing.to && (
          <div
            className="dz-said"
            style={(({ x, y, w, h }) => ({ left: x + w / 2, top: y + h + 8 }))(
              toScreen(view, showing.to),
            )}
          >
            {showing.said}
          </div>
        )}
        {only && free && !only.locked && only.type !== 'arrow' && (
          <>
            {HANDLES.map(({ name, sides }) => {
              const b = toScreen(view, editor.drawnAt(only));
              if (!holds(name, b, only)) return null;
              return (
                <div
                  key={name}
                  className="dz-handle"
                  data-handle={name}
                  data-side={name.length === 1 || undefined}
                  style={{
                    left: b.x + (sides.left ? 0 : sides.right ? b.w : b.w / 2),
                    top: b.y + (sides.top ? 0 : sides.bottom ? b.h : b.h / 2),
                    ...(name === 'n' || name === 's' ? { width: Math.max(0, b.w - 16) } : {}),
                    ...(name === 'e' || name === 'w' ? { height: Math.max(0, b.h - 16) } : {}),
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    const mine = new Set([only.id]);
                    begin(e, {
                      kind: 'resize',
                      id: only.id,
                      // A section has the room that it shows. Others are resized as they are.
                      box: only.type === 'section' ? editor.drawnAt(only) : boxOf(only),
                      sides,
                      others: beside(mine),
                    });
                  }}
                />
              );
            })}
            {dots.map(({ side, at, close }) => (
              <div
                key={side}
                className="dz-connect"
                data-connect={side}
                data-close={close || undefined}
                style={{ left: at.x, top: at.y }}
                onPointerDown={(e) => {
                  if (e.button === 0) begin(e, { kind: 'arrow', from: { item: only.id, side } });
                }}
              />
            ))}
          </>
        )}
        {only && free && !only.locked && path && (
          <>
            {(['from', 'to'] as const).map((key) => (
              <div
                key={key}
                className="dz-handle dz-end"
                data-end={key}
                style={onScreen(key === 'from' ? path[0]! : path.at(-1)!)}
                onPointerDown={(e) => {
                  if (e.button === 0) begin(e, { kind: 'end', id: only.id, key });
                }}
              />
            ))}
          </>
        )}
      </div>
      <Videos
        editor={editor}
        state={state}
        boxNow={boxNow}
        free={!press && !space && !aiming && tool === 'select'}
      />
      {writing && editor.item(writing) && (
        <WordsField key={writing} editor={editor} state={state} item={editor.item(writing)!} />
      )}
      {!press?.moved && !writing && tool === 'select' && !aiming && (
        <SelectionBar editor={editor} state={state} onPlace={placeBar} />
      )}
    </div>
  );
}

/** The line being drawn by hand, as an item. */
function inkOf(points: Point[]): Item {
  const [x, y] = [Math.min(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y))];
  return {
    id: ' ink',
    type: 'stroke',
    x,
    y,
    width: Math.max(1, Math.max(...points.map((p) => p.x)) - x),
    height: Math.max(1, Math.max(...points.map((p) => p.y)) - y),
    points: points.map((p) => [p.x - x, p.y - y]),
  };
}
