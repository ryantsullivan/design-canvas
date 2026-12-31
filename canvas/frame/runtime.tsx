// Runs inside an artboard's sandboxed frame: draws the compiled artboard the page sends, and tells
// the page where each element is. It holds no design state of its own.
import { Component, createElement, type ComponentType, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { askAgain, askWith, keep } from './assets';
import { belowEdge } from '../src/below';
import { isRtl } from '../src/board/letters';
import { measured, moving } from './audit';
import { Camera } from './camera';
import { holding } from './find';
import { appCode, appOf, artboardModule, drawAll, share, takeApp } from './modules';
import { FIND, UNDO, pressed } from '../src/commands';
import { isMove, movingOn, steps, typedBy, typing, wordsOf } from '../src/heldKeys';
import { spanOf, tracksOf } from './grid';
import { takesNoStyle } from './styleless';
import { idOf } from '../src/protocol';
import type {
  Among,
  Which,
  Bit,
  Box,
  FromFrame,
  Inspected,
  LaidOut,
  Lettered,
  Lettering,
  Look,
  Spot,
  Styles,
  ToFrame,
} from '../src/protocol';
import type { Said } from '../src/line';
import { stepsBack, undoneNow } from '../src/wordSteps';
import { richWords, type RichWords } from '../src/richWords';

const host = document.getElementById('artboard')!;
const root = createRoot(host, {
  onCaughtError: () => {},
  onUncaughtError: () => {},
});

// Kept in this script, and used only by functions taken before the artboard's code could change them.
const { port1: port, port2: theirs } = new MessageChannel();
const say = port.postMessage.bind(port);
const tell = (message: FromFrame, along: Transferable[] = []) => say(message, along);
// What comes is read the same way: the usual `event.data` could be changed to hand out the port, and
// `window.event` would name it to anything called while a message is read.
const eventOf = Object.getOwnPropertyDescriptor(window, 'event')!.get!;
const targetOf = Object.getOwnPropertyDescriptor(Event.prototype, 'target')!.get!;
Object.defineProperty(window, 'event', {
  configurable: false,
  get() {
    const event = apply(eventOf, window, []) as Event | undefined;
    return event && apply(targetOf, event, []) === port ? undefined : event;
  },
});
const { apply } = Reflect;
const dataOf = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!.get!;

let rev = 0;
/** What takes its pictures, when the artboard is recorded. */
let camera: Camera | null = null;
/** The last artboard that drew, with the props it drew with. */
let good: { is: ComponentType; props: object; css: string } | null = null;
/** The styles that the current artboard brings along from the app. */
let appCss = '';
const style = (css: string) => {
  const el = document.getElementById('app')!;
  if (el.textContent !== css) el.textContent = css;
};
/** The last version that threw as it was drawn. */
let broken = 0;
let inspecting: string[] = [];

/** Shows what drew last when an artboard throws, and says what went wrong. */
class Boundary extends Component<
  { rev: number; spare: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    broken = this.props.rev;
    shows = null;
    tell({ type: 'failed', rev: this.props.rev, message: said(error) });
  }
  override render() {
    return this.state.failed ? this.props.spare : this.props.children;
  }
}

const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Where each element is.

/** What this uses of React's own record of what is drawn. */
interface Fiber {
  type: unknown;
  stateNode: unknown;
  memoizedProps: Record<string, unknown> | null;
  child: Fiber | null;
  sibling: Fiber | null;
}
const rootKey = Object.keys(host).find((key) => key.startsWith('__reactContainer$'));

/** The elements that have an id from here, and which. */
const marked = new Map<Element, string>();

/**
 * A component whose first element has an id of its own, such as a part that is written in the artboard. It
 * lies around what it draws, though no element is it.
 */
interface Wrap {
  id: string;
  key: string;
  /** What it draws, outermost: one element, or several beside each other. */
  tops: Element[];
}
let wraps: Wrap[] = [];
/** The ones that `el` is an outermost element of, from the outside in. */
const wrapsOf = (el: Element) => wraps.filter((w) => w.tops.includes(el));

/** The components that take no style, by the element that stands for them, or by their key. */
const fixed = new Set<Element | string>();

/**
 * A component of the app may not pass the id it is given on to an element, so the first element it
 * draws gets it here. Without one, nobody could pick the component on the canvas.
 */
function markApp() {
  const container = rootKey && (host as unknown as Record<string, Fiber>)[rootKey];
  const top = container && (container.stateNode as { current?: Fiber }).current;
  if (!top) return;
  /** A component with an id, in the ones around it. */
  type Part = {
    id: string;
    tops: Element[];
    passed: boolean;
    around: Part | null;
    fixed: boolean;
  };
  const parts: Part[] = [];
  // A list of its own, since what is drawn can be nested deep.
  const open: { fiber: Fiber; part: Part | null }[] = [{ fiber: top, part: null }];
  while (open.length > 0) {
    const { fiber, part } = open.pop()!;
    if (fiber.sibling) open.push({ fiber: fiber.sibling, part });
    const id = fiber.memoizedProps?.['data-dc-id'];
    let inside = part;
    if (typeof fiber.type === 'string') {
      for (let p = part; p; p = p.around) {
        const el = fiber.stateNode as Element;
        // In the order that they are drawn in, so one is in the last of them or beside it.
        if (!p.tops.at(-1)?.contains(el)) p.tops.push(el);
        p.passed ||= p.id === id;
      }
      // One that hands its id on to another component is that one.
    } else if (typeof id === 'string' && part?.id !== id) {
      inside = { id, tops: [], passed: false, around: part, fixed: takesNoStyle(fiber.type) };
      parts.push(inside);
    }
    if (fiber.child) open.push({ fiber: fiber.child, part: inside });
  }
  // The inner one goes first, when both begin with the same element.
  const marks = new Map<Element, string>();
  const around: Part[] = [];
  const still = new Set<Element>();
  for (const part of parts.reverse()) {
    const [first] = part.tops;
    if (!first || part.passed) continue;
    if (!marks.has(first) && (marked.has(first) || !first.hasAttribute('data-dc-id'))) {
      marks.set(first, part.id);
      if (part.fixed) still.add(first);
    } else around.unshift(part);
  }
  // What a component draws first can change, and then only the new one stands for it.
  for (const [el, id] of marked)
    if (!marks.has(el) && el.getAttribute('data-dc-id') === id) el.removeAttribute('data-dc-id');
  marked.clear();
  for (const [el, id] of marks) {
    if (el.getAttribute('data-dc-id') !== id) el.setAttribute('data-dc-id', id);
    marked.set(el, id);
  }
  fixed.clear();
  for (const el of still) fixed.add(el);
  const seen = new Map<string, number>();
  wraps = around.map(({ id, tops, fixed: styleless }) => {
    const n = seen.get(id) ?? document.querySelectorAll(`[data-dc-id="${CSS.escape(id)}"]`).length;
    seen.set(id, n + 1);
    const key = n === 0 ? id : `${id}~${n}`;
    if (styleless) fixed.add(key);
    return { id, key, tops };
  });
}

const elements = () => [...host.ownerDocument.querySelectorAll<HTMLElement>('[data-dc-id]')];

/** Every element with its key: its id, and a number for each further copy of it. */
function keyed(): Map<Element, string> {
  const seen = new Map<string, number>();
  const out = new Map<Element, string>();
  for (const el of elements()) {
    const id = el.dataset.dcId!;
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    out.set(el, n === 0 ? id : `${id}~${n}`);
  }
  return out;
}

const find = (key: string): HTMLElement | undefined => {
  const top = wraps.find((w) => w.key === key)?.tops[0];
  if (top instanceof HTMLElement && top.isConnected) return top;
  const [id, n] = key.split('~');
  return document.querySelectorAll<HTMLElement>(`[data-dc-id="${CSS.escape(id!)}"]`)[
    Number(n ?? 0)
  ];
};

const round = (n: number) => Math.round(n * 100) / 100;
const boxOf = (r: DOMRect): Box => ({
  x: round(r.x),
  y: round(r.y),
  w: round(r.width),
  h: round(r.height),
});

function meet(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(0, round(Math.min(a.x + a.w, b.x + b.w) - x)),
    h: Math.max(0, round(Math.min(a.y + a.h, b.y + b.h) - y)),
  };
}

const PROPERTIES = [
  'alignItems',
  'alignSelf',
  'backgroundColor',
  'backgroundImage',
  'borderRadius',
  'borderColor',
  'borderStyle',
  'borderWidth',
  'boxShadow',
  'color',
  'display',
  'fill',
  'flexDirection',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'gap',
  'direction',
  'height',
  'justifyContent',
  'left',
  'letterSpacing',
  'lineHeight',
  'opacity',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'position',
  'textAlign',
  'textDecorationLine',
  'top',
  'width',
] as const;
/** Shorthands an artboard may write, which the computed style spells out. */
const WRITTEN = [...PROPERTIES, 'background', 'padding', 'right', 'bottom', 'border'] as const;

const picks = (style: CSSStyleDeclaration, names: readonly string[]): Styles =>
  Object.fromEntries(
    names.flatMap((name) => {
      const value = style[name as 'color'];
      return value ? [[name, value]] : [];
    }),
  );

function inspect(key: string): Inspected[] {
  const el = find(key);
  if (!el) return [];
  // A preview is not written yet, but it is what the person is setting, so it counts.
  return [
    { key, computed: picks(getComputedStyle(el), PROPERTIES), inline: picks(el.style, WRITTEN) },
  ];
}

/** The icon that a component begins with, by its name, or no name when it does not say. Null when it begins with
 * something else, or with one that the code puts there. */
function leadIcon(el: Element): string | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const at = walker.currentNode;
    if (at instanceof HTMLElement && at.dataset.dcId) return null;
    if (at instanceof SVGElement) return at.dataset.dcId ? null : (at.dataset.icon ?? '');
    if (at instanceof Text && at.data.trim()) return null;
  }
  return null;
}
/** The words that show in an element, from one text to the next, as far as they tell it from others. */
function saidIn(el: Element): string {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let all = '';
  while (all.length < SAID && walker.nextNode()) {
    const text = walker.currentNode.nodeValue!.replace(/\s+/g, ' ').trim();
    if (text) all += `${all && ' '}${text}`;
  }
  return [...all].slice(0, SAID).join('');
}
const SAID = 120;

/** What was drawn several times, whose words are told also when only one is left. */
const looped = new Set<string>();

