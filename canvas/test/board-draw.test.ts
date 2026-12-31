// The engine draws a board without a page, in crates/board-draw. This holds what it draws with to
// what the page draws with: the colours, and the line of every arrow on boards made up here. After a
// change to either, run this with `--update` and then `cargo test -p board-draw`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { DARK, LIGHT } from '../src/board/colors';
import { inOrder, type End, type Item, type ItemSide, type Shape } from '../src/board/items';
import { BOLD, FILLS, SHARE, TEXT_SIZES, WIDTHS } from '../src/board/letters';
import { Lines } from '../src/board/lines';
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
function made(seed: number): Item[] {
  const n = numbers(seed);
  const [across, down] = [n.whole(2, 5), n.whole(2, 4)];
  const loose = n.now(0.5) ? 60 : 0;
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

it('finds the lines that the engine is tested with', async () => {
  const boards = [...Array.from({ length: 24 }, (_, seed) => made(seed + 1)), BACK].map((all) => {
    const items = new Map(all.map((item) => [item.id, item]));
    const lines = new Lines();
    lines.update(items);
    const found = inOrder(items)
      .filter((item) => item.type === 'arrow')
      .map((arrow) => {
        const path = lines.of(arrow).path?.map((p) => [p.x, p.y].map((v) => Math.round(v * 100)));
        return [arrow.id, path?.flat() ?? null];
      });
    return { items: all, lines: Object.fromEntries(found) };
  });
  const text = `[\n${boards.map((board) => JSON.stringify(board)).join(',\n')}\n]\n`;
  await expect(text).toMatchFileSnapshot(at('crates/board-draw/tests/lines.json'));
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
