// The fields for data that is written as a list or a date: the rows of a chart, the day of a calendar.
import {
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Button, IconButton } from '@canvas/design';
import { Beside } from './BesideView';
import {
  cellIn,
  cellText,
  isDay,
  namesIn,
  namesRows,
  isWords,
  pastedCells,
  tableOf,
  withCell,
  withCells,
  withoutRow,
  withRow,
  withSeries,
  type Column,
  type Day,
  type Series,
} from './data';
import { NumberField, SelectField } from './Fields';
import type { Box } from './geometry';
import { ChevronDown, Plus, Sparkles, X } from './icons';
import { DayInput } from './DayInput';
import type { Data } from './studio';

/** As many as the kit has colors for. */
const MOST_SERIES = 6;

/** The name of a field, and what stands beside it. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dz-property">
      <span className="dz-property-label" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

/** Something that only the code can say. Claude can change that. */
export function ElsewhereField({ label, onAsk }: { label: string; onAsk: () => void }) {
  return (
    <Row label={label}>
      <button
        type="button"
        className="dz-choice"
        aria-label={`${label}: worked out by the design. Ask AI`}
        data-hint="The design works this out by itself. The AI can change how."
        onClick={onAsk}
      >
        <Sparkles size={12} aria-hidden="true" />
        <span className="dz-choice-text">Ask AI</span>
      </button>
    </Row>
  );
}

