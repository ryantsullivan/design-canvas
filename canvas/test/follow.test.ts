import { expect, it } from 'vitest';
import { followed } from '../src/follow';
import type { Said } from '../src/line';
import type { SourceElement } from '../src/studio';
import { compile } from '../stand-in/tsx';

const of = (body: string) =>
  compile(`export default function A() { return (<div>${body}</div>); }`).elements;
const ids = (from: string, to: string) => followed(of(from), of(to));

it('follows elements past one that was added before them', () => {
  expect(ids('<i>a</i><i>b</i>', '<b>new</b><i>a</i><i>b</i>')).toEqual({
    n0: 'n0',
    'n0.0': 'n0.1',
    'n0.1': 'n0.2',
  });
});

it('follows an element whose words or style changed', () => {
  expect(ids('<i>a</i><b>b</b>', '<i style={{ top: 4 }}>x</i><b>b</b>')).toMatchObject({
    'n0.0': 'n0.0',
    'n0.1': 'n0.1',
  });
});

it('lets go of what is gone, and of what it cannot tell', () => {
  expect(ids('<i>a</i><b>b</b>', '<b>b</b>')).toEqual({ n0: 'n0', 'n0.1': 'n0.0' });
  expect(ids('<i>a</i>', '<i>x</i><i>y</i>')).toEqual({ n0: 'n0' });
});

it('keeps a text whose words get a look of their own', () => {
  const line = (name: string, said: Said[], whole: string, more: Partial<SourceElement> = {}) => ({
    ...of('<i>a</i>')[1]!,
    id: name,
    name,
    texts: said.filter((s) => typeof s === 'string'),
    ...(said.length > 1 ? { lines: [said], whole } : {}),
    ...more,
  });
  const before = [line('h1', ['One two'], 'One two'), line('p', ['x'], 'x')];
  const em = line('em', ['two'], 'two', { parent: 'h1' });
  const after = (one: string) => [
    line('h1', [`${one} `, { id: 'em', words: ['two'] }], `${one} two`),
    em,
    line('p', ['x'], 'x'),
  ];
  expect(followed(before, after('One'))).toEqual({ h1: 'h1', p: 'p' });
  // Also when they are other words.
  expect(followed(before, after('No'))).toEqual({ h1: 'h1', p: 'p' });
});