function measure(): LaidOut[] {
  markApp();
  const keys = keyed();
  const clips = new Map<Element, Box | null>();
  /** The box that clips what is in `el`, from it and everything around it. */
  const clipOf = (el: Element | null): Box | null => {
    if (!el || el === host || el === document.body || el === document.documentElement) return null;
    const known = clips.get(el);
    if (known !== undefined) return known;
    const outer = clipOf(el.parentElement);
    const own =
      getComputedStyle(el).overflow !== 'visible' ? boxOf(el.getBoundingClientRect()) : null;
    const clip = own && outer ? meet(own, outer) : (own ?? outer);
    clips.set(el, clip);
    return clip;
  };
  /** Where the left and top of what is placed in `el` are measured from. */
  const cornerOf = (el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      x: round(r.x + el.clientLeft - el.scrollLeft),
      y: round(r.y + el.clientTop - el.scrollTop),
    };
  };
  /** What `el` is placed in. A drawing does not say so itself, as other elements do. */
  const aroundOf = (el: Element): Element => {
    if (el instanceof HTMLElement) return el.offsetParent ?? document.body;
    let up = el.parentElement;
    while (up && getComputedStyle(up).position === 'static') up = up.parentElement;
    return up ?? document.body;
  };
  // The parts of a drawing are not laid out: it is picked and moved as one.
  const whole = [...keys]
    .filter(([el]) => !el.parentElement?.closest('svg'))
    .flatMap(([el, key]): [Element, string, Wrap?][] => [
      ...wrapsOf(el)
        .filter((w) => w.tops[0] === el)
        .map((w): [Element, string, Wrap] => [el, w.key, w]),
      [el, key],
    ]);
  /** What an element, or a component around it, is in. */
  const holderOf = (el: Element, wrap?: Wrap): string | null => {
    const all = wrapsOf(el);
    const next = all[(wrap ? all.indexOf(wrap) : all.length) - 1];
    if (next) return next.key;
    const above = el.parentElement?.closest('[data-dc-id]');
    return (above && keys.get(above)) ?? null;
  };
  /** What a component has open elsewhere on the page, when `el` is no more than what opens it. */
  const openOf = (el: Element, wrap?: Wrap): Element | undefined => {
    const [first, ...more] = el.children;
    const all = wrap ? [wrap] : more.length === 0 ? wraps.filter((w) => w.tops[0] === first) : [];
    for (const { tops } of all) {
      const [opens, ...away] = tops;
      const holds = !host.contains(opens!) || opens!.matches(TRIGGER);
      if (!holds || away.length === 0 || away.some((top) => host.contains(top))) continue;
      const [a, b] = [el, opens!].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect];
      const same = Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;
      // The shade behind a dialog comes before it.
      if (wrap || same) return away.at(-1);
    }
  };
  const loose = new Map<LaidOut, Loose>();
  for (const [, key] of whole) if (key.includes('~')) looped.add(idOf(key));
  const nodes = whole.map(([el, key, wrap]) => {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const box = boxOf(rect);
    const free = style.position === 'absolute' || style.position === 'fixed';
    const above = el.parentElement?.closest('[data-dc-id]');
    const from = cornerOf(aroundOf(el));
    const node: LaidOut = {
      key,
      from,
      parent: holderOf(el, wrap),
      tag: el.localName,
      box,
      free,
    };
    if (wrap) node.part = true;
    const open = openOf(el, wrap);
    if (open) node.opens = boxOf(open.getBoundingClientRect());
    const icon = leadIcon(el);
    if (icon !== null) node.icon = icon;
    if (fixed.has(wrap ? key : el)) node.fixed = true;
    if (looped.has(idOf(key)) || wraps.some((w) => w.tops.some((top) => top.contains(el)))) {
      const says = saidIn(el);
      if (says) node.says = says;
    }
    if (style.position !== 'static') node.holds = cornerOf(el);
    const clip = clipOf(el.parentElement);
    if (clip) {
      const seen = meet(box, clip);
      if (seen.w !== box.w || seen.h !== box.h) node.seen = seen;
    }
    if (style.visibility === 'hidden' || style.display === 'none')
      node.seen = { ...box, w: 0, h: 0 };
    if (free) {
      // The style's own numbers, since a margin or a transform moves the box but not them.
      const said = (value: string, seen: number) =>
        /^-?[\d.]+px$/.test(value) ? round(Number.parseFloat(value)) : round(seen);
      node.at = {
        x: said(style.left, rect.x - from.x),
        y: said(style.top, rect.y - from.y),
      };
    }
    if ([...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim()))
      node.words = true;
    if (free && node.words && el instanceof HTMLElement) node.hugs = hugging(el);
    if (retyping?.which && !retyping.done && !wrap && find(retyping.key) === el)
      node.typing = boxOf(retyping.el.getBoundingClientRect());
    const pads = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    if (pads > 0 && el instanceof HTMLElement && el.clientWidth > pads)
      node.inner = round(el.clientWidth - pads);
    if ((box.w === 0 || box.h === 0) && el instanceof HTMLElement && !el.childElementCount)
      if (
        !node.words &&
        !node.typing &&
        !/^(br|hr|img|input|canvas|video|iframe)$/.test(el.localName)
      )
        node.blank = round(parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2);
    const borders = [style.borderTopWidth, style.borderLeftWidth].every((w) => parseFloat(w) > 0);
    if (borders || parseFloat(style.borderTopLeftRadius) > 0 || style.boxShadow !== 'none')
      node.edged = true;
    if (
      style.backgroundImage !== 'none' ||
      !/^(rgba\(.*, 0\)|transparent)$/.test(style.backgroundColor)
    )
      node.filled = true;
    for (const name of ['maxWidth', 'minWidth', 'maxHeight', 'minHeight'] as const)
      if ((el as HTMLElement | SVGElement).style?.[name] && style[name] !== 'none')
        (node.limits ??= {})[name] = /^[\d.]+px$/.test(style[name])
          ? parseFloat(style[name])
          : style[name];
    const by = parseFloat(style.flexGrow);
    if (!free && by > 0 && getComputedStyle(el.parentElement!).display.endsWith('flex'))
      node.grows = { by, ...(parseFloat(style.flexBasis) === 0 ? { even: true } : {}) };
    if (!free) {
      if (el.parentElement && getComputedStyle(el.parentElement).direction === 'rtl')
        node.leftward = true;
      // The browser gives an automatic one as the room that it takes, which it does not keep.
      const margin = (edge: 'top' | 'right' | 'bottom' | 'left') => {
        const auto = el.computedStyleMap?.().get(`margin-${edge}`)?.toString() === 'auto';
        return auto ? 0 : round(parseFloat(style.getPropertyValue(`margin-${edge}`)) || 0);
      };
      const margins = {
        top: margin('top'),
        right: margin('right'),
        bottom: margin('bottom'),
        left: margin('left'),
      };
      if (Object.values(margins).some(Boolean)) node.margins = margins;
      const grid = el.parentElement && getComputedStyle(el.parentElement);
      if (grid?.display.endsWith('grid')) {
        const count = (list: string) => () => list.match(/[\d.]+(?=px)/g)?.length ?? 0;
        const across = spanOf(
          style.gridColumnStart,
          style.gridColumnEnd,
          count(grid.gridTemplateColumns),
        );
        const down = spanOf(style.gridRowStart, style.gridRowEnd, count(grid.gridTemplateRows));
        node.spans = { columns: across, rows: down };
      }
    }
    if (style.display.endsWith('grid')) {
      node.lays = 'grid';
      const corner = cornerOf(el);
      const pad = (edge: string) => parseFloat(style.getPropertyValue(`padding-${edge}`)) || 0;
      node.tracks = {
        columns: tracksOf(
          style.gridTemplateColumns,
          style.columnGap,
          style.justifyContent,
          corner.x + pad('left'),
          el.clientWidth - pad('left') - pad('right'),
          style.direction === 'rtl',
        ),
        rows: tracksOf(
          style.gridTemplateRows,
          style.rowGap,
          style.alignContent,
          corner.y + pad('top'),
          el.clientHeight - pad('top') - pad('bottom'),
        ),
      };
    } else if (style.display.endsWith('flex')) {
      node.lays = style.flexDirection.startsWith('row') ? 'row' : 'column';
      const gap = parseFloat(node.lays === 'row' ? style.columnGap : style.rowGap);
      if (gap > 0) node.gap = round(gap);
      if (style.flexWrap !== 'nowrap') node.wraps = true;
      if (style.flexDirection.endsWith('reverse')) node.reversed = true;
    }
    if (node.lays && style.direction === 'rtl') node.rtl = true;
    if (free && above && !wrap && !node.edged && !node.filled && onlyHolds(el, style))
      loose.set(node, { clip, hidden: style.visibility === 'hidden' });
    if (wrap && wrap.tops.length > 1) {
      // A dialog that is open in it lies elsewhere.
      const own = wrap.tops.filter((top) => host.contains(top));
      const tops = own.length > 0 ? own : wrap.tops;
      node.box = aroundAll(tops.map((top) => boxOf(top.getBoundingClientRect())));
      const seen = clip ? meet(node.box, clip) : node.box;
      if (seen.w !== node.box.w || seen.h !== node.box.h) node.seen = seen;
      else delete node.seen;
    }
    return node;
  });
  return fitted(nodes, loose);
}

/** What opens something. A part that folds has a `data-state` too, but holds things of its own. */
const TRIGGER = 'button, a, span[data-state], [aria-haspopup]';

/** Whether an element shows nothing itself and only holds free ones together, as a group does. */
function onlyHolds(el: Element, style: CSSStyleDeclaration): boolean {
  if (el.localName !== 'div' || el.hasAttribute('class') || !(el instanceof HTMLElement))
    return false;
  const sized = [el.style.width, el.style.height].every((v) => v.endsWith('px'));
  if (!sized || style.overflow !== 'visible' || style.transform !== 'none') return false;
  const inside = [...el.childNodes].filter(
    (n) => n.nodeType !== Node.TEXT_NODE || n.nodeValue?.trim(),
  );
  return (
    inside.length > 0 &&
    inside.every(
      (n) =>
        n instanceof Element &&
        n.hasAttribute('data-dc-id') &&
        getComputedStyle(n).position === 'absolute',
    )
  );
}

/** The box around several. */
function aroundAll(boxes: Box[]): Box {
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return {
    x,
    y,
    w: round(Math.max(...boxes.map((b) => b.x + b.w)) - x),
    h: round(Math.max(...boxes.map((b) => b.y + b.h)) - y),
  };
}

/** What is known of a group before its box is worked out: what clips it, and whether it is hidden. */
interface Loose {
  clip: Box | null;
  hidden: boolean;
}

/** The boxes of `loose` groups as they are around what they hold, which can have moved or grown since. */
function fitted(nodes: LaidOut[], loose: Map<LaidOut, Loose>): LaidOut[] {
  // From the inside out, since a group can hold another.
  for (const node of [...nodes].reverse()) {
    const { clip, hidden } = loose.get(node) ?? {};
    if (hidden === undefined) continue;
    const boxes = nodes.filter((n) => n.parent === node.key).map((n) => n.box);
    const shown = boxes.filter((b) => b.w > 0 || b.h > 0);
    if (shown.length === 0) continue;
    const box = aroundAll(shown);
    node.holding = { x: round(box.x - node.box.x), y: round(box.y - node.box.y) };
    node.box = box;
    const seen = hidden ? { ...node.box, w: 0, h: 0 } : clip && meet(node.box, clip);
    if (seen && (seen.w !== node.box.w || seen.h !== node.box.h)) node.seen = seen;
    else delete node.seen;
  }
  return nodes;
}

/** The words the page looks for. */
let sought = '';

let told = '';
let waiting = 0;
/** Tell the page where everything is, soon, and only when something moved. */
function report(why?: unknown) {
  // Nobody works on an artboard that is recorded.
  if (camera) return;
  // What moves is measured where it ends, so arriving there changes nothing.
  if (!(why instanceof Event && why.type.endsWith('end'))) auditSoon();
  // A timer, not a frame: a browser draws no frames for an artboard that is out of view.
  waiting ||= window.setTimeout(() => {
    waiting = 0;
    const message: FromFrame = {
      type: 'layout',
      rev,
      nodes: measure(),
      inspected: inspecting.flatMap(inspect),
      ...(sought && { has: { words: sought, found: holding(sought, host, keyed()) } }),
      height: innerHeight,
    };
    const text = JSON.stringify(message);
    if (text === told) return;
    told = text;
    tell(message);
  }, 8);
}

