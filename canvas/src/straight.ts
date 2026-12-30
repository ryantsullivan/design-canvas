// A straight line as the Line tool draws one: where its two ends are, and how it is written when one of them
// goes elsewhere.
import { lineBox, pathOf } from './drawn';
import type { Point } from './geometry';
import type { LaidOut } from './protocol';
import type { SourceElement } from './studio';

export type Ends = [Point, Point];

export interface Straight {
  /** The drawing, and the path in it. */
  node: LaidOut;
  path: string;
  /** Where they are on the artboard. */
  ends: Ends;
  /** How large the drawing is in its own numbers. */
  view: { w: number; h: number };
}

const N = String.raw`(-?[\d.]+)`;
const VIEW = new RegExp(`^0 0 ${N} ${N}$`);
const LINE = new RegExp(`^M${N} ${N}L${N} ${N}$`);

const said = (e: SourceElement, name: string): string => {
  const v = e.props[name];
  return v && 'value' in v ? String(v.value) : '';
};

/** The line that `node` is, if its code is one straight line that can lie anywhere. */
export function straightOf(elements: SourceElement[], node: LaidOut): Straight | null {
  if (node.tag !== 'svg' || !node.free || !node.at || node.key.includes('~')) return null;
  const e = elements.find((x) => x.id === node.key);
  const parts = elements.filter((x) => x.parent === node.key);
  if (!e || parts.length !== 1 || parts[0]!.name !== 'path') return null;
  // Turned or drawn at another scale, its ends are not where its numbers say.
  if (e.style.transform || e.style.rotate || e.style.scale) return null;
  if (said(e, 'preserveAspectRatio') !== 'none') return null;
  const view = VIEW.exec(said(e, 'viewBox'));
  const line = LINE.exec(said(parts[0]!, 'd'));
  if (!view || !line) return null;
  const [w, h] = [Number(view[1]), Number(view[2])];
  const [x1, y1, x2, y2] = line.slice(1).map(Number) as [number, number, number, number];
  if (!(w > 0 && h > 0) || ![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const { box } = node;
  const at = (x: number, y: number) => ({
    x: box.x + (x * box.w) / w,
    y: box.y + (y * box.h) / h,
  });
  return { node, path: parts[0]!.id, ends: [at(x1, y1), at(x2, y2)], view: { w, h } };
}

/** What the drawing is with its ends elsewhere: its box on the artboard, and its line in numbers of its own. */
export function drawnBetween(ends: Ends) {
  const box = lineBox(ends);
  const own = ends.map((p) => ({ x: p.x - box.x, y: p.y - box.y }));
  return { box, viewBox: `0 0 ${box.w} ${box.h}`, d: pathOf(own) };
}

/** The styles that show that before it is written, by the numbers that the drawing has until then. */
export function shownBetween({ node, view, path }: Straight, ends: Ends) {
  const { box } = drawnBetween(ends);
  const own = ends.map((p) => ({
    x: ((p.x - box.x) * view.w) / box.w,
    y: ((p.y - box.y) * view.h) / box.h,
  }));
  return {
    [node.key]: {
      left: `${node.at!.x + box.x - node.box.x}px`,
      top: `${node.at!.y + box.y - node.box.y}px`,
      right: 'auto',
      bottom: 'auto',
      width: `${box.w}px`,
      height: `${box.h}px`,
    },
    [path]: { d: `path("M${own[0]!.x} ${own[0]!.y}L${own[1]!.x} ${own[1]!.y}")` },
  };
}

/** How long a line is and which way it goes up, for the person who draws it. */
export function lineSaid([a, b]: Ends): string {
  const [dx, dy] = [b.x - a.x, a.y - b.y];
  // The same line either way round.
  const turn = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
  const angle = turn > 90 ? turn - 180 : turn <= -90 ? turn + 180 : turn;
  return `${Math.round(Math.hypot(dx, dy))} px, ${angle}°`;
}
