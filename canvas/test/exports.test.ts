import { expect, test } from 'vitest';
import type { Design } from '../src/design';
import { asked, notIncluded, remarks, waiting, type Choices } from '../src/exports';
import { sharpnessOf } from '../src/recorder';

const design = { artboards: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } as unknown as Design;
const choices: Choices = {
  format: 'png',
  picked: true,
  dark: true,
  scale: 3,
  comments: false,
  live: true,
  fps: 60,
};

test('the studio is asked for what the format takes, and no more', () => {
  const ask = (patch: Partial<Choices>, selected = ['c', 'a']) =>
    asked({ ...choices, ...patch }, design, selected);
  expect(ask({})).toEqual({ format: 'png', theme: 'dark', artboards: ['a', 'c'], scale: 3 });
  // What was selected may be gone by now.
  expect(ask({}, [])).toMatchObject({ artboards: ['a', 'b', 'c'] });
  expect(ask({ picked: false })).toMatchObject({ artboards: ['a', 'b', 'c'] });
  expect(ask({ format: 'zip' })).toEqual({ format: 'zip', theme: 'dark' });
  expect(ask({ format: 'review' })).toMatchObject({ access: 'view' });
  expect(ask({ format: 'deck' })).toMatchObject({ live: true });
  expect(ask({ format: 'pptx' })).not.toHaveProperty('live');
  // The other sample data goes along, but where the slides follow the design.
  const other = (patch: Partial<Choices>) =>
    asked({ ...choices, ...patch }, design, [], { a: 'Many' });
  expect(other({ format: 'review' })).toMatchObject({ samples: { a: 'Many' } });
  expect(other({ format: 'deck' })).not.toHaveProperty('samples');
  // Only those that go out, or a video would be lost with an artboard that is not in it.
  expect(
    asked({ ...choices, format: 'png' }, design, ['b'], { a: 'Many', b: 'Few' }),
  ).toMatchObject({ artboards: ['b'], samples: { b: 'Few' } });
});

test('suggestions count that are about what goes out', () => {
  const about = (...ids: string[]) =>
    ({ ...design, suggestions: ids.map((artboard) => ({ artboard })) }) as unknown as Design;
  // `new` is an artboard that is only suggested.
  const count = (patch: Partial<Choices>, selected: string[]) =>
    waiting({ ...choices, ...patch }, about('a', 'b', 'new'), selected);
  expect(count({}, ['b'])).toBe(1);
  expect(count({}, ['c'])).toBe(0);
  expect(count({}, [])).toBe(3);
  expect(count({ picked: false }, ['c'])).toBe(3);
  expect(count({ format: 'zip' }, ['c'])).toBe(3);
  expect(count({ format: 'mp4' }, [])).toBe(0);
  expect(notIncluded(1)).toMatch(/^1 suggestion is not included/);
  expect(notIncluded(3)).toMatch(/^3 suggestions are not included/);
});

test('a video is made of what says how long it runs', () => {
  const animation = { seconds: 2 };
  const moving = {
    artboards: [{ id: 'a' }, { id: 'b', animation }, { id: 'c', animation: { seconds: 0 } }],
  } as unknown as Design;
  const ask = asked({ ...choices, format: 'mp4', picked: false }, moving, []);
  expect(ask).toEqual({ format: 'mp4', theme: 'dark', artboards: ['b'], fps: 60 });
});

test('a video is about as sharp whatever the size of its artboard', () => {
  const sizes: [number, number, number][] = [
    [1920, 1080, 1],
    [4000, 200, 1],
    [390, 844, 2],
    [320, 200, 3],
  ];
  for (const [width, height, scale] of sizes) expect(sharpnessOf({ width, height })).toBe(scale);
});

test('the person hears what to know before they send it', () => {
  expect(remarks({ files: [] })).toEqual([]);
  expect(
    remarks({
      fonts: ['Geist', 'Geist Mono'],
      look_at: [{ file: 'artboards/a.tsx', line: 3, what: 'a path on this computer' }],
      errors: ['`Chart`: no data'],
    }),
  ).toEqual([
    'Whoever opens it needs the fonts Geist and Geist Mono.',
    'artboards/a.tsx, line 3, has a path on this computer.',
    '`Chart`: no data',
  ]);
});
