// Where the person is looking: how the canvas is moved and scaled inside its window.
import { around, meets, type Box, type Point } from './geometry';

export interface View {
  /** Where the canvas's own zero point is in the window, in screen pixels. */
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  w: number;
  h: number;
}

export const LEAST_ZOOM = 0.05;
/** How far out it goes only to show all of a large design at once. */
const FARTHEST = 0.005;
export const MOST_ZOOM = 8;
const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

const within = (zoom: number, least = LEAST_ZOOM) => Math.min(MOST_ZOOM, Math.max(least, zoom));

export const toCanvas = (v: View, p: Point): Point => ({
  x: (p.x - v.x) / v.zoom,
  y: (p.y - v.y) / v.zoom,
});

export const toScreen = (v: View, b: Box): Box => ({
  x: b.x * v.zoom + v.x,
  y: b.y * v.zoom + v.y,
  w: b.w * v.zoom,
  h: b.h * v.zoom,
});

/** The room a name tag takes, and how far it is from its box. */
const TAG = { w: 56, h: 20, gap: 4 };

/**
 * Where a name tag goes, beside a box on the screen. It hangs from the lower right corner. At an edge of
 * the window it moves to another side, and over the box only when the box fills the window. It covers none
 * of `words` when it can be beside another corner, or else at the end of the row or above or below the
 * column that the box is in.
 */
export function tagBeside(
  box: Box,
  window: { w: number; h: number },
  words: Box[] = [],
  marks: Box[] = [],
): Point & { moved: boolean } {
  const usual = tagAt(box, window);
  const { w, h, gap } = TAG;
  const covers = (p: Point) => [...words, ...marks].some((b) => meets(b, { ...p, w, h }));
  if (!covers(usual)) return usual;
  const [above, below] = [box.y - gap - h, box.y + box.h + gap];
  const [before, after] = [box.x - gap - w, box.x + box.w + gap];
  const all = around(words) ?? box;
  // Along the edge it is at, past a mark that is there, for as far as it still touches the box.
  const past = marks
    .filter((b) => meets(b, { ...usual, w, h }))
    .flatMap((b) => [b.x - gap - w, b.x + b.w + gap].map((x) => ({ x, y: usual.y })))
    .filter(({ x }) => x >= before && x <= after);
  const corners = (x: number) => [below, above].map((y) => ({ x, y }));
  // Against its edge comes before the side where the usual place is not, which can be on something else.
  const against = [box.x + box.w - w, box.x].flatMap(corners);
  const beside = [...corners(after), ...(box.w >= w ? against : []), ...corners(before)];
  const inRow = [all.x + all.w + gap, all.x - gap - w].map((x) => ({ x, y: box.y }));
  const inColumn = [all.y - gap - h, all.y + all.h + gap].map((y) => ({ x: box.x, y }));
  const free = [...past, ...beside, ...inRow, ...inColumn].find(
    ({ x, y }) =>
      x >= gap &&
      y >= gap &&
      x + w <= window.w - gap &&
      y + h <= window.h - DOCK - gap &&
      !covers({ x, y }),
  );
  return free ? { ...free, moved: true } : usual;
}

function tagAt(box: Box, window: { w: number; h: number }): Point & { moved: boolean } {
  const { w, h, gap } = TAG;
  const corner = { x: box.x + box.w + gap, y: box.y + box.h + gap };
  const last = { x: window.w - w - gap, y: window.h - DOCK - gap - h };
  const seen = box.x < window.w && box.y < window.h && box.x + box.w > 0 && box.y + box.h > 0;
  if (!seen || (corner.x <= last.x && corner.y <= last.y)) return { ...corner, moved: false };
  const above = box.y - gap - h;
  const left = box.x - gap - w;
  const within = (at: number, most: number) => Math.max(gap, Math.min(at, most));
  const y = corner.y > last.y && above >= gap ? above : within(corner.y, last.y);
  const clear = y + h <= box.y || y >= box.y + box.h;
  const x = corner.x > last.x && !clear && left >= gap ? left : within(corner.x, last.x);
  return { x, y, moved: true };
}

