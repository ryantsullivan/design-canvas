// The engine draws a board without a page, in crates/board-draw. This holds what it draws with to
// what the page draws with: the colours, and the line of every arrow on boards made up here. After a
// change to either, run this with `--update` and then `cargo test -p board-draw`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { DARK, LIGHT } from '../src/board/colors';
import { inOrder, type End, type Item, type ItemSide, type Shape } from '../src/board/items';
import { BOLD, FILLS, SHARE, TEXT_SIZES, WIDTHS } from '../src/board/letters';
import { Lines, spotOn } from '../src/board/lines';
import { sizeOf } from '../src/board/words';

const at = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

it('has the colours of the page in the engine', () => {
  const looks = JSON.parse(readFileSync(at('crates/board-draw/look.json'), 'utf8'));
  expect(looks.light.shades).toEqual(LIGHT);
  expect(looks.dark.shades).toEqual(DARK);
  const css = readFileSync(at('vendor/canvas-design/src/styles/tokens.css'), 'utf8');
  for (const [theme, look] of [
    ['light', looks.light],
    ['dark', looks.dark],
  ]) {
    const from = css.search(theme === 'light' ? /:root/ : /\[data-theme=['"]?dark/);
    const token = (name: string) =>
      new RegExp(`--color-${name}:\\s*([^;]+);`).exec(css.slice(from))?.[1]?.toLowerCase();
    expect(look.paper).toBe(token('surface-sunken'));
    expect(look.ink).toBe(token('text'));
    expect(look.muted).toBe(token('text-muted'));
    expect(look.line).toBe(theme === 'light' ? look.ink : LIGHT.grey.edge);
  }
});

/** The same numbers each time. */
function numbers(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  return {
    whole: (from: number, to: number) => from + Math.floor(next() * (to - from + 1)),
    one: <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)]!,
    now: (chance: number) => next() < chance,
  };
}

const SHAPES: Shape[] = [
  'rectangle',
  'rounded',
  'ellipse',
  'diamond',
  'triangle',
  'parallelogram',
  'hexagon',
  'cylinder',
];
const SIDES: ItemSide[] = ['top', 'right', 'bottom', 'left'];

/** A board of shapes and notes, more or less on a grid, with arrows between them. */
function made(seed: number, off?: number): Item[] {
  const n = numbers(seed);
  const [across, down] = [n.whole(2, 5), n.whole(2, 4)];
  const loose = off ?? (n.now(0.5) ? 60 : 0);
  const items: Item[] = [];
  const name = (type: string) => `${type}-${String(items.length).padStart(2, '0')}`;
  for (let i = 0; i < across * down; i++) {
    if (n.now(0.15)) continue;
    const type = n.now(0.7) ? 'shape' : 'note';
    items.push({
      id: name('a'),
      type,
      x: (i % across) * 300 + n.whole(-loose, loose),
      y: Math.floor(i / across) * 240 + n.whole(-loose, loose),
      width: n.one([120, 160, 200, 220]),
      height: n.one([80, 100, 140, 200]),
      ...(type === 'shape' && { shape: n.one(SHAPES) }),
    });
  }
  const things = items.map((item) => item.id);
  for (let i = n.whole(6, 14); i > 0; i--) {
    const end = (): End =>
      n.now(0.12)
        ? { x: n.whole(-100, 1500), y: n.whole(-100, 1000) }
        : { item: n.one(things), ...(n.now(0.25) && { side: n.one(SIDES) }) };
    const [from, to] = [end(), end()];
    if (from.item && from.item === to.item) continue;
    const route = n.one(['elbow', 'elbow', 'elbow', undefined, 'straight', 'curved'] as const);
    const text = i % 2 === 0 && { text: ['Yes', 'Not yet, ask', 'Größer'][i % 3]! };
    items.push({ id: name('b'), type: 'arrow', from, to, ...(route && { route }), ...text });
  }
  return items;
}

/** A decision with two answers, and a step that goes back to it. */
const BACK: Item[] = [
  { id: 'safe', type: 'shape', shape: 'diamond', x: 280, y: 110, width: 200, height: 160 },
  { id: 'change', type: 'shape', x: 560, y: 0, width: 200, height: 100 },
  { id: 'build', type: 'shape', x: 560, y: 140, width: 200, height: 100 },
  { id: 'yes', type: 'arrow', from: { item: 'safe' }, to: { item: 'build' }, text: 'Yes' },
  { id: 'no', type: 'arrow', from: { item: 'safe' }, to: { item: 'change' }, text: 'No' },
  { id: 'z-back', type: 'arrow', from: { item: 'change' }, to: { item: 'safe' } },
];

/** The same flow with more arrows between two that have one, and arrows that end where nothing is. */
const TWINS: Item[] = [
  ...BACK,
  { id: 'a-again', type: 'arrow', from: { item: 'build' }, to: { item: 'safe' }, z: 1 },
  { id: 'a-third', type: 'arrow', from: { item: 'safe' }, to: { item: 'build' }, z: 2 },
  ...[5, 10, 20, 40, 90].flatMap((off, i): Item[] => [
    { id: `f-${i}`, type: 'shape', x: 1000, y: i * 300, width: 120, height: 80 },
    {
      id: `free-${i}`,
      type: 'arrow',
      from: { item: `f-${i}` },
      to: { x: 1250, y: i * 300 + 40 - off },
    },
    {
      id: `loose-${i}`,
      type: 'arrow',
      from: { x: 1000 + off, y: i * 300 + 110 },
      to: { x: 1000, y: i * 300 + 260 },
    },
  ]),
];

/** Another line runs where one with a free end would be straight. */
const TAKEN: Item[] = [
  { id: 'a', type: 'shape', x: 0, y: 0, width: 120, height: 80 },
  { id: 'b', type: 'arrow', from: { x: 150, y: 60 }, to: { x: 230, y: 60 } },
  { id: 'c', type: 'arrow', from: { item: 'a' }, to: { x: 320, y: 60 } },
];

/** Notes in a row with arrows whose words have no room between them, as in the columns of a retro. */
const CLOSE: Item[] = [
  ...[0, 240, 480].flatMap((y, row): Item[] =>
    [0, 1, 2].map((i) => ({
      id: `n-${row}${i}`,
      type: 'note',
      x: i * 240,
      y,
      width: 200,
      height: 200,
    })),
  ),
  {
    id: 'x-1',
    type: 'arrow',
    from: { item: 'n-00' },
    to: { item: 'n-01' },
    text: 'once it is free',
  },
  { id: 'x-2', type: 'arrow', from: { item: 'n-02' }, to: { item: 'n-01' }, text: 'Unmistakably' },
  { id: 'x-3', type: 'arrow', from: { item: 'n-10' }, to: { item: 'n-11' }, text: 'ok' },
  {
    id: 'x-4',
    type: 'arrow',
    from: { item: 'n-10' },
    to: { item: 'n-20' },
    text: 'once it is free',
  },
  {
    id: 'x-5',
    type: 'arrow',
    from: { item: 'n-21', side: 'right' },
    to: { item: 'n-22' },
    text: 'from a dot',
  },
  // One below the gap, so that the way above is the short one.
  { id: 'y-a', type: 'note', x: 1200, y: 0, width: 200, height: 200 },
  { id: 'y-b', type: 'note', x: 1440, y: 0, width: 200, height: 200 },
  { id: 'y-c', type: 'note', x: 1340, y: 210, width: 160, height: 600 },
  {
    id: 'y-1',
    type: 'arrow',
    from: { item: 'y-a' },
    to: { item: 'y-b' },
    text: 'once it is free',
  },
];

const SAID = [
  'Yes',
  'When the tide is low',
  'If the box is damp, dry it first and tell whoever dug it up',
  '出荷する前に確認',
  'Unmistakably\nout of order',
  '',
];

/** A tree with words on its lines, which goes down or to the right, with a few more arrows across it. */
function tree(seed: number): Item[] {
  const n = numbers(seed);
  const isDown = n.now(0.5);
  const [row, gap] = [n.one([60, 100, 170, 260]), n.one([30, 70, 130])];
  const items: Item[] = [];
  let [levels, next] = [['a-0'], 1];
  const put = (id: string, i: number, level: number) => {
    const [across, along] = [i * (160 + gap), level * (100 + row)];
    const at = isDown ? { x: across, y: along } : { x: along * 1.5, y: across };
    items.push({ id, type: 'shape', shape: 'rounded', ...at, width: 160, height: 100 });
  };
  put('a-0', 1, 0);
  const arrows: Item[] = [];
  const link = (from: string, to: string) => {
    const text = n.one(SAID);
    const id = `b-${String(arrows.length).padStart(2, '0')}`;
    const ends = { from: { item: from }, to: { item: to } };
    arrows.push({ id, type: 'arrow', ...ends, ...(text && { text }) });
  };
  for (let level = 1; level <= 2; level++) {
    const made: string[] = [];
    for (const parent of levels)
      for (let i = n.whole(1, 3); i > 0; i--) {
        const id = `a-${next++}`;
        put(id, made.length, level);
        made.push(id);
        link(parent, id);
      }
    levels = made;
  }
  const all = items.map((item) => item.id);
  for (let i = n.whole(0, 3); i > 0; i--) {
    const [from, to] = [n.one(all), n.one(all)];
    if (from !== to) link(from, to);
  }
  return [...items, ...arrows];
}

it('finds the lines that the engine is tested with', async () => {
  const all = [
    ...Array.from({ length: 24 }, (_, seed) => made(seed + 1)),
    // Nearly in line, where a line would step aside a little.
    ...Array.from({ length: 12 }, (_, seed) => made(seed + 101, 5)),
    ...Array.from({ length: 24 }, (_, seed) => tree(seed + 1)),
    BACK,
    TWINS,
    TAKEN,
    CLOSE,
  ];
  const boards = all.map((all) => {
    const items = new Map(all.map((item) => [item.id, item]));
    const lines = new Lines();
    lines.update(items);
    const found = inOrder(items)
      .filter((item) => item.type === 'arrow')
      .map((arrow) => {
        const path = lines.of(arrow).path?.map((p) => [p.x, p.y].map((v) => Math.round(v * 100)));
        return [arrow.id, path?.flat() ?? null];
      });
    const words = inOrder(items).flatMap((arrow) => {
      const path = arrow.type === 'arrow' && arrow.text ? lines.of(arrow).path : null;
      if (!path) return [];
      const { x, y, room } = spotOn(path);
      return [[arrow.id, [x, y, room].map((v) => Math.round(v * 100))]];
    });
    return { items: all, lines: Object.fromEntries(found), words: Object.fromEntries(words) };
  });
  const text = `[\n${boards.map((board) => JSON.stringify(board)).join(',\n')}\n]\n`;
  await expect(text).toMatchFileSnapshot(at('crates/board-draw/tests/lines.json'));
});

it('leads an arrow around two notes that are too close for its words', () => {
  const items = new Map(CLOSE.map((item) => [item.id, item]));
  const lines = new Lines();
  lines.update(items);
  const points = (id: string) => lines.of(items.get(id)!).path!;
  for (const id of ['x-1', 'x-5']) {
    expect(points(id).length).toBeGreaterThan(2);
    const { x, y } = spotOn(points(id));
    const under = CLOSE.filter(
      (n) => n.type === 'note' && Math.abs(x - n.x! - n.width! / 2) < n.width! / 2,
    );
    expect(under.some((n) => y > n.y! && y < n.y! + n.height!)).toBe(false);
    expect([200, 220, 460, 680, 700].some((edge) => Math.abs(y - edge) < 40)).toBe(true);
  }
  expect(spotOn(points('y-1')).y).toBeLessThan(0);
  // Without what is in the way below, it goes there.
  const without = new Map(items);
  without.delete('y-c');
  lines.update(without);
  expect(spotOn(points('y-1')).y).toBeGreaterThan(200);
  lines.update(items);
  // These have room for theirs, beside each other and one below the other.
  for (const id of ['x-3', 'x-4']) expect(points(id)).toHaveLength(2);
});

it('has the sizes of the words of notes in the engine', async () => {
  const all = { sizes: TEXT_SIZES, share: SHARE, fills: FILLS, bold: BOLD, widths: WIDTHS };
  const rows = JSON.stringify(all);
  await expect(`${rows}\n`).toMatchFileSnapshot(at('crates/board-layout/letters.json'));

  const n = numbers(7);
  const words = [
    'Ship',
    'it',
    'before the',
    'launch,',
    'internationalisation',
    'and',
    'café',
    'über',
    '“maybe”',
    'Шашки',
    'later…',
    'today – 5',
    'ώρα',
    '出荷する',
    '🎉',
    'a\tb',
    'Q3',
    'ask\nfirst',
    '  two  spaces ',
    'resin-coated/fibre-based',
    'Monday–to-Thursday 9-5 or -5',
    'really?yes…no—maybe',
  ];
  const notes = Array.from({ length: 200 }, (_, i): Item => ({
    id: `note-${i}`,
    type: n.now(0.9) ? 'note' : 'shape',
    x: 0,
    y: 0,
    width: n.one([80, 160, 200, 200, 240, 400, 900, 3000]),
    height: n.one([80, 160, 200, 200, 240, 400, 700, 5000]),
    text: Array.from({ length: n.whole(1, n.one([2, 6, 24])) }, () => n.one(words)).join(' '),
    ...(n.now(0.2) && { owner: 'Dana' }),
    ...(n.now(0.3) && { bold: true }),
    ...(n.now(0.1) && { fontSize: n.one([12, 24, 64]) }),
  }));
  const text = notes.map((note) => JSON.stringify([note, sizeOf(note)])).join(',\n');
  await expect(`[\n${text}\n]\n`).toMatchFileSnapshot(at('crates/board-draw/tests/sizes.json'));
});