const watcher = new MutationObserver(() => {
  changes++;
  reach();
  report();
});
watcher.observe(document, {
  attributes: true,
  characterData: true,
  childList: true,
  subtree: true,
});
new ResizeObserver(report).observe(document.documentElement);
for (const event of ['scroll', 'load', 'transitionend', 'animationend', 'resize'])
  addEventListener(event, report, { capture: true, passive: true });
// The window never hears that a picture has loaded.
document.addEventListener('load', report, { capture: true, passive: true });
void document.fonts.ready.then(report);
document.fonts.addEventListener('loadingdone', report);

// What the checker needs to know of the artboard as it is drawn.

/** The load that shows, when it is one that drew. */
let shows: number | null = null;
let audited = '';
let auditing = 0;
let idling = 0;
// Not every browser has these.
const idle = 'requestIdleCallback' in window;
const onceIdle = (run: () => void): number =>
  idle ? requestIdleCallback(run, { timeout: 1000 }) : window.setTimeout(run, 50);
const notIdle = (id: number) => (idle ? cancelIdleCallback(id) : clearTimeout(id));
let since = 0;
/** Since when a measurement waits for something to stand still. */
let waits = 0;
/** A browser may stop the time of an artboard that is out of view, and what moves there never arrives. */
const PATIENCE = 3000;
/** Measure once nothing has changed for a moment, or every now and then when something always does. */
function auditSoon() {
  since ||= Date.now();
  clearTimeout(auditing);
  notIdle(idling);
  auditing = window.setTimeout(
    () => {
      // All artboards share one thread, and drawing them goes first. One out of view may never be idle.
      idling = onceIdle(audit);
    },
    Math.max(0, Math.min(300, since + 2000 - Date.now())),
  );
}

function audit() {
  since = 0;
  // Words being typed and styles and kit values being tried are not the design.
  // One that is still loading is measured once it is drawn.
  const trial = document.getElementById('trial')!.textContent;
  if (coming || shows === null || retyping || written.length > 0 || shown.size > 0 || trial) {
    waits = 0;
    return;
  }
  waits ||= Date.now();
  if (moving() && Date.now() - waits < PATIENCE) return auditSoon();
  waits = 0;
  const below = belowEdge(measure(), innerHeight);
  const drawn = measured(keyed()).map((d) => (below > 0 ? { ...d, below } : d));
  // Showing the other theme for a moment changed nothing.
  watcher.takeRecords();
  const message: FromFrame = {
    type: 'audit',
    turn: shows,
    width: innerWidth,
    height: innerHeight,
    drawn,
  };
  const text = JSON.stringify(message);
  if (text === audited) return;
  audited = text;
  tell(message);
}

// Styles shown before they are written.

/** Each with its own style as it was. A long form that is tried takes a shorthand apart, so all of it is kept. */
const shown = new Map<HTMLElement, string>();

/** What stays in the place of an element whose copy is dragged: the page drags the element itself. */
const left = new Map<HTMLElement, Element>();

function leave(el: HTMLElement) {
  // A row is nothing outside of its table's own layout.
  if (left.has(el) || getComputedStyle(el).display.startsWith('table')) return;
  const twin = el.cloneNode(true) as HTMLElement;
  twin.style.cssText = shown.get(el) ?? el.style.cssText;
  // It is no element of the artboard, so nothing measures or finds it.
  for (const one of [twin, ...twin.querySelectorAll('[data-dc-id]')])
    one.removeAttribute('data-dc-id');
  twin.setAttribute('aria-hidden', 'true');
  // Before it is there, since it takes room until it is told not to.
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = el;
  el.before(twin);
  left.set(el, twin);
  if (['absolute', 'fixed'].includes(getComputedStyle(twin).position)) return;
  // One in the flow takes no room there, since the element still does.
  Object.assign(twin.style, {
    position: 'absolute',
    boxSizing: 'border-box',
    margin: '0',
    left: `${offsetLeft}px`,
    top: `${offsetTop}px`,
    width: `${offsetWidth}px`,
    height: `${offsetHeight}px`,
  });
}
function leaveNone() {
  for (const twin of left.values()) twin.remove();
  left.clear();
}

function preview(styles: Record<string, Record<string, string | null>>, copies = false) {
  for (const [key, set] of Object.entries(styles)) {
    const el = find(key);
    if (!el) continue;
    if (!shown.has(el)) shown.set(el, el.style.cssText);
    for (const [name, value] of Object.entries(set))
      (el.style as unknown as Record<string, string>)[name] = value ?? '';
    if (copies) leave(el);
  }
  if (!copies) leaveNone();
}

function settle() {
  for (const [el, before] of shown) el.style.cssText = before;
  shown.clear();
  leaveNone();
  redraw();
}

// Retyping text where it stands, in its own type.

interface Retyping {
  key: string;
  /** Which words of the element they are, when it holds more. */
  which: Which | null;
  el: HTMLElement;
  /** Puts back what was there, so React finds its own nodes again. */
  back: () => void;
  /** What the words belong to on the artboard. */
  outer: HTMLElement;
  text: string;
  /** The `dir` that it had then, which way it went, and whether its words did as well. */
  way: { own: string | null; rtl: boolean; said: boolean };
  /** What it was opened with, and how that looked. Null for words that all look alike. */
  start: Node[];
  own: Look;
  pieces: Record<string, Look>;
  bits: Bit[];
  /** Whether the person gave some of the words another look. */
  relooked: boolean;
  /** Whether typing replaces all of it. */
  all: boolean;
  /** Where on the artboard was pressed to open them. */
  at?: { x: number; y: number };
  /** Whether they had the keyboard. */
  typed: boolean;
  /** Whether the page heard of new words, and may have written them. */
  said: boolean;
  /** How many steps of the typing are taken back just now, for the browser to bring back. */
  undone: number;
  done: boolean;
  /** Whether the page has yet to say that the words are in the code, once they are done. */
  unwritten: boolean;
}
let retyping: Retyping | null = null;
/** The element whose words are one step to undo with putting it in. */
let joined: string | null = null;

/** The innermost element that holds all the words of `el`: a button's label, say. */
function wordsIn(el: HTMLElement): HTMLElement {
  const holding = [...el.children].filter((c) => c.textContent?.trim());
  const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim());
  return !own && holding.length === 1 && holding[0] instanceof HTMLElement
    ? wordsIn(holding[0])
    : el;
}

/** Words that were typed before the ones that are open. They stay on show until a version that has them is
 * drawn, as the cells of a table do while the person goes on from one to the next. */
let written: Retyping[] = [];

/** What React made is there again: the last that was opened goes first, since it can be on an earlier one. */
function restore() {
  if (!retyping && written.length === 0) return;
  retyping?.back();
  for (const one of written.reverse()) one.back();
  retyping = null;
  written = [];
  redraw();
}

/** The open words were not changed, so only those are as they were. */
function closeUnchanged() {
  retyping?.back();
  retyping = null;
  redraw();
}

/** Others are opened now, and the ones before stay as they were typed. */
function setAside() {
  if (retyping?.done) written.push(retyping);
  retyping = null;
}

/** Take away new words that were not kept. Words still open for typing belong to the person. `key` says whose
 * they were, when others can be open by now. */
function putBack(key?: string, saved?: string) {
  // Others are saved than the last that were typed, whose words are not in any version yet.
  if (saved !== undefined && retyping?.unwritten && retyping.key !== saved) return;
  if (key !== undefined && retyping?.key !== key) {
    const at = written.findLastIndex((w) => w.key === key);
    if (at >= 0) written.splice(at, 1)[0]!.back();
    return redraw();
  }
  if (!retyping?.done) return;
  retyping.unwritten = false;
  // Those before it are still being saved.
  if (key !== undefined && !coming) return closeUnchanged();
  // A newer version is on its way, or waited for the words, and takes their place itself.
  if (!coming) restore();
  else if (coming === held) void load(held);
}

/** Where everything around the open words was scrolled to. A browser scrolls to the caret, also where nobody
 * can scroll, such as the artboard itself. */
let places: [Element, number, number][] = [];
function keepPlaces(el: Element) {
  putPlacesBack();
  places = [];
  for (let at = el.parentElement; at; at = at.parentElement)
    places.push([at, at.scrollLeft, at.scrollTop]);
}
function putPlacesBack() {
  for (const [at, x, y] of places) {
    const { overflowX, overflowY } = getComputedStyle(at);
    // A list that scrolls goes along, and stays where the person left it.
    const own = /auto|scroll/.test(overflowX + overflowY) && at !== document.scrollingElement;
    if (!own && (at.scrollLeft !== x || at.scrollTop !== y))
      at.scrollTo({ left: x, top: y, behavior: 'instant' });
  }
}
addEventListener('scroll', putPlacesBack, { capture: true, passive: true });

/** The words in `el` as they are written: spaces run together, and lines stay lines. */
const typed = (el: Node): string =>
  linesOf(el)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
/** For free words that have no width of their own: see `LaidOut`. */
function hugging(el: HTMLElement): LaidOut['hugs'] {
  const said = el.computedStyleMap?.();
  const auto = (name: 'width' | 'left' | 'right') =>
    (said?.get(name)?.toString() ?? (el.style[name] || 'auto')) === 'auto';
  if (!auto('width') || (!auto('left') && !auto('right'))) return undefined;
  const { display, whiteSpace, width } = getComputedStyle(el);
  if (display !== 'block') return undefined;
  const range = document.createRange();
  range.selectNodeContents(el);
  // Letters of two sizes in one line end at about the same height. Lines that are close together overlap.
  let [lines, last] = [0, -Infinity];
  for (const r of [...range.getClientRects()].sort((a, b) => a.bottom - b.bottom)) {
    if (r.width === 0) continue;
    if (r.bottom > last + r.height / 2) lines += 1;
    last = r.bottom;
  }
  const written = /^(pre|break)/.test(whiteSpace)
    ? linesOf(el)
        .split('\n')
        .filter((line) => line.trim()).length
    : 1;
  const whole = lines <= written + el.querySelectorAll('br').length;
  const holder = el.offsetParent ?? document.documentElement;
  return {
    width: whole ? 'max-content' : Math.ceil(parseFloat(width)),
    room: holder.clientWidth - el.offsetLeft - el.offsetWidth,
  };
}
/** A browser makes a new line with a sign for it or with an element. */
const linesOf = (el: Node): string =>
  [...el.childNodes]
    .map((n) => (n.nodeName === 'BR' ? '\n' : (n.nodeValue ?? linesOf(n))).replace(/\r\n?/g, '\n'))
    .join('');

/** Words as they are compared: however they are spaced. */
const plainly = (words: string) => words.replace(/\s+/g, ' ').trim();

/** Something that shows words of an element, and where. */
interface Shown {
  node: Text | HTMLElement;
  words: string;
  boxes: DOMRect[];
  /** The element in the line that they stand in. */
  piece?: HTMLElement | undefined;
}

/** Whether an element goes along in its line, and is not laid out as a thing of its own. */
const goesAlong = (el: Element) => {
  const { display, position, float } = getComputedStyle(el);
  return display === 'inline' && /static|relative/.test(position) && float === 'none';
};
const pieceIds = (said: Said[]): string[] =>
  said.flatMap((s) => (typeof s === 'string' ? [] : [s.id]));

/** The words that `outer` draws itself, without those of other elements of the artboard in it. Those in
 * `line` go along with them. */
