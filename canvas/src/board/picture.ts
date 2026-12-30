// Keeps a board that has very much in view moving smoothly: while it pans and zooms, the picture of a
// moment ago is moved along, and only what comes into view beside it is drawn. Once the board is
// still, it is drawn whole again.
import type { Box } from '../geometry';
import type { Size, View } from '../view';
import { paint, type Scene } from './paint';

/** A board that takes longer than this to draw, in milliseconds, is moved as a picture. */
const SLOW = 4;
/** The least share of the window the picture has to fill, and how much larger or smaller it may be. */
const FILLS = 0.5;
const [SMALLEST, LARGEST] = [0.6, 1.8];

/** Where in a window at `now` the whole window at `then` is, at whole pixels of the screen. */
export function movedTo(then: View, now: View, size: Size, ratio: number): Box {
  const by = now.zoom / then.zoom;
  const whole = (n: number) => Math.round(n * ratio) / ratio;
  return {
    x: whole(now.x - then.x * by),
    y: whole(now.y - then.y * by),
    w: by === 1 ? size.w : whole(size.w * by),
    h: by === 1 ? size.h : whole(size.h * by),
  };
}

/** The parts of a window that `box` leaves open: above, below, and at both sides of it. */
export function besides(box: Box, size: Size): Box[] {
  const clamp = (n: number, most: number) => Math.min(most, Math.max(0, n));
  const [left, right] = [clamp(box.x, size.w), clamp(box.x + box.w, size.w)];
  const [top, bottom] = [clamp(box.y, size.h), clamp(box.y + box.h, size.h)];
  return [
    { x: 0, y: 0, w: size.w, h: top },
    { x: 0, y: bottom, w: size.w, h: size.h - bottom },
    { x: 0, y: top, w: left, h: bottom - top },
    { x: right, y: top, w: size.w - right, h: bottom - top },
  ].filter((b) => b.w > 0 && b.h > 0);
}

const SAME = [
  'order',
  'marks',
  'picked',
  'hovered',
  'boxes',
  'look',
  'writing',
  'size',
  'ratio',
  'pictures',
] as const;

export class Picture {
  private sheet: HTMLCanvasElement | null = null;
  /** What the picture shows; nothing when the board is quick enough to draw. */
  private shows: Scene | null = null;

  /** Draw the board. Gives whether it has to be drawn once more: at once, or when it is still. */
  draw(pen: CanvasRenderingContext2D, scene: Scene): 'now' | 'still' | null {
    if (scene.moving && this.along(pen, scene)) return 'still';
    const start = performance.now();
    const rough = paint(pen, scene);
    const slow = performance.now() - start > SLOW && scene.extra.length === 0;
    this.shows = slow ? scene : null;
    if (slow) this.keep(pen.canvas);
    return rough ? 'now' : null;
  }

  private keep(from: HTMLCanvasElement) {
    const sheet = (this.sheet ??= document.createElement('canvas'));
    if (sheet.width !== from.width) sheet.width = from.width;
    if (sheet.height !== from.height) sheet.height = from.height;
    sheet.getContext('2d', { alpha: false })!.drawImage(from, 0, 0);
  }

  private along(pen: CanvasRenderingContext2D, scene: Scene): boolean {
    const { shows, sheet } = this;
    if (!shows || !sheet || scene.extra.length > 0) return false;
    if (SAME.some((key) => shows[key] !== scene[key])) return false;
    const { view, size, ratio } = scene;
    const by = view.zoom / shows.view.zoom;
    if (by < SMALLEST || by > LARGEST) return false;
    const to = movedTo(shows.view, view, size, ratio);
    const open = besides(to, size);
    const area = open.reduce((sum, b) => sum + b.w * b.h, 0);
    if (area > (1 - FILLS) * size.w * size.h) return false;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.drawImage(sheet, to.x, to.y, to.w, to.h);
    for (const part of open) paint(pen, scene, part);
    return true;
  }
}
