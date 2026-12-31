// @canvas/design/metrics: metrics in the page. It loads the WebAssembly build of engine/crates/canvas-metrics,
// the code the engine itself runs, so a number is the same in both and in an exported file. Only a canvas that
// imports this carries it. docs/METRICS.md has the language and the rules.

/** A field as the language writes it: `Sales[Revenue]`, `'Our shops'[Region]`, `Calendar[Month]`. */
export type MetricField = string;

/** A day as `2026-06-30`. */
export type MetricDay = string;

/** Inputs of the model that somebody moved: `{ price_rise: 0.05 }`. */
export type MetricInputs = Record<string, number>;

export type MetricUnit = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** What can be asked. A widget's sentence is one of these. */
export interface MetricQuestion {
  /** Metrics of the model by name, or ones that are only for this question. */
  metrics: (string | { name: string; is: string })[];
  /** One row for each of these together. With none, one row for everything. */
  by?: MetricGroup[];
  /** All of them have to hold. */
  where?: MetricFilter[];
  /** By the groups when left out. */
  order?: { by: string; down?: boolean }[];
  /** Only the first values of one field, and with `rest` all others together as one more. */
  top?: { field: MetricField; count: number; by: string; lowest?: boolean; rest?: boolean };
  limit?: number;
  /** Also the numbers for everything together, which are worked out and never added up from the rows. */
  total?: boolean;
  /** Also the periods that have no rows, so that a line shows a gap where there is one. */
  every_period?: boolean;
  /** The day that the data goes up to. Without it, the last day that every table of a metric has. */
  as_of?: MetricDay;
  /** The inputs of the model that somebody moved, by name. The others are at their start. */
  inputs?: MetricInputs;
}

/**
 * `each` is for a date of a table: its week, month, quarter or year. `ranges` is for a number: how wide each range is,
 * or `auto` for what suits the whole field, whatever is filtered. The ranges between the lowest and the highest are all
 * in the answer, also empty ones. A group has one of the two.
 */
export type MetricGroup =
  MetricField | { field: MetricField; each?: MetricUnit; ranges?: number | 'auto' | MetricRanges };

/** Everything below `from`, and everything from `to` on, is one open range. Without a width the engine picks one. */
export interface MetricRanges {
  width?: number;
  from?: number;
  to?: number;
}

/** A condition in the language, its parts, or values that somebody picked, as an answer gave them. */
export type MetricFilter =
  string | { field: MetricField; each?: MetricUnit; is: MetricValue[] } | MetricParts;

/** A formula or a line in parts, for menus. `read` gives them and `write` takes them. */
export type MetricParts = { [part: string]: unknown };

/** Why there is no number. */
export type MetricError = 'divided_by_zero' | 'needs_period' | 'bad_value';

/** One value of an answer. `null` is a blank: there is nothing to add up. */
export type MetricValue =
  | null
  | number
  | string
  | boolean
  /** A week, month, quarter or year, its last day included. */
  | { from: MetricDay; to: MetricDay; name: string }
  /** A month or quarter of the year, or a weekday, with its place. */
  | { n: number; name: string }
  /** A range of numbers. `below` itself is in the next one. An open one has only one of them. */
  | { least: number; below: number }
  | { least: number }
  | { below: number }
  /** The rest of a top five, and how many values it stands for. */
  | { rest: number }
  | { error: MetricError };

export interface MetricFormat {
  kind: 'number' | 'currency' | 'percent';
  places?: number;
}

export type MetricColumn =
  /** `ranges` has the width, and the ends when there are open ranges, also where the engine picked them. */
  | { field: { name: MetricField; each?: MetricUnit; ranges?: MetricRanges } }
  | {
      metric: {
        name: string;
        label?: string;
        format?: MetricFormat;
        /** For an amount of money, when the model names one: `EUR`. `currencySign` gives its sign. */
        currency?: string;
        good?: 'up' | 'down';
      };
    };

/** What stands before an amount: `$`, `€`, or letters and a space, as in `CHF 5`. */
export function currencySign(code: string, locale = 'en'): string {
  try {
    const format = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    });
    const sign = format.formatToParts(0).find((part) => part.type === 'currency')?.value ?? code;
    return /\p{L}$/u.test(sign) ? `${sign}\u00a0` : sign;
  } catch {
    return `${code}\u00a0`;
  }
}

export interface MetricAnswer {
  /** The groups first, then the metrics. */
  columns: MetricColumn[];
  rows: MetricValue[][];
  total?: MetricValue[];
  /** How many rows the limit left out. */
  more: number;
  /** What a reader should know, such as that the last month is not over. */
  notes: MetricNote[];
}