function ownWords(outer: HTMLElement, line: string[]): Shown[] {
  const found: Shown[] = [];
  const look = (el: Element, piece?: HTMLElement) => {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const words = plainly(el.value || el.placeholder);
      if (words && !piece) found.push({ node: el, words, boxes: [el.getBoundingClientRect()] });
      return;
    }
    for (const node of el.childNodes) {
      if (node instanceof Element) {
        if (piece || !node.hasAttribute('data-dc-id')) look(node, piece);
        else if (node instanceof HTMLElement && line.includes(node.dataset.dcId!))
          if (goesAlong(node)) look(node, node);
      } else if (node instanceof Text && node.data.trim()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const boxes = [...range.getClientRects()];
        // What only a screen reader says has no place to type.
        if (boxes.some((b) => b.width > 1 && b.height > 1))
          found.push({ node, words: plainly(node.data), boxes, piece });
      }
    }
  };
  look(outer);
  return found;
}

const farFrom = ({ boxes }: Shown, { x, y }: { x: number; y: number }) =>
  Math.min(
    ...boxes.map((b) =>
      Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)),
    ),
  );

/** Words that are meant: which they are in the code, and what shows them. */
interface Meant {
  which: Which;
  nodes: ChildNode[];
}

/** Which words of `outer` are meant, and what they are in the code. */
function meant(
  outer: HTMLElement,
  { lines, settings, parts, bare }: Among,
  at?: { x: number; y: number },
  asked?: string,
): Meant | { setting: string } | 'code' | 'nothing' | 'apart' {
  const all = ownWords(outer, lines.flatMap(pieceIds));
  const own = all.filter((o) => !o.piece);
  const texts = lines.flatMap((said, line) =>
    said.flatMap((text, unit) => (typeof text === 'string' ? { text, line, unit } : [])),
  );
  const runOf = (one: Shown) => {
    if (!(one.node instanceof Text) || one.piece) return -1;
    // The same words twice are told apart by their order, unless code works out some of them.
    const same = own.filter((o) => o.words === one.words);
    const runs = texts.flatMap((t, i) => (plainly(t.text) === one.words ? i : []));
    return same.length > runs.length ? -1 : runs[same.indexOf(one)]!;
  };
  const partOf = (one: Shown) => {
    if (!(one.node instanceof Text) || one.piece) return undefined;
    const same = own.filter((o) => o.words === one.words);
    const all = Object.keys(parts).filter((part) => plainly(parts[Number(part)]!) === one.words);
    return same.length > all.length ? undefined : all[same.indexOf(one)];
  };
  const settingOf = (one: Shown) =>
    one.piece
      ? undefined
      : Object.keys(settings).find((name) => plainly(settings[name]!) === one.words);
  const near = at && [...all].sort((a, b) => farFrom(a, at) - farFrom(b, at))[0];
  const pressed = asked === undefined ? near : all.find((o) => o.piece?.dataset.dcId === asked);
  if (asked !== undefined && !pressed) return 'apart';
  const found =
    pressed ?? own.find((o) => runOf(o) >= 0) ?? own.find(partOf) ?? own.find(settingOf);
  // Every word of it can have a look of its own.
  const one = found ?? (bare ? all.find((o) => o.piece) : undefined);
  if (!one) {
    // What is empty in the data has no words to find, and gets a place for them.
    const [empty, more] = Object.keys(parts).filter((part) => !parts[Number(part)]);
    if (
      own.length > 0 ||
      empty === undefined ||
      more !== undefined ||
      outer.querySelector('[data-dc-id]')
    )
      return own.length > 0 ? 'code' : 'nothing';
    const node = document.createTextNode('');
    wordsIn(outer).append(node);
    return { which: { part: Number(empty) }, nodes: [node] };
  }
  const run = one.piece ? null : texts[runOf(one)];
  if (run) return lineAt(one.node as Text, lines, run.line, run.unit);
  if (one.piece) {
    const id = one.piece.dataset.dcId!;
    const line = lines.findIndex((said) => pieceIds(said).includes(id));
    const unit = lines[line]!.findIndex((s) => typeof s !== 'string' && s.id === id);
    const words = lineAt(one.piece, lines, line, unit);
    // Alone it is a text of its own.
    return asked !== undefined && words.nodes.length < 2 ? 'apart' : words;
  }
  const part = partOf(one);
  if (part) return { which: { part: Number(part) }, nodes: [one.node as Text] };
  const setting = settingOf(one);
  return setting ? { setting } : 'code';
}

/** All of a line around one of its parts that is drawn as such. */
function lineAt(node: ChildNode, lines: Said[][], line: number, unit: number): Meant {
  const said = lines[line]!;
  const is = (s: Said | undefined, n: ChildNode | null) =>
    s !== undefined &&
    !!n &&
    (typeof s === 'string'
      ? n instanceof Text && plainly(n.data) === plainly(s)
      : n instanceof HTMLElement && n.dataset.dcId === s.id && goesAlong(n));
  const nodes = [node];
  let [first, last] = [unit, unit];
  while (is(said[first - 1], nodes[0]!.previousSibling)) {
    nodes.unshift(nodes[0]!.previousSibling as ChildNode);
    first--;
  }
  while (is(said[last + 1], nodes.at(-1)!.nextSibling)) {
    nodes.push(nodes.at(-1)!.nextSibling as ChildNode);
    last++;
  }
  return { which: { line, skip: [first, said.length - 1 - last] }, nodes };
}

/** Put the words of one text in an element of their own, which can be typed in. */
function apart(nodes: ChildNode[]): { el: HTMLElement; back: () => void } {
  const parent = nodes[0]!.parentElement!;
  // With elements in it, a line that is all there is stays where it is laid out.
  if (nodes.length > 1 && parent.childNodes.length === nodes.length)
    return { el: parent, back: () => parent.replaceChildren(...nodes) };
  const el = document.createElement('dc-words');
  const all = nodes.map((n) => n.textContent).join('');
  const [, before, after] = /^(\s*)[^]*?(\s*)$/.exec(all)!;
  const around = [document.createTextNode(before!), el, document.createTextNode(after!)];
  nodes[0]!.before(...around);
  el.append(...nodes);
  const back = () => {
    if (around[0]!.parentNode) around[0]!.replaceWith(...nodes);
    for (const one of around) one.remove();
  };
  return { el, back };
}

/** Whether some words are bold, italic or underlined, as they are drawn. */
function lookOf(el: Element | null, outer: Element): Look {
  if (!el) return { bold: false, italic: false, underline: false };
  const { fontWeight, fontStyle } = getComputedStyle(el);
  // A line under an element goes on under the words in it.
  let underline = false;
  for (let at: Element | null = el; at && !underline; at = at === outer ? null : at.parentElement)
    underline = getComputedStyle(at).textDecorationLine.includes('underline');
  return { bold: Number(fontWeight) >= 600, italic: /italic|oblique/.test(fontStyle), underline };
}

/** The texts in `el`, and its line breaks, in their order. */
function* textsIn(el: Node): Generator<Text | HTMLBRElement> {
  for (const n of el.childNodes)
    if (n instanceof Text || n instanceof HTMLBRElement) yield n;
    else yield* textsIn(n);
}

/** The words that are open, spaced as `typed` has them, with how they look. */
function bitsOf(el: HTMLElement, outer: Element): Bit[] {
  const from = [...textsIn(el)].map((n): Bit => {
    const around: string[] = [];
    let link: HTMLElement | null = null;
    for (let at = n.parentElement; at && at !== el; at = at.parentElement)
      if (at.dataset.dcPiece) around.unshift(at.dataset.dcPiece);
      else if (at.localName === 'a' && at.hasAttribute('href')) link = at;
    const text = n instanceof Text ? n.data.replace(/\r\n?/g, '\n') : '\n';
    const look = lookOf(n.parentElement, outer);
    if (!link) return { text, in: around, look };
    // The line that a browser draws under a link is not a look of its words.
    look.underline = lookOf(link.parentElement, outer).underline;
    return { text, in: around, look, link: link.getAttribute('href')! };
  });
  const letters: { letter: string; of: Bit }[] = [];
  for (const of of from)
    for (const letter of of.text.split('')) {
      const before = letters.at(-1)?.letter;
      if (letter === '\n') {
        if (before === ' ') letters.pop();
        if (letters.length > 0) letters.push({ letter, of });
      } else if (letter.trim()) letters.push({ letter, of });
      else if (before?.trim()) letters.push({ letter: ' ', of });
    }
  while (letters.length > 0 && !letters.at(-1)!.letter.trim()) letters.pop();
  const bits: Bit[] = [];
  const alike = (a: Bit, b: Bit) =>
    JSON.stringify([a.in, a.look, a.link]) === JSON.stringify([b.in, b.look, b.link]);
  for (const { letter, of } of letters) {
    const last = bits.at(-1);
    if (last && alike(last, of)) last.text += letter;
    else bits.push({ ...of, text: letter });
  }
  return bits;
}

/** The bits of words that go on from others: what is still there looks as it did, and what is new as the
 * last of that. Without `keeps` nothing is still there. */
function goingOn(bits: Bit[], words: string, keeps: boolean): Bit[] {
  const [from] = bits;
  if (!from) return [];
  if (!keeps) return [{ ...from, text: words }];
  const out: Bit[] = [];
  let left = words;
  for (const bit of bits) {
    let same = 0;
    while (same < bit.text.length && bit.text[same] === left[same]) same++;
    if (same > 0) out.push({ ...bit, text: bit.text.slice(0, same) });
    left = left.slice(same);
    if (same < bit.text.length) break;
  }
  if (left && out.length === 0) return [{ ...from, text: left }];
  if (left) out.at(-1)!.text += left;
  return out;
}

/** The words of a line to type in: copies, so that what React made stays as it is. */
function copied(nodes: ChildNode[], pre: boolean): Node[] {
  const holder = document.createElement('div');
  holder.append(...nodes.map((n) => n.cloneNode(true)));
  // While they are typed in they are no elements of the artboard.
  for (const el of holder.querySelectorAll<HTMLElement>('[data-dc-id]')) {
    el.dataset.dcPiece = el.dataset.dcId;
    delete el.dataset.dcId;
  }
  const texts = [...textsIn(holder)].filter((n) => n instanceof Text);
  if (!pre) {
    let space = true;
    for (const text of texts) {
      text.data = text.data.replace(/\s+/g, ' ');
      if (space) text.data = text.data.trimStart();
      if (text.data) space = text.data.endsWith(' ');
    }
  }
  const last = texts.findLast((t) => t.data.trim());
  if (last) last.data = last.data.trimEnd();
  return [...holder.childNodes];
}

/** The words as they are told to the page when they do not all look alike. */
function letteredNow(): Lettered | undefined {
  if (!retyping) return undefined;
  const { el, outer, own, pieces, relooked, which } = retyping;
  if (which?.part !== undefined || (!relooked && Object.keys(pieces).length === 0))
    return undefined;
  return { bits: bitsOf(el, outer), own, pieces, changed: relooked };
}

