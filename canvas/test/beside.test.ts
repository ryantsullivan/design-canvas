import { expect, test } from 'vitest';
import { beside } from '../src/beside';
import { meets } from '../src/geometry';

const room = { x: 8, y: 8, w: 704, h: 300 };
const size = { w: 300, h: 40 };
// An artboard that fills the window.
const all = { x: -200, y: -10, w: 1300, h: 800 };
const at = (wanted: (typeof all)[], keepOff: (typeof all)[] = []) => ({
  ...beside(all, size, room, { lift: 8, inTheWay: [], wanted, keepOff }),
  ...size,
});

test('a toolbar leaves what the person came to see in view', () => {
  const usual = at([]);
  const heading = { x: 200, y: usual.y, w: 400, h: 40 };
  expect(meets(usual, heading)).toBe(true);
  expect(meets(at([heading]), heading)).toBe(false);
});

test('when that is everywhere it lies on it, and still off the cards', () => {
  const card = { x: 0, y: 0, w: 720, h: 120 };
  const here = at([all], [card]);
  expect(meets(here, card)).toBe(false);
  expect(here.x).toBeGreaterThanOrEqual(room.x);
  expect(here.y + here.h).toBeLessThanOrEqual(room.y + room.h);
});
