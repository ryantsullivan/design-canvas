import { expect, it } from 'vitest';
import { connect, LABEL, pathOf, pointOn, spots } from '../src/connectors';
import { freeTriggers, newId, saysHow, type Flow } from '../src/flows';

const box = (x: number, y: number, w = 100, h = 200) => ({ x, y, w, h });

it('goes out of the side that faces the target, and keeps the ways there and back apart', () => {
  const there = connect(box(0, 0), box(300, 0));
  const back = connect(box(300, 0), box(0, 0));
  expect([there.start.x, there.end.x]).toEqual([100, 300]);
  expect([back.start.x, back.end.x]).toEqual([300, 100]);
  expect(there.start.y).not.toBe(back.end.y);
  const down = connect(box(0, 0), box(0, 400));
  expect([down.start.y, down.end.y]).toEqual([200, 400]);
});

it('keeps links that share both ends apart, and stays on what it reaches', () => {
  const [one, two] = [0, 1].map((lane) => connect(box(0, 90, 60, 20), box(300, 0), lane));
  expect(pathOf(one!)).not.toBe(pathOf(two!));
  for (const { end } of [one!, two!]) {
    expect(end.y).toBeGreaterThanOrEqual(0);
    expect(end.y).toBeLessThanOrEqual(200);
  }
  expect(pointOn(connect(box(0, 0, 0, 0), box(0, 0, 0, 0)), 0.5)).toEqual({ x: 0, y: 0 });
});

it('keeps labels off the artboards and off each other, as icons where words have no room', () => {
  const [a, b, c] = [box(0, 0), box(260, 0), box(400, 0)];
  const links = [connect(a, b), connect(b, a), connect(b, c)];
  const places = spots(
    links.map((line) => ({ line, width: 100 })),
    [a, b, c],
  );
  expect(places.map((p) => p.small)).toEqual([false, false, true]);
  const sides = places.map((p) => (p.small ? LABEL : 100) / 2);
  places.forEach((p, i) => {
    for (const r of [a, b, c])
      expect(p.x + sides[i]! <= r.x || p.x - sides[i]! >= r.x + r.w).toBe(true);
  });
  expect(Math.abs(places[0]!.y - places[1]!.y)).toBeGreaterThanOrEqual(LABEL);
  // With no place left it is on its line all the same.
  const [on] = spots([{ line: connect(a, box(100, 0)), width: 100 }], [a, box(100, 0)]);
  expect(on!.small).toBe(true);
});

it('knows what can still lead on from a hotspot', () => {
  const flow = (id: string, element?: string): Flow => ({
    id,
    from: { artboard: 'a', ...(element ? { element } : {}) },
    to: 'b',
    trigger: 'click',
    transition: 'push',
  });
  const flows = [flow('a-to-b'), flow('x', 'save')];
  expect(freeTriggers(flows, { artboard: 'a' })).toEqual(['hover', 'delay']);
  expect(freeTriggers(flows, { artboard: 'a', element: 'save' })).toEqual(['hover']);
  expect(freeTriggers(flows, { artboard: 'a' }, 'a-to-b')).toEqual(['click', 'hover', 'delay']);
  expect(newId(flows, 'a', 'b')).toBe('a-to-b-2');
  expect(newId([], 'a'.repeat(40), 'b'.repeat(40)).length).toBeLessThanOrEqual(64);
  expect(saysHow(flows[0]!)).toBe('Click, push');
  expect(saysHow({ ...flows[0]!, trigger: 'delay', delay: 1500 })).toBe('After 1.5 s, push');
});

it('keeps a label off the pin of a comment', () => {
  const [a, b] = [box(0, 0), box(300, 0)];
  const line = connect(a, b);
  const [usual] = spots([{ line, width: 60 }], [a, b]);
  const pin = box(usual!.x - 15, usual!.y - 15, 30, 30);
  const [p] = spots([{ line, width: 60 }], [a, b], [pin]);
  const half = (p!.small ? LABEL : 60) / 2;
  const clear =
    p!.x + half <= pin.x ||
    p!.x - half >= pin.x + pin.w ||
    Math.abs(p!.y - usual!.y) >= 15 + LABEL / 2;
  expect(clear).toBe(true);
});

it('keeps the labels of two short links there and back apart', () => {
  const [a, b] = [box(0, 0, 80, 60), box(90, 0, 80, 60)];
  const links = [connect(a, b), connect(b, a), connect(a, b, 1)];
  const places = spots(
    links.map((line) => ({ line, width: 60 })),
    [a, b],
  );
  places.forEach((p, i) => {
    for (const q of places.slice(i + 1))
      expect(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y))).toBeGreaterThanOrEqual(LABEL);
  });
});
