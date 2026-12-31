// Where a picture or a component goes that is put on an artboard: which element holds it from then on, and
// between which others, by what is laid out under the pointer.
import {
  dropIndex,
  dropLine,
  elementAt,
  freePlace,
  meets,
  mirrored,
  type Axis,
  type Box,
  type Point,
} from './geometry.ts';
import { idOf, type LaidOut } from './protocol.ts';
import { kindOf } from './names.ts';
import type { SourceElement, StyleValues } from './studio.ts';

export interface Spot {
  parent: string;
  /** Its place among the elements that are straight inside the parent, in the order of the code. */
  index: number;
  /** For a parent whose elements are placed freely: where their left and top are measured from. */
  from: Point | null;
  /** Whether the parent lays out in a row, which would stretch a picture. */
  row: boolean;
  /** Whether the parent lays out in a column, which would stretch what is as wide as its words. */
  column: boolean;
  /** The room there is. */
  width: number;
  /** The line to show it at, in the flow. */
  line: Box | null;
}

/** What holds words or is pressed as one thing, so a picture goes beside it. */
const CLOSED = /^(a|button|h[1-6]|label|p|select|span|strong|em|svg|table|tbody|thead|tr|ul|ol)$/i;

/** Whether an element without words is there to hold others. */
const isBox = (e: SourceElement): boolean =>
  e.texts.length === 0 &&
  /^(div|section|main|article|aside|header|footer|nav|Card|Stack|Row|Grid)$/.test(e.name);

/** The part of a component, such as a card's, that is there for whatever it is about. It may hold words alone. */
const isPart = (e: SourceElement): boolean => /^[A-Z]\w*(Content|Body|Footer)$/.test(e.name);

/** Whether an element only gives room to what it holds. A card or a list is content itself. */
const isRoom = (e: SourceElement, n: LaidOut): boolean =>
  !n.edged && ['box', 'stack', 'row'].includes(kindOf(e).sort);

/** What stands around the content of a screen. */
const isBar = (e: SourceElement): boolean =>
  ['navigation', 'line'].includes(kindOf(e).sort) ||
  /^(header|footer|aside|nav)$|(Header|Footer|Bar|Aside)$/.test(e.name);

/** How the parts of something follow each other, for where something else goes among them. */
export const laysAs = (
  around: LaidOut | undefined,
  parts: LaidOut[],
): 'row' | 'column' | 'grid' => {
  const lays = around?.wraps ? 'grid' : (around?.lays ?? 'column');
  // A grid whose parts stand under each other, as in the header of a card, is a column.
  const under = parts.every(
    (n, i) => i === 0 || n.box.y >= parts[i - 1]!.box.y + parts[i - 1]!.box.h - 1,
  );
  const wide = parts.length > 1 || (around && parts.some((n) => n.box.w > around.box.w / 2));
  return lays === 'grid' && !around?.wraps && under && wide ? 'column' : lays;
};

/** The axis along which something shows its parts the other way round, from what the order of the code says. */
export const flipOf = (around: LaidOut | undefined): Axis | null => {
  if (around?.lays === 'column') return around.reversed ? 'y' : null;
  return !around?.reversed === !around?.rtl ? null : 'x';
};

/**
 * The spot for a picture at `p` of an artboard, or beside the element `after`. Null when the code has
 * nothing that could hold it.
 */
