// The fields the panels are made of. Each shows a value and says what the person makes of it.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Menu, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@canvas/design';
import { KeepOff } from './BesideView';
import { sumOf } from './sums';
import { Another, typedLength, type Lengths } from './Another';
import { ChevronDown, ChevronRight, Pipette, Ruler } from './icons';
import type { InUse } from './inUse';
import { lengthOf } from './inUse';
import { Mixer } from './Mixer';
import type { Written } from './studio';
import { SwatchGrid } from './SwatchGrid';
import type { SwatchRow, Token } from './tokens';

/** What several elements have in common for one value: the value, nothing written, or not the same. */
export type Shared =
  { value: string | number | boolean | null } | { code: string } | 'mixed' | null;

export function shared(all: (Written | undefined)[]): Shared {
  const [first, ...rest] = all;
  const text = JSON.stringify(first);
  if (rest.some((v) => JSON.stringify(v) !== text)) return 'mixed';
  return first ?? null;
}

export const plain = (v: Shared) => (v && v !== 'mixed' && 'value' in v ? v.value : null);
export const inCode = (v: Shared) => !!v && v !== 'mixed' && 'code' in v;

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  /** A small button beside the title. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="dz-section" aria-labelledby={id}>
      <div className="dz-section-head">
        <h3 id={id}>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Gives the keyboard back to the canvas, when a field is done with it. */
export const KeysBack = createContext<() => void>(() => {});

/** Whether what was set in a field may still be on its way into the design. */
export const OnItsWay = createContext<() => boolean>(() => false);

/** Says something in the notice over the canvas. */
export const Says = createContext<(note: string) => void>(() => {});

/** What a person types for a number, worked out when it is a sum. It says so when it is neither, and is null. */
export function useSums(unit?: string) {
  const say = useContext(Says);
  return (typed: string): number | null => {
    const n = sumOf(typed, unit);
    if (n === null)
      say(`“${typed.trim()}” was not understood. Type a number, or a sum such as 300+26.`);
    return n;
  };
}

/** A number the person can type, or step with the arrow keys. */
export function NumberField({
  label,
  name,
  unit,
  value,
  shows,
  step = 1,
  least,
  fit,
  disabled,
  onChange,
}: {
  /** One or two letters beside the field. */
  label?: string;
  /** Its name in full. */
  name: string;
  /** What it counts, shown after the number. */
  unit?: string;
  value: number | null;
  /** Shown faintly when nothing is set. */
  shows?: string;
  step?: number;
  least?: number;
  /** The nearest number it may be. */
  fit?: (n: number) => number;
  disabled?: boolean;
  /** `null` when the person empties the field. */
  onChange: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const back = useContext(KeysBack);
  const onItsWay = useContext(OnItsWay);
  const worked = useSums(unit);
  // Whether what is typed was dealt with, so that leaving the field does not save it again.
  const done = useRef(false);
  // What was just set, until the code has it, so quick steps add up and the old number never flashes.
  const [sent, setSent] = useState<(number | null)[]>([]);
  // They come into the code in order. Any other number there is someone else's, or an undo, and it counts.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    const at = sent.indexOf(value);
    setSent(at < 0 ? [] : sent.slice(at + 1));
  }
  // The code may not take one.
  useEffect(() => {
    if (sent.length === 0) return;
    const timer = setInterval(() => onItsWay() || setSent([]), 1000);
    return () => clearInterval(timer);
  }, [sent, onItsWay]);
  const now = sent.length > 0 ? sent.at(-1)! : value;
  const held = fit ?? ((n: number) => Math.max(least ?? n, n));
  const text = draft ?? (now === null ? '' : String(now));
  const set = (to: number | null) => {
    if (to === now) return;
    setSent([...sent, to]);
    onChange(to);
  };
  const save = (typed: string) => {
    setDraft(null);
    if (typed.trim() === '') return set(null);
    const n = worked(typed);
    if (n !== null) set(held(n));
  };
  return (
    <label className="dz-number" data-disabled={disabled || undefined}>
      {label && <span aria-hidden="true">{label}</span>}
      <input
        type="text"
        inputMode="decimal"
        aria-label={name}
        value={text}
        data-settled={draft === null ? '' : undefined}
        placeholder={shows}
        disabled={disabled}
        onFocus={(e) => {
          done.current = false;
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const typed = e.currentTarget.value;
          setDraft(typed === (now === null ? '' : String(now)) ? null : typed);
        }}
        onBlur={(e) => {
          if (draft !== null && !done.current) save(e.currentTarget.value);
          // Whatever is picked next has numbers of its own.
          setSent([]);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') {
            save(e.currentTarget.value);
            done.current = true;
            back();
          } else if (e.key === 'Escape') {
            // With nothing typed, a panel over the canvas closes too.
            if (draft !== null) e.stopPropagation();
            setDraft(null);
            done.current = true;
            back();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const from = draft === null ? Number(now ?? shows ?? 0) : (sumOf(draft, unit) ?? NaN);
            // A percentage, or several that differ, has no number to step from.
            if (!Number.isFinite(from)) return;
            const by = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            setDraft(null);
            set(held(from + by));
          }
        }}
      />
      {unit && (text || !shows || Number.isFinite(Number(shows))) && (
        <span aria-hidden="true">{unit}</span>
      )}
    </label>
  );
}

