import { expect, test } from 'vitest';
import { lineJsx, pathOf, shapeJsx, textJsx } from '../src/drawn';

test('a path starts and ends where the line does, and a press alone makes a dot', () => {
  expect(pathOf([])).toBe('');
  expect(pathOf([{ x: 1, y: 2 }])).toBe('M1 2h0.1');
  const two = [
    { x: 0, y: 0 },
    { x: 10.04, y: 5 },
  ];
  expect(pathOf(two)).toBe('M0 0L10 5');
  expect(pathOf([...two, { x: 20, y: 0 }, { x: 30, y: 30 }])).toBe('M0 0Q10 5 15 2.5Q20 0 30 30');
});

test('a flat line has a box that can be caught, and a shape has at least a pixel', () => {
  const flat = lineJsx(
    [
      { x: 10, y: 20 },
      { x: 110, y: 20 },
    ],
    2,
  );
  expect(flat).toContain('viewBox="0 0 112 12"');
  expect(flat).toMatch(/left: 4,\s+top: 14,\s+width: 112,\s+height: 12/);
  expect(shapeJsx('rectangle', { x: 1.4, y: 2.6, w: 0, h: 3 })).toMatch(
    /left: 1,\s+top: 3,\s+width: 1,\s+height: 3/,
  );
  expect(textJsx({ x: 0, y: 0 })).not.toContain('width');
});
