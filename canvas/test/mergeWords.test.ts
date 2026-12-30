import { expect, test } from 'vitest';
import { holdsAll, mergeWords } from '../src/mergeWords';

test('what two people add to one text is all in it', () => {
  const both = (base: string, mine: string, theirs: string, opened = 'Hello') =>
    mergeWords(opened, base, mine, theirs);
  expect(both('Hello', 'Hello and me', 'Hello for you')).toEqual({
    text: 'Hello for you and me',
    over: false,
  });
  // Each goes on in the words as they see them.
  expect(both('Hello for you', 'Hello for you today', 'Hello for you and me').text).toBe(
    'Hello for you and me today',
  );
  expect(both('Hello and me', 'Hello and me, too', 'Hello for you and me today').text).toBe(
    'Hello for you and me today, too',
  );
  // In the middle of a word.
  expect(both('Hello for y', 'Hello for you', 'Hello for y and me').text).toBe(
    'Hello for you and me',
  );
  expect(both('Hello for y', 'Hello for y and me', 'Hello for you', 'Hello for y').text).toBe(
    'Hello for you and me',
  );
  expect(both('One two three', 'One three', 'One two three four', 'One two three').text).toBe(
    'One three four',
  );
});

test('where only one can be, it is what the person typed', () => {
  expect(mergeWords('Hello', 'Hello', 'Hello one', 'From Claude')).toEqual({
    text: 'Hello one',
    over: true,
  });
  expect(mergeWords('Hello', 'Hello one', 'Hello one two', 'From Claude')).toEqual({
    text: 'Hello one two',
    over: true,
  });
  expect(mergeWords('Hello', 'Bye', 'Bye now', 'From Claude').over).toBe(true);
  // Nothing more was typed since, and it is gone.
  expect(mergeWords('Hello', 'Hello', 'Hello one', 'Hello')).toEqual({
    text: 'Hello one',
    over: false,
  });
});

test('nothing changes when it is all there already', () => {
  const there = 'Hello for you and me';
  expect(mergeWords('Hello', 'Hello', 'Hello and me', there)).toEqual({ text: there, over: false });
  expect(mergeWords('Hello', 'Hello', 'Hello', there).text).toBe(there);
});

test('a long text is merged at once', () => {
  const long = Array.from({ length: 5000 }, (_, i) => `word${i}`).join(' ');
  const start = performance.now();
  const { text } = mergeWords(long, long, `First ${long}`, `${long} last`);
  expect(text).toBe(`First ${long} last`);
  expect(performance.now() - start).toBeLessThan(500);
});

test('what both typed can be in another order', () => {
  expect(holdsAll('Hello', 'Hello for you and me', 'Hello and me for you')).toBe(true);
  expect(holdsAll('Hello', 'Hello for you', 'Hello and me')).toBe(false);
  expect(holdsAll('Hello there', 'Hello', 'Hello there')).toBe(false);
});

test('words that two people put after one space stay apart', () => {
  expect(mergeWords('Hello', 'Hello ', 'Hello for you', 'Hello and me').text).toBe(
    'Hello and me for you',
  );
});
