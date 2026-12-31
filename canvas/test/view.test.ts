import { expect, it } from 'vitest';
import { besideAll } from '../src/Comments';
import { meets, type Box } from '../src/geometry';
import {
  clearOfReview,
  closeTo,
  fitted,
  partway,
  revealed,
  seeing,
  stepped,
  tagBeside,
  toCanvas,
  toScreen,
  zoomed,
  zoomedIn,
  type Size,
} from '../src/view';

it('zooms around the pointer', () => {
  const v = { x: 10, y: 20, zoom: 1 };
  const at = { x: 200, y: 100 };
  expect(toCanvas(zoomed(v, 2, at), at)).toEqual(toCanvas(v, at));
  expect(zoomed(v, 100, at).zoom).toBe(8);
  expect(stepped(1, 1)).toBe(1.5);
  expect(stepped(0.6, -1)).toBe(0.5);
});

it('fits and reveals', () => {
  const size = { w: 1000, h: 800 };
  const v = fitted({ x: 100, y: 100, w: 1776, h: 100 }, size);
  expect(v.zoom).toBe(0.5);
  expect(v.x + 100 * v.zoom).toBe(56);
  const still = { x: 0, y: 0, zoom: 1 };
  expect(revealed(still, { x: 100, y: 100, w: 50, h: 50 }, size)).toEqual(still);
  expect(revealed(still, { x: 990, y: 100, w: 50, h: 50 }, size).x).toBe(-80);
});

it('keeps a name tag in the window and off what it marks', () => {
  const size = { w: 1000, h: 800 };
  const tag = (x: number, y: number, w: number, h: number) => tagBeside({ x, y, w, h }, size);
  expect(tag(100, 100, 200, 100)).toEqual({ x: 304, y: 204, moved: false });
  // At the right edge it stays below, and at the lower one it goes above.
  expect(tag(700, 100, 400, 100)).toEqual({ x: 940, y: 204, moved: true });
  expect(tag(100, 600, 200, 180)).toEqual({ x: 304, y: 576, moved: true });
  // A box taller than the window has it beside, on the side with room.
  expect(tag(500, -50, 600, 900)).toEqual({ x: 440, y: 714, moved: true });
  // One that fills the window has it inside.
  expect(tag(-50, -50, 1100, 900)).toEqual({ x: 940, y: 714, moved: true });
  // Out of sight it goes along.
  expect(tag(2000, 100, 100, 100).moved).toBe(false);

  // It covers no words beside the box: another corner is free, or else the end of the row.
  const one = { x: 100, y: 100, w: 100, h: 40 };
  const next = { x: 200, y: 100, w: 100, h: 200 };
  expect(tagBeside(one, size, [one, next])).toEqual({ x: 204, y: 76, moved: true });
  // A mark where it would hang from the corner is passed.
  const mark = { x: 210, y: 140, w: 24, h: 24 };
  expect(tagBeside(one, size, [], [mark])).toEqual({ x: 150, y: 144, moved: true });
  // It never goes so far that it seems to be on something else.
  const wide = { x: 90, y: 140, w: 400, h: 24 };
  expect(tagBeside(one, size, [], [wide])).toEqual({ x: 204, y: 76, moved: true });
  const cells = [0, 1, 2].flatMap((row) =>
    [0, 1, 2].map((column) => ({ x: 100 + column * 100, y: 100 + row * 40, w: 100, h: 40 })),
  );
  expect(tagBeside(cells[4]!, size, cells)).toEqual({ x: 404, y: 140, moved: true });
});

it('goes from one view to another through the middle of both', () => {
  const size = { w: 1000, h: 800 };
  const [from, to] = [
    { x: 0, y: 0, zoom: 1 },
    { x: -2000, y: 300, zoom: 0.25 },
  ];
  expect(partway(from, to, 0, size)).toEqual(from);
  expect(partway(from, to, 1, size)).toEqual(to);
  const half = partway(from, to, 0.5, size);
  expect(half.zoom).toBe(0.5);
  const middle = (v: typeof from) => toCanvas(v, { x: 500, y: 400 });
  expect(middle(half).x).toBeCloseTo((middle(from).x + middle(to).x) / 2);
  expect(middle(half).y).toBeCloseTo((middle(from).y + middle(to).y) / 2);
});

