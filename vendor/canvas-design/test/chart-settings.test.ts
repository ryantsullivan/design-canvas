import { describe, expect, it } from 'vitest';
import type { Command } from '../src/commands';
import type { ChartAsked, ChartMark, PageCharts } from '../src/charts';
import {
  beside,
  compareWith,
  entryIn,
  heading,
  keyFor,
  markId,
  marksIn,
  offered,
  pointActions,
  pointName,
  searchFor,
  valueIn,
  type Changes,
  type ChartPart,
  type ChartSetting,
  type Pointed,
} from '../src/charts/settings';

const setting = (key: string, more: Partial<ChartSetting> = {}): ChartSetting => ({
  ...{ key, label: key, choice: key, parts: ['value'], words: [], takes: { is: 'text' } },
  ...more,
});
const asked = (kind: string, series: string[], base = {}): ChartAsked => ({
  ...{ kind, base },
  data: {
    categoryField: 'Shops[Shop]',
    categories: [{ text: 'Harbour' }, { text: 'Old "Mill"' }, { text: 'All', total: true }],
    series: series.map((name) => ({ name, values: [1, 2, 3] })),
  },
});
const at = { x: 0, y: 0, width: 1, height: 1 };
const on = (part: ChartPart, more: Partial<Pointed> = {}): Pointed => ({ part, at, ...more });
const keys = (all: ChartSetting[]) => all.map(({ key }) => key);

describe('the settings of a part', () => {
  const max = setting('value.max', { beside: true });
  const log = setting('value.log');
  const legend = setting('legend', { parts: ['legend'] });
  const totals = setting('labels.totals', { parts: ['label'], beside: true, when: 'stacked' });
  const all = [max, log, legend, totals];

  it('are the few that stand beside it, and the search has the others', () => {
    const one = asked('column', ['Revenue']);
    expect(keys(beside(all, on('value'), one, {}))).toEqual(['value.max']);
    expect(keys(beside(all, on('second'), one, {}))).toEqual(['value.max']);
    expect(keys(beside(all, on('legend'), one, {}))).toEqual(['legend']);
    expect(keys(offered(all, one, {}))).toEqual(['value.max', 'value.log', 'legend']);
  });
  it('leave out what makes no sense for the chart as it is', () => {
    const two = asked('column', ['Revenue', 'Cost'], { stack: 'stacked' });
    expect(keys(beside(all, on('label'), two, {}))).toEqual(['labels.totals']);
    expect(keys(beside(all, on('label'), two, { stack: 'beside' }))).toEqual([]);
  });
  it('are written for the scale or the series that was clicked', () => {
    expect(keyFor(max, 'second')).toBe('second.max');
    expect(keyFor(max, 'value')).toBe('value.max');
    expect(keyFor(setting('color', { each: 'series' }), 'shape', 'Cost')).toBe('color.Cost');
  });
  it('read what is under the file where it says nothing', () => {
    const one = asked('column', ['Revenue'], { value: { max: 5 } });
    expect(valueIn(one, {}, 'value.max')).toBe(5);
    expect(valueIn(one, { 'value.max': 7 }, 'value.max')).toBe(7);
  });
});

describe('what was clicked', () => {
  it('is named by its series only where there are several', () => {
    const two = asked('column', ['Revenue', 'Cost']);
    expect(heading(on('shape', { entry: 1 }), two)).toBe('Bar: Cost');
    expect(heading(on('shape', { entry: 0 }), asked('line', ['Revenue']))).toBe('Line');
    expect(heading(on('value'), two)).toBe('Value axis');
    expect(heading(on('shape', { entry: 0 }), asked('pie', ['Revenue']))).toBe('Slice: Harbour');
  });
  it('is all of a waterfall, whose legend names no series', () => {
    expect(entryIn(asked('waterfall', ['Profit']), 2)).toBe(0);
    expect(entryIn(asked('column', ['Revenue', 'Cost']), 2)).toBeUndefined();
  });
});

describe('the search', () => {
  const grid = setting('value.grid', {
    label: 'Gridlines',
    words: ['grid'],
    default: true,
    takes: { is: 'yes or no' },
  });
  it('switches what is on or off at once, and opens the others', () => {
    const changed: Changes[] = [];
    const opened: string[] = [];
    const find = (own: Changes) =>
      searchFor(
        [grid, setting('value.max')],
        asked('column', ['Revenue']),
        own,
        ({ key }) => opened.push(key),
        (changes) => changed.push(changes),
      );
    const [first, second] = find({});
    expect(first).toMatchObject({ title: 'Gridlines', checked: true });
    expect(first!.keywords).toContain('grid');
    first!.run();
    find({ 'value.grid': false })[0]!.run();
    second!.run();
    // Back to what it is by itself is not written.
    expect(changed).toEqual([{ 'value.grid': false }, { 'value.grid': undefined }]);
    expect(opened).toEqual(['value.max']);
  });
  it('names the right axis where there is one', () => {
    const own = { 'axis.Margin': 'second' };
    const two = asked('column', ['Revenue', 'Margin']);
    const all = [setting('value.max', { label: 'Top end' })];
    const titles = (own: Changes) =>
      searchFor(
        all,
        two,
        own,
        () => {},
        () => {},
      ).map(({ title }) => title);
    expect(titles({})).toEqual(['Top end']);
    expect(titles(own)).toEqual(['Top end', 'Top end of the right axis']);
  });
});

