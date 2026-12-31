// What a press on an artboard is about. A card, a group and a row of a table move as one, so a press picks
// all of it, and a double click goes inside.
import { elementAt, meets, type Box, type Point } from './geometry.ts';
import { kindOf, type Sort } from './names.ts';
import { amongWords } from './line.ts';
import { idOf, type LaidOut } from './protocol.ts';
import type { SourceElement } from './studio.ts';

type Find = (id: string) => SourceElement | undefined;

/** Components that are one thing to people, whatever they are made of. */
const WHOLE: Sort[] = ['button', 'card', 'chart', 'field', 'link', 'person', 'picture', 'video'];
/** Those that only divide up what holds them. */
const SECTION = /(Header|Content|Footer|Body|Media|Area)$/;
/** What makes a box stand out from what is behind it. */
const LOOKS = ['background', 'backgroundColor', 'border', 'boxShadow', 'outline'];
/** The part of an artboard from which on a box is the page, and no thing on it. */
export const PAGE = 0.6;

/** The nodes of an artboard, with those around others only where they are parts written in the artboard. What
 * else lies around an element with an id, such as a hint, is nothing of its own to people. */
export function withParts(nodes: LaidOut[], elements: SourceElement[]): LaidOut[] {
  if (!nodes.some((n) => n.part)) return nodes;
  const parts = new Set(elements.flatMap((e) => e.component ?? []));
  const names = new Map(elements.map((e) => [e.id, e.name]));
  const out = new Map<string, string | null>();
  for (const n of nodes)
    if (n.part && !parts.has(names.get(idOf(n.key)) ?? '')) out.set(n.key, n.parent);
  const holder = (key: string | null): string | null =>
    key !== null && out.has(key) ? holder(out.get(key)!) : key;
  return nodes.flatMap((n) => (out.has(n.key) ? [] : [{ ...n, parent: holder(n.parent) }]));
}

/**
 * The nodes of an artboard, with room to press on for texts that have no words yet. Nothing on the artboard
 * moves for it: a line goes below what is before it or, when something stands there already, above that.
 */
export function withRoom(nodes: LaidOut[], isText: (n: LaidOut) => boolean): LaidOut[] {
  if (!nodes.some((n) => n.blank)) return nodes;
  const blank = new Set(nodes.filter((n) => n.blank && isText(n)));
  const boxes = new Map<LaidOut, Box>();
  for (const n of blank) {
    if (boxes.has(n)) continue;
    const beside = nodes.filter((o) => o.parent === n.parent && !o.free);
    const from = beside.indexOf(n);
    if (from < 0) {
      boxes.set(n, { ...n.box, h: Math.max(n.box.h, n.blank!), w: Math.max(n.box.w, n.blank!) });
      continue;
    }
    const around = nodes.find((o) => o.key === n.parent);
    // Side by side, each has a line of its own, around the place where it stands.
    if (around?.lays === 'row' || around?.lays === 'grid') {
      const [h, w] = [Math.max(n.box.h, n.blank!), Math.max(n.box.w, n.blank!)];
      const { y } = n.box;
      const most = around.box.y + around.box.h - h;
      const to = Math.max(around.box.y, Math.min(most, y - (h - n.box.h) / 2));
      boxes.set(n, { x: n.box.x, y: to, w, h });
      continue;
    }
    // Those that follow each other share the room.
    const end = beside.findIndex((o, i) => i > from && !blank.has(o));
    const all = beside.slice(from, end < 0 ? undefined : end);
    const [last, next] = [beside[from - 1]?.box, end < 0 ? undefined : beside[end]!.box];
    const most = all.reduce((h, o) => h + o.blank!, 0);
    const top = n.box.y;
    // Between two there is only the end of the one before to take.
    const above = !next || next.y >= top + most ? 0 : last ? Math.min(most, last.h * 0.4) : most;
    let y = top - above;
    // Alone in something, as in the middle of a cell, they stay inside it.
    const room = around?.box;
    if (!last && !next && room && all.every((o) => o.box.h === 0))
      y = Math.max(room.y, Math.min(y, room.y + room.h - most));
    for (const one of all) {
      const h = above ? (one.blank! / most) * above : one.blank!;
      const under = one.box.h === 0;
      boxes.set(one, {
        x: one.box.x,
        y: under ? y : one.box.y,
        w: Math.max(one.box.w, one.blank!),
        h: under ? h : one.box.h,
      });
      if (under) y += h;
    }
  }
  return nodes.map((n) => (boxes.has(n) ? { ...n, box: boxes.get(n)! } : n));
}

