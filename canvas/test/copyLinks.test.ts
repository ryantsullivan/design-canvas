import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { addLinks, copyLinks } from '../src/design';

it('gives copies the links of what they are copies of', () => {
  const doc = new Y.Doc();
  const flows = doc.getMap('flows');
  const put = (id: string, artboard: string, to: string, element?: string) =>
    flows.set(
      id,
      JSON.stringify({ id, from: { artboard, element }, to, trigger: 'click', own: 1 }),
    );
  put('a-to-b', 'a', 'b', 'go');
  put('b-to-c', 'b', 'c');
  put('c-to-a', 'c', 'a');
  copyLinks(doc, new Map(Object.entries({ a: 'a-2', b: 'b-2' })));
  const all = [...flows.values()].map((v) => JSON.parse(String(v)) as Record<string, unknown>);
  expect(all).toHaveLength(5);
  // Between the two they lead to the copy, and what this version does not know stays.
  expect(all).toContainEqual({
    id: 'a-2-to-b-2',
    from: { artboard: 'a-2', element: 'go' },
    to: 'b-2',
    trigger: 'click',
    own: 1,
  });
  expect(all.find((f) => f.id === 'b-2-to-c')).toMatchObject({
    from: { artboard: 'b-2' },
    to: 'c',
  });
});

it('gives nothing a second link for the same press', () => {
  const doc = new Y.Doc();
  const link = { from: { artboard: 'a', element: 'go' }, to: 'b', transition: 'instant' } as const;
  addLinks(doc, [{ ...link, trigger: 'click' }]);
  addLinks(doc, [
    { ...link, trigger: 'click' },
    { ...link, trigger: 'hover' },
  ]);
  expect(doc.getMap('flows').size).toBe(2);
});
