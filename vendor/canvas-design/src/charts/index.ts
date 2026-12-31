// @canvas/design/charts: charts in the page. It loads the WebAssembly build of engine/crates/canvas-chart, the code that
// the engine itself draws with, so a chart is the same picture in a page, in an exported file and on a slide. Only a
// canvas that imports this carries it. docs/CHARTS.md has what is drawn and what a chart is given.
import type { ChartLook } from './look';
import type { Scale } from './scales';
import type { ChartSetting } from './settings';
import type { Size } from './useSize';

export { SmallCharts, columnsFor, type SmallChart, type SmallChartsProps } from './SmallCharts';
export { ChartView, drawingOf, nearest, type ChartViewProps } from './ChartView';
export { asHex, readChartLook, useChartLook, type ChartLook } from './look';
export { canShareScale, scaleName, sharedScales, type Scale } from './scales';
export { useSize, type Size } from './useSize';
export { ChartPopover, type ChartPopoverProps, type SetChart } from './ChartPopover';
export {
  beside,
  heading,
  offered,
  partAt,
  compareWith,
  pointActions,
  searchFor,
  type Changes,
  type ChartPart,
  type ChartSetting,
  type Pointed,
} from './settings';

/** The least and the greatest value on the value axis, and on the second one. */
export type Spans = [first: [number, number] | null, second: [number, number] | null];

/** A chart as it is drawn at one size. */
export interface Drawing {
  svg: string;
  width: number;
  height: number;
  /** The chart in words. */
  alt: string;
  title?: string;
  subtitle?: string;
  source?: string;
  entries: readonly { name: string; color: string; mark: 'box' | 'line' | 'dot' }[];
  legend: 'none' | 'top' | 'right' | 'bottom';
  spots: readonly Spot[];
  /** Whether a pointer finds the nearest spot anywhere, or has to be over one. */
  nearest: boolean;
  /** How many categories are drawn and have no spot, because there are so many. */
  skipped: number;
  callouts: readonly Callout[];
  /** Callouts that are not drawn now, each with a sentence that says why. */
  hidden: readonly { id: string; why: string }[];
  /** Where the axes, the labels and the names at the ends of lines are. */
  parts?: readonly Stands[];
  /** What its values reach. Handed to `draw` for all of several charts together, they have one scale. */
  spans?: Spans;
  /** Where its value axis would begin and end by itself, whatever its size. */
  scale?: Scale;
  notes: readonly string[];
}

/** An area that belongs to a part of the chart, on the picture. */
export interface Stands {
  part: 'value' | 'second' | 'category' | 'label' | 'legend';
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A place to rest on: a category, a point or a slice. */
export interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  /** Which category of the data it is, in the order that they were given. */
  index: number;
  /** A subtotal, which belongs to the category before it. */
  made?: boolean;
  values: readonly SpotValue[];
}

export interface SpotValue {
  entry: number;
  text: string;
  share?: string;
  at?: readonly [number, number];
  /** The color of its mark, when that is not its entry's. */
  color?: string;
  /** What this number is, when its entry does not say so: the axes of a scatter chart. */
  name?: string;
}

export interface Callout {
  /** Its name under `marks`. */
  id: string;
  /** All that it says. */
  text: string;
  /** Whether all of it is on the picture. */
  full: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  index: number;
}

/** A number, `null` for a blank, or anything else for a value that is not known. */
export type ChartValue = number | null | { error: string };

export interface ChartSeries {
  /** What the chart's settings call it. */
  name?: string;
  /** What a person reads. The name, when left out. */
  text?: string;
  /** How its numbers are written, as in Excel: `$#,##0`. */
  format?: string;
  /** Whether more of it is good, for charts that color by that. */
  good?: 'up' | 'down';
  values: ChartValue[];
  targets?: ChartValue[];
  /** Where each bar begins, for one that goes from one number to another. */
  lows?: ChartValue[];
  /** Where its points are, on a scatter chart. */
  x?: ChartValue[];
  /** How large they are, as bubbles. */
  sizes?: ChartValue[];
}

/** The numbers of a chart, already worked out. */
export interface ChartData {
  /** The field that the categories come from: `Shops[Region]`. */
  categoryField?: string;
  seriesField?: string;
  /** The field that has one small chart for each of its values, as `SmallCharts` draws them. */
  eachField?: string;
  categories: {
    /** What the chart's settings call it: `2026-08`, or the value itself. */
    name?: string;
    text: string;
    /** For bars that stand in groups: the name of the group, and that of the bar in it. `text` has both. */
    group?: string;
    own?: string;
    /** Where a range of numbers begins and ends. Columns have these between them. An open range has one `null` and says it: `$500+`, `<$0`. */
    edges?: [from: string | null, to: string | null];
    /**
     * Its place in time, where neighbours differ by one: the number of the month. Without it the categories are in no
     * order that counts.
     */
    order?: number;
    /** The day that it begins, `2026-04-01`, for growth that is counted in years. */
    day?: string;
    /** All others together, after a top five. */
    rest?: boolean;
    /** A period that is not over. */
    partial?: boolean;
    /** The total at the end of a waterfall. */
    total?: boolean;
  }[];
  series: ChartSeries[];
  /** One target for each category, when they do not belong to one series. */
  targets?: ChartValue[];
  /** What the numbers are filtered to, as a field and its value. */
  only?: [field: string, value: string][];
  /** What the axes, the size and the target are called. */
  names?: { across?: string; up?: string; size?: string; target?: string };
  xFormat?: string;
  sizeFormat?: string;
}