export function spotFor(
  elements: SourceElement[],
  nodes: LaidOut[],
  artboard: Box,
  {
    p,
    after,
    suits,
    own,
    fills,
  }: {
    p?: Point;
    after?: string;
    /** Whether something may go into an element, for a drag. A box that holds nothing yet is a place then too. */
    suits?: (e: SourceElement) => boolean;
    /** What holds the thing that is dragged. In there it changes places with what is beside it. */
    own?: string;
    /** Whether it goes into `after` when that is the part of a card or the like that is there to be filled. */
    fills?: boolean;
  },
): Spot | null {
  const of = (id: string | undefined) => elements.find((e) => e.id === id);
  const node = (id: string) => nodes.find((n) => n.key === id);
  const inside = (id: string) => elements.filter((e) => e.parent === id && e.direct);
  // The outermost element of a component in the same file has no parent in the code, so what it is
  // drawn in counts.
  const holder = (e: SourceElement) => of(e.parent ?? idOf(node(e.id)?.parent ?? ''));
  const shut = (e: SourceElement) =>
    e.repeated || !!node(`${e.id}~1`) || CLOSED.test(node(e.id)?.tag ?? e.name);
  /** Whether nothing holds it but parts of the artboard, which draw it as all that they are. */
  const isOutermost = (e: SourceElement): boolean => {
    const around = holder(e);
    return !around || (!!node(around.id)?.part && isOutermost(around));
  };
  const holds = (e: SourceElement) =>
    !shut(e) &&
    (inside(e.id).length > 0 ||
      (suits && isBox(e) && !elements.some((x) => x.parent === e.id)) ||
      ((!!p || (fills && e.id === after)) && isPart(e)) ||
      (isOutermost(e) && !/^[A-Z]/.test(e.name)));

  const outermost = elements.filter(isOutermost);
  const root = outermost.find((e) => node(e.id) && holds(e)) ?? outermost.find(holds);
  /** A grid, or a row that is not as high as the screen, whose parts stand side by side. */
  const isContent = (n: LaidOut) =>
    n.lays === 'grid' || (n.lays === 'row' && n.box.h < artboard.h * 0.6);
  /** Where a screen goes on: past its bars, in the part whose margins its content keeps. */
  const contentOf = (e: SourceElement): SourceElement => {
    const own = node(e.id);
    const all = inside(e.id);
    const parts = all.flatMap((c) => {
      const n = node(c.id);
      return n && !n.free ? [{ e: c, n }] : [];
    });
    if (!own || own.words) return e;
    const row = own.lays === 'row';
    const open = parts.filter(({ e: c, n }) => holds(c) && isRoom(c, n) && !isContent(n));
    const across = ({ n }: (typeof parts)[number]) =>
      row ? n.box.h >= own.box.h * 0.95 && n.box.w >= own.box.w / 2 : n.box.w >= artboard.w * 0.95;
    const wide = open.filter(across).sort((a, b) => b.n.box.h - a.n.box.h)[0];
    // Beside bars and the like only. Beside a heading it is one thing among others.
    const main = wide && parts.every((part) => part === wide || isBar(part.e)) ? wide : undefined;
    const next =
      main ?? (parts.length === 1 && all.length === 1 && !parts[0]!.n.filled ? open[0] : undefined);
    return next ? contentOf(next.e) : e;
  };
  const hit = p ? elementAt(nodes, artboard, p) : undefined;
  const start = of(after) ?? of(hit ? idOf(hit.key) : undefined) ?? root;
  const chain: SourceElement[] = [];
  for (let e = start; e && !chain.includes(e); e = holder(e)) chain.push(e);
  // What holds everything has nothing beside it.
  const next = chain.length > 1 && !!of(after) && !(fills && isPart(start!) && !chain.some(shut));
  // Outside all that is shut, not only the nearest: a box in a link is part of the link.
  const from = Math.max(chain.findLastIndex(shut) + 1, next ? 1 : 0);
  const found = chain.findIndex((e, i) => i >= from && holds(e) && (!suits || suits(e)));
  const picked = chain[found] ?? (suits ? undefined : root);
  if (!picked) return null;

  const content = root && !p && !suits ? contentOf(root) : undefined;
  /** What the picked element is in, or is, that something would go after. */
  const last = next ? chain[found - 1] : undefined;
  /** Whether that is a part of the screen itself, such as its sidebar or its main area. After it would be one
   * more column of the screen, or below all of it. */
  const isPartOfScreen = (e: SourceElement) => {
    let around = content && holder(content);
    while (around && around !== picked) around = holder(around);
    return !!around && (inside(picked.id).length > 1 || e !== content);
  };
  const beside = last && !isPartOfScreen(last) ? last : undefined;
  const at = content && !beside && (last || picked === root) ? content : picked;

  const all = inside(at.id);
  const around = node(at.id);
  const width = around?.inner ?? around?.box.w ?? artboard.w;
  const laid = all.flatMap((e) => node(e.id) ?? []);
  const flow = laid.filter((n) => !n.free);
  const spot = {
    parent: at.id,
    width,
    row: around?.lays === 'row',
    column: around?.lays === 'column',
  };
  if (laid.length > 0 && flow.length === 0)
    return { ...spot, index: all.length, from: laid[0]!.from, line: null };
  // An artboard with nothing on it lays nothing out yet, so the first thing goes where it is put.
  const empty =
    !elements.some((e) => e.parent === at.id) &&
    !nodes.some((n) => n.parent === around?.key) &&
    at.texts.length === 0 &&
    !around?.words &&
    !Object.keys(at.style).some((name) => name.startsWith('padding'));
  // The same goes for a box that lies freely itself, as a shape that was drawn does.
  if (empty && around && (!holder(at) || (around.free && around.holds)) && !around.lays)
    return { ...spot, index: 0, from: around.holds ?? around.from, line: null };
  if (next && at === picked) {
    // After the one that the picked element is in.
    const index = all.indexOf(chain[found - 1]!) + 1 || all.length;
    return { ...spot, index, from: null, line: null };
  }
  if (flow.length === 0 || !p) return { ...spot, index: all.length, from: null, line: null };
  const lays = laysAs(around, flow);
  const flip = flipOf(around);
  const seen = <T extends Point>(b: T): T => (flip ? mirrored(b, flip) : b);
  const boxes = flow.map((n) => seen(n.box));
  const to = dropIndex(boxes, seen(p), lays);

  // The padding of a card can be that of its parts, each as wide as the card. What is dropped between two of
  // them goes on in one, lined up with what is there.
  const isInner = (n: LaidOut): boolean => {
    const e = of(n.key);
    if (!e || !around || n.box.w < around.box.w - 4 || n.edged || n.filled) return false;
    if (shut(e) || (suits && !suits(e))) return false;
    if (isPart(e)) return true;
    const held = nodes.filter((c) => c.parent === n.key && !c.free);
    return inside(e.id).length > 0 && held.length > 0 && held.every((c) => c.box.x >= n.box.x + 4);
  };
  if (
    at !== root &&
    at.id !== own &&
    lays === 'column' &&
    flip !== 'y' &&
    (around?.edged || around?.filled)
  ) {
    const near = [flow[to - 1], flow[to], flow[to - 2]].filter((n) => n !== undefined);
    const isEnd = (n: LaidOut) => /(Header|Footer)$/.test(of(n.key)?.name ?? '');
    const inner = [...near.filter((n) => !isEnd(n)), ...near.slice(0, 2)].find(isInner);
    if (inner) {
      const last = inner !== flow[to];
      const own = inside(inner.key);
      const held = own.flatMap((e) => node(e.id) ?? []).filter((n) => !n.free);
      const way = laysAs(inner, held);
      const back = flipOf(inner);
      const turned = (b: Box): Box => (back ? mirrored(b, back) : b);
      return {
        parent: inner.key,
        index: last ? own.length : 0,
        from: null,
        row: inner.lays === 'row',
        column: inner.lays === 'column',
        width: inner.inner ?? inner.box.w,
        line:
          held.length > 0
            ? turned(
                dropLine(
                  held.map((n) => turned(n.box)),
                  last ? held.length : 0,
                  way,
                ),
              )
            : null,
      };
    }
  }
  const before = flow[to];
  const index = before
    ? all.findIndex((e) => e.id === before.key)
    : all.findIndex((e) => e.id === flow.at(-1)!.key) + 1;
  return { ...spot, index, from: null, line: seen(dropLine(boxes, to, lays)) };
}

