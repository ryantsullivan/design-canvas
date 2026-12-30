import { describe, expect, it } from 'vitest';
import { roomIn, unbound } from '../src/editor';
import type { LaidOut } from '../src/protocol';
import type { SourceElement } from '../src/studio';

const laid = (w: number, h: number, more: Partial<LaidOut> = {}, x = 0): LaidOut => ({
  key: 'a',
  parent: 'b',
  tag: 'div',
  box: { x, y: 0, w, h },
  free: false,
  from: { x: 0, y: 0 },
  ...more,
});
const styled = (style: Record<string, string | number>) =>
  ({
    style: Object.fromEntries(Object.entries(style).map(([k, value]) => [k, { value }])),
  }) as unknown as SourceElement;

describe('the limits written on a layer', () => {
  it('go when a size is past them, and stay when it is not', () => {
    const e = styled({ maxWidth: 420, minHeight: '80px' });
    expect(unbound(laid(420, 90), { w: 700 }, e)).toEqual({ maxWidth: null });
    expect(unbound(laid(420, 90), { w: 400, h: 85 }, e)).toEqual({});
    expect(unbound(laid(420, 90), { h: 40 }, e)).toEqual({ minHeight: null });
    expect(unbound(laid(420, 90), { w: 700 })).toEqual({});
  });

  it('are what the browser makes of them, in any unit', () => {
    const e = styled({ maxWidth: '24rem' });
    const n = laid(300, 90, { limits: { maxWidth: 384 } });
    expect(unbound(n, { w: 380 }, e)).toEqual({});
    expect(unbound(n, { w: 700 }, e)).toEqual({ maxWidth: null });
    // What only the browser can work out counts once the size goes past the one it has.
    const share = styled({ minHeight: '100%', maxWidth: 'calc(100% - 20px)' });
    const full = laid(300, 90, { limits: { minHeight: '100%', maxWidth: 'calc(100% - 20px)' } });
    expect(unbound(full, { w: 310, h: 80 }, share)).toEqual({ maxWidth: null, minHeight: null });
    expect(unbound(full, { w: 290, h: 100 }, share)).toEqual({});
  });

  it('are a share of the column that it is in', () => {
    const columns = [0, 320, 640].map((from) => ({ from, size: 300 }));
    const grid = laid(940, 400, { tracks: { columns, rows: [] } });
    const cell = (x: number, n: number | null) =>
      laid(300, 90, { spans: { columns: n, rows: 1 } }, x);
    expect(roomIn(cell(320, 1), grid)).toBe(300);
    expect(roomIn(cell(320, 2), grid)).toBe(620);
    expect(roomIn(cell(0, 3), grid)).toBe(940);
    expect(roomIn(cell(0, null), grid)).toBeUndefined();
    expect(roomIn(laid(300, 90, { free: true }), laid(940, 400))).toBeUndefined();
    const all = styled({ maxWidth: '100%' });
    const room = roomIn(cell(0, 1), grid);
    expect(unbound(cell(0, 1), { w: 700 }, all, room)).toEqual({ maxWidth: null });
    expect(unbound(cell(0, 1), { w: 280 }, all, room)).toEqual({});
  });
});
