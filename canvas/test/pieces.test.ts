import { describe, expect, it } from 'vitest';
import { pressAt, touched, withParts, withRoom } from '../src/pieces';
import type { LaidOut } from '../src/protocol';
import type { SourceElement } from '../src/studio';

const ARTBOARD = { x: 0, y: 0, w: 400, h: 400 };
const node = (key: string, parent: string | null, box: number[], more: Partial<LaidOut> = {}) =>
  ({
    key,
    parent,
    tag: 'div',
    box: { x: box[0], y: box[1], w: box[2], h: box[3] },
    free: true,
    from: { x: 0, y: 0 },
    ...more,
  }) as LaidOut;
const press = (
  nodes: LaidOut[],
  [x, y]: [number, number],
  picked: string[] = [],
  deep = false,
  style: SourceElement['style'] = {},
) => {
  const element = (id: string) =>
    ({ id, name: nodes.find((n) => n.key === id)?.tag, props: {}, style }) as SourceElement;
  return pressAt(nodes, ARTBOARD, { x: x!, y: y! }, { picked, element, deep })?.key ?? null;
};

describe('what a press picks', () => {
  // A group in a group, and something free beside them.
  const GROUPS = [
    node('n0', null, [0, 0, 400, 400], { free: false }),
    node('n0.0', 'n0', [10, 10, 200, 200]),
    node('n0.0.0', 'n0.0', [10, 10, 100, 100]),
    node('n0.0.0.0', 'n0.0.0', [10, 10, 40, 40]),
    node('n0.0.1', 'n0.0', [150, 150, 40, 40]),
    node('n0.1', 'n0', [300, 300, 40, 40]),
  ];

  it('is the outermost group, then one further in for each that is entered', () => {
    expect(press(GROUPS, [20, 20])).toBe('n0.0');
    expect(press(GROUPS, [20, 20], ['n0.0.1'])).toBe('n0.0.0');
    expect(press(GROUPS, [20, 20], ['n0.0.0.0'])).toBe('n0.0.0.0');
  });

  it('is the group again after something outside it was picked', () => {
    expect(press(GROUPS, [310, 310], ['n0.0.1'])).toBe('n0.1');
    expect(press(GROUPS, [20, 20], ['n0.1'])).toBe('n0.0');
  });

  it('is the element itself with Ctrl or Command', () => {
    expect(press(GROUPS, [20, 20], [], true)).toBe('n0.0.0.0');
  });

  it('is the row of a table, and then the cell', () => {
    const flow = { free: false };
    const table = [
      node('n0', null, [0, 0, 400, 400], { ...flow, tag: 'table' }),
      node('n0.0', 'n0', [0, 0, 400, 40], { ...flow, tag: 'tr' }),
      node('n0.0.0', 'n0.0', [0, 0, 200, 40], { ...flow, tag: 'td' }),
      node('n0.0.1', 'n0.0', [200, 0, 200, 40], { ...flow, tag: 'td' }),
    ];
    expect(press(table, [20, 20])).toBe('n0.0');
    expect(press(table, [20, 20], ['n0.0.1'])).toBe('n0.0.0');
  });

  it('goes straight into a box that only lays out what it holds', () => {
    const flow = { free: false };
    const card = [
      node('n0', null, [0, 0, 400, 400], { ...flow, lays: 'column' }),
      node('n0.0', 'n0', [0, 0, 400, 100], { ...flow, lays: 'row' }),
      node('n0.0.0', 'n0.0', [0, 0, 100, 100], flow),
      node('n0.0.1', 'n0.0', [100, 0, 100, 100], flow),
    ];
    expect(press(card, [20, 20], [], false, { display: { value: 'flex' } })).toBe('n0.0.0');
  });

  describe('of what looks like one thing', () => {
    const flow = { free: false };
    const at = (name: string, box: number[], style: SourceElement['style'] = {}) => {
      const nodes = [
        node('n0', null, [0, 0, 400, 400], flow),
        node('n0.0', 'n0', box, flow),
        node('n0.0.0', 'n0.0', [box[0]!, box[1]!, 100, 60], flow),
        node('n0.0.0.0', 'n0.0.0', [box[0]!, box[1]!, 80, 30], { ...flow, tag: 'h3' }),
      ];
      const names: Record<string, string> = { 'n0.0': name, 'n0.0.0': 'CardHeader' };
      const element = (id: string) =>
        ({
          id,
          name: names[id] ?? 'div',
          props: {},
          style: id === 'n0.0' ? style : {},
        }) as SourceElement;
      const press = (picked: string[]) =>
        pressAt(nodes, ARTBOARD, { x: box[0]! + 5, y: box[1]! + 5 }, { picked, element })?.key;
      return [press([]), press(['n0.0.0.0'])];
    };

    it('is all of a card, and inside it what is under the pointer', () => {
      expect(at('Card', [20, 20, 200, 200])).toEqual(['n0.0', 'n0.0.0.0']);
      // Also one that fills its artboard.
      expect(at('Card', [0, 0, 400, 400])[0]).toBe('n0.0');
    });

    it('is a box with a look of its own, unless it is the page', () => {
      const look = { background: { value: 'white' } };
      expect(at('div', [20, 20, 200, 200], look)[0]).toBe('n0.0');
      expect(at('main', [20, 20, 380, 380], look)[0]).toBe('n0.0.0.0');
    });

    it('goes through what only lays out', () => {
      expect(at('Stack', [20, 20, 200, 200])[0]).toBe('n0.0.0.0');
    });
  });
});

