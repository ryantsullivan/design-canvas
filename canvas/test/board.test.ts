import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { meets, type Box, type Point } from '../src/geometry';
import {
  afterTwins,
  boxOf,
  inOrder,
  movedWith,
  newId,
  readItem,
  removal,
  reworded,
  sectionsOf,
  titleBox,
  titleLine,
  farTitles,
  goneAlong,
  settledIn,
  titled,
  raised,
  withContents,
  write,
  type Color,
  type Item,
  type Items,
  type ItemSide,
} from '../src/board/items';
import { isRtl, steppedSize } from '../src/board/letters';
import { Lines, spotOn } from '../src/board/lines';
import { accepting, readSuggestions, withSuggestions } from '../src/board/review';
import { halfway } from '../src/board/label';
import { routeOf } from '../src/board/route';
import { grownBy } from '../src/geometry';
import { DARK, LIGHT, shownOn } from '../src/board/colors';
import { dotsBeside } from '../src/board/dots';
import { barAt } from '../src/board/bar';
import { besideEdge, emptyAfter, hasNext, nextTo, roomFor } from '../src/board/next';
import { fitted, kept, reset, resizedBy, roomy, scaled, sizeOf, wrapped } from '../src/board/words';
import { simplified } from '../src/ink';
import { contrastRatio } from '@canvas/design/kit';
import { isOn, lies, room, touch } from '../src/board/shapes';

const note = (id: string, x: number, y: number, more: Partial<Item> = {}): Item => ({
  id,
  type: 'note',
  x,
  y,
  width: 200,
  height: 200,
  ...more,
});
const section = (id: string, x: number, y: number, width: number, height: number): Item => ({
  id,
  type: 'section',
  x,
  y,
  width,
  height,
});
const arrow = (from: Item['from'], to: Item['to'], more: Partial<Item> = {}): Item => ({
  id: 'l',
  type: 'arrow',
  from,
  to,
  ...more,
});
const board = (...items: Item[]) => new Map(items.map((i) => [i.id, i]));

describe('items', () => {
  it('belong to the smallest section around their middle', () => {
    const items = board(
      section('all', 0, 0, 2000, 2000),
      section('part', 100, 100, 500, 500),
      note('in', 150, 150),
      note('half', 450, 150),
      note('out', 900, 900),
      note('away', 5000, 0),
    );
    expect(Object.fromEntries(sectionsOf(items))).toEqual({
      part: 'all',
      in: 'part',
      half: 'part',
      out: 'all',
    });
    expect([...withContents(items, ['part'])].sort()).toEqual(['half', 'in', 'part']);
    expect(withContents(items, ['all']).size).toBe(5);
  });

  it('lie in layers', () => {
    const items = board(
      note('b', 0, 0),
      note('a', 0, 0),
      note('low', 0, 0, { z: -1 }),
      arrow({ item: 'a' }, { item: 'b' }),
      section('small', 0, 0, 10, 10),
      section('wide', 0, 0, 900, 900),
    );
    expect(inOrder(items).map((i) => i.id)).toEqual(['wide', 'small', 'l', 'low', 'a', 'b']);
  });

  it('take their arrows along when they go', () => {
    const items = board(note('a', 0, 0), note('b', 300, 0), arrow({ item: 'a' }, { item: 'b' }));
    expect(removal(items, ['a'])).toEqual(['a', 'l']);
    expect(removal(items, ['l'])).toEqual(['l']);
  });

  it('are written whole, and only when they changed', () => {
    const doc = new Y.Doc();
    write(doc, [note('a', 0.4, 10.6, { timeline: 'x' })]);
    expect(readItem(doc.getMap('items').get('a'))).toEqual(note('a', 0, 11, { timeline: 'x' }));
    let changes = 0;
    doc.on('update', () => changes++);
    write(doc, [note('a', 0, 11, { timeline: 'x' })]);
    expect(changes).toBe(0);
    write(doc, [], ['a']);
    expect(doc.getMap('items').size).toBe(0);
    expect(readItem('{')).toBeNull();
    expect(readItem('null')).toBeNull();
  });

  it('are the person’s once they write in them', () => {
    expect(reworded(note('a', 0, 0, { by: 'claude', text: 'A' }), 'B')).toEqual(
      note('a', 0, 0, { text: 'B' }),
    );
    expect('text' in reworded(note('a', 0, 0, { text: 'A' }), '')).toBe(false);
  });
});

describe('shapes', () => {
  const shape = (shape: Item['shape']): Item => ({ id: 's', type: 'shape', shape, x: 0, y: 0 });

  it('are pressed and touched on their outline', () => {
    expect(isOn(shape('diamond'), { x: 10, y: 10 })).toBe(false);
    expect(isOn(shape('diamond'), { x: 100, y: 50 })).toBe(true);
    expect(isOn(shape('rounded'), { x: 10, y: 10 })).toBe(true);
    expect(isOn(shape('ellipse'), { x: 3, y: 3 })).toBe(false);
    const at = (s: Item['shape']) => Math.round(touch(shape(s), 'left').x);
    expect([at('rectangle'), at('triangle'), at('parallelogram')]).toEqual([0, 50, 20]);
  });

  it('leave their words the room inside them', () => {
    expect(room(shape('rectangle'))).toEqual({ x: 16, y: 16, w: 168, h: 68 });
    expect(room(shape('diamond'))).toEqual({ x: 66, y: 41, w: 68, h: 18 });
  });
});

