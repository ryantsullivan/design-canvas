// Where an element that is dragged on an artboard lands when it leaves what it is in: in the box under the
// pointer, or in what is around its own.
import { contains, type Box, type Point } from './geometry.ts';
import { spotFor, type Spot } from './insert.ts';
import { idOf, type LaidOut } from './protocol.ts';
import type { SourceElement, StyleValues } from './studio.ts';

export interface Landing extends Spot {
  /** What it goes into. */
  into: LaidOut;
  /** The element of the code that it goes before, or null for the end. */
  before: string | null;
}

/** How far out of its box an element is dragged before it leaves it, so that a slip does not take it out. */
export const SLIP = 16;
/** How much of a box beside it an element may fill to go into it. A card on another card changes places. */
const FITS = 0.6;
/** What is pressed or looked at as one thing, and takes a place in any row. */
const PIECE = /^(a|button|input|select|label|span|img|svg)$/i;
/** What only lays things out, so that one often goes into another. A card is never dropped into a card. */
const PLAIN = /^(div|section|main|Stack|Row|Grid)$/;

/** Whether it is a card or the like, or a part of one. */
function isCard(n: LaidOut, all: LaidOut[]): boolean {
  if (n.parent === null) return false;
  const around = all.find((o) => o.key === n.parent);
  return !!n.edged || !!n.filled || (!!around && isCard(around, all));
}

/** Whether what is dragged may go into `to` by its size and its kind. */
function fits(
  element: SourceElement,
  node: LaidOut,
  to: LaidOut,
  into: SourceElement,
  nodes: LaidOut[],
  /** All that lies on the artboard that it goes to. */
  all = nodes,
): boolean {
  if (into.name === element.name && !PLAIN.test(into.name)) return false;
  const [{ w, h }, room] = [node.box, to.box];
  // One thing by itself takes the width that there is: in a card, and a button or the like in a row too.
  const alone = !nodes.some(
    (n) => n.parent === node.key && !/^(svg|span|strong|em|b|i)$/i.test(n.tag),
  );
  if (alone && to.lays !== 'row' && isCard(to, all)) return true;
  if (alone && PIECE.test(node.tag) && h <= room.h + 2) return true;
  return w <= room.w && h <= room.h && w * h <= room.w * room.h * FITS;
}

/** The same for a node of one of `elements`. */
function hasRoom(
  elements: SourceElement[],
  node: LaidOut,
  to: LaidOut,
  into: SourceElement,
  nodes: LaidOut[],
  all = nodes,
): boolean {
  const element = elements.find((e) => e.id === idOf(node.key));
  return !!element && fits(element, node, to, into, nodes, all);
}

/** The component that an element is written in, by its outermost element. */
export function writtenIn(elements: SourceElement[], e: SourceElement): string {
  const around = elements.find((o) => o.id === e.parent);
  return around ? writtenIn(elements, around) : e.id;
}

/**
 * What takes several elements before `before` among those in `there`, or to their end, in the order that they
 * are given: where each goes, counted without itself and after those before it have moved.
 */
export function movesTo(there: string[], ids: string[], before: string | null) {
  const list = [...there];
  return ids.map((id) => {
    const was = list.indexOf(id);
    if (was >= 0) list.splice(was, 1);
    const index = before === null ? list.length : list.indexOf(before);
    list.splice(index, 0, id);
    return { id, index };
  });
}

/** The spot, with what it goes into and before. */
function landingAt(
  elements: SourceElement[],
  nodes: LaidOut[],
  artboard: Box,
  p: Point,
  suits: (e: SourceElement) => boolean,
  own?: string,
): Landing | null {
  const spot = spotFor(elements, nodes, artboard, { p, suits, own });
  const into = nodes.find((n) => n.key === spot?.parent);
  if (!spot || !into) return null;
  const beside = elements.filter((e) => e.parent === spot.parent && e.direct);
  return { ...spot, into, before: beside[spot.index]?.id ?? null };
}

/**
 * Where `node` lands at `p` of an artboard, `slip` pixels of the screen being one of the artboard's. Null
 * when it stays in what it is in, where it only changes places. One that lies freely goes into a card or the
 * like that it was not over before, and moves everywhere else. All of `along` are dragged with it, and have to
 * have room there too.
 */
