import { describe, expect, it } from 'vitest';
import { freePlace, meets, type Box } from '../src/geometry';
import { freeStyleFor, middleAt, pieceStyleFor, roomFor, spotFor, styleFor } from '../src/insert';
import type { LaidOut } from '../src/protocol';
import type { SourceElement } from '../src/studio';

const page = { x: 0, y: 0, w: 400, h: 600 };
const element = (
  id: string,
  parent?: string,
  more: Partial<SourceElement> = {},
): SourceElement => ({
  id,
  parent,
  name: 'div',
  text: false,
  texts: [],
  repeated: false,
  direct: true,
  props: {},
  style: {},
  ...more,
});
const laid = (
  key: string,
  parent: string | null,
  [x, y, w, h]: [number, number, number, number],
  more: Partial<LaidOut> = {},
): LaidOut => ({
  key,
  parent,
  tag: 'div',
  box: { x, y, w, h },
  free: false,
  from: { x: 0, y: 0 },
  ...more,
});

// A column with a heading, a row of two boxes and a list that a loop fills.
const elements = [
  element('main'),
  element('title', 'main', { name: 'h1' }),
  element('row', 'main'),
  element('left', 'row'),
  element('right', 'row'),
  element('list', 'main'),
  element('item', 'list', { repeated: true, direct: false }),
];
const nodes = [
  laid('main', null, [0, 0, 400, 600], { lays: 'column' }),
  laid('title', 'main', [20, 20, 360, 40], { tag: 'h1' }),
  laid('row', 'main', [20, 80, 360, 100], { lays: 'row' }),
  laid('left', 'row', [20, 80, 170, 100]),
  laid('right', 'row', [210, 80, 170, 100]),
  laid('list', 'main', [20, 200, 360, 300], { lays: 'column' }),
  laid('item', 'list', [20, 200, 360, 40]),
  laid('item~2', 'list', [20, 240, 360, 40]),
];
const at = (x: number, y: number) => spotFor(elements, nodes, page, { p: { x, y } });

