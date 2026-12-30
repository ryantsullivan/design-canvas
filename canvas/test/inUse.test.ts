import { expect, it } from 'vitest';
import { saidOf } from '../src/Fields';
import { fillInUse } from '../src/inUse';
import { shareOf } from '../src/lettering';

const OVER = 'linear-gradient(90deg, rgb(11, 122, 62), rgb(9, 96, 49))';

it('names a gradient and a picture that fill something, over the color under them', () => {
  expect(fillInUse('rgb(255, 0, 0)', OVER, [])).toEqual({
    text: 'Gradient',
    swatch: OVER,
    from: 'rgb(11, 122, 62)',
  });
  expect(fillInUse('rgb(255, 0, 0)', 'url("a.png")', []).text).toBe('Picture');
});

it('shows a color that is worked out as the artboard draws it', () => {
  const mix = 'color-mix(in srgb, var(--color-accent) 60%, transparent)';
  const said = saidOf({ value: mix }, [], { text: 'x', swatch: 'rgba(11, 122, 62, 0.6)' });
  expect(said.swatch).toBe('rgba(11, 122, 62, 0.6)');
  expect(saidOf({ value: '#123456' }, [], { text: 'x', swatch: 'red' }).swatch).toBe('#123456');
});

it('says a line height as a share of the size of the words', () => {
  expect(shareOf('58.8px', '56px')).toBe(1.05);
  expect(shareOf('normal', '56px')).toBeNull();
  expect(saidOf({ value: 1.05 }, [], undefined, '').text).toBe('1.05');
});
