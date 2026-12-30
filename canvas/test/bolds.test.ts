import { expect, it } from 'vitest';
import { boldIn, boldsKept, piecesOf, turnedBold, withBolds } from '../src/board/bolds';
import { write, reworded, type Item } from '../src/board/items';
import { fitted, linesOf } from '../src/board/words';
import * as Y from 'yjs';

const note = (text: string, more: Partial<Item> = {}): Item => ({
  id: 'n',
  type: 'note',
  x: 0,
  y: 0,
  width: 200,
  height: 200,
  text,
  ...more,
});
const said = (item: Item) => boldIn(item).map(([from, to]) => item.text!.slice(from, to));

it('some words are bold, without the spaces beside them', () => {
  const one = turnedBold(note('Meet the team today'), 4, 9);
  expect(one.boldWords).toEqual([{ words: 'the' }]);
  // Words beside bold ones are bold with them, as one.
  const two = turnedBold(one, 9, 13);
  expect(two.boldWords).toEqual([{ words: 'the team' }]);
  expect(turnedBold(two, 5, 8).boldWords).toEqual([{ words: 'team' }]);
  expect(turnedBold(two, 5, 13).boldWords).toBeUndefined();
});

it('the same words elsewhere are not', () => {
  const second = turnedBold(note('the cat and the dog'), 12, 15);
  expect(second.boldWords).toEqual([{ words: 'the', nth: 2 }]);
  expect(boldIn(second)).toEqual([[12, 15]]);
});

it('all of them are the whole item, and one less is the rest', () => {
  const all = turnedBold(turnedBold(note('one two'), 0, 3), 4, 7);
  expect(all).toMatchObject({ bold: true });
  expect(all.boldWords).toBeUndefined();
  const rest = turnedBold(note('one two three', { bold: true }), 4, 7);
  expect(rest.bold).toBeUndefined();
  expect(said(rest)).toEqual(['one', 'three']);
});

it('words stay bold while others are written', () => {
  const was = turnedBold(note('see the dog'), 4, 7);
  const more = reworded(was, 'the end: see the dog');
  expect(more.boldWords).toEqual([{ words: 'the', nth: 2 }]);
  expect(said(reworded(was, 'see theme dog'))).toEqual(['the']);
  expect(said(reworded(was, 'see thxe dog'))).toEqual(['thxe']);
  expect(reworded(was, 'see dog').boldWords).toBeUndefined();
  expect(reworded(was, '').boldWords).toBeUndefined();
  expect(boldsKept(note('a b'), note('a c'))).toEqual(note('a c'));
});

it('words that are not there are left alone, and kept until they are written again', () => {
  const item = note('one', { boldWords: [{ words: 'two' }, { words: 'one', nth: 2 }] });
  expect(boldIn(item)).toEqual([]);
  expect(boldIn({ ...item, type: 'section', boldWords: [{ words: 'one' }] })).toEqual([]);
});

it('a line is in pieces', () => {
  expect(
    piecesOf('two three', 4, [
      [0, 6],
      [8, 20],
    ]),
  ).toEqual([
    { words: 'tw', bold: true },
    { words: 'o ', bold: false },
    { words: 'three', bold: true },
  ]);
  expect(piecesOf('', 0, [[0, 3]])).toEqual([]);
});

it('lines break the same however the bold words are kept', () => {
  const item = withBolds(note('alpha beta\ngamma delta'), [[6, 16]]);
  expect(linesOf(fitted(item), 60)).toEqual(['alpha', 'beta', 'gamma', 'delta']);
});

it('an item without any has nothing about them in its file', () => {
  const doc = new Y.Doc();
  write(doc, [
    note('a', { boldWords: [] }),
    note('b', { id: 'm', bold: true, boldWords: [{ words: 'b' }] }),
  ]);
  expect(doc.getMap('items').get('n')).not.toContain('bold');
  expect(doc.getMap('items').get('m')).not.toContain('boldWords');
});
