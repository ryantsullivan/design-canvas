import { describe, expect, it } from 'vitest';
import { addressOf, coverOf, found, hitOf, sizeOf, type Listed } from '../src/home';

const file = (over: Partial<Listed> = {}): Listed => ({
  path: 'designs/a',
  kind: 'design',
  changed: 0,
  title: 'Überblick Q3',
  size: 2,
  cover: 'x',
  ...over,
});

describe('the home page', () => {
  it('finds by every word, without case or accents, in the title or the folder', () => {
    const all = [file(), file({ path: 'boards/plan', title: 'Launch' })];
    expect(found(all, ' uberblick  q3')).toEqual([all[0]]);
    expect(found(all, 'launch boards')).toEqual([all[1]]);
    expect(found(all, 'launch q3')).toEqual([]);
    expect(found(all, '')).toEqual(all);
  });

  it('looks at what is in one after its title, and says what it found there', () => {
    const all = [
      file({ names: ['Sign in', 'Café list'] }),
      file({ path: 'boards/plan', title: 'Cafe', names: ['Sign the lease'] }),
    ];
    expect(found(all, 'cafe')).toEqual([all[1], all[0]]);
    expect(hitOf(all[0]!, 'cafe')).toEqual({ text: 'Café list', artboard: true });
    expect(hitOf(all[1]!, 'cafe')).toBeNull();
    // One word from the title and one from the inside.
    expect(found(all, 'cafe lease')).toEqual([all[1]]);
    expect(hitOf(all[1]!, 'cafe lease')).toEqual({ text: 'Sign the lease', artboard: true });
    expect(hitOf(all[0]!, 'in cafe')).toEqual({ text: 'Sign in', artboard: true });
    expect(hitOf(all[0]!, '')).toBeNull();
  });

  it('looks at every word in one once they are read, and shows the place in a long line', () => {
    const one = file({ names: ['Inbox'] });
    const line = 'Everyone who comes along brings a friend, and Priya Raman brings the cake';
    const inside = { 'designs/a': ['Team offsite', line] };
    expect(found([one], 'priya')).toEqual([]);
    expect(found([one], 'priya', inside)).toEqual([one]);
    expect(hitOf(one, 'offsite', inside)).toEqual({ text: 'Team offsite', artboard: false });
    expect(hitOf(one, 'priya', inside)?.text).toBe('…friend, and Priya Raman brings the cake');
    expect(hitOf(one, 'everyone', inside)?.text).toBe(line);
    expect(hitOf(one, 'inbox', inside)).toEqual({ text: 'Inbox', artboard: true });
  });

  it('says how much is in one', () => {
    expect(sizeOf(file())).toBe('2 artboards');
    expect(sizeOf(file({ size: 1 }))).toBe('1 artboard');
    expect(sizeOf(file({ kind: 'board', size: 1200 }))).toBe('1,200 items');
    expect(sizeOf(file({ size: 0 }))).toBe('Empty');
  });

  it('leads to a folder of any name', () => {
    const address = addressOf(file({ path: 'designs/a & b#1' }));
    const doc = new URL(address, 'http://page.example/').searchParams.get('doc');
    expect(doc).toBe('design:designs/a & b#1');
  });

  it('asks for a dark picture only of a board, and for none of an empty one', () => {
    expect(coverOf(file(), true)).not.toContain('dark');
    expect(coverOf(file({ kind: 'board' }), true)).toContain('dark=true');
    expect(coverOf(file({ size: 0 }), true)).toBeNull();
  });
});
