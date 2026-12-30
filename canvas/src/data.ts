// Data that code gives to an element: the rows of a chart, a date, the words of one row of a table. It is
// changed where it is written, which the engine finds (`setData`).
import type { Data, Datum, KitInfo, PropSchema, SourceElement, Written } from './studio';

/** A day as the edits write it: `new Date(2030, 4, 14)` in the code. */
export type Day = { $date: string };
export const isDay = (v: unknown): v is Day =>
  !!v && typeof v === 'object' && typeof (v as Day).$date === 'string';

const ofSample = new WeakMap<SourceElement, Map<string | undefined, SourceElement>>();
/** An element as it is with one set of the sample data, without the data of the other sets. */
export function withSample(e: SourceElement, sample: string | undefined): SourceElement {
  if (!e.data?.some((d) => d.sample !== undefined)) return e;
  const known = ofSample.get(e) ?? new Map<string | undefined, SourceElement>();
  ofSample.set(e, known);
  const data = e.data.filter((d) => d.sample === undefined || d.sample === sample);
  const one = known.get(sample) ?? { ...e, data };
  known.set(sample, one);
  return one;
}

/** The data that a prop takes, or a piece of code among the children shows, in one copy of the element. */
export function dataIn(datum: Datum, copy: number, copies: number): Data | undefined {
  if (!datum.each) return datum.values[0];
  // With another number of copies than of values, something is left out or shown twice.
  if (copies !== datum.values.length) return undefined;
  return datum.values[copy] ?? undefined;
}

/** What a prop is set to, also when its data is written elsewhere in the file. */
export function propData(
  e: SourceElement,
  name: string,
  copy: number,
  copies: number,
): Data | undefined {
  const written: Written | undefined = e.props[name];
  if (written && 'value' in written) return written.value;
  const datum = e.data?.find((d) => d.prop === name);
  return datum && dataIn(datum, copy, copies);
}

/** Typed words as the kind of value that was there, or null when they cannot be that. */
export function typedLike(was: Data | undefined, text: string): string | number | null {
  return typeof was === 'number' ? numberIn(text) : text;
}

