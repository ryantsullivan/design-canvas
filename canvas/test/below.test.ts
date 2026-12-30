import { expect, it } from 'vitest';
import { belowEdge, heightOf } from '../src/below';
import type { LaidOut } from '../src/protocol';

const node = (key: string, parent: string | null, y: number, h: number, more = {}): LaidOut => ({
  key,
  parent,
  tag: 'div',
  box: { x: 0, y, w: 100, h },
  free: false,
  from: { x: 0, y: 0 },
  ...more,
});

it('counts what is in the flow, and not what runs off the edge on purpose or is folded away', () => {
  const root = node('a', null, 0, 600);
  expect(belowEdge([root], 600)).toBe(0);
  expect(belowEdge([root, node('b', 'a', 560, 41)], 600)).toBe(0);
  const long = [root, node('b', 'a', 500, 180.4)];
  expect(heightOf(long, 600)).toBe(681);
  expect(belowEdge(long, 600)).toBe(81);
  const drawn = [root, node('b', 'a', 500, 300, { free: true }), node('c', 'b', 500, 300)];
  expect(belowEdge(drawn, 600)).toBe(0);
  const scrolled = node('b', 'a', 100, 900, { seen: { x: 0, y: 100, w: 100, h: 200 } });
  expect(belowEdge([root, scrolled], 600)).toBe(0);
  const folded = node('b', 'a', 700, 100, { seen: { x: 0, y: 700, w: 0, h: 0 } });
  expect(belowEdge([root, folded], 600)).toBe(0);
});

it('counts all of an artboard whose outermost element is placed freely', () => {
  const root = node('a', null, 0, 600, { free: true });
  expect(belowEdge([root, node('b', 'a', 550, 100)], 600)).toBe(50);
  // Of several, one that is placed freely is a thing on it.
  const beside = [node('a', null, 500, 300, { free: true }), node('b', null, 0, 40)];
  expect(belowEdge(beside, 600)).toBe(0);
});

it('counts what is placed freely past the edge, and words that are cut', () => {
  const root = node('a', null, 0, 600);
  const free = (y: number, h: number, more = {}) =>
    node('b', 'a', y, h, { free: true, at: { x: 0, y }, ...more });
  expect(belowEdge([root, free(620, 40)], 600)).toBe(60);
  expect(belowEdge([root, free(590, 40, { words: true })], 600)).toBe(30);
  // One that is seen for the most part can be cut on purpose.
  expect(belowEdge([root, free(570, 40, { words: true })], 600)).toBe(0);
  // Words in a card bring the whole card.
  const card = [root, free(560, 100), node('c', 'b', 600, 20, { words: true })];
  expect(belowEdge(card, 600)).toBe(60);
  // A picture of several parts that begins on the artboard is one that runs off it.
  expect(belowEdge([root, free(450, 450), node('c', 'b', 620, 280)], 600)).toBe(0);
  expect(belowEdge([root, free(600, 200)], 600)).toBe(0);
  // A sheet that waits below the edge has its place on the artboard.
  const sheet = free(600, 200, { at: { x: 0, y: 400 } });
  expect(belowEdge([root, sheet, node('c', 'b', 620, 20, { words: true })], 600)).toBe(0);
});
