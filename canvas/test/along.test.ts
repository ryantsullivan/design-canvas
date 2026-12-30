import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { comingBack, differing, looksOf, putWith } from '../src/along';
import { putArtboard, removeArtboard, wholeOf, type Artboard, type Whole } from '../src/design';
import type { Flow } from '../src/flows';

const board = (id: string, more: Partial<Artboard> = {}): Artboard => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  ...more,
});
const whole = (id: string, more?: Partial<Artboard>): Whole => ({
  board: board(id, more),
  source: `<p data-dc-id="go">${id}</p>`,
});
const link = (from: string, to: string): Flow => ({
  id: `own-${from}-${to}`,
  from: { artboard: from, element: 'go' },
  to,
  trigger: 'click',
  transition: 'slide',
});

const then = {
  name: 'Then',
  kit: 'starter',
  artboards: [whole('first'), whole('home'), whole('empty', { of: 'home' }), whole('last')],
  flows: [link('first', 'home'), link('home', 'last')],
  notes: [],
  tweaks: { home: { size: 3 } },
};

/** The design as it was then, and how to read it. */
function design() {
  const doc = new Y.Doc();
  for (const w of then.artboards) putArtboard(doc, w.board.id, w);
  for (const f of then.flows) doc.getMap('flows').set(f.id, JSON.stringify(f));
  doc.getMap('tweaks').set('home/size', '3');
  const all = <T>(name: string) =>
    [...doc.getMap(name).values()].map((v) => JSON.parse(String(v)) as T);
  const now = () => ({
    kit: 'starter',
    artboards: all<Artboard>('artboards'),
    flows: all<Flow>('flows'),
    tweaks: new Map(
      [...doc.getMap('tweaks')].map(([k, v]) => [k.split('/')[0]!, { size: +String(v) }]),
    ),
  });
  const order = () => JSON.parse(String(doc.getMap('canvas').get('artboards'))) as string[];
  const coming = (id: string) => comingBack(then, id, now(), (one) => wholeOf(doc, one))!;
  const back = (id: string) => {
    const one = coming(id);
    putArtboard(doc, id, one.whole);
    putWith(doc, id, one.with);
  };
  return { doc, now, order, coming, back };
}

it('brings an artboard that was deleted back with its links, tweaks, states and place', () => {
  const { doc, now, order, coming, back } = design();
  const before = now();
  removeArtboard(doc, 'home');
  expect(now().flows).toEqual([]);
  expect(coming('home')).toMatchObject({ changes: true, stays: null });
  back('home');
  expect(order()).toEqual(['first', 'home', 'empty', 'last']);
  const sorted = (flows: Flow[]) => [...flows].sort((a, b) => (a.id < b.id ? -1 : 1));
  expect(sorted(now().flows)).toEqual(sorted(before.flows));
  expect(now().artboards.find((a) => a.id === 'empty')!.of).toBe('home');
  expect(now().tweaks).toEqual(before.tweaks);
  for (const id of ['first', 'home', 'empty', 'last']) expect(coming(id).changes).toBe(false);
});

it('says what stays away, and offers nothing where nothing would change', () => {
  const { doc, coming, back } = design();
  removeArtboard(doc, 'last');
  // Its only link leads to what is gone.
  expect(coming('home').changes).toBe(false);
  expect(coming('home').stays).toBe(
    'Its links to Last stay away, because that artboard is not on the canvas.',
  );
  removeArtboard(doc, 'home');
  expect(coming('first').changes).toBe(false);
  expect(coming('empty')).toMatchObject({ changes: false });
  expect(coming('empty').stays).toContain('It is no longer a state of Home');
  back('home');
  back('last');
  // The link to it comes with it.
  expect(coming('home').changes).toBe(false);
});

it('leaves out a link that has no place any more', () => {
  const { doc, now, back } = design();
  removeArtboard(doc, 'home');
  // The element that led to it went, and another one leads on now.
  putArtboard(doc, 'first', { ...whole('first'), source: '<p>first</p>' });
  back('home');
  expect(now().flows.map((f) => f.id)).toEqual(['own-home-last']);
  removeArtboard(doc, 'home');
  putArtboard(doc, 'first', whole('first'));
  doc.getMap('flows').set('new', JSON.stringify({ ...link('first', 'last'), id: 'new' }));
  back('home');
  expect(
    now()
      .flows.map((f) => f.id)
      .sort(),
  ).toEqual(['new', 'own-home-last']);
});

it('says in words what differs', () => {
  const looks = (w: Whole, flows: Flow[] = []) => looksOf(w, 'starter', {}, flows);
  const one = whole('home');
  expect(
    differing(looks(one), looks({ ...one, source: one.source.replace(' data-dc-id="go"', '') })),
  ).toBeNull();
  expect(differing(looks(one), looks(one, then.flows))).toBe('its links');
  // One drawn on the page says less than the engine writes.
  const { kind: _, ...drawn } = { kind: 'screen' as const, ...one.board };
  const board = { ...drawn, kind: 'screen' as const, fidelity: 'full' as const, mixes: [] };
  expect(differing(looks({ ...one, board: drawn }), looks({ ...one, board }))).toBeNull();
  const other = { board: { ...one.board, width: 500, x: 90, kind: 'state' as const }, source: '' };
  expect(differing(looks(one), looks(other))).toBe('its content, its size and its settings');
});
