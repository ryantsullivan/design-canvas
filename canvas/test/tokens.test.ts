import { expect, it } from 'vitest';
import type { KitInfo } from '../src/studio';
import { colourWords, swatchRows, tokensOf, words } from '../src/tokens';

it('names a token that is its whole group', () => {
  const kit = {
    tokens: { base: { radius: { $type: 'dimension', $value: '6px' } }, light: {}, dark: {} },
  } as unknown as KitInfo;
  expect(tokensOf(kit, 'radius').map((t) => t.label)).toEqual(['Default']);
});

it('shows a color with several names once, by the name that is likely where it is chosen', () => {
  const color = (values: Record<string, string>) => ({
    color: Object.fromEntries(Object.entries(values).map(([k, $value]) => [k, { $value }])),
  });
  const kit = {
    tokens: {
      base: {},
      light: color({ 'chart-1': '#00f', surface: '#fff', raised: '#FFFFFFff', accent: '#00F' }),
      dark: color({ 'chart-1': '#88f', surface: '#000', raised: '#222', accent: '#88f' }),
    },
  } as unknown as KitInfo;
  const said = (dark = false, likely?: RegExp) =>
    swatchRows(kit, dark, likely).map((r) => [
      r.title,
      ...r.swatches.map((s) => [s.label, ...s.also.map((t) => t.label)].join(' + ')),
    ]);
  expect(said()).toEqual([
    ['Brand', 'Accent + Chart 1'],
    ['Surfaces', 'Surface + Raised'],
  ]);
  expect(said(false, /raised/)).toEqual([
    ['Brand', 'Accent + Chart 1'],
    ['Others', 'Raised + Surface'],
  ]);
  // They part in the other theme.
  expect(said(true)).toEqual([
    ['Brand', 'Accent + Chart 1'],
    ['Surfaces', 'Surface'],
    ['Others', 'Raised'],
  ]);
});

it('says in words what short names stand for', () => {
  expect(words('sm')).toBe('Small');
  expect(words('div')).toBe('Div');
  expect(colourWords('chart-div-1')).toBe('Chart two way 1');
  expect(colourWords('chart-seq-3')).toBe('Chart scale 3');
  expect(['claude', 'claude-soft'].map(colourWords)).toEqual(['AI', 'AI soft']);
});
