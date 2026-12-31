import { describe, expect, it } from 'vitest';
import { currencySign } from '../src/metrics';

describe('the sign of a currency', () => {
  it('is a sign, or letters with a space', () => {
    expect(['USD', 'EUR', 'GBP', 'JPY'].map((code) => currencySign(code))).toEqual([
      '$',
      '€',
      '£',
      '¥',
    ]);
    expect(currencySign('CHF')).toBe('CHF\u00a0');
    expect(currencySign('XQQ')).toBe('XQQ\u00a0');
    expect(currencySign('no code')).toBe('no code\u00a0');
  });
});