function retype(
  key: string,
  all: boolean,
  among?: Among,
  at?: { x: number; y: number },
  piece?: string,
  /** Whether what was typed for it before is to be kept until it is drawn. */
  fresh = false,
  /** Its words, when it has only those. */
  says?: string,
) {
  finish('leave');
  giveUp('leave');
  handing = false;
  setAside();
  const outer = find(key);
  if (!outer) {
    // One that was only just made may not be drawn yet. What is typed for it is kept until it is.
    if (!fresh) return tell({ type: 'retyped', key, text: null, was: '', how: 'leave' });
    awaiting = key;
    // What waited for the words before can be what draws it.
    if (held) void load(held);
    return tellAwaited();
  }
  const found = among && meant(outer, among, at, piece);
  if (found && (typeof found === 'string' || !('which' in found)))
    return tell({ type: 'retyped', key, text: null, was: '', how: 'leave', instead: found });
  // A component can show more than its words, such as a badge. That stays as it is.
  const only =
    says !== undefined && plainly(wordsIn(outer).textContent) !== plainly(says)
      ? ownWords(outer, []).find((o) => o.node instanceof Text && o.words === plainly(says))
      : undefined;
  const { el, back: whole } =
    found || only ? apart(found ? found.nodes : [only!.node]) : { el: wordsIn(outer), back: null };
  keepPlaces(el);
  const nodes = [...el.childNodes];
  const styles = new Map([[el, el.style.cssText]]);
  for (let at = el; at !== outer && at.parentElement;) {
    at = at.parentElement;
    styles.set(at, at.style.cssText);
  }
  const back = () => {
    for (const [one, was] of styles) one.style.cssText = was;
    if (whole) whole();
    else el.replaceChildren(...nodes);
  };
  // A line break in the code is a space on the artboard, unless the style keeps it.
  const shown = getComputedStyle(el).whiteSpace;
  const pre = /^(pre|break-spaces)/.test(shown);
  const text = pre ? typed(el) : typed(el).replace(/\n+/g, ' ');
  const rich = !!found && found.nodes.length > 1;
  const start = rich ? copied(found.nodes, pre) : [document.createTextNode(text)];
  retyping = {
    key,
    which: found ? found.which : null,
    el,
    back,
    outer,
    text,
    way: {
      own: outer.getAttribute('dir'),
      rtl: getComputedStyle(outer).direction === 'rtl',
      said: isRtl(outer.textContent),
    },
    start,
    own: lookOf(el, outer),
    pieces: {},
    bits: [],
    relooked: false,
    all,
    at,
    typed: false,
    said: false,
    undone: 0,
    done: false,
    unwritten: false,
  };
  opened = Infinity;
  reachable(true);
  // The page needs to know where they are, so that everything beside them is its own.
  if (found) report();
  el.style.whiteSpace = shown === 'nowrap' ? 'pre' : 'pre-wrap';
  refill(retyping);
  for (const one of el.querySelectorAll<HTMLElement>('[data-dc-piece]'))
    retyping.pieces[one.dataset.dcPiece!] = lookOf(one, outer);
  retyping.bits = bitsOf(el, outer);
  // Words from data all look alike.
  el.contentEditable = found?.which.part === undefined ? 'true' : 'plaintext-only';
  el.dataset.dcRetyping = '';
  el.setAttribute('role', 'textbox');
  el.setAttribute('aria-label', 'Text');
  // The browser lets no frame take the keyboard that was not given it, and complains when one tries.
  if (document.hasFocus()) type(el, all, at);
  else
    setTimeout(() => {
      if (retyping?.el === el && !retyping.done && document.activeElement !== el) type(el, all, at);
    }, LATE);
}

/** Turn the open element the way its words go: from the right when their first letter does. Gives the `dir`
 * that says so. One that somebody chose against its words stays. */
function turned(words = retyping!.outer.textContent): string | null {
  const { outer, way } = retyping!;
  const rtl = isRtl(words);
  let dir = way.own;
  if (dir === 'auto') {
    outer.style.direction = rtl ? 'rtl' : 'ltr';
    return dir;
  }
  if (rtl && !way.rtl && !(way.own && way.said)) dir = 'rtl';
  else if (!rtl && way.own === 'rtl' && way.said && /\p{Alphabetic}/u.test(words)) dir = null;
  outer.style.direction = dir ?? (way.own ? 'ltr' : way.rtl ? 'rtl' : 'ltr');
  return dir;
}

/** Put the words there as they were opened. */
const refill = ({ el, start }: Retyping) =>
  el.replaceChildren(...start.map((n) => n.cloneNode(true)));

/** How many letters of `el` are before a place in it. */
function lettersBefore(el: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.setStart(el, 0);
  range.setEnd(node, offset);
  return range.toString().length;
}
/** The place in `el` after so many letters. Between two elements it is in the `next` one or the last. */
function placeAfter(el: HTMLElement, letters: number, next = false): [Node, number] {
  let left = letters;
  let last: [Node, number] = [el, 0];
  for (const n of textsIn(el)) {
    if (!(n instanceof Text)) continue;
    if (left < n.data.length || (left === n.data.length && !next)) return [n, left];
    left -= n.data.length;
    last = [n, n.data.length];
  }
  return last;
}

/** How many milliseconds the keyboard may take to arrive from the page. */
const LATE = 500;

/**
 * What was typed for the words that are open, or are about to be: first what the page heard, since the
 * keyboard only then came here, and then what was heard here. They are kept apart for as long as a key from
 * the page can still be on its way, since those that are heard here can overtake it.
 */
let first: { page: string[]; here: string[] } = { page: [], here: [] };
/** Until when that is so. */
let until = 0;
/** When the words that are open got the keyboard. Until they have it, that is still to come. */
let opened = -Infinity;
/** The words as they were before all that, up to where they are typed, and those after it. */
let base = '';
let after = '';
/** Keys that came here before the page said which words to open. */
let early: string[] = [];
/** When Escape came after those, which is what the words are to end with. */
let ended = -Infinity;
/** How long, in milliseconds, the page may take to say which words that was for. */
const OPENS = 3000;
const forgetEarly = () => {
  early = [];
  ended = -Infinity;
};
/** When Tab left a cell, whose next one the page is about to open. Every key is for that until then. */
let going = -Infinity;
const isGoing = () => performance.now() - going < OPENS;
const forgetUnlessGoing = () => isGoing() || forgetEarly();
addEventListener('focus', forgetUnlessGoing);
addEventListener('blur', forgetUnlessGoing);

/** An element that is not drawn yet, whose words are to be open once it is. */
let awaiting: string | null = null;

/** Tell the page what was typed for it so far, so that leaving the page loses nothing. */
function tellAwaited() {
  const text = wordsOf([...first.page, ...first.here]);
  if (awaiting) tell({ type: 'typing', key: awaiting, text, undrawn: true });
}

/** Stop waiting for it. What was typed is written into the code all the same. */
function giveUp(how: 'keys' | 'leave') {
  if (!awaiting) return;
  const key = awaiting;
  awaiting = null;
  const text = wordsOf([...first.page, ...first.here]).trim() || null;
  tell({ type: 'retyped', key, text, was: '', how });
  if (how === 'keys') handOver();
  else handing = false;
}
addEventListener('blur', () => giveUp('leave'));

/** Open the words that wait for their element, once it is drawn. */
function openAwaited() {
  if (!awaiting || !find(awaiting)) return;
  const key = awaiting;
  awaiting = null;
  retype(key, true);
}

/** Type a key into the words that have the keyboard. */
function stroke(key: string) {
  if (key === 'Backspace') document.execCommand('delete');
  else if (key === 'Enter') document.execCommand('insertLineBreak');
  else document.execCommand('insertText', false, key);
}

/** Take the words as they are from now on. */
function settleKeys() {
  // Before they have the keyboard, what was typed is not in them yet.
  if (document.activeElement !== retyping?.el) return;
  first = { page: [], here: [] };
  until = 0;
}

/** Type words where the caret is. */
function put(text: string) {
  text.split('\n').forEach((line, i) => {
    if (i > 0) document.execCommand('insertLineBreak');
    if (line) document.execCommand('insertText', false, line);
  });
}

/** Put `before` and `after` in place of all the words, to go on between them. */
function write(el: HTMLElement, before: string, after: string) {
  if (retyping && Object.keys(retyping.pieces).length > 0) {
    // The words keep how they look, and all keys are pressed anew.
    refill(retyping);
    if (retyping.all) getSelection()?.selectAllChildren(el);
    else getSelection()?.collapse(...placeAfter(el, base.length));
    for (const key of [...first.page, ...first.here]) if (key !== 'Enter' || typed(el)) stroke(key);
    return;
  }
  const text = before + after;
  getSelection()?.selectAllChildren(el);
  if (!text) document.execCommand('delete');
  else put(text);
  // The browser steps over a whole sign, such as a flag, which can be several letters in the code.
  for (const _ of new Intl.Segmenter().segment(after))
    getSelection()?.modify('move', 'backward', 'character');
}

/** Take a key for the open words that was heard on the page or here. */
function press(key: string, from: 'page' | 'here') {
  // Tab left a cell, and the next one is not open yet.
  if (isGoing() && !awaiting && (!retyping || retyping.done)) return void early.push(key);
  if (key === 'Escape') {
    giveUp('keys');
    return finish('keys');
  }
  if (key === 'Tab' || key === 'Shift+Tab') {
    giveUp('keys');
    return finish('keys', onwards(key === 'Tab' ? 1 : -1));
  }
  if (!retyping || retyping.done) {
    if (awaiting) first[from].push(key);
    return tellAwaited();
  }
  const { el } = retyping;
  const open = document.activeElement === el;
  if (open && performance.now() > until) first = { page: [], here: [] };
  const overtaken = from === 'page' && first.here.length > 0;
  first[from].push(key);
  if (!open) return;
  if (overtaken) write(el, wordsOf([...first.page, ...first.here], base), after);
  else if (key !== 'Enter' || typed(el)) stroke(key);
}

/** How many of the letters of `el` are before a place on the artboard, or null when it is not on them. */
function lettersTo(el: HTMLElement, at?: { x: number; y: number }): number | null {
  if (!at || !el.textContent) return null;
  const found = document.caretPositionFromPoint?.(at.x, at.y);
  const range = found ? null : document.caretRangeFromPoint?.(at.x, at.y);
  const node = found?.offsetNode ?? range?.startContainer;
  if (!(node instanceof Text) || !el.contains(node)) return null;
  return lettersBefore(el, node, found?.offset ?? range!.startOffset);
}

/** Put the keyboard in `el`: with all its words selected, or at the place that was pressed. */
function type(el: HTMLElement, all: boolean, at?: { x: number; y: number }) {
  const upTo = all ? null : lettersTo(el, at);
  el.focus({ preventScroll: true });
  if (retyping) retyping.typed = true;
  const range = document.createRange();
  range.selectNodeContents(el);
  if (upTo !== null) range.setEnd(...placeAfter(el, upTo));
  if (!all) range.collapse(false);
  const selection = getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  // As if it were typed here, so that it undoes and is told as the rest is.
  const now = typed(el);
  base = all ? '' : now.slice(0, upTo ?? undefined);
  after = all || upTo === null ? '' : now.slice(upTo);
  const keys = [...first.page, ...first.here];
  const words = wordsOf(keys, base);
  if (keys.length > 0 && (words || !all)) write(el, words, after);
  until = performance.now() + LATE;
  opened = performance.now();
}

// The page gives the frame the keyboard on another way than its messages come, so it may arrive after
// the words were opened, and it then lands on the body.
addEventListener('focus', () => {
  if (retyping && !retyping.done && document.activeElement !== retyping.el)
    type(retyping.el, retyping.all, retyping.at);
});

/** Whether the page is about to take the keyboard back. What is pressed until then is meant for it. */
let handing = false;
/** How long that may take. The page takes no key for longer either. */
const HANDING = 5000;
let handingEnds: number | undefined;
function handOver() {
  handing = true;
  clearTimeout(handingEnds);
  handingEnds = window.setTimeout(handedOver, HANDING);
}
addEventListener('blur', handedOver);
/** The page has the keyboard, so no more keys come from here for it. */
function handedOver() {
  // Not before those that wait.
  if (late) return void (late.left = true);
  if (handing) tell({ type: 'handed' });
  handing = false;
}

