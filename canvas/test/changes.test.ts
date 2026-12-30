import { expect, it } from 'vitest';
import { changesOf, counted } from '../src/changes';
import { followed } from '../src/follow';
import { compile } from '../stand-in/tsx';

const of = (body: string) =>
  compile(`export default function A() { return (<div>${body}</div>); }`).elements;
const changes = (from: string, to: string, ids?: Record<string, string>) => {
  const [a, b] = [of(from), of(to)];
  const { before, after } = changesOf(a, b, ids ?? followed(a, b));
  return { before: Object.fromEntries(before), after: Object.fromEntries(after) };
};

it('names an element whose words or style changed, on both sides', () => {
  expect(changes('<i>a</i><b>b</b>', '<i>a</i><b style={{ top: 4 }}>c</b>')).toEqual({
    before: { 'n0.1': 'changed' },
    after: { 'n0.1': 'changed' },
  });
});

it('counts something new or gone once, with everything in it', () => {
  expect(changes('<i>a</i>', '<i>a</i><p><b>x</b><i>y</i></p>')).toEqual({
    before: {},
    after: { 'n0.1': 'added' },
  });
  expect(changes('<p><b>x</b><i>y</i></p><i>a</i>', '<i>a</i>')).toEqual({
    before: { 'n0.0': 'removed' },
    after: {},
  });
});

it('marks what holds elements that changed places', () => {
  const ids = { n0: 'n0', 'n0.0': 'n0.1', 'n0.1': 'n0.0' };
  expect(changes('<i>a</i><b>b</b>', '<b>b</b><i>a</i>', ids)).toEqual({
    before: { n0: 'changed' },
    after: { n0: 'changed' },
  });
});

it('marks only the new element around what stays', () => {
  const ids = { n0: 'n0', 'n0.0': 'n0.0.0' };
  expect(changes('<i>a</i>', '<p><i>a</i></p>', ids).after).toEqual({ 'n0.0': 'added' });
});

it('says what changes in a few words', () => {
  const [a, b] = [of('<i>a</i><b>b</b>'), of('<i>x</i><b>b</b><u>new</u>')];
  expect(counted(changesOf(a, b, { n0: 'n0', 'n0.0': 'n0.0', 'n0.1': 'n0.1' }))).toBe(
    '1 changed, 1 added',
  );
});