export interface MetricNote {
  /**
   * `part_period`: the last period is not over, so it is compared with as many days of the earlier one.
   * `uneven_end`: a table stops within a period that another covers in full, such as sales beside a target.
   * `uneven_start`: a table starts within a period that another counts from an earlier day.
   * `short_window`: some windows would begin before the data does, so they are blank.
   * `outside_stages`: some rows have a stage that the model does not name, so they count for no other.
   * `later_ends`: what is open is counted up to an end long after the last beginning, which may only be planned.
   * `overlap`: some rows count for more than one value of `field`, so the parts do not add up to the whole.
   */
  code:
    | 'part_period'
    | 'uneven_end'
    | 'uneven_start'
    | 'short_window'
    | 'outside_stages'
    | 'later_ends'
    | 'overlap';
  metric: string;
  message: string;
  /** The last day that is counted, or that every table has. */
  until?: MetricDay;
  /** With `uneven_end`: how many days the one table is without, of those that the other counts. */
  lacks?: { days: number; of: number };
  /** With `overlap`: the field whose values share rows. */
  field?: MetricField;
}

export interface MetricProblem {
  code:
    | 'syntax'
    | 'unknown_name'
    | 'twice_named'
    | 'circular'
    | 'wrong_type'
    | 'no_link'
    | 'two_ways'
    | 'repeated_key'
    | 'several'
    | 'no_date'
    | 'no_data'
    | 'unsupported';
  /** A sentence for the person. */
  message: string;
  metric?: string;
  field?: MetricField;
  /** Where in the text, in characters from 0. */
  at?: number;
  /** The line of the model, from 1. */
  line?: number;
}

/** How well a link fits the rows. Rows without a match count under a blank. */
export interface MetricLink {
  link: string;
  rows: number;
  unmatched: number;
  examples: string[];
  /** Of a link with `<->`: how many rows of its first table match more than one of its second. */
  several?: number;
  /** The most rows that one of them matches. */
  most?: number;
  /** The same link from its second table to its first. */
  back?: MetricLink;
  problem?: MetricProblem;
}

export interface MetricChecked {
  check: string;
  holds: boolean;
  found: MetricValue;
  problem?: MetricProblem;
}

export interface MetricDescribed {
  name: string;
  is: string;
  uses: string[];
  /** The inputs that move it. */
  inputs: string[];
  tables: string[];
  /** The fields that can divide and filter all of it. */
  fields: MetricField[];
  problem?: MetricProblem;
}

export interface MetricBehind {
  metric: string | { name: string; is: string };
  where?: MetricFilter[];
  table?: string;
  fields?: MetricField[];
  skip?: number;
  limit?: number;
  inputs?: MetricInputs;
}

/** Which value of an input brings a metric to a goal. */
export interface MetricSeek {
  /** With one metric and no groups. The search starts where its `inputs` have the one that is looked for. */
  question: MetricQuestion;
  input: string;
  goal: number;
}

export interface MetricSought {
  /** The value of the input that comes closest, and the number it gives. */
  best: [value: number, gives: number] | null;
  reached: boolean;
  /** The lowest and highest value tried. */
  tried: [number, number];
  /** Every value gave the same number, so the metric does not go by this input. */
  flat: boolean;
  /** The number skips the goal, as a count can. */
  jumps: boolean;
}

export interface MetricRows {
  table: string;
  tables: string[];
  fields: MetricField[];
  rows: MetricValue[][];
  count: number;
}

export type MetricKind = 'number' | 'decimal' | 'text' | 'bool' | 'date' | 'datetime';

/** A table as values: numbers, texts, `null` for a blank, days as `2026-06-30`. */
export interface MetricTable {
  name: string;
  columns: {
    name: string;
    kind: MetricKind;
    /** For decimals: how many places. 2 when left out. */
    places?: number;
    values: (null | number | string | boolean | { error: string })[];
  }[];
}

/**
 * A table as memory, for a large one. Decimals are whole numbers without their point, a date is its days since
 * 1970, a time its seconds since then, and a text its place in `words`. `blank` has 1 where there is nothing.
 */
export interface MetricArrays {
  name: string;
  rows: number;
  columns: {
    name: string;
    kind: MetricKind;
    places?: number;
    values: Float64Array | BigInt64Array | Int32Array | Uint8Array | Uint32Array;
    words?: string[];
    blank?: Uint8Array;
  }[];
}