describe('lines', () => {
  const inWay = (items: Map<string, Item>) => (run: Box, but: (string | undefined)[]) =>
    [...items.values()]
      .filter((i) => i.type !== 'section' && i.type !== 'arrow' && !but.includes(i.id))
      .map(boxOf)
      .filter((b) => meets(b, run));
  const line = (items: Map<string, Item>, arrow: Item) => routeOf(arrow, items, inWay(items));
  const upright = (path: Point[]) =>
    path
      .slice(1)
      .every((p, i) => Math.abs(p.x - path[i]!.x) < 0.1 || Math.abs(p.y - path[i]!.y) < 0.1);
  const crosses = (path: Point[], b: Box) =>
    path.slice(1).some((p, i) => {
      const q = path[i]!;
      const run = {
        x: Math.min(p.x, q.x),
        y: Math.min(p.y, q.y),
        w: Math.abs(p.x - q.x) || 0.1,
        h: Math.abs(p.y - q.y) || 0.1,
      };
      return meets(run, b);
    });

  it('run straight between items side by side', () => {
    const items = board(note('a', 0, 0), note('b', 400, 0));
    expect(line(items, arrow({ item: 'a' }, { item: 'b' }))).toEqual([
      { x: 200, y: 100 },
      { x: 400, y: 100 },
    ]);
  });

  it('turn halfway to an item further down', () => {
    const items = board(note('a', 0, 0), note('b', 400, 300));
    const path = line(items, arrow({ item: 'a', side: 'right' }, { item: 'b', side: 'left' }))!;
    expect(path).toEqual([
      { x: 200, y: 100 },
      { x: 300, y: 100 },
      { x: 300, y: 400 },
      { x: 400, y: 400 },
    ]);
  });

  it('go around what is in their way, and around the items they link', () => {
    const items = board(note('a', 0, 0), note('b', 800, 0), note('mid', 400, 0));
    const path = line(items, arrow({ item: 'a' }, { item: 'b' }))!;
    expect(upright(path)).toBe(true);
    expect(crosses(path, boxOf(items.get('mid')!))).toBe(false);
    const back = line(items, arrow({ item: 'a', side: 'left' }, { item: 'b', side: 'right' }))!;
    expect(upright(back)).toBe(true);
    for (const id of ['a', 'mid', 'b']) expect(crosses(back, boxOf(items.get(id)!))).toBe(false);
    expect(back[0]).toEqual({ x: 0, y: 100 });
    expect(back.at(-1)).toEqual({ x: 1000, y: 100 });
  });

  it('leave a decision by a corner of their own', () => {
    const box = (id: string, x: number, more: Partial<Item> = {}): Item => ({
      id,
      type: 'shape',
      x,
      y: 0,
      width: 200,
      height: 100,
      ...more,
    });
    const items = new Map(
      [box('d', 0, { shape: 'diamond' }), box('no', 280), box('yes', 560)].map((i) => [i.id, i]),
    );
    const arrow: Item = { id: 'l', type: 'arrow', from: { item: 'd' }, to: { item: 'yes' } };
    const other = [
      { x: 200, y: 50 },
      { x: 280, y: 50 },
    ] as const;
    const path = routeOf(arrow, items, () => [boxOf(items.get('no')!)], undefined, [other])!;
    expect(path[0]!.x).toBe(100);
  });

  it('go back to a decision by a corner that no answer leaves by', () => {
    const step = (id: string, x: number, y: number, more: Partial<Item> = {}): Item => ({
      ...note(id, x, y),
      type: 'shape',
      width: 200,
      height: 100,
      ...more,
    });
    const items = board(
      step('safe', 280, 110, { shape: 'diamond', height: 160 }),
      step('change', 560, 0),
      step('build', 560, 140),
      { ...arrow({ item: 'safe' }, { item: 'build' }), id: 'yes', text: 'Yes' },
      { ...arrow({ item: 'safe' }, { item: 'change' }), id: 'no', text: 'No' },
      { ...arrow({ item: 'change' }, { item: 'safe' }), id: 'back' },
    );
    const lines = new Lines();
    lines.update(items);
    const [yes, no, back] = ['yes', 'no', 'back'].map((id) => lines.of(items.get(id)!).path!);
    expect(back!.at(-1)).not.toEqual(yes![0]);
    expect(back!.at(-1)).not.toEqual(no![0]);
    // Nor through what is written on them, also when that is written later.
    for (const line of [yes!, no!]) {
      const { x, y } = halfway(line);
      const near = (p: Point, i: number) =>
        i > 0 &&
        Math.min(p.x, back![i - 1]!.x) < x + 12 &&
        Math.max(p.x, back![i - 1]!.x) > x - 12 &&
        Math.min(p.y, back![i - 1]!.y) < y + 12 &&
        Math.max(p.y, back![i - 1]!.y) > y - 12;
      expect(back!.some(near)).toBe(false);
    }
    const bare = new Map([...items].map(([id, { text: _, ...i }]) => [id, i as Item]));
    const later = new Lines();
    later.update(bare);
    later.of(bare.get('back')!);
    later.update(items);
    expect(later.of(items.get('back')!).path).toEqual(back);
  });

  it('go straight between two that are nearly in line', () => {
    const step = (id: string, x: number, y: number, shape: Item['shape'] = 'rectangle'): Item => ({
      ...note(id, x, y),
      type: 'shape',
      width: 200,
      height: 100,
      shape,
    });
    const line = (from: Item, to: Item) =>
      routeOf(arrow({ item: from.id }, { item: to.id }), board(from, to), () => []);
    expect(line(step('a', 0, 0), step('b', 280, 4))).toEqual([
      { x: 200, y: 50 },
      { x: 280, y: 50 },
    ]);
    // A corner stays where it is.
    expect(line(step('a', 0, 0), step('b', 280, 4, 'diamond'))).toEqual([
      { x: 200, y: 54 },
      { x: 280, y: 54 },
    ]);
    expect(line(step('a', 0, 0), step('b', 280, 40))!.length).toBe(4);
    // Not over something that the bent one passes, nor to a place beside a thin one.
    const near = { x: 250, y: 0, w: 20, h: 51 };
    const [a, b] = [step('a', 0, 0), step('b', 280, 4)];
    const way = arrow({ item: 'a' }, { item: 'b' });
    const over = routeOf(way, board(a, b), (run) => (meets(run, near) ? [near] : []))!;
    expect(over.length).toBeGreaterThan(2);
    expect(line(a, { ...b, y: 50, height: 8 })!.at(-1)).toEqual({ x: 280, y: 54 });
  });

  it('keep off a line that is on the same item', () => {
    const items = board(
      note('a', 0, 0),
      note('b', 400, 300),
      note('c', 800, 300),
      { ...arrow({ item: 'b' }, { item: 'c' }), id: 'l1' },
      { ...arrow({ item: 'c' }, { item: 'a' }), id: 'l2' },
      { ...arrow({ item: 'b' }, { item: 'a' }), id: 'l3' },
    );
    const lines = new Lines();
    lines.update(items);
    const runs = ['l1', 'l2', 'l3'].map((id) => lines.of(items.get(id)!).path!);
    for (const [i, a] of runs.entries())
      for (const b of runs.slice(i + 1))
        for (let n = 1; n < a.length; n++)
          for (let m = 1; m < b.length; m++) {
            const [p, q, r, s] = [a[n - 1]!, a[n]!, b[m - 1]!, b[m]!];
            const along = (k: 'x' | 'y', o: 'x' | 'y') =>
              p[k] === q[k] &&
              r[k] === s[k] &&
              p[k] === r[k] &&
              Math.min(Math.max(p[o], q[o]), Math.max(r[o], s[o])) >
                Math.max(Math.min(p[o], q[o]), Math.min(r[o], s[o])) + 1;
            expect(along('x', 'y') || along('y', 'x')).toBe(false);
          }
  });

  it('go nowhere from a place to itself, and take a side they do not know as none', () => {
    const there = { x: 5, y: 5 };
    expect(routeOf(arrow(there, there), new Map(), () => [])).toBeNull();
    expect(routeOf({ ...arrow(there, there), route: 'straight' }, new Map(), () => [])).toBeNull();
    const items = board(note('a', 0, 0), note('b', 400, 0));
    const odd = { item: 'a', side: 'center' as ItemSide };
    for (const route of ['elbow', 'straight', 'curved'] as const)
      expect(routeOf({ ...arrow(odd, { item: 'b' }), route }, items, () => [])).toEqual(
        routeOf({ ...arrow({ item: 'a' }, { item: 'b' }), route }, items, () => []),
      );
  });

  it('lead from a note out to the section around it, and back in', () => {
    const items = board(
      note('s', 0, 0, { type: 'section', width: 900, height: 900 }),
      note('n', 50, 80),
    );
    expect(routeOf(arrow({ item: 'n' }, { item: 's' }), items, () => [])).toEqual([
      { x: 50, y: 180 },
      { x: 0, y: 180 },
    ]);
    expect(routeOf(arrow({ item: 's' }, { item: 'n' }), items, () => [])).toEqual([
      { x: 0, y: 180 },
      { x: 50, y: 180 },
    ]);
  });

  it('end on the edges of two items that are close together', () => {
    const items = board(note('a', 0, 0), note('b', 220, 0));
    const line = arrow({ item: 'a', side: 'right' }, { item: 'b' });
    expect(routeOf(line, items, () => [])).toEqual([
      { x: 200, y: 100 },
      { x: 220, y: 100 },
    ]);
  });

  const box = (id: string, x: number, y: number, shape: Item['shape'] = 'rectangle'): Item => ({
    ...note(id, x, y),
    type: 'shape',
    shape,
    width: 200,
    height: 100,
  });
  const link = (id: string, from: string, to: string, text?: string): Item => ({
    ...arrow({ item: from }, { item: to }),
    id,
    ...(text && { text }),
  });
  const found = (...items: Item[]) => {
    const all = board(...items);
    const lines = new Lines();
    lines.update(all);
    return (id: string) => lines.of(all.get(id)!).path!;
  };

  it('show on both sides of their words, which stand beside a line that is too short for that', () => {
    const near = [box('a', 0, 0), box('b', 280, 0), box('c', 600, 0)];
    const path = found(
      ...near,
      link('short', 'a', 'b', 'when it is dry enough'),
      link('ok', 'b', 'c', 'Yes'),
    );
    expect(spotOn(path('ok'))).toMatchObject({ x: 540, y: 50 });
    const { y, room } = spotOn(path('short'));
    // Between the two, in narrow lines over the arrow.
    expect(room).toBeLessThanOrEqual(80);
    expect(y).toBeLessThan(50 - 24);
    expect(found(link('l', 'a', 'b', 'Hi'), ...near)('l')).toEqual(path('short'));
  });

  it('have words that never lie on those of another', () => {
    const path = found(
      box('a', 0, 0),
      box('b', 0, 300),
      link('down', 'a', 'b', 'When the tide is low'),
      link('up', 'b', 'a', 'When the tide is high'),
    );
    const [one, two] = ['down', 'up'].map((id) => spotOn(path(id)));
    // Each is about 170 wide.
    expect(Math.abs(one!.x - two!.x) > 170 || Math.abs(one!.y - two!.y) >= 24).toBe(true);
  });

  it('take the way they keep while an end is dragged away from other children', () => {
    const items = [box('p', 0, 0), box('a', 400, -300), box('b', 400, 0), box('c', 400, 300)];
    const links = ['a', 'b', 'c'].map((id) => link(`to-${id}`, 'p', id));
    const all = board(...items, ...links);
    const lines = new Lines();
    lines.update(all);
    for (const { id } of links) lines.of(all.get(id)!);
    const dragged = { ...links[1]!, to: { x: -300, y: 50 } };
    const preview = lines.moving(dragged, new Map(), [dragged]);
    expect(preview).toEqual([
      { x: 0, y: 50 },
      { x: -300, y: 50 },
    ]);
    lines.update(new Map(all).set('to-b', dragged));
    expect(lines.of(dragged).path).toEqual(preview);
  });

  it('to several children leave the parent as one and look alike', () => {
    const items = [box('p', 0, 0), box('a', 400, -300), box('b', 400, 0), box('c', 400, 300)];
    const links = ['a', 'b', 'c'].map((id) => link(`to-${id}`, 'p', id));
    const path = found(...items, ...links);
    const [a, b, c] = [path('to-a'), path('to-b'), path('to-c')];
    const [start, turn] = [
      { x: 200, y: 50 },
      { x: 224, y: 50 },
    ];
    expect(a).toEqual([start, turn, { x: 224, y: -250 }, { x: 400, y: -250 }]);
    expect(b).toEqual([start, { x: 400, y: 50 }]);
    expect(c).toEqual([start, turn, { x: 224, y: 350 }, { x: 400, y: 350 }]);
    // The answers of a decision have a corner each.
    const asked = found({ ...items[0]!, shape: 'diamond' }, ...items.slice(1), ...links);
    expect(new Set(links.map(({ id }) => JSON.stringify(asked(id)[0]))).size).toBe(3);
  });

  it('keep apart from those between other items', () => {
    const path = found(
      box('a', 0, 0),
      box('b', 900, 0),
      box('wall', 450, 0),
      box('c', 200, 10),
      box('d', 700, 10),
      link('one', 'a', 'b'),
      link('two', 'c', 'd'),
    );
    const level = (p: Point[]) => p.slice(1).flatMap((q, i) => (q.y === p[i]!.y ? [q.y] : []));
    const [one, two] = [level(path('one')), level(path('two'))];
    expect(one.filter((y) => two.some((other) => Math.abs(y - other) < 6))).toEqual([]);
  });

  it('take no little step on a way with turns', () => {
    // Out of the bottom by 24, which is 4 lower than the middle of what it leads to.
    const items = [box('a', 0, 0, 'diamond'), box('b', 400, 70), box('c', 400, -130)];
    const path = found(...items, link('l', 'a', 'b'), link('m', 'a', 'c'))('l');
    for (const [i, q] of path.slice(1).entries())
      expect(Math.abs(q.x - path[i]!.x) + Math.abs(q.y - path[i]!.y)).toBeGreaterThan(8);
  });

  it('are found again only when something near them changes', () => {
    const items = board(note('a', 0, 0), note('b', 400, 0), arrow({ item: 'a' }, { item: 'b' }));
    const lines = new Lines();
    lines.update(items);
    const was = lines.of(items.get('l')!).path;
    const far = new Map(items).set('far', note('far', 5000, 0));
    lines.update(far);
    expect(lines.known('l')?.path).toBe(was);
    lines.update(new Map(far).set('mid', note('mid', 210, 0, { width: 100 })));
    expect(lines.known('l')).toBeUndefined();
    // Out of time, it is straight for now.
    expect(lines.of(items.get('l')!, -1)).toMatchObject({ rough: true });
  });

  it('still end somewhere when there is no way round', () => {
    const ring = [-1, 0, 1].flatMap((i) =>
      [-1, 0, 1].flatMap((j) => (i || j ? [note(`r${i}${j}`, i * 210, j * 210)] : [])),
    );
    const items = board(note('a', 0, 0), note('b', 1500, 0), ...ring);
    const path = line(items, arrow({ item: 'a' }, { item: 'b' }))!;
    expect(path.length).toBeGreaterThan(1);
  });

  it('go straight or curved when asked, and to a place', () => {
    const items = board(note('a', 0, 0), note('b', 400, 0));
    const straight = line(items, arrow({ item: 'a' }, { x: 500, y: 100 }, { route: 'straight' }))!;
    expect(straight).toEqual([
      { x: 200, y: 100 },
      { x: 500, y: 100 },
    ]);
    const curved = line(items, arrow({ item: 'a' }, { item: 'b' }, { route: 'curved' }))!;
    expect([curved[0], curved.at(-1)]).toEqual([
      { x: 200, y: 100 },
      { x: 400, y: 100 },
    ]);
    expect(line(items, arrow({ item: 'a' }, { item: 'gone' }))).toBeNull();
    expect(line(items, arrow({ item: 'a' }, { x: 300, y: 500 }))!.at(-1)).toEqual({
      x: 300,
      y: 500,
    });
  });

  it('have their label halfway', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 300 },
    ];
    expect(halfway(path)).toEqual({ x: 100, y: 100 });
  });

  it('are found fast enough for a large board', () => {
    const items = board(
      ...Array.from({ length: 400 }, (_, i) =>
        note(`n${i}`, (i % 20) * 260, Math.floor(i / 20) * 260),
      ),
    );
    const from = performance.now();
    for (let i = 0; i < 100; i++) line(items, arrow({ item: `n${i}` }, { item: `n${399 - i}` }));
    expect((performance.now() - from) / 100).toBeLessThan(20);
  });
});