/** Give a key to the page. An artboard's own code can make key events too, and those stay here. */
function hand(e: KeyboardEvent) {
  if (!e.isTrusted) return;
  e.preventDefault();
  e.stopPropagation();
  tell({ type: 'key', press: e.type as 'keydown' | 'keyup', ...keyOf(e) });
}
const keyOf = ({ key, code, ctrlKey, metaKey, altKey, shiftKey, repeat }: KeyboardEvent) => ({
  key,
  code,
  ctrlKey,
  metaKey,
  altKey,
  shiftKey,
  repeat,
});

/** While nobody types here the canvas has the pointer, and nothing here is under it. */
const away = new CSSStyleSheet();
away.replaceSync('*, *::before, *::after { pointer-events: none !important; }');
/**
 * Let go of the pointer after typing, or get it back. A browser does not tell a frame that the pointer left
 * for the page, so what was under it last would keep its hover look, and be measured with it.
 */
function reachable(can: boolean) {
  const others = document.adoptedStyleSheets.filter((sheet) => sheet !== away);
  document.adoptedStyleSheets = can ? others : [...others, away];
  if (can) return;
  // Only a new layout makes a browser look again at what is under the pointer.
  const nudge = document.createElement('dc-nudge');
  nudge.style.cssText = 'position: fixed; width: 1px; height: 1px; visibility: hidden';
  document.documentElement.append(nudge);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      nudge.remove();
      report();
    }),
  );
}

/** Tab goes on in the next cell of a table. Anywhere else it only ends the words. */
const onwards = (by: 1 | -1) => (retyping?.el.closest('td, th') ? by : undefined);

function finish(how: 'keys' | 'leave', on?: 1 | -1) {
  if (!retyping || retyping.done) return;
  const { el, outer, key, text, said, which, relooked, bits, all } = retyping;
  const lettered = letteredNow();
  retyping.done = true;
  reachable(false);
  const waiting = [...first.page, ...first.here];
  // Without the keyboard, what was typed never came into them.
  const now =
    retyping.typed || waiting.length === 0
      ? typed(el)
      : wordsOf(waiting, retyping.all ? '' : typed(el)) || typed(el);
  first = { page: [], here: [] };
  const dir = turned(outer.textContent.replace(el.textContent, () => now));
  // Emptied, they get back what they were.
  if (lettered && !now) lettered.bits = bits;
  else if (lettered && !retyping.typed && waiting.length > 0)
    lettered.bits = goingOn(all ? bits.slice(0, 1) : bits, now, !all);
  el.removeAttribute('contenteditable');
  el.removeAttribute('role');
  el.removeAttribute('aria-label');
  delete el.dataset.dcRetyping;
  getSelection()?.removeAllRanges();
  putPlacesBack();
  places = [];
  const changed =
    now !== text || (relooked && JSON.stringify(lettered?.bits) !== JSON.stringify(bits));
  // New words stay on show until the artboard is drawn again with them written.
  if (changed) retyping.unwritten = true;
  else closeUnchanged();
  const told = changed || said ? now : null;
  tell({ type: 'retyped', key, text: told, was: text, lettered, how, on, ...which, dir });
  // What is typed on the way to the next cell is kept for that.
  if (how === 'keys' && !on) handOver();
  else handing = false;
  if (on) going = performance.now();
  // What waited has the words as they were a moment ago. With new ones, the page says when to draw it.
  if (held && !changed) void load(held);
}

addEventListener('focusout', (e) => {
  if (retyping && e.target === retyping.el) finish('leave');
});
addEventListener(
  'pointerdown',
  (e) => {
    settleKeys();
    // The page has everything beside the words, but for the moment until it knows where they are. The keys
    // go back to it all the same.
    const open = !!retyping && !retyping.done;
    if (spots || (open && retyping!.el.contains(e.target as Node))) return;
    if (open || awaiting || document.hasFocus()) e.preventDefault();
    if (!late && open && performance.now() > opened + LATE) return finish('keys');
    if (e.isTrusted && !late && pressedBeside(e)) return;
    // Between two cells the keys are kept for the next one, so there it ends nothing.
    if (!e.isTrusted || (!isOpen() && (isGoing() || !document.hasFocus()))) return;
    // What the page heard for the words can still be on its way, so they end once it says that all is here.
    const asked = !!late;
    late ??= { since: performance.now(), all: [] };
    late.all.push({ press: e, open });
    if (!asked) tell({ type: 'beside' });
    else late.again = true;
  },
  true,
);

/** Presses that may be beside the words, and the keys since the first, in their order. They wait for the page to
 * say that all it heard for the words before is here. `again` is for a press after it was asked. */
let late: {
  since: number;
  again?: boolean;
  /** Whether the page got the keyboard meanwhile. */
  left?: boolean;
  all: ({ press: PointerEvent; open: boolean } | KeyboardEvent)[];
} | null = null;
const isOpen = () => !!awaiting || (!!retyping && !retyping.done);
function keepLate(e: KeyboardEvent) {
  // A page that only shows the artboard does not answer.
  if (late && !isOpen() && performance.now() - late.since > OPENS) late = null;
  if (!late || !e.isTrusted) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  late.all.push(e);
  return true;
}
/** All is here. A press reaches an artboard only once the page has opened words in it, so it came after that. */
function heardAll() {
  if (!late) return;
  if (late.again) {
    late.again = false;
    return tell({ type: 'beside' });
  }
  let ended = false;
  for (const one of late.all)
    if ('press' in one) {
      const { press: at, open } = one;
      // Before the words were open here nothing was under the pointer, so only now it shows whether they were.
      const on = open ? null : document.elementFromPoint(at.clientX, at.clientY);
      if (retyping && !retyping.done && retyping.el.contains(on)) continue;
      if (!isOpen() && isGoing() && !pressedBeside(at)) continue;
      giveUp('keys');
      finish('keys');
      ended = true;
    } else if (isOpen()) {
      if (one.type === 'keydown') pressLate(one);
    } else if (ended || handing) hand(one);
    else if (one.type === 'keydown') pressLate(one);
  const { left } = late;
  late = null;
  if (left && !document.hasFocus()) handedOver();
}
/** Press a key that waited, as if it came now. Left out are those that only the browser can
 * press, such as to paste. At once they would change words that the press was to end. */
