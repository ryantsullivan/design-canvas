import { expect, it } from 'vitest';
import type { KitInfo, SourceElement } from '../src/studio';
import { besides, holdsWords, partIn, wordParts, wordSettings } from '../src/words';

const element = (more: Partial<SourceElement>): SourceElement => ({
  id: 'a',
  name: 'Button',
  text: false,
  texts: [],
  repeated: false,
  direct: true,
  props: {},
  style: {},
  ...more,
});

it('finds words beside an icon, and not the space between two', () => {
  expect(holdsWords(element({ texts: [' Book this desk'] }))).toBe(true);
  expect(holdsWords(element({ texts: [' '] }))).toBe(false);
});

it('keeps the spaces around words that stand beside something', () => {
  expect(besides(' Book this desk', 'Book it')).toBe(' Book it');
  expect(besides('All of ', 'Some of')).toBe('Some of ');
});

it('knows the settings that are words', () => {
  const kit = {
    components: { Stat: { props: { label: { type: 'string' }, tone: { options: ['good'] } } } },
  } as unknown as KitInfo;
  const props = {
    label: { value: 'Decided' },
    tone: { value: 'good' },
    value: { code: 'total' },
    className: { value: 'wide' },
  };
  const valueOf = (name: string) => ({ label: 'Decided', tone: 'good', className: 'wide' })[name];
  expect(wordSettings(element({ name: 'Stat', props }), kit, valueOf)).toEqual({
    label: 'Decided',
  });
  expect(
    wordSettings(
      element({ name: 'input', props: { placeholder: { code: 'SEARCH' } } }),
      kit,
      () => 'Search',
    ),
  ).toEqual({ placeholder: 'Search' });
});

it('takes a number for words only where the component shows it', () => {
  const number = { type: 'number' };
  const props = {
    height: { ...number, default: 240 },
    value: number,
    page: { ...number, required: true },
    placeholder: { type: 'string', default: 'Choose a date' },
  };
  const kit = { components: { Chart: { props } } } as unknown as KitInfo;
  const written = { height: { value: 120 }, value: { value: 12 }, page: { value: 2 } };
  const values: Record<string, number> = { height: 120, value: 12, page: 2 };
  const e = element({ name: 'Chart', props: written });
  expect(wordSettings(e, kit, (n) => values[n])).toEqual({
    value: '12',
    page: '2',
    placeholder: 'Choose a date',
  });
  expect(wordSettings(element({ name: 'Chart' }), kit, () => undefined)).toEqual({
    placeholder: 'Choose a date',
  });
});

it('knows what code shows, and follows it while rows change', () => {
  const data = [{ part: 0, each: true, values: ['Ada', 'Max'] }];
  expect(wordParts(element({ data }), 1, 2)).toEqual({ 0: 'Max' });
  expect(wordParts(element({ data }), 1, 3)).toEqual({});
  const part = { at: 0, copy: 1, was: 'Max', of: 2 };
  expect(partIn(['Ada', 'Max'], part)).toBe(1);
  expect(partIn(['New', 'Ada', 'Maxi'], part, 'Maxi')).toBe(2);
  expect(partIn(['Ada', 'Mo'], part)).toBe(1);
  expect(partIn(['Ada'], part)).toBe(-1);
});
