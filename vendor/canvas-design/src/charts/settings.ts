// What can be changed in a chart, by the part that was clicked. The list of settings comes from the chart code itself
// (`engine/crates/canvas-chart-file/src/settings.rs`), so nothing here names what a kind of chart has.
import type { ReactNode } from 'react';
import { offer, type Command } from '../commands';
import type { MenuEntry } from '../components/CommandItems';
import type { ChartAsked, PageCharts } from './index';
import { drawingOf, nearest } from './ChartView';

/** A part that has settings. `second` is the scale on the right, and `chart` what is about all of it. */
export type ChartPart =
  'chart' | 'value' | 'second' | 'category' | 'shape' | 'label' | 'legend' | 'words';

type Words = readonly (readonly [word: string, label: string])[];
export type Takes =
  | { is: 'yes or no' | 'text' | 'names' | 'format' | 'color' | 'points' }
  | { is: 'one of' | 'some of'; of: Words }
  | { is: 'number' | 'whole'; least: number | null; most: number | null }
  | { is: 'mark'; mark: string };

export interface ChartSetting {
  /** As the chart file has it: `value.max`. */
  key: string;
  label: string;
  /** Settings of one choice stand on one row. */
  choice: string;
  parts: readonly ChartPart[];
  /** Other words that people look for it by. */
  words: readonly string[];
  /** It stands beside its part. The others are found by the search. */
  beside?: true;
  /** There is one for each series, or for each part of a pie. */
  each?: 'series' | 'marks';
  when?: 'one series' | 'many series' | 'stacked' | 'dates' | 'one picked';
  default?: unknown;
  /** What decides it until somebody changes it. */
  rule?: string;
  takes: Takes;
}

/** Settings by their keys. `undefined` puts one back to what it is by itself. */
export type Changes = Record<string, unknown>;

/** What was clicked in a chart. */
export interface Pointed {
  part: ChartPart;
  /** Which series, or which part of a pie, by its place in the legend. */
  entry?: number;
  /** Which category, by its place in the data. */
  category?: number;
  /** A callout, by its name under `marks`. */
  callout?: string;
  /** Where it is in the window. */
  at: { x: number; y: number; width: number; height: number };
}

const boxOf = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

/**
 * The part of a chart at a place of the window, or null beside every chart. For a menu, empty space beside a bar is about
 * the bar whose numbers are shown there.
 */
export function partAt(target: Element, x: number, y: number, isMenu = false): Pointed | null {
  const chart = target.closest('.dc-chart');
  if (!chart) return null;
  const legend = target.closest('.dc-chart-legend');
  if (legend) {
    const entry = [...legend.children].findIndex((one) => one.contains(target));
    return { part: 'legend', at: boxOf(legend), ...(entry >= 0 && { entry }) };
  }
  const words = target.closest('.dc-chart-title, .dc-chart-subtitle, .dc-chart-source');
  if (words) return { part: 'words', at: boxOf(words) };
  const picture = target.closest<HTMLElement>('.dc-chart-picture');
  const drawing = picture && drawingOf(picture);
  if (!drawing) return { part: 'chart', at: boxOf(chart) };
  const box = picture.getBoundingClientRect();
  const { keys, spot } = picture.dataset;
  // The arrow keys are on a mark, wherever the pointer lies.
  if (keys !== undefined && spot !== undefined) {
    const one = drawing.spots.find(({ index, made }) => !made && index === Number(spot))!;
    const [left, top] = one.values[0]?.at ?? [one.x + one.width / 2, one.y + one.height / 2];
    const at = { x: box.x + left, y: box.y + top, width: 1, height: 1 };
    return { part: 'shape', category: one.index, entry: one.values[0]?.entry ?? 0, at };
  }
  const [px, py] = [x - box.x, y - box.y];
  const holds = (one: { x: number; y: number; width: number; height: number }) =>
    px >= one.x && px <= one.x + one.width && py >= one.y && py <= one.y + one.height;
  const there = (one: { x: number; y: number; width: number; height: number }) => ({
    ...{ x: box.x + one.x, y: box.y + one.y, width: one.width, height: one.height },
  });
  const callout = drawing.callouts.find(holds);
  if (callout) return { part: 'shape', callout: callout.id, at: there(callout) };
  const mark = target.closest<SVGElement>('[data-entry]');
  const part = [...(drawing.parts ?? [])].reverse().find(holds);
  if (part && (part.part !== 'label' || !mark)) return { part: part.part, at: there(part) };
  const here = there({ x: px, y: py, width: 1, height: 1 });
  if (!mark) {
    const shown = drawing.spots.find(({ index, made }) => !made && index === Number(spot));
    if (!isMenu || spot === undefined || !shown) return { part: 'chart', at: here };
    const far = ({ at }: (typeof shown.values)[number]) =>
      at ? Math.hypot(at[0] - px, at[1] - py) : Infinity;
    const [closest] = [...shown.values].sort((a, b) => far(a) - far(b));
    return { part: 'shape', category: shown.index, entry: closest?.entry ?? 0, at: here };
  }
  const entry = Number(mark.dataset.entry);
  const round = !drawing.nearest;
  const found = round
    ? drawing.spots.findIndex((one) => one.values[0]?.entry === entry)
    : nearest(drawing, px, py);
  const own = found === null ? undefined : drawing.spots[found];
  return {
    ...{ part: 'shape', entry },
    ...(own && !own.made && { category: own.index }),
    at: here,
  };
}