describe('where a dropped picture goes', () => {
  it('goes between what is above and below the pointer', () => {
    expect(at(200, 70)).toMatchObject({ parent: 'main', index: 1, row: false });
    expect(at(200, 590)).toMatchObject({ parent: 'main', index: 3 });
    expect(at(200, 590)?.line).toEqual({ x: 20, y: 504, w: 360, h: 0 });
  });

  it('goes beside words and never into them', () => {
    expect(at(200, 25)).toMatchObject({ parent: 'main', index: 0 });
    expect(at(200, 55)).toMatchObject({ parent: 'main', index: 1 });
  });

  it('goes into the row under the pointer', () => {
    expect(at(200, 100)).toMatchObject({ parent: 'row', index: 1, row: true, width: 360 });
    expect(at(370, 100)).toMatchObject({ parent: 'row', index: 2 });
  });

  it('stays out of what a loop draws, which would show it many times', () => {
    expect(at(200, 210)).toMatchObject({ parent: 'main', index: 2 });
  });

  it('goes after the picked element, or last when none is', () => {
    const after = (id?: string) => spotFor(elements, nodes, page, { after: id });
    expect(after('left')).toMatchObject({ parent: 'row', index: 1 });
    expect(after('item')).toMatchObject({ parent: 'main', index: 3 });
    expect(after('main')).toMatchObject({ parent: 'main', index: 3 });
    expect(after()).toMatchObject({ parent: 'main', index: 3 });
  });

  it('goes into the main area when that is picked, and not beside it as a column of the screen', () => {
    const screen = [
      element('page', undefined, { name: 'Screen' }),
      element('screen', 'page', { name: 'Row' }),
      element('side', 'screen', { name: 'Sidebar' }),
      element('main', 'screen', { name: 'main' }),
      element('title', 'main', { name: 'h1' }),
      element('table', 'main', { name: 'Card' }),
    ];
    const wide = { x: 0, y: 0, w: 1000, h: 600 };
    const shown = [
      laid('page', null, [0, 0, 1000, 600], { lays: 'column' }),
      laid('screen', 'page', [0, 0, 1000, 600], { lays: 'row' }),
      laid('side', 'screen', [0, 0, 200, 600], { tag: 'aside' }),
      laid('main', 'screen', [200, 0, 800, 600], { lays: 'column', tag: 'main' }),
      laid('title', 'main', [220, 20, 760, 40], { tag: 'h1' }),
      laid('table', 'main', [220, 80, 760, 300], { edged: true }),
    ];
    const after = (id?: string) => spotFor(screen, shown, wide, { after: id });
    expect(after('main')).toMatchObject({ parent: 'main', index: 2 });
    expect(after('main')).toEqual(after());
    expect(after('title')).toMatchObject({ parent: 'main', index: 1 });
    // Beside the bar it would be a column too.
    expect(after('side')).toEqual(after());
    expect(after('screen')).toEqual(after());
    // A box that is alone there is content, and a copy of it goes after it.
    const alone = [element('all'), element('box', 'all'), element('text', 'box', { name: 'p' })];
    const seen = [
      laid('all', null, [0, 0, 400, 600], { lays: 'column' }),
      laid('box', 'all', [0, 0, 400, 100], { lays: 'column' }),
      laid('text', 'box', [0, 0, 400, 40], { tag: 'p' }),
    ];
    expect(spotFor(alone, seen, page, { after: 'box' })).toMatchObject({ parent: 'all', index: 1 });
  });

  it('fills the part of a card that is picked, and goes after a copy of it', () => {
    const card = [
      element('main'),
      element('card', 'main', { name: 'Card' }),
      element('part', 'card', { name: 'CardContent' }),
      element('chart', 'part', { name: 'BarChart' }),
    ];
    expect(spotFor(card, [], page, { after: 'part', fills: true })).toMatchObject({
      parent: 'part',
      index: 1,
    });
    expect(spotFor(card, [], page, { after: 'chart', fills: true })?.parent).toBe('part');
    // In a link it is a part of that, and what is inserted goes after the link.
    const linked = [
      element('main'),
      element('a', 'main', { name: 'a' }),
      element('part', 'a', { name: 'CardContent' }),
      element('foot', 'main'),
    ];
    expect(spotFor(linked, [], page, { after: 'part', fills: true })).toMatchObject({
      parent: 'main',
      index: 1,
    });
    expect(spotFor(card, [], page, { after: 'part' })).toMatchObject({ parent: 'card', index: 1 });
  });

  it('goes after the part of a page that the picked words are in', () => {
    const words = [
      element('main'),
      element('title', 'main', { name: 'h1' }),
      element('em', 'title', { name: 'em' }),
      element('foot', 'main'),
    ];
    expect(spotFor(words, [], page, { after: 'em' })).toMatchObject({ parent: 'main', index: 1 });
  });

  it('stays out of all of a link, however deep the pointer is in it', () => {
    const link = [
      element('main'),
      element('card', 'main', { name: 'a' }),
      element('box', 'card'),
      element('text', 'box', { name: 'p' }),
    ];
    const shown = [
      laid('main', null, [0, 0, 400, 600], { lays: 'column' }),
      laid('card', 'main', [0, 0, 400, 100], { tag: 'a' }),
      laid('box', 'card', [0, 0, 400, 100]),
      laid('text', 'box', [0, 0, 400, 100], { tag: 'p' }),
    ];
    const spot = spotFor(link, shown, page, { p: { x: 200, y: 80 } });
    expect(spot).toMatchObject({ parent: 'main', index: 1 });
  });

  it('stays out of a component in the same file that shows more than once', () => {
    const file = [
      element('row'),
      element('name', 'row', { name: 'p' }),
      element('main'),
      element('one', 'main', { name: 'Row' }),
      element('two', 'main', { name: 'Row' }),
    ];
    const shown = [
      laid('main', null, [0, 0, 400, 600], { lays: 'column' }),
      laid('row', 'main', [0, 0, 400, 50]),
      laid('name', 'row', [0, 0, 400, 50], { tag: 'p' }),
      laid('row~1', 'main', [0, 50, 400, 50]),
      laid('name~1', 'row~1', [0, 50, 400, 50], { tag: 'p' }),
    ];
    expect(spotFor(file, shown, page, {})).toMatchObject({ parent: 'main', index: 2 });
    for (const y of [20, 70])
      expect(spotFor(file, shown, page, { p: { x: 9, y } })).toMatchObject({ parent: 'main' });
  });

  it('needs something that shows what is put into it', () => {
    const parts = [element('head', undefined, { name: 'Header' }), element('main')];
    const shown = [
      laid('head', null, [0, 0, 400, 50], { tag: 'header' }),
      laid('main', null, [0, 50, 400, 500]),
    ];
    const on = (all: SourceElement[]) => spotFor(all, shown, page, { p: { x: 9, y: 9 } });
    expect(on(parts)).toMatchObject({ parent: 'main', index: 0 });
    expect(on(parts.slice(0, 1))).toBeNull();
    expect(spotFor([element('card', undefined, { repeated: true })], [], page, {})).toBeNull();
  });

  it('is placed freely where everything else is', () => {
    const free = [nodes[0]!, laid('title', 'main', [40, 40, 100, 40], { free: true })];
    const spot = spotFor(elements.slice(0, 2), free, page, { p: { x: 390, y: 300 } })!;
    expect(spot).toMatchObject({ parent: 'main', index: 1, from: { x: 0, y: 0 }, line: null });
    expect(styleFor(spot, page, { width: 200, height: 100 }, { x: 390, y: 300 })).toEqual({
      position: 'absolute',
      left: 200,
      top: 250,
      width: 200,
    });
  });

  it('has no place in code that holds nothing', () => {
    expect(spotFor([], [], page, {})).toBeNull();
    expect(spotFor([element('a', undefined, { name: 'p' })], [], page, {})).toBeNull();
  });
});