describe('what a box drawn on an artboard touches', () => {
  const FLOW = { free: false };
  const touch = (nodes: LaidOut[], [x, y, w, h]: number[], names: Record<string, string> = {}) =>
    touched(
      nodes,
      ARTBOARD,
      { x: x!, y: y!, w: w!, h: h! },
      (id) => ({ id, name: names[id] ?? 'div', props: {}, style: {} }) as unknown as SourceElement,
    ).map((n) => n.key);

  it('is what stands on an artboard whose root has no size, a part or all of it', () => {
    const things = [node('n0.0', 'n0', [20, 20, 40, 40]), node('n0.1', 'n0', [80, 20, 40, 40])];
    for (const h of [0, 100, 400]) {
      const nodes = [node('n0', null, [0, 0, 400, h], { ...FLOW, filled: true }), ...things];
      expect(touch(nodes, [0, 0, 300, 300])).toEqual(['n0.0', 'n0.1']);
      expect(touch(nodes, [50, 50, 10, 10])).toEqual(['n0.0']);
      expect(touch(nodes, [200, 200, 10, 10])).toEqual([]);
    }
  });

  it('is a group as one, and a root that is a thing itself', () => {
    const group = [
      node('n0', null, [0, 0, 400, 0], FLOW),
      node('n0.0', 'n0', [10, 10, 100, 100]),
      node('n0.0.0', 'n0.0', [10, 10, 40, 40]),
      node('n0.0.1', 'n0.0', [70, 70, 40, 40]),
    ];
    expect(touch(group, [0, 0, 20, 20])).toEqual(['n0.0']);
    const card = [
      node('n0', null, [10, 10, 100, 100], { ...FLOW, edged: true }),
      node('n0.0', 'n0', [20, 20, 40, 40], FLOW),
    ];
    expect(touch(card, [0, 0, 200, 200])).toEqual(['n0']);
  });

  it('is what is laid out, and not what lays it out', () => {
    const screen = [
      node('n0', null, [0, 0, 400, 400], FLOW),
      node('n0.0', 'n0', [0, 40, 400, 360], { ...FLOW, filled: true }),
      node('n0.0.0', 'n0.0', [20, 60, 360, 100], FLOW),
      node('n0.0.0.0', 'n0.0.0', [20, 60, 100, 100], { ...FLOW, edged: true }),
      node('n0.0.0.0.0', 'n0.0.0.0', [30, 70, 50, 20], { ...FLOW, words: true }),
      node('n0.0.0.1', 'n0.0.0', [140, 60, 100, 100], { ...FLOW, words: true }),
      node('n0.0.0.1.0', 'n0.0.0.1', [150, 60, 20, 20], { ...FLOW, words: true }),
    ];
    const names = { 'n0.0.0': 'Row' };
    expect(touch(screen, [10, 50, 300, 200], names)).toEqual(['n0.0.0.0', 'n0.0.0.1']);
    expect(touch(screen, [260, 70, 50, 50], names)).toEqual([]);
  });

  it('is nothing that cannot be seen, and not the background', () => {
    const root = node('n0', null, [0, 0, 400, 0], FLOW);
    const hidden = { x: 0, y: 0, w: 0, h: 0 };
    const nodes = [
      root,
      node('n0.0', 'n0', [0, 0, 0, 0], { seen: hidden }),
      node('n0.1', 'n0', [0, 0, 0, 0]),
      node('n0.2', 'n0', [50, 50, 40, 40], { seen: { x: 50, y: 50, w: 0, h: 40 } }),
    ];
    expect(touch(nodes, [-15, -15, 300, 300])).toEqual([]);
    const back = { ...FLOW, filled: true } as const;
    expect(touch([node('n0', null, [0, 0, 400, 400], back)], [10, 10, 50, 50])).toEqual([]);
    const narrow = [
      node('n0', null, [2, 0, 396, 400], back),
      node('n0.0', 'n0', [20, 20, 40, 40], back),
    ];
    expect(touch(narrow, [10, 10, 50, 50])).toEqual(['n0.0']);
    const main = node('n0.0', 'n0', [0, 40, 400, 360], { ...back, tag: 'main' });
    expect(touch([node('n0', null, [0, 0, 400, 400], back), main], [10, 60, 50, 50])).toEqual([]);
  });

  it('is a line of words, and each of several beside each other', () => {
    const line = [
      node('n0', null, [0, 0, 400, 20], { ...FLOW, tag: 'p', words: true }),
      node('n0.0', 'n0', [50, 0, 40, 20], { ...FLOW, tag: 'b', words: true }),
    ];
    expect(touch(line, [0, 0, 300, 40])).toEqual(['n0']);
    const beside = [
      node('n0', null, [0, 0, 400, 40], { ...FLOW, tag: 'header', filled: true }),
      node('n0.0', 'n0', [10, 10, 40, 20], { ...FLOW, words: true }),
      node('n1', null, [20, 100, 200, 200]),
      node('n1.0', 'n1', [20, 100, 40, 40]),
      node('n1.1', 'n1', [180, 260, 40, 40]),
    ];
    expect(touch(beside, [0, 0, 300, 300])).toEqual(['n0', 'n1']);
  });
});