const NAMES: Record<ChartPart, string> = {
  chart: 'Chart',
  value: 'Value axis',
  second: 'Right axis',
  category: 'Category axis',
  shape: 'Mark',
  label: 'Values',
  legend: 'Legend',
  words: 'Words',
};
const MARKS: Record<string, string> = {
  ...{ column: 'Bar', bar: 'Bar', combo: 'Series', line: 'Line', area: 'Area', pie: 'Slice' },
  ...{ doughnut: 'Slice', waterfall: 'Step', funnel: 'Stage', scatter: 'Point', bubble: 'Bubble' },
};

const isRound = ({ kind }: ChartAsked) => kind === 'pie' || kind === 'doughnut';

/** What the settings call the series, or the parts of a pie, and what people read. */
export const seriesOf = (asked: ChartAsked): { name: string; text: string }[] =>
  (isRound(asked) ? asked.data.categories : asked.data.series).map((one) => {
    const text = one.text ?? ('name' in one ? one.name : undefined) ?? '';
    return { name: one.name ?? text, text };
  });

/**
 * The series, or the part of a pie, that a click was on. The legend of a waterfall names other things, such as what
 * went up, and there all of its one series is meant.
 */
export function entryIn(asked: ChartAsked, entry: number | undefined): number | undefined {
  const { length } = seriesOf(asked);
  return length === 1 ? 0 : entry !== undefined && entry < length ? entry : undefined;
}

/** What stands above the settings of a part: "Value axis", or "Bar: Revenue". */
export function heading(pointed: Pick<Pointed, 'part' | 'entry'>, asked: ChartAsked): string {
  if (pointed.part !== 'shape') return NAMES[pointed.part];
  const names = seriesOf(asked);
  const entry = entryIn(asked, pointed.entry);
  // With one series, its name says nothing that the chart does not.
  const own = names.length > 1 && entry !== undefined ? names[entry]!.text : '';
  const what = MARKS[asked.kind] ?? NAMES.shape;
  return own ? `${what}: ${own}` : what;
}

/** What a chart has in its file for a setting, or under it, for one that has its own name for each series. */
export function valueIn(asked: ChartAsked, own: Changes, key: string): unknown {
  const mine = own[key];
  if (mine !== undefined && mine !== null && mine !== '') return mine;
  const dot = key.indexOf('.');
  const base = (asked.base ?? {}) as Record<string, unknown>;
  if (dot < 0) return base[key];
  return (base[key.slice(0, dot)] as Record<string, unknown> | undefined)?.[key.slice(dot + 1)];
}

/** Whether a setting makes sense for a chart as it is now. */
function fits(setting: ChartSetting, asked: ChartAsked, own: Changes, pointed?: Pointed): boolean {
  const { when } = setting;
  const { series, categories } = asked.data;
  const stack = valueIn(asked, own, 'stack');
  if (when === 'one series') return series.length === 1;
  if (when === 'many series') return series.length > 1;
  if (when === 'stacked') return series.length > 1 && stack === 'stacked';
  if (when === 'dates') return categories.some(({ order }) => order !== undefined);
  if (when === 'one picked') return !pointed || pointed.category !== undefined;
  return true;
}

/** The part of the list that a setting has for a part of the chart. The second scale has those of the first. */
const listed = (part: ChartPart) => (part === 'second' ? 'value' : part);

/** The settings of one part: those that stand beside it, at most five choices. */
export function beside(
  all: readonly ChartSetting[],
  pointed: Pointed,
  asked: ChartAsked,
  own: Changes,
): ChartSetting[] {
  const { part } = pointed;
  return all.filter(
    (one) =>
      one.parts.includes(listed(part)) &&
      // A legend and the words have nothing else that a click on them could show.
      (one.beside || part === 'legend' || part === 'words' || one.key === 'marks') &&
      (one.takes.is !== 'mark' || one.beside || one.takes.mark === 'line') &&
      fits(one, asked, own, pointed),
  );
}

