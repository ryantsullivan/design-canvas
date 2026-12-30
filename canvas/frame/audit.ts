// Measures what only a drawn artboard can say for certain: how well its words stand out from what is
// behind them, in the light theme and the dark one, and how large the things to press are.
import type { Drawing, PressBox, WordsSeen } from '../src/protocol';

/** Red, green and blue from 0 to 255 and the opacity, with the opacity worked into the colours. */
type Paint = readonly [number, number, number, number];

const CLEAR: Paint = [0, 0, 0, 0];
const WHITE: Paint = [255, 255, 255, 1];

const over = (top: Paint, under: Paint): Paint => {
  const rest = 1 - top[3];
  return [
    top[0] + under[0] * rest,
    top[1] + under[1] * rest,
    top[2] + under[2] * rest,
    top[3] + under[3] * rest,
  ];
};
const faded = (p: Paint, by: number): Paint => [p[0] * by, p[1] * by, p[2] * by, p[3] * by];
const written = (p: Paint) => `rgb(${p.slice(0, 3).map(Math.round).join(', ')})`;

const known = new Map<string, Paint>();
let dot: CanvasRenderingContext2D | null | undefined;

/** A computed colour, in whatever form the browser gives it. */
function paintOf(color: string): Paint {
  const before = known.get(color);
  if (before) return before;
  let paint = CLEAR;
  const plain = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(color);
  if (plain) {
    const [r, g, b, a = 1] = plain.slice(1).map((n) => (n === undefined ? undefined : Number(n)));
    paint = faded([r!, g!, b!, 1], a);
  } else {
    if (dot === undefined) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      dot = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (dot) {
      dot.clearRect(0, 0, 1, 1);
      dot.fillStyle = 'transparent';
      dot.fillStyle = color;
      dot.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data;
      paint = faded([r!, g!, b!, 1], a! / 255);
    }
  }
  known.set(color, paint);
  return paint;
}

const PICTURES = 'img, video, canvas, iframe, object, embed';
const SHAPES = 'path, rect, circle, ellipse, polygon, polyline, line, image, use';

/** What an element paints behind the words on it, or null when that is no single colour. */
function painted(el: Element): Paint | null {
  if (el.matches(PICTURES)) return null;
  const style = getComputedStyle(el);
  if (el.matches(SHAPES)) return style.fill === 'none' && style.stroke === 'none' ? CLEAR : null;
  if (style.backgroundImage !== 'none' || style.filter !== 'none') return null;
  if (style.mixBlendMode !== 'normal') return null;
  for (const part of ['::before', '::after']) {
    const extra = getComputedStyle(el, part);
    if (extra.content === 'none' || extra.content === 'normal') continue;
    const fills = extra.position === 'absolute' || extra.position === 'fixed';
    if (!fills) continue;
    if (extra.backgroundImage !== 'none' || paintOf(extra.backgroundColor)[3] > 0) return null;
  }
  return paintOf(style.backgroundColor);
}

/** An element and everything around it, from the inside out. */
function around(el: Element): Element[] {
  const out: Element[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) out.push(at);
  return out;
}

const opacityOf = (el: Element) => Number(getComputedStyle(el).opacity);

/** How much of an element shows, by its own opacity and that of what it shares with nobody else. */
function shownBeside(el: Element, holder: Element): number {
  let by = 1;
  for (const outer of around(el)) {
    if (outer.contains(holder)) break;
    by *= opacityOf(outer);
  }
  return by;
}

const endOf = (a: Animation) => Number(a.effect?.getComputedTiming().endTime);

/** What an animation without an end keeps repainting. Its colours are those of a moment, not the design's. */
let pulsing = new Set<Element>();
const REPAINTS = ['opacity', 'color', 'backgroundColor', 'backgroundImage', 'filter', 'fill'];
function findPulsing() {
  pulsing = new Set();
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running' || Number.isFinite(endOf(a))) continue;
    if (!(a.effect instanceof KeyframeEffect) || !a.effect.target) continue;
    const frames = a.effect.getKeyframes();
    if (frames.some((f) => REPAINTS.some((name) => name in f))) pulsing.add(a.effect.target);
  }
}

/** Words, and the place on the artboard to look at them. */
interface Spot {
  key: string;
  /** What the words stand straight in. */
  holder: Element;
  /** Everything at that place from the top down, or null when the place is out of view. */
  hits: Element[] | null;
  /** The part of the holder whose style the words have. */
  part?: '::placeholder';
}