it('an id is made of what an id may have, whatever the type', () => {
  expect(newId(new Map(), 'mindMap' as Item['type'])).toMatch(/^item-[a-z0-9]+$/);
  expect(newId(new Map(), 'note')).toMatch(/^note-[a-z0-9]+$/);
});

it('what has its middle on the edge of a section is in it, as for the engine', () => {
  const section = note('s', 0, 0, { type: 'section', width: 600, height: 400 });
  const items = board(section, note('n', 500, 100));
  expect(sectionsOf(items).get('n')).toBe('s');
});

it('a sticker goes with the note that it was put on, and with no other', () => {
  const star = (id: string, x: number, y: number) =>
    note(id, x, y, { type: 'sticker', width: 56, height: 56, z: 9 });
  const items = board(
    note('a', 0, 0),
    note('b', 150, 0, { z: 2 }),
    star('on', 60, 60),
    star('both', 160, 60),
    star('corner', -40, -40),
    star('edge', 0, 195),
    star('off', 500, 500),
  );
  expect([...movedWith(items, ['a'])].sort()).toEqual(['a', 'on']);
  expect([...movedWith(items, ['b'])].sort()).toEqual(['b', 'both']);
  items.set('corner', star('corner', -26, -26));
  expect(movedWith(items, ['a']).has('corner')).toBe(true);
});

it('notes that are made smaller together keep all of their words', () => {
  const text =
    'Ask the council about the river path, since the works there run until spring and the pavement is narrow';
  const items = [note('a', 0, 0, { text }), note('b', 220, 0, { text: 'Lamps' })];
  const at = { x: 0, y: 0 };
  const [long, short] = resizedBy(items, 0.65, at, at) as [Item, Item];
  expect([long.width, long.height]).toEqual([130, 130]);
  expect(sizeOf(long)).toBeLessThan(16);
  expect(long.fontSize).toBeUndefined();
  expect(fitted(long)).toEqual(long);
  expect(short.fontSize).toBeUndefined();
  // And larger again.
  const [back] = resizedBy([long], 1 / 0.65, at, at) as [Item];
  expect(back.width).toBe(200);
  expect(fitted(back)).toEqual(back);
});

it('no item gets taller than a board allows', () => {
  expect(fitted(note('n', 0, 0, { text: 'word '.repeat(20_000) })).height).toBe(20_000);
});

it('an item squeezed flat or narrow gets just the room its words need', () => {
  const text = 'word '.repeat(12).trim();
  const tall = fitted(note('n', 0, 0, { text })).height ?? 200;
  expect(fitted(note('n', 0, 0, { text, height: 8 })).height).toBeLessThanOrEqual(tall);
  const diamond = { type: 'shape', shape: 'diamond', text } as const;
  const usual = fitted(note('n', 0, 0, { ...diamond, height: 100 })).height;
  expect(fitted(note('n', 0, 0, { ...diamond, height: 8 })).height).toBe(usual);
  expect(fitted(note('n', 0, 0, { text, width: 10 })).width).toBe(80);
});

it('a diamond that is written in gets no higher than it is wide', () => {
  const diamond = { type: 'shape', shape: 'diamond', width: 200, height: 100 } as const;
  let item: Item = note('d', 100, 0, { ...diamond, text: '' });
  const text = 'Is the van large enough for all nine wheels and the slate boards?';
  // Letter by letter, as it is typed.
  for (let n = 1; n <= text.length; n++) item = fitted({ ...item, text: text.slice(0, n) });
  const { x, w, h } = boxOf(item);
  expect(h).toBeGreaterThan(200);
  expect(h).toBeLessThanOrEqual(w);
  expect(w).toBeLessThan(400);
  expect(x + w / 2).toBe(200);
  // A rectangle has room enough in its height.
  expect(fitted({ ...note('r', 0, 0, { ...diamond, text }), shape: 'rectangle' }).width).toBe(200);
});

it('a diamond stays in line while it gets wider for a long word too', () => {
  const text = `Internationalization ${'of the van and the slate boards '.repeat(6)}`;
  const { x, w } = boxOf(
    fitted(note('d', 100, 0, { type: 'shape', shape: 'diamond', width: 200, height: 100, text })),
  );
  expect(w).toBeGreaterThan(300);
  expect(Math.abs(x + w / 2 - 200)).toBeLessThanOrEqual(1);
});