/** All that the search finds in a chart. */
export const offered = (all: readonly ChartSetting[], asked: ChartAsked, own: Changes) =>
  all.filter((one) => fits(one, asked, own));

/** The key of a setting for the part that was clicked: `second.max`, or `color.Revenue`. */
export function keyFor(setting: ChartSetting, part: ChartPart, series?: string): string {
  const { key, each } = setting;
  if (each === 'series') return `${key}.${series ?? '*'}`;
  return part === 'second' ? key.replace(/^value\./, 'second.') : key;
}

/**
 * The settings of a chart as commands, for the command menu to find by everyday words. What is on or off changes at
 * once, and the others open beside the chart.
 */
export function searchFor(
  all: readonly ChartSetting[],
  asked: ChartAsked,
  own: Changes,
  open: (setting: ChartSetting) => void,
  change: (changes: Changes) => void,
  /** The picture that they have in the menu. */
  icon?: ReactNode,
): Command[] {
  const found = offered(all, asked, own);
  const second = found.length > 0 && hasSecond(asked, own);
  return found.flatMap((one): Command[] => {
    const isTwice = found.some((other) => other !== one && other.label === one.label);
    const named = isTwice ? ` of the ${NAMES[one.parts[0]!].toLowerCase()}` : '';
    const id = one.takes.is === 'mark' ? `${one.key}.${one.takes.mark}` : one.key;
    const about = {
      group: 'Chart',
      keywords: ['chart', ...one.words],
      keys: '',
      enabled: true,
      icon,
    };
    const make = (key: string, title: string): Command => {
      const base = { ...offer(`chart.${key}`, title, () => open({ ...one, key })), ...about };
      if (one.takes.is !== 'yes or no' || one.each) return base;
      const now = valueIn(asked, own, key) ?? one.default;
      // A rule decides, so nobody can say here whether it is on.
      if (typeof now !== 'boolean') return base;
      const to = !now === one.default ? undefined : !now;
      return { ...base, checked: now, run: () => change({ [key]: to }) };
    };
    const first = make(id, `${one.label}${named}`);
    if (one.takes.is === 'mark') return [{ ...first, run: () => open(one) }];
    if (!second || !one.key.startsWith('value.')) return [first];
    return [first, make(keyFor(one, 'second'), `${one.label} of the right axis`)];
  });
}

/** Whether one of its series is told to have a scale of its own. */
const hasSecond = (asked: ChartAsked, own: Changes) =>
  asked.kind === 'combo' ||
  seriesOf(asked).some(({ name }) => valueIn(asked, own, `axis.${name}`) === 'second');

// ---- Marks

const quoted = (text: string) => `"${text.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n')}"`;

/** A category as a mark names it: `at "Calendar[Month]" = "2026-04"`. It stays there when a filter moves the rows. */
export function pointName(asked: ChartAsked, category: number, entry?: number): string | null {
  const { categories, categoryField, series } = asked.data;
  const own = categories[category];
  if (!own) return null;
  const field = categoryField ? `${quoted(categoryField)} = ` : '';
  const one = entry === undefined || series.length < 2 || isRound(asked) ? null : series[entry];
  const of = one ? ` of ${quoted(one.name ?? one.text ?? '')}` : '';
  return `at ${field}${quoted(own.name ?? own.text)}${of}`;
}

export interface MarkLine {
  id: string;
  line: string;
}

/** The marks of a chart, those of its file over those under it. */
export function marksIn(asked: ChartAsked, own: Changes): MarkLine[] {
  const under = Object.entries(((asked.base ?? {}) as { marks?: object }).marks ?? {});
  const mine = Object.entries(own).flatMap(([key, line]): [string, unknown][] =>
    key.startsWith('marks.') ? [[key.slice(6), line]] : [],
  );
  return [...new Map([...under, ...mine])].flatMap(([id, line]) =>
    typeof line === 'string' && line ? [{ id, line }] : [],
  );
}

/** A name for a new mark, which no other one of the chart has. */
export function markId(line: string, taken: readonly MarkLine[]): string {
  const rule = /^\w+ (highest|lowest|average|median|target)\b/.exec(line)?.[1];
  const base = rule ?? /^\w+/.exec(line)![0];
  const has = (id: string) => taken.some((one) => one.id === id);
  if (!has(base)) return base;
  for (let n = 2; ; n++) if (!has(`${base}-${n}`)) return `${base}-${n}`;
}

/** So many callouts can be read in one chart. */
export const MOST_CALLOUTS = 5;

