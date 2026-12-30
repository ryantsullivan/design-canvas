// The stickers the page offers, as the exports draw them too, so that they look the same on every computer.
// One with another name, from Claude or a later version, shows its name.
import all from '../../../crates/board-draw/stickers.json' with { type: 'json' };

/** `shapes` are elements of an SVG that fill a square of 24. */
export const STICKERS: { name: string; label: string; shapes: string }[] = all;
export const stickerOf = (name: string | undefined) => STICKERS.find((s) => s.name === name);

interface Drawn {
  path: Path2D;
  fill: string | null;
  stroke: string | null;
  width: number;
  cap: CanvasLineCap;
  join: CanvasLineJoin;
}
const drawn = new Map<string, Drawn[]>();

function shapesOf({ name, shapes }: { name: string; shapes: string }): Drawn[] {
  const known = drawn.get(name);
  if (known) return known;
  const svg = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg">${shapes}</svg>`,
    'image/svg+xml',
  ).documentElement;
  const made = [...svg.children].map((el): Drawn => {
    const n = (key: string) => Number(el.getAttribute(key) ?? 0);
    const color = (key: string, or: string | null) => {
      const value = el.getAttribute(key) ?? or;
      return value === 'none' ? null : value;
    };
    const path = new Path2D(el.getAttribute('d') ?? '');
    if (el.localName === 'rect')
      path.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx') || n('ry'));
    if (el.localName === 'circle') path.arc(n('cx'), n('cy'), n('r'), 0, 2 * Math.PI);
    if (el.localName === 'ellipse')
      path.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, 2 * Math.PI);
    return {
      path,
      // What only has a line around it is not filled.
      fill: color('fill', el.hasAttribute('stroke') ? null : 'black'),
      stroke: color('stroke', null),
      width: el.hasAttribute('stroke-width') ? n('stroke-width') : 1,
      cap: (el.getAttribute('stroke-linecap') ?? 'butt') as CanvasLineCap,
      join: (el.getAttribute('stroke-linejoin') ?? 'miter') as CanvasLineJoin,
    };
  });
  drawn.set(name, made);
  return made;
}

/** Draw a sticker around a point. */
export function paintSticker(
  pen: CanvasRenderingContext2D,
  sticker: { name: string; shapes: string },
  at: { x: number; y: number },
  side: number,
) {
  pen.save();
  pen.translate(at.x - side / 2, at.y - side / 2);
  pen.scale(side / 24, side / 24);
  for (const { path, fill, stroke, width, cap, join } of shapesOf(sticker)) {
    if (fill) {
      pen.fillStyle = fill;
      pen.fill(path);
    }
    if (stroke) {
      [pen.strokeStyle, pen.lineWidth, pen.lineCap, pen.lineJoin] = [stroke, width, cap, join];
      pen.stroke(path);
    }
  }
  pen.restore();
}
