import { describe, expect, it } from 'vitest';
import { moves, restack, type Layer } from '../src/order';

const layer = (id: string, z = 0, free = true): Layer => ({ id, z, free });
const root = { id: 'root', isolated: false };

/** What a list of layers is from the bottom up, once the edits are in. */
function after(layers: Layer[], picked: string[], way: Parameters<typeof restack>[3]) {
  const ops = restack(root, layers, picked, way);
  if (!ops) return null;
  let now = layers.map((l) => ({ ...l }));
  for (const op of ops) {
    if (op.op === 'setStyle' && op.id !== 'root')
      now.find((l) => l.id === op.id)!.z = Number(op.style.zIndex ?? 0);
    if (op.op !== 'move') continue;
    const one = now.find((l) => l.id === op.id)!;
    now = now.filter((l) => l !== one);
    now.splice(op.index, 0, one);
  }
  const plane = (l: Layer) => (l.free ? (l.z < 0 ? l.z : l.z + 1) : 0);
  return now
    .map((l, i) => ({ l, i }))
    .sort((a, b) => plane(a.l) - plane(b.l) || a.i - b.i)
    .map(({ l }) => l.id)
    .join(' ');
}

describe('what lies over what', () => {
  it('moves among free ones by their place in the code', () => {
    const all = ['a', 'b', 'c', 'd'].map((id) => layer(id));
    expect(after(all, ['b'], 'front')).toBe('a c d b');
    expect(after(all, ['b'], 'forward')).toBe('a c b d');
    expect(after(all, ['c'], 'backward')).toBe('a c b d');
    expect(after(all, ['d', 'c'], 'back')).toBe('c d a b');
    expect(after(all, ['a', 'c'], 'forward')).toBe('b d a c');
    expect(after(all, ['d'], 'front')).toBeNull();
    expect(after(all, ['a'], 'backward')).toBeNull();
  });

  it('goes under what stands in the flow, and comes back over it', () => {
    const all = [layer('title', 0, false), layer('words', 0, false), layer('box')];
    expect(restack(root, all, ['box'], 'back')).toEqual([
      { op: 'setStyle', id: 'root', style: { isolation: 'isolate' } },
      { op: 'setStyle', id: 'box', style: { zIndex: -1 } },
      { op: 'move', id: 'box', index: 0 },
    ]);
    const under = [layer('box', -1), layer('title', 0, false), layer('words', 0, false)];
    expect(restack({ ...root, isolated: true }, under, ['box'], 'forward')).toEqual([
      { op: 'setStyle', id: 'box', style: { zIndex: null } },
      { op: 'move', id: 'box', index: 2 },
    ]);
    // What is in the flow lies in one plane and stays.
    expect(restack(root, all, ['title'], 'front')).toBeNull();
  });

  it('takes the plane of the one it goes beside', () => {
    const all = [layer('menu', 10), layer('a'), layer('b')];
    expect(after(all, ['a'], 'front')).toBe('b menu a');
    expect(after(all, ['a'], 'forward')).toBe('b a menu');
    expect(after(all, ['menu'], 'back')).toBe('menu a b');
    const deep = [layer('x', -2), layer('t', 0, false), layer('a')];
    expect(after(deep, ['a'], 'backward')).toBe('x a t');
  });
});

it('counts places as an edit does, without the one that moves', () => {
  expect(moves(['a', 'b', 'c'], ['a'], 2)).toEqual([{ id: 'a', index: 2 }]);
  expect(moves(['a', 'b', 'c'], ['c', 'x'], 0)).toEqual([
    { id: 'c', index: 0 },
    { id: 'x', index: 1 },
  ]);
  expect(moves(['a', 'b', 'c'], ['b'], 1)).toEqual([]);
});