/** Settings that few people need, folded away until they are asked for. */
export function More({
  open,
  onOpen,
  children,
}: {
  open: boolean;
  onOpen: (open: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="dz-more"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => onOpen(!open)}
      >
        <span className="dz-fold" data-open={open || undefined} aria-hidden="true">
          <ChevronRight size={12} />
        </span>
        More
      </button>
      {open && (
        <div id={id} className="dz-more-fields">
          {children}
        </div>
      )}
    </>
  );
}

const DEFAULT = 'Default';

/** What a field for a token says: the kit's name for the value, and how much that is. */
export interface Said {
  text: string;
  /** Such as `14 px`, after the name. */
  detail: string;
  /** What a color looks like. */
  swatch?: string;
  /** The color that another one begins from. */
  from?: string;
  /** Written by hand and not from the kit. */
  off: boolean;
  /** Not written on the element: it is what comes out by itself. */
  unset: boolean;
}

const detailOf = (t: Token) => t.detail ?? lengthOf(t.shows);

export function saidOf(value: Shared, tokens: Token[], inUse?: InUse, unit = ' px'): Said {
  const base = { detail: '', off: false, unset: false };
  if (value === 'mixed') return { ...base, text: 'Mixed', unset: true };
  const written = plain(value);
  if (written === null) {
    const token = inUse?.token;
    return {
      ...base,
      text: inCode(value) ? 'Set elsewhere' : (token?.label ?? inUse?.text ?? DEFAULT),
      detail: !inCode(value) && token ? detailOf(token) : '',
      swatch: inUse?.swatch ?? token?.shows,
      from: inUse?.from ?? inUse?.swatch ?? token?.shows,
      unset: !inCode(value),
    };
  }
  const token = tokens.find((t) => t.value === String(written));
  if (token) {
    const { label, shows } = token;
    return { ...base, text: label, detail: detailOf(token), swatch: shows, from: shows };
  }
  // What only code can say, such as a mix of two colors, by what comes out.
  const formula =
    /^(color-mix|color|rgba?|hsla?|hwb|lab|lch|oklab|oklch|light-dark|calc|clamp|min|max|url|(repeating-)?(linear|radial|conic)-gradient)\(|^var\([^)]*,/i.test(
      String(written),
    ) && inUse?.text;
  const text = formula || (typeof written === 'number' ? `${written}${unit}` : String(written));
  // Only the artboard knows the kit's colors. Written out here they would be the ones of this page.
  const swatch = (/\(|^currentcolor$/i.test(String(written)) && inUse?.swatch) || String(written);
  return { ...base, text, swatch, from: inUse?.from ?? swatch, off: true };
}

/** What a screen reader hears of a field: its name, its value and where that comes from. */
export const heard = (label: string, { text, detail, off, unset }: Said): string =>
  [
    `${label}: ${text}`,
    detail,
    off && 'not from the kit',
    unset && ![DEFAULT, 'Mixed'].includes(text) && 'by default',
  ]
    .filter(Boolean)
    .join(', ');

const EMPTY = '';

/** The menu of a token field, on any button. */
export function TokenMenu({
  label,
  value,
  tokens,
  rows,
  align = 'end',
  none,
  from,
  lengths,
  trigger,
  onTry,
  onChange,
}: {
  label: string;
  value: Shared;
  tokens: Token[];
  /** For a color: a grid of swatches takes the place of the list. */
  rows?: SwatchRow[];
  align?: 'start' | 'center' | 'end';
  /** Whether there is nothing when nothing is written. */
  none?: boolean;
  /** For a color: the one on show, where another one is mixed from. */
  from?: string;
  /** For a size: takes any other number too. */
  lengths?: Lengths;
  trigger: ReactNode;
  /** For a color: shows one before it is written. Null takes it off again. */
  onTry?: (colour: string | null) => void;
  onChange: (value: string | null) => void;
}) {
  const now = value === 'mixed' ? 'mixed' : String(plain(value) ?? EMPTY);
  const anchor = useRef<HTMLSpanElement>(null);
  /** Open for another value, with what was typed for it already. */
  const [another, setAnother] = useState<string | null>(null);
  // The menu gives the keyboard back to its button once it has gone, and only then is there room.
  const next = useRef<{ typed: string; entered?: boolean } | null>(null);
  const item = useRef<HTMLSpanElement>(null);
  /** A number typed in the list is another size, all of it, however quickly it is typed. */
  const type = (e: KeyboardEvent) => {
    if (!lengths || e.ctrlKey || e.metaKey || e.altKey) return;
    // A share can be written as .9 too.
    const begins = lengths.share ? /^[\d.,]$/ : /^\d$/;
    const digit = begins.test(e.key) || (/^[-+*/()., ]$/.test(e.key) && !!next.current);
    if (!digit && !(e.key === 'Enter' && next.current)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!digit) return void (next.current!.entered = true);
    const first = !next.current;
    next.current = { typed: (next.current?.typed ?? '') + e.key };
    if (!first) return;
    // While the menu goes nothing has the keyboard, and what is typed then belongs to it as well.
    window.addEventListener('keydown', wide.current, true);
    item.current!.click();
  };
  const typing = useRef(type);
  typing.current = type;
  const wide = useRef((e: KeyboardEvent) => typing.current(e));
  useEffect(() => {
    const heard = wide.current;
    return () => window.removeEventListener('keydown', heard, true);
  }, []);
  // On the menu itself, which has the keyboard until an item gets it.
  const listen = useCallback((inside: HTMLElement | null) => {
    const menu = inside?.closest<HTMLElement>('[role="menu"]');
    const heard = (e: KeyboardEvent) => typing.current(e);
    menu?.addEventListener('keydown', heard, true);
    return () => menu?.removeEventListener('keydown', heard, true);
  }, []);
  const menu = (
    <Menu align={align} label={label} trigger={trigger} keepOff={useContext(KeepOff)}>
      <div ref={listen} className="dz-anchor">
        <MenuRadioGroup value={now} onValueChange={(to) => onChange(to === EMPTY ? null : to)}>
          <MenuRadioItem value={EMPTY}>{none ? 'None' : DEFAULT}</MenuRadioItem>
          <MenuSeparator />
          {rows ? (
            <SwatchGrid rows={rows} now={now} />
          ) : (
            tokens.map((t) => {
              const size = detailOf(t);
              return (
                <MenuRadioItem key={t.value} value={t.value}>
                  {t.label} {size && <span className="dz-token-size">{size}</span>}
                </MenuRadioItem>
              );
            })
          )}
        </MenuRadioGroup>
        {(rows || lengths) && (
          <MenuItem
            icon={
              rows ? (
                <Pipette size={16} aria-hidden="true" />
              ) : (
                <Ruler size={16} aria-hidden="true" />
              )
            }
            onSelect={() => (next.current ??= { typed: '' })}
          >
            <span ref={item} className="dz-by-hand">
              Another {lengths?.what ?? 'color'}
            </span>
          </MenuItem>
        )}
      </div>
    </Menu>
  );
  if (!rows && !lengths) return menu;
  return (
    <>
      <span
        ref={anchor}
        className="dz-anchor"
        onFocus={() => {
          const { typed, entered } = next.current ?? {};
          next.current = null;
          window.removeEventListener('keydown', wide.current, true);
          if (typed === undefined) return;
          const px = lengths && entered ? typedLength(typed, lengths.least, lengths.most) : null;
          if (px === null) setAnother(typed);
          else lengths!.onSave(px);
        }}
      >
        {menu}
      </span>
      {another !== null && lengths && (
        <Another
          label={label.toLowerCase()}
          anchor={anchor}
          typed={another}
          tokens={tokens}
          lengths={lengths}
          onClose={() => setAnother(null)}
        />
      )}
      {another !== null && rows && (
        <Mixer
          label={label.toLowerCase()}
          anchor={anchor}
          from={from}
          written={value !== 'mixed' && plain(value) !== null}
          rows={rows}
          onTry={onTry}
          onSave={onChange}
          onClose={() => setAnother(null)}
        />
      )}
    </>
  );
}

/** One of the kit's tokens, or nothing. A value that is not from the kit is shown and marked. */
export function TokenField({
  label,
  value,
  tokens,
  rows,
  inUse,
  none,
  lengths,
  onTry,
  onChange,
}: {
  label: string;
  value: Shared;
  tokens: Token[];
  /** For a color: the swatches to choose from. */
  rows?: SwatchRow[];
  /** As for a menu. */
  none?: boolean;
  lengths?: Lengths;
  onTry?: (colour: string | null) => void;
  /** What it comes to with nothing written. */
  inUse?: InUse;
  onChange: (value: string | null) => void;
}) {
  const said = saidOf(value, tokens, inUse, lengths?.share ? '' : undefined);
  return (
    <div className="dz-property">
      <span className="dz-property-label" aria-hidden="true">
        {label}
      </span>
      <TokenMenu
        label={label}
        value={value}
        tokens={tokens}
        rows={rows}
        none={none}
        from={said.from}
        lengths={lengths}
        onTry={onTry}
        onChange={onChange}
        trigger={
          <button
            type="button"
            className="dz-choice"
            data-unset={said.unset || undefined}
            disabled={inCode(value)}
            aria-label={heard(label, said)}
          >
            {rows && value !== 'mixed' && (
              <span className="dz-swatch" style={{ background: said.swatch }} aria-hidden="true" />
            )}
            <span className="dz-choice-text">{said.text}</span>{' '}
            {said.detail && <span className="dz-token-size">{said.detail}</span>}{' '}
            {said.off && <span className="dz-off">Off kit</span>}
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        }
      />
    </div>
  );
}

/** A choice of a few in a bar or a form, where it has its label beside it or none. */
export function Pick<T extends string | number>({
  label,
  value,
  options,
  className = '',
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  className?: string;
  onChange: (value: T) => void;
}) {
  const said = options.find((o) => o.value === value)?.label ?? String(value);
  return (
    <Menu
      align="end"
      label={label}
      trigger={
        <button
          type="button"
          className={`dz-choice ${className}`.trim()}
          aria-label={`${label}: ${said}`}
        >
          <span className="dz-choice-text">{said}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </button>
      }
    >
      <MenuRadioGroup
        value={String(value)}
        onValueChange={(to) => {
          const chosen = options.find((o) => String(o.value) === to);
          if (chosen && chosen.value !== value) onChange(chosen.value);
        }}
      >
        {options.map((o) => (
          <MenuRadioItem key={o.value} value={String(o.value)}>
            {o.label}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}

export interface Option {
  value: string;
  label: string;
  /** For one that is a color. */
  swatch?: string | undefined;
}

/** One of a few plain values. */
export function SelectField({
  name,
  label,
  value,
  options,
  unset = DEFAULT,
  inUse,
  required,
  onChange,
}: {
  /** Of the setting, by which a double-click on what it draws finds the field. */
  name?: string;
  label: string;
  value: Shared;
  options: Option[];
  /** What the empty choice says. */
  unset?: string;
  /** What it comes to when nothing is written, as one of the options or in words. */
  inUse?: string;
  /** One of the options always counts, so there is no empty choice. */
  required?: boolean;
  onChange: (value: string | null) => void;
}) {
  const written = plain(value);
  const now = written === null ? EMPTY : String(written);
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label;
  const swatch = options.find((o) => o.value === now)?.swatch;
  const said =
    value === 'mixed'
      ? 'Mixed'
      : inCode(value)
        ? 'Set elsewhere'
        : now
          ? (labelOf(now) ?? now)
          : inUse
            ? (labelOf(inUse) ?? inUse)
            : unset;
  return (
    <div className="dz-property">
      <span className="dz-property-label" aria-hidden="true">
        {label}
      </span>
      <Menu
        align="end"
        label={label}
        trigger={
          <button
            type="button"
            className="dz-choice"
            data-setting={name}
            data-unset={now === EMPTY || undefined}
            disabled={inCode(value)}
            aria-label={`${label}: ${said}${now === EMPTY && inUse && value === null ? ', by default' : ''}`}
          >
            {swatch && (
              <span className="dz-swatch" style={{ background: swatch }} aria-hidden="true" />
            )}
            <span className="dz-choice-text">{said}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        }
      >
        <MenuRadioGroup
          value={value === 'mixed' ? 'mixed' : now}
          onValueChange={(to) => {
            // Choosing what is chosen changes nothing, whether or not it is one of the options.
            if (value !== 'mixed' && to === now) return;
            onChange(to === EMPTY && !required ? null : to);
          }}
        >
          {!required && <MenuRadioItem value={EMPTY}>{unset}</MenuRadioItem>}
          {now && labelOf(now) === undefined && <MenuRadioItem value={now}>{now}</MenuRadioItem>}
          {options.map((o) => (
            <MenuRadioItem key={o.value} value={o.value}>
              {o.swatch && (
                <span className="dz-swatch" style={{ background: o.swatch }} aria-hidden="true" />
              )}
              {o.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </Menu>
    </div>
  );
}
