import { describe, expect, it } from 'vitest';
import { landingFor, landingOn, movesTo, styleIn } from '../src/landing';
import type { LaidOut } from '../src/protocol';
import type { SourceElement } from '../src/studio';

const page = { x: 900, y: 0, w: 400, h: 600 };
const element = (id: string, parent?: string, name = 'div', texts: string[] = []) =>
  ({
    id,
    parent,
    name,
    text: false,
    texts,
    repeated: false,
    direct: true,
    props: {},
    style: {},
  }) as SourceElement;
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

// A row of a button and a tick, two cards, the second one empty, and a box where things lie freely.
const elements = [
  element('main'),
  element('row', 'main'),
  element('button', 'row', 'Button', ['Go']),
  element('tick', 'row', 'Checkbox'),
  element('card', 'main', 'Card'),
  element('title', 'card', 'h2', ['Title']),
  element('empty', 'main', 'Card'),
  element('free', 'main'),
  element('dot', 'free'),
];
const nodes = [
  laid('main', null, [0, 0, 400, 600], { lays: 'column' }),
  laid('row', 'main', [20, 20, 360, 40], { lays: 'row' }),
  laid('button', 'row', [20, 20, 80, 40], { tag: 'button' }),
  laid('tick', 'row', [110, 20, 40, 40]),
  laid('card', 'main', [20, 100, 360, 120], { lays: 'column' }),
  laid('title', 'card', [40, 120, 320, 30], { tag: 'h2' }),
  laid('empty', 'main', [20, 240, 360, 100]),
  laid('free', 'main', [20, 360, 360, 200]),
  laid('dot', 'free', [40, 380, 20, 20], { free: true, from: { x: 20, y: 360 } }),
];
const node = (key: string) => nodes.find((n) => n.key === key)!;
const land = (key: string, x: number, y: number) =>
  landingFor(elements, nodes, page, node(key), { x, y });

describe('where a dragged element lands', () => {
  it('goes into the box under the pointer, before or after what is there', () => {
    expect(land('button', 200, 115)).toMatchObject({ parent: 'card', before: 'title' });
    expect(land('button', 200, 200)).toMatchObject({ parent: 'card', before: null });
    expect(land('button', 200, 200)!.line).toBeTruthy();
  });
  it('goes into a box that holds nothing yet, and freely where things lie freely', () => {
    expect(land('button', 200, 290)).toMatchObject({ parent: 'empty', before: null });
    expect(land('button', 200, 500)).toMatchObject({ parent: 'free', from: { x: 20, y: 360 } });
  });
  it('stays in its row for a slip, and leaves it further on', () => {
    expect(land('button', 130, 40)).toBeNull();
    expect(land('button', 200, 70)).toBeNull();
    expect(land('title', 200, 5)).toMatchObject({ parent: 'main', before: 'row' });
  });
  it('goes beside a card of another column, and past a box that is too small for it', () => {
    const more = [
      ...elements,
      element('column', 'main'),
      element('third', 'column', 'Card'),
      element('words', 'third', 'p', ['Words']),
      element('icons', 'column'),
      element('icon', 'icons', 'Icon'),
    ];
    const seen = [
      ...nodes,
      laid('column', 'main', [20, 600, 360, 300], { lays: 'column' }),
      laid('third', 'column', [20, 600, 360, 200], { lays: 'column' }),
      laid('words', 'third', [40, 620, 320, 30], { tag: 'p' }),
      laid('icons', 'column', [20, 820, 60, 20], { lays: 'row' }),
      laid('icon', 'icons', [20, 820, 20, 20]),
    ];
    const long = { ...page, h: 1000 };
    const at = (key: string, x: number, y: number) =>
      landingFor(more, seen, long, node(key), { x, y });
    expect(at('empty', 200, 640)).toMatchObject({ parent: 'column', before: 'third' });
    expect(at('button', 70, 830)).toMatchObject({ parent: 'column' });
    expect(at('button', 200, 780)).toMatchObject({ parent: 'third', before: null });
  });
  it('stays in what a loop makes and in the component it is written in', () => {
    const looped = elements.map((e) =>
      ['row', 'button', 'tick'].includes(e.id) ? { ...e, repeated: true } : e,
    );
    expect(landingFor(looped, nodes, page, node('button'), { x: 200, y: 200 })).toBeNull();
    const apart = elements.map((e) => (e.id === 'card' ? { ...e, parent: undefined } : e));
    expect(
      landingFor(apart as SourceElement[], nodes, page, node('button'), { x: 200, y: 200 }),
    ).toMatchObject({ parent: 'main' });
  });
  it('only changes places with its own kind, with what is smaller, and off the artboard', () => {
    expect(land('empty', 200, 160)).toBeNull();
    expect(land('card', 200, 40)).toBeNull();
    expect(land('button', 200, 700)).toBeNull();
  });
});