it('a diamond that is written in stays in its section, which grows, and the next is as usual', () => {
  const text = 'Is the van large enough for all nine wheels and the slate boards?';
  const section = note('s', 0, 0, { type: 'section', width: 600, height: 300 });
  const before = note('d', 20, 100, { type: 'shape', shape: 'diamond', width: 200, height: 100 });
  const items = new Map([section, before].map((i) => [i.id, i]));
  const after = besideEdge(items, before, fitted({ ...before, text }));
  expect(boxOf(after).w).toBeGreaterThan(240);
  expect(boxOf(after).x).toBe(0);
  const grown = roomFor(items, before, after).find((i) => i.id === 's')!;
  expect(boxOf(grown).h).toBeGreaterThan(boxOf(after).y + boxOf(after).h);
  // One letter more, from where it touches the side.
  for (const i of [after, grown]) items.set(i.id, i);
  const more = fitted({ ...after, text: `${text} And the ${'kiln '.repeat(20)}` });
  expect(roomFor(items, after, besideEdge(items, after, more))).not.toEqual([]);
  const next = nextTo(items, after as Item & { type: 'shape' });
  expect(next.box).toMatchObject({ w: 200, h: 100 });
});

it('a shape that is written in grows around its middle, but not over the title of its section', () => {
  const step = note('d', 20, 100, { type: 'shape', width: 200, height: 100 });
  const higher = { ...step, height: 130 };
  expect(besideEdge(new Map([['d', step]]), step, higher).y).toBe(85);
  // What is above it stays clear, and the next one is in line with its middle.
  const top = note('t', 20, -45, { type: 'shape', width: 200, height: 100 });
  const near = new Map([top, step].map((i) => [i.id, i]));
  expect(besideEdge(near, step, higher).y).toBe(95);
  const text = 'word '.repeat(24).trim();
  const grown = besideEdge(new Map([['d', step]]), step, fitted({ ...step, text }));
  expect(boxOf(grown).h).toBeGreaterThan(100);
  const { box } = nextTo(new Map([['d', grown]]), grown as Item & { type: 'shape' });
  expect(Math.abs(box.y - 100)).toBeLessThanOrEqual(1);
  const section = note('s', 0, 30, { type: 'section', width: 600, height: 300 });
  const items = new Map([section, step].map((i) => [i.id, i]));
  expect(besideEdge(items, step, higher).y).toBe(90);
  const words = note('n', 20, 100, { height: 100 });
  expect(besideEdge(new Map([['n', words]]), words, { ...words, height: 130 }).y).toBe(100);
});

it('what is under a note that gets lower moves down, with what is on it, and so does what is under that', () => {
  const lower = (y: number, more: Partial<Item> = {}) => note(`n${y}`, 0, y, more);
  const all = [lower(0), lower(220), lower(440), note('beside', 220, 220)];
  const star = note('star', 150, 230, { type: 'sticker', width: 40, height: 40 });
  const items = new Map([...all, star].map((i) => [i.id, i]));
  const down = (by: number) =>
    Object.fromEntries(
      roomFor(items, all[0]!, { ...all[0]!, height: 200 + by }).map((i) => [i.id, i.y]),
    );
  expect(down(10)).toEqual({});
  expect(down(100)).toEqual({ n220: 320, star: 330, n440: 540 });
  // A section goes down with all that is in it.
  const inner = [
    note('s', -40, 440, { type: 'section', width: 300, height: 300 }),
    note('in', 0, 500, { height: 100 }),
  ];
  items.delete('n440');
  for (const i of inner) items.set(i.id, i);
  expect(down(100)).toEqual({ n220: 320, star: 330, s: 540, in: 600 });
  // Nothing goes over one that is locked.
  items.set('in', { ...inner[1]!, locked: true });
  expect(down(100)).toEqual({});
  // And nothing leaves a section that cannot get higher.
  const home = note('home', -40, -60, { type: 'section', width: 600, height: 500, locked: true });
  const held = new Map([all[0]!, all[1]!, home].map((i) => [i.id, i]));
  const longer = { ...all[0]!, height: 300 };
  expect(roomFor(held, all[0]!, longer)).toEqual([]);
  held.set('home', { ...home, locked: false });
  expect(roomFor(held, all[0]!, longer).map((i) => i.id)).toEqual(['n220', 'home']);
});

it('the next one after a note that got high for its words is as high as usual', () => {
  const words = 'Is the van large enough for all nine wheels and the slate boards? '.repeat(4);
  const tall = note('n', 0, 0, { text: words, height: 340 });
  expect(sizeOf(tall)).toBeLessThanOrEqual(16);
  const { box } = nextTo(new Map([['n', tall]]), tall as Item & { type: 'note' });
  expect(box).toMatchObject({ w: 200, h: 200 });
});

it('many words that are pasted make a larger note, to be read as they are', () => {
  const made = roomy(note('n', 0, 0, { text: 'Mind the tram lines on Hill Street. '.repeat(20) }));
  expect(sizeOf(made)).toBe(16);
  expect(made.width).toBeGreaterThan(300);
  expect(made.height).toBeLessThanOrEqual(made.width!);
  expect(roomy(note('n', 0, 0, { text: 'Band' }))).toEqual(note('n', 0, 0, { text: 'Band' }));
});

it('the mark on what somebody worked on goes along with it', () => {
  const all = [note('s', 0, 0, { type: 'section', width: 600, height: 400 }), note('n', 40, 60)];
  const map = (items: Item[]) => new Map(items.map((i) => [i.id, i]));
  const moved = all.map((i) => ({ ...i, x: (i.x ?? 0) + 50, y: (i.y ?? 0) - 10 }));
  const box = { x: 0, y: 0, w: 600, h: 400 };
  expect(goneAlong(map(all), map(moved), box)).toEqual({ ...box, x: 50, y: -10 });
  expect(goneAlong(map(all), map(all), box)).toBeNull();
  // One that got wider to the left did not go anywhere.
  const wider = moved.map((i) => ({ ...i, width: boxOf(i).w + 50 }));
  expect(goneAlong(map(all), map(wider), box)).toBeNull();
  expect(goneAlong(map(all), map([all[0]!, moved[1]!]), box)).toBeNull();
});

it('a side that is not dragged stays where it is, up to the most a board allows', () => {
  const section = note('s', 0, 0, { type: 'section' });
  const to = { x: -24_000, y: 0, w: 25_000, h: 400 };
  expect(kept(section, to, { left: true })).toEqual({ x: -19_000, y: 0, w: 20_000, h: 400 });
  const narrow = { x: 190, y: 0, w: 10, h: 200 };
  expect(kept(note('n', 0, 0), narrow, { left: true })).toMatchObject({ x: 120, w: 80 });
});

describe('words and colours', () => {
  const measure = (text: string) => text.length * 10;

  it('break between words, and inside one that is too long', () => {
    expect(wrapped('one two three', 80, measure)).toEqual(['one two', 'three']);
    expect(wrapped('a\n\nb', 80, measure)).toEqual(['a', '', 'b']);
    expect(wrapped('abcdefghij k', 40, measure)).toEqual(['abcd', 'efgh', 'ij k']);
    expect(wrapped('', 80, measure)).toEqual(['']);
    // Inside a word at its hyphens, and a minus stays with its number.
    expect(wrapped('one fibre-based', 100, measure)).toEqual(['one fibre-', 'based']);
    expect(wrapped('to-morrow -5', 100, measure)).toEqual(['to-morrow', '-5']);
    expect(wrapped('a 9–5 day', 40, measure)).toEqual(['a 9–', '5', 'day']);
  });

  it('can be read in light and in dark', () => {
    for (const [shades, paper] of [
      [LIGHT, '#f1efea'],
      [DARK, '#191918'],
    ] as const) {
      const all = Object.values(shades);
      for (const { fill, ink } of all) expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4.5);
      // Text on its own is of the shade for the board, or of the light one in a section.
      for (const { words } of all) expect(contrastRatio(words, paper)).toBeGreaterThanOrEqual(4.5);
      for (const { edge } of all) expect(contrastRatio(edge, paper)).toBeGreaterThanOrEqual(2);
    }
    const light = Object.values(LIGHT);
    for (const { wash } of light) {
      expect(contrastRatio(light[0]!.ink, wash)).toBeGreaterThanOrEqual(4.5);
      for (const { words } of light) expect(contrastRatio(words, wash)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('stay in proportion when a level line is made longer', () => {
    const line = { x: 0, y: 0, w: 300, h: 1 };
    const corner = { right: true, bottom: true };
    expect(grownBy(line, { x: 0, y: 10 }, corner)).toEqual(line);
    expect(grownBy(line, { x: 300, y: 0 }, corner)).toMatchObject({ w: 600, h: 2 });
    expect(grownBy(line, { x: 30, y: 0 }, { left: true, top: true })).toMatchObject({
      x: 30,
      w: 270,
    });
  });

  it('come with drawn lines of few points', () => {
    const line = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i < 25 ? 0 : i - 24 }));
    const few = simplified(line, 1);
    expect(few.length).toBeLessThan(5);
    expect([few[0], few.at(-1)]).toEqual([line[0], line.at(-1)]);
  });
});

