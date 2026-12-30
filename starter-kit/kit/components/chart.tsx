import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { cx } from './lib';

export interface ChartSeries {
  /** The field of each row that holds the numbers. */
  key: string;
  /** The name shown in the legend. */
  label: string;
}

/** One row of data: the category under `x`, and a number for each series. */
export type ChartRow = Record<string, string | number | null>;

interface ChartProps extends Omit<ComponentProps<'figure'>, 'children'> {
  /** The rows, in the order to draw them. */
  data: ChartRow[];
  /** The field that names each row, such as "month". */
  x: string;
  /** What to draw, up to six. Colors follow this order. */
  series: ChartSeries[];
  /** What the chart shows, for screen readers. */
  label: string;
  /** In pixels. @default 240 */
  height?: number;
  /** How numbers are written. @default "number" */
  format?: 'number' | 'percent' | 'usd' | 'eur' | 'gbp';
}

export interface BarChartProps extends ChartProps {
  /** Puts series on top of each other when they add up to a whole. @default false */
  stacked?: boolean;
}
export interface LineChartProps extends ChartProps {
  /** Fills under the line with a light wash. Best with one series. @default false */
  area?: boolean;
}

const MARGIN = { top: 12, right: 12, bottom: 28 };
const color = (i: number) => `var(--color-chart-${(i % 6) + 1})`;
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** How many decimals a step needs to be written exactly. */
export function decimals(step: number): number {
  for (let d = 0; d < 20; d++) {
    const scaled = step * 10 ** d;
    const whole = Math.round(scaled);
    if (whole !== 0 && Math.abs(scaled - whole) < 1e-6 * scaled) return d;
  }
  return 20;
}

/** Writes numbers with enough decimals to tell values `step` apart. */
export function formatter(
  format: ChartProps['format'],
  compact: boolean,
  step = 1,
): (n: number) => string {
  const digits = decimals(format === 'percent' ? step * 100 : step);
  const options: Intl.NumberFormatOptions =
    format === 'percent'
      ? { style: 'percent', maximumFractionDigits: Math.max(1, digits) }
      : format && format !== 'number'
        ? {
            style: 'currency',
            currency: format.toUpperCase(),
            ...(compact
              ? { maximumFractionDigits: 1, minimumFractionDigits: 0 }
              : // Whole amounts stay short; the rest show their cents, as $960.50.
                {
                  maximumFractionDigits: Math.max(2, digits),
                  trailingZeroDisplay: 'stripIfInteger',
                }),
          }
        : { maximumFractionDigits: Math.max(2, digits) };
  const f = new Intl.NumberFormat('en-US', compact ? { ...options, notation: 'compact' } : options);
  return (n) => f.format(n);
}

/** Clean axis steps that cover the data and always include zero. */
export function axisTicks(low: number, high: number, about = 4): number[] {
  const min = Math.min(0, low);
  const max = Math.max(0, high);
  const span = max - min || 1;
  const rough = span / about;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const first = Math.floor(min / step + 1e-9);
  const last = Math.max(first + 1, Math.ceil(max / step - 1e-9));
  return Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
}

