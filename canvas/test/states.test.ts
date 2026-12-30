import { expect, it } from 'vitest';
import type { Artboard, Design } from '../src/design';
import {
  missingStates,
  placeForState,
  screenOf,
  statesToDraw,
  withoutIds,
  withSuggested,
  isEmptySource,
} from '../src/states';

const screen = { id: 'a', name: 'A', kind: 'screen', x: 0, y: 0, width: 400, height: 300 };
const state = (id: string, state: string, x: number) => ({
  ...screen,
  id,
  kind: 'state',
  of: 'a',
  state,
  x,
  y: 420,
});

it('knows the states of a screen, and places a new one after the others in the row below', () => {
  const all = [screen, state('b', 'Empty', 0), state('c', 'error', 480)] as Artboard[];
  expect(missingStates(all, 'a')).toEqual(['loading', 'overflow', 'many']);
  // The ones the kit names come first, and an artboard with no kind is a screen.
  const kit = { screen: ['error', 'Offline'], optional: ['many'] };
  expect(missingStates(all, 'a', kit)).toEqual(['offline', 'many', 'loading', 'overflow']);
  const { kind: _, ...plain } = screen;
  expect(screenOf([plain as Artboard], plain as Artboard)).toBeDefined();
  expect(placeForState(all, all[0]!)).toEqual({ x: 960, y: 420 });
  expect(placeForState([all[0]!], all[0]!)).toEqual({ x: 0, y: 420 });
  // A row that stands at another height takes it in.
  const near = { ...state('d', 'more', 0), y: 380 } as Artboard;
  const far = { ...near, y: 700 } as Artboard;
  expect(placeForState([all[0]!, far], all[0]!)).toEqual({ x: 480, y: 420 });
  expect(placeForState([all[0]!, near], all[0]!)).toEqual({ x: 480, y: 380 });
  expect(screenOf(all, all[1]!)).toBe(all[0]);
});

it('asks for the states that have no artboard, and for those that are still a copy', () => {
  const all = [screen, state('b', 'empty', 0), state('c', 'error', 480)] as Artboard[];
  expect(statesToDraw(all, 'a', [])).toBe(
    'Draw the loading, overflow and many states of this screen, each on its own artboard in the row below it.',
  );
  expect(statesToDraw(all, 'a', [all[1]!])).toContain(
    'overflow, many and empty states of this screen, each on its own artboard in the row below it. Use the artboard that is already there for empty,',
  );
  const kit = { screen: ['empty', 'loading'], optional: ['many'] };
  expect(statesToDraw(all, 'a', [], kit)).toContain('Draw the loading state of this screen');
  const full = ['empty', 'loading', 'error', 'overflow', 'many'].map((s, i) =>
    state(s, s, i * 480),
  );
  expect(statesToDraw([screen, ...full] as Artboard[], 'a', [])).toBeNull();
});

it('counts what is only suggested, and looks past ids in the code', () => {
  const board = state('b', 'empty', 0) as Artboard;
  const suggestions = [{ after: { board, source: '' } }, { before: {}, after: { board: screen } }];
  const design = { artboards: [screen], suggestions } as unknown as Design;
  expect(withSuggested(design).map((a) => a.id)).toEqual(['a', 'b']);
  expect(withoutIds('<p data-dc-id="x"\n  title="y">Hi</p>')).toBe(
    withoutIds('<p title="y">Hi</p>'),
  );
});

it('knows an artboard that nobody has drawn on', () => {
  const empty = 'export default function Home() {\n  return <div data-dc-id="root" />;\n}\n';
  expect(isEmptySource(empty)).toBe(true);
  expect(isEmptySource(empty.replace('<div data-dc-id="root" />', '<p>Hi</p>'))).toBe(false);
});
