import { describe, expect, it } from 'vitest';
import { propsOf, snapped, tweaksOf, valueOf } from '../src/tweaks';

const gap = { type: 'slider', label: 'Gap', min: 4, max: 24, step: 4, value: 8, unit: 'px' };
const declared = [
  { name: 'gap', value: gap },
  { name: 'cardLook', value: { type: 'select', options: ['flat', 'raised'], value: 'flat' } },
  { name: 'accent', value: { type: 'color', label: 'Accent', value: 'var(--color-accent)' } },
  { name: 'dense', value: { type: 'toggle', label: 'Dense', value: false } },
];

describe('tweaksOf', () => {
  it('reads the four kinds, and makes a label from the name when there is none', () => {
    expect(tweaksOf(declared).map((t) => [t.type, t.label])).toEqual([
      ['slider', 'Gap'],
      ['select', 'Card look'],
      ['color', 'Accent'],
      ['toggle', 'Dense'],
    ]);
  });

  it('leaves out what is not a control', () => {
    const wrong = [
      null,
      { type: 'dial', value: 1 },
      { ...gap, min: 30 },
      { ...gap, step: 0 },
      { ...gap, value: '8' },
      { ...gap, value: 30 },
      { ...gap, value: 9 },
      { type: 'select', options: ['a', {}], value: 'a' },
      { type: 'select', options: ['a'], value: 'b' },
      { type: 'color', value: 3 },
      { type: 'toggle', value: 'yes' },
    ];
    expect(tweaksOf(wrong.map((value, i) => ({ name: `t${i}`, value })))).toEqual([]);
  });
});

describe('a slider', () => {
  it('stands only at its steps, with no noise in the number', () => {
    const slider = { min: 0, max: 1, step: 0.1 };
    expect(snapped(slider, 0.2 + 0.1)).toBe(0.3);
    expect(snapped(slider, 7)).toBe(1);
    expect(snapped({ min: 1, max: 12, step: 4 }, 12)).toBe(9);
    expect(snapped({ min: -0.5, max: 0.5, step: 0.25 }, -0.3)).toBe(-0.25);
  });

  it('gets a step that fits its range when it names none', () => {
    const stepOf = (min: number, max: number, value: number) => {
      const [t] = tweaksOf([{ name: 'a', value: { type: 'slider', min, max, value } }]);
      return t?.type === 'slider' ? t.step : null;
    };
    expect(stepOf(0, 24, 8)).toBe(1);
    expect(stepOf(0, 1, 0.5)).toBe(0.01);
    expect(stepOf(0, 1, 1)).toBe(0.01);
    expect(stepOf(-2, 2, 0.5)).toBe(0.01);
  });
});

it('has the name of a prop', () => {
  const value = { type: 'toggle', value: true };
  const named = ['', 'key', 'ref', 'children', 'card/gap', '2x', 'ok'];
  expect(tweaksOf(named.map((name) => ({ name, value }))).map((t) => t.name)).toEqual(['ok']);
});

describe('the props of an artboard', () => {
  it('are the defaults where nothing is chosen', () => {
    expect(propsOf(declared)).toEqual({
      gap: 8,
      cardLook: 'flat',
      accent: 'var(--color-accent)',
      dense: false,
    });
  });

  it('take what was chosen as far as the controls still offer it', () => {
    const chosen = { gap: 40, cardLook: 'glass', dense: true, gone: 1 };
    expect(propsOf(declared, chosen)).toEqual({
      gap: 24,
      cardLook: 'flat',
      accent: 'var(--color-accent)',
      dense: true,
    });
    expect(valueOf(tweaksOf(declared)[0]!, 'wide')).toBe(8);
  });
});
