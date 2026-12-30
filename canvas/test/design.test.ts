import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readDesign, removeArtboard, setArtboard } from '../src/design';
import { rewrite } from '../src/merge';

function docOf(artboards: { id: string; of?: string }[]) {
  const doc = new Y.Doc();
  for (const a of artboards) {
    const entry = { name: a.id, x: 0, y: 0, width: 100, height: 100, ...a };
    doc.getMap('artboards').set(a.id, JSON.stringify(entry));
  }
  doc.getMap('canvas').set('artboards', JSON.stringify(artboards.map((a) => a.id)));
  return doc;
}

describe('rewriting a source', () => {
  it.each([
    ['hi 😀 x', 'hi 😁 x'],
    ['😀', '😀😁'],
    ['a\u{1F600}b', 'a\u{10600}b'],
    ['one two', 'one 2 two'],
  ])('turns %s into %s with every character whole', (from, to) => {
    const text = new Y.Doc().getText('source');
    text.insert(0, from);
    rewrite(text, to);
    expect(text.toString()).toBe(to);
  });

  it('leaves the lines between two changes alone, also when it is taken back', () => {
    const doc = new Y.Doc();
    const text = doc.getText('source');
    text.insert(0, 'one\ntwo\nthree\nfour\nfive\n');
    const undoer = new Y.UndoManager(text, { trackedOrigins: new Set(['theirs']) });
    doc.transact(() => rewrite(text, 'ONE\ntwo\nthree\nfour\nmore\nFIVE'), 'theirs');
    expect(text.toString()).toBe('ONE\ntwo\nthree\nfour\nmore\nFIVE');
    rewrite(text, 'ONE\ntwo\nthree, mine\nfour\nmore\nFIVE');
    undoer.undo();
    expect(text.toString()).toBe('one\ntwo\nthree, mine\nfour\nfive\n');
  });

  it('gives exactly the new text, whatever changed', () => {
    const lines = ['a\n', 'b\n', 'c\n', '\n', 'a b\n', 'c'];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    const some = () => Array.from({ length: next() % 9 }, () => lines[next() % 6]).join('');
    for (let i = 0; i < 300; i++) {
      const text = new Y.Doc().getText('source');
      const to = some();
      text.insert(0, some());
      rewrite(text, to);
      expect(text.toString()).toBe(to);
    }
  });
});

it('takes what points at an artboard away with it', () => {
  const doc = docOf([{ id: 'list' }, { id: 'detail' }, { id: 'empty', of: 'detail' }]);
  const flows = doc.getMap('flows');
  flows.set('to', JSON.stringify({ id: 'to', from: { artboard: 'list' }, to: 'detail' }));
  flows.set('from', JSON.stringify({ id: 'from', from: { artboard: 'detail' }, to: 'list' }));
  flows.set('other', JSON.stringify({ id: 'other', from: { artboard: 'list' }, to: 'empty' }));
  removeArtboard(doc, 'detail');
  expect([...flows.keys()]).toEqual(['other']);
  expect(readDesign(doc).artboards.map((a) => [a.id, a.of])).toEqual([
    ['list', undefined],
    ['empty', undefined],
  ]);
});

it('keeps an artboard within the sizes the format allows', () => {
  const doc = docOf([{ id: 'list' }]);
  setArtboard(doc, 'list', { width: 21_280, height: 0 });
  expect(readDesign(doc).artboards[0]).toMatchObject({ width: 20_000, height: 1 });
});
