import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { Unsaved, resend, snapshot } from '../src/unsent';

const design = (source: string, suggested: boolean) => {
  const doc = new Y.Doc();
  doc.getMap('sources').set('poster', new Y.Text(source));
  if (suggested) doc.getMap('suggestions').set('s', JSON.stringify({ artboard: 'poster' }));
  return doc;
};
const accepted = { before: snapshot(design('old', true)), after: snapshot(design('new', false)) };

it('accepts a suggestion again after the connection was lost', () => {
  const doc = design('old', true);
  expect(resend(doc, accepted)).toBe(true);
  expect(String(doc.getMap('sources').get('poster'))).toBe('new');
  expect(doc.getMap('suggestions').size).toBe(0);
});

it('keeps all of a suggestion open when the change that was accepted from it is lost', () => {
  const before = snapshot(design('one', true));
  const mine = design('two', true);
  const left = JSON.stringify({ artboard: 'poster', steps: [] });
  mine.getMap('suggestions').set('s', left);
  const change = { before, after: snapshot(mine) };
  const [same, other] = [design('one', true), design('three', true)];
  expect(resend(same, change)).toBe(true);
  expect(same.getMap('suggestions').get('s')).toBe(left);
  expect(resend(other, change)).toBe(false);
  expect(other.getMap('suggestions').get('s')).toBe(JSON.stringify({ artboard: 'poster' }));
});

it('keeps the suggestion open when its artboard changed meanwhile', () => {
  const doc = design('theirs', true);
  expect(resend(doc, accepted)).toBe(false);
  expect(String(doc.getMap('sources').get('poster'))).toBe('theirs');
  expect(doc.getMap('suggestions').size).toBe(1);
});

it('does not log an approval that did not take hold', () => {
  const reviewed = (state: string, log: Record<string, object>) => {
    const doc = new Y.Doc();
    doc.getMap('review').set('state', JSON.stringify(state));
    for (const [at, entry] of Object.entries(log))
      doc.getMap('decisions').set(at, JSON.stringify(entry));
    return doc;
  };
  const said = { a: { decision: 'Approved', state: 'approved' }, b: { decision: 'Wider margins' } };
  const mine = {
    before: snapshot(reviewed('draft', {})),
    after: snapshot(reviewed('approved', said)),
  };
  const doc = reviewed('in-review', {});
  expect(resend(doc, mine)).toBe(false);
  expect([...doc.getMap('decisions').keys()]).toEqual(['b']);
  // A state that was never set is a draft, as the file says once it is saved.
  const unset = new Y.Doc();
  const saved = reviewed('draft', {});
  expect(resend(saved, { before: snapshot(unset), after: mine.after })).toBe(true);
  expect(saved.getMap('decisions').size).toBe(2);
  const same = reviewed('draft', {});
  expect(resend(same, mine)).toBe(true);
  expect(same.getMap('decisions').size).toBe(2);
});

it('an item whose fields the engine wrote in another order has not changed', () => {
  const doc = new Y.Doc();
  const items = doc.getMap('items');
  items.set('n', '{"id":"n","x":0,"color":"red","text":"A","from":{"x":1,"y":2}}');
  const before = snapshot(doc);
  items.set('n', '{"id":"n","x":40,"color":"red","text":"A","from":{"x":1,"y":2}}');
  const after = snapshot(doc);
  const fresh = new Y.Doc();
  fresh.getMap('items').set('n', '{"id":"n","x":0,"text":"A","color":"red","from":{"y":2,"x":1}}');
  expect(resend(fresh, { before, after })).toBe(true);
  expect(JSON.parse(fresh.getMap('items').get('n') as string)).toMatchObject({ x: 40 });
});

/** A board with one note, and what the person writes in it. */
const writing = () => {
  const doc = new Y.Doc();
  const items = doc.getMap<string>('items');
  items.set('n', JSON.stringify({ text: '' }));
  const unsaved = new Unsaved(doc);
  doc.on('afterTransaction', (t: Y.Transaction) => unsaved.took(t, t.origin !== 'theirs'));
  const write = (text: string, origin?: string) =>
    doc.transact(() => items.set('n', JSON.stringify({ text })), origin);
  return { unsaved, write };
};
const noteWith = (text: string) => {
  const doc = new Y.Doc();
  doc.getMap('items').set('n', JSON.stringify({ text }));
  return doc;
};
const wordsOf = (doc: Y.Doc) =>
  (JSON.parse(doc.getMap<string>('items').get('n')!) as { text: string }).text;

it('forgets a change only once the files have it', () => {
  const { unsaved, write } = writing();
  write('theirs', 'theirs');
  expect(unsaved.some).toBe(false);
  write('one');
  unsaved.confirm();
  const { mark } = unsaved;
  write('one two');
  unsaved.saved(mark);
  expect(unsaved.some).toBe(true);
  expect(unsaved.left()!.before.items.get('n')).toBe('{"text":"one"}');
  unsaved.confirm();
  unsaved.saved(unsaved.mark);
  expect(unsaved.left()).toBeNull();
});

it('puts back what the engine had but did not save, from any step on the way', () => {
  const { unsaved, write } = writing();
  for (const text of ['a', 'a b', 'a b c']) write(text);
  unsaved.confirm();
  for (const saved of ['', 'a b', 'a b c']) {
    const doc = noteWith(saved);
    expect(resend(doc, unsaved.left()!)).toBe(true);
    expect(wordsOf(doc)).toBe('a b c');
  }
});

it('says that words are lost only when the engine never had them', () => {
  const { unsaved, write } = writing();
  write('mine');
  const unheard = noteWith('somebody else');
  expect(resend(unheard, unsaved.left()!)).toBe(false);
  unsaved.confirm();
  const heard = noteWith('somebody else');
  expect(resend(heard, unsaved.left()!)).toBe(true);
  expect(wordsOf(heard)).toBe('somebody else');
});

it('leaves something as it was when it was changed and taken back', () => {
  const { unsaved, write } = writing();
  write('one');
  write('');
  unsaved.confirm();
  const saved = noteWith('one');
  expect(resend(saved, unsaved.left()!)).toBe(true);
  expect(wordsOf(saved)).toBe('');
  const theirs = noteWith('somebody else');
  expect(resend(theirs, unsaved.left()!)).toBe(true);
  expect(wordsOf(theirs)).toBe('somebody else');
});

it('takes away what was made and deleted again before it was in the files', () => {
  const doc = new Y.Doc();
  const items = doc.getMap<string>('items');
  const unsaved = new Unsaved(doc);
  doc.on('afterTransaction', (t: Y.Transaction) => unsaved.took(t, true));
  items.set('n', '{"text":"one"}');
  items.delete('n');
  const saved = noteWith('one');
  expect(resend(saved, unsaved.left()!)).toBe(true);
  expect(saved.getMap('items').size).toBe(0);
});

it('does not wait for a change that did nothing', () => {
  const { unsaved, write } = writing();
  write('mine');
  unsaved.confirm();
  unsaved.took({ changed: new Map() } as unknown as Y.Transaction, true);
  write('theirs', 'theirs');
  unsaved.saved(unsaved.mark);
  expect(unsaved.some).toBe(false);
});
