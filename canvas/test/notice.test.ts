import { expect, test } from 'vitest';
import { clearAtFoot } from '../src/Notice';

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});
const room = box(0, 0, 1440, 820);
const own = box(555, 710, 330, 38);

test('a note at the foot stays where it is when nothing lies there', () => {
  expect(clearAtFoot(own, room, [box(100, 700, 300, 40)])).toEqual({ x: 0, y: 0 });
});

test('it goes to the nearer side of a toolbar', () => {
  expect(clearAtFoot(own, room, [box(432, 695, 425, 38)])).toEqual({ x: 310, y: 0 });
  expect(clearAtFoot(own, room, [box(700, 695, 425, 38)])).toEqual({ x: -193, y: 0 });
});

test('it goes above everything there when neither side has room', () => {
  const narrow = box(200, 0, 1000, 820);
  const cards = [box(432, 695, 625, 38), box(500, 640, 100, 40)];
  expect(clearAtFoot(own, narrow, cards)).toEqual({ x: 0, y: 594 - 710 });
});

test('it never leaves the window', () => {
  const low = box(200, 600, 1000, 220);
  expect(clearAtFoot(own, low, [box(432, 620, 625, 120)])).toEqual({ x: 0, y: 608 - 710 });
});
