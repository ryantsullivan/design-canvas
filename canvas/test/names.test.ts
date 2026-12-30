import { expect, it } from 'vitest';
import { insideOf, kindOf, NAME, outermostOf, wordsOf } from '../src/names';
import type { SourceElement } from '../src/studio';

const el = (id: string, name: string, more: Partial<SourceElement> = {}): SourceElement => ({
  id,
  name,
  parent: 'root',
  text: false,
  texts: [],
  repeated: false,
  direct: true,
  props: {},
  style: {},
  ...more,
});
const kind = (name: string, more?: Partial<SourceElement>, inside?: SourceElement[]) =>
  kindOf(el('a', name, more), inside);

it('says what a component is in words', () => {
  expect(kind('ItemDescription')).toEqual({ name: 'Item description', sort: 'text' });
  expect(kind('ScreenMain')).toEqual({ name: 'Main area', sort: 'box' });
  expect(kind('Card.Title')).toEqual({ name: 'Card title', sort: 'heading' });
  expect(kind('IconButton').sort).toBe('button');
  expect(kind('NavItem')).toEqual({ name: 'Navigation item', sort: 'link' });
  expect(kind('Flourish')).toEqual({ name: 'Flourish', sort: 'part' });
});

it('tells drawn shapes from boxes', () => {
  const background = { value: 'red' };
  const round = { background, borderRadius: { value: '50%' } };
  expect(kind('div').name).toBe('Box');
  expect(kind('div', {}, [el('b', 'p'), el('c', 'p')]).name).toBe('Group');
  expect(kind('div', { style: { background } }).name).toBe('Rectangle');
  expect(kind('div', { style: round }).name).toBe('Ellipse');
  expect(kind('div', { style: round }, [el('b', 'p')]).name).toBe('Box');
  expect(kind('div', { style: { display: { value: 'flex' } } }).name).toBe('Row');
  const top = (id: string, more = {}) => el(id, 'div', { parent: undefined, ...more });
  const root = top('default/div', { style: { background } });
  expect(kindOf(root, [el('b', 'p'), el('c', 'p')], true).name).toBe('Frame');
  expect(kindOf(root, [], true).name).toBe('Frame');
  expect(outermostOf([root, el('b', 'p'), top('Dot/div')])).toBe(root);
  expect(outermostOf([root, top('default/div.1')])).toBeUndefined();
  const path = (d: string) => [el('b', 'path', { props: { d: { value: d } } })];
  expect(kind('svg', {}, path('M6 6L90.5 40')).name).toBe('Line');
  expect(kind('svg', {}, path('M6 6Q9 9 12 8L20 20')).name).toBe('Drawing');
});

it('knows an element by its own words, by its props, and by its title', () => {
  const all = [
    el('card', 'Card'),
    el('head', 'CardHeader', { parent: 'card' }),
    el('title', 'CardTitle', { parent: 'head', texts: ['What it', ' is for'] }),
    el('nav', 'Nav'),
    el('item', 'NavItem', { parent: 'nav', texts: ['Inbox'] }),
    el('label', 'NavLabel', { parent: 'nav', texts: ['Workplace'] }),
    el('icon', 'Icon', { props: { name: { value: 'arrow-right' } } }),
    el('face', 'Avatar', { props: { name: { value: 'Mei Tanaka' } } }),
  ];
  const words = (id: string) =>
    wordsOf(
      all.find((e) => e.id === id)!,
      insideOf(all),
    );
  expect(words('card')).toBe('What it is for');
  expect(words('item')).toBe('Inbox');
  expect(words('nav')).toBe('');
  expect(words('icon')).toBe('Arrow right');
  expect(words('face')).toBe('Mei Tanaka');
});

it('knows a layer by the name a person gave it, and a field by what stands in it', () => {
  const named = { props: { [NAME]: { value: 'Hero' } }, texts: ['Hello'] };
  expect(wordsOf(el('a', 'div', named))).toBe('Hero');
  const props = { 'aria-label': { value: 'Name' }, placeholder: { value: 'Your email' } };
  expect(wordsOf(el('a', 'Input', { props }))).toBe('Your email');
});