/** A number with a point for its fraction, one with a comma for it, and one that can only have that. */
const POINT = /^(\d{1,3}(?:([,\s'’])\d{3})(?:\2\d{3})*(?:\.\d+)?|\d*\.?\d+|\d+\.)$/;
const COMMA = /^(\d{1,3}(?:([.\s'’])\d{3})(?:\2\d{3})*(?:,\d+)?|\d*,?\d+|\d+,)$/;
const FRACTION = /^(0?,\d+|\d+,(\d{1,2}|\d{4,})|\d{4,},\d+|\d{1,3}([.\s'’]\d{3})+,\d+)$/;

/** One that can only have a point there. */
const POINTED = /^(\d*\.(\d{1,2}|\d{4,})|\d{1,3}([,\s'’]\d{3})+\.\d+)$/;

/** The digits of a number, and whether it is less than nothing: without its currency or percent sign. */
function digitsIn(text: string): { digits: string; less: boolean } {
  const [, owed] = /^\((.+)\)$/.exec(text.trim()) ?? [];
  const [, sign = '', digits = ''] =
    /^([-−]?)\s*(?:[$€£]\s*)?([-−]?\S.*?)\s*(?:[$€£%])?$/.exec((owed ?? text).trim()) ?? [];
  const less = !!sign || !!owed || /^[-−]/.test(digits);
  return { digits: digits.replace(/^[-−]/, ''), less };
}

/** Whether a number has a comma before its fraction, as in `6,5`, so that those beside it do too. */
export const hasComma = (text: string): boolean => FRACTION.test(digitsIn(text).digits);
const hasPoint = (text: string): boolean => POINTED.test(digitsIn(text).digits);

/**
 * A number as people write it: `1,240`, `$12.50`, `-3`, `12%`, `6,5`. With `comma`, a comma is before the
 * fraction also where it could be between thousands. Null when it is none.
 */
export function numberIn(text: string, comma = hasComma(text)): number | null {
  const { digits, less } = digitsIn(text);
  if (!(comma ? COMMA : POINT).test(digits)) return null;
  const plain = comma
    ? digits.replace(/[.\s'’]/g, '').replace(',', '.')
    : digits.replace(/[,\s'’]/g, '');
  return Number(plain) * (less ? -1 : 1);
}

/** What a spreadsheet has where there is no number. */
const isBlank = (text: string): boolean => /^([-–—]|#?n\/a)?$/i.test(text.trim());
/** Whether a pasted cell is words, which a column of numbers cannot take. */
export const isWords = (text: string): boolean => !isBlank(text) && numberIn(text) === null;

export type Cell = string | number | Day | null;
export interface Column {
  /** Its field in each row; null when a row is one value. */
  key: string | null;
  label: string;
  type: 'text' | 'number' | 'date';
  /** Which series of a chart it is. */
  series?: number;
}
/** Data as a table that a person can type in. */
export interface Table {
  columns: Column[];
  rows: Cell[][];
}
export interface Series {
  key: string;
  label: string;
}

type Row = { [key: string]: Data };
const isRow = (v: Data | undefined): v is Row =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !isDay(v);
const isCell = (v: Data | undefined): v is Cell =>
  v === null || v === undefined || ['string', 'number'].includes(typeof v) || isDay(v);
const typeOf = (values: (Data | undefined)[]): Column['type'] => {
  const said = values.filter((v) => v !== null && v !== undefined);
  if (said.length > 0 && said.every(isDay)) return 'date';
  return said.length > 0 && said.every((v) => typeof v === 'number') ? 'number' : 'text';
};
const spaced = (key: string) => {
  const words = key
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const seriesIn = (v: Data | undefined): Series[] | null =>
  Array.isArray(v) &&
  v.every((s) => isRow(s) && typeof s.key === 'string' && typeof s.label === 'string')
    ? (v as unknown as Series[])
    : null;

/** A list as a table, or null when a table cannot show it. A chart has a column for each of its series. */
export function tableOf(
  data: Data | undefined,
  chart?: { x: string; series: Series[] },
  like: Column['type'] = 'text',
): Table | null {
  if (!Array.isArray(data)) return null;
  if (chart) {
    if (!data.every(isRow)) return null;
    const columns: Column[] = [
      { key: chart.x, label: spaced(chart.x), type: typeOf(data.map((r) => r[chart.x])) },
      ...chart.series.map((s, series): Column => ({
        key: s.key,
        label: s.label,
        type: 'number',
        series,
      })),
    ];
    const rows = data.map((r) => columns.map((c) => r[c.key!] ?? null));
    return rows.flat().every(isCell) ? { columns, rows: rows as Cell[][] } : null;
  }
  if (data.length === 0 || data.every(isCell)) {
    const type = data.length > 0 ? typeOf(data) : like;
    return {
      columns: [{ key: null, label: { text: 'Text', number: 'Number', date: 'Date' }[type], type }],
      rows: data.map((v) => [v as Cell]),
    };
  }
  if (!data.every(isRow)) return null;
  const keys = [...new Set(data.flatMap((r) => Object.keys(r)))]
    .filter((key) => data.every((r) => isCell(r[key])))
    // What a choice stands for in the code says nothing to people who see its label.
    .filter(
      (key, _, all) =>
        !(
          key === 'value' &&
          all.includes('label') &&
          data.some((r) => typeof r.value === 'string')
        ),
    )
    .filter((key) => !/^(id|key)$/.test(key))
    .sort((a, b) => Number(b === 'label') - Number(a === 'label'));
  if (keys.length === 0) return null;
  return {
    columns: keys.map((key) => ({
      key,
      label: spaced(key),
      type: typeOf(data.map((r) => r[key])),
    })),
    rows: data.map((r) => keys.map((key) => (r[key] ?? null) as Cell)),
  };
}

/** What was typed in a cell, or undefined when it cannot be in this column. */
export function cellIn(
  column: Column,
  text: string,
  was?: Cell,
  comma = hasComma(text),
): Cell | undefined {
  if (column.type === 'text')
    return typeof was === 'number' ? (numberIn(text, comma) ?? numberIn(text) ?? text) : text;
  if (column.type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(text) ? { $date: text } : undefined;
  // Without a number there is no bar. A list of numbers has to have one.
  if (isBlank(text)) return column.series === undefined ? undefined : null;
  // One beside those with a comma can still have a point.
  return numberIn(text, comma) ?? numberIn(text) ?? undefined;
}

export const cellText = (cell: Cell): string =>
  cell === null ? '' : isDay(cell) ? cell.$date : String(cell);

/** The list with one cell as it was typed. */
export function withCell(data: Data[], column: Column, row: number, cell: Cell): Data[] {
  return data.map((r, i) => {
    if (i !== row) return r;
    return column.key === null ? cell : { ...(r as Row), [column.key]: cell };
  });
}

/** The list with one more row at `at`, like the others. */
export function withRow(data: Data[], { columns }: Table, at = data.length): Data[] {
  const empty = (c: Column, near: Data | undefined): Data =>
    c.type === 'date'
      ? (near ?? { $date: '2030-01-01' })
      : c.type === 'text'
        ? ''
        : c.series === undefined
          ? 0
          : null;
  const near = data[Math.min(at, data.length) - 1] ?? data[0];
  const [first] = columns;
  if (first?.key === null) return [...data.slice(0, at), empty(first, near), ...data.slice(at)];
  const row: Row = {};
  for (const c of columns) row[c.key!] = empty(c, isRow(near) ? near[c.key!] : undefined);
  // What the table leaves out is as in the row before it, but for a name in the code, which is its own.
  if (isRow(near))
    for (const [key, value] of Object.entries(near))
      if (!(key in row))
        row[key] = ['id', 'key', 'value'].includes(key) ? freeOf(data, key) : value;
  return [...data.slice(0, at), row, ...data.slice(at)];
}

/** A name that none of the rows has under `key`. */
function freeOf(data: Data[], key: string): Data {
  const taken = new Set(data.map((r) => (isRow(r) ? r[key] : undefined)));
  if ([...taken].every((v) => typeof v === 'number'))
    return Math.max(0, ...([...taken] as number[])) + 1;
  let n = data.length + 1;
  while (taken.has(`item-${n}`)) n++;
  return `item-${n}`;
}

export const withoutRow = (data: Data[], at: number): Data[] => data.filter((_, i) => i !== at);

/** The series with one more, under a field that no row has yet. */
export function withSeries(series: Series[], data: Data[]): Series[] {
  const taken = new Set([
    ...series.map((s) => s.key),
    ...data.flatMap((r) => (isRow(r) ? Object.keys(r) : [])),
  ]);
  let n = series.length + 1;
  while (taken.has(`series${n}`)) n++;
  return [...series, { key: `series${n}`, label: `Series ${series.length + 1}` }];
}

/** Rows and cells as a spreadsheet copies them. Null for plain words, which go in one cell. */
export function pastedCells(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  return lines.length > 1 || lines[0]!.includes('\t') ? lines.map((l) => l.split('\t')) : null;
}

/** The first of the lines when it has the names of what is below it, going by the columns of numbers. */
export function namesIn(cells: string[][], numbers: (i: number) => boolean): string[] | null {
  /** Whether some of a line stands in a column of numbers and is one, or is words. */
  const has = (line: string[], number: boolean) =>
    line.some((text, i) => numbers(i) && !isBlank(text) && isWords(text) !== number);
  const [first = [], ...rest] = cells;
  return has(first, false) && !has(first, true) && rest.some((line) => has(line, true))
    ? first
    : null;
}

/** Whether the first column of the cells names the rows: it has nothing over it, or words, or a row of years. */
export function namesRows(cells: string[][]): boolean {
  const [head = [], ...rest] = cells;
  const first = rest.map(([cell = '']) => cell.trim()).filter(Boolean);
  if (head.length < 2 || first.length === 0) return false;
  if (!head[0]!.trim() || first.every((cell) => numberIn(cell) === null)) return true;
  return (
    first.length > 1 &&
    first.every((cell, i) => /^(1[89]|20|21)\d\d$/.test(cell) && (i === 0 || cell > first[i - 1]!))
  );
}

/**
 * The list with cells from a spreadsheet, from the cell at `row` and `column` on. Rows are added as they are
 * needed. A first line of names over numbers names the series. `wrong` is the cell that does not fit.
 */
export function withCells(
  data: Data[],
  table: Table,
  series: Series[] | null,
  cells: string[][],
  row: number,
  column: number,
): { data: Data[]; series: Series[] | null } | { wrong: string; type: Column['type'] } {
  const { columns } = table;
  const names = namesIn(cells, (i) => columns[column + i]?.type === 'number');
  const rows = names ? cells.slice(1) : cells;
  // How the numbers are written, going by those that can be read in only one way.
  const numbers = rows.flatMap((line) =>
    line.filter((_, i) => columns[column + i]?.type === 'number'),
  );
  const comma = numbers.some(hasComma) && !numbers.some(hasPoint);
  let out = data;
  for (const [i, line] of rows.entries()) {
    while (out.length <= row + i) out = withRow(out, table);
    for (const [j, text] of line.entries()) {
      const c = columns[column + j];
      if (!c) continue;
      const now = out[row + i];
      const was = c.key === null ? now : isRow(now) ? now[c.key] : undefined;
      const cell = cellIn(c, text.trim(), isCell(was) ? was : undefined, comma || undefined);
      if (cell === undefined) return { wrong: text.trim(), type: c.type };
      out = withCell(out, c, row + i, cell);
    }
  }
  const named = series?.map((s, i) => {
    const said = names?.[columns.findIndex((c) => c.series === i) - column]?.trim();
    return said ? { ...s, label: said } : s;
  });
  return { data: out, series: named ?? null };
}

type Props = Record<string, PropSchema>;
type ValueOf = (name: string) => Data | undefined;
export interface Chart {
  x: string;
  series: Series[];
}

/** What names the rows of a chart, and its series. The three are one table. */
export function chartOf(known: Props, valueOf: ValueOf): Chart | undefined {
  if (!('data' in known && 'x' in known && 'series' in known)) return undefined;
  const x = valueOf('x');
  const series = seriesIn(valueOf('series'));
  return typeof x === 'string' && series ? { x, series } : undefined;
}

/** How a list in a setting shows as a table to type in. Null when it cannot. */
export function listIn(
  name: string,
  schema: PropSchema | undefined,
  data: Data | undefined,
  chart: Chart | undefined,
): { data: Data[]; like: Column['type']; chart: Chart | undefined } | null {
  if (!Array.isArray(data)) return null;
  const of = name === 'data' ? chart : undefined;
  // The type says what an empty list would hold only where that is plain.
  if (data.length === 0 && !of && !/\b(string|number)\[\]/.test(schema?.of ?? '')) return null;
  const like = schema?.of === 'number[]' ? 'number' : 'text';
  return tableOf(data, of, like) && { data, like, chart: of };
}

/**
 * The setting that a component draws what it shows from: the rows of a chart, the day of a calendar, or the
 * text or the number that it has.
 */
export function madeFrom(
  e: SourceElement,
  kit: KitInfo | null,
  valueOf: ValueOf,
): { setting: string; kind: 'data' | 'date' | 'setting' } | null {
  if (!/^[A-Z]/.test(e.name)) return null;
  const known = kit?.components[e.name.split('.')[0]!]?.props ?? {};
  const isChart = 'data' in known && 'series' in known;
  const chart = chartOf(known, valueOf);
  const date = (name: string) => known[name]?.of === 'Date';
  const names = isChart ? ['data'] : [...new Set([...Object.keys(known), ...Object.keys(e.props)])];
  // The first that is set counts. Without any, there is one to choose.
  const days = ['value', 'selected', 'defaultValue', 'defaultMonth'].filter(date);
  const day =
    days.find((n) => e.props[n]) ??
    days.find((n) => (n === 'selected' ? !!valueOf('mode') : n !== 'value'));
  if (day)
    return e.props[day] && (valueOf(day) ?? null) === null ? null : { setting: day, kind: 'date' };
  const list = names.find((n) => !date(n) && listIn(n, known[n], valueOf(n), chart));
  if (list) return { setting: list, kind: 'data' };
  // With nothing that code works out, what shows is made of its one text, such as the initials of a name, or
  // of its numbers, such as those of pages.
  const set = Object.keys(e.props).filter((n) => known[n] && known[n].type !== 'function');
  if (isChart || set.some((n) => valueOf(n) === undefined)) return null;
  const texts = set.filter((n) => typeof valueOf(n) === 'string' && isText(known[n]!));
  const isNumber = (n: string) => typeof valueOf(n) === 'number' && !known[n]!.options;
  const numbers = set.filter((n) => known[n]!.required && isNumber(n));
  // With both, nothing says which of them is meant.
  const setting =
    texts.length === 0
      ? numbers[0]
      : numbers.length === 0 && texts.length === 1
        ? texts[0]
        : undefined;
  return setting ? { setting, kind: 'setting' } : null;
}

/** Whether a setting takes any words. */
export const isText = (schema: PropSchema) =>
  !schema.options && (schema.type === 'string' || schema.type === 'content');