describe('without a place that somebody pointed at', () => {
  // A bar over the main area, which holds a stack with a heading, a card and a row of buttons.
  const file = [
    element('screen', undefined, { name: 'Screen' }),
    element('bar', 'screen', { name: 'TopBar' }),
    element('brand', 'bar', { name: 'Brand' }),
    element('area', 'screen', { name: 'ScreenMain' }),
    element('stack', 'area', { name: 'Stack' }),
    element('title', 'stack', { name: 'h1' }),
    element('card', 'stack', { name: 'Card' }),
    element('words', 'card', { name: 'p' }),
    element('buttons', 'stack', { name: 'Row' }),
    element('book', 'buttons', { name: 'Button' }),
  ];
  const shown = [
    laid('screen', null, [0, 0, 400, 600], { lays: 'column' }),
    laid('bar', 'screen', [0, 0, 400, 56], { lays: 'row' }),
    laid('brand', 'bar', [20, 10, 100, 36]),
    laid('area', 'screen', [0, 56, 400, 544], { lays: 'column' }),
    laid('stack', 'area', [24, 80, 352, 300], { lays: 'column' }),
    laid('title', 'stack', [24, 80, 352, 40], { tag: 'h1' }),
    laid('card', 'stack', [24, 130, 352, 200], { edged: true }),
    laid('words', 'card', [40, 150, 300, 20], { tag: 'p' }),
    laid('buttons', 'stack', [24, 340, 352, 40], { lays: 'row' }),
    laid('book', 'buttons', [24, 340, 120, 40], { tag: 'button' }),
  ];
  const goes = (all: SourceElement[], seen: LaidOut[]) => spotFor(all, seen, page, {});

  it('goes after the last content, inside the margins of the screen', () => {
    expect(goes(file, shown)).toMatchObject({ parent: 'stack', index: 3, from: null });
  });
  it('passes a side panel too', () => {
    const split = [
      element('screen', undefined, { name: 'ScreenSplit' }),
      element('side', 'screen', { name: 'Sidebar' }),
      element('link', 'side', { name: 'a' }),
      element('area', 'screen', { name: 'ScreenMain' }),
      element('title', 'area', { name: 'h1' }),
    ];
    const seen = [
      laid('screen', null, [0, 0, 400, 600], { lays: 'row' }),
      laid('side', 'screen', [0, 0, 100, 600]),
      laid('link', 'side', [0, 0, 100, 30], { tag: 'a' }),
      laid('area', 'screen', [100, 0, 300, 600], { lays: 'column' }),
      laid('title', 'area', [120, 20, 260, 40], { tag: 'h1' }),
    ];
    expect(goes(split, seen)).toMatchObject({ parent: 'area', index: 1 });
  });
  it('goes below the sections of a page', () => {
    const page = [
      element('main'),
      ...['hero', 'more', 'prices'].flatMap((id) => [
        element(id, 'main', { name: 'section' }),
        element(`${id}-text`, id, { name: 'p' }),
      ]),
    ];
    const seen = [
      laid('main', null, [0, 0, 400, 600]),
      ...['hero', 'more', 'prices'].flatMap((id, i) => [
        laid(id, 'main', [0, i * 200, 400, 200 - i], { tag: 'section' }),
        laid(`${id}-text`, id, [0, i * 200, 400, 20], { tag: 'p' }),
      ]),
    ];
    expect(goes(page, seen)).toMatchObject({ parent: 'main', index: 3 });
  });
  it('stays out of a panel that has a background', () => {
    const panel = [element('main'), element('box', 'main'), element('text', 'box', { name: 'p' })];
    const seen = (more: Partial<LaidOut>) => [
      laid('main', null, [0, 0, 400, 600]),
      laid('box', 'main', [20, 20, 360, 300], more),
      laid('text', 'box', [40, 40, 300, 20], { tag: 'p' }),
    ];
    expect(goes(panel, seen({ filled: true }))).toMatchObject({ parent: 'main', index: 1 });
    expect(goes(panel, seen({}))).toMatchObject({ parent: 'box', index: 1 });
  });
  it('stays out of a card, a row, and a box that stands beside a heading', () => {
    expect(goes(elements, nodes)).toMatchObject({ parent: 'main', index: 3 });
    const flat = [
      element('main'),
      element('title', 'main', { name: 'h1' }),
      element('box', 'main'),
    ];
    const inBox = [...flat, element('text', 'box', { name: 'p' })];
    const seen = [
      laid('main', null, [0, 0, 400, 600]),
      laid('title', 'main', [0, 0, 400, 40], { tag: 'h1' }),
      laid('box', 'main', [0, 40, 400, 300]),
      laid('text', 'box', [0, 40, 400, 20], { tag: 'p' }),
    ];
    expect(goes(inBox, seen)).toMatchObject({ parent: 'main', index: 2 });
    const card = file.filter((e) => ['card', 'words', 'area'].includes(e.id));
    const alone = card.map((e) => (e.id === 'card' ? { ...e, parent: 'area' } : { ...e }));
    delete alone.find((e) => e.id === 'area')!.parent;
    const drawn = shown
      .filter((n) => ['card', 'words', 'area'].includes(n.key))
      .map((n) => ({ ...n, parent: { card: 'area', words: 'card' }[n.key] ?? null }));
    expect(goes(alone, drawn)).toMatchObject({ parent: 'area', index: 1 });
  });
});

