import { expect, test } from 'vitest';
import { wordsOf } from '../src/heldKeys';

test('letters, lines and what was taken back make the words', () => {
  expect(wordsOf(['d', 'e', 's', 'c', 'Backspace', 'k'])).toBe('desk');
  expect(wordsOf(['a', 'Enter', 'b'])).toBe('a\nb');
  expect(wordsOf(['Enter', 'Backspace', '👋', 'Backspace', 'a'])).toBe('a');
});

test('keys at the end of words go on from them', () => {
  expect(wordsOf(['Backspace', 'y'], 'Prices')).toBe('Pricey');
  expect(wordsOf(['Enter', 'b'], 'a')).toBe('a\nb');
});
