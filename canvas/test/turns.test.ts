import { expect, it } from 'vitest';
import { turns } from '../src/turns';

it('only so many run at once, in order, and one that gives up makes no gap', () => {
  const take = turns(2);
  const ran: string[] = [];
  const [a, , c] = ['a', 'b', 'c', 'd', 'e'].map((name) => take(() => ran.push(name)));
  expect(ran).toEqual(['a', 'b']);
  c!();
  a!();
  a!();
  expect(ran).toEqual(['a', 'b', 'd']);
});
