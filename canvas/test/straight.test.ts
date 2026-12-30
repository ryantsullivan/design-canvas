import { expect, it } from 'vitest';
import type { LaidOut } from '../src/protocol';
import { drawnBetween, lineSaid, shownBetween, straightOf } from '../src/straight';
import type { SourceElement } from '../src/studio';

const said = (value: string) => ({ value });
const element = (id: string, name: string, more: Partial<SourceElement>): SourceElement => ({
  id,
  name,
  text: false,
  texts: [],
  repeated: false,
  direct: true,
  props: {},
  style: {},
  ...more,
});
const line = (d: string): SourceElement[] => [
  element('line', 'svg', {
    props: { viewBox: said('0 0 112 12'), preserveAspectRatio: said('none') },
  }),
  element('path', 'path', { parent: 'line', props: { d: said(d) } }),
];
const node: LaidOut = {
  key: 'line',
  parent: 'root',
  tag: 'svg',
  box: { x: 50, y: 40, w: 224, h: 12 },
  free: true,
  at: { x: 30, y: 40 },
  from: { x: 20, y: 0 },
};

it('knows the ends of a line, also when it was made wider', () => {
  const found = straightOf(line('M6 6L106 6'), node)!;
  expect(found.ends).toEqual([
    { x: 62, y: 46 },
    { x: 262, y: 46 },
  ]);
  expect(found.path).toBe('path');
});

it('takes nothing else for one', () => {
  expect(straightOf(line('M6 6Q20 20 106 6'), node)).toBeNull();
  expect(straightOf(line('M6 6L106 6'), { ...node, free: false })).toBeNull();
  expect(straightOf(line('M6 6L106 6'), { ...node, key: 'line~2' })).toBeNull();
  const turned = line('M6 6L106 6');
  turned[0]!.style = { transform: said('rotate(20deg)') };
  expect(straightOf(turned, node)).toBeNull();
});

it('goes to other ends, and shows that before it is written', () => {
  const found = straightOf(line('M6 6L106 6'), node)!;
  const ends = [found.ends[0], { x: 262, y: 146 }] as const;
  const to = drawnBetween([...ends]);
  expect(to).toEqual({
    box: { x: 56, y: 40, w: 212, h: 112 },
    viewBox: '0 0 212 112',
    d: 'M6 6L206 106',
  });
  const shown = shownBetween(found, [...ends]);
  expect(shown.line).toMatchObject({ left: '36px', top: '40px', width: '212px', height: '112px' });
  expect(shown.path!.d).toMatch(/^path\("M3\.1\d* 0\.6\d*L108\.8\d* 11\.3\d*"\)$/);
  expect(lineSaid([...ends])).toBe('224 px, -27°');
  expect(lineSaid([ends[1], ends[0]])).toBe('224 px, -27°');
});