/** What a list holds and, in a chart, what is drawn of it. */
export interface Listing {
  data: Data[];
  series: Series[] | null;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 || one === 'series' ? '' : 's'}`;

/** A list as a table to type in, which opens at its field. */
export function DataField({
  name,
  label,
  data,
  chart,
  like,
  onRoom,
  onChange,
}: {
  /** Of the setting, by which a double-click finds the field. */
  name: string;
  label: string;
  data: Data[];
  /** Which field names the rows of a chart, and its series. */
  chart?: { x: string; series: Series[] };
  /** What an empty list would hold. */
  like?: Column['type'];
  /** Hears what the table takes of the page, which can be where the design shows what is typed. */
  onRoom?: (box: Box) => void;
  /** Done once the design has it. */
  onChange: (change: (now: Listing) => Listing | null) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  // What was just changed, until the design has it.
  const [own, setOwn] = useState<Listing | null>(null);
  const waiting = useRef(0);
  const now: Listing = own ?? { data, series: chart?.series ?? null };
  const latest = useRef(now);
  latest.current = now;
  const change = (make: (now: Listing) => Listing | null) => {
    const next = make(latest.current);
    if (!next) return;
    latest.current = next;
    setOwn(next);
    waiting.current++;
    void onChange(make).finally(() => {
      if (--waiting.current === 0) setOwn(null);
    });
  };
  const said = chart
    ? `${count(now.data.length, 'row')}, ${count(now.series!.length, 'series')}`
    : count(now.data.length, 'row');
  return (
    <Row label={label}>
      <div ref={anchor} className="dz-anchor">
        <button
          type="button"
          className="dz-choice"
          data-setting={name}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`${label}: ${said}`}
          onClick={() => setOpen(true)}
        >
          <span className="dz-choice-text">{said}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <Beside
          label={label}
          className="dz-data"
          anchor={anchor}
          onOpen={() => document.querySelector<HTMLElement>('.dz-data td input')?.focus()}
          // Leaving a cell keeps what is typed in it.
          onPressElsewhere={() => (document.activeElement as HTMLElement | null)?.blur()}
          onClose={() => setOpen(false)}
          onUndo={() => {}}
          onRoom={onRoom}
        >
          <DataTable now={now} x={chart?.x} like={like} onChange={change} />
        </Beside>
      )}
    </Row>
  );
}

function DataTable({
  now,
  x,
  like,
  onChange,
}: {
  now: Listing;
  x: string | undefined;
  like: Column['type'] | undefined;
  onChange: (make: (now: Listing) => Listing | null) => void;
}) {
  const [note, setNote] = useState('');
  const rowsOf = useRef<HTMLTableSectionElement>(null);
  const read = ({ data, series }: Listing) =>
    tableOf(data, x !== undefined && series ? { x, series } : undefined, like);
  const table = read(now);
  const goTo = (row: number, column: number) =>
    rowsOf.current?.rows[row]?.querySelectorAll<HTMLElement>('td input')[column]?.focus();
  // The cell that has the keyboard can go away, as by an undo. The nearest one has it then.
  const last = useRef<[row: number, column: number] | null>(null);
  const [high, wide] = [table?.rows.length ?? 0, table?.columns.length ?? 0];
  useLayoutEffect(() => {
    if (last.current && document.activeElement === document.body)
      goTo(Math.min(last.current[0], high - 1), Math.min(last.current[1], wide - 1));
  }, [high, wide]);
  if (!table) return null;
  const { columns, rows } = table;
  const change = (make: (now: Listing) => Listing | null) => {
    setNote('');
    onChange(make);
  };
  const save = (row: number, column: number, text: string) => {
    const c = columns[column]!;
    const cell = cellIn(c, text, rows[row]?.[column]);
    if (cell === undefined)
      return setNote(
        c.type === 'date'
          ? 'Only a date fits here.'
          : text.trim()
            ? `“${text}” is not a number, and only a number fits here.`
            : 'A number is needed here.',
      );
    change((l) => ({ ...l, data: withCell(l.data, c, row, cell) }));
  };
  const paste = (e: ClipboardEvent, row: number, column: number) => {
    const copied = pastedCells(e.clipboardData.getData('text/plain'));
    if (!copied) return false;
    e.preventDefault();
    const most = Math.max(...copied.map((line) => line.length));
    // A new series holds numbers, so a further column with words stays out.
    const further = (i: number) => column + i >= columns.length;
    const names = namesIn(copied, (i) => further(i) || columns[column + i]?.type === 'number');
    const says = (i: number) =>
      further(i) &&
      !!now.series &&
      (names ? copied.slice(1) : copied).some((line) => isWords(line[i] ?? ''));
    const kept = Array.from({ length: most }, (_, i) => i).filter((i) => !says(i));
    const cells = copied.map((line) => kept.filter((i) => i < line.length).map((i) => line[i]!));
    const words = most - kept.length;
    const wide = column + kept.length;
    /** The list with a series for each column of what is pasted, as far as a chart has room for them. */
    const wider = (l: Listing): Listing => {
      let { series } = l;
      const short = () => wide - (read({ ...l, series })?.columns.length ?? wide);
      while (series && series.length < MOST_SERIES && short() > 0)
        series = withSeries(series, l.data);
      return { ...l, series };
    };
    const pasted = (l: Listing) => {
      const to = wider(l);
      return withCells(to.data, read(to) ?? table, to.series, cells, row, column);
    };
    const first = pasted(now);
    if ('wrong' in first) {
      const [kind, only] = first.type === 'date' ? ['a date', 'dates'] : ['a number', 'numbers'];
      setNote(
        first.wrong
          ? `“${first.wrong}” is not ${kind}, and only ${only} fit there. Nothing was pasted.`
          : `A cell is empty where ${kind} is needed. Nothing was pasted.`,
      );
      return false;
    }
    change((l) => {
      const to = pasted(l);
      return 'wrong' in to ? null : to;
    });
    const over = wide - (read(wider(now)) ?? table).columns.length;
    if (words > 0)
      setNote(
        `${words === 1 ? 'A column of words was' : `${words} columns of words were`} left out. ` +
          'A series of a chart holds only numbers.',
      );
    else if (over > 0)
      setNote(
        `${over === 1 ? 'The last column was' : `The last ${over} columns were`} left out. ` +
          (now.series ? `A chart has at most ${MOST_SERIES} series.` : 'This list has no more.'),
      );
    return true;
  };
  const keys = (e: KeyboardEvent, row: number, column: number) => {
    if (e.nativeEvent.isComposing) return;
    const by = { Enter: e.shiftKey ? -1 : 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    if (rows[row + by]) goTo(row + by, column);
    else if (e.key === 'Enter') (e.target as HTMLElement).blur();
  };
  const called = (row: number) => {
    const first = rows[row]![0];
    return typeof first === 'string' && first ? first : `Row ${row + 1}`;
  };
  const renameFrom = (at: number, labels: string[]) =>
    change((l) => ({
      ...l,
      series: l.series!.map((s, i) => {
        const label = labels[i - at]?.trim();
        return label ? { ...s, label } : s;
      }),
    }));
  const rename = (at: number, label: string) => label.trim() && renameFrom(at, [label]);

  return (
    <>
      <div className="dz-data-scroll">
        <table
          onFocus={(e) => {
            // The calendar of a day is a part of its cell only for React.
            if (!e.currentTarget.contains(e.target)) return;
            const at = e.target.closest<HTMLTableCellElement>('td, th')!;
            const row = (at.parentElement as HTMLTableRowElement).rowIndex - 1;
            last.current = [Math.max(0, row), at.cellIndex];
          }}
          // A press elsewhere is not a cell that went away.
          onBlur={(e) => e.target.isConnected && (last.current = null)}
        >
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={c.key ?? ''} scope="col">
                  {c.series === undefined ? (
                    <span>{c.label}</span>
                  ) : (
                    <span className="dz-data-series">
                      <Cell
                        label={`Name of series ${c.series + 1}`}
                        text={c.label}
                        type="text"
                        onSave={(text) => rename(c.series!, text)}
                        // A whole table is pasted here too, its first column being what names the rows.
                        onPaste={(e) => {
                          const copied = pastedCells(e.clipboardData.getData('text/plain'));
                          if (!copied) return false;
                          if (copied.length > 1) return paste(e, 0, namesRows(copied) ? 0 : i);
                          // One line names this series and those after it.
                          e.preventDefault();
                          renameFrom(c.series!, copied[0]!);
                          return true;
                        }}
                        onKey={(e) => {
                          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                          e.preventDefault();
                          goTo(0, i);
                        }}
                      />
                      {now.series!.length > 1 && (
                        <IconButton
                          size="sm"
                          label={`Remove ${c.label}`}
                          onClick={() =>
                            // Its numbers stay in the rows, where something else may use them.
                            change((l) => ({
                              ...l,
                              series: l.series!.filter((s) => s.key !== c.key),
                            }))
                          }
                        >
                          <X size={12} aria-hidden="true" />
                        </IconButton>
                      )}
                    </span>
                  )}
                </th>
              ))}
              <th aria-label="Remove a row" />
            </tr>
          </thead>
          <tbody ref={rowsOf}>
            {rows.map((cells, row) => (
              <tr key={row}>
                {cells.map((cell, column) => (
                  <td key={columns[column]!.key ?? ''}>
                    <Cell
                      label={
                        columns.length > 1
                          ? `${columns[column]!.label}, ${called(row)}`
                          : `${columns[column]!.label} ${row + 1}`
                      }
                      text={cellText(cell)}
                      type={columns[column]!.type}
                      onSave={(text) => save(row, column, text)}
                      onPaste={(e) => paste(e, row, column)}
                      onKey={(e) => keys(e, row, column)}
                    />
                  </td>
                ))}
                <td>
                  <IconButton
                    size="sm"
                    label={`Remove ${called(row)}`}
                    disabled={rows.length === 1}
                    onClick={() => change((l) => ({ ...l, data: withoutRow(l.data, row) }))}
                  >
                    <X size={12} aria-hidden="true" />
                  </IconButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dz-data-more">
        <Button
          size="sm"
          onClick={() => {
            change((l) => ({ ...l, data: withRow(l.data, read(l) ?? table) }));
            setTimeout(() => goTo(rows.length, 0));
          }}
        >
          <Plus size={12} aria-hidden="true" />
          Add row
        </Button>
        {now.series && now.series.length < MOST_SERIES && (
          <Button
            size="sm"
            onClick={() => {
              change((l) => ({ ...l, series: withSeries(l.series!, l.data) }));
              setTimeout(() => goTo(0, columns.length));
            }}
          >
            <Plus size={12} aria-hidden="true" />
            Add series
          </Button>
        )}
      </div>
      <p className="dz-quiet" role="status">
        {note || 'You can paste cells from a spreadsheet.'}
      </p>
    </>
  );
}

/** One cell. What is typed counts once the person leaves it. */
function Cell({
  label,
  text,
  type,
  onSave,
  onPaste,
  onKey,
}: {
  label: string;
  text: string;
  type: Column['type'];
  onSave: (text: string) => void;
  /** Says whether it took what was pasted, instead of what is typed here. */
  onPaste: (e: ClipboardEvent) => boolean;
  onKey: (e: KeyboardEvent) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (type === 'date')
    return (
      <DayInput
        label={label}
        value={text}
        required
        onChange={(day) => day && onSave(day)}
        onWrong={(said) => said && onSave(said)}
        onPaste={onPaste}
        onKey={onKey}
      />
    );
  return (
    <input
      type="text"
      inputMode={type === 'number' ? 'decimal' : undefined}
      data-number={type === 'number' || undefined}
      aria-label={label}
      value={draft ?? text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const typed = e.currentTarget.value;
        setDraft(typed === text ? null : typed);
      }}
      onBlur={() => {
        setDraft(null);
        if (draft !== null && draft !== text) onSave(draft);
      }}
      data-draft={draft === null ? undefined : ''}
      data-settled={draft === null ? '' : undefined}
      onPaste={(e) => onPaste(e) && setDraft(null)}
      onKeyDown={(e) => {
        // The first press takes back what was typed, the next one closes the table.
        if (e.key === 'Escape' && draft !== null) {
          e.stopPropagation();
          return setDraft(null);
        }
        onKey(e);
      }}
    />
  );
}

/** A day to type, or to pick from a month. */
export function DateField({
  name,
  label,
  value,
  near,
  required,
  onChange,
}: {
  name: string;
  label: string;
  value: Day | null;
  /** What a day without a year goes by. */
  near?: Day | null;
  /** Whether there is always one. */
  required?: boolean;
  /** Null when the person empties it. */
  onChange: (day: Day | null) => void;
}) {
  const [wrong, setWrong] = useState<string | null>(null);
  return (
    <>
      <Row label={label}>
        <DayInput
          label={label}
          name={name}
          value={value?.$date.slice(0, 10) ?? ''}
          near={near?.$date}
          required={required}
          onChange={(day) => onChange(day === null ? null : { $date: day })}
          keeps
          onWrong={setWrong}
        />
      </Row>
      <p className="dz-day-wrong" role="status" hidden={wrong === null}>
        {wrong !== null && `“${wrong}” is no day. Write one as May 14, 2030.`}
      </p>
    </>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1),
  label: new Date(2030, i, 1).toLocaleDateString('en-US', { month: 'long' }),
}));
const dayOf = (year: number, month: number): Day => ({
  $date: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`,
});

