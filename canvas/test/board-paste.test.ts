import { expect, it } from 'vitest';
import { linkedIn, linkIn, notesOf } from '../src/board/words';

it('makes a note of each cell and of each line of a list', () => {
  expect(notesOf('Name\tCost\nDesk\t120\n\t80')).toEqual([
    ['Name', 'Cost'],
    ['Desk', '120'],
    ['', '80'],
  ]);
  expect(notesOf('- Buy bread\n* Call Dana\n3. Send the plan')).toEqual([
    ['Buy bread', 'Call Dana'],
    ['Send the plan'],
  ]);
});

it('leaves words that are read together as one', () => {
  expect(notesOf(Array(1000).fill('One').join('\n'))).toHaveLength(32);
  expect(notesOf(Array(1001).fill('One').join('\n'))).toBe('many');
  expect(notesOf('One line')).toBeNull();
  expect(notesOf('A letter\n\nwith two parts')).toBeNull();
  expect(notesOf(`${'long '.repeat(40)}\nand short`)).toBeNull();
});

it('finds the first web address, without what follows it', () => {
  expect(linkIn('See https://shop.example/a?b=1).')?.href).toBe('https://shop.example/a?b=1');
  expect(linkIn('javascript:alert(1) and mail@shop.example')).toBeNull();
  expect(linkIn()).toBeNull();
});

it('finds an address again in the lines it breaks into', () => {
  const text = 'Read https://shop.example/a/long/one, please';
  expect(linkedIn(text, ['Read', 'https://shop.exam', 'ple/a/long/one,', 'please'])).toEqual([
    { line: 1, from: 0, to: 17 },
    { line: 2, from: 0, to: 14 },
  ]);
  expect(linkedIn('No address', ['No address'])).toEqual([]);
});