// A card whose padding is that of its parts, with a wide button and a free one beside it.
const parts = [
  element('main'),
  element('wide', 'main', 'Button', ['Go']),
  element('words', 'main', 'p', ['A line of words']),
  element('card', 'main', 'Card'),
  element('head', 'card', 'CardHeader', ['Plan']),
  element('body', 'card', 'CardContent', ['Words']),
  element('foot', 'card', 'CardFooter'),
  element('ok', 'foot', 'Button', ['Ok']),
  element('dot', 'main', 'Button', ['Free']),
];
const placed = [
  laid('main', null, [0, 0, 400, 600], { lays: 'column' }),
  laid('wide', 'main', [20, 20, 360, 40], { tag: 'button' }),
  laid('words', 'main', [20, 70, 360, 20], { tag: 'p' }),
  laid('card', 'main', [20, 100, 200, 180], { lays: 'column', edged: true, filled: true }),
  laid('head', 'card', [21, 120, 198, 20], { words: true }),
  laid('body', 'card', [21, 156, 198, 20], { words: true }),
  laid('foot', 'card', [21, 200, 198, 40], { lays: 'row' }),
  laid('ok', 'foot', [41, 200, 60, 40], { tag: 'button' }),
  laid('dot', 'main', [20, 400, 80, 40], { tag: 'button', free: true, filled: true }),
];
const part = (key: string) => placed.find((n) => n.key === key)!;

describe('a card whose parts have the padding', () => {
  const to = (key: string, x: number, y: number) =>
    landingFor(parts, placed, page, part(key), { x, y });
  it('takes things into its content, whatever is wider than it too', () => {
    // On the words, in the gap after them, and above the title.
    for (const y of [166, 185]) expect(to('wide', 120, y)).toMatchObject({ parent: 'body' });
    expect(to('words', 120, 185)).toMatchObject({ parent: 'body', before: null });
    expect(to('wide', 150, 220)).toMatchObject({ parent: 'foot', before: null });
    // Words are no part of a row of buttons.
    expect(to('words', 150, 220)?.parent).not.toBe('foot');
  });
  it('lets what is in it change places there', () => {
    const more = [...parts, element('line', 'card', 'Divider')];
    const seen = [...placed, laid('line', 'card', [21, 188, 198, 2])];
    const line = seen.at(-1)!;
    expect(landingFor(more, seen, page, line, { x: 120, y: 148 })).toBeNull();
  });
  it('takes what lies freely, when it was not over it before', () => {
    expect(to('dot', 120, 185)).toMatchObject({ parent: 'body' });
    expect(to('dot', 200, 500)).toBeNull();
    expect(to('dot', 200, 75)).toBeNull();
    const over = { ...part('dot'), box: { x: 60, y: 150, w: 80, h: 40 } };
    expect(landingFor(parts, placed, page, over, { x: 120, y: 185 })).toBeNull();
  });
  it('takes things from another artboard', () => {
    const [from, on] = [
      { elements, nodes },
      { elements: parts, nodes: placed },
    ];
    expect(landingOn(from, node('button'), on, page, { x: 120, y: 185 })).toMatchObject({
      parent: 'body',
    });
    expect(landingOn(from, node('card'), on, page, { x: 300, y: 350 })).toMatchObject({
      parent: 'main',
    });
    const looped = elements.map((e) => ({ ...e, repeated: true }));
    const loop = { elements: looped, nodes };
    expect(landingOn(loop, node('button'), on, page, { x: 120, y: 185 })).toBeNull();
  });
});

describe('the style of what landed', () => {
  const styled = (style: SourceElement['style']) => ({ ...element('x', 'main', 'Button'), style });
  const column = { row: false, column: true, width: 200, at: null };
  it('is free of its old place, and no wider than there is room', () => {
    const e = styled({
      position: { value: 'absolute' },
      left: { value: 20 },
      width: { value: 80 },
    });
    expect(styleIn(e, part('dot'), placed, column)).toEqual({
      position: null,
      left: null,
      alignSelf: 'flex-start',
    });
    const wide = styled({ width: { value: 360 } });
    expect(styleIn(wide, part('wide'), placed, column)).toEqual({ maxWidth: '100%' });
    // A picture that was made wider than its artboard is held by its new place.
    const picture = styled({ maxWidth: { value: 'none' } });
    expect(styleIn(picture, part('dot'), placed, column)).toMatchObject({ maxWidth: null });
  });
  it('holds what lies freely in it still, and a group has the size of what it shows', () => {
    const group = { ...part('dot'), tag: 'div', holding: { x: 10, y: 0 } };
    const child = laid('in', 'dot', [30, 400, 20, 20], { free: true });
    const e = styled({ position: { value: 'absolute' }, bottom: { value: 20 } });
    expect(styleIn(e, group, [...placed, child], column)).toEqual({
      position: 'relative',
      bottom: null,
      width: 90,
      height: 40,
    });
    const to = { ...column, at: { x: 50, y: 6 } };
    expect(styleIn(e, group, placed, to)).toMatchObject({ left: 40, top: 6, bottom: null });
  });
  it('is that of its place where things lie freely', () => {
    const to = { ...column, at: { x: 5, y: 6 } };
    expect(styleIn(styled({}), part('dot'), placed, to)).toEqual({
      position: 'absolute',
      left: 5,
      top: 6,
      width: 80,
    });
  });
});

it('several move one after the other to where they go, in their order', () => {
  const after = (there: string[], ids: string[], before: string | null) => {
    const list = [...there];
    for (const { id, index } of movesTo(there, ids, before)) {
      if (list.includes(id)) list.splice(list.indexOf(id), 1);
      list.splice(index, 0, id);
    }
    return list.join('');
  };
  expect(after(['a', 'b', 'c', 'd'], ['c', 'd'], 'a')).toBe('cdab');
  expect(after(['a', 'b', 'c', 'd'], ['a', 'c'], 'd')).toBe('bacd');
  expect(after(['a', 'b', 'c', 'd'], ['a', 'c'], null)).toBe('bdac');
  expect(after(['a', 'b'], ['x', 'b', 'y'], 'a')).toBe('xbya');
});