function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => el.clientWidth && setWidth(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A path for a bar with rounded corners only at its data end. */
function barPath(x: number, zero: number, w: number, end: number, rounded: boolean): string {
  const h = Math.abs(zero - end);
  const r = rounded ? Math.min(4, w / 2, h) : 0;
  const up = end <= zero ? 1 : -1;
  return `M${x} ${zero}V${end + up * r}Q${x} ${end} ${x + r} ${end}H${x + w - r}Q${x + w} ${end} ${x + w} ${end + up * r}V${zero}Z`;
}

interface Frame {
  plot: { left: number; width: number; top: number; bottom: number };
  y: (n: number) => number;
  /** The middle of a row's slot, and the slot's width. */
  slot: (i: number) => number;
  band: number;
  active: number | null;
}

/** Axes, legend, tooltip and the table for screen readers; `draw` puts the marks inside. */
function Chart({
  data,
  x,
  series,
  label,
  height = 240,
  format,
  low,
  high,
  edge,
  draw,
  className,
  ...rest
}: ChartProps & { low: number; high: number; edge: boolean; draw: (f: Frame) => ReactNode }) {
  const [ref, width] = useWidth(480);
  const [active, setActive] = useState<number | null>(null);
  const ticks = axisTicks(low, high);
  const largest = Math.max(...ticks.map(Math.abs));
  const step = ticks[1]! - ticks[0]!;
  const short = formatter(format, largest >= 10_000, step);
  // A value may sit anywhere between two ticks, so it is written more finely than they are.
  const full = formatter(format, false, step < 1 ? step / 100 : 1);
  const left = Math.max(...ticks.map((t) => short(t).length)) * 6.8 + 12;
  const plot = {
    left,
    width: Math.max(1, width - left - MARGIN.right),
    top: MARGIN.top,
    bottom: height - MARGIN.bottom,
  };
  const [min, max] = [ticks[0]!, ticks[ticks.length - 1]!];
  const y = (n: number) => plot.bottom - ((n - min) / (max - min)) * (plot.bottom - plot.top);
  const inset = edge ? 6 : 0;
  const band = edge
    ? (plot.width - 2 * inset) / Math.max(1, data.length - 1)
    : plot.width / Math.max(1, data.length);
  const slot = (i: number) => (edge ? plot.left + inset + i * band : plot.left + (i + 0.5) * band);
  const longest = Math.max(1, ...data.map((d) => String(d[x]).length)) * 6.6 + 12;
  const every = Math.max(1, Math.ceil(longest / band));
  const names = data.map((d) => String(d[x]));
  const point = (clientX: number, box: DOMRect) => {
    const at = (clientX - box.left - (edge ? plot.left + inset - band / 2 : plot.left)) / band;
    setActive(Math.min(data.length - 1, Math.max(0, Math.floor(at))));
  };
  const row = active === null ? undefined : data[active];

  return (
    <figure className={cx('k-chart', className)} {...rest}>
      {series.length > 1 && (
        <ul className="k-chart-legend" aria-hidden="true">
          {series.map((s, i) => (
            <li key={s.key}>
              <span className="k-chart-key" style={{ background: color(i) }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div
        ref={ref}
        className="k-chart-plot"
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-label={`${label}. Use the arrow keys to read the values.`}
        onPointerMove={(e) => point(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const move = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!move) return;
          e.preventDefault();
          setActive((a) =>
            a === null
              ? move > 0
                ? 0
                : data.length - 1
              : Math.min(data.length - 1, Math.max(0, a + move)),
          );
        }}
      >
        <svg width={width} height={height} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line
                className={t === 0 ? 'k-chart-zero' : 'k-chart-line'}
                x1={plot.left}
                x2={plot.left + plot.width}
                y1={y(t)}
                y2={y(t)}
              />
              <text
                className="k-chart-tick"
                x={plot.left - 8}
                y={y(t)}
                dy="0.32em"
                textAnchor="end"
              >
                {short(t)}
              </text>
            </g>
          ))}
          {names.map((n, i) =>
            i % every === 0 ? (
              <text
                key={i}
                className="k-chart-tick"
                x={slot(i)}
                y={height - 8}
                textAnchor={
                  edge && i === 0 ? 'start' : edge && i === names.length - 1 ? 'end' : 'middle'
                }
              >
                {n}
              </text>
            ) : null,
          )}
          {data.length > 0 && draw({ plot, y, slot, band, active })}
        </svg>
        {row && active !== null && (
          <div
            className="k-chart-tooltip"
            role="status"
            data-side={slot(active) > width / 2 ? 'left' : 'right'}
            style={{ left: slot(active) }}
          >
            <strong>{names[active]}</strong>
            {series.map((s, i) => {
              const v = number(row[s.key]);
              return (
                <span key={s.key}>
                  <span className="k-chart-key" style={{ background: color(i) }} />
                  <span className="k-chart-name">{s.label}</span>
                  <b>{v === null ? 'No data' : full(v)}</b>
                </span>
              );
            })}
          </div>
        )}
      </div>
      {/* A table itself never gets lower than its rows, and would make a page longer than it looks. */}
      <div className="k-visually-hidden">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{x}</th>
              {series.map((s) => (
                <th key={s.key} scope="col">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={i}>
                <th scope="row">{names[i]}</th>
                {series.map((s) => {
                  const v = number(d[s.key]);
                  return <td key={s.key}>{v === null ? 'No data' : full(v)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

const values = (data: ChartRow[], series: ChartSeries[]) =>
  data.flatMap((d) => series.map((s) => number(d[s.key]) ?? 0));

/** Compares amounts across categories or periods. */
export function BarChart({ stacked, ...props }: BarChartProps) {
  const { data, series } = props;
  // Values below zero stack downwards from the baseline, the rest upwards.
  const sums = data.map((d) => {
    const row = series.map((s) => number(d[s.key]) ?? 0);
    return [
      row.filter((v) => v < 0).reduce((a, b) => a + b, 0),
      row.filter((v) => v > 0).reduce((a, b) => a + b, 0),
    ] as const;
  });
  const all = stacked ? sums.flat() : values(data, series);
  return (
    <Chart
      {...props}
      low={Math.min(0, ...all)}
      high={Math.max(0, ...all)}
      edge={false}
      draw={({ y, slot, band, active }) => {
        const bars = stacked ? 1 : series.length;
        const w = Math.max(2, Math.min(24, (band * 0.7 - 2 * (bars - 1)) / bars));
        const group = w * bars + 2 * (bars - 1);
        return data.map((d, i) => {
          const base = { up: 0, down: 0 };
          return (
            <g key={i} opacity={active === null || active === i ? 1 : 0.45}>
              {series.map((s, j) => {
                const v = number(d[s.key]);
                if (!v) return null;
                if (!stacked) {
                  return (
                    <path
                      key={s.key}
                      fill={color(j)}
                      d={barPath(slot(i) - group / 2 + j * (w + 2), y(0), w, y(v), true)}
                    />
                  );
                }
                const side = v > 0 ? 'up' : 'down';
                const from = base[side];
                base[side] += v;
                const last = !series.slice(j + 1).some((n) => (number(d[n.key]) ?? 0) * v > 0);
                // A 2px gap in the background color keeps neighbors apart without an outline.
                const gap = from === 0 ? 0 : v > 0 ? -2 : 2;
                const start = y(from) + gap;
                const end = y(from + v);
                if ((v > 0 && end >= start) || (v < 0 && end <= start)) return null;
                return (
                  <path
                    key={s.key}
                    fill={color(j)}
                    d={barPath(slot(i) - w / 2, start, w, end, last)}
                  />
                );
              })}
            </g>
          );
        });
      }}
    />
  );
}

/** Shows how something changes over time. A missing value leaves a gap. */
export function LineChart({ area, ...props }: LineChartProps) {
  const { data, series } = props;
  const all = values(data, series);
  return (
    <Chart
      {...props}
      low={Math.min(0, ...all)}
      high={Math.max(0, ...all)}
      edge
      draw={({ plot, y, slot, active }) => (
        <>
          {active !== null && (
            <line
              className="k-chart-cursor"
              x1={slot(active)}
              x2={slot(active)}
              y1={plot.top}
              y2={plot.bottom}
            />
          )}
          {series.map((s, j) => {
            const runs: [number, number][][] = [];
            let run: [number, number][] | undefined;
            data.forEach((d, i) => {
              const v = number(d[s.key]);
              if (v === null) run = undefined;
              else if (run) run.push([slot(i), y(v)]);
              else runs.push((run = [[slot(i), y(v)]]));
            });
            const lastRun = runs[runs.length - 1];
            const end = lastRun?.[lastRun.length - 1];
            const at = active === null ? null : number(data[active]?.[s.key]);
            const dot =
              active === null ? end : at === null ? undefined : ([slot(active), y(at)] as const);
            return (
              <g key={s.key} style={{ color: color(j) }}>
                {runs.map((points, i) => {
                  const line = points.map(([a, b]) => `${a} ${b}`).join('L');
                  return (
                    <g key={i}>
                      {area && (
                        <path
                          className="k-chart-area"
                          d={`M${line}L${points[points.length - 1]![0]} ${y(0)}L${points[0]![0]} ${y(0)}Z`}
                        />
                      )}
                      {points.length > 1 ? (
                        <path className="k-chart-stroke" d={`M${line}`} />
                      ) : (
                        <circle cx={points[0]![0]} cy={points[0]![1]} r={2.5} fill="currentColor" />
                      )}
                    </g>
                  );
                })}
                {dot && <circle className="k-chart-dot" cx={dot[0]} cy={dot[1]} r={4} />}
              </g>
            );
          })}
        </>
      )}
    />
  );
}

export interface SparklineProps extends Omit<ComponentProps<'svg'>, 'values'> {
  /** The numbers, oldest first. */
  values: number[];
  /** What it shows, for screen readers. */
  label: string;
}
/** A line the size of a word, for the shape of a trend beside its number. */
export function Sparkline({ values, label, className, ...rest }: SparklineProps) {
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const points = values.map(
    (v, i) => `${2 + (i / Math.max(1, values.length - 1)) * 92} ${21 - ((v - low) / span) * 18}`,
  );
  const end = points[points.length - 1]?.split(' ');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 98 24"
      className={cx('k-sparkline', className)}
      {...rest}
    >
      {points.length > 0 && <path d={`M${points.join('L')}`} />}
      {end && <circle cx={end[0]} cy={end[1]} r={2.5} />}
    </svg>
  );
}

export interface SegmentedBarProps extends Omit<ComponentProps<'figure'>, 'children'> {
  /** The parts, in order. Up to six. */
  parts: { label: string; value: number }[];
  /** What the whole is, for screen readers. */
  label: string;
}
/** One whole split into its parts, with each part's share in the legend. */
export function SegmentedBar({ parts, label, className, ...rest }: SegmentedBarProps) {
  const total = parts.reduce((sum, p) => sum + p.value, 0) || 1;
  const share = (v: number) => formatter('percent', false)(v / total);
  return (
    <figure
      className={cx('k-segmented', className)}
      role="img"
      aria-label={`${label}: ${parts.map((p) => `${p.label} ${share(p.value)}`).join(', ')}`}
      {...rest}
    >
      <div className="k-segmented-bar">
        {parts.map(
          (p, i) =>
            p.value > 0 && (
              <span key={p.label} style={{ flexGrow: p.value, background: color(i) }} />
            ),
        )}
      </div>
      <ul className="k-chart-legend">
        {parts.map((p, i) => (
          <li key={p.label}>
            <span className="k-chart-key" style={{ background: color(i) }} />
            {p.label} <b>{share(p.value)}</b>
          </li>
        ))}
      </ul>
    </figure>
  );
}
