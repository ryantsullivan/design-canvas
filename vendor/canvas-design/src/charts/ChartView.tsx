import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { ChartLook, Drawing, Spot, Stands } from './index';
import { useChartLook } from './look';
import { partAt, type Pointed } from './settings';
import { useSize, type Size } from './useSize';

export interface ChartViewProps {
  /**
   * Draws it, at once. Drawn again when this function, the size or the look of the page changes, so keep it the same
   * while the chart is. An error's message is shown in place of the picture. Hand `more` on to `PageCharts.draw`: the
   * place of the legend goes by it.
   */
  draw: (look: ChartLook, width: number, height: number, more: { room: Size }) => Drawing;
  /** What a screen reader calls it. Without it, the chart's own words. */
  label?: string;
  /** Shows the values as a table instead. */
  asTable?: boolean;
  /** Shows the chart's title as well. */
  titled?: boolean;
  /** What a click on a mark of this category does, if anything, as a short sentence. */
  pickHint?: (category: number) => string | null;
  /** `add` is a click with Ctrl or Command held, which picks one more. */
  onPick?: (category: number, add: boolean) => void;
  /** A click picks only on a mark, and not beside it, for a page where a click on the chart also selects it. */
  onMarks?: boolean;
  /** Whether a filter picks this category now. The others step back. */
  isPicked?: (category: number) => boolean;
  /** Whether something is picked in another chart that this one stands beside, so that all of this one steps back. */
  isBehind?: boolean;
  /** Whether a click is about the part under it now, such as an axis: where the chart is being edited, and selected. */
  hasParts?: () => boolean;
  /** Such a click. One that picks a mark is not one. */
  onPart?: (pointed: Pointed) => void;
  /** What stands under the picture in place of its notes. */
  under?: (drawing: Drawing) => ReactNode;
  /** The series that comes forward, by its name, where a legend beside several charts says which. */
  forward?: string | null;
  /** Changes when the chart must be measured at once, as for printing. */
  measure?: unknown;
}

/** A chart, with its legend and what the pointer or the arrow keys rest on. */
export function ChartView(props: ChartViewProps) {
  const { isBehind } = props;
  const { draw, label, asTable, titled, measure, isPicked, under, hasParts, onPart, forward } =
    props;
  const look = useChartLook();
  const plot = useRef<HTMLDivElement>(null);
  const size = useSize(plot, measure);
  const all = useRef<HTMLDivElement>(null);
  const room = useSize(all, measure);
  const drawn = useMemo((): Drawing | string | null => {
    if (!size || !room || size.width < 1) return null;
    try {
      // Without room for a picture there are still its words, which must not come and go with it.
      return draw(look, size.width, Math.max(size.height, 1), { room });
    } catch (why) {
      return why instanceof Error ? why.message : 'This chart cannot be drawn.';
    }
  }, [draw, look, size, room]);
  const drawing = drawn && typeof drawn === 'object' ? drawn : null;
  const [pinned, setPinned] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const alone = pointed ?? pinned;
  // A slice is a series of its own. Categories along an axis are covered where they stand.
  const slice = drawing?.nearest ? null : drawing?.spots.find((spot) => isOf(isPicked, spot));
  const called =
    forward == null ? -1 : (drawing?.entries.findIndex((one) => one.name === forward) ?? -1);
  const first = (called < 0 ? null : called) ?? alone ?? slice?.values[0]?.entry ?? null;
  const only = first !== null && first < (drawing?.entries.length ?? 0) ? first : null;

  // Categories along an axis are covered where they stand, and slices have no place of their own.
  const isAllBack = !!isBehind && !!drawing && !drawing.nearest && !slice;

  // One series comes forward and the others step back, in the picture that is there.
  useLayoutEffect(() => {
    for (const mark of plot.current?.querySelectorAll<SVGGElement>('[data-entry]') ?? [])
      mark.classList.toggle(
        'dc-chart-back',
        only === null ? isAllBack : mark.dataset.entry !== String(only),
      );
  }, [only, isAllBack, drawing]);

  const side = drawing?.legend ?? 'none';
  return (
    <div
      ref={all}
      className="dc-chart"
      data-legend={asTable ? 'none' : side}
      data-right={(!asTable && !drawing?.title && isScaled(drawing)) || undefined}
    >
      {titled && drawing?.title && <h2 className="dc-chart-title">{drawing.title}</h2>}
      {drawing?.subtitle && <p className="dc-chart-subtitle">{drawing.subtitle}</p>}
      {drawing && side !== 'none' && !asTable && (
        <Legend
          entries={drawing.entries}
          pinned={pinned}
          {...{ hasParts, onPart }}
          onPin={setPinned}
          onPoint={setPointed}
        />
      )}
      <div className="dc-chart-plot" ref={plot} hidden={asTable && drawing !== null}>
        {typeof drawn === 'string' && <p className="dc-chart-state">{drawn}</p>}
        {drawing && <Picture {...props} drawing={drawing} label={label ?? drawing.alt} />}
      </div>
      {asTable && drawing && <Values drawing={drawing} label={label ?? drawing.alt} />}
      {drawing && under?.(drawing)}
      {drawing && !under && drawing.notes.length > 0 && (
        <p className="dc-chart-notes">{drawing.notes.join(' ')}</p>
      )}
      {drawing?.source && <p className="dc-chart-source">{drawing.source}</p>}
    </div>
  );
}