it('something lies on an item, beside it, or partly on it', () => {
  const diamond = { ...note('d', 0, 0), type: 'shape' as const, shape: 'diamond' as const };
  const on = (item: Item, x: number, y: number, w = 40, h = 20) =>
    lies({ x, y, w, h }, [[item, boxOf(item)]]);
  expect(on(note('n', 0, 0), 20, 20)).toBe('on');
  expect(on(note('n', 0, 0), 180, 20)).toBe('across');
  expect(on(note('n', 0, 0), -20, -20, 240, 240)).toBe('across');
  expect(on(note('n', 0, 0), 300, 0)).toBe('off');
  expect(on(diamond, 80, 90)).toBe('on');
  expect(on(diamond, 158, 178)).toBe('off');
});

describe('the bar over a selection', () => {
  const room = { w: 1000, h: 800 };
  const bar = { w: 300, h: 40 };
  it('is above it, or below where that has no room', () => {
    expect(barAt(bar, { x: 400, y: 300, w: 200, h: 200 }, [], room)).toEqual({
      left: 350,
      top: 228,
    });
    expect(barAt(bar, { x: 400, y: 20, w: 200, h: 200 }, [], room).top).toBe(252);
  });
  it('goes past what it would cover, to the nearer side', () => {
    // An arrow between two notes.
    const notes = [
      { x: 300, y: 200, w: 190, h: 200 },
      { x: 510, y: 200, w: 190, h: 200 },
    ];
    expect(barAt(bar, { x: 490, y: 300, w: 20, h: 0 }, notes, room).top).toBe(152);
    expect(barAt(bar, { x: 490, y: 320, w: 20, h: 0 }, notes, room).top).toBe(408);
  });
  it('stays near where it would cover something everywhere', () => {
    const all = [{ x: 0, y: 0, w: 1000, h: 800 }];
    expect(barAt(bar, { x: 400, y: 300, w: 200, h: 200 }, all, room).top).toBe(228);
  });
  it('stays over the tools for something that only just shows', () => {
    expect(barAt(bar, { x: 400, y: 780, w: 200, h: 200 }, [], room).top).toBe(688);
  });
  it('goes beside it, and covers what is not selected before what is', () => {
    // Low in the window, under a row of notes that ends beside it.
    const at = { x: 330, y: 610, w: 100, h: 100 };
    const row = [0, 120, 240, 360, 480, 600, 720].map((x) => ({ x, y: 380, w: 100, h: 180 }));
    const here = (others: Box[], within = room) => {
      const { left, top } = barAt(bar, at, others, within);
      return { x: left, y: top, ...bar };
    };
    const free = here([...row, { x: 0, y: 200, w: 1000, h: 170 }]);
    expect([at, ...row].filter((b) => meets(b, free))).toEqual([]);
    expect(meets(at, here([{ x: 0, y: 0, w: 1000, h: 800 }]))).toBe(false);
    // Also in a window that has room for it nowhere else.
    const narrow = { w: 460, h: 800 };
    expect(meets(at, here([{ x: 0, y: 0, w: 460, h: 608 }], narrow))).toBe(false);
  });
  it('is found fast enough to follow a crowded board as it moves', () => {
    const wide = { w: 1440, h: 820 };
    const all = Array.from({ length: 2100 }, (_, n) => ({
      x: (n % 60) * 24,
      y: Math.floor(n / 60) * 24,
      w: 20,
      h: 20,
    }));
    // The fastest of them, since a busy computer makes any one of them wait.
    const fastest = (look: (n: number) => void) =>
      Math.min(
        ...Array.from({ length: 20 }, (_, n) => {
          const start = performance.now();
          look(n);
          return performance.now() - start;
        }),
      );
    // One frame. It takes a quarter of that here.
    const frame = 16;
    expect(
      fastest((n) => barAt(bar, { x: 700, y: 400 + n, w: 20, h: 20 }, all, wide)),
    ).toBeLessThan(frame);
    expect(fastest(() => barAt(bar, { x: 0, y: 0, w: 1440, h: 820 }, [], wide, all))).toBeLessThan(
      frame,
    );
  });
  it('covers no title or shape of all that is selected, where something is free', () => {
    const at = { x: 50, y: 20, w: 900, h: 700 };
    const own = [
      { x: 80, y: 30, w: 120, h: 28 },
      { x: 100, y: 80, w: 800, h: 200 },
      { x: 100, y: 400, w: 800, h: 300 },
    ];
    const { left, top } = barAt(bar, at, [], room, own);
    expect(own.filter((b) => meets(b, { x: left, y: top, ...bar }))).toEqual([]);
  });
});

describe('the colors to choose from', () => {
  const arrow: Item = { id: 'l', type: 'arrow', from: { x: 0, y: 0 }, to: { x: 9, y: 9 } };
  const words = note('t', 20, 20, { type: 'text', width: 60, height: 20 });
  it('are those a line is drawn in', () => {
    const light = shownOn([arrow], [arrow], false);
    expect(light('red')).toEqual({ name: 'Red', look: LIGHT.red.edge });
    expect(light('white')).toEqual({ name: 'Automatic', look: '#1f1e1c', says: 'Black' });
    expect(shownOn([arrow], [arrow], true)('white').says).toBe('Gray');
  });
  it('are the fills of a note, also with a line beside it', () => {
    const red = { name: 'Red', look: LIGHT.red.fill };
    // A color from elsewhere is drawn as white.
    expect(shownOn([note('n', 0, 0)], [], true)('magenta' as Color).look).toBe('#ffffff');
    expect(shownOn([note('n', 0, 0)], [], true)('red')).toEqual(red);
    expect(shownOn([note('n', 0, 0), arrow], [], false)('red')).toEqual(red);
    expect(shownOn([note('n', 0, 0)], [], true)('white').name).toBe('White');
  });
  it('are for words what is behind them asks for', () => {
    expect(shownOn([words], [words], true)('white').says).toBe('White');
    expect(shownOn([words], [note('n', 0, 0), words], true)('white').says).toBe('Black');
    expect(shownOn([words], [words], true)('red').look).toBe(DARK.red.words);
  });
});

it('the dots beside an item are clear of arrows and of other items', () => {
  const [a, b] = [note('a', 0, 0), note('b', 300, 0)];
  const l: Item = { id: 'l', type: 'arrow', from: { item: 'a' }, to: { item: 'b' } };
  const view = { x: 0, y: 0, zoom: 1 };
  const line = {
    arrow: l,
    path: [
      { x: 200, y: 100 },
      { x: 300, y: 100 },
    ],
    area: { x: 150, y: 50, w: 200, h: 100 },
    rough: false,
  };
  // Not drawn yet, since the item has only just moved.
  const lines = { known: () => undefined, of: () => line };
  const at = (items: Item[]) =>
    Object.fromEntries(
      dotsBeside(a, items, lines, view, { w: 900, h: 900 }).map((d) => [d.side, d.at]),
    );
  expect(at([a, b])).toMatchObject({ right: { x: 220, y: 100 }, bottom: { x: 100, y: 220 } });
  expect(at([a, b, l])).toMatchObject({ right: { x: 220, y: 124 }, bottom: { x: 100, y: 220 } });
  expect(at([a, note('c', 205, 0)]).right).toBeUndefined();
  // On a small one it stays, though on the arrow.
  const small = { x: 160, y: 80, zoom: 0.2 };
  const dots = dotsBeside(a, [a, b, l], lines, small, { w: 900, h: 900 });
  expect(dots.map((d) => d.side)).toContain('right');
});

