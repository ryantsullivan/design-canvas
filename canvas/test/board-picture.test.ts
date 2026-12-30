import { expect, it } from 'vitest';
import { besides, movedTo } from '../src/board/picture';

const size = { w: 1000, h: 800 };

it('finds where the window of a moment ago is now', () => {
  const then = { x: 100, y: 50, zoom: 1 };
  expect(movedTo(then, then, size, 2)).toEqual({ x: 0, y: 0, ...size });
  expect(movedTo(then, { x: 130.3, y: 50, zoom: 1 }, size, 2)).toEqual({ x: 30.5, y: 0, ...size });
  const smaller = movedTo(then, { x: 0, y: 0, zoom: 0.5 }, size, 1);
  expect(smaller).toEqual({ x: -50, y: -25, w: 500, h: 400 });
});

it('finds what a moved picture leaves open, without drawing any of it twice', () => {
  expect(besides({ x: 0, y: 0, w: 1000, h: 800 }, size)).toEqual([]);
  expect(besides({ x: 30, y: -10, w: 1000, h: 800 }, size)).toEqual([
    { x: 0, y: 790, w: 1000, h: 10 },
    { x: 0, y: 0, w: 30, h: 790 },
  ]);
  const inside = { x: 100, y: 100, w: 800, h: 600 };
  const open = besides(inside, size).reduce((sum, b) => sum + b.w * b.h, 0);
  expect(open + inside.w * inside.h).toBe(size.w * size.h);
  expect(besides({ x: 2000, y: 0, w: 1000, h: 800 }, size)).toEqual([{ x: 0, y: 0, ...size }]);
});
