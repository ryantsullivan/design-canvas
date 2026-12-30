import { expect, it } from 'vitest';
import { wordsOf } from '../src/names';
import type { SourceElement } from '../src/studio';
import { evened, hasOther } from '../src/wordPieces';

const el = (id: string, name: string, more: Partial<SourceElement> = {}): SourceElement => ({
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
const line = el('p', 'p', { texts: [' walk big view'], whole: 'Small walk big view' });
const bold = el('p/span', 'span', {
  parent: 'p',
  texts: ['Small'],
  style: { fontWeight: { value: 700 } },
});

it('names a text by all of its words', () => {
  expect(wordsOf(line)).toBe('Small walk big view');
});

it('knows when some words look different', () => {
  expect(hasOther(line, [line, bold], 'fontWeight')).toBe(true);
  expect(hasOther(line, [line, bold], 'color')).toBe(false);
  // Where a piece stands does not make its size another one.
  const placed = { ...bold, style: { width: { value: 20 } } };
  expect(hasOther(line, [line, placed], 'width')).toBe(false);
  const strong = el('p/strong', 'strong', { parent: 'p', texts: ['Small'] });
  expect(hasOther(line, [line, strong], 'fontWeight')).toBe(true);
});

it('makes all words alike when the whole gets a look', () => {
  const inner = el('p/span/em', 'em', { parent: 'p/span', texts: ['all'] });
  const all = [line, bold, inner];
  expect(evened(line, all, { fontWeight: 600 })).toEqual([
    { op: 'setStyle', id: 'p/span', style: { fontWeight: null } },
  ]);
  expect(evened(line, all, { fontStyle: null })).toEqual([
    { op: 'setStyle', id: 'p/span/em', style: { fontStyle: 'inherit' } },
  ]);
  expect(evened(line, all, { left: 4 })).toEqual([]);
  const byCode = { ...bold, style: { color: { code: 'accent' } } };
  expect(evened(line, [line, byCode], { color: '#123' })).toEqual([]);
});
