import { expect, it } from 'vitest';
import { calledIn } from '../src/threads';

it('calls Claude AI, also in older files, and tells a person from it when both have the name', () => {
  expect(calledIn({ kind: 'claude', name: 'Claude' }, 'Claude')).toBe('AI');
  expect(calledIn({ kind: 'claude', name: 'AI' }, 'Sam')).toBe('AI');
  expect(calledIn({ kind: 'person', name: 'AI' }, 'Sam')).toBe('A person');
  expect(calledIn({ kind: 'person', name: 'Ai' }, 'Sam')).toBe('Ai');
  expect(calledIn({ kind: 'person', name: 'Claude' }, 'Claude')).toBe('You');
  expect(calledIn({ kind: 'person', name: 'Claude' }, 'Sam')).toBe('A person');
  expect(calledIn({ kind: 'person', name: 'Claudette' }, 'Sam')).toBe('Claudette');
});