describe('the next note', () => {
  const next = (items: Item[], id = 'n') => {
    const all = new Map(items.map((item) => [item.id, item]));
    const item = all.get(id)!;
    if (!hasNext(item)) throw new Error('nothing comes after that');
    return nextTo(all, item);
  };
  const section = (more: object) => note('s', 0, 0, { type: 'section', text: 'Ideas', ...more });

  it('leaves what is locked as it is', () => {
    const full = section({ width: 280, height: 280 });
    const inside = note('n', 40, 40);
    const under = note('u', 0, 300, { locked: true });
    expect(next([full, inside]).along.map((i) => i.id)).toEqual(['s']);
    expect(next([full, inside, under]).along).toEqual([]);
    expect(next([{ ...full, locked: true }, inside]).along).toEqual([]);
    expect(next([full, inside, { ...under, locked: false }]).along.length).toBe(2);
    const items = [note('n', 0, 0), note('m', 220, 0, { locked: true })];
    expect(emptyAfter(new Map(items.map((i) => [i.id, i])), items[0]!)).toBeUndefined();
  });

  it('goes below a shape that ends its row, so that the arrow does not run back', () => {
    const shape = (id: string, x: number) =>
      note(id, x, 80, { type: 'shape', width: 200, height: 100 });
    const items = [section({ width: 800, height: 280 }), shape('m', 40), shape('n', 560)];
    expect(next(items).box).toMatchObject({ x: 560, y: 260 });
    // A note begins the next row.
    const notes = [section({ width: 280, height: 280 }), note('n', 40, 40)];
    expect(next(notes).box.x).toBe(40);
  });

  it('goes beside the last one, past what is there', () => {
    expect(next([note('n', 0, 0)]).box).toEqual({ x: 220, y: 0, w: 200, h: 200 });
    expect(next([note('n', 0, 0), note('m', 230, 50)]).box).toMatchObject({ x: 450, y: 0 });
    // Not into a section that the last one is not in.
    const other = note('s', 220, -100, { type: 'section', width: 600, height: 500 });
    expect(next([note('n', 0, 0), other]).box).toMatchObject({ x: 840, y: 0 });
  });

  it('goes on top of what it is dropped on, and under what lies on it', () => {
    const of = (id: string, x: number, w: number, z: number): Item => ({
      id,
      type: 'note',
      x,
      y: 0,
      width: w,
      height: w,
      z,
    });
    const [note, shape, small] = [of('a', 900, 100, 0), of('b', 0, 400, 3), of('c', 20, 50, 4)];
    const order = [note, shape, small];
    expect([...raised([{ ...note, x: 200 }], order)]).toEqual([['a', 4]]);
    expect([...raised([note], order)]).toEqual([]);
    // Two at once keep their order, and something large does not hide what is small.
    const two = [note, { ...note, id: 'aa', x: 950, z: 1 }];
    expect([
      ...raised(
        [
          { ...note, x: 200 },
          { ...two[1]!, x: 250 },
        ],
        [...two, shape],
      ),
    ]).toEqual([
      ['a', 4],
      ['aa', 5],
    ]);
    const large = { ...note, x: 700, width: 300, height: 300 };
    expect([...raised([{ ...large, x: 0 }], [large, small])]).toEqual([]);
    // What is small goes up with it when it lies on something larger too.
    expect([...raised([{ ...large, x: 0 }], [large, shape, small])]).toEqual([
      ['a', 4],
      ['c', 5],
    ]);
    // One just as large is covered, and what hung over the edge before stays in sight.
    const same = { ...note, id: 'd', x: 0, z: 2 };
    expect([...raised([{ ...note, x: 0 }], [note, same])]).toEqual([['a', 3]]);
    const edge = { ...small, x: 980 };
    expect([...raised([{ ...large, x: 690 }], [large, edge])]).toEqual([]);
  });

  it('begins above what it is drawn around, whatever it is drawn in', () => {
    const drawn = { x: 100, y: 900, w: 300, h: 200 };
    const around: Item = { id: 's', type: 'section', x: 0, y: 0, width: 1200, height: 2000 };
    const note: Item = { id: 'n', type: 'note', x: 120, y: 920, width: 160, height: 100 };
    expect(titled(drawn, [around])).toEqual(drawn);
    expect(titled(drawn, [around, note])).toEqual({ ...drawn, y: 860, h: 240 });
  });

  it('is put wholly inside a section, clear of its title', () => {
    const all = [
      section({ width: 700, height: 500 }),
      section({ id: 't', width: 220, height: 220 }),
    ];
    const settled = (x: number, y: number) =>
      settledIn(all, { x: x + 100, y: y + 100 }, { x, y, w: 200, h: 200 })?.[1];
    expect(settled(-90, -90)).toMatchObject({ x: 20, y: 60 });
    expect(settled(590, 390)).toMatchObject({ x: 480, y: 280 });
    expect(settled(300, 100)).toMatchObject({ x: 300, y: 100 });
    expect(settled(900, 0)).toBeUndefined();
  });

  it('goes on inside the section from one that lies across its edge', () => {
    const wide = section({ width: 700, height: 500 });
    expect(next([wide, note('n', -40, 80)]).box).toMatchObject({ x: 240, y: 80 });
  });

  it('goes past a section that it lies across and has no room in', () => {
    const small = section({ width: 230, height: 500 });
    expect(next([small, note('n', -40, 80)]).box).toMatchObject({ x: 250, y: 80 });
  });

  it('fills the rows of a section, which grows for one more', () => {
    const small = section({ width: 480, height: 540 });
    const [a, b] = [note('n', 20, 80), note('b', 240, 80)];
    expect(next([small, a]).box).toMatchObject({ x: 240, y: 80 });
    expect(next([small, a, b], 'b')).toEqual({
      box: { x: 20, y: 300, w: 200, h: 200 },
      along: [],
    });
    const [c, d] = [note('c', 20, 300), note('d', 240, 300)];
    const more = next([small, a, b, c, d], 'd');
    expect(more.box).toMatchObject({ x: 20, y: 520 });
    expect(more.along).toMatchObject([{ id: 's', height: 740 }]);
    // What is under the section moves down as far as that grows, with what it holds.
    const under = section({ id: 'u', y: 600, width: 480, height: 300 });
    const loose = { ...arrow({ item: 'c' }, { x: 900, y: 700 }), id: 'l' };
    const rest = [under, note('e', 20, 680), note('r', 900, 100), loose];
    const made = next([small, a, b, c, d, ...rest], 'd');
    expect(made.box).toEqual(more.box);
    expect(made.along).toMatchObject([
      { id: 's', height: 740 },
      { id: 'u', y: 800, height: 300 },
      { id: 'e', y: 880 },
      { id: 'l', from: { item: 'c' }, to: { x: 900, y: 900 } },
    ]);
    // What has enough room stays.
    expect(next([small, a, b, c, d, note('e', 100, 800)], 'd').along).toHaveLength(1);
  });

  it('covers nothing in a full section, and stays in the one around it', () => {
    // The last one is close to the bottom, with room beside it.
    const wide = section({ width: 720, height: 480 });
    expect(next([wide, note('n', 20, 270)]).box).toMatchObject({ x: 240, y: 270 });
    // Something small is where the next row would be.
    const low = section({ width: 480, height: 500 });
    const row = [note('n', 20, 80), note('b', 240, 80)];
    const small = note('c', 20, 390, { width: 80, height: 80 });
    expect(next([low, ...row, small], 'b').box).toMatchObject({ x: 240, y: 300 });
    const smaller = note('d', 300, 390, { width: 80, height: 80 });
    expect(next([low, ...row, small, smaller], 'b').box).toMatchObject({ x: 20, y: 520 });
    // The section around grows with it, and what is under that moves too.
    const outer = note('o', -20, -60, { type: 'section', width: 520, height: 580 });
    const full = [
      ...row,
      note('e', 20, 300, { height: 180 }),
      note('f', 240, 300, { height: 180 }),
    ];
    const under = [note('u', 0, 540), note('v', 0, 760)];
    const { box, along } = next([outer, low, ...full, ...under], 'f');
    expect(box).toMatchObject({ x: 20, y: 500, h: 180 });
    expect(along).toMatchObject([
      { id: 's', height: 700 },
      { id: 'o', height: 780 },
      { id: 'u', y: 740 },
      { id: 'v', y: 960 },
    ]);
    // A narrow section with its only note near the edge.
    expect(next([section({ width: 210, height: 400 }), note('n', 5, 80)]).box).toMatchObject({
      x: 5,
      y: 300,
    });
  });

  it('gets clear of what lies across the edge, and keeps stickers and arrows with their items', () => {
    const row = [note('n', 20, 80), note('b', 240, 80)];
    // There is room, but for the one across the edge, so that moves and the section stays as high.
    const low = section({ width: 480, height: 540 });
    const made = next([low, ...row, note('x', 20, 490, { width: 440 })], 'b');
    expect(made.box).toMatchObject({ x: 20, y: 300 });
    expect(made.along).toMatchObject([
      { id: 's', height: 540 },
      { id: 'x', y: 560 },
    ]);
    const tight = section({ width: 480, height: 480 });
    const sticker = (id: string, x: number, y: number): Item => ({ id, type: 'sticker', x, y });
    const more = [
      note('x', 20, 440),
      sticker('on', 200, 420),
      note('tall', 900, 400, { height: 300 }),
      sticker('off', 950, 600),
    ];
    const { along } = next([tight, ...row, ...more], 'b');
    expect(along).toMatchObject([
      { id: 's', height: 520 },
      { id: 'x', y: 540 },
      { id: 'on', y: 520 },
    ]);
    // An arrow from under the inner section to under the outer one.
    const outer = note('o', -20, -60, { type: 'section', width: 900, height: 760 });
    const loose = { ...arrow({ x: 100, y: 600 }, { x: 100, y: 800 }), id: 'l' };
    const under = [note('u', 20, 490), note('v', 20, 720), loose];
    const both = next([outer, tight, ...row, ...under], 'b').along;
    expect(both.find((i) => i.id === 'l')).toMatchObject({ from: { y: 640 }, to: { y: 850 } });
  });

  it('goes on with the columns and the space of those that are there', () => {
    const wide = section({ width: 520, height: 628 });
    const rows = [note('a', 40, 148), note('b', 280, 148), note('c', 40, 388), note('d', 280, 388)];
    expect(next([wide, ...rows.slice(0, 3)], 'b').box).toMatchObject({ x: 280, y: 388 });
    const { box, along } = next([wide, ...rows], 'd');
    expect(box).toMatchObject({ x: 40, y: 628 });
    expect(along).toMatchObject([{ id: 's', height: 868 }]);
    const taller = section({ width: 520, height: 868 });
    expect(next([taller, ...rows, note('e', 40, 628)], 'e').box).toMatchObject({ x: 280, y: 628 });
    // One row alone says how far apart the next one is, and so do two that stand on nothing.
    const row = section({ width: 520, height: 388 });
    expect(next([row, ...rows.slice(0, 2)], 'b').box).toMatchObject({ x: 40, y: 388 });
    expect(next([note('a', 0, 0), note('b', 240, 0)], 'b').box).toMatchObject({ x: 480, y: 0 });
  });

  it('is as large as the last, without the height its words gave that', () => {
    const text = 'word '.repeat(90).trim();
    expect(next([fitted(note('n', 0, 0, { text }))]).box.h).toBe(200);
    expect(next([note('n', 0, 0, { width: 300, height: 400 })]).box).toMatchObject({
      w: 300,
      h: 400,
    });
  });
});

