import { describe, expect, it } from 'vitest';
import { axisTicks, formatter } from '../kit/components/chart';

describe('axisTicks', () => {
  it('covers the data with clean steps from zero', () => {
    expect(axisTicks(0, 52)).toEqual([0, 20, 40, 60]);
    expect(axisTicks(0, 38400)).toEqual([0, 10000, 20000, 30000, 40000]);
    expect(axisTicks(0, 0.7)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  });
  it('reaches below zero when the data does', () => {
    expect(axisTicks(-12, 30)).toEqual([-20, 0, 20, 40]);
  });
  it('still draws an axis when there is nothing to show', () => {
    expect(axisTicks(0, 0).length).toBeGreaterThan(1);
  });
});

describe('formatter', () => {
  it('tells very small values apart', () => {
    expect(formatter('number', false, 5e-7)(0.00015)).toBe('0.00015');
  });
  it('writes cents in full, and whole amounts without them', () => {
    expect(formatter('usd', false)(960.5)).toBe('$960.50');
    expect(formatter('usd', false)(960)).toBe('$960');
    expect(formatter('usd', true)(12500)).toBe('$12.5K');
  });
  it.each(['number', 'percent', 'usd'] as const)('keeps small %s steps apart', (format) => {
    const ticks = axisTicks(0, 0.02);
    const written = ticks.map(formatter(format, false, ticks[1]! - ticks[0]!));
    expect(new Set(written).size).toBe(ticks.length);
  });
});