/** Scaled to `zoom` with the place under `at` staying there. */
export function zoomed(v: View, zoom: number, at: Point): View {
  // Out there already, it does not come closer when it is to go out.
  const next = within(zoom, Math.min(LEAST_ZOOM, v.zoom));
  const p = toCanvas(v, at);
  return { zoom: next, x: at.x - p.x * next, y: at.y - p.y * next };
}

/** The next step of the zoom in or out. */
export function stepped(zoom: number, by: 1 | -1): number {
  if (by > 0) return STEPS.find((s) => s > zoom * 1.001) ?? MOST_ZOOM;
  return [...STEPS].reverse().find((s) => s < zoom * 0.999) ?? Math.min(LEAST_ZOOM, zoom);
}

/** How high the row of an artboard's name is, with the space under it. */
export const LABEL = 26;

/** How much of the foot of the canvas the dock takes, with the room under it. */
export const DOCK = 62;

/** The room above something that is zoomed to: for its toolbar, and the name of an artboard or an item's dots. */
export const ABOVE = 88;

/** All of `box` in the middle of the window, with room around it and `above` it, no larger than `most`. */
export function fitted(box: Box, size: Size, most = 1, room = 56, above = room): View {
  // In a small window, which one that is zoomed in to 400% is, the room would be all there is.
  room = Math.min(room, size.w * 0.12, size.h * 0.12);
  above = Math.min(above, size.h * 0.22);
  const zoom = within(
    Math.min(
      most,
      (size.w - 2 * room) / Math.max(1, box.w),
      (size.h - room - above) / Math.max(1, box.h),
    ),
    FARTHEST,
  );
  return {
    zoom,
    x: (size.w - box.w * zoom) / 2 - box.x * zoom,
    y: (size.h + above - room - box.h * zoom) / 2 - box.y * zoom,
  };
}

/** How much more the bar for suggestions takes, over the dock. */
const REVIEW = 56;

/**
 * The view that `fit` gives of `box` in the room over the dock, and where the bar for suggestions would lie on it,
 * in the room over that bar.
 */
export function clearOfReview(
  box: Box,
  window: Size,
  isReviewed: boolean,
  fit: (size: Size) => View,
): View {
  const size = { w: window.w, h: window.h - DOCK };
  const view = fit(size);
  const at = toScreen(view, box);
  // In a window that has no room for two bars it is elsewhere.
  if (!isReviewed || isShort(window) || at.y + at.h <= size.h - REVIEW) return view;
  return fit({ ...size, h: size.h - REVIEW });
}

/** Whether a window is so low that all of something large in it is too small to read, as at 400%. */
export const isLow = (size: Size): boolean => size.h < 200;
/** Whether a window has no room for two bars at the bottom. */
export const isShort = (size: Size): boolean => size.w <= 720 && size.h <= 312;
/** As large as something has to be to be read. */
export const LEGIBLE = 0.5;

/** All of `box`, or its beginning where all of it would be too small to read. */
export function closeTo(box: Box, size: Size, most = 1, room = 56, above = room): View {
  const all = fitted(box, size, most, room, above);
  if (!isLow(size) || all.zoom >= LEGIBLE) return all;
  const edge = 8;
  const wide = (size.w - 2 * edge) / Math.max(1, box.w);
  const zoom = Math.min(most, 1, Math.max(LEGIBLE, wide));
  const x = Math.max(edge, (size.w - box.w * zoom) / 2);
  return { zoom, x: x - box.x * zoom, y: Math.min(above, LABEL + edge) - box.y * zoom };
}

/** One step of the zoom, from the middle of the window. Where that would lead to an empty place, it goes to what is
 * `picked`, or the nearest of `all`, as far as that is in view. */