it('keeps what lies around others only for a part of the artboard', () => {
  const nodes = [
    node('hint', null, [0, 0, 40, 40], { part: true }),
    node('one', 'hint', [0, 0, 40, 40], { part: true }),
    node('card', 'one', [0, 0, 40, 40]),
  ];
  const elements = [
    { id: 'hint', name: 'Tooltip' },
    { id: 'one', name: 'HostCard' },
    { id: 'card', name: 'Card', component: 'HostCard' },
  ] as SourceElement[];
  expect(withParts(nodes, elements).map((n) => [n.key, n.parent])).toEqual([
    ['one', null],
    ['card', 'one'],
  ]);
});

describe('withRoom', () => {
  const line = (key: string, y: number, h: number, blank?: number) =>
    node(key, 'cell', [10, y, 100, h], { free: false, ...(blank && { blank }) });
  const cell = node('cell', null, [0, 0, 120, 48], { free: false });
  const boxes = (nodes: LaidOut[]) =>
    withRoom([cell, ...nodes], (n) => !!n.blank).map((n) => [n.box.y, n.box.h]);

  it('puts empty texts under each other, inside what holds them', () => {
    const both = [line('a', 24, 0, 20), line('b', 24, 0, 18)];
    expect(boxes(both)).toEqual([
      [0, 48],
      [10, 20],
      [30, 18],
    ]);
  });
  it('puts one below what is before it, or above what is after it', () => {
    const below = [line('a', 10, 20), line('b', 30, 0, 18)];
    expect(boxes(below).at(-1)).toEqual([30, 18]);
    const above = [line('a', 20, 0, 18), line('b', 20, 20)];
    expect(boxes(above)[1]).toEqual([2, 18]);
  });
  it('keeps texts that stand side by side on their line', () => {
    const row = node('row', null, [0, 100, 400, 40], { free: false, lays: 'row' });
    const icon = node('icon', 'row', [0, 100, 40, 40], { free: false });
    const empty = node('empty', 'row', [48, 100, 0, 0], { free: false, blank: 20 });
    const button = node('button', 'row', [56, 100, 80, 40], { free: false });
    const [, , at] = withRoom([row, icon, empty, button], (n) => !!n.blank);
    expect(at!.box).toEqual({ x: 48, y: 100, w: 20, h: 20 });
    const middle = { ...empty, box: { ...empty.box, y: 120 } };
    expect(withRoom([row, icon, middle, button], (n) => !!n.blank)[2]!.box.y).toBe(110);
  });
  it('leaves alone what is no text', () => {
    const nodes = [line('a', 24, 0, 20)];
    expect(withRoom(nodes, () => false)).toEqual(nodes);
  });
});
