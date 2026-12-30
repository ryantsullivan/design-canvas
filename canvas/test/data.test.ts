import { describe, expect, it } from 'vitest';
import {
  cellIn,
  madeFrom,
  namesRows,
  dataIn,
  numberIn,
  pastedCells,
  tableOf,
  typedLike,
  withCell,
  withCells,
  withRow,
  withSeries,
  type Column,
} from '../src/data';
import type { KitInfo, SourceElement } from '../src/studio';

const DATA = [
  { month: 'Jan', amount: 31 },
  { month: 'Feb', amount: 28 },
];
const SERIES = [{ key: 'amount', label: 'Amount' }];
const chart = { x: 'month', series: SERIES };

it('reads numbers as people write them', () => {
  const read = (all: string[]) => all.map((text) => numberIn(text));
  expect(read(['1,240', '$12.50', '-3', ' 7. ', '.5', '1 000'])).toEqual([
    1240, 12.5, -3, 7, 0.5, 1000,
  ]);
  expect(read(['12%', '6,5', '0,125', '1.200,50', '1 234,5', '6,50 €', '(1,200)'])).toEqual([
    12, 6.5, 0.125, 1200.5, 1234.5, 6.5, -1200,
  ]);
  expect(read(['', 'a', '1,2,3', '3 boats', '-', '%', '12 3'])).toEqual(Array(7).fill(null));
  expect(typedLike(3, 'three')).toBeNull();
  expect(typedLike('3', 'three')).toBe('three');
});

it('gives each copy of a loop its own value, when all of them show', () => {
  const each = { part: 0, each: true, values: ['a', null, 'c'] };
  expect(dataIn(each, 2, 3)).toBe('c');
  expect(dataIn(each, 1, 3)).toBeUndefined();
  expect(dataIn(each, 1, 2)).toBeUndefined();
  expect(dataIn({ prop: 'data', each: false, values: [DATA] }, 4, 9)).toBe(DATA);
});

describe('a table of data', () => {
  it('has a column for each series of a chart', () => {
    const table = tableOf(DATA, chart)!;
    expect(table.columns.map((c) => [c.label, c.type])).toEqual([
      ['Month', 'text'],
      ['Amount', 'number'],
    ]);
    expect(table.rows[1]).toEqual(['Feb', 28]);
  });
  it('shows lists of values and of parts, and hides what only code reads', () => {
    expect(tableOf([3, 1])!.columns[0]).toMatchObject({ key: null, type: 'number' });
    expect(tableOf([{ $date: '2030-05-14' }])!.columns[0]!.type).toBe('date');
    const parts = tableOf([{ value: 50, label: 'First' }])!;
    expect(parts.columns.map((c) => c.key)).toEqual(['label', 'value']);
    const options = tableOf([{ value: 'one', label: 'One' }])!;
    expect(options.columns.map((c) => c.key)).toEqual(['label']);
    expect(tableOf([{ a: [1] }])).toBeNull();
    expect(tableOf([DATA[0]!, 'x'])).toBeNull();
    expect(tableOf([], undefined, 'date')!.columns[0]!.type).toBe('date');
  });
  it('takes only what a column can hold', () => {
    const [name, amount] = tableOf(DATA, chart)!.columns as [Column, Column];
    expect(cellIn(amount, '1,200')).toBe(1200);
    expect(cellIn(amount, 'many')).toBeUndefined();
    expect(cellIn(amount, '')).toBeNull();
    expect(cellIn(tableOf([1])!.columns[0]!, '')).toBeUndefined();
    expect(cellIn(name, '2030')).toBe('2030');
    expect(withCell(DATA, amount, 1, 9)).toEqual([DATA[0], { month: 'Feb', amount: 9 }]);
  });
  it('gets rows and series', () => {
    expect(withRow(DATA, tableOf(DATA, chart)!).at(-1)).toEqual({ month: '', amount: null });
    expect(withRow([1, 2], tableOf([1, 2])!, 1)).toEqual([1, 0, 2]);
    const options = [{ value: 'one', label: 'One' }];
    expect(withRow(options, tableOf(options)!)[1]).toEqual({ value: 'item-2', label: '' });
    const more = withSeries(SERIES, [...DATA, { month: 'x', series2: 1 }]);
    expect(more[1]).toEqual({ key: 'series3', label: 'Series 2' });
  });
  const taken = (out: ReturnType<typeof withCells>) => ('data' in out ? out.data : out);
  it('takes percents, decimal commas and dashes, and no row of them for the names', () => {
    const table = tableOf(DATA, chart)!;
    const pasted = (...numbers: string[]) => {
      const cells = numbers.map((n, i) => [`Row ${i + 1}`, n]);
      const out = withCells(DATA, table, SERIES, cells, 0, 0);
      return 'data' in out
        ? [out.series![0]!.label, ...out.data.map((r) => (r as { amount: number }).amount)]
        : out.wrong;
    };
    expect(pasted('6,5', '7', '8')).toEqual(['Amount', 6.5, 7, 8]);
    expect(pasted('12%', '9%')).toEqual(['Amount', 12, 9]);
    expect(pasted('–', '9', 'n/a')).toEqual(['Amount', null, 9, null]);
    // One of them says how the others are written.
    expect(pasted('6,500', '7,25')).toEqual(['Amount', 6.5, 7.25]);
    expect(pasted('6,500', '7')).toEqual(['Amount', 6500, 7]);
    // Unless another says something else, also where a name looks like one.
    expect(pasted('6,500', '7,25', '1,200.50')).toEqual(['Amount', 6500, 7.25, 1200.5]);
    const named = withCells(
      DATA,
      table,
      SERIES,
      [
        ['10,11', '1,240'],
        ['x', '3'],
      ],
      0,
      0,
    );
    expect((taken(named) as { amount: number }[])[0]!.amount).toBe(1240);
    const north = withCells(
      DATA,
      table,
      SERIES,
      [
        ['Month', 'NA'],
        ['Jan', '5'],
      ],
      0,
      0,
    );
    expect('data' in north && north.series![0]!.label).toBe('NA');
    expect(pasted('6', 'many')).toBe('many');
  });
  it('takes cells from a spreadsheet', () => {
    const table = tableOf(DATA, chart)!;
    expect(pastedCells('words, plain')).toBeNull();
    const cells = pastedCells('Month\tBoats\r\nMay\t1,100\r\nJun\t5\r\nJul\t\r\n')!;
    expect(withCells(DATA, table, SERIES, cells, 0, 0)).toEqual({
      data: [
        { month: 'May', amount: 1100 },
        { month: 'Jun', amount: 5 },
        { month: 'Jul', amount: null },
      ],
      series: [{ key: 'amount', label: 'Boats' }],
    });
    expect(withCells(DATA, table, SERIES, [['4'], ['x']], 0, 1)).toEqual({
      wrong: 'x',
      type: 'number',
    });
    // A first row whose number is still missing is a row, and no line of names.
    const missing = pastedCells('Jan\t\nFeb\t5')!;
    expect(taken(withCells(DATA, table, SERIES, missing, 0, 0))).toEqual([
      { month: 'Jan', amount: null },
      { month: 'Feb', amount: 5 },
    ]);
    // A number stays one, also beside words.
    const seats = [{ seats: 4 }, { seats: 'none' }];
    expect(taken(withCells(seats, tableOf(seats)!, null, [['5'], ['6']], 0, 0))).toEqual([
      { seats: 5 },
      { seats: '6' },
    ]);
  });
});