/** The names of the series, as buttons that bring one of them forward. */
export function Legend({
  entries,
  pinned,
  onPin,
  onPoint,
  hasParts,
  onPart,
}: Pick<ChartViewProps, 'hasParts' | 'onPart'> & {
  entries: Drawing['entries'];
  pinned: number | null;
  onPin: (entry: number | null) => void;
  onPoint: (entry: number | null) => void;
}) {
  return (
    <ul
      className="dc-chart-legend"
      aria-label="Legend"
      data-own-pointer
      onClick={(e) => {
        // Its names are buttons of their own, which bring one series forward.
        if ((e.target as Element).closest('button') || !hasParts?.()) return;
        onPart?.(partAt(e.target as Element, e.clientX, e.clientY)!);
      }}
    >
      {entries.map((entry, at) => (
        <li key={at}>
          <button
            type="button"
            aria-pressed={pinned === at}
            onClick={() => onPin(pinned === at ? null : at)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && onPoint(at)}
            onPointerLeave={() => onPoint(null)}
          >
            <Swatch color={entry.color} mark={entry.mark} />
            {entry.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A subtotal is worked out from the bars before it, so it is no category that can be picked. */
const isOf = (isPicked: ChartViewProps['isPicked'], spot: Spot) =>
  !spot.made && isPicked?.(spot.index) === true;

/** What the callouts of a category say, when the picture had no room for all of it. */
const unsaid = (drawing: Drawing, spot: Spot) =>
  drawing.callouts
    .filter((callout) => !spot.made && !callout.full && callout.index === spot.index)
    .map((callout) => callout.text);

/** Whether something stands to the right of the plot, such as the numbers of a second scale. */
const isScaled = (drawing: Drawing | null) =>
  !!drawing?.nearest &&
  drawing.width - Math.max(...drawing.spots.map((spot) => spot.x + spot.width)) > 24;

function Swatch({ color, mark }: { color: string; mark: string }) {
  return (
    <span className="dc-chart-swatch" data-mark={mark} style={{ background: color }} aria-hidden />
  );
}

interface Resting {
  at: number;
  by: 'pointer' | 'keys';
  /** The pointer is on a mark of it, or as good as. */
  isOn: boolean;
}

/** So far from a point of a line, or from the end of a short bar, a click still means it. */
const NEAR = 14;

const drawings = new WeakMap<Element, Drawing>();
/** What is drawn in a picture of the page, a `.dc-chart-picture`: for whatever reads or uses a page by itself. */
export const drawingOf = (picture: Element): Drawing | undefined => drawings.get(picture);

function Picture({
  drawing,
  label,
  pickHint,
  onPick,
  onMarks,
  isPicked,
  isBehind,
  hasParts,
  onPart,
}: ChartViewProps & { drawing: Drawing; label: string }) {
  const [rest, setRest] = useState<Resting | null>(null);
  const help = useId();
  // A finger has no way to rest on a mark first, so its first tap only shows the values.
  const seen = useRef(true);
  /** Whether the press began while its parts could be clicked. The one that selects a chart does no more. */
  const canPart = useRef(false);
  const [over, setOver] = useState<Stands | null>(null);
  const { spots, entries } = drawing;
  const at = rest && rest.at < spots.length ? rest.at : null;
  const spot = at === null ? null : spots[at]!;
  const byKeys = rest?.by === 'keys';
  const canPick = spot && !spot.made && (!onMarks || rest!.isOn);
  const hint = canPick ? pickHint?.(spot.index) : null;
  // Categories stand side by side, or lie over each other. The points of a scatter chart do neither.
  const [one] = spots;
  const stands = spots.every((s) => s.y === one!.y && s.height === one!.height);
  const lies = !stands && spots.every((s) => s.x === one!.x && s.width === one!.width);
  const picked = drawing.nearest && (isBehind || spots.some((spot) => isOf(isPicked, spot)));

  const picture = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => void drawings.set(picture.current!, drawing), [drawing]);
  // A touch elsewhere puts the words away, as a mouse does by leaving.
  useEffect(() => {
    if (at === null) return;
    const away = (e: Event) => {
      if (!picture.current?.contains(e.target as Node)) setRest(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [at]);

  const point = (e: PointerEvent<HTMLDivElement>): number | null => {
    const box = e.currentTarget.getBoundingClientRect();
    // A slice is whatever the pointer is on, however it is bent.
    const on = e.target instanceof Element && e.target.closest<SVGGElement>('[data-entry]');
    const slice = on && !drawing.nearest && entries[0]?.mark === 'box';
    const part = hasParts?.() ? partOf(drawing, e, on) : null;
    setOver(part);
    if (part) {
      setRest(null);
      return null;
    }
    const found = slice
      ? Number(on.dataset.entry)
      : nearest(drawing, e.clientX - box.left, e.clientY - box.top);
    if (found === null) {
      setRest(null);
      return null;
    }
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    const isNear = spots[found]!.values.some(
      ({ at }) => at && Math.hypot(at[0] - x, at[1] - y) <= NEAR,
    );
    const isLine = on && entries[Number(on.dataset.entry)]?.mark === 'line';
    setRest({ at: found, by: 'pointer', isOn: isNear || (!!on && !isLine) });
    return found;
  };
  const keys = (e: KeyboardEvent) => {
    const last = spots.length - 1;
    const isPress = e.key === 'Enter' || e.key === ' ';
    if (last < 0 || e.altKey || ((e.ctrlKey || e.metaKey) && !isPress)) return;
    const to = {
      ArrowRight: at === null ? 0 : Math.min(at + 1, last),
      ArrowDown: at === null ? 0 : Math.min(at + 1, last),
      ArrowLeft: at === null ? last : Math.max(at - 1, 0),
      ArrowUp: at === null ? last : Math.max(at - 1, 0),
      Home: 0,
      End: last,
    }[e.key];
    if (to !== undefined) setRest({ at: to, by: 'keys', isOn: true });
    else if (e.key === 'Escape' && spot) {
      setRest(null);
      // Words that the pointer opened are not what somebody means to close.
      if (!byKeys) return;
    } else if (isPress && spot && hint) onPick?.(spot.index, e.ctrlKey || e.metaKey);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      ref={picture}
      className="dc-chart-picture"
      role="group"
      aria-roledescription="chart"
      aria-label={label}
      aria-describedby={help}
      tabIndex={0}
      data-pick={hint ? '' : undefined}
      // What a menu that opens here is about.
      data-spot={spot?.made ? undefined : spot?.index}
      data-keys={byKeys && spot ? '' : undefined}
      data-part={over ? over.part : undefined}
      data-said={spot ? spoken(drawing, spot) : undefined}
      onPointerMove={point}
      onPointerDown={(e) => {
        const was = at;
        canPart.current = !!hasParts?.();
        const now = point(e);
        seen.current = e.pointerType === 'mouse' || was === now;
      }}
      onPointerLeave={(e) => {
        setOver(null);
        if (e.pointerType === 'mouse') setRest(null);
      }}
      onClick={(e) => {
        if (canPart.current && !hint && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
          const pointed = partAt(e.target as Element, e.clientX, e.clientY);
          if (pointed) onPart?.(pointed);
          return;
        }
        if (spot && hint && seen.current && !e.shiftKey)
          onPick?.(spot.index, e.ctrlKey || e.metaKey);
      }}
      onKeyDown={keys}
      onBlur={() => setRest(null)}
    >
      {/* Our own drawing: the text in it is escaped where it is made. */}
      <div className="dc-chart-svg" aria-hidden dangerouslySetInnerHTML={{ __html: drawing.svg }} />
      {picked && (stands || lies) && (
        <svg className="dc-chart-veil" width={drawing.width} height={drawing.height} aria-hidden>
          {spots
            .filter((spot) => !isOf(isPicked, spot))
            .map(({ index, x, y, width, height }) => (
              // The values of bars that lie down can stand past the plot.
              <rect
                key={index}
                x={x}
                y={y}
                width={lies ? drawing.width - x : width}
                height={height}
              />
            ))}
        </svg>
      )}
      {picked && !stands && !lies && (
        <svg className="dc-chart-rings" width={drawing.width} height={drawing.height} aria-hidden>
          {spots
            .filter((spot) => isOf(isPicked, spot) && spot.values[0]?.at)
            .map(({ index, values }) => (
              <circle key={index} cx={values[0]!.at![0]} cy={values[0]!.at![1]} r={8} />
            ))}
        </svg>
      )}
      <span id={help} className="dc-sr-only">
        {drawing.alt !== label && `${drawing.alt.replace(/[.\s]*$/, '')}. `}
        Use the arrow keys to read its values.
      </span>
      {over && (
        <svg className="dc-chart-part" width={drawing.width} height={drawing.height} aria-hidden>
          <rect x={over.x} y={over.y} width={over.width} height={over.height} rx={3} />
        </svg>
      )}
      {spot && <Rest drawing={drawing} spot={spot} hint={hint ?? null} />}
      <span className="dc-sr-only" role="status">
        {spot &&
          byKeys &&
          [spoken(drawing, spot), hint && `${hint} with Enter.`].filter(Boolean).join('. ')}
      </span>
    </div>
  );
}

/** The part under the pointer that has settings of its own. A value on its mark belongs to the mark. */
function partOf(drawing: Drawing, e: PointerEvent<HTMLElement>, on: Element | null | false) {
  const box = e.currentTarget.getBoundingClientRect();
  const [x, y] = [e.clientX - box.left, e.clientY - box.top];
  const found = [...(drawing.parts ?? [])]
    .reverse()
    .find((one) => x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height);
  return found && !(on && found.part === 'label') ? found : null;
}

function spoken(drawing: Drawing, spot: Spot): string {
  const values = spot.values.map((value) => {
    const name = value.name ?? drawing.entries[value.entry]?.name;
    const text = value.share ? `${value.text}, ${value.share}` : value.text;
    return name && name !== spot.label ? `${name} ${text}` : text;
  });
  return [spot.label, ...values, ...unsaid(drawing, spot)].filter(Boolean).join(', ');
}

/** The spot under a point, or the closest one when the chart takes a pointer anywhere. */
export function nearest(drawing: Pick<Drawing, 'spots' | 'nearest'>, x: number, y: number) {
  let found: number | null = null;
  let best = Infinity;
  drawing.spots.forEach((spot, at) => {
    const gap = (from: number, size: number, to: number) =>
      Math.max(from - to, 0, to - from - size);
    const away = Math.hypot(gap(spot.x, spot.width, x), gap(spot.y, spot.height, y));
    if (away > 0 && !drawing.nearest) return;
    // Where areas lie over each other, the one whose middle is closest.
    const middle = Math.hypot(spot.x + spot.width / 2 - x, spot.y + spot.height / 2 - y);
    const score = away * 1e4 + middle;
    if (score < best) [best, found] = [score, at];
  });
  return found as number | null;
}

/** The line and dots on the picture, and the words beside them. */
function Rest({ drawing, spot, hint }: { drawing: Drawing; spot: Spot; hint: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const marks = spot.values.filter((value) => value.at);
  const line =
    drawing.nearest && marks.some((value) => drawing.entries[value.entry]?.mark === 'line');
  const x = marks[0]?.at?.[0] ?? spot.x + spot.width / 2;
  useLayoutEffect(() => {
    const words = box.current!;
    const { offsetWidth: width, offsetHeight: height } = words;
    // Beside the marks, on the side with room, and never past the edges.
    const right = x + 12 + width <= drawing.width;
    const left = right ? x + 12 : Math.max(x - 12 - width, 0);
    const ys = marks.map((value) => value.at![1]);
    const middle = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : spot.y + spot.height / 2;
    const top = Math.max(0, Math.min(middle - height / 2, drawing.height - height));
    words.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  });
  return (
    <>
      <svg className="dc-chart-over" width={drawing.width} height={drawing.height} aria-hidden>
        {line && <line x1={x} x2={x} y1={spot.y} y2={spot.y + spot.height} />}
        {marks
          .filter((value) => drawing.entries[value.entry]?.mark !== 'box')
          .map((value, i) => (
            <circle
              key={i}
              cx={value.at![0]}
              cy={value.at![1]}
              r={4.5}
              fill={drawing.entries[value.entry]!.color}
            />
          ))}
      </svg>
      <div className="dc-chart-tip" ref={box} aria-hidden>
        <strong>{spot.label}</strong>
        <table>
          <tbody>
            {spot.values.map((value, i) => {
              const entry = drawing.entries[value.entry];
              const name = value.name ?? entry?.name;
              return (
                <tr key={i}>
                  <td>
                    {entry && !value.name && (
                      <Swatch color={value.color ?? entry.color} mark={entry.mark} />
                    )}
                  </td>
                  <td>{name !== spot.label && name}</td>
                  <td>{value.text}</td>
                  {value.share && <td>{value.share}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {unsaid(drawing, spot).map((words, i) => (
          <p key={i}>{words}</p>
        ))}
        {hint && <em>{hint}</em>}
      </div>
    </>
  );
}

/** The values as a table, for whoever would rather read them. */
function Values({ drawing, label }: { drawing: Drawing; label: string }) {
  const { entries, spots } = drawing;
  // A pie has one value at each spot, and its names are the labels already.
  const slices = spots.every(
    (s) => s.values.length === 1 && entries[s.values[0]!.entry]?.name === s.label,
  );
  // The points of a scatter chart name each of their numbers.
  const named = spots[0]?.values.every((value) => value.name) === true;
  const columns = slices
    ? ['Value']
    : named
      ? spots[0]!.values.map((value) => value.name!)
      : entries.map((entry) => entry.name);
  const shares = slices && spots.some((s) => s.values[0]!.share);
  return (
    <div
      className="dc-chart-scroll"
      tabIndex={0}
      role="group"
      aria-label={`${label}, values`}
      // So that whatever moves the chart leaves these to be scrolled and selected.
      data-own-pointer
    >
      <table className="dc-chart-table">
        <thead>
          <tr>
            <td />
            {columns.map((name, i) => (
              <th key={i} scope="col" data-number="">
                {name}
              </th>
            ))}
            {shares && (
              <th scope="col" data-number="">
                Share
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {spots.map((spot, i) => (
            <tr key={i}>
              <th scope="row">{spot.label}</th>
              {columns.map((_, at) => {
                const value = slices
                  ? spot.values[0]
                  : named
                    ? spot.values[at]
                    : spot.values.find((v) => v.entry === at);
                return (
                  <td key={at} data-number="">
                    {value?.text}
                  </td>
                );
              })}
              {shares && <td data-number="">{spot.values[0]!.share}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {drawing.skipped > 0 && (
        <p className="dc-chart-state">{drawing.skipped.toLocaleString()} more are in between.</p>
      )}
    </div>
  );
}