/** One model with its tables, asked in the page. */
export interface PageMetrics {
  /** Take a model, as the text of its lines, in place of the one there. The tables stay. */
  model(text: string): MetricLink[];
  /** Take a table in place of the one of its name. */
  table(table: MetricTable): MetricLink[];
  /** The same for a large table. */
  load(table: MetricArrays): MetricLink[];
  drop(name: string): MetricLink[];
  /** The date that each table goes by, also when no line of the model says so: `{ Sales: 'Sales[Date]' }`. */
  dates(): Record<string, MetricField>;
  /** What is wrong with the dates that the model names, such as one that is no field of its table. */
  wrongDates(): MetricProblem[];
  /** What is wrong with the fields that the model works out from others. A question that needs none of them still works. */
  wrongFields(): MetricProblem[];
  ask(question: MetricQuestion): MetricAnswer;
  /** Whether the numbers that somebody knows still come out. */
  check(): MetricChecked[];
  /** The rows that a number was added up from. */
  behind(behind: MetricBehind): MetricRows;
  /** The value of an input at which a metric reaches a goal, within what the input can be. */
  seek(seek: MetricSeek): MetricSought;
  /** What a metric is made of: a name, or a line that is being written. */
  describe(metric: string): MetricDescribed;
  read(line: string): MetricParts;
  write(parts: MetricParts): string;
}

/** A question or a model that has something wrong with it. Everything is as it was, unless `fatal` is true. */
export class MetricsError extends Error {
  readonly problem: MetricProblem;
  /** The module failed and cannot go on. Make a new one, and load the model and the tables again. */
  readonly fatal: boolean;

  constructor(problem: MetricProblem, fatal = false) {
    super(problem.message);
    this.name = 'MetricsError';
    this.problem = problem;
    this.fatal = fatal;
  }
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  call(ptr: number, len: number): bigint;
  load(ptr: number, len: number): bigint;
}

/** Start the metrics module. Compile it once and make one instance for each model. */
export async function createMetrics(module: WebAssembly.Module): Promise<PageMetrics> {
  const instance = await WebAssembly.instantiate(module, {});
  const exports = instance.exports as unknown as Exports;

  let dead = false;
  const stopped = () =>
    new MetricsError(
      { code: 'unsupported', message: 'The metrics stopped. Load the page again.' },
      true,
    );
  const send = <T>(to: 'call' | 'load', parts: Uint8Array[]): T => {
    if (dead) throw stopped();
    let text: string;
    try {
      const length = parts.reduce((sum, part) => sum + part.length, 0);
      const ptr = exports.alloc(length) >>> 0;
      const memory = new Uint8Array(exports.memory.buffer, ptr, length);
      let next = 0;
      for (const part of parts) {
        memory.set(part, next);
        next += part.length;
      }
      const packed = BigInt.asUintN(64, exports[to](ptr, length));
      exports.dealloc(ptr, length);
      const at = Number(packed >> 32n);
      const len = Number(packed & 0xffffffffn);
      text = new TextDecoder().decode(new Uint8Array(exports.memory.buffer, at, len));
      exports.dealloc(at, len);
    } catch {
      // A failure inside the module ends the instance: its memory can no longer be trusted.
      dead = true;
      throw stopped();
    }
    const answer = JSON.parse(text) as { ok: T } | { error: MetricProblem };
    if ('error' in answer) throw new MetricsError(answer.error);
    return answer.ok;
  };
  const ask = <T>(request: object) =>
    send<T>('call', [new TextEncoder().encode(JSON.stringify(request))]);

  return {
    model: (text) => ask({ op: 'model', text }),
    table: (table) => ask({ op: 'table', table }),
    load: (table) => send('load', bytes(table)),
    drop: (name) => ask({ op: 'drop', name }),
    dates: () => ask({ op: 'dates' }),
    wrongDates: () => ask({ op: 'wrong_dates' }),
    wrongFields: () => ask({ op: 'wrong_fields' }),
    ask: (question) => ask({ op: 'ask', question }),
    check: () => ask({ op: 'check' }),
    behind: (behind) => ask({ op: 'behind', behind }),
    seek: (seek) => ask({ op: 'seek', ...seek }),
    describe: (metric) => ask({ op: 'describe', metric }),
    read: (line) => ask({ op: 'read', line }),
    write: (parts) => ask({ op: 'write', parts }),
  };
}

function bytes(table: MetricArrays): Uint8Array[] {
  const raw = (values: ArrayBufferView) =>
    new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  const parts: Uint8Array[] = [];
  const columns = table.columns.map(({ name, kind, places, values, words, blank }) => {
    parts.push(raw(values));
    if (blank) parts.push(raw(blank));
    const type =
      values instanceof Float64Array
        ? 'f64'
        : values instanceof BigInt64Array
          ? 'i64'
          : values instanceof Int32Array
            ? 'i32'
            : values instanceof Uint8Array
              ? 'bool'
              : 'text';
    return { name, kind, places, values: type, words, blank: blank !== undefined };
  });
  const head = new TextEncoder().encode(
    JSON.stringify({ name: table.name, rows: table.rows, columns }),
  );
  return [new Uint8Array(Uint32Array.of(head.length).buffer), head, ...parts];
}