/** A length that is within `all` when it starts at the answer. */
const inside = (at: number, size: number, all: number) =>
  Math.round(Math.max(0, Math.min(at - size / 2, all - size)));

/** How a picture of `size` is shown at a spot. `p` is the middle of it where that can be chosen. */
export function styleFor(
  spot: Spot,
  artboard: Box,
  size: { width: number | null; height: number | null },
  p: Point,
): StyleValues {
  const { width: w, height: h } = size;
  // In full where there is room, and never taller than half of the artboard. Where things lie freely it is
  // not wider than that either, since it would cover them.
  const most = Math.min(spot.width, spot.from ? artboard.w / 2 : artboard.w);
  const by = w && h ? Math.min(1, most / w, artboard.h / 2 / h) : 1;
  const width = Math.max(1, Math.round(w ? w * by : Math.min(240, most)));
  if (!spot.from) return { width, maxWidth: '100%', ...(spot.row ? { alignSelf: 'center' } : {}) };
  const height = w && h ? h * by : width;
  // On the artboard, also when it was dropped near an edge.
  return {
    position: 'absolute',
    left: inside(p.x, width, artboard.w) - Math.round(spot.from.x),
    top: inside(p.y, height, artboard.h) - Math.round(spot.from.y),
    width,
  };
}

