import { expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  ago,
  answer,
  begin,
  calledIn,
  goesToClaude,
  sameName,
  mentionsClaude,
  readThreads,
  removeThread,
  setStatus,
  takeBack,
} from '../src/threads';
import { resend, snapshot } from '../src/unsent';

const ada = { kind: 'person', name: 'Ada' } as const;
const claude = { kind: 'claude', name: 'Claude' } as const;
const thread = (doc: Y.Doc) => readThreads(doc)[0]!;

it('keeps a thread in order, also after a clock that is ahead', () => {
  const doc = new Y.Doc();
  const id = begin(doc, { artboard: 'inbox' }, { author: ada, body: 'One', toClaude: false });
  const ahead = { id: 'c-1', author: claude, body: 'Two', createdAt: '2999-01-01T00:00:00Z' };
  doc.getMap('comments').set(`${id}/c-1`, JSON.stringify(ahead));
  answer(doc, thread(doc), { author: ada, body: 'Three', toClaude: false });
  expect(thread(doc).comments.map((c) => c.body)).toEqual(['One', 'Two', 'Three']);
  expect(id).toMatch(/^[a-z0-9-]{1,64}$/);
});

it('opens a resolved thread again with an answer, and keeps fields it does not know', () => {
  const doc = new Y.Doc();
  const id = begin(doc, {}, { author: ada, body: 'One', toClaude: true });
  doc.getMap('threads').set(id, JSON.stringify({ anchor: {}, status: 'open', later: 1 }));
  setStatus(doc, id, 'resolved');
  expect(thread(doc).status).toBe('resolved');
  answer(doc, thread(doc), { author: ada, body: 'Two', toClaude: false });
  expect(JSON.parse(String(doc.getMap('threads').get(id)))).toMatchObject({
    status: 'open',
    later: 1,
  });
});

it('takes the thread away with its last comment', () => {
  const doc = new Y.Doc();
  const id = begin(doc, {}, { author: ada, body: 'One', toClaude: false });
  answer(doc, thread(doc), { author: ada, body: 'Two', toClaude: false });
  const [one, two] = thread(doc).comments;
  takeBack(doc, id, one!.id);
  expect(thread(doc).comments).toHaveLength(1);
  takeBack(doc, id, two!.id);
  expect(doc.getMap('threads').size + doc.getMap('comments').size).toBe(0);
});

it('knows what goes to Claude', () => {
  expect(mentionsClaude('Can you look, @Claude?')).toBe(true);
  expect(mentionsClaude('Can you look, @AI?')).toBe(true);
  expect(mentionsClaude('mail@claude.example and @claudette')).toBe(false);
  expect(mentionsClaude('mail@ai.example, @aisha and @ai_team')).toBe(false);
  expect(mentionsClaude('It uses @ai-kit/react, @ai/core and @ai.core')).toBe(false);
  expect(mentionsClaude('Bluer, @ai. Or @ai - you choose')).toBe(true);
  const said = (toClaude: boolean, author: typeof ada | typeof claude = ada) => ({
    id: 'c',
    author,
    body: 'Hi',
    createdAt: '',
    toClaude,
  });
  const of = (...comments: ReturnType<typeof said>[]) =>
    goesToClaude({ id: 't', anchor: {}, status: 'open', comments });
  expect([of(said(true)), of(said(false)), of(said(false), said(false, claude))]).toEqual([
    true,
    false,
    true,
  ]);
  // Only the first comment and the last one count, and the last is not written yet.
  expect(of(said(false), said(true))).toBe(false);
});

it('says how long ago', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const at = ['2026-12-22T11:59:40Z', '2026-12-22T11:15:00Z', '2026-12-21T11:00:00Z', 'no'];
  expect(at.map((t) => ago(t, now))).toEqual(['just now', '45 min ago', 'yesterday', '']);
});

it('sends a comment again after the connection was lost, unless its thread is gone', () => {
  const doc = new Y.Doc();
  const id = begin(doc, {}, { author: ada, body: 'One', toClaude: false });
  const [before, start] = [snapshot(doc), Y.encodeStateAsUpdate(doc)];
  answer(doc, thread(doc), { author: ada, body: 'Two', toClaude: false });
  const lost = { before, after: snapshot(doc) };
  const fresh = () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, start);
    return doc;
  };
  const there = fresh();
  expect(resend(there, lost)).toBe(true);
  expect(thread(there).comments).toHaveLength(2);
  const gone = fresh();
  removeThread(gone, id);
  expect(resend(gone, lost)).toBe(false);
  expect(gone.getMap('comments').size).toBe(0);
});

it('knows a person whom git has no name for, also by what they were called before', () => {
  const person = (name: string) => ({ kind: 'person', name }) as const;
  expect(calledIn(person('Claude'), 'Someone')).toBe('You');
  expect(calledIn(person('Someone'), 'Someone')).toBe('You');
  expect(calledIn(person('Someone'), 'Ada')).toBe('A person');
  expect(calledIn(person('Ada'), 'Someone')).toBe('Ada');
  expect(sameName('Claude Code', 'Someone')).toBe(true);
  expect(sameName('Ada', 'Someone')).toBe(false);
});
