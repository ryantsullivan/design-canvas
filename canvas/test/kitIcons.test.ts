import { expect, it } from 'vitest';
import catalog from '../../starter-kit/kit/components/catalog.json' with { type: 'json' };
import { iconWords } from '../src/iconWords';
import { findIcons, iconsOf } from '../src/kitIcons';
import type { KitInfo } from '../src/studio';

const svg = '<svg stroke="currentColor"/>';
const kit = { icons: Object.fromEntries(catalog.icons.map((n) => [n, svg])) } as unknown as KitInfo;
const all = iconsOf(kit);
const found = (words: string) => findIcons(all, words).map((i) => i.name);

it('finds icons by everyday words', () => {
  expect(found('delete')).toContain('trash-2');
  expect(found('home')[0]).toBe('house');
  expect(found('settings')[0]).toBe('settings');
  expect(found('people')).toContain('users');
  expect(found('email')).toContain('mail');
  expect(found('boats')).toContain('compass');
  expect(found('add person')).toContain('user-plus');
  expect(found('cal')[0]).toBe('calendar');
  expect(found('qwerty')).toEqual([]);
  expect(found(' ')).toHaveLength(all.length);
});

it('knows words for nearly every icon of the starter kit', () => {
  const without = catalog.icons.filter((name) => iconWords(name).length === 0);
  expect(without.every((name) => name.startsWith('arrow-'))).toBe(true);
});

it('calls icons by words', () => {
  const [icon] = iconsOf({ icons: { 'trash-2': svg, logo: null } } as unknown as KitInfo);
  expect(icon).toMatchObject({ label: 'Trash 2', inked: true });
});
