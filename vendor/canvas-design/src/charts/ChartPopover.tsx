// The settings of the part of a chart that was clicked, beside it. What is changed shows in the chart at once.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { offer, type Command } from '../commands';
import { Button, IconButton } from '../components/Button';
import { CommandDropdown } from '../components/CommandDropdown';
import {
  Checkbox,
  ColorField,
  PropertyGroup,
  PropertyRow,
  Select,
  Switch,
  type Swatch,
} from '../components/Controls';
import { leaveToDialog } from '../components/focus';
import { useOutsideOnlyCloses } from '../components/press';
import { Plus, Search, X } from '../icons';
import type { ChartAsked, ChartRule, PageCharts } from './index';
import { useChartLook } from './look';
import { canShareScale, scaleName } from './scales';
import {
  beside,
  entryIn,
  heading,
  HOW,
  keyFor,
  markId,
  marksIn,
  MOST_CALLOUTS,
  pointName,
  seriesOf,
  valueIn,
  type Changes,
  type ChartSetting,
  type Pointed,
} from './settings';

/** A chart whose settings are changed. */
export interface SetChart {
  asked: ChartAsked;
  /** What its file has, by keys with dots: `{ 'value.max': 5 }`. */
  own: Changes;
}

export interface ChartPopoverProps {
  charts: PageCharts;
  /** One, or several that change together. */
  all: readonly SetChart[];
  /** What was clicked. For the search it is the chart, or the part that the setting is about. */
  pointed: Pointed;
  /** Only this setting, which was searched for. */
  only?: ChartSetting;
  /** Settings that the canvas has another place for, such as the order of a chart that a sentence describes. */
  leave?: readonly string[];
  /** Changes for each chart, in the order of `all`. `undefined` puts a setting back. */
  onChange: (changes: Changes[]) => void;
  /** The names that charts of the page have under `value.same`, so that a new scale gets another one. */
  scales?: readonly string[];
  /** Opens the search for all other settings. */
  onSearch?: () => void;
  /** It closed. The keys go back to the chart here. */
  onClose: () => void;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const MIXED = Symbol('mixed');

/** The settings that every one of the charts has. */
function shared({ charts, all, leave = [] }: ChartPopoverProps): ChartSetting[] {
  const [first, ...rest] = all.map(({ asked }) =>
    charts.settings(asked.kind, !!asked.data.eachField),
  );
  return (first ?? []).filter(
    (one) =>
      !leave.includes(one.key) &&
      rest.every((list) =>
        list.some((other) => other.key === one.key && same(other.takes, one.takes)),
      ),
  );
}

export function ChartPopover(props: ChartPopoverProps) {
  const { all, pointed, only, onChange, onSearch, onClose } = props;
  const content = useRef<HTMLDivElement>(null);
  const anchor = useRef({ getBoundingClientRect: () => new DOMRect() });
  const { x, y, width, height } = pointed.at;
  anchor.current.getBoundingClientRect = () => new DOMRect(x, y, width, height);
  useOutsideOnlyCloses(true, content, onClose);
  const [{ asked, own }] = all as [SetChart];
  const settings = shared(props);
  const listed = only
    ? [only]
    : // What only one of several charts can use says nothing about the others.
      settings.filter((one) =>
        all.every((each) => beside([one], pointed, each.asked, each.own).length),
      );
  // A callout or an arrow that was clicked is all that is meant, and not the bar under it.
  const rows = pointed.callout ? [] : listed.filter(({ takes }) => takes.is !== 'mark');
  const hasMarks = only
    ? only.takes.is === 'mark'
    : pointed.callout !== undefined ||
      (['chart', 'value', 'second'].includes(pointed.part) &&
        settings.some(({ takes }) => takes.is === 'mark'));
  // Of a chart with one series, or of a pie that was not clicked on a slice, all are meant.
  const names = seriesOf(asked);
  const entry = entryIn(asked, pointed.entry);
  const keysOf = (one: ChartSetting) =>
    one.each === 'series'
      ? (entry === undefined ? names : names.slice(entry, entry + 1)).map(({ name }) =>
          keyFor(one, pointed.part, name),
        )
      : [keyFor(one, pointed.part)];
  // One scale is about several charts. On one of them it only stands where it can be switched off.
  const isSame = all.every((each) => !!valueIn(each.asked, each.own, SAME));
  const isPlain = !only && !pointed.callout && ['chart', 'value'].includes(pointed.part);
  const hasScale =
    isPlain &&
    (all.length > 1 || isSame) &&
    canShareScale(
      props.charts,
      all.map((each) => each.asked),
    );
  const shareScale = (on: boolean) => {
    const had = all.map((each) => each.own[SAME]).find((one) => typeof one === 'string' && one);
    const own = all.map((each) => each.asked);
    set({ [SAME]: on ? (had ?? scaleName(own, props.scales ?? [])) : undefined });
  };
  const keys = [...rows.flatMap(keysOf), ...(hasScale ? [SAME] : [])];
  const isChanged = all.some(({ own }) => keys.some((key) => (own[key] ?? '') !== ''));
  const set = (changes: Changes) => onChange(all.map(() => changes));
  const said =
    pointed.callout && marksIn(asked, own).find(({ id }) => id === pointed.callout)?.line;
  const title = pointed.callout
    ? said && said.startsWith('compare ')
      ? 'Arrow'
      : 'Callout'
    : all.length > 1
      ? `${all.length} charts`
      : heading(pointed, asked);

  const control = (one: ChartSetting, key: string, label: string) => (
    <Control
      key={key}
      {...{ one, label, all, pointed }}
      settingKey={key}
      onChange={(value) => set({ [key]: value })}
      onPoints={(changes) => onChange(changes)}
      charts={props.charts}
    />
  );
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={anchor} />
      <Popover.Portal>
        <Popover.Content
          ref={content}
          className="dc-menu dc-chart-settings"
          aria-label={`${title}, settings`}
          side={pointed.part === 'value' ? 'right' : pointed.part === 'second' ? 'left' : 'bottom'}
          align="start"
          sideOffset={8}
          collisionPadding={8}
          // The press that closes it is held back already.
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => {
            // The first Escape is about what was typed, and the next one closes the settings.
            if (document.activeElement?.matches('[data-typed]')) e.preventDefault();
          }}
          onCloseAutoFocus={leaveToDialog}
        >
          <div className="dc-chart-settings-head">
            <strong>{title}</strong>
            {keys.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                disabled={!isChanged}
                onClick={() => set(Object.fromEntries(keys.map((key) => [key, undefined])))}
              >
                Reset
              </Button>
            )}
          </div>
          {rows.map((one) =>
            one.each === 'series' && entry === undefined ? (
              <PropertyGroup key={one.key} label={one.label}>
                {names.map(({ name, text }) => (
                  <PropertyRow key={name} label={text}>
                    {control(one, keyFor(one, pointed.part, name), `${one.label}, ${text}`)}
                  </PropertyRow>
                ))}
              </PropertyGroup>
            ) : (
              <PropertyRow key={one.key} label={one.label}>
                {control(one, keysOf(one)[0]!, one.label)}
              </PropertyRow>
            ),
          )}
          {hasScale && (
            <PropertyRow label="Same scale">
              <Switch label="Same scale" checked={isSame} onChange={shareScale} />
            </PropertyRow>
          )}
          {hasMarks && <Marks {...props} set={onChange} own={own} />}
          {onSearch && !only && (
            <button
              type="button"
              className="dc-menu-item dc-chart-settings-more"
              onClick={() => {
                onClose();
                // The menu takes the keys once this has given them back.
                setTimeout(onSearch);
              }}
            >
              <Search size={14} aria-hidden="true" />
              Search all settings
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Charts with the same name here have one scale. */
const SAME = 'value.same';
const AUTO = 'Automatic';
const COLORS: [token: string, name: string][] = [
  ...[1, 2, 3, 4, 5, 6].map((n): [string, string] => [`chart-${n}`, `Color ${n}`]),
  ...([
    ['success', 'Green'],
    ['warning', 'Amber'],
    ['danger', 'Red'],
    ['border-strong', 'Gray'],
  ] as [string, string][]),
];
const FORMATS: [code: string, name: string][] = [
  ['#,##0', '1,234'],
  ['#,##0.0', '1,234.5'],
  ['#,##0.00', '1,234.56'],
  ['$#,##0', '$1,234'],
  ['$#,##0.00', '$1,234.56'],
  ['0%', '12%'],
  ['0.0%', '12.3%'],
];
/** The points that a rule finds, for one that nobody clicked. */
const RULES: [rule: string, name: string][] = [
  ['highest', 'Highest'],
  ['lowest', 'Lowest'],
  ['first', 'First'],
  ['last', 'Last'],
];

function Control({
  one,
  settingKey: key,
  label,
  all,
  pointed,
  charts,
  onChange,
  onPoints,
}: {
  one: ChartSetting;
  settingKey: string;
  label: string;
  all: readonly SetChart[];
  pointed: Pointed;
  charts: PageCharts;
  onChange: (value: unknown) => void;
  onPoints: (changes: Changes[]) => void;
}) {
  const look = useChartLook();
  const { takes } = one;
  const [{ asked, own }] = all as [SetChart];
  const values = all.map((each) => valueIn(each.asked, each.own, key));
  const now = values.every((value) => same(value, values[0])) ? values[0] : MIXED;
  const isMixed = now === MIXED;
  const without = valueIn(asked, {}, key) ?? one.default;
  // What it would be anyway is not written, so that the file has only what somebody wanted.
  const take = (value: unknown) =>
    onChange(all.length === 1 && same(value, without) ? undefined : value);
  const hasOwn = one.default === undefined;
  const text = typeof now === 'string' ? now : '';

  if (takes.is === 'yes or no' && typeof one.default === 'boolean')
    return (
      <Switch
        label={label}
        checked={(isMixed ? false : (now ?? one.default)) === true}
        mixed={isMixed}
        onChange={take}
      />
    );
  if (takes.is === 'yes or no')
    return (
      <Select
        label={label}
        value={isMixed ? 'mixed' : now === undefined ? '' : String(now)}
        options={[
          ['', AUTO],
          ['true', 'Yes'],
          ['false', 'No'],
        ]}
        onChange={(value) => take(value ? value === 'true' : undefined)}
      />
    );
  if (takes.is === 'one of')
    return (
      <Select
        label={label}
        value={isMixed ? 'mixed' : String(now ?? one.default ?? '')}
        options={[
          ...(hasOwn ? [['', AUTO] as [string, string]] : []),
          ...takes.of.map(([word, name]): [string, string] => [word, name]),
        ]}
        onChange={(value) => take(value || undefined)}
      />
    );
  if (takes.is === 'some of') {
    const chosen = isMixed ? [] : ((now ?? one.default ?? []) as string[]);
    return (
      <Several
        label={label}
        options={takes.of}
        chosen={chosen}
        onChange={(next) => take(next.length ? next : undefined)}
      />
    );
  }
  if (takes.is === 'names') {
    const names = seriesOf(asked).map(({ name, text }): [string, string] => [name, text]);
    const chosen = Array.isArray(now) ? (now as string[]) : names.map(([name]) => name);
    return (
      <Several
        label={label}
        options={names}
        chosen={chosen}
        // All of them is what it is by itself, and none would be no labels at all.
        onChange={(next) => next.length && take(next.length < names.length ? next : undefined)}
      />
    );
  }
  if (takes.is === 'color') {
    const options: Swatch[] = COLORS.flatMap(([value, name]) =>
      look.colors[value] ? [{ value, name, color: look.colors[value] }] : [],
    );
    return (
      <ColorField
        label={label}
        value={
          isMixed ? 'mixed' : text || `chart-${((entryIn(asked, pointed.entry) ?? 0) % 6) + 1}`
        }
        options={options}
        other
        onChange={take}
      />
    );
  }
  if (takes.is === 'points') return <Picked {...{ label, all, pointed, charts, onPoints }} />;
  if (takes.is === 'format') return <Format label={label} value={text} onChange={take} />;
  if (takes.is === 'number' || takes.is === 'whole') {
    // A share is typed as people say it: 20 for 20%.
    const isAxis = /^(value|second)\./.test(key);
    const isShare = isAxis && isPercent(asked, own);
    const size = isShare || key === 'text.size' ? 100 : 1;
    const other = key.endsWith('.min')
      ? { most: numberOr(valueIn(asked, own, key.replace(/min$/, 'max'))) }
      : key.endsWith('.max')
        ? { least: numberOr(valueIn(asked, own, key.replace(/max$/, 'min'))) }
        : {};
    return (
      <NumberField
        label={label}
        unit={size === 100 || key === 'bars.gap' ? '%' : undefined}
        value={typeof now === 'number' ? tidy(now * size) : null}
        placeholder={isMixed ? 'Mixed' : AUTO}
        isWhole={takes.is === 'whole'}
        least={takes.least === null ? null : takes.least * size}
        most={takes.most === null ? null : takes.most * size}
        over={other.least === undefined ? undefined : other.least * size}
        under={other.most === undefined ? undefined : other.most * size}
        start={key === 'text.size' ? 100 : key === 'bars.gap' ? 60 : 0}
        step={isAxis ? stepOf(asked, size) : key === 'text.size' || key === 'bars.gap' ? 10 : 1}
        onChange={(value) => take(value === null ? undefined : tidy(value / size))}
      />
    );
  }
  return (
    <TextField
      label={label}
      value={text}
      placeholder={isMixed ? 'Mixed' : one.rule ? AUTO : 'None'}
      onChange={(value) => take(value || undefined)}
    />
  );
}

const tidy = (n: number) => Number(n.toPrecision(12));
const numberOr = (value: unknown) => (typeof value === 'number' ? value : undefined);

const isPercent = (asked: ChartAsked, own: Changes) =>
  valueIn(asked, own, 'stack') === 'share' || !!asked.data.series[0]?.format?.includes('%');

/** What one press of an arrow key adds: a round part of the largest number. */
function stepOf({ data }: ChartAsked, size: number): number {
  const known = data.series.flatMap(({ values }) =>
    values.filter((value): value is number => typeof value === 'number'),
  );
  const most = known.reduce((most, n) => Math.max(most, Math.abs(n)), 0) * size;
  return most > 0 ? 10 ** (Math.floor(Math.log10(most)) - 1) : 1;
}

function Several({
  label,
  options,
  chosen,
  onChange,
}: {
  label: string;
  options: readonly (readonly [string, string])[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  return (
    <div className="dc-chart-settings-ticks" role="group" aria-label={label}>
      {options.map(([word, name]) => (
        <Checkbox
          key={word}
          checked={chosen.includes(word)}
          onChange={(on) =>
            onChange(
              options.flatMap(([one]) => ((one === word ? on : chosen.includes(one)) ? [one] : [])),
            )
          }
        >
          {name}
        </Checkbox>
      ))}
    </div>
  );
}

/** A point that stands out while the others step back: the one that was clicked, or one that a rule finds. */
function Picked({
  label,
  all,
  pointed,
  charts,
  onPoints,
}: {
  label: string;
  all: readonly SetChart[];
  pointed: Pointed;
  charts: PageCharts;
  onPoints: (changes: Changes[]) => void;
}) {
  const [{ asked, own }] = all as [SetChart];
  const about = (point: string) => {
    try {
      return charts.mark(`callout ${point}`).about;
    } catch {
      return point;
    }
  };
  const now = (valueIn(asked, own, 'highlight') ?? []) as string[];
  const give = (points: string[]) =>
    onPoints(all.map(() => ({ highlight: points.length ? points : undefined })));
  const point =
    pointed.category === undefined ? null : pointName(asked, pointed.category, pointed.entry);
  if (point) {
    const wanted = about(point);
    const others = now.filter((one) => about(one) !== wanted);
    const isOn = others.length < now.length;
    return (
      <Switch
        label={label}
        checked={isOn}
        onChange={(on) => give(on ? [...others, wanted] : others)}
      />
    );
  }
  return (
    <Select
      label={label}
      value={now.length > 1 ? 'mixed' : (now[0] ?? '')}
      options={[
        ['', 'None'],
        ...RULES,
        ...(now.length === 1 && !RULES.some(([rule]) => rule === now[0])
          ? [[now[0]!, 'One that was clicked'] as [string, string]]
          : []),
      ]}
      onChange={(rule) => give(rule ? [rule] : [])}
    />
  );
}

/** How numbers are written, by what they look like. Any other way is typed as its code. */
function Format({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string | undefined) => void;
}) {
  const [isTyping, setTyping] = useState(false);
  const isKnown = !value || FORMATS.some(([code]) => code === value);
  if (isTyping || !isKnown)
    return (
      <TextField
        label={label}
        value={value}
        placeholder="#,##0.0"
        begins={isTyping}
        onChange={(next) => {
          setTyping(false);
          onChange(next || undefined);
        }}
      />
    );
  return (
    <Select
      label={label}
      value={value}
      options={[['', AUTO], ...FORMATS, ['other', 'Other']]}
      onChange={(next) => (next === 'other' ? setTyping(true) : onChange(next || undefined))}
    />
  );
}

/** Words that are taken when the person leaves them, or with Enter. Escape leaves them as they were. */
function TextField({
  label,
  value,
  placeholder,
  begins,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  /** It has the keys as it comes. */
  begins?: boolean;
  onChange: (value: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const done = () => {
    if (typed !== null && typed.trim() !== value) onChange(typed.trim());
    setTyped(null);
  };
  return (
    <input
      className="dc-field"
      data-typed={typed === null ? undefined : ''}
      aria-label={label}
      autoFocus={begins}
      placeholder={placeholder}
      value={typed ?? value}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done();
        if (e.key === 'Escape') setTyped(null);
      }}
    />
  );
}

function NumberField({
  label,
  value,
  unit,
  placeholder,
  isWhole,
  least,
  most,
  over,
  under,
  start,
  step,
  onChange,
}: {
  label: string;
  value: number | null;
  unit?: string;
  placeholder: string;
  isWhole: boolean;
  least: number | null;
  most: number | null;
  /** It has to be more than this, or less, which is the other end of the axis. */
  over?: number;
  under?: number;
  /** Where the arrow keys begin when there is no number. */
  start: number;
  step: number;
  onChange: (value: number | null) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const shown = typed ?? (value === null ? '' : String(value));
  const read = (text: string): number | null | undefined => {
    const clean = text.trim().replace(/[,%\s]/g, '');
    if (!clean) return null;
    const n = Number(clean);
    const isRight =
      Number.isFinite(n) &&
      (!isWhole || Number.isInteger(n)) &&
      (least === null || n >= least) &&
      (most === null || n <= most) &&
      (over === undefined || n > over) &&
      (under === undefined || n < under);
    return isRight ? n : undefined;
  };
  const wanted = read(shown);
  const done = () => {
    if (typed !== null && wanted !== undefined && wanted !== value) onChange(wanted);
    setTyped(null);
  };
  return (
    <span className="dc-chart-settings-number">
      <input
        className="dc-field"
        inputMode="decimal"
        data-typed={typed === null ? undefined : ''}
        aria-label={unit ? `${label} in percent` : label}
        aria-invalid={wanted === undefined || undefined}
        placeholder={placeholder}
        value={shown}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setTyped(null);
          if (e.key === 'Enter') done();
          const by = { ArrowUp: step, ArrowDown: -step }[e.key];
          if (!by) return;
          e.preventDefault();
          const next = tidy((wanted ?? start) + by * (e.shiftKey ? 10 : 1));
          if (read(String(next)) === undefined) return;
          setTyped(null);
          onChange(next);
        }}
      />
      {unit && value !== null && typed === null && <span aria-hidden="true">{unit}</span>}
    </span>
  );
}

// ---- Lines and callouts

const LINES: Record<string, string> = {
  ...{ average: 'Average line', median: 'Median line', target: 'Target line' },
};
const CALLOUTS: Record<string, string> = {
  ...{ highest: 'Highest', lowest: 'Lowest', first: 'First', last: 'Last' },
  'first below target': 'First below target',
  'biggest rise': 'Biggest rise',
  'biggest drop': 'Biggest drop',
};
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Marks({
  charts,
  all,
  pointed,
  only,
  set,
  own,
}: ChartPopoverProps & { set: (changes: Changes[]) => void; own: Changes }) {
  const { asked } = all[0]!;
  const { part, callout } = pointed;
  const isAxis = part === 'value' || part === 'second';
  const wanted = only?.takes.is === 'mark' ? only.takes.mark : isAxis ? 'line' : undefined;
  const known = charts
    .settings(asked.kind, !!asked.data.eachField)
    .flatMap(({ takes }) => (takes.is === 'mark' ? [takes.mark] : []));
  const read = ({ id, line }: { id: string; line: string }) => {
    try {
      return { id, ...charts.mark(line) };
    } catch {
      return { id, kind: '', about: '', words: null, line };
    }
  };
  const marks = marksIn(asked, own)
    .map(read)
    // Those that all of the charts have.
    .filter(({ line }) =>
      all.every((each) => marksIn(each.asked, each.own).some((one) => read(one).line === line)),
    );
  const shown = marks.filter(
    ({ id, kind, about }) =>
      (callout === undefined || id === callout) &&
      (!wanted || kind === wanted) &&
      (!isAxis || about.endsWith(' on second') === (part === 'second')),
  );
  /** The same change in each of the charts, where the mark can have another name. */
  const change = (line: string, to: string | undefined) =>
    set(
      all.map((each) => {
        const found = marksIn(each.asked, each.own).find((one) => read(one).line === line);
        return found ? { [`marks.${found.id}`]: to } : {};
      }),
    );
  const add = (line: string) =>
    set(
      all.map((each) => {
        const own = marksIn(each.asked, each.own);
        return own.some((one) => read(one).line === line)
          ? {}
          : { [`marks.${markId(line, own)}`]: line };
      }),
    );

  const key = JSON.stringify([asked.kind, own, asked.base, asked.data]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is all that they are about
  const rules = useMemo(() => [charts.lines(asked), charts.rules(asked)] as const, [charts, key]);
  const look = useChartLook();
  const written = JSON.stringify(asked.chart);
  // Drawn at a size with room for all of them, so that only what the numbers say is a reason.
  const hidden = useMemo(() => {
    try {
      return charts.draw(asked, look, 900, 600)?.hidden ?? [];
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` and `written` are all that it is about
  }, [charts, key, written, look]);
  const callouts = marks.filter(({ kind }) => kind === 'callout').length;
  const make = (rule: ChartRule, kind: string, name: string | undefined, isFree: boolean) => {
    const line = `${kind} ${rule.rule}${part === 'second' && kind === 'line' ? ' on second' : ''}`;
    const isThere = marks.some((one) => `${one.kind} ${one.about}` === line);
    const says = all.length === 1 && 'says' in rule ? `, ${rule.says}` : '';
    return {
      ...offer(line, `${name ?? capital(rule.rule)}${says}`, () => add(line)),
      enabled: 'says' in rule && isFree && !isThere,
    };
  };
  const placed = only && (wanted === 'subtotal' || wanted === 'total') ? wanted : null;
  const offers = (kind: string) => known.includes(kind) && (!wanted || wanted === kind);
  const most = asked.data.series
    .flatMap(({ values }) => values.filter((n): n is number => typeof n === 'number'))
    .reduce((most, n) => Math.max(most, n), 0);
  const groups: Command[][] = [
    offers('line')
      ? [
          ...rules[0].map((rule) => make(rule, 'line', LINES[rule.rule], true)),
          offer('line', 'Line at a number', () =>
            add(
              `line ${Number((most / 2).toPrecision(2))}${part === 'second' ? ' on second' : ''}`,
            ),
          ),
        ]
      : [],
    offers('callout')
      ? rules[1].map((rule) => make(rule, 'callout', CALLOUTS[rule.rule], callouts < MOST_CALLOUTS))
      : [],
    offers('compare') && !placed
      ? [
          {
            ...offer('compare', 'Arrow from first to last', () => add('compare first to last')),
            enabled: !marks.some(({ about }) => about.replace(HOW, '') === 'first to last'),
          },
        ]
      : [],
  ].filter((group) => group.length);
  const onlyArrow = groups.length === 1 && offers('compare');
  const places = asked.data.categories.flatMap((one, i): [string, string][] =>
    one.total ? [] : [[String(i), one.text]],
  );
  return (
    <div className="dc-chart-settings-marks" role="group" aria-label="Lines and callouts">
      {shown.map((mark) => (
        <MarkRow
          key={mark.id}
          mark={mark}
          name={nameOf(mark, asked)}
          why={hidden.find(({ id }) => id === mark.id)?.why}
          onChange={(line) => change(mark.line, line)}
          rewrite={(about) =>
            change(mark.line, charts.mark(`${mark.kind} ${about}`, mark.words ?? undefined).line)
          }
          reword={(words) => change(mark.line, charts.mark(mark.line, words).line)}
        />
      ))}
      {placed && (
        <PropertyRow label={placed === 'subtotal' ? 'After' : 'Which'}>
          <Select
            label={placed === 'subtotal' ? 'Subtotal after' : 'Is a total'}
            value=""
            options={[['', 'Choose'], ...places]}
            onChange={(at) => {
              const where = at && pointName(asked, Number(at));
              if (!where) return;
              const line =
                placed === 'subtotal' ? `subtotal after ${where.slice(3)}` : `total ${where}`;
              add(charts.mark(line).line);
            }}
          />
        </PropertyRow>
      )}
      {callout === undefined && groups.length > 0 && (
        <CommandDropdown
          align="start"
          label={onlyArrow ? 'Add an arrow' : 'Add a line or a callout'}
          groups={groups}
          trigger={
            <button type="button" className="dc-menu-item dc-chart-settings-more">
              <Plus size={14} aria-hidden="true" />
              {onlyArrow
                ? 'Arrow'
                : groups.length > 1
                  ? 'Line or callout'
                  : offers('line')
                    ? 'Line'
                    : 'Callout'}
            </button>
          }
        />
      )}
    </div>
  );
}

type Known = { id: string; kind: string; about: string; words: string | null; line: string };

/** What a mark is, in words: "Average line", or "Old Mill" for a callout there. */
function nameOf({ kind, about, line }: Known, asked: ChartAsked): string {
  const bare = about.replace(/ on (second|value)$/, '');
  if (kind === 'line') return LINES[bare] ?? 'Line at';
  if (kind === 'callout' && CALLOUTS[bare]) return CALLOUTS[bare];
  if (kind === 'compare') {
    const [from, to] = endsOf(about).map((end) =>
      capital(CALLOUTS[end]?.toLowerCase() ?? placeOf(end, asked)),
    );
    return `${from} to ${to && CALLOUTS[to] ? to.toLowerCase() : to}`;
  }
  if (!['callout', 'subtotal', 'total'].includes(kind)) return line;
  const text = placeOf(bare, asked);
  return kind === 'subtotal'
    ? `Subtotal after ${text}`
    : kind === 'total'
      ? `${text}, total`
      : text;
}

/** The place that a point names. The value that stands last is it. */
function placeOf(point: string, asked: ChartAsked): string {
  const last = /(?:"((?:[^"\\]|\\.)*)"|([^\s=,"]+))(?: of .*)?$/.exec(point);
  const name = last?.[1]?.replace(/\\(.)/g, '$1') ?? last?.[2] ?? point;
  return asked.data.categories.find((one) => (one.name ?? one.text) === name)?.text ?? name;
}

/** The two points of an arrow, without the series that they are of. */
function endsOf(about: string): string[] {
  const quoted = '"(?:[^"\\\\]|\\\\.)*"';
  const parts = about.replace(HOW, '').match(new RegExp(`(?:${quoted}|(?! to )[^"])+`, 'g')) ?? [];
  return parts.map((part) =>
    part.replace(/^ to /, '').replace(/ of (?:"(?:[^"\\]|\\.)*"|\S+)$/, ''),
  );
}

const HOWS: [string, string][] = [
  ['', 'Automatic'],
  ['percent', 'Percent'],
  ['amount', 'Difference'],
  ['yearly', 'Each year'],
];

function MarkRow({
  mark,
  name,
  why,
  onChange,
  rewrite,
  reword,
}: {
  mark: Known;
  name: string;
  /** Why it is not on the chart now. */
  why?: string;
  onChange: (line: string | undefined) => void;
  /** What it is about, with the same words. */
  rewrite: (about: string) => void;
  reword: (words: string) => void;
}) {
  const at = mark.kind === 'line' ? /^-?[\d.]+(?:e[+-]?\d+)?/.exec(mark.about)?.[0] : undefined;
  let words: ReactNode = null;
  if (['line', 'callout', 'subtotal', 'compare'].includes(mark.kind))
    words = (
      <TextField
        label={`Words of ${name}`}
        value={mark.words ?? ''}
        placeholder="Own words"
        onChange={reword}
      />
    );
  return (
    <div className="dc-chart-settings-mark" data-kind={mark.kind}>
      <span>{name}</span>
      {mark.kind === 'compare' && (
        <Select
          label={`What ${name} says`}
          value={HOW.exec(mark.about)?.[1] ?? ''}
          options={HOWS}
          onChange={(how) => rewrite(mark.about.replace(HOW, '') + (how && ` as ${how}`))}
        />
      )}
      {at !== undefined && (
        <NumberField
          label="Number of the line"
          value={Number(at)}
          placeholder=""
          {...{ isWhole: false, least: null, most: null, start: 0 }}
          step={10 ** Math.max(-6, Math.floor(Math.log10(Math.abs(Number(at)) || 1)) - 1)}
          onChange={(n) => n !== null && onChange(mark.line.replace(`line ${at}`, `line ${n}`))}
        />
      )}
      {words}
      <IconButton size="sm" label={`Remove ${name}`} onClick={() => onChange(undefined)}>
        <X size={14} aria-hidden="true" />
      </IconButton>
      {why && <p role="status">{why}</p>}
    </div>
  );
}