function pressLate(e: KeyboardEvent) {
  const open = !!retyping && !retyping.done;
  if (open && (pressed(e, 'Mod-Enter') || pressed(e, FIND))) {
    finish('keys');
    return pressed(e, FIND) ? hand(e) : undefined;
  }
  const does = pressed(e, UNDO) ? 'undo' : e.key === 'Delete' ? 'forwardDelete' : null;
  if (open && does) {
    settleKeys();
    return void document.execCommand(does);
  }
  const key = typing(e) ?? movingOn(e, true);
  const lettered = LETTERS.find(([keys]) => pressed(e, keys));
  if (key && !isOpen()) early.push(key);
  else if (key) press(key, 'here');
  else if (lettered) letter(lettered[1]);
  else if (open && pressed(e, 'Mod-A')) {
    settleKeys();
    getSelection()?.selectAllChildren(retyping!.el);
  }
}
// A click in the words only puts the caret there. A label around them would press what it belongs to.
addEventListener(
  'click',
  (e) => {
    if (!retyping || retyping.done || !retyping.el.contains(e.target as Node)) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);
/** Where the open words are marked, in letters from their start, or null when none are. */
function markedNow(): { from: number; to: number; range: Range } | null {
  const selection = getSelection();
  if (!retyping || retyping.done || !selection || selection.rangeCount === 0) return null;
  const { el } = retyping;
  const range = selection.getRangeAt(0);
  if (!el.contains(range.commonAncestorContainer)) return null;
  const from = lettersBefore(el, range.startContainer, range.startOffset);
  const all = range.toString();
  // The spaces beside a word are not part of it.
  const lead = all.length - all.trimStart().length;
  if (!all.trim()) return { from, to: from, range };
  return { from: from + lead, to: from + lead + all.trim().length, range };
}
function mark(el: HTMLElement, from: number, to: number) {
  const [start, end] = [placeAfter(el, from, true), placeAfter(el, to)];
  getSelection()?.setBaseAndExtent(...start, ...end);
}
/** Whether something is marked that is not all of the words. */
function some(marked: { from: number; to: number }): boolean {
  const all = retyping?.el.textContent ?? '';
  const outside = all.slice(0, marked.from) + all.slice(marked.to);
  return marked.to > marked.from && !!outside.trim();
}

const LETTERS: [string, Lettering][] = [
  ['Mod-B', 'bold'],
  ['Mod-I', 'italic'],
  ['Mod-U', 'underline'],
];
/** Make the marked words bold, italic or underlined, or what is typed next when none are. */
function letter(what: Lettering) {
  if (!retyping || retyping.done) return;
  settleKeys();
  const { key, el, outer, which } = retyping;
  const marked = markedNow();
  if (!marked) return;
  if (which?.part !== undefined) return tell({ type: 'lettered', key, what, some: some(marked) });
  const picks = marked.to > marked.from;
  if (picks) mark(el, marked.from, marked.to);
  document.execCommand('styleWithCSS', false, 'true');
  if (what === 'underline' && lookOf(el, outer).underline) {
    // The line is under all of it, and words in it cannot take it off. So each gets its own instead.
    for (let at: HTMLElement | null = el; at; at = at === outer ? null : at.parentElement)
      at.style.textDecorationLine = 'none';
    getSelection()?.selectAllChildren(el);
    if (!document.queryCommandState('underline')) document.execCommand('underline');
    if (picks) mark(el, marked.from, marked.to);
    else getSelection()?.collapse(...placeAfter(el, marked.from));
  }
  retyping.relooked = true;
  document.execCommand(what);
  tellMarked();
}
/** The page shows what can be done with the words that are marked. */
let toldMarked = 'null';
function tellMarked() {
  const marked = markedNow();
  const shows = marked && retyping && some(marked) ? marked : null;
  const box = shows && boxOf(shows.range.getBoundingClientRect());
  const looks = shows
    ? [...textsIn(retyping!.el)]
        .filter((n) => n instanceof Text && n.data.trim() && shows.range.intersectsNode(n))
        .map((n) => lookOf(n.parentElement, retyping!.outer))
    : [];
  const all = (what: Lettering) => looks.length > 0 && looks.every((l) => l[what]);
  const look = { bold: all('bold'), italic: all('italic'), underline: all('underline') };
  const now = JSON.stringify(box && [box, look]);
  if (now === toldMarked) return;
  toldMarked = now;
  tell({ type: 'marking', box, ...(box ? { look } : {}) });
}
document.addEventListener('selectionchange', tellMarked);

/** Put words where the caret is that are bold, in italics, underlined or a link. */
function putRich(all: RichWords[]) {
  if (!retyping) return;
  const holder = document.createElement('div');
  // Marking can have begun at either end, and the words go to the start of what is marked.
  const marked = getSelection();
  const caret = marked?.rangeCount ? marked.getRangeAt(0).startContainer : null;
  const inLink = !!(caret instanceof Element ? caret : caret?.parentElement)?.closest('a, button');
  for (const { text, bold, italic, underline, link } of all) {
    let into: HTMLElement = holder;
    const wrap = (tag: string) => {
      const el = document.createElement(tag);
      into.append(el);
      into = el;
      return el;
    };
    if (link && !inLink) wrap('a').setAttribute('href', link);
    if (bold || italic || underline) {
      const { style } = wrap('span');
      if (bold) style.fontWeight = '700';
      if (italic) style.fontStyle = 'italic';
      if (underline) style.textDecorationLine = 'underline';
    }
    text.split('\n').forEach((line, i) => {
      if (i > 0) into.append(document.createElement('br'));
      into.append(line);
    });
  }
  settleKeys();
  retyping.relooked = true;
  document.execCommand('insertHTML', false, holder.innerHTML);
}

/** Only words come in, with no more of their looks than words here can have, and looks only by our own keys. */
addEventListener(
  'beforeinput',
  (e) => {
    if (!retyping || retyping.done || !e.isTrusted || !retyping.el.contains(e.target as Node))
      return;
    if (e.inputType.startsWith('format')) {
      e.preventDefault();
      const what = LETTERS.find(([, name]) => e.inputType.toLowerCase() === `format${name}`);
      if (what) letter(what[1]);
    } else if (e.dataTransfer && e.inputType.startsWith('insert')) {
      const [to] = e.getTargetRanges();
      e.preventDefault();
      const selection = getSelection();
      if (to)
        selection?.setBaseAndExtent(
          to.startContainer,
          to.startOffset,
          to.endContainer,
          to.endOffset,
        );
      const words = e.dataTransfer.getData('text/plain').replace(/\r\n?/g, '\n');
      const rich =
        retyping.which?.part === undefined && richWords(e.dataTransfer.getData('text/html'), words);
      if (rich) putRich(rich);
      else put(words);
    }
  },
  true,
);

addEventListener('input', (e) => {
  if (!retyping || retyping.done) return;
  retyping.said = true;
  retyping.undone = undoneNow(retyping.undone, e);
  const { key, el, which } = retyping;
  tell({ type: 'typing', key, text: typed(el), lettered: letteredNow(), ...which, dir: turned() });
});

// Playing the artboard: the pointer and the keys are its own until Escape, and some elements lead on.

let spots: Spot[] | null = null;
/** Whether the whole window is for it, where the arrow keys go from screen to screen. */
let presented = false;
/** What the space bar presses, also while its words are typed. */
const PRESSED = 'button, summary';
addEventListener(
  'keydown',
  (e) => {
    if (keepLate(e)) return;
    if (handing && !(retyping && !retyping.done)) return hand(e);
    if (isGoing() && !(retyping && !retyping.done) && e.isTrusted) {
      const next = movingOn(e, early.length > 0) ?? typing(e);
      if (next) {
        early.push(next);
        e.preventDefault();
        return e.stopImmediatePropagation();
      }
    }
    if (!spots && !(retyping && !retyping.done) && e.isTrusted) {
      // Tab before the words are open is for them too: the browser would take the keyboard elsewhere.
      const typed = (e.key === 'Tab' ? movingOn(e, false) : null) ?? typedBy(e);
      if (typed) {
        if (awaiting) press(typed, 'here');
        else early.push(typed);
        e.preventDefault();
      } else if (e.key === 'Escape') {
        if (!awaiting) ended = performance.now();
        else {
          e.preventDefault();
          return giveUp('keys');
        }
      }
    }
    if (retyping && !retyping.done) {
      // The keys of an input method, such as Enter to take a word, are its own.
      if (e.isComposing) return;
      const typed = e.isTrusted ? typing(e) : null;
      if (typed && (document.activeElement !== retyping.el || performance.now() <= until)) {
        e.preventDefault();
        e.stopPropagation();
        return press(typed, 'here');
      }
      // The caret may go elsewhere, and what comes late then stands where it is.
      if (!['Shift', 'CapsLock', 'AltGraph'].includes(e.key)) settleKeys();
      const enter = e.key === 'Enter';
      const lettered = LETTERS.find(([keys]) => pressed(e, keys));
      // What was typed is kept. Undo brings the old words back.
      // Tab would go to the artboard's own fields, where no key of the canvas works.
      const done = e.key === 'Escape' || e.key === 'Tab' || (enter && (e.ctrlKey || e.metaKey));
      if (done && e.isTrusted) {
        e.preventDefault();
        finish('keys', e.key === 'Tab' ? onwards(e.shiftKey ? -1 : 1) : undefined);
      } else if (pressed(e, UNDO) && e.isTrusted) {
        e.preventDefault();
        const { said: touched, key, el } = retyping;
        const step = (way: 'undo' | 'redo') => {
          const was = el.innerHTML;
          document.execCommand(way);
          return el.innerHTML !== was;
        };
        // The browser's undo is for all of the artboard, so it is asked only for what was typed in these words.
        if (!(touched && step('undo')) && !e.repeat) {
          // With nothing left to take back in them, the page goes on with what was done before. What was typed
          // comes back first, as a step of the page that is taken back too, so that redo can bring it again.
          const again = touched ? stepsBack(retyping.undone, () => step('redo')) : 0;
          finish('keys');
          hand(e);
          // Words that are new can be one step with what they are in.
          if (again > 0 && key !== joined) hand(e);
          return;
        }
      } else if (pressed(e, FIND) && e.isTrusted) {
        // The page finds words, in this artboard and the others. The browser would only look here.
        finish('keys');
        return hand(e);
      } else if (lettered && e.isTrusted) {
        e.preventDefault();
        letter(lettered[1]);
      } else if (enter && e.isTrusted) {
        // In a button too, which would take it as a press.
        e.preventDefault();
        document.execCommand('insertLineBreak');
      } else if (e.key === ' ' && !e.ctrlKey && !e.metaKey && retyping.el.closest(PRESSED)) {
        // A button takes the space bar as a press, and leaves the space out of its words.
        e.preventDefault();
        document.execCommand('insertText', false, ' ');
      }
      e.stopPropagation();
    }
  },
  true,
);
addEventListener(
  'keyup',
  (e) => {
    if (keepLate(e)) return;
    if (handing && !(retyping && !retyping.done)) hand(e);
  },
  true,
);
/** Whether this frame plays its artboard, also when another screen shows. */
let played = false;
/** Whether the artboard took the Escape that is down for itself. */
let taken = false;
// Letting it go leaves, so the frame is there for the whole press. The press may have begun in the frame
// of the screen before, when one gives way to the other just then.
addEventListener('keyup', (e) => {
  if (played && e.key === 'Escape' && !taken) tell({ type: 'leave' });
  taken = false;
});
// After the artboard's own handlers, so Escape first closes a menu or a dialog it has open.
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') taken = e.defaultPrevented;
  if (!spots || e.defaultPrevented) return;
  if (e.key === 'Enter' || e.key === ' ') {
    // With nothing in particular focused, the keys are for the artboard as a whole.
    const whole = e.target === document.body && spots.some((s) => s.element === null);
    if (!whole && !reached.has(e.target as Element)) return;
    e.preventDefault();
    (e.target as HTMLElement).click();
  }
});

/** What was pressed last, whose list the keys scroll while nothing has the keyboard. */
let lastPress: EventTarget | null = null;
addEventListener('pointerdown', (e) => void (lastPress = e.target), true);

/** Whether a key has something left to scroll there. */
function scrollsOn(from: EventTarget | null, down: boolean, by: 1 | -1): boolean {
  const root = document.documentElement;
  for (let at = from instanceof Element ? from : root; ; at = at.parentElement ?? root) {
    let how = getComputedStyle(at);
    // What the page itself does is said on its body, unless the root says it.
    if (at === root && how.overflowY === 'visible') how = getComputedStyle(document.body);
    const can = (at === root ? /auto|scroll|visible/ : /auto|scroll/).test(
      down ? how.overflowY : how.overflowX,
    );
    const room = down ? at.scrollHeight - at.clientHeight : at.scrollWidth - at.clientWidth;
    const rtl = !down && how.direction === 'rtl';
    const gone = (down ? at.scrollTop : at.scrollLeft) + (rtl ? room : 0);
    if (can && (by > 0 ? room - gone : gone) > 1) return true;
    if (at === root) return false;
  }
}

/** The arrow keys go on through the screens of a presentation, unless something here has them. */
addEventListener('keydown', (e) => {
  // Also while the next screen comes, when the keyboard is on its way there.
  if (!presented || e.defaultPrevented || !e.isTrusted) return;
  const by = steps(e);
  const own = 'input, select, textarea, video, audio, [contenteditable], [role]:not([role="link"])';
  if (!by || (e.target instanceof Element && e.target.closest(own))) return;
  const free = e.target === document.body || e.target === document.documentElement;
  const from = free && lastPress instanceof Element && lastPress.isConnected ? lastPress : e.target;
  if (scrollsOn(from, e.key.startsWith('Page'), by)) return;
  e.preventDefault();
  tell({ type: 'step', by });
});

/** What takes a click for itself, also on an artboard that leads on wherever it is clicked. */
const CONTROLS =
  'a[href], button, input, select, textarea, label, summary, video, audio, [contenteditable], [role="button"], [role="checkbox"], [role="combobox"], [role="menuitem"], [role="option"], [role="radio"], [role="switch"], [role="tab"]';
const FIELDS = 'input, select, textarea, label, summary, video, audio, [contenteditable]';

/** The link that starts where `at` is: the one of the smallest element around it. `on` is in order. */
function spotAt(at: Element, ...on: Spot['on'][]): Spot | undefined {
  const all = on.flatMap((on) => (spots ?? []).filter((s) => s.on === on));
  for (let el: Element | null = at; el; el = el.parentElement) {
    const ids = [el.getAttribute('data-dc-id'), ...wrapsOf(el).map((w) => w.id)];
    const spot = all.find((s) => s.element !== null && ids.includes(s.element));
    if (spot) return spot;
  }
  const own = at.closest(CONTROLS);
  return own && !reached.has(own) ? undefined : all.find((s) => s.element === null);
}

/** Counts what changed in the artboard, to tell a click that did something from one that did not. */
let changes = 0;
// Before the artboard's own handlers, one of which may keep the click to itself, but told after them.
addEventListener(
  'click',
  (e) => {
    if (!spots || !(e.target instanceof Element)) return;
    const { target } = e;
    // A finger and a keyboard have no hover, so a click does that too.
    const spot = spotAt(target, 'click', 'hover');
    const before = changes;
    if (spot) setTimeout(() => tell({ type: 'follow', flow: spot.flow }));
    else if (spots.length > 0 && !target.closest(FIELDS))
      setTimeout(() => spots && changes === before && tell({ type: 'missed' }), 150);
  },
  true,
);
/** The link under the pointer, which is followed once each time the pointer comes to it. */
let over: Spot | undefined;
addEventListener(
  'pointermove',
  (e) => {
    // A screen that comes in under a pointer at rest was not pointed at.
    if (!spots || e.pointerType === 'touch' || (e.movementX === 0 && e.movementY === 0)) return;
    const spot = e.target instanceof Element ? spotAt(e.target, 'hover') : undefined;
    if (spot && spot !== over) tell({ type: 'follow', flow: spot.flow });
    over = spot;
  },
  { capture: true, passive: true },
);

/** The elements that lead on and that the keyboard could not get to by themselves. */
const reached = new WeakSet<Element>();
function reach() {
  for (const { element } of spots ?? []) {
    if (element === null) continue;
    for (const el of [
      ...document.querySelectorAll<HTMLElement>(`[data-dc-id="${CSS.escape(element)}"]`),
      ...wraps.flatMap(({ id, tops: [top] }) =>
        id === element && top instanceof HTMLElement ? [top] : [],
      ),
    ]) {
      // One around a control, or inside one, is reached through it.
      if (reached.has(el) || el.tabIndex >= 0 || el.closest(CONTROLS) || el.querySelector(CONTROLS))
        continue;
      reached.add(el);
      el.tabIndex = 0;
      if (!el.hasAttribute('role')) el.setAttribute('role', 'link');
    }
  }
}