describe('an artboard with nothing on it', () => {
  const alone = (more: Partial<SourceElement> = {}, now: Partial<LaidOut> = {}) =>
    spotFor(
      [element('main', undefined, more)],
      [laid('main', null, [0, 0, 400, 0], now)],
      page,
      {},
    );
  it('takes the first thing where it is put', () => {
    expect(alone()).toMatchObject({ parent: 'main', index: 0, from: { x: 0, y: 0 } });
  });
  it('is not taken for one with words, a loop or space of its own in it', () => {
    expect(alone({ texts: ['Some text'] })?.from).toBeNull();
    expect(alone({ style: { paddingTop: { value: 24 } } })?.from).toBeNull();
    const all = [element('main'), element('row', 'main', { repeated: true, direct: false })];
    const seen = [laid('main', null, [0, 0, 400, 80]), laid('row', 'main', [0, 0, 400, 40])];
    expect(spotFor(all, seen, page, {})).toMatchObject({ parent: 'main', from: null });
  });
});

describe('how large it is', () => {
  const spot = {
    parent: 'main',
    index: 0,
    from: null,
    row: false,
    column: false,
    width: 360,
    line: null,
  };
  const size = (width: number | null, height: number | null) =>
    styleFor(spot, page, { width, height }, { x: 0, y: 0 }).width;
  it('fits its place, and at most half of the artboard’s height', () => {
    expect(size(120, 80)).toBe(120);
    expect(size(4000, 3000)).toBe(360);
    expect(size(1000, 4000)).toBe(75);
    expect(size(null, null)).toBe(240);
  });
});