/** Whether an element is what everything on the artboard sits on. */
function isPage(node: LaidOut, nodes: LaidOut[], artboard: Pick<Box, 'w' | 'h'>): boolean {
  if (node.parent !== null) return false;
  if (node.box.w * node.box.h >= artboard.w * artboard.h * 0.98) return true;
  // Of several side by side, none is around the others.
  if (nodes.some((n) => n.parent === null && n !== node)) return false;
  if (node.words || !nodes.some((n) => n.parent === node.key)) return false;
  // With little on it, it is not as high as the artboard.
  return !(node.edged || node.filled) || node.box.w >= artboard.w - 1;
}

/** Whether an element is picked as one: a row, a box as Group makes it, or what looks like one thing. */
export function isPiece(
  node: LaidOut,
  nodes: LaidOut[],
  artboard: Pick<Box, 'w' | 'h'>,
  element: Find,
): boolean {
  if (node.tag === 'tr') return true;
  if (node.part) return node.box.w * node.box.h < artboard.w * artboard.h * PAGE;
  const e = element(idOf(node.key));
  if (!e) return false;
  if (node.parent === null) {
    const alone = !nodes.some((n) => n.parent === null && n !== node);
    if (alone || isPage(node, nodes, artboard)) return false;
  }
  // A bold word in a text is no thing in it.
  const words = amongWords(e, element);
  const inside = nodes.filter((n) => n.parent === node.key && !words.includes(idOf(n.key)));
  if (inside.length === 0) return false;
  if (/^[A-Z]/.test(e.name) && !SECTION.test(e.name) && WHOLE.includes(kindOf(e).sort)) return true;
  if (node.box.w * node.box.h < artboard.w * artboard.h * PAGE) {
    if (node.free || LOOKS.some((name) => e.style[name] !== undefined)) return true;
  }
  if (e.name !== 'div') return false;
  if (node.free) return inside.every((n) => n.free);
  const way = e.style.flexDirection;
  if (way && 'value' in way && way.value === 'inherit') return true;
  // In a grid or a plain box, a group has nothing of its own. In a row or a column it would say how it
  // lays out what it holds.
  const lays = nodes.find((n) => n.key === node.parent)?.lays;
  const bare = Object.keys(e.props).length + Object.keys(e.style).length === 0;
  return bare && inside.length > 1 && lays !== 'row' && lays !== 'column';
}

/** Whether an element is only what others are laid out in: nothing to see, or as big as the page. */
export function isLayout(
  node: LaidOut,
  nodes: LaidOut[],
  artboard: Pick<Box, 'w' | 'h'>,
  element: Find,
): boolean {
  if (isPage(node, nodes, artboard)) return true;
  const large = node.box.w * node.box.h >= artboard.w * artboard.h * PAGE;
  if (!nodes.some((n) => n.parent === node.key))
    // The main area of a screen with nothing in it yet.
    return large && !node.free && !node.words && /^(div|main|section)$/.test(node.tag);
  if (isPiece(node, nodes, artboard, element)) return false;
  return large || !(node.edged || node.filled || node.words);
}

/** The things that a box drawn on an artboard touches: whole pieces, and never what only lays them out. */
export function touched(
  nodes: LaidOut[],
  artboard: Pick<Box, 'w' | 'h'>,
  box: Box,
  element: Find,
): LaidOut[] {
  const look = (parent: string | null): LaidOut[] =>
    nodes
      .filter((n) => n.parent === parent)
      .flatMap((n) => {
        if (isLayout(n, nodes, artboard, element)) return look(n.key);
        const { w, h } = n.seen ?? n.box;
        const hidden = n.seen ? w === 0 || h === 0 : w === 0 && h === 0;
        return !hidden && meets(n.seen ?? n.box, box) ? [n] : [];
      });
  return look(null);
}

/**
 * What a press at a point picks: the element there, or the outermost piece around it that the person is
 * not inside of yet. `deep` always goes for the element. Null for the background.
 */
export function pressAt(
  nodes: LaidOut[] = [],
  artboard: Box,
  p: Point,
  { picked, element, deep }: { picked: string[]; element: Find; deep?: boolean },
): LaidOut | null {
  const under = elementAt(nodes, artboard, p);
  if (!under || deep) return under;
  const by = new Map(nodes.map((n) => [n.key, n]));
  /** The text that a bold word is in, unless it stands apart there. */
  const textOf = (n: LaidOut): LaidOut => {
    const parent = n.parent === null ? undefined : by.get(n.parent);
    const words = parent && !parent.lays ? amongWords(element(idOf(parent.key)), element) : [];
    return words.includes(idOf(n.key)) && !n.free ? textOf(parent!) : n;
  };
  const hit = textOf(under);
  const around = (n: LaidOut | undefined): LaidOut[] =>
    n ? [...around(n.parent === null ? undefined : by.get(n.parent)), n] : [];
  // What the person is inside of: all that is around what is picked.
  const open = new Set(picked.flatMap((key) => around(by.get(key)).slice(0, -1)));
  return (
    around(hit).find((n) => n === hit || (!open.has(n) && isPiece(n, nodes, artboard, element))) ??
    hit
  );
}
