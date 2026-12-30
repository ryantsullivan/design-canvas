import { expect, test } from 'vitest';
import { copiesOf, sameCopy } from '../src/copies';
import type { LaidOut } from '../src/protocol';

/** The cells of the first column of a table with these rows. */
const table = (...rows: string[]) => {
  const node = (key: string, parent: string | null, says?: string) =>
    ({ key, parent, box: { x: 0, y: 0, w: 1, h: 1 }, ...(says ? { says } : {}) }) as LaidOut;
  const suffix = (i: number) => (i ? `~${i}` : '');
  const nodes = [
    node('table', null, rows.join(' ')),
    ...rows.flatMap((row, i) => [
      node(`row${suffix(i)}`, 'table', row),
      node(`cell${suffix(i)}`, `row${suffix(i)}`, row.split(' ')[0]),
    ]),
  ];
  return copiesOf(
    nodes.filter((n) => n.key.startsWith('cell')),
    nodes,
  );
};
const was = { element: 'cell', n: 2, of: 3, words: 'Heron', row: 'Heron B4 Free' };

test('a copy is known by its words and its row', () => {
  expect(table('Marsh A1', 'Heron B4 Free')[1]).toMatchObject({
    words: 'Heron',
    row: 'Heron B4 Free',
  });
});

test('the same row is found wherever it is in the list now', () => {
  const key = (...rows: string[]) => sameCopy(table(...rows), was)?.key;
  expect(key('Marsh A1 Free', 'Tern D1 Free', 'Heron B4 Free', 'Wind C2 Free')).toBe('cell~2');
  expect(key('Heron B4 Free', 'Wind C2 Free')).toBe('cell');
  // Part of it was changed.
  expect(key('Marsh A1 Free', 'Wind C2 Free', 'Heron B4 Late', 'Tern D1 Free')).toBe('cell~2');
  // The list is shorter, and it is known by its name.
  expect(key('Marsh A1 Free', 'Heron B4 Late')).toBe('cell~1');
  // Another one like it is not it.
  expect(key('Marsh A1 Free', 'Wind C2 Free')).toBeUndefined();
  expect(key('Marsh B4 Free', 'Wind B4 Free')).toBeUndefined();
  // All of its words were changed where it is.
  expect(key('Marsh A1 Free', 'Knot E5 Late', 'Wind C2 Free')).toBe('cell~1');
  // Of two that are the same, the nearer one.
  expect(key('Heron B4 Free', 'Marsh A1 Free', 'Wind C2 Free', 'Heron B4 Free')).toBe('cell');
});

test('the only one that is left is the one, unless its words say otherwise', () => {
  const [one] = table('Heron B4 Free');
  expect(sameCopy([{ node: one!.node }], was)).toBe(one!.node);
  expect(sameCopy([one!], was)).toBe(one!.node);
  expect(sameCopy(table('Marsh A1 Free'), was)).toBeNull();
});
