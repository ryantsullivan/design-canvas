import { expect, it } from 'vitest';
import { onlyWords } from '../src/names';
import type { SourceElement } from '../src/studio';

const element = (name: string, more: Partial<SourceElement> = {}): SourceElement => ({
  id: name,
  name,
  text: true,
  texts: ['Hello'],
  repeated: false,
  direct: true,
  props: {},
  style: {},
  ...more,
});

it('tells what is only words from what has a look', () => {
  expect(onlyWords(element('h1'))).toBe('Hello');
  expect(onlyWords(element('Text'))).toBe('Hello');
  expect(onlyWords(element('Heading', { props: { 'data-name': { value: 'Top' } } }))).toBe('Hello');
  const bold = element('p', { texts: ['Two', 'crates'], whole: 'Two big crates' });
  expect(onlyWords(bold, [element('b')])).toBe('Two big crates');
  // A card is known by its title, and is more than that.
  expect(onlyWords(element('Card', { texts: [] }), [element('CardTitle')])).toBeNull();
  for (const name of ['Button', 'Badge', 'Kbd', 'StatusBadge'])
    expect(onlyWords(element(name))).toBeNull();
  expect(onlyWords(element('img', { texts: [], props: { alt: { value: 'A van' } } }))).toBeNull();
  expect(onlyWords(element('p', { style: { background: { value: 'red' } } }))).toBeNull();
  expect(onlyWords(element('p'), [element('CheckIcon', { texts: [] })])).toBeNull();
});