/** What the menu of a bar, a point or a slice adds: a callout, and in a waterfall a subtotal or a total. */
export function pointActions(
  charts: PageCharts,
  all: readonly ChartSetting[],
  pointed: Pointed,
  asked: ChartAsked,
  own: Changes,
  change: (changes: Changes) => void,
): Command[] {
  const { category, entry } = pointed;
  if (pointed.part !== 'shape' || category === undefined) return [];
  // The end of a waterfall is a total already.
  const isTotal = asked.data.categories[category]?.total === true;
  const marks = marksIn(asked, own);
  const known = marks.map(({ id, line }) => {
    try {
      return { id, ...charts.mark(line) };
    } catch {
      return { id, kind: '', about: '', words: null, line };
    }
  });
  const callouts = known.filter(({ kind }) => kind === 'callout').length;
  return all.flatMap((one): Command[] => {
    if (one.takes.is !== 'mark' || !one.parts.includes('shape')) return [];
    const { mark } = one.takes;
    const where = pointName(asked, category, mark === 'callout' ? entry : undefined);
    if (!where || !['callout', 'subtotal', 'total'].includes(mark)) return [];
    if (isTotal && mark !== 'callout') return [];
    const line = mark === 'subtotal' ? `subtotal after ${where.slice(3)}` : `${mark} ${where}`;
    const wanted = charts.mark(line);
    const there = known.find((own) => own.kind === mark && own.about === wanted.about);
    return [
      {
        ...offer(`mark.${mark}`, one.label, () =>
          change(
            there
              ? { [`marks.${there.id}`]: undefined }
              : { [`marks.${markId(wanted.line, marks)}`]: wanted.line },
          ),
        ),
        checked: !!there,
        enabled: !!there || mark !== 'callout' || callouts < MOST_CALLOUTS,
      },
    ];
  });
}

/** So many arrows have room above a chart. */
const MOST_ARROWS = 3;
/** Of more points than this, a menu lists none, and offers the rules alone. */
const MOST_LISTED = 40;

/**
 * An arrow from another point to the one that was clicked, for its menu. In time it always goes from the earlier one to
 * the later one, since that is how growth is read.
 */
export function compareWith(
  charts: PageCharts,
  all: readonly ChartSetting[],
  pointed: Pointed,
  asked: ChartAsked,
  own: Changes,
  change: (changes: Changes) => void,
): MenuEntry | null {
  const { category, entry } = pointed;
  const can = all.some(({ takes }) => takes.is === 'mark' && takes.mark === 'compare');
  const { categories } = asked.data;
  const here = category === undefined ? undefined : categories[category];
  if (!can || pointed.part !== 'shape' || category === undefined || !here) return null;
  // Of a stack the whole is compared, and only one to 100% has nothing but its parts.
  const of = valueIn(asked, own, 'stack') === 'stacked' ? undefined : entry;
  const at = pointName(asked, category, of)!;
  const series = / of "(?:[^"\\]|\\.)*"$/.exec(at)?.[0] ?? '';
  const marks = marksIn(asked, own);
  const arrows = marks.filter(({ line }) => line.startsWith('compare ')).length;
  const make = (id: string, title: string, from: string, to: string): Command => {
    const { line, about } = charts.mark(`compare ${from} to ${to}`);
    const there = marks.find((one) => {
      try {
        const known = charts.mark(one.line);
        return known.kind === 'compare' && known.about.replace(HOW, '') === about;
      } catch {
        return false;
      }
    });
    return {
      ...offer(id, title, () =>
        change(
          there ? { [`marks.${there.id}`]: undefined } : { [`marks.${markId(line, marks)}`]: line },
        ),
      ),
      checked: !!there,
      enabled: !!there || arrows < MOST_ARROWS,
    };
  };
  const inTime = here.order !== undefined;
  const rules = ['first', 'last', 'highest', 'lowest'].map((rule) => {
    const isLater = inTime && rule === 'last';
    const other = rule + series;
    const [from, to] = isLater ? [at, other] : [other, at];
    return make(`compare.${rule}`, rule.charAt(0).toUpperCase() + rule.slice(1), from, to);
  });
  const others = categories.flatMap((one, i): Command[] => {
    if (i === category || one.total) return [];
    const other = pointName(asked, i, of)!;
    const isLater = inTime && one.order !== undefined && one.order > here.order!;
    const [from, to] = isLater ? [at, other] : [other, at];
    return [make(`compare.at.${i}`, one.text, from, to)];
  });
  return {
    id: 'mark.compare',
    title: 'Compare with',
    within: [rules, others.length <= MOST_LISTED ? others : []],
  };
}

/** How an arrow says its difference, at the end of its line. */
export const HOW = / as (percent|amount|yearly)$/;
