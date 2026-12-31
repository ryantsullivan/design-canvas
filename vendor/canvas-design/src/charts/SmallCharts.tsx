// One small chart for each value of a field: the same chart again and again, with one scale and one legend, so that a
// look across them compares them.
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ChartAsked, Drawing, PageCharts, Spans } from './index';
import { ChartView, Legend, type ChartViewProps } from './ChartView';
import { useChartLook } from './look';
import type { Scale } from './scales';
import { useSize } from './useSize';

export interface SmallChart {
  /** What it is about, above it: `North`. */
  name: string;
  asked: ChartAsked;
}

export interface SmallChartsProps extends Pick<
  ChartViewProps,
  'label' | 'onMarks' | 'hasParts' | 'onPart' | 'measure'
> {
  charts: PageCharts;
  /** All with the same settings and series. Keep it the same while the charts are. */
  all: readonly SmallChart[];
  pickHint?: (chart: number, category: number) => string | null;
  onPick?: (chart: number, category: number, add: boolean) => void;
  isPicked?: (chart: number, category: number) => boolean;
  /** The number of the first category of a chart, for a page that counts them through. It is on the chart as `data-first`. */
  firstOf?: (chart: number) => number;
  /** The scale that they share with other charts of the page. */
  scale?: Scale | undefined;
  /** What stands under them all in place of their notes. */
  under?: (notes: string[]) => ReactNode;
}

/** The name above each. */
const HEAD = 20;
const GAP = { x: 16, y: 8 };
/** Below this a chart is only its marks. */
const LEAST = { width: 130, height: 72 };
/** How much wider than high one looks best. */
const SHAPE = 2;

/** How many stand in a row, so that each comes closest to a good shape and none is too narrow while there is room. */
export function columnsFor(count: number, width: number, height: number): number {
  let [best, least] = [1, Infinity];
  for (let columns = 1; columns <= Math.min(count, 12); columns++) {
    const rows = Math.ceil(count / columns);
    const wide = (width - GAP.x * (columns - 1)) / columns;
    if (columns > 1 && wide < LEAST.width) break;
    const high = Math.max((height - GAP.y * (rows - 1)) / rows - HEAD, LEAST.height);
    const over = (rows * (high + HEAD) + GAP.y * (rows - 1)) / height;
    // An empty place at the end is less of a loss than charts that somebody has to scroll to.
    const empty = (rows * columns - count) / count;
    const off = Math.abs(Math.log(wide / high / SHAPE)) + empty + (over > 1.01 ? 2 * over : 0);
    if (off < least) [best, least] = [columns, off];
  }
  return best;
}

type Group = Record<string, unknown> | undefined;
const settingOf = ({ chart, base }: ChartAsked, group: string, name: string): unknown =>
  (chart as Record<string, Group>)?.[group]?.[name] ??
  (base as Record<string, Group>)?.[group]?.[name];

/** The same chart without what stands once beside them all. */
function alone({ chart, ...asked }: ChartAsked): ChartAsked {
  const own = { ...chart } as Record<string, Group>;
  delete own.subtitle;
  delete own.source;
  const atEnds = settingOf({ chart, ...asked }, 'legend', 'place') === 'ends';
  return { ...asked, chart: { ...own, ...(!atEnds && { legend: { place: 'none' } }) } };
}

/** The same without the numbers of its scale, which the first one in the row has. */
function withoutScale({ chart, ...asked }: ChartAsked): ChartAsked {
  const own = (chart ?? {}) as Record<string, Group>;
  return { ...asked, chart: { ...own, value: { grid: true, ...own.value, show: false } } };
}

const joined = (all: Drawing[]): Spans =>
  [0, 1].map((side) => {
    const own = all.flatMap(({ spans }) => (spans?.[side] ? [spans[side]] : []));
    if (!own.length) return null;
    return [Math.min(...own.map(([least]) => least)), Math.max(...own.map(([, most]) => most))];
  }) as Spans;