export function landingFor(
  elements: SourceElement[],
  nodes: LaidOut[],
  artboard: Box,
  node: LaidOut,
  p: Point,
  slip = 1,
  along: LaidOut[] = [],
): Landing | null {
  if (!contains({ ...artboard, x: 0, y: 0 }, p)) return null;
  const id = idOf(node.key);
  const element = elements.find((e) => e.id === id);
  /** What is dragged, with all that is in it. */
  const gone = new Set([node, ...along].map((n) => n.key));
  for (const n of nodes) if (n.parent !== null && gone.has(n.parent)) gone.add(n.key);
  const taken = new Set([...gone].map(idOf));
  const [others, left] = [
    elements.filter((e) => !taken.has(e.id)),
    nodes.filter((n) => !gone.has(n.key)),
  ];
  const laid = (key: string | null | undefined) => left.find((n) => n.key === key);
  const own = laid(node.parent);
  if (!element?.parent || !own) return null;

  const written = (e: SourceElement) => writtenIn(elements, e);
  const home = others.find((e) => e.id === element.parent);
  // What a loop makes may use words of the loop, which are not there outside it.
  if (!home || element.repeated) return null;
  /** Whether it is in the one with that key, at any depth. */
  const isIn = (n: LaidOut | undefined, key: string): boolean =>
    !!n && (n.parent === key || isIn(laid(n.parent), key));
  const middle = { x: node.box.x + node.box.w / 2, y: node.box.y + node.box.h / 2 };
  const suits = (e: SourceElement): boolean => {
    if (e === home) return true;
    const into = laid(e.id);
    if (!into || written(e) !== written(home)) return false;
    if (node.free && (!isCard(into, left) || isIn(own, e.id) || contains(into.box, middle)))
      return false;
    return (
      along.every((n) => hasRoom(elements, n, into, e, nodes)) &&
      (isIn(own, e.id) || fits(element, node, into, e, nodes))
    );
  };
  const lands = landingAt(others, left, artboard, p, suits, home.id);
  if (!lands || lands.into === own) return null;
  if (!node.free && !isIn(lands.into, own.key)) {
    const by = SLIP * slip;
    const { x, y, w, h } = own.box;
    if (contains({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by }, p)) return null;
  }
  return lands;
}

/** An artboard as it is drawn now. */
export interface Drawing {
  elements: SourceElement[];
  nodes: LaidOut[];
}

/** Whether an element can go to another artboard: not when it holds everything, or a loop makes it. */
export const leaves = (e: SourceElement | undefined): e is SourceElement =>
  !!e?.parent && !e.repeated;

/** Where `node` of one artboard, and `along` with it, land at `p` of another one, or null when that has no
 * place for them. */
export function landingOn(
  from: Drawing,
  node: LaidOut,
  to: Drawing,
  artboard: Box,
  p: Point,
  along: LaidOut[] = [],
): Landing | null {
  const element = from.elements.find((e) => e.id === idOf(node.key));
  if (!leaves(element)) return null;
  const suits = (e: SourceElement): boolean => {
    const into = to.nodes.find((n) => n.key === e.id);
    // What holds everything takes it in any case.
    const room = (n: LaidOut) => hasRoom(from.elements, n, into!, e, from.nodes, to.nodes);
    return !!into && (into.parent === null || [node, ...along].every(room));
  };
  return landingAt(to.elements, to.nodes, artboard, p, suits);
}

/** What the style of an element needs to be in its new place. `nodes` is all that lay on its artboard. */
export function styleIn(
  { style }: SourceElement,
  node: LaidOut,
  nodes: LaidOut[],
  to: Pick<Landing, 'row' | 'column' | 'width'> & { at: Point | null },
): StyleValues {
  const { w, h } = node.box;
  const { x = 0, y = 0 } = node.holding ?? {};
  // A group shows nothing itself, and its own size may say anything.
  const size: StyleValues = node.holding
    ? { width: Math.ceil(w + x), height: Math.ceil(h + y) }
    : {};
  const without = (names: string[]): StyleValues =>
    Object.fromEntries(names.filter((name) => style[name]).map((name) => [name, null]));
  if (to.at)
    return {
      // These would pull at its other side.
      ...without(['right', 'bottom', 'inset']),
      position: 'absolute',
      left: to.at.x - x,
      top: to.at.y - y,
      width: Math.ceil(w),
      ...size,
    };
  const out: StyleValues = { ...size };
  // What let a picture be wider than what holds it, which it is not to be here.
  if (node.free && style.maxWidth && 'value' in style.maxWidth && style.maxWidth.value === 'none')
    out.maxWidth = null;
  if (node.free) {
    Object.assign(out, without(['position', 'left', 'top', 'right', 'bottom', 'inset']));
    // What lies freely in it is placed from its corner still.
    if (nodes.some((n) => n.parent === node.key && n.free)) out.position = 'relative';
  }
  if (style.width && w > to.width * 0.8) out.maxWidth = '100%';
  // It keeps its own width in a column, unless it was as wide as there was room.
  const around = nodes.find((n) => n.key === node.parent);
  const wide = !node.free && !!around && w >= around.box.w * 0.8 && around.lays !== 'row';
  if (to.column && PIECE.test(node.tag) && !wide && !style.alignSelf) out.alignSelf = 'flex-start';
  const written = style.alignSelf;
  if (to.row && written && 'value' in written && written.value === 'flex-start')
    out.alignSelf = null;
  return out;
}