it('a few words are large in a large note, and get smaller as more come', () => {
  const size = (text: string, side = 200) =>
    sizeOf(note('n', 0, 0, { text, width: side, height: side }));
  expect([size('Ship it'), size('Ship it', 400), size('Ship it', 80)]).toEqual([24, 48, 16]);
  expect(
    size('Ask the first team what they miss about the old form, and tell the others too'),
  ).toBe(20);
  // So that the note keeps its size, down to the smallest there is.
  expect(size('word '.repeat(60))).toBe(10);
  expect(size('word '.repeat(600))).toBe(8);
  // A long address breaks sooner than all of it gets small.
  expect(size(`https://fair.example/${'plan'.repeat(12)}`)).toBe(16);
  expect(size('ШАШКИ '.repeat(10))).toBeLessThan(20);
  // No word is broken to be larger.
  expect(size('Internationalisation')).toBeLessThan(24);
  expect(sizeOf(note('n', 0, 0, { type: 'shape', text: 'Go', width: 800, height: 800 }))).toBe(16);
});

describe('the size of words', () => {
  const words = (more: Partial<Item>): Item => ({
    id: 't',
    type: 'text',
    x: 0,
    y: 0,
    width: 320,
    height: 24,
    text: 'Spring plan for the fair',
    ...more,
  });
  it('is what was chosen, and otherwise what fits a note', () => {
    expect(sizeOf(words({}))).toBe(16);
    expect(sizeOf(words({ fontSize: 64 }))).toBe(64);
    // From a later version, or by hand.
    expect(sizeOf(words({ fontSize: 9000 }))).toBe(16);
    expect(sizeOf(note('a', 0, 0, { text: 'Hi' }))).toBeGreaterThan(16);
    expect(sizeOf(note('a', 0, 0, { text: 'Hi', fontSize: 16 }))).toBe(16);
    expect([steppedSize(16, 1), steppedSize(16, -1), steppedSize(512, 1)]).toEqual([20, 14, 512]);
    expect(steppedSize(8, -1)).toBe(8);
  });
  it('keeps the lines of words alone, and makes a note as high as it needs', () => {
    const large = reset(words({}), { fontSize: 64 });
    expect(large.height).toBe(86);
    expect(large.width).toBeGreaterThan(700);
    const note1 = reset(note('a', 0, 0, { text: 'Bring the tables and the chairs' }), {
      fontSize: 64,
    });
    expect(note1.height).toBeGreaterThan(300);
    const back = reset(note1, { fontSize: undefined });
    expect('fontSize' in back).toBe(false);
    // Words that fill a shape need more room when they are bold.
    const many = 'Bring the tables and all of the chairs from the hall '.repeat(3).trim();
    const tight = fitted({ ...note('b', 0, 0), type: 'shape', height: 20, text: many });
    const bold = reset(tight, { bold: true });
    expect(fitted(bold)).toEqual(bold);
  });
  it('goes with the corner of words alone, whose other corner stays', () => {
    const was = reset(words({}), { fontSize: 40 });
    const [w, h] = [was.width!, was.height!];
    const to = { x: -w, y: -h, w: 2 * w, h: 2 * h };
    const twice = scaled(was, to, { left: true, top: true });
    expect(twice.fontSize).toBe(80);
    expect(twice.y! + twice.height!).toBe(h);
  });
});

describe('a suggestion for a section that is full', () => {
  const items = board(section('s', 0, 0, 520, 320), note('a', 40, 80));
  const after = { ...note('b', 40, 320), text: 'Food' };
  const home = { id: 's', x: 0, y: 0, width: 520, height: 560 };
  const map = new Y.Doc().getMap('suggestions');
  map.set('one', JSON.stringify({ item: 'b', after, section: home, reason: 'Missing' }));
  const list = readSuggestions(map);
  it('shows the section as it would be, and grows it when it is accepted', () => {
    const { shown, marks } = withSuggestions(items, list, () => 'after');
    expect(shown.get('s')!.height).toBe(560);
    expect([...marks.keys()]).toEqual(['b']);
    const { put } = accepting(list, items, list);
    expect([...put.keys()].sort()).toEqual(['b', 's']);
    expect(put.get('s')!.height).toBe(560);
  });
  it('leaves the section alone when the person put the item elsewhere', () => {
    const before = note('a', 40, 80);
    const doc = new Y.Doc().getMap('suggestions');
    const to = { ...note('a', 40, 320), text: 'Food' };
    doc.set('two', JSON.stringify({ item: 'a', before, after: to, section: home, reason: 'So' }));
    const all = readSuggestions(doc);
    const moved = new Map(items).set('a', note('a', 2000, 2000));
    const { put } = accepting(all, moved, all);
    expect([...put.keys()]).toEqual(['a']);
    expect(put.get('a')).toMatchObject({ x: 2000, text: 'Food' });
  });
  it('does not grow it over something that was put there since', () => {
    const with2 = new Map(items).set('c', note('c', 300, 340));
    expect([...accepting(list, with2, list).put.keys()]).toEqual(['b']);
  });
  it('leaves a section alone that was moved or made larger since', () => {
    const moved = new Map(items).set('s', section('s', 900, 0, 520, 320));
    expect([...accepting(list, moved, list).put.keys()]).toEqual(['b']);
    const larger = new Map(items).set('s', section('s', 0, 0, 900, 400));
    const { put } = accepting(list, larger, list);
    expect([put.get('s')!.width, put.get('s')!.height]).toEqual([900, 560]);
  });
});

it('starts an arrow apart from one that ends on the same item', () => {
  const shape = (id: string, x: number, y: number, width: number, height: number): Item => ({
    ...note(id, x, y),
    type: 'shape',
    width,
    height,
  });
  const items = board(
    shape('sketch', 1187, 560, 208, 120),
    shape('agreed', 1479, 568, 208, 104),
    note('buy', 1328, 925),
    shape('round', 1463, 832, 208, 190),
    { ...arrow({ item: 'sketch' }, { item: 'agreed' }), id: 'l1' },
    { ...arrow({ item: 'agreed' }, { item: 'buy' }), id: 'l2' },
  );
  const lines = new Lines();
  lines.update(items);
  const [one, two] = ['l1', 'l2'].map((id) => lines.of(items.get(id)!).path!);
  expect(one!.at(-1)).not.toEqual(two![0]);
});

it('an arrow keeps off the others while what it is on is dragged, as it does after', () => {
  const shape = (id: string, x: number, y: number, more = {}): Item => ({
    ...note(id, x, y),
    type: 'shape',
    width: 200,
    height: 100,
    ...more,
  });
  const at = (x: number, y: number) =>
    board(
      shape('ask', 0, 0, { shape: 'diamond', width: 240, height: 208 }),
      shape('sit', 320, 54),
      shape('order', x, y),
      { ...arrow({ item: 'ask' }, { item: 'sit' }), id: 'yes' },
      { ...arrow({ item: 'ask' }, { item: 'order' }), id: 'no' },
    );
  const lines = new Lines();
  const before = at(20, 400);
  lines.update(before);
  for (const id of ['yes', 'no']) lines.of(before.get(id)!);
  const boxes = new Map([['order', { x: 560, y: 108, w: 200, h: 100 }]]);
  const dragged = lines.moving(before.get('no')!, boxes);
  // Drawn again with nothing moved, each keeps its way.
  const also = lines.moving(before.get('yes')!, boxes);
  expect(lines.moving(before.get('no')!, boxes)).toBe(dragged);
  expect(lines.moving(before.get('yes')!, boxes)).toBe(also);
  const after = at(560, 108);
  lines.update(after);
  for (const id of ['yes', 'no']) lines.of(after.get(id)!);
  expect(dragged).toEqual(lines.known('no')!.path);
});