/** The same from side to side, where what is nearly as wide as `all` has the same margin on both sides. */
const across = (at: number, size: number, all: number) =>
  inside(all - size <= 2 * GAP ? all / 2 : at, size, all);

/** What keeps a place on the artboard: everything around it counts as taken. */
const wallsOf = (a: Box): Box[] => {
  const far = 1e6;
  const side = { x: -far, y: -far, w: far - GAP, h: 2 * far };
  const end = { x: -far, y: -far, w: 2 * far, h: far - GAP };
  return [side, { ...side, x: a.w + GAP }, end, { ...end, y: a.h + GAP }];
};

/** What lies behind everything takes no room. */
const inFront = (taken: Box[], a: Box): Box[] => taken.filter((b) => b.w * b.h < a.w * a.h * 0.95);

/** How near things are put to each other on an artboard. */
export const GAP = 16;

/**
 * Where a picture that nobody pointed a place for goes, among the freely placed `taken`: as near to `p`
 * as there is room, smaller when that helps, and over the others only when there is none.
 */
export function freeStyleFor(
  spot: Spot,
  artboard: Box,
  size: { width: number | null; height: number | null },
  p: Point,
  taken: Box[],
): { style: StyleValues; box: Box } {
  const [w, h] = [size.width ?? 240, size.height ?? size.width ?? 240];
  const others = [...inFront(taken, artboard), ...wallsOf(artboard)];
  const boxOf = (by: number, at?: Point): { style: StyleValues; box: Box } => {
    const middle = at ? { x: at.x, y: at.y } : p;
    const style = styleFor(spot, artboard, { width: w * by, height: h * by }, middle);
    const width = style.width as number;
    const from = spot.from ?? { x: 0, y: 0 };
    const box = {
      x: (style.left as number) + from.x,
      y: (style.top as number) + from.y,
      w: width,
      h: (width * h) / w,
    };
    return { style, box };
  };
  const first = boxOf(1);
  for (const by of [1, 0.7, 0.5]) {
    const { box } = boxOf((first.box.w / w) * by);
    const at = freePlace(box, others, GAP);
    const on = at.x >= 0 && at.y >= 0 && at.x + box.w <= artboard.w && at.y + box.h <= artboard.h;
    if (on) return boxOf((first.box.w / w) * by, { x: at.x + box.w / 2, y: at.y + box.h / 2 });
  }
  return first;
}

/**
 * Where something of a known size goes that nobody pointed a place for: straight below the last thing on the
 * artboard, and first at the top of it, so that one thing after another reads down. Once the bottom is
 * reached, the nearest place with room. When there is none, it is below everything, past the edge, for the
 * artboard to get higher. Only what is as large as the artboard goes a `step` from what is at the same place.
 */