/** The parts of a chart file that a kind, its data and its settings are in. */
export interface ChartAsked {
  /** `column`, `line`, `waterfall` and so on. */
  kind: string;
  /** The settings that the person changed, as the chart file has them. */
  chart?: object;
  /** The settings that the canvas starts from. */
  base?: object;
  data: ChartData;
}

/** What a rule of a callout says now, or why it says nothing. */
export type ChartRule = { rule: string; says: string } | { rule: string; why: string };

export interface PageCharts {
  /** Null for a kind of chart that has no picture yet. `whole` puts the title and the legend into the picture. */
  draw(
    asked: ChartAsked,
    look: ChartLook,
    width: number,
    height: number,
    /** `room` is that of the picture and its legend together, as `ChartView` gives it. */
    more?: {
      whole?: boolean;
      room?: Size;
      spans?: Spans;
      /** From `sharedScales`. */ scale?: Scale;
    },
  ): Drawing | null;
  /** The small line under a number, as SVG. Null when there is no line to draw. */
  trend(values: ChartValue[], look: ChartLook, width: number, height: number): string | null;
  /** What each rule of a callout would say, for the menu where one is chosen. */
  rules(asked: ChartAsked): ChartRule[];
  /** The same for a line across the plot: `average`, `median` and `target`. */
  lines(asked: ChartAsked): ChartRule[];
  /** The settings that change something in the picture of a kind. `divided` has one small chart for each value of a field. */
  settings(kind: string, divided?: boolean): readonly ChartSetting[];
  /** The parts of a mark's line. Given `words` take the place of its own, and empty ones take them away. */
  mark(line: string, words?: string): ChartMark;
}

export interface ChartMark {
  /** `callout`, `line`, `subtotal` and so on. */
  kind: string;
  /** What it is about, as its line says it: `highest`. */
  about: string;
  words: string | null;
  /** The whole line, written as the chart file has it. */
  line: string;
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  call(ptr: number, len: number): bigint;
}

/** Start the charts module. It keeps nothing between two calls, so a page needs one. */
export async function createCharts(module: WebAssembly.Module): Promise<PageCharts> {
  const settings = new Map<string, readonly ChartSetting[]>();
  const start = () => new WebAssembly.Instance(module, {}).exports as unknown as Exports;
  let exports = (await WebAssembly.instantiate(module, {})).exports as unknown as Exports;

  const send = <T>(request: object): T => {
    let text: string;
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(request));
      const ptr = exports.alloc(bytes.length) >>> 0;
      new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
      const packed = BigInt.asUintN(64, exports.call(ptr, bytes.length));
      exports.dealloc(ptr, bytes.length);
      const at = Number(packed >> 32n);
      const len = Number(packed & 0xffffffffn);
      text = new TextDecoder().decode(new Uint8Array(exports.memory.buffer, at, len));
      exports.dealloc(at, len);
    } catch {
      // One chart that fails must not take the others along, and there is nothing in the memory to keep.
      exports = start();
      throw new Error('This chart cannot be drawn.');
    }
    const answer = JSON.parse(text) as { ok: T } | { error: string };
    if ('error' in answer) throw new Error(answer.error);
    return answer.ok;
  };

  return {
    draw: (asked, look, width, height, { whole = false, room, spans, scale } = {}) => {
      type Sent = Omit<Drawing, 'callouts' | 'hidden'> & Partial<Drawing>;
      const drawn = send<Sent | null>({
        ...{ op: 'draw', ...asked, look, width, height, whole },
        ...(room && { room: [room.width, room.height] }),
        ...(spans && { spans }),
        ...(scale && { scale }),
      });
      return drawn && { callouts: [], hidden: [], ...drawn };
    },
    trend: (values, look, width, height) => send({ op: 'trend', values, look, width, height }),
    rules: (asked) => send({ op: 'rules', ...asked }),
    lines: (asked) => send({ op: 'lines', ...asked }),
    settings: (kind, divided = false) => {
      const key = `${kind} ${divided}`;
      const known =
        settings.get(key) ?? send<readonly ChartSetting[]>({ op: 'settings', kind, divided });
      settings.set(key, known);
      return known;
    },
    mark: (line, words) => send({ op: 'mark', line, words }),
  };
}
