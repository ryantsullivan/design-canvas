import { expect, it } from 'vitest';
import { whoTalked } from '../src/patterns/comments';

it('names who took part in a thread, each once', () => {
  expect(whoTalked(['You', 'You'])).toBe('You');
  expect(whoTalked(['You', 'Claude', 'You'])).toBe('You and Claude');
  expect(whoTalked(['Ada', 'Claude', 'You'])).toBe('Ada and 2 more');
});