describe('a mark', () => {
  it('names its point so that it stays there', () => {
    const one = asked('column', ['Revenue']);
    expect(pointName(one, 1, 0)).toBe('at "Shops[Shop]" = "Old \\"Mill\\""');
    expect(pointName(asked('column', ['Revenue', 'Cost']), 0, 1)).toBe(
      'at "Shops[Shop]" = "Harbour" of "Cost"',
    );
    expect(pointName(one, 9)).toBeNull();
  });
  it('gets a name that no other one has', () => {
    const taken = [{ id: 'average', line: 'line average' }];
    expect(markId('line average', taken)).toBe('average-2');
    expect(markId('callout highest', taken)).toBe('highest');
    expect(markId('line 200', [])).toBe('line');
  });
  it('is over one of the same name under the file, and taken away by an empty one', () => {
    const one = asked('line', ['Revenue'], { marks: { a: 'line average', b: 'line 5' } });
    expect(marksIn(one, { 'marks.a': '', 'marks.c': 'line 7' })).toEqual([
      { id: 'b', line: 'line 5' },
      { id: 'c', line: 'line 7' },
    ]);
  });

  const mark = (line: string): ChartMark => {
    const [kind = '', ...about] = line.split(' ');
    return { kind, about: about.join(' '), words: null, line } as ChartMark;
  };
  const charts = { mark } as unknown as PageCharts;
  const all = ['callout', 'subtotal', 'total'].map((mark) =>
    setting('marks', { label: mark, parts: ['shape'], takes: { is: 'mark', mark } }),
  );
  const menu = (own: Changes, category: number, change: (changes: Changes) => void = () => {}) =>
    pointActions(
      charts,
      all,
      on('shape', { category, entry: 0 }),
      asked('waterfall', ['Profit']),
      own,
      change,
    );
  it('is put on a bar and taken away from its menu', () => {
    const changed: Changes[] = [];
    const line = 'subtotal after "Shops[Shop]" = "Harbour"';
    menu({}, 0, (changes) => changed.push(changes))[1]!.run();
    const [, there] = menu({ 'marks.subtotal': line }, 0, (changes) => changed.push(changes));
    expect(there!.checked).toBe(true);
    there!.run();
    expect(changed).toEqual([{ 'marks.subtotal': line }, { 'marks.subtotal': undefined }]);
  });
  it('is no second total at the end, and no sixth callout', () => {
    expect(menu({}, 2).map(({ title }) => title)).toEqual(['callout']);
    const five = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`marks.c${n}`, `callout ${n}`]));
    expect(menu(five, 0)[0]!.enabled).toBe(false);
    expect(menu({}, 0)[0]!.enabled).toBe(true);
  });
});

describe('an arrow from one point to another', () => {
  const charts = {
    mark: (line: string) => ({ kind: 'compare', about: line.slice(8), words: null, line }),
  } as unknown as PageCharts;
  const all = [setting('marks', { parts: ['shape'], takes: { is: 'mark', mark: 'compare' } })];
  const months: ChartAsked = {
    ...{ kind: 'column', base: {} },
    data: {
      categoryField: 'Month',
      categories: ['Jan', 'Feb', 'Mar'].map((text, order) => ({ text, order })),
      series: ['Revenue', 'Cost'].map((name) => ({ name, values: [1, 2, 3] })),
    },
  };
  const menu = (one: ChartAsked, category: number, own: Changes, change = (_: Changes) => {}) => {
    const pointed = on('shape', { category, entry: 0 });
    const entry = compareWith(charts, all, pointed, one, own, change);
    return (entry as { within: Command[][] } | null)?.within.flat() ?? [];
  };
  const pick = (one: ChartAsked, category: number, title: string) => {
    let line = '';
    const change = (changes: Changes) => (line = String(Object.values(changes)[0]));
    menu(one, category, {}, change)
      .find((each) => each.title === title)!
      .run();
    return line;
  };

  it('goes forward in time, whichever of the two was clicked', () => {
    const line = 'compare at "Month" = "Jan" of "Revenue" to at "Month" = "Mar" of "Revenue"';
    expect(pick(months, 0, 'Mar')).toBe(line);
    expect(pick(months, 2, 'Jan')).toBe(line);
    expect(pick(months, 0, 'Last')).toMatch(/^compare at "Month" = "Jan" .* to last of "Revenue"$/);
  });
  it('goes to the one that was clicked where nothing has an order', () => {
    const shops = asked('column', ['Revenue']);
    expect(pick(shops, 0, 'Old "Mill"')).toMatch(/ to at "Shops\[Shop\]" = "Harbour"$/);
    // A total is no point of its own.
    expect(menu(shops, 0, {}).map(({ title }) => title)).not.toContain('All');
  });
  it('of a stack is about the whole of it', () => {
    const stacked = { ...months, base: { stack: 'stacked' } };
    expect(pick(stacked, 1, 'First')).toBe('compare first to at "Month" = "Feb"');
  });
  it('goes when it is chosen again, also with another way to say it, and there are three at most', () => {
    const line = pick(months, 0, 'Mar');
    const changed: Changes[] = [];
    const own = { 'marks.a': `${line} as yearly` };
    const there = menu(months, 2, own, (one) => changed.push(one)).find((one) => one.checked);
    there!.run();
    expect(changed).toEqual([{ 'marks.a': undefined }]);
    const three = { ...own, 'marks.b': 'compare 1 to 2', 'marks.c': 'compare 3 to 4' };
    expect(menu(months, 2, three).filter(({ enabled }) => enabled)).toHaveLength(1);
  });
});
