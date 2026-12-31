import { describe, expect, it } from 'vitest';
import type { Artboard, Design } from '../src/design';
import { deviceOf, flowOf, linksFrom, startOf, waiting } from '../src/flows';
import { notReached } from '../src/exports';
import { motionOf } from '../src/Play';

const artboard = (id: string, width = 390, height = 844, kind = 'screen') =>
  ({ id, name: id, kind, x: 0, y: 0, width, height }) as Artboard;

describe('links', () => {
  it('reads a flow, and takes the plain kind for one it does not know', () => {
    expect(
      flowOf('a', { from: { artboard: 'x', element: 'e' }, to: 'y', trigger: 'drag' }),
    ).toEqual({
      id: 'a',
      from: { artboard: 'x', element: 'e' },
      to: 'y',
      trigger: 'click',
      transition: 'instant',
    });
    expect(flowOf('a', { from: {}, to: 'y' })).toBeNull();
    expect(flowOf('a', null)).toBeNull();
  });

  it('leaves out links that lead nowhere, and waits for the shortest delay', () => {
    const flow = (id: string, to: string, delay?: number) =>
      flowOf(id, { from: { artboard: 'x' }, to, trigger: 'delay', delay })!;
    const flows = [flow('a', 'y'), flow('b', 'y', 200), flow('c', 'gone', 1), flow('d', 'x', 1)];
    const links = linksFrom(flows, [artboard('x'), artboard('y')], 'x');
    expect(links.map((f) => f.id)).toEqual(['a', 'b']);
    expect(waiting(links)?.id).toBe('b');
  });
});

it('holds each artboard in the device of its size', () => {
  expect(deviceOf(artboard('a'))).toBe('phone');
  expect(deviceOf(artboard('a', 844, 390))).toBe('phone');
  expect(deviceOf(artboard('a', 834, 1194))).toBe('tablet');
  expect(deviceOf(artboard('a', 1194, 834))).toBe('tablet');
  expect(deviceOf(artboard('a', 1024, 768))).toBe('tablet');
  for (const [w, h] of [
    [1280, 800],
    [1280, 832],
    [1200, 800],
    [1100, 760],
  ])
    expect(deviceOf(artboard('a', w, h)), `${w} by ${h}`).toBe('desktop');
  expect(deviceOf(artboard('a', 390, 844, 'visual'))).toBe('none');
  const poster = artboard('poster', 390, 844, 'visual');
  const [one, screen] = ['poster', 'a'].map((of) => ({
    ...artboard('v', 390, 844, 'variant'),
    of,
  }));
  expect(deviceOf(one!, [poster, one!])).toBe('none');
  expect(deviceOf({ ...one!, visual: true })).toBe('none');
  expect(deviceOf(screen!, [artboard('a'), screen!])).toBe('phone');
});

it('goes back the way it came', () => {
  const [there, back] = [false, true].map((back) => motionOf({ by: 'push', back }));
  expect(back!.comes).toEqual([...there!.goes!].reverse());
  expect(back!.goes).toEqual([...there!.comes!].reverse());
  expect(motionOf({ by: 'slide', back: true }).under).toBe(true);
});

it('a design is played from the first screen that nothing else leads to, whatever leads back', () => {
  const boards = ['Launch list', 'Add', 'Mine', 'Gone up'].map(
    (name, i) => ({ id: `${i}`, name }) as Artboard,
  );
  const links = (...all: [number, number][]) =>
    all.map(([from, to], i) => flowOf(`${i}`, { from: { artboard: `${from}` }, to: `${to}` })!);
  const flows = links([0, 1], [1, 0], [2, 3]);
  expect(startOf(flows, boards)?.name).toBe('Launch list');
  // One that leads to those is before them.
  expect(startOf(links([0, 1], [1, 0], [2, 0]), boards)?.name).toBe('Mine');
  expect(startOf([], boards)?.name).toBe('Launch list');
  // A state has the links of its screen, and nothing leads to it.
  const states = [{ ...boards[3]!, of: '1' }, ...boards.slice(0, 3)];
  expect(startOf(links([3, 0], [0, 1], [1, 0]), states)?.name).toBe('Launch list');
  expect(startOf([], states)?.name).toBe('Launch list');
  const design = { flows, artboards: boards } as unknown as Design;
  expect(notReached(design, '0')).toContain('lead to “Mine” and “Gone up”, so they are left out.');
  expect(notReached(design, '3')).toContain('“Launch list”, “Add” and “Mine”');
  expect(notReached({ ...design, artboards: boards.slice(0, 2) }, '0')).toBeNull();
});
