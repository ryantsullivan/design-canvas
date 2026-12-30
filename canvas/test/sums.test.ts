import { expect, test } from 'vitest';
import { sumOf } from '../src/sums';

test('a number is itself, with a comma or a unit too', () => {
  expect(sumOf('24')).toBe(24);
  expect(sumOf(' -8 ')).toBe(-8);
  expect(sumOf('1,5')).toBe(1.5);
  expect(sumOf('.5')).toBe(0.5);
  expect(sumOf('0.125')).toBe(0.125);
  expect(sumOf('24px')).toBe(24);
  expect(sumOf('24 px')).toBe(24);
  expect(sumOf('80%', '%')).toBe(80);
});

test('a sum is worked out, in the usual order', () => {
  expect(sumOf('300+26')).toBe(326);
  expect(sumOf('300px - 2 * 16px')).toBe(268);
  expect(sumOf('(300 + 26) / 2')).toBe(163);
  expect(sumOf('8--4')).toBe(12);
  expect(sumOf('100/3')).toBe(33.33);
});

test('anything else is nothing', () => {
  for (const typed of ['', '50%', 'auto', '3+', '1/0', '(2', '2)', '1 2', '1e3', '1.2.3'])
    expect(sumOf(typed), typed).toBe(null);
});
