import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { carried, packagesOf } from '../plugin/notices.mjs';
import { notices } from '../scripts/notices.mjs';

const committed = await readFile(new URL('../THIRD-PARTY-NOTICES.txt', import.meta.url), 'utf8');

test('the notices name all that the repository holds of other people', async () => {
  const same = (await notices()) === committed;
  expect(same, 'Run pnpm notices and commit the result.').toBe(true);
});

test('a canvas takes the notices of the crates that it links, and no others', () => {
  const partsOf = (...crates: string[]) =>
    carried(committed, new Set(crates)).flatMap(({ names }) => names);
  expect(partsOf('canvas-look')).toEqual(
    expect.arrayContaining(['Inter (font)', 'Twemoji, made into a font', 'linkedom 0.18.15 (ISC)']),
  );
  const engine = partsOf('canvas-engine');
  expect(engine.join()).toContain('lucide-react');
  expect(engine.join()).not.toMatch(/linkedom|Twemoji|yrs|, in /);
  expect(partsOf('some-canvas')).toEqual([]);
  for (const { body } of carried(committed, new Set(['canvas-look']))) {
    expect(body).toMatch(/permi|licen[cs]e/i);
  }
});

test('the packages that a crate carries can be looked up by name and version', () => {
  const lookedUp = (...crates: string[]) =>
    packagesOf(carried(committed, new Set(crates)).flatMap(({ names }) => names));
  for (const crate of ['canvas-look', 'canvas-motion']) {
    expect(lookedUp(crate)).toContainEqual({ name: 'linkedom', version: '0.18.15' });
  }
  const engine = lookedUp('canvas-engine').map(({ name }) => name);
  expect(engine).toContain('@radix-ui/react-dialog');
  expect(engine).not.toContain('linkedom');
  expect(packagesOf(['Inter (font)', 'Twemoji, made into a font'])).toEqual([]);
});
