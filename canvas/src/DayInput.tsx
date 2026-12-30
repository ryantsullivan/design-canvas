// A day to type, or to pick from a month that opens beside the field.
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Popover } from 'radix-ui';
import { Button, IconButton } from '@canvas/design';
import { dayIn, daysOn, monthsOn, saysDay, todayIs, weeksOf } from './days';
import { Calendar, ChevronLeft, ChevronRight } from './icons';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function DayInput({
  label,
  name,
  value,
  near,
  required,
  onChange,
  onWrong,
  keeps,
  onKey,
  onPaste,
  children,
}: {
  label: string;
  name?: string;
  /** Such as 2030-05-14, or nothing. */
  value: string;
  /** What a day without a year goes by while there is none. */
  near?: string | undefined;
  /** Whether there is always one. */
  required?: boolean | undefined;
  /** Null when the person empties it. */
  onChange: (day: string | null) => void;
  /** Somebody left words that are no day, or, with nothing, went on from those. */
  onWrong?: (text: string | null) => void;
  /** Whether such words stay in the field. */
  keeps?: boolean;
  onKey?: (e: KeyboardEvent) => void;
  /** Says whether it took what was pasted. */
  onPaste?: (e: ClipboardEvent) => boolean;
  children?: ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const wrong = draft !== null && draft.trim() !== '' && dayIn(draft, value || near) === null;
  const [left, setLeft] = useState(false);
  const says = (text: string | null) => {
    setLeft(text !== null);
    onWrong?.(text);
  };
  // It got another day from elsewhere, such as by an undo, while nobody is typing here.
  useEffect(() => {
    if (document.activeElement === input.current) return;
    setDraft(null);
    setLeft(false);
    onWrong?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for another day
  }, [value]);
  const give = (day: string | null) => {
    if (day !== null ? day !== value : value && !required) onChange(day);
  };
  const leave = () => {
    if (draft === null) return;
    const day = dayIn(draft, value || near);
    if (draft.trim() && !day) {
      if (!keeps) setDraft(null);
      return says(draft);
    }
    give(day);
    setDraft(null);
    says(null);
  };
  return (
    <span className="dz-day" data-wrong={(left && wrong) || undefined}>
      <input
        ref={input}
        type="text"
        data-setting={name}
        data-draft={draft === null ? undefined : ''}
        data-settled={draft === null ? '' : undefined}
        aria-label={label}
        aria-invalid={(left && wrong) || undefined}
        placeholder="None"
        autoComplete="off"
        spellCheck={false}
        value={draft ?? (value && saysDay(value))}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const text = e.currentTarget.value;
          setDraft(text === (value && saysDay(value)) ? null : text);
          if (left) says(null);
        }}
        onBlur={leave}
        onPaste={(e) => onPaste?.(e) && setDraft(null)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape' && draft !== null) {
            // The first press takes back what was typed.
            e.stopPropagation();
            setDraft(null);
            return says(null);
          }
          if (e.key === 'ArrowDown' && e.altKey) {
            e.preventDefault();
            return setOpen(true);
          }
          if (onKey) return onKey(e);
          if (e.key === 'Enter') leave();
          const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
          if (!by || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
          e.preventDefault();
          const from = (draft !== null && dayIn(draft, value || near)) || value;
          give(from ? daysOn(from, by) : todayIs());
          setDraft(null);
          says(null);
        }}
      />
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button type="button" className="dz-day-open" aria-label={`${label}: pick a day`}>
            <Calendar size={13} aria-hidden="true" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            className="dc-menu dz-days"
            data-beside=""
            align="end"
            sideOffset={6}
            collisionPadding={8}
            aria-label={`Calendar for ${label}`}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Month
              value={value}
              onPick={(day) => {
                setDraft(null);
                says(null);
                give(day);
                setOpen(false);
              }}
              clears={!required && !!value}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {children}
    </span>
  );
}

/** A month to pick a day from, which the arrow keys go through. */
function Month({
  value,
  clears,
  onPick,
}: {
  value: string;
  clears: boolean;
  onPick: (day: string | null) => void;
}) {
  const [at, setAt] = useState(value || todayIs());
  const grid = useRef<HTMLTableElement>(null);
  /** Whether the keyboard goes along to the day it is at. */
  const follows = useRef(true);
  useEffect(() => {
    if (follows.current)
      grid.current
        ?.querySelector<HTMLElement>('button[tabindex="0"]')
        ?.focus({ preventScroll: true });
  }, [at]);
  const go = (to: string, along: boolean) => {
    follows.current = along;
    setAt(to);
  };
  const keys = (e: KeyboardEvent) => {
    const day = new Date(`${at}T00:00:00Z`).getUTCDay();
    const to = {
      ArrowLeft: () => daysOn(at, -1),
      ArrowRight: () => daysOn(at, 1),
      ArrowUp: () => daysOn(at, -7),
      ArrowDown: () => daysOn(at, 7),
      Home: () => daysOn(at, -day),
      End: () => daysOn(at, 6 - day),
      PageUp: () => monthsOn(at, e.shiftKey ? -12 : -1),
      PageDown: () => monthsOn(at, e.shiftKey ? 12 : 1),
    }[e.key];
    if (!to) return;
    e.preventDefault();
    go(to(), true);
  };
  const today = todayIs();
  return (
    <>
      <div className="dz-days-head">
        <IconButton size="sm" label="The month before" onClick={() => go(monthsOn(at, -1), false)}>
          <ChevronLeft size={14} aria-hidden="true" />
        </IconButton>
        <span aria-live="polite">{saysMonth(at)}</span>
        <IconButton size="sm" label="The month after" onClick={() => go(monthsOn(at, 1), false)}>
          <ChevronRight size={14} aria-hidden="true" />
        </IconButton>
      </div>
      <table ref={grid} role="grid" aria-label={saysMonth(at)} onKeyDown={keys}>
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
              <th key={d} scope="col" abbr={d}>
                {d.slice(0, 2)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(at).map((week) => (
            <tr key={week[0]}>
              {week.map((day) => (
                <td key={day} aria-selected={day === value}>
                  <button
                    type="button"
                    tabIndex={day === at ? 0 : -1}
                    data-outside={day.slice(0, 7) !== at.slice(0, 7) || undefined}
                    data-today={day === today || undefined}
                    aria-current={day === today ? 'date' : undefined}
                    aria-label={saysDay(day, { weekday: 'long', month: 'long' })}
                    onClick={() => onPick(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="dz-days-foot">
        <Button size="sm" onClick={() => onPick(today)}>
          Today
        </Button>
        {clears && (
          <Button size="sm" onClick={() => onPick(null)}>
            No day
          </Button>
        )}
      </div>
    </>
  );
}

const saysMonth = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