describe('a picture that nobody pointed a place for', () => {
  const free = {
    parent: 'main',
    index: 0,
    from: { x: 0, y: 0 },
    row: false,
    column: false,
    width: 400,
    line: null,
  };
  const put = (taken: Box[], width = 4000, height = 2000) =>
    freeStyleFor(free, page, { width, height }, { x: 200, y: 300 }, taken).box;
  it('is at most half as wide as the artboard, in the middle when that is free', () => {
    expect(put([])).toEqual({ x: 100, y: 250, w: 200, h: 100 });
    // What lies behind everything takes no room.
    expect(put([page])).toEqual({ x: 100, y: 250, w: 200, h: 100 });
  });
  it('goes beside what is there, smaller when that helps', () => {
    const heading = { x: 0, y: 200, w: 400, h: 200 };
    expect(meets(put([heading]), heading)).toBe(false);
    const most = { x: 0, y: 0, w: 400, h: 510 };
    const small = put([most]);
    expect(meets(small, most)).toBe(false);
    expect(small.w).toBeLessThan(200);
    expect(small.y + small.h).toBeLessThanOrEqual(600);
  });
  it('finds the room below when the nearest place is beside the artboard', () => {
    const phone = { x: 0, y: 0, w: 390, h: 844 };
    const card = { x: 95, y: 240, w: 200, h: 364 };
    const size = { width: 1600, height: 900 };
    const { box } = freeStyleFor(free, phone, size, { x: 195, y: 422 }, [card]);
    expect(meets(box, card)).toBe(false);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.h).toBeLessThanOrEqual(844);
  });
  it('lies over the others when there is no room at all', () => {
    const halves = [0, 200].map((x) => ({ x, y: 0, w: 200, h: 600 }));
    expect(put(halves)).toEqual({ x: 100, y: 250, w: 200, h: 100 });
  });
});

describe('how a component is placed', () => {
  const flow = {
    parent: 'main',
    index: 0,
    from: null,
    row: false,
    column: true,
    width: 900,
    line: null,
  };
  const middle = { x: 200, y: 100 };
  it('keeps its own width in the flow, and what is as wide as its words is not stretched', () => {
    expect(pieceStyleFor(flow, page, null, middle)).toEqual({ alignSelf: 'flex-start' });
    expect(pieceStyleFor(flow, page, 320, middle)).toEqual({ width: '100%', maxWidth: 320 });
    expect(pieceStyleFor({ ...flow, width: 340 }, page, 320, middle)).toEqual({});
    expect(pieceStyleFor(flow, page, 'full', middle)).toEqual({});
    expect(pieceStyleFor({ ...flow, row: true, column: false }, page, 320, middle)).toEqual({
      width: 320,
      maxWidth: '100%',
    });
  });
  it('lies around the pointer where things are placed freely, and on the artboard', () => {
    const free = { ...flow, column: false, from: { x: 0, y: 0 } };
    expect(pieceStyleFor(free, page, null, middle)).toEqual({
      position: 'absolute',
      left: 140,
      top: 80,
    });
    expect(pieceStyleFor(free, page, 'full', middle)).toMatchObject({ left: 0, width: page.w });
    expect(pieceStyleFor(free, page, 420, middle)).toMatchObject({ left: 16, width: 368 });
    expect(pieceStyleFor(free, page, 420, { x: 0, y: 0 })).toMatchObject({ left: 16, width: 368 });
    expect(pieceStyleFor(free, { ...page, w: 40 }, 240, middle)).toMatchObject({
      left: 0,
      width: 40,
    });
    expect(middleAt({ x: 0, y: 0 }, { w: 368, h: 40 }, page, [], 16)).toEqual({ x: 16, y: 0 });
    expect(pieceStyleFor(free, page, 200, { x: 0, y: 0 })).toMatchObject({ left: 0, top: 0 });
  });
});

describe('where a card for a reference goes', () => {
  const card = { x: 100, y: 100, w: 80, h: 40 };
  it('stays where there is room, or moves to the nearest place that is free', () => {
    expect(freePlace(card, [], 24)).toEqual({ x: 100, y: 100 });
    expect(freePlace(card, [page], 24)).toEqual({ x: 100, y: -64 });
    const above = { x: 0, y: -500, w: 400, h: 490 };
    expect(freePlace(card, [page, above], 24)).toEqual({ x: -104, y: 100 });
  });
  it('is free in the middle of a large board as well', () => {
    const card = { x: 1440, y: 1440, w: 200, h: 200 };
    const spread = (n: number) =>
      Array.from({ length: n * n }, (_, i) => {
        // In rows, and somewhat out of line.
        const off = n > 20 ? (i * 37) % 19 : 0;
        return { x: (i % n) * 220 + off, y: Math.floor(i / n) * 220 + off, w: 200, h: 200 };
      });
    for (const all of [spread(14), spread(40)]) {
      const start = performance.now();
      const at = freePlace(card, all, 20);
      expect(all.some((b) => meets(b, { ...card, ...at }))).toBe(false);
      expect(performance.now() - start).toBeLessThan(200);
    }
  });
});

