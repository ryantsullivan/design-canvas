import { describe, expect, it } from 'vitest';
import { hexOfHsv, hsvOf } from '../src/hsv';
import { borderOf } from '../src/Outline';

describe('mixing a color', () => {
  it('comes back as it was', () => {
    for (const hex of ['#000000', '#ffffff', '#2456c7', '#ff0000', '#00ff7f', '#808080', '#c72490'])
      expect(hexOfHsv(hsvOf(hex))).toBe(hex);
  });
  it('knows its hue, strength and brightness', () => {
    expect(hsvOf('#00ff00')).toEqual({ h: 120, s: 1, v: 1 });
    expect(hsvOf('#ffffff')).toEqual({ h: 0, s: 0, v: 1 });
  });
});

describe('an outline as it is written', () => {
  it('has a width, a line and a color', () => {
    const it = (css: unknown) => borderOf(css);
    expect(it('2px dashed var(--color-border)')).toEqual({
      width: '2px',
      line: 'dashed',
      colour: 'var(--color-border)',
    });
    expect(it('1px solid rgb(0 0 0 / 0.5)')?.colour).toBe('rgb(0 0 0 / 0.5)');
    for (const other of ['none', 'solid', 0, null, 'var(--line)']) expect(it(other)).toBeNull();
  });
});