it('finds what a component draws what it shows from', () => {
  const list = { type: 'list' };
  const date = { type: 'any', of: 'Date' };
  const text = { type: 'string' };
  const number = { type: 'number', required: true };
  const kit = {
    components: {
      BarChart: { props: { data: list, x: text, series: list, label: text } },
      Calendar: {
        props: { mode: text, defaultMonth: date, selected: date, disabled: { type: 'any' } },
      },
      DatePicker: { props: { value: date, defaultValue: date, placeholder: text } },
      Avatar: { props: { name: text } },
      Metric: { props: { label: text, value: number } },
      Plan: { props: { plan: { ...number, options: [1, 2, 3] } } },
      Pagination: { props: { page: number, pages: number, onPageChange: { type: 'function' } } },
    },
  } as unknown as KitInfo;
  const from = (name: string, props: Record<string, unknown>) => {
    const written = Object.keys(props).map((n) => [n, { code: 'x' }]);
    const e = { name, props: Object.fromEntries(written) } as unknown as SourceElement;
    return madeFrom(e, kit, (n) => props[n] as never)?.setting;
  };
  const drawn = { x: 'month', series: SERIES, label: 'Boats' };
  expect(from('BarChart', { data: DATA, ...drawn })).toBe('data');
  // Its numbers come from elsewhere, and neither the series nor the label change them.
  expect(from('BarChart', { data: undefined, ...drawn })).toBeUndefined();
  const day = { $date: '2030-05-14' };
  expect(from('Calendar', { mode: 'single' })).toBe('selected');
  expect(from('Calendar', { defaultMonth: day })).toBe('defaultMonth');
  expect(from('Calendar', { defaultMonth: day, selected: day })).toBe('selected');
  expect(from('DatePicker', {})).toBe('defaultValue');
  expect(from('DatePicker', { value: undefined })).toBeUndefined();
  expect(from('Avatar', { name: 'Ada Park' })).toBe('name');
  expect(from('Avatar', { name: undefined })).toBeUndefined();
  expect(from('Pagination', { page: 2, pages: 8 })).toBe('page');
  expect(from('Pagination', { page: 2, pages: 8, onPageChange: undefined })).toBe('page');
  // Nothing says which of the two is meant, and a number from a list has no field to type in.
  expect(from('Metric', { label: 'Visitors', value: 1240 })).toBeUndefined();
  expect(from('Plan', { plan: 2 })).toBeUndefined();
  // The days that are turned off are not what it shows.
  expect(from('Calendar', { mode: 'single', selected: day, disabled: [day] })).toBe('selected');
  expect(from('DatePicker', { value: null })).toBeUndefined();
  expect(from('div', { data: DATA })).toBeUndefined();
});

it('knows when the first column of what is pasted names the rows', () => {
  const lines = (text: string) => namesRows(text.split('\n').map((l) => l.split('\t')));
  expect(lines('Month\tBerths\nMay\t8\nJune\t9')).toBe(true);
  expect(lines('\tBerths\n1\t8\n2\t9')).toBe(true);
  expect(lines('Year\tBerths\n2024\t8\n2025\t9')).toBe(true);
  expect(lines('Berths\tGuests\n8\t12\n9\t13')).toBe(false);
  expect(lines('Berths\tGuests\nn/a\t12\n9\t13')).toBe(false);
  expect(lines('Guests\nn/a\nnone')).toBe(false);
});
