import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { readItem, type Item } from '../src/board/items';
import {
  accepting,
  blocked,
  carried,
  merged,
  placed,
  readSuggestions,
  rejecting,
  roomTaken,
  says,
  standing,
  withSuggestions,
  type ItemSuggestion,
} from '../src/board/review';

const item = (id: string, more: Partial<Item> = {}): Item => ({ id, type: 'note', ...more });
const board = (...all: Item[]) => new Map(all.map((i) => [i.id, i]));
const suggest = (id: string, of: Pick<ItemSuggestion, 'item' | 'before' | 'after'>) => ({
  id,
  author: { kind: 'claude', name: 'Claude' },
  createdAt: '2026-01-01T00:00:00Z',
  reason: 'A gap.',
  ...of,
});
const added = suggest('s1', { item: 'n', after: item('n', { text: 'New', x: 0, y: 0 }) });
const arrow = suggest('s2', {
  item: 'l',
  after: item('l', { type: 'arrow', from: { item: 'a' }, to: { item: 'n' } }),
});

describe('a suggestion', () => {
  it('changes only what it is about, and leaves an item where it was moved to', () => {
    const before = item('a', { text: 'Old', x: 0, y: 0, color: 'red' });
    const after = item('a', { text: 'New', x: 50, y: 0, color: 'red' });
    const s = suggest('s', { item: 'a', before, after });
    const now = item('a', { text: 'Old', x: 300, y: 10, color: 'blue' });
    expect(merged(s, board(now))).toEqual({
      item: item('a', { text: 'New', x: 300, y: 10, color: 'blue' }),
    });
    expect(merged(s, board(item('a', { text: 'Mine', x: 0, y: 0 })))).toHaveProperty('stale');
    expect(merged(s, board())).toHaveProperty('stale');
    expect(says(s, 'sticky note')).toBe('New words, moved');
  });

  it('waits while its item is locked', () => {
    const [before, after] = [item('a', { text: 'Old' }), item('a', { text: 'New' })];
    const change = suggest('s', { item: 'a', before, after });
    const removal = suggest('r', { item: 'a', before });
    const items = board({ ...before, locked: true });
    for (const s of [change, removal]) {
      const { put, gone, refused } = accepting([s], items, [s]);
      expect([put.size, gone.size]).toEqual([0, 0]);
      expect(refused[0]!.why).toContain('locked');
    }
  });

  it('reads the same item whatever order its fields are in', () => {
    const before = item('l', { type: 'arrow', from: { x: 1, y: 2 }, to: { item: 'a' } });
    const s = suggest('s', { item: 'l', before });
    const now = readItem('{"type":"arrow","to":{"item":"a"},"from":{"y":2,"x":1},"id":"l"}')!;
    expect(merged(s, board(now, item('a')))).toEqual({ item: null });
    expect(merged(s, board({ ...now, text: 'yes' }))).toHaveProperty('stale');
  });

  it('to take an item away leaves an arrow that another one links elsewhere', () => {
    const l = item('l', { type: 'arrow', from: { item: 'a' }, to: { item: 'c' } });
    const items = board(item('a'), item('c'), l);
    const list = [
      suggest('s1', { item: 'b', after: item('b') }),
      suggest('s2', { item: 'a', before: item('a') }),
      suggest('s3', { item: 'l', before: l, after: { ...l, from: { item: 'b' } } }),
    ];
    const { put, gone, refused } = accepting(list, items, list);
    expect(refused).toEqual([]);
    expect([...gone]).toEqual(['a']);
    expect(put.get('l')?.from).toEqual({ item: 'b' });
  });

  it('for an arrow waits for the item it links to, and goes when that one is rejected', () => {
    const items = board(item('a'));
    expect(blocked(arrow, items, [added, arrow])).toMatch(/Accept that one first/);
    expect(blocked(added, items, [added, arrow])).toBeNull();
    const all = accepting([arrow, added], items, [added, arrow]);
    expect([...all.put.keys()]).toEqual(['n', 'l']);
    expect(all.refused).toEqual([]);
    expect(accepting([arrow], items, [added, arrow]).refused).toHaveLength(1);
    expect(rejecting([added], [added, arrow])).toEqual(['s1', 's2']);
    expect(rejecting([arrow], [added, arrow])).toEqual(['s2']);
  });

  it('to remove an item takes its arrows, also ones accepted with it', () => {
    const items = board(item('a'), item('b'));
    const gone = suggest('s3', { item: 'a', before: item('a') });
    const out = accepting([gone], new Map([...items, ['l', arrow.after!]]), [gone]);
    expect([...out.gone]).toEqual(['a', 'l']);
  });

  it('is on the board as it is drawn, unless it shows as it was', () => {
    const items = board(item('a', { text: 'Old' }));
    const change = suggest('s4', {
      item: 'a',
      before: item('a', { text: 'Old' }),
      after: item('a', { text: 'New' }),
    });
    const all = [added, arrow, change];
    const { shown, marks } = withSuggestions(items, all, () => 'after');
    expect([...shown.keys()]).toEqual(['a', 'n', 'l']);
    expect(shown.get('a')!.text).toBe('New');
    expect([...marks.values()].map((m) => m.change)).toEqual(['added', 'changed', 'added']);
    const was = withSuggestions(items, all, (s) => (s === change ? 'before' : 'after'));
    expect(was.shown.get('a')!.text).toBe('Old');
    expect(withSuggestions(items, [], () => 'after').shown).toBe(items);
  });

  it('that cannot be read is left out', () => {
    const map = new Y.Doc().getMap('suggestions');
    map.set('ok', JSON.stringify({ item: 'n', after: { type: 'note' } }));
    map.set('none', JSON.stringify({ item: 'n' }));
    map.set('bad', '{');
    expect(readSuggestions(map).map((s) => s.id)).toEqual(['ok']);
    expect(readSuggestions(map)[0]!.after!.id).toBe('n');
  });
});