export function zoomedIn(
  v: View,
  zoom: number,
  all: Box[],
  size: Size,
  picked: Box | null = null,
): View {
  const middle = { x: size.w / 2, y: size.h / 2 };
  const next = zoomed(v, zoom, middle);
  if (zoom <= v.zoom) return next;
  const inView = (at: View, some: Box[]) =>
    some
      .map((b) => toScreen(at, b))
      .filter((b) => b.x < size.w && b.x + b.w > 0 && b.y < size.h && b.y + b.h > 0);
  if (inView(next, all).length > 0) return next;
  const near = (b: Box) => ({
    x: Math.max(b.x, Math.min(middle.x, b.x + b.w)),
    y: Math.max(b.y, Math.min(middle.y, b.y + b.h)),
  });
  const far = (p: Point) => Math.hypot(p.x - middle.x, p.y - middle.y);
  const mine = picked ? inView(v, [picked]) : [];
  const [to] = (mine.length > 0 ? mine : inView(v, all)).map(near).sort((a, b) => far(a) - far(b));
  if (!to) return next;
  const on = toCanvas(v, to);
  return { zoom, x: middle.x - on.x * zoom, y: middle.y - on.y * zoom };
}

/** Partway from one view to another, at an even pace for the eye: `t` runs from 0 to 1. */
export function partway(from: View, to: View, t: number, size: Size): View {
  if (t >= 1) return to;
  const zoom = from.zoom * (to.zoom / from.zoom) ** t;
  // What is in the middle of the window goes straight from the one place to the other.
  const at = (v: View, side: 'x' | 'y', length: number) => (length / 2 - v[side]) / v.zoom;
  const place = (side: 'x' | 'y', length: number) => {
    const [a, b] = [at(from, side, length), at(to, side, length)];
    return length / 2 - (a + (b - a) * t) * zoom;
  };
  return { zoom, x: place('x', size.w), y: place('y', size.h) };
}

/** Moved only as far as it takes to bring `box` into the window, clear of the dock at its foot. */
export function revealed(v: View, box: Box, window: Size, room = 40): View {
  const size = { w: window.w, h: window.h - DOCK };
  const b = toScreen(v, box);
  const shift = (from: number, length: number, room_: number, size_: number) => {
    if (length + 2 * room_ > size_)
      return from > room_ || from + length < size_ - room_ ? room_ - from : 0;
    if (from < room_) return room_ - from;
    return Math.min(0, size_ - room_ - from - length);
  };
  return { ...v, x: v.x + shift(b.x, b.w, room, size.w), y: v.y + shift(b.y, b.h, room, size.h) };
}

/** Where to look so that one of `boxes` is in view: as it is when one is already. */
export function seeing(v: View, boxes: Box[], window: Size): View {
  const seen = { x: 0, y: 0, w: window.w, h: window.h - DOCK };
  const isSeen = (at: View) => boxes.some((b) => meets(toScreen(at, b), seen));
  if (boxes.length === 0 || isSeen(v)) return v;
  const all = revealed(v, around(boxes)!, window);
  if (isSeen(all)) return all;
  // Too far apart to be seen together, so it goes to the nearest.
  const far = (b: Box) => {
    const at = toScreen(v, b);
    return Math.hypot(at.x + at.w / 2 - seen.w / 2, at.y + at.h / 2 - seen.h / 2);
  };
  return revealed(
    v,
    boxes.reduce((a, b) => (far(b) < far(a) ? b : a)),
    window,
  );
}

/** Moved or scaled by the wheel, in a window at `at`: Control or Command scales, and Shift goes across. */
export function wheeled(v: View, e: WheelEvent, at: { left: number; top: number }): View {
  const line = e.deltaMode === 1 ? 16 : 1;
  if (e.ctrlKey || e.metaKey) {
    const by = Math.exp(-Math.max(-60, Math.min(60, e.deltaY * line)) * 0.01);
    return zoomed(v, v.zoom * by, { x: e.clientX - at.left, y: e.clientY - at.top });
  }
  const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
  return { ...v, x: v.x - dx * line, y: v.y - dy * line };
}

/** How far a press goes before it is a drag. */
export const SLACK = 3;
/** The same for a finger that taps or holds, which is never quite still. */
export const slack = (e: { pointerType: string }): number =>
  e.pointerType === 'touch' ? 12 : SLACK;
