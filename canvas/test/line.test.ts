import { expect, it } from 'vitest';
import {
  dressed,
  holderOf,
  lineIn,
  linesOf,
  piecesIn,
  runOf,
  written,
  type Said,
  type Setting,
} from '../src/line';
import type { Bit, Look } from '../src/protocol';
import type { SourceElement } from '../src/studio';

const element = (more: Partial<SourceElement>): SourceElement => ({
  id: 'p',
  name: 'p',
  text: false,
  texts: [],
  repeated: false,
  direct: true,
  props: {},
  style: {},
  ...more,
});
const plain: Look = { bold: false, italic: false, underline: false };
const bold = { ...plain, bold: true };
const bit = (text: string, look = plain, ...around: string[]): Bit => ({ text, look, in: around });
const setting = (e: SourceElement, ...pieces: SourceElement[]): Setting => ({
  e,
  pieces: new Map(pieces.map((p) => [p.id, p])),
  now: (id) => `${id}!`,
  value: (what, on) => `${on ? '' : 'not '}${what}`,
  whole: true,
  styled: new Set(),
});
const strong = element({ id: 'b', name: 'b', text: true, texts: ['two'], parent: 'p' });
const red = element({
  id: 's',
  name: 'span',
  parent: 'p',
  style: { color: { value: 'red' }, fontWeight: { value: 700 } },
});

it('finds a line again while the others change', () => {
  const line = { at: 0, skip: [0, 0] as [number, number], was: ' Book', of: 1 };
  const at = (texts: string[], there?: string) => lineIn(element({ texts }), line, there)?.at;
  expect(at([' Book'])).toBe(0);
  expect(at([' Book it'], 'Book it')).toBe(0);
  expect(at(['Now', ' Book'])).toBe(1);
  expect(at(['Now', 'Later'])).toBeUndefined();
  expect(at([' Other'])).toBe(0);
  const e = element({
    texts: ['One ', 'three', 'four'],
    lines: [['One ', { id: 'b', words: ['two'] }, 'three'], ['four']],
  });
  expect(runOf(e, 1, [0, 0])).toBe(2);
  expect(runOf(e, 0, [2, 0])).toBe(1);
  const rest = lineIn(e, { at: 0, skip: [2, 0], was: 'three', of: 2 });
  expect(rest).toEqual({ at: 0, said: ['three'] });
  expect(linesOf(element({}))).toEqual([[]]);
});

it('writes words with a bold one among them', () => {
  const e = element({ texts: ['One two'] });
  const own = { own: plain, pieces: {}, changed: true };
  expect(written({ bits: [bit('One '), bit('two', bold)], ...own }, setting(e))).toEqual({
    words: [
      { text: 'One ', in: [] },
      { text: 'two', in: [{ style: { fontWeight: 'bold' } }] },
    ],
    style: {},
  });
});

it('keeps the elements that are there, and takes away what is not needed', () => {
  const lettered = (...bits: Bit[]) => ({
    bits,
    own: plain,
    pieces: { b: bold, s: bold },
    changed: true,
  });
  const words = (bits: Bit[], ...pieces: SourceElement[]) =>
    written(lettered(...bits), setting(element({}), ...pieces)).words;
  expect(words([bit('One '), bit('two', bold, 'b')], strong)).toEqual([
    { text: 'One ', in: [] },
    { text: 'two', in: [{ id: 'b!' }] },
  ]);
  // Not bold any more, it is as the words around it.
  expect(words([bit('One '), bit('two', plain, 'b')], strong)).toEqual([
    { text: 'One two', in: [] },
  ]);
  // A color stays.
  expect(words([bit('One '), bit('two', plain, 's')], red)).toEqual([
    { text: 'One ', in: [] },
    { text: 'two', in: [{ id: 's!', style: { fontWeight: null } }] },
  ]);
  const more = { bold: true, italic: true, underline: false };
  expect(words([bit('One '), bit('two', more, 's')], red)[1]!.in).toEqual([
    { id: 's!', style: { fontStyle: 'italic' } },
  ]);
  expect(words([bit('One '), bit('two', more, 'b')], strong)[1]!.in).toEqual([
    { id: 'b!' },
    { style: { fontStyle: 'italic' } },
  ]);
  // One that went, and came back with an undo, is written anew.
  const gone = { ...setting(element({}), red), now: () => null };
  expect(written(lettered(bit('One '), bit('two', bold, 's')), gone).words[1]!.in).toEqual([
    { name: 'span', props: {}, style: { color: 'red', fontWeight: 700 } },
  ]);
});