describe('a place that nobody pointed at', () => {
  const size = { w: 100, h: 40 };
  it('is the top, and then below the last thing there', () => {
    const one = roomFor(size, page, [], 24);
    expect(one).toEqual({ x: 150, y: 48 });
    expect(roomFor({ w: 400, h: 60 }, page, [], 24)).toEqual({ x: 0, y: 0 });
    const two = roomFor({ w: 200, h: 20 }, page, [{ ...one, ...size }], 24);
    expect(two).toEqual({ x: 100, y: 104 });
  });
  it('is above a bar at the bottom, from the top down', () => {
    const taken: Box[] = [{ x: 0, y: 540, w: 400, h: 60 }];
    const at = [0, 1, 2].map(() => {
      const next = roomFor(size, page, taken, 24);
      taken.push({ ...next, ...size });
      return next.y;
    });
    expect(at).toEqual([48, 104, 160]);
  });
  it('is elsewhere once the bottom is reached', () => {
    const column = { x: 100, y: 200, w: 200, h: 390 };
    const at = roomFor(size, page, [column], 24);
    expect(meets({ ...at, ...size }, column)).toBe(false);
    expect(at.y).toBeGreaterThanOrEqual(0);
  });
  it('is never past a side, and never over the others, but below them when there is no room', () => {
    const wide = { w: 400, h: 100 };
    const taken: Box[] = [{ x: 5, y: 5, w: 390, h: 560 }];
    for (let i = 0; i < 40; i++) {
      const at = roomFor(wide, page, taken, 24);
      expect(at.x).toBe(0);
      expect(at.y).toBeGreaterThanOrEqual(Math.max(...taken.map((b) => b.y + b.h)));
      taken.push({ ...at, ...wide });
    }
  });
  it('is over what fills the artboard, and else below the last thing', () => {
    expect(roomFor(size, page, [page], 24)).toEqual({ x: 150, y: 48 });
    const full = { x: 5, y: 5, w: 390, h: 560 };
    expect(roomFor(size, page, [full], 24)).toEqual({ x: 150, y: 581 });
    // Something parked far away has no part in it, and something right below the edge has.
    const far = { x: 5, y: 5000, w: 390, h: 40 };
    expect(roomFor(size, page, [full, far], 24)).toEqual({ x: 150, y: 581 });
    const near = { x: 5, y: 605, w: 390, h: 40 };
    expect(roomFor(size, page, [full, near], 24)).toEqual({ x: 150, y: 661 });
  });
});

describe('in a grid', () => {
  const held = [element('head'), element('title', 'head'), element('says', 'head')];
  const grid = (says: [number, number, number, number]) => [
    laid('head', null, [0, 0, 400, 100], { lays: 'grid' }),
    laid('title', 'head', [20, 10, says[1] > 20 ? 360 : 170, 30]),
    laid('says', 'head', says),
  ];
  const line = (nodes: LaidOut[], p: { x: number; y: number }) =>
    spotFor(held, nodes, page, { p })?.line;

  it('shows a line between parts that stand under each other', () => {
    const between = line(grid([20, 50, 360, 30]), { x: 200, y: 45 })!;
    expect(between.w).toBeGreaterThan(between.h);
  });
  it('shows a line beside a part that has another next to it', () => {
    const between = line(grid([210, 10, 170, 30]), { x: 200, y: 25 })!;
    expect(between.h).toBeGreaterThan(between.w);
  });
});

it('puts the middle of what is dropped where it was let go, and no part beside the artboard', () => {
  const size = { w: 60, h: 20 };
  expect(middleAt({ x: 200, y: 300 }, size, page, [], 24)).toEqual({ x: 170, y: 290 });
  expect(middleAt({ x: 5, y: 598 }, size, page, [], 24)).toEqual({ x: 0, y: 580 });
  // Each one after another at the same place lies beside the others, and on the artboard.
  for (const p of [
    { x: 200, y: 300 },
    { x: 399, y: 599 },
  ]) {
    const taken: Box[] = [];
    for (let i = 0; i < 6; i++) {
      const at = middleAt(p, size, page, taken, 24);
      expect(taken.some((b) => b.x === at.x && b.y === at.y)).toBe(false);
      expect(Math.min(at.x, at.y, 340 - at.x, 580 - at.y)).toBeGreaterThanOrEqual(0);
      taken.push({ ...at, ...size });
    }
  }
});