// Nothing in an artboard may take the frame somewhere else.
addEventListener('click', (e) => {
  const link = e.target instanceof Element && e.target.closest('a[href]');
  if (!link || e.defaultPrevented) return;
  const to = link.getAttribute('href')!;
  if (!to.startsWith('#')) e.preventDefault();
  // In an export the frame has no address of its own, and even a place on this page is one outside it.
  else if (location.protocol === 'about:') {
    e.preventDefault();
    if (to === '#') scrollTo(0, 0);
    else document.getElementById(decodeURIComponent(to.slice(1)))?.scrollIntoView();
  }
});
addEventListener('submit', (e) => e.preventDefault());
// A file that is dropped where the artboard does not take it would open in its place.
for (const event of ['dragover', 'drop'] as const)
  addEventListener(event, (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });

// Drawing.

/** How far each element was scrolled, so a new version of the artboard opens at the same place. */
function scrolls(): [string, number, number][] {
  return [...keyed()].flatMap(([el, key]): [string, number, number][] =>
    el.scrollTop || el.scrollLeft ? [[key, el.scrollLeft, el.scrollTop]] : [],
  );
}

/** What was last loaded, and the props it is to be drawn with. */
let current: { rev: number; is: ComponentType } | null = null;
let given: Record<string, unknown> = {};
/** The page's number for what is to be drawn, or null when nobody asks how that measures. */
let turnGiven: number | null = null;
/** Whether a newer version than what is current could not be loaded. */
let failed = false;
/** The sets of sample data it exports, by name. */
let samples: Record<string, unknown> = {};
const samplesOf = (all: unknown): Record<string, unknown> =>
  all && typeof all === 'object' && !Array.isArray(all) ? { ...all } : {};
/** The props with the set of data that was chosen. With none, the artboard uses its own default. */
const dressed = ({ props, sample }: { props: Record<string, unknown>; sample?: string }) =>
  sample !== undefined && Object.hasOwn(samples, sample)
    ? { ...props, sample: samples[sample] }
    : props;
/** Counts up whenever the artboard has to start afresh instead of going on as it is. */
let start = 0;

/** Draw what is current. `fresh` says so to the page even when that version was drawn before. */
function draw(fresh = false) {
  if (!current) return;
  const { rev: next, is } = current;
  const [props, before] = [given, good];
  // One that threw stays down until it starts again.
  const again = broken === next;
  if (again) start++;
  broken = 0;
  style(appCss);
  flushSync(() =>
    root.render(
      <Boundary
        key={start}
        rev={next}
        spare={before && createElement(before.is, before.props as object)}
      >
        {createElement(is, props as object)}
      </Boundary>,
    ),
  );
  // When it threw, what shows is still what drew before, and is reported as that.
  if (broken === next) return style(good?.css ?? '');
  good = { is, props, css: appCss };
  shows = failed ? null : turnGiven;
  if (fresh || again) tell({ type: 'loaded', rev: next, samples: Object.keys(samples) });
  rev = next;
}

/** Whether a file it shows has come, or its props changed, since it was drawn. */
let stale = false;
let retuned = false;
/** Words being typed and styles being tried are in the page without React knowing, so they go first. */
function redraw() {
  if (!(stale || retuned) || retyping || written.length > 0 || shown.size > 0) return;
  if (stale) drawAll(() => draw());
  else draw();
  stale = retuned = false;
  report();
}
askWith((src, has) => tell({ type: 'asset', src, has }));

/** Counts every load, since the same version comes again with another theme or kit. */
let latest = 0;
type Load = Extract<ToFrame, { type: 'load' }>;
/** What came while the person was typing, and waits until they are done. */
let held: Load | null = null;
/** What is loading, which takes any props that come meanwhile. */
let coming: Load | null = null;

async function load(message: Load) {
  const turn = ++latest;
  coming = message;
  // An older one that waits is not drawn over this.
  held = null;
  const { rev: next, code, libraries, kit, theme } = message;
  document.documentElement.dataset.kit = kit;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.fidelity = message.wireframe ? 'wireframe' : 'full';
  let url = '';
  try {
    const wanted = appOf(code);
    const app = wanted
      ? await appCode(wanted, (src) => tell({ type: 'asset', src, has: -1 }))
      : null;
    if (latest !== turn) return;
    url = await artboardModule(code, libraries, app);
    const module = (await import(/* @vite-ignore */ url)) as {
      default?: ComponentType;
      samples?: unknown;
    };
    // A newer version came while this one loaded.
    if (latest !== turn) return;
    if (retyping && !retyping.done) {
      held = message;
      return;
    }
    // One from before the person's last letters has the words without them. The page says when they are written.
    if (retyping?.unwritten && current && next > current.rev) {
      held = message;
      setTimeout(() => {
        if (held !== message || (retyping && !retyping.done)) return;
        if (retyping) retyping.unwritten = false;
        void load(message);
      }, OPENS);
      return;
    }
    held = coming = null;
    waits = 0;
    const Artboard = module.default;
    if (typeof Artboard !== 'function' && typeof Artboard !== 'object')
      throw new Error('The artboard has no default export.');
    const places = scrolls();
    const page = [scrollX, scrollY] as const;
    stale = retuned = false;
    restore();
    shown.clear();
    leaveNone();
    appCss = app?.css ?? '';
    current = { rev: next, is: Artboard };
    failed = false;
    samples = samplesOf(module.samples);
    given = dressed(message);
    turnGiven = message.turn ?? null;
    start++;
    broken = 0;
    askAgain();
    draw(true);
    for (const [key, x, y] of places) find(key)?.scrollTo(x, y);
    scrollTo(...page);
    report();
    openAwaited();
    openReturned();
  } catch (error) {
    if (latest === turn) {
      held = coming = null;
      putBack();
      settle();
      tell({ type: 'failed', rev: next, message: said(error) });
      failed = true;
      shows = null;
      giveUp('leave');
    }
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

/** Words to open that were typed in a moment ago, or beside such. They open once the version that has them is drawn, since
 * what the page knows of them is about that one. Until then keys are kept as they are after Tab. */
let returning: { m: Extract<ToFrame, { type: 'retype' }>; timer: number } | null = null;

function comesBack(m: Extract<ToFrame, { type: 'retype' }>): boolean {
  finish('leave');
  const typedHere = [...written, ...(retyping ? [retyping] : [])].some((w) => w.key === m.key);
  // So do others while that version is on its way with what was typed beside them. Opened before it, they
  // would keep it from being drawn. Words that still show as they were typed can stay so.
  const shows = written.length > 0 || !!retyping;
  const onItsWay = !m.typed && !shows && !!coming && coming.rev >= m.rev;
  if (!(typedHere || onItsWay) || !current || m.rev <= current.rev || failed) return false;
  returning = { m, timer: window.setTimeout(() => openReturned(true), OPENS) };
  going = performance.now();
  handing = false;
  if (held) void load(held);
  return true;
}

function openReturned(late = false) {
  if (!returning || (!late && current && current.rev < returning.m.rev)) return;
  const { m, timer } = returning;
  clearTimeout(timer);
  returning = null;
  // One that never came: the words are opened as they show.
  hear(late && current ? { ...m, rev: current.rev } : m);
}

/** Others are to be opened, or none. */
function returnNoMore(how: 'keys' | 'leave' = 'leave') {
  if (!returning) return;
  clearTimeout(returning.timer);
  tell({ type: 'retyped', key: returning.m.key, text: null, was: '', how });
  returning = null;
}
// Whoever goes on to something else no longer wants them.
addEventListener('blur', () => returnNoMore());
/** Whether a press is beside words that are to be opened, which then stay closed. */
function pressedBeside({ clientX: x, clientY: y }: PointerEvent): boolean {
  const box = returning && find(returning.m.key)?.getBoundingClientRect();
  const at = returning?.m.at;
  // The version that is coming can have it under another key, but not elsewhere.
  if (at && Math.hypot(x - at.x, y - at.y) < 5) return false;
  if (!box || (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)) return false;
  if (early.length > 0 || returning!.m.typed?.length) {
    // What was typed for them is written, so they open for that and end.
    early.push('Escape');
    return true;
  }
  returnNoMore('keys');
  going = -Infinity;
  handOver();
  return true;
}

port.addEventListener('message', (e) => {
  hear(apply(dataOf, e, []) as ToFrame);
});

async function shoot(tick: number) {
  try {
    const image = await camera!.shoot(tick);
    tell({ type: 'shot', tick, image }, [image]);
  } catch (error) {
    tell({ type: 'shot', tick, image: null, message: said(error) });
  }
}

function hear(m: ToFrame) {
  if (m.type === 'record') camera ??= new Camera(m.scale);
  else if (m.type === 'shoot') void shoot(m.tick);
  else if (m.type === 'kit') {
    share(m.module);
    document.getElementById('kit')!.textContent = m.css;
  } else if (m.type === 'restyle') {
    if (m.css !== undefined) document.getElementById('kit')!.textContent = m.css;
    document.getElementById('trial')!.textContent = m.trial ?? '';
    report();
  } else if (m.type === 'load') void load(m);
  else if (m.type === 'props') {
    if (coming) [coming.props, coming.sample, coming.turn] = [m.props, m.sample, m.turn];
    else {
      given = dressed(m);
      turnGiven = m.turn ?? null;
      retuned = true;
      redraw();
    }
  } else if (m.type === 'asset') {
    if (takeApp(m.src, m.file)) return;
    if (keep(m.src, m.file, m.version)) {
      stale = true;
      redraw();
    }
  } else if (m.type === 'preview') preview(m.styles, m.copies);
  else if (m.type === 'settle') settle();
  else if (m.type === 'inspect') {
    inspecting = m.keys;
    report();
  } else if (m.type === 'find') {
    sought = m.words;
    report();
  } else if (m.type === 'retype') {
    returnNoMore();
    if (comesBack(m)) return;
    giveUp('leave');
    const [page, here] = [[...(m.typed ?? [])], early];
    const left = performance.now() - ended < OPENS;
    forgetEarly();
    going = -Infinity;
    // Tab and Escape end the words. What comes after Tab is for the next cell.
    const keys = [...page, ...here];
    const at = keys.findIndex(isMove);
    first = at < 0 ? { page, here } : { page: keys.slice(0, at), here: [] };
    joined = m.joined ? m.key : null;
    retype(m.key, m.all, m.among, m.at, m.piece, !!m.typed, m.says);
    if (at >= 0) {
      press(keys[at]!, 'here');
      if (isGoing()) early = keys.slice(at + 1);
    } else if (left) press('Escape', 'here');
  } else if (m.type === 'stay') {
    returnNoMore();
    going = -Infinity;
    forgetEarly();
  } else if (m.type === 'left') {
    if (document.hasFocus()) return;
    returnNoMore();
    giveUp('leave');
    finish('leave');
  } else if (m.type === 'beside') heardAll();
  else if (m.type === 'press') press(m.typed, 'page');
  else if (m.type === 'letter') letter(m.what);
  else if (m.type === 'unretype') putBack(m.key, m.saved);
  else if (m.type === 'play') {
    presented = !!m.full;
    spots = m.spots;
    played = true;
    late = null;
    reachable(true);
    over = undefined;
    reach();
  }
}
port.start();
parent.postMessage({ type: 'ready' } satisfies FromFrame, '*', [theirs]);