/** The month a calendar opens on. */
export function MonthField({
  name,
  label,
  value,
  required,
  onChange,
}: {
  name: string;
  label: string;
  value: Day | null;
  required?: boolean;
  onChange: (day: Day | null) => void;
}) {
  const today = new Date();
  const [year, month] = value
    ? (value.$date.split('-').map(Number) as [number, number])
    : [today.getFullYear(), today.getMonth() + 1];
  return (
    <>
      <SelectField
        name={name}
        label={label}
        value={value && { value: String(month) }}
        unset="This month"
        required={required}
        options={MONTHS}
        onChange={(m) => onChange(m === null ? null : dayOf(year, Number(m)))}
      />
      <Row label="Year">
        <NumberField
          name="Year"
          value={value && year}
          shows={String(year)}
          fit={(n) => Math.min(9999, Math.max(1000, Math.round(n)))}
          onChange={(y) => y !== null && onChange(dayOf(y, month))}
        />
      </Row>
    </>
  );
}

type Range = { from?: Data; to?: Data };

/** The days that are picked in a calendar: one, the first and the last, or some. */
export function DaysField({
  name,
  mode,
  value,
  near,
  required,
  onChange,
}: {
  name: string;
  mode: Data | undefined;
  value: Data;
  near?: Day | null;
  required?: boolean;
  onChange: (change: (now: Data) => Data) => Promise<unknown>;
}) {
  if (mode === 'multiple')
    return (
      <DataField
        name={name}
        label="Days"
        data={Array.isArray(value) ? value : []}
        like="date"
        onChange={(change) =>
          onChange((now) => {
            const next = change({ data: Array.isArray(now) ? now : [], series: null });
            return next ? next.data : now;
          })
        }
      />
    );
  if (mode === 'range') {
    const of = (v: Data): Range => (v && typeof v === 'object' && !isDay(v) ? (v as Range) : {});
    const at = (end: 'from' | 'to') => {
      const day = of(value)[end];
      return (
        <DateField
          name={end === 'from' ? name : `${name} ${end}`}
          label={end === 'from' ? 'From' : 'To'}
          value={isDay(day) ? day : null}
          near={near}
          onChange={(day) =>
            void onChange((now) => {
              const { from, to, ...rest } = of(now) as Range & { [key: string]: Data };
              const next = { from, to, [end]: day ?? undefined };
              // Without a first day there is no range.
              if (!next.from && !(end === 'to' && next.to)) return null;
              return {
                ...rest,
                from: (next.from ?? next.to)!,
                ...(next.to ? { to: next.to } : {}),
              };
            })
          }
        />
      );
    };
    return (
      <>
        {at('from')}
        {at('to')}
      </>
    );
  }
  return (
    <DateField
      name={name}
      label="Day"
      value={isDay(value) ? value : null}
      near={near}
      required={required}
      onChange={(day) => void onChange(() => day)}
    />
  );
}