it('gives the element itself what counts for all of its words', () => {
  const e = element({ name: 'h1' });
  const all = { bits: [bit('One '), bit('two', bold, 'b')], own: bold, changed: true };
  const none = setting(e, strong);
  const off = written(
    { ...all, bits: [bit('One '), bit('two', plain, 'b')], pieces: { b: bold } },
    none,
  );
  expect(off).toEqual({
    words: [{ text: 'One two', in: [] }],
    style: { fontWeight: 'not bold' },
  });
  // Bold again, it has what it had.
  const on = written(
    { ...all, bits: [bit('One ', bold), bit('two', bold, 'b')], pieces: { b: bold } },
    none,
  );
  expect(on.style).toEqual({ fontWeight: null });
  // Beside others, each has its own.
  const some = written(
    { bits: [bit('One', bold)], own: plain, pieces: {}, changed: true },
    {
      ...setting(e),
      whole: false,
    },
  );
  expect(some.style).toEqual({});
  expect(some.words[0]!.in).toEqual([{ style: { fontWeight: 'bold' } }]);
});

it('takes a line off one word and gives it to the others', () => {
  const lined = { ...plain, underline: true };
  const e = element({ style: { textDecoration: { value: 'underline' } } });
  const bits = [bit('One ', lined), bit('two')];
  const { words, style } = written({ bits, own: lined, pieces: {}, changed: true }, setting(e));
  expect(style).toEqual({ textDecoration: null });
  expect(words).toEqual([
    { text: 'One ', in: [{ style: { textDecoration: 'underline' } }] },
    { text: 'two', in: [] },
  ]);
});

it('keeps the look of words that others changed', () => {
  const mine = [{ text: 'One two and more', in: [] }];
  const theirs = [
    { text: 'One ', in: [] },
    { text: 'two', in: [{ id: 'b' }] },
  ];
  expect(dressed('One two and more', theirs, mine)).toEqual([
    { text: 'One ', in: [] },
    { text: 'two', in: [{ id: 'b' }] },
    { text: ' and more', in: [] },
  ]);
  // Half a word can be bold.
  const half = [
    { text: 'One t', in: [] },
    { text: 'wo', in: [{ id: 'b' }] },
  ];
  expect(dressed('One two three', half, [{ text: 'One two three', in: [] }])).toEqual([
    { text: 'One t', in: [] },
    { text: 'wo', in: [{ id: 'b' }] },
    { text: ' three', in: [] },
  ]);
});

it('knows whether an element is a word of a line', () => {
  const with_ = (...line: Said[]) => element({ lines: [line] });
  const b: Said = { id: 'b', words: ['two'] };
  const p = with_('One ', b);
  expect(holderOf(strong, [p, strong])).toBe(p);
  expect([...piecesIn(p, [p, strong, red]).keys()]).toEqual(['b']);
  // Two labels in a row are two texts.
  expect(holderOf(strong, [with_({ id: 's', words: ['one'] }, b), strong])).toBeNull();
  expect(holderOf(p, [p, strong])).toBeNull();
  // Two that are there for a look are one text, unless they are more than that.
  const i = element({
    id: 'i',
    name: 'span',
    parent: p.id,
    style: { fontStyle: { value: 'italic' } },
  });
  const both = with_(b, ' ', { id: 'i', words: ['late'] });
  const text = { ...both, name: 'p' };
  expect(holderOf(i, [text, strong, i])).toBe(text);
  expect(holderOf(i, [{ ...both, name: 'div' }, strong, i])).toBeNull();
  const chip = { ...i, style: { background: { value: 'red' } } };
  expect(holderOf(chip, [text, strong, chip])).toBeNull();
});

it('writes a pasted link around its words, with their looks in it', () => {
  const bits = [bit('See '), { ...bit('the plan', bold), link: 'https://fair.example' }];
  const { words } = written({ bits, own: plain, pieces: {}, changed: true }, setting(element({})));
  expect(words[1]).toEqual({
    text: 'the plan',
    in: [{ name: 'a', props: { href: 'https://fair.example' } }, { style: { fontWeight: 'bold' } }],
  });
});