/** The colours of words and of what is behind them; null when there is nothing certain to say. */
function look(spot: Spot): { front: Paint; back: Paint } | null {
  const { holder, hits, part } = spot;
  const chain = around(holder);
  if (chain.some((el) => pulsing.has(el))) return null;
  let layers = chain;
  if (hits) {
    const boxed = getComputedStyle(holder).display !== 'contents';
    const at = hits.findIndex((el) => (boxed ? el === holder : el.contains(holder)));
    if (at < 0) return null;
    // Under something that is drawn over it: a dialog, or the shade behind one.
    const covers = (el: Element) =>
      !holder.contains(el) && shownBeside(el, holder) > 0.01 && painted(el)?.[3] !== 0;
    if (hits.slice(0, at).some(covers)) return null;
    layers = hits.slice(at);
  }
  const style = getComputedStyle(holder, part);
  const ink = holder instanceof SVGElement ? style.fill : style.webkitTextFillColor || style.color;
  let front = paintOf(ink);
  let back = CLEAR;
  if (part) front = faded(front, Number(style.opacity));
  // Words nobody can see: those of a field that shows them another way, say.
  if (chain.reduce((all, el) => all * opacityOf(el), front[3]) < 0.05) return null;

  // An element that is see-through fades all that is drawn in it at once, words and background alike.
  const groups = chain.filter((el) => opacityOf(el) < 1);
  const leave = (next?: Element) => {
    while (groups[0] && !(next && groups[0].contains(next))) {
      const by = opacityOf(groups.shift()!);
      [front, back] = [faded(front, by), faded(back, by)];
    }
  };
  for (const el of layers) {
    leave(el);
    const shown = shownBeside(el, holder);
    if (shown < 0.01) continue;
    let layer = painted(el);
    if (!layer || pulsing.has(el)) return null;
    layer = faded(layer, shown);
    [front, back] = [over(front, layer), over(back, layer)];
    if (back[3] > 0.999 && groups.length === 0) break;
    // Out of view nothing says what an element that is placed freely lies on.
    if (!hits && ['absolute', 'fixed', 'sticky'].includes(getComputedStyle(el).position))
      return null;
  }
  leave();
  const page = over(
    paintOf(getComputedStyle(document.body).backgroundColor),
    over(paintOf(getComputedStyle(document.documentElement).backgroundColor), WHITE),
  );
  return { front: over(front, page), back: over(back, page) };
}

const OFF = ':disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"])';
const isOff = (el: Element) => !!el.closest(OFF) || !!el.closest('label')?.control?.matches(OFF);
const shows = (el: Element) => getComputedStyle(el).visibility === 'visible';

const TYPED =
  'input:not([type]), textarea, select, input:is([type="text"], [type="search"], ' +
  '[type="email"], [type="tel"], [type="url"], [type="password"], [type="number"], [type="submit"], ' +
  '[type="button"], [type="reset"], [type="date"], [type="time"])';

/** Every place where words can be read, by the element they belong to. */
function spots(keyOf: (el: Element) => string | undefined): Spot[] {
  const out: Spot[] = [];
  const add = (holder: Element, box: DOMRect | undefined, part?: '::placeholder') => {
    const key = keyOf(holder);
    if (!key || !box || box.width < 1 || box.height < 1 || !shows(holder) || isOff(holder)) return;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const inView = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
    const hits = inView ? document.elementsFromPoint(x, y) : [];
    out.push({ key, holder, hits: hits.length > 0 ? hits : null, ...(part ? { part } : {}) });
  };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const holder = node.parentElement;
    if (!holder || !node.nodeValue?.trim() || holder.closest('script, style, select, textarea'))
      continue;
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()];
    add(holder, lines.sort((a, b) => b.width * b.height - a.width * a.height)[0]);
  }
  for (const el of document.querySelectorAll<HTMLInputElement>(TYPED)) {
    if (el.value) add(el, el.getBoundingClientRect());
    else if (el.placeholder) add(el, el.getBoundingClientRect(), '::placeholder');
  }
  return out;
}

function words(all: Spot[]): WordsSeen[] {
  // Words of one element that look the same say the same.
  const out = new Map<string, WordsSeen>();
  for (const spot of all) {
    const seen = look(spot);
    if (!seen) continue;
    const { fontSize, fontWeight } = getComputedStyle(spot.holder, spot.part);
    const one: WordsSeen = {
      element: spot.key,
      color: written(seen.front),
      background: written(seen.back),
      size: Number.parseFloat(fontSize),
      weight: Number(fontWeight),
    };
    out.set(JSON.stringify(one), one);
  }
  return [...out.values()];
}

const PRESSED =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], ' +
  '[role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], ' +
  '[role="menuitem"], [role="option"], [role="combobox"], [role="slider"]';

/** Within this distance of its middle, a small thing to press must be alone. */
const ROOM = 24;