export function roomFor(
  { w, h }: Pick<Box, 'w' | 'h'>,
  artboard: Box,
  taken: Box[],
  step: number,
): Point {
  const others = inFront(taken, artboard).filter((b) => meets(b, artboard));
  const x = inside(artboard.w / 2, w, artboard.w);
  const y = inside(artboard.h / 2, h, artboard.h);
  // A bar at the bottom comes after everything, and is not what the next thing goes below.
  const above = others.filter((b) => b.y <= artboard.h / 2 || b.y + b.h < artboard.h - 1);
  const last = Math.ceil(Math.max(0, ...above.map((b) => b.y + b.h)));
  // What goes from side to side, such as a bar, starts at the edge.
  const down = above.length > 0 ? last + GAP : w >= artboard.w ? 0 : Math.min(3 * GAP, y);
  const spot = { x: x - GAP, y: down, w: w + 2 * GAP, h: h + GAP };
  if (down + h <= artboard.h && !others.some((b) => meets(b, spot))) return { x, y: down };
  const low = { x, y: Math.max(0, artboard.h - h), w, h };
  const at = freePlace(low, [...others, ...wallsOf(artboard)], GAP);
  if (at.x >= 0 && at.y >= 0 && at.x + w <= artboard.w && at.y + h <= artboard.h)
    return { x: Math.round(at.x), y: Math.round(at.y) };
  if (others.length > 0) {
    const foot = (b: Box) => Math.ceil(b.y + b.h) + GAP;
    let y = Math.max(...others.map(foot));
    // What lies below the edge shows once the artboard is higher. Far below, it is out of the way.
    for (const b of taken.filter((b) => b.y >= artboard.h).sort((a, b) => a.y - b.y))
      if (meets(b, { x: x - GAP, y: y - GAP, w: w + 2 * GAP, h: h + 2 * GAP })) y = foot(b);
    return { x, y };
  }
  const most = { x: Math.max(x, artboard.w - w), y: Math.max(y, artboard.h - h) };
  for (let by = 0; x + by - step < most.x || y + by - step < most.y; by += step) {
    const to = { x: Math.min(x + by, most.x), y: Math.min(y + by, most.y) };
    if (!taken.some((b) => Math.abs(b.x - to.x) < 1 && Math.abs(b.y - to.y) < 1)) return to;
  }
  return { x, y };
}

/** About how large a component is that is as large as its words. */
const SMALL = { w: 120, h: 40 };

/**
 * Where something of a known size goes with its middle at `p`, as far as the artboard goes. A second one at
 * the same place lies beside the first, and not right over it.
 */
export function middleAt(
  p: Point,
  { w, h }: Pick<Box, 'w' | 'h'>,
  artboard: Box,
  taken: Box[],
  step: number,
): Point {
  const to = { x: across(p.x, w, artboard.w), y: inside(p.y, h, artboard.h) };
  // Away from the edge that it would not fit before.
  const [right, down] = [to.x + step + w <= artboard.w, to.y + step + h <= artboard.h];
  const over = (at: Point) =>
    taken.some((b) => Math.abs(b.x - at.x) < 1 && Math.abs(b.y - at.y) < 1);
  let at = to;
  for (let by = step; over(at) && by < Math.max(artboard.w, artboard.h); by += step) {
    const x = Math.max(0, Math.min(to.x + (right ? by : -by), artboard.w - w));
    at = { x, y: Math.max(0, Math.min(to.y + (down ? by : -by), artboard.h - h)) };
  }
  return at;
}

/** How a component is placed at a spot. `width` is what it says of itself, and `p` as for a picture. */
export function pieceStyleFor(
  spot: Spot,
  artboard: Box,
  width: number | 'full' | null,
  p: Point,
): StyleValues {
  if (!spot.from) {
    if (width === 'full') return {};
    if (width === null) return spot.column ? { alignSelf: 'flex-start' } : {};
    if (spot.row) return { width, maxWidth: '100%' };
    // In a wide place it is as wide as in its picture, not as wide as the page.
    return spot.width > width * 1.5 ? { width: '100%', maxWidth: width } : {};
  }
  // Only what belongs at the edges, such as a bar, goes up to them.
  const most = artboard.w >= 10 * GAP ? artboard.w - 2 * GAP : artboard.w;
  const w = width === 'full' ? artboard.w : Math.min(width ?? SMALL.w, most);
  return {
    position: 'absolute',
    left: across(p.x, w, artboard.w) - Math.round(spot.from.x),
    top: inside(p.y, SMALL.h, artboard.h) - Math.round(spot.from.y),
    ...(width === null ? {} : { width: w }),
  };
}
