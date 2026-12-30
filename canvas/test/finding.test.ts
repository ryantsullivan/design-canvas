import { expect, it } from 'vitest';
import type { Note } from '../src/design';
import { hitsOf, inOrder, placeOf, standingOf, type Ground } from '../src/finding';
import type { LaidOut } from '../src/protocol';

const box = (x: number, y: number, w = 100, h = 20) => ({ x, y, w, h });
const board = (id: string, name: string, x: number, y: number, more = {}): Ground => ({
  id,
  suggestion: null,
  artboard: id,
  name,
  box: box(x, y, 400, 300),
  layout: undefined,
  broken: false,
  ...more,
});
const layout = (all: Record<string, { at?: object; seen?: object }>, words = 'plan') => ({
  nodes: Object.entries(all).map(([key, { seen }]) => ({ key, seen }) as LaidOut),
  has: {
    words,
    found: Object.entries(all).map(([key, { at }]) => ({ key, box: { ...box(10, 10), ...at } })),
  },
});

const start = board('a', 'Start', 0, 0, {
  layout: layout({
    p: {},
    'p~1': { at: { y: 40 } },
    hidden: { seen: box(10, 10, 0, 0) },
    cut: { seen: box(10, 100) },
    beyond: { at: { y: 320 } },
  }),
});
const grounds = [board('b', 'Plan B', 500, 20), start];
const notes = [
  { id: 'n', x: 0, y: 400, width: 200, height: 100, text: 'The PLÁN\nfor May' },
] as Note[];

it('goes through artboards, their names and notes in the order they are read', () => {
  expect(hitsOf(grounds, notes, 'plan')).toEqual([
    { on: 'a', key: 'p' },
    { on: 'a', key: 'p~1' },
    { on: 'b', key: null },
    { note: 'n' },
  ]);
  // What an artboard said of other words does not count.
  expect(hitsOf(grounds, notes, 'plan for')).toEqual([{ note: 'n' }]);
  expect(hitsOf(grounds, notes, '')).toEqual([]);
});

it('takes what stands beside each other as a row', () => {
  const at = { low: box(0, 90, 50, 100), right: box(300, 0, 50, 100), left: box(0, 30, 50, 100) };
  const names = Object.keys(at) as (keyof typeof at)[];
  expect(inOrder(names, (n) => at[n])).toEqual(['left', 'right', 'low']);
});

it('says where a hit is on the canvas, or that it is gone', () => {
  expect(placeOf(grounds, notes, { on: 'a', key: 'p~1' })).toEqual(box(10, 40));
  expect(placeOf(grounds, notes, { on: 'b', key: null })).toEqual(box(500, 20, 400, 300));
  expect(placeOf(grounds, notes, { on: 'a', key: 'x' })).toBeNull();
  expect(placeOf(grounds, notes, { note: 'gone' })).toBeNull();
});

it('waits for artboards that have not answered, and not for one that cannot be drawn', () => {
  expect(standingOf(board('x', 'X', 0, 0), 'plan')).toBe('undrawn');
  expect(standingOf(start, 'plan')).toBe('said');
  expect(standingOf(start, 'plans')).toBe('asked');
  expect(standingOf({ ...start, broken: true }, 'plans')).toBe('said');
});