interface Target {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A link in a sentence is as high as its line, and nobody asks for more. */
function inSentence(el: Element): boolean {
  if (getComputedStyle(el).display !== 'inline') return false;
  return [...(el.parentElement?.childNodes ?? [])].some(
    (n) => n.nodeType === Node.TEXT_NODE && !!n.nodeValue?.trim(),
  );
}

/** Its box, with its label, and with what its own style adds around it to be pressed. */
function targetOf(el: Element, key: string): Target | null {
  const own = el.getBoundingClientRect();
  if (own.width < 1 || own.height < 1) return null;
  let [left, top, right, bottom] = [own.left, own.top, own.right, own.bottom];
  for (const label of (el as HTMLInputElement).labels ?? []) {
    const box = label.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) continue;
    [left, top] = [Math.min(left, box.left), Math.min(top, box.top)];
    [right, bottom] = [Math.max(right, box.right), Math.max(bottom, box.bottom)];
  }
  let [w, h] = [right - left, bottom - top];
  // Kept for screen readers and the keyboard only, as a link past the navigation is.
  if (w < 2 && h < 2) return null;
  for (const part of ['::before', '::after']) {
    const extra = getComputedStyle(el, part);
    if (extra.content === 'none' || extra.position !== 'absolute') continue;
    w = Math.max(w, Number.parseFloat(extra.width) || 0);
    h = Math.max(h, Number.parseFloat(extra.height) || 0);
  }
  return { key, w, h, x: (left + right) / 2, y: (top + bottom) / 2 };
}

function controls(keyOf: (el: Element) => string | undefined): PressBox[] {
  const all = [...document.querySelectorAll(PRESSED)].flatMap((el) => {
    const key = keyOf(el);
    if (!key || el.closest('[aria-hidden="true"]') || isOff(el) || !shows(el)) return [];
    return inSentence(el) ? [] : (targetOf(el, key) ?? []);
  });
  const small = (t: Target) => t.w < ROOM || t.h < ROOM;
  /** Whether a circle around the middle of a small target touches no other one, nor its circle. */
  const alone = (t: Target) =>
    all.every((o) => {
      if (o === t) return true;
      const x = Math.max(0, Math.abs(o.x - t.x) - o.w / 2);
      const y = Math.max(0, Math.abs(o.y - t.y) - o.h / 2);
      if (Math.hypot(x, y) < ROOM / 2) return false;
      return !small(o) || Math.hypot(o.x - t.x, o.y - t.y) >= ROOM;
    });
  const round = (n: number) => Math.round(n * 10) / 10;
  return all.map((t) => {
    const least = small(t) && alone(t) ? ROOM : 0;
    return {
      element: t.key,
      width: round(Math.max(t.w, least)),
      height: round(Math.max(t.h, least)),
    };
  });
}

/** An animation that the other theme does not have starts again after it. Take it to where it was. */
function putBack(before: (readonly [Animation, CSSNumberish | null])[]) {
  const alike = (a: Animation, b: Animation) => {
    const [x, y] = [a.effect as KeyframeEffect | null, b.effect as KeyframeEffect | null];
    const named = a instanceof CSSAnimation && b instanceof CSSAnimation;
    if (!named || a.animationName !== b.animationName) return false;
    return x?.target === y?.target && x?.pseudoElement === y?.pseudoElement;
  };
  for (const a of document.getAnimations()) {
    if (!(a instanceof CSSAnimation) || before.some(([old]) => old === a)) continue;
    const was = before.find(([old]) => alike(old, a));
    if (was) a.currentTime = was[1];
    else if (Number.isFinite(endOf(a))) a.finish();
  }
}

/** Measure the artboard as it stands, in both themes. Nothing of that is ever painted. */
export function measured(keys: Map<Element, string>): Drawing[] {
  const keyOf = (el: Element) => {
    const holder = el.closest('[data-dc-id]');
    return holder ? keys.get(holder) : undefined;
  };
  const root = document.documentElement;
  const theme = root.dataset.theme;
  // Colours change at once, and what lets the pointer through is still found where it is.
  const still = new CSSStyleSheet();
  still.replaceSync(
    '*, *::before, *::after { transition: none !important; pointer-events: auto !important; }',
  );
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
  const before = document.getAnimations().map((a) => [a, a.currentTime] as const);
  // What is on its way is looked at where it ends, and goes on from where it was.
  const paused = document
    .getAnimations()
    .filter((a) => a.playState === 'running' && Number.isFinite(endOf(a)))
    .map((a) => [a, a.currentTime] as const);
  for (const [a] of paused) a.currentTime = endOf(a);
  findPulsing();
  try {
    return (['light', 'dark'] as const).map((name) => {
      root.dataset.theme = name;
      return {
        dark: name === 'dark',
        // Some words are only there in one of them.
        texts: words(spots(keyOf)),
        // The themes share their sizes.
        controls: name === 'light' ? controls(keyOf) : [],
      };
    });
  } finally {
    // A transition was called off above and is at its end now. Given a time, it would stay stuck there.
    for (const [a, at] of paused) if (a.playState !== 'idle') a.currentTime = at;
    if (theme === undefined) delete root.dataset.theme;
    else root.dataset.theme = theme;
    // Worked out once more before transitions are back, or every colour would fade in from the other theme.
    void getComputedStyle(document.body).color;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== still);
    putBack(before);
  }
}

/** Whether something is still on its way to where it will be. What goes round for ever never is. */
export const moving = (): boolean =>
  document.getAnimations().some((a) => a.playState === 'running' && Number.isFinite(endOf(a)));