export function SmallCharts(props: SmallChartsProps) {
  const { charts, all, label, measure, under, hasParts, onPart, isPicked } = props;
  const look = useChartLook();
  const grid = useRef<HTMLDivElement>(null);
  const size = useSize(grid, measure);
  const [pinned, setPinned] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const own = useMemo(() => all.map(({ asked }) => alone(asked)), [all]);
  const first = all[0]?.asked;
  const wanted = first && settingOf(first, 'each', 'columns');
  const columns =
    typeof wanted === 'number' && wanted >= 1
      ? Math.min(Math.round(wanted), 12)
      : size
        ? columnsFor(all.length, size.width, size.height)
        : 1;
  const rows = Math.ceil(all.length / columns);
  const width = size ? (size.width - GAP.x * (columns - 1)) / columns : 0;
  const height = size
    ? Math.max((size.height - GAP.y * (rows - 1)) / rows - HEAD, LEAST.height)
    : 0;

  /** Each by itself first: what its values reach, its names and what it has to say. */
  const drawn = useMemo((): Drawing[] => {
    if (width < 1) return [];
    return own.flatMap((asked) => {
      try {
        return charts.draw(asked, look, width, height) ?? [];
      } catch {
        // Its own place says so.
        return [];
      }
    });
  }, [charts, own, look, width, height]);
  const isShared = !first || settingOf(first, 'each', 'scale') !== 'own';
  const reach = JSON.stringify(isShared && drawn.length ? joined(drawn) : null);
  const spans = useMemo(() => (JSON.parse(reach) as Spans | null) ?? undefined, [reach]);

  // A slice can be missing in the first of them.
  const entries = [
    ...new Map(drawn.flatMap((one) => one.entries.map((entry) => [entry.name, entry]))).values(),
  ];
  const place = first && settingOf(first, 'legend', 'place');
  const side =
    entries.length < 2 || place === 'none' || place === 'ends' || !hasNames(first)
      ? 'none'
      : place === 'top' || place === 'right'
        ? place
        : 'bottom';
  // With one scale it is enough to have it once in a row, and the others have more room.
  const axis =
    isShared && columns > 1
      ? drawn[0]?.parts?.find((one) => one.part === 'value' && one.height > one.width)
      : undefined;
  const wide = axis && width > axis.width * 2 ? axis.x + axis.width : 0;
  const bare = useMemo(() => (wide ? own.map(withoutScale) : own), [own, wide]);
  const isAnyPicked =
    !!isPicked &&
    all.some(({ asked }, i) => asked.data.categories.some((_, category) => isPicked(i, category)));
  const at = pointed ?? pinned;
  const notes = [...new Set(drawn.flatMap((one) => one.notes))];
  const text = (group: 'subtitle' | 'source') => {
    const words = (first?.chart as Record<string, unknown>)?.[group];
    return typeof words === 'string' && words ? words : null;
  };
  const [subtitle, source] = [text('subtitle'), text('source')];
  return (
    <div className="dc-chart dc-charts" data-legend={side}>
      {subtitle && <p className="dc-chart-subtitle">{subtitle}</p>}
      {side !== 'none' && (
        <Legend {...{ entries, pinned, hasParts, onPart }} onPin={setPinned} onPoint={setPointed} />
      )}
      <div className="dc-chart-plot">
        <div
          ref={grid}
          className="dc-charts-all"
          style={{
            // The plots are as wide as each other, and the first has its scale beside it.
            gridTemplateColumns: wide
              ? `minmax(0, ${width + wide - wide / columns}px) repeat(${columns - 1}, minmax(0, 1fr))`
              : `repeat(${columns}, minmax(0, 1fr))`,
            gridAutoRows: `minmax(${LEAST.height + HEAD}px, 1fr)`,
          }}
        >
          {size &&
            all.map(({ name }, i) => (
              <Small
                key={i}
                {...props}
                {...{ name, spans, chart: i, asked: (i % columns ? bare : own)[i]! }}
                isBehind={isAnyPicked}
                label={label ? `${label}, ${name}` : name}
                forward={at === null ? null : (entries[at]?.name ?? null)}
              />
            ))}
        </div>
      </div>
      {under
        ? under(notes)
        : notes.length > 0 && <p className="dc-chart-notes">{notes.join(' ')}</p>}
      {source && <p className="dc-chart-source">{source}</p>}
    </div>
  );
}

/** Whether what tells its parts apart is not written beside them anyway, as the names of a funnel are. */
const hasNames = (asked: ChartAsked | undefined) => asked?.kind !== 'funnel';

const NOTHING = () => null;

function Small({
  name,
  chart,
  asked,
  spans,
  scale,
  charts,
  pickHint,
  onPick,
  isPicked,
  firstOf,
  ...view
}: Omit<SmallChartsProps, 'all' | 'under'> & {
  name: string;
  chart: number;
  asked: ChartAsked;
  spans: Spans | undefined;
  forward: string | null;
  isBehind: boolean;
}) {
  const draw = useCallback<ChartViewProps['draw']>(
    (look, width, height, more) => {
      const drawing = charts.draw(asked, look, width, height, {
        ...more,
        ...(spans && { spans }),
        ...(scale && { scale }),
      });
      if (!drawing) throw new Error('This version cannot show it yet.');
      return drawing;
    },
    [charts, asked, spans, scale],
  );
  const { label, onMarks, hasParts, onPart, measure, forward, isBehind } = view;
  return (
    <div className="dc-charts-one" data-first={firstOf?.(chart)}>
      <h3 title={name}>{name}</h3>
      <ChartView
        {...{ draw, label, onMarks, hasParts, onPart, measure, forward, isBehind }}
        under={NOTHING}
        {...(pickHint && { pickHint: (category) => pickHint(chart, category) })}
        {...(onPick && { onPick: (category, add) => onPick(chart, category, add) })}
        {...(isPicked && { isPicked: (category) => isPicked(chart, category) })}
      />
    </div>
  );
}