it('puts the card of a comment off its pin, what it is about and other cards', () => {
  const room = { w: 1000, h: 800 };
  const size = { w: 320, h: 300 };
  // To the left where the right has no room.
  expect(besideAll({ x: 950, y: 400 }, size, null, room, []).left).toBeLessThanOrEqual(630);
  expect(besideAll({ x: 100, y: 400 }, size, null, room, [])).toEqual({ left: 136, top: 368 });
  const other = { x: 130, y: 300, w: 400, h: 200 };
  const { left, top } = besideAll({ x: 100, y: 400 }, size, null, room, [other]);
  expect(meets({ x: left, y: top, ...size }, other)).toBe(false);
});

it('in a low window something large is shown from its beginning, at a size to read', () => {
  const low = { w: 360, h: 82 };
  const view = closeTo({ x: 500, y: 300, w: 1280, h: 844 }, low);
  expect(view.zoom).toBe(0.5);
  expect(toScreen(view, { x: 500, y: 300, w: 10, h: 10 })).toMatchObject({ x: 8 });
  // In any other all of it shows.
  const usual = { w: 1000, h: 700 };
  const box = { x: 0, y: 0, w: 1280, h: 844 };
  expect(closeTo(box, usual)).toEqual(fitted(box, usual));
});

it('zooming in goes to what is there', () => {
  const size = { w: 400, h: 200 };
  const from = { x: 0, y: 0, zoom: 0.05 };
  const box = { x: 200, y: 200, w: 1000, h: 800 };
  let view = from;
  for (const zoom of [0.1, 0.25, 0.5, 1]) view = zoomedIn(view, zoom, [box], size);
  const on = toScreen(view, box);
  expect(on.x < 400 && on.x + on.w > 0 && on.y < 200 && on.y + on.h > 0).toBe(true);
  // Out, it stays where it is.
  expect(zoomedIn(from, 0.02, [box], size)).toEqual(zoomed(from, 0.02, { x: 200, y: 100 }));
});

it('a fitted view keeps clear of the bar for suggestions where that would lie on it', () => {
  const fit = (box: Box, window: Size, isReviewed: boolean) => {
    const view = clearOfReview(box, window, isReviewed, (size) => fitted(box, size));
    const at = toScreen(view, box);
    return at.y + at.h;
  };
  const small = { w: 720, h: 370 };
  const high = { x: 0, y: 0, w: 1000, h: 2000 };
  expect(fit(high, small, true)).toBeLessThan(370 - 116);
  expect(fit(high, small, false)).toBeGreaterThan(370 - 116);
  // What is not that low stays where it was.
  const flat = { x: 0, y: 0, w: 1000, h: 100 };
  expect(fit(flat, small, true)).toBe(fit(flat, small, false));
});

it('the name of the AI stays against what it is on when there is a card beside that', () => {
  const heading = { x: 475, y: 205, w: 137, h: 22 };
  const words = [heading, { x: 475, y: 224, w: 300, h: 14 }];
  const card = { x: 652, y: 170, w: 320, h: 330 };
  const pin = { x: 616, y: 172, w: 30, h: 30 };
  const { x, y } = tagBeside(heading, { w: 1000, h: 800 }, words, [card, pin]);
  expect(y).toBeLessThan(heading.y);
  expect(x).toBeGreaterThanOrEqual(heading.x);
  expect(x).toBeLessThan(heading.x + heading.w);
});

it('goes to what changed when none of it is in view, and to the nearest when it is far apart', () => {
  const window = { w: 1000, h: 800 };
  const still = { x: 0, y: 0, zoom: 1 };
  const box = (x: number, y: number): Box => ({ x, y, w: 200, h: 200 });
  const sees = (v: typeof still, b: Box) => meets(toScreen(v, b), { x: 0, y: 0, w: 1000, h: 800 });
  expect(seeing(still, [], window)).toBe(still);
  expect(seeing(still, [box(9000, 0), box(100, 100)], window)).toBe(still);
  const both = [box(3000, 0), box(3300, 0)];
  expect(both.every((b) => sees(seeing(still, both, window), b))).toBe(true);
  expect(sees(seeing(still, [box(-5000, -5000), box(4000, 4000)], window), box(4000, 4000))).toBe(
    true,
  );
  expect(sees(seeing(still, [box(0, 9000), box(8000, 0)], window), box(8000, 0))).toBe(true);
});