it('a board has the same lines however it came to be as it is', () => {
  const shape = (id: string, x: number, y: number, more = {}): Item => ({
    ...note(id, x, y),
    type: 'shape',
    width: 200,
    height: 100,
    ...more,
  });
  const at = (y: number) =>
    board(
      shape('a', 0, 30),
      shape('b', 280, y),
      shape('c', 560, 0, { shape: 'diamond', height: 160 }),
      shape('d', 840, 30),
      shape('e', 840, 170),
      { ...arrow({ item: 'a' }, { item: 'b' }), id: 'l1' },
      { ...arrow({ item: 'b' }, { item: 'c' }), id: 'l2' },
      { ...arrow({ item: 'c' }, { item: 'd' }), id: 'l3' },
      { ...arrow({ item: 'c' }, { item: 'e' }), id: 'l4' },
    );
  const ids = ['l1', 'l2', 'l3', 'l4'];
  const [before, after] = [at(30), at(150)];
  const [moved, opened] = [new Lines(), new Lines()];
  moved.update(before);
  for (const id of ids) moved.of(before.get(id)!);
  moved.update(after);
  // Looked at in another order too.
  for (const id of [...ids].reverse()) moved.of(after.get(id)!);
  opened.update(after);
  const paths = ids.map((id) => opened.of(after.get(id)!).path!);
  expect(ids.map((id) => moved.of(after.get(id)!).path)).toEqual(paths);
  // The way in is on the left of the decision, and the second answer leaves from the bottom.
  expect(paths[1]!.at(-1)).toEqual({ x: 560, y: 80 });
  expect(paths[3]![0]).toEqual({ x: 660, y: 160 });
});

it('many arrows on one item cost little while they are dragged, and while they wait for their lines', () => {
  const count = 300;
  const ends = Array.from({ length: count }, (_, i) =>
    note(`n${i}`, 300 * (i % 20), 400 + 300 * i),
  );
  const on = (to: string, i: number) => ({ ...arrow({ item: 'hub' }, { item: to }), id: `l${i}` });
  const gone = board(note('hub', 0, 0), ...ends.slice(0, 40).map((_, i) => on(`gone${i}`, i)));
  const took = (what: () => void) => {
    const began = performance.now();
    what();
    return performance.now() - began;
  };
  const lines = new Lines();
  lines.update(gone);
  const boxes = new Map([['hub', { x: 50, y: 0, w: 200, h: 200 }]]);
  // None of them has a line.
  const all = () => gone.forEach((item) => item.type === 'arrow' && lines.moving(item, boxes));
  expect(took(all)).toBeLessThan(500);

  const hub = board(note('hub', 0, 0), ...ends, ...ends.map((n, i) => on(n.id, i)));
  lines.update(hub);
  const frame = () => hub.forEach((item) => item.type === 'arrow' && lines.of(item, 0));
  // The quickest of a few, since a computer that does other things as well can take longer over one.
  expect(Math.min(...[1, 2, 3, 4].map(() => took(frame)))).toBeLessThan(200);
});

it('words read from the side that their first letter says', () => {
  expect(['مرحبا بكم', '1. שלום world'].map(isRtl)).toEqual([true, true]);
  expect(['Hello مرحبا', '٣ apples', '12', '', undefined].map(isRtl)).toEqual(Array(5).fill(false));
  const long = { ...section('s', 0, 0, 600, 300), text: 'أفكار' };
  const at = titleBox(long)!;
  expect(at.x + at.w).toBe(560);
});

it('the title of a section keeps a size on the screen that can be read', () => {
  const b = { x: 0, y: 100, w: 1240, h: 600 };
  expect(titleLine(b, 1)).toEqual({ size: 20, y: 120, h: 28 });
  expect(titleLine(b, 0.6).size).toBe(20);
  for (const zoom of [0.4, 0.23, 0.12]) {
    const { size, y, h } = titleLine(b, zoom);
    expect(size * zoom).toBeCloseTo(12);
    // It grows up from there, so it covers nothing in the section.
    expect(y + h).toBeLessThanOrEqual(160);
  }
  const s = { ...section('s', 0, 0, 520, 300), text: 'Quick wins' };
  expect(titleBox(s, undefined, 0.12)!.w).toBe(464);
  // Of two that would meet, the first is there. Wide letters take the room they need.
  const wide = { ...section('w', 0, 0, 1200, 600), text: '春天的市集需要什么准备呢' };
  const inner = { ...section('i', 500, 10, 600, 300), text: 'Food' };
  expect(farTitles([wide, inner], 0.2).map((t) => t.item.id)).toEqual(['w']);
  expect(farTitles([{ ...wide, text: 'Fair' }, inner], 0.2)).toHaveLength(2);
});

it('a curved arrow and one back go to two sides', () => {
  const items = board(note('a', 0, 0), note('b', 400, 0), note('c', 0, 400));
  const curved = (from: string, to: string) =>
    routeOf(arrow({ item: from }, { item: to }, { route: 'curved' }), items, () => [])![12]!;
  expect([curved('a', 'b').y, curved('b', 'a').y]).toEqual([64, 136]);
  expect([curved('a', 'c').x, curved('c', 'a').x]).toEqual([136, 64]);
});

it('goes to the next empty note of a section before it makes one', () => {
  const note = (id: string, x: number, y: number, text = ''): [string, Item] => [
    id,
    { id, type: 'note', x, y, width: 200, height: 200, text },
  ];
  const all = new Map<string, Item>([
    ['s', { id: 's', type: 'section', x: 0, y: 0, width: 800, height: 700 }],
    note('a', 40, 60, 'Written'),
    note('c', 500, 60),
    note('b', 270, 75, 'Written too'),
    note('d', 40, 300),
    note('e', 270, 300),
    note('far', 1000, 60),
    note('beside', 1220, 60),
    note('away', 3000, 60),
    ['p', { id: 'p', type: 'shape', x: 0, y: 900 }],
    ['q', { id: 'q', type: 'shape', x: 300, y: 900 }],
    ['r', { id: 'r', type: 'shape', x: 600, y: 900 }],
    ['pq', { id: 'pq', type: 'arrow', from: { item: 'p' }, to: { item: 'q' } }],
  ]);
  const after = (id: string) => emptyAfter(all, all.get(id)!)?.id;
  expect(['a', 'b', 'c', 'd', 'e'].map(after)).toEqual(['c', 'c', 'd', 'e', undefined]);
  // Without a section, only the one right beside it.
  expect([after('far'), after('beside')]).toEqual(['beside', undefined]);
  expect([after('p'), after('q')]).toEqual(['q', undefined]);
});

it('an arrow that was there keeps its line when another is drawn between the same two', () => {
  const shape = (id: string, x: number, y: number): Item => ({
    ...note(id, x, y),
    type: 'shape',
    width: 200,
    height: 100,
  });
  const pathIn = (items: Items, id: string) => {
    const lines = new Lines();
    lines.update(items);
    return lines.of(items.get(id)!).path;
  };
  const [on, back] = [arrow({ item: 'a' }, { item: 'b' }), arrow({ item: 'b' }, { item: 'a' })];
  const shapes = [shape('a', 0, 0), { ...shape('b', 320, 0), shape: 'diamond' as const }];
  // The ids are by chance, so neither says which was first.
  for (const [first, second] of [
    ['x', 'y'],
    ['y', 'x'],
  ])
    for (const [was, more] of [
      [on, back],
      [back, on],
      [on, on],
    ] as const) {
      const alone = board(...shapes, { ...was, id: first! });
      const added = afterTwins(alone, { ...more, id: second! });
      const both = board(...alone.values(), added);
      expect(pathIn(both, first!)).toEqual(pathIn(alone, first!));
      if (was !== more) expect(pathIn(both, second!)!.length).toBeGreaterThan(2);
    }
  // One with a free end does not go straight onto another line.
  const free = board(
    shape('a', 0, 0),
    { ...arrow({ x: 230, y: 70 }, { x: 330, y: 70 }), id: 'x' },
    { ...arrow({ item: 'a' }, { x: 420, y: 70 }), id: 'y' },
  );
  expect(pathIn(free, 'y')!.length).toBeGreaterThan(2);
  // Where nothing says it, the one that leads back goes around.
  for (const [m, n] of [
    ['x', 'y'],
    ['y', 'x'],
  ]) {
    const both = board(...shapes, { ...on, id: m! }, { ...back, id: n! });
    expect(pathIn(both, m!)).toHaveLength(2);
  }
});
