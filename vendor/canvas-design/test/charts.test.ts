import { describe, expect, it } from 'vitest';
import { asHex, columnsFor, nearest } from '../src/charts';

describe('the color of a token', () => {
  it('is six digits, however it was written', () => {
    expect(asHex(' #2B5A87 ')).toBe('#2b5a87');
    expect(asHex('#fff')).toBe('#ffffff');
    expect(asHex('rgb(1, 20, 255)')).toBe('#0114ff');
    expect(asHex('var(--other)')).toBeNull();
    expect(asHex('')).toBeNull();
  });
});

describe('the spot under a pointer', () => {
  const spot = (index: number, x: number) => ({
    ...{ x, y: 0, width: 10, height: 100, label: `${index}`, index, values: [] },
  });
  const spots = [spot(0, 0), spot(1, 20)];
  it('is the closest one, or only one that it is on', () => {
    expect(nearest({ spots, nearest: true }, 17, 50)).toBe(1);
    expect(nearest({ spots, nearest: false }, 17, 50)).toBeNull();
    expect(nearest({ spots, nearest: false }, 5, 50)).toBe(0);
  });
});

describe('how many small charts stand in a row', () => {
  it('keeps them in a good shape, and none too narrow', () => {
    expect(columnsFor(1, 500, 300)).toBe(1);
    expect(columnsFor(4, 540, 230)).toBe(2);
    expect(columnsFor(4, 1200, 180)).toBe(4);
    expect(columnsFor(12, 1200, 500)).toBe(4);
    expect(columnsFor(12, 260, 200)).toBe(1);
  });
});
