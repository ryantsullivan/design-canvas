import { describe, expect, it } from 'vitest';
import { groupStyle } from '../src/grouping';
import { addsTo, loosened, type Item } from '../src/board/items';
import type { LaidOut } from '../src/protocol';

const node = (box: [number, number, number, number], more: Partial<LaidOut> = {}) =>
  ({ box: { x: box[0], y: box[1], w: box[2], h: box[3] }, ...more }) as LaidOut;

describe('a group in the flow', () => {
  it('takes the shares of a row that its parts had', () => {
    const grows = { by: 1, even: true as const };
    const [a, b, c] = [0, 110, 220].map((x) => node([x, 0, 100, 40], { grows }));
    const row = node([0, 0, 320, 40], { lays: 'row', gap: 10 });
    expect(groupStyle([a!, b!], row, [a!, b!, c!])).toMatchObject({
      flex: '2 1 10px',
      gap: 'inherit',
    });
  });
  it('keeps the distance that a row spreads its parts to', () => {
    const [a, b, c] = [0, 150, 300].map((x) => node([x, 0, 50, 40]));
    const row = node([0, 0, 350, 40], { lays: 'row' });
    expect(groupStyle([a!, b!], row, [a!, b!, c!])).toMatchObject({ gap: 100 });
    expect(groupStyle([a!, b!, c!], row, [a!, b!, c!])).toMatchObject({
      justifyContent: 'inherit',
      width: '100%',
    });
  });
  it('spans the columns of a grid', () => {
    const [a, b] = [0, 110].map((x) => node([x, 0, 100, 40]));
    const track = (n: number) => ({ from: n * 110, size: 100 });
    const tracks = { columns: [0, 1, 2].map(track), rows: [{ from: 0, size: 40 }] };
    const grid = node([0, 0, 320, 40], { lays: 'grid', tracks });
    expect(groupStyle([a!, b!], grid, [a!, b!])).toMatchObject({
      display: 'grid',
      gridColumn: 'span 2',
    });
  });
});

describe('an arrow on something that went away', () => {
  it('ends where that was', () => {
    const at = { type: 'note', y: 0, width: 100, height: 100 } as const;
    const were = new Map<string, Item>([['a', { ...at, id: 'a', x: 0 } as Item]]);
    const arrow = { id: 'l', type: 'arrow', from: { item: 'a' }, to: { item: 'b' } } as Item;
    expect(loosened(arrow, (id) => id === 'b', were)).toMatchObject({
      from: { x: 50, y: 50 },
      to: { item: 'b' },
    });
    expect(loosened(arrow, () => true, were)).toBe(arrow);
  });
});

describe('words that somebody else changed', () => {
  it('have all of the words when only something was put in', () => {
    expect(addsTo('First words', 'The First words')).toBe(true);
    expect(addsTo('First words', 'First new words')).toBe(true);
    expect(addsTo('aa', 'aaa')).toBe(true);
    expect(addsTo('First words', 'First')).toBe(false);
    expect(addsTo('First words', 'Other words')).toBe(false);
  });
});