describe('what is put down beside suggestions', () => {
  const place = (x: number, y: number, width = 200, height = 200) => ({ x, y, width, height });
  const s = item('s', { type: 'section', ...place(0, 0, 600, 320) });
  const a = item('a', { text: 'Old', ...place(40, 80) });
  const inside = {
    ...suggest('in', { item: 'n', after: item('n', place(40, 300)) }),
    section: { id: 's', ...place(0, 0, 600, 520) },
  };
  const moved = (of: Item, x: number, y: number): Item => ({
    ...of,
    x: of.x! + x,
    y: of.y! + y,
  });

  it('goes along with its section, also for an arrow with loose ends', () => {
    const line = item('l', { type: 'arrow', from: { x: 100, y: 100 }, to: { x: 200, y: 100 } });
    const words = suggest('words', { item: 'a', before: a, after: { ...a, text: 'New' } });
    const label = suggest('label', { item: 'l', before: line, after: { ...line, text: 'then' } });
    const out = suggest('out', { item: 'far', after: item('far', place(2000, 0)) });
    const now = board(s, a, line);
    const to = { ...line, from: { x: 400, y: 150 }, to: { x: 500, y: 150 } };
    const put = [moved(s, 300, 50), moved(a, 300, 50), to];
    const along = carried(now, [inside, words, label, out], put);
    expect([...along.keys()].sort()).toEqual(['in', 'label', 'words']);
    expect(along.get('in')).toMatchObject({
      after: { x: 340, y: 350 },
      section: { x: 300, y: 50, height: 520 },
    });
    expect(merged(along.get('words')!, board(...put))).toEqual({
      item: { ...put[1], text: 'New' },
    });
    expect(merged(along.get('label')!, board(...put))).toEqual({ item: { ...to, text: 'then' } });
    // A larger section is not a moved one.
    expect(carried(now, [inside], [{ ...s, y: -50, height: 370 }]).size).toBe(0);
  });

  it('goes along with a section that another place is suggested for', () => {
    const away = suggest('away', { item: 's', before: s, after: moved(s, 2000, 0) });
    const along = carried(board(s), [away, inside], [moved(s, 300, 0)]);
    expect(along.get('in')!.after!.x).toBe(340);
  });

  it('gives a section the room that it shows once something is put there', () => {
    const now = board(s, a);
    const { shown, marks } = withSuggestions(now, [inside], () => 'after');
    expect(shown.get('s')!.height).toBe(520);
    const height = (y: number) =>
      roomTaken(now, shown, [item('b', place(280, y))]).map((i) => i.height);
    expect(height(300)).toEqual([520]);
    // Mostly in the section as it is, and over its edge.
    expect(height(180)).toEqual([520]);
    expect(height(80)).toEqual([]);
    expect([...standing(now, shown, marks).keys()].sort()).toEqual(['a', 'n', 's']);
    // What makes room keeps its place in its suggestion.
    const down = placed([inside], new Map(), [item('n', place(40, 500))]);
    expect(down.get('in')!.after).toMatchObject({ x: 40, y: 500 });
  });
});
