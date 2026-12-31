import { useId, useState, type ComponentProps } from 'react';
import { DayPicker } from 'react-day-picker';
import { Popover as RPopover } from 'radix-ui';
import { useField, useFieldLabel } from './form';
import { Icon } from './icon';
import { cx, useDirection, useValue } from './lib';
import { keepFocusOutside } from './select';

const CLASSES = {
  root: 'k-calendar',
  months: 'k-calendar-months',
  month: 'k-calendar-month',
  month_caption: 'k-calendar-caption',
  caption_label: 'k-calendar-title',
  nav: 'k-calendar-nav',
  button_previous: 'k-button k-icon-button k-button-ghost k-button-sm',
  button_next: 'k-button k-icon-button k-button-ghost k-button-sm',
  month_grid: 'k-calendar-grid',
  weekday: 'k-calendar-weekday',
  day: 'k-calendar-day',
  day_button: 'k-calendar-button',
  selected: 'k-selected',
  range_start: 'k-range-start',
  range_middle: 'k-range-middle',
  range_end: 'k-range-end',
  today: 'k-today',
  outside: 'k-outside',
  disabled: 'k-disabled',
};

export type CalendarProps = ComponentProps<typeof DayPicker> & {
  /** The first day that can be picked. */
  firstDay?: Date;
  /** The last day that can be picked. */
  lastDay?: Date;
  /** Whether Saturdays and Sundays can be picked. @default true */
  weekends?: boolean;
};

// The day is written as it is on the page, "14" and not "14th", so saying what is seen finds it.
function dayLabel(
  day: Date,
  { today, selected }: { today?: boolean; selected?: boolean },
  options?: { locale?: { code?: string } },
): string {
  const text = day.toLocaleDateString(options?.locale?.code ?? 'en-US', { dateStyle: 'full' });
  return `${today ? 'Today, ' : ''}${text}${selected ? ', selected' : ''}`;
}

/** A month of days to pick from. Mode "single" picks a day, "range" a first and last day. */
export function Calendar({
  className,
  classNames,
  firstDay,
  lastDay,
  weekends = true,
  disabled,
  ...rest
}: CalendarProps) {
  const off = [
    ...(disabled === undefined ? [] : [disabled].flat()),
    ...(firstDay ? [{ before: firstDay }] : []),
    ...(lastDay ? [{ after: lastDay }] : []),
    ...(weekends ? [] : [{ dayOfWeek: [0, 6] }]),
  ];
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <DayPicker
        showOutsideDays
        labels={{ labelDayButton: dayLabel }}
        className={className}
        classNames={{ ...CLASSES, ...classNames }}
        components={{
          Chevron: ({ orientation }) => (
            <Icon name={orientation === 'left' ? 'chevron-left' : 'chevron-right'} />
          ),
        }}
        {...rest}
        dir={dir}
        disabled={off}
      />
    </>
  );
}

export interface DatePickerProps extends Omit<ComponentProps<'button'>, 'value' | 'defaultValue'> {
  value?: Date;
  defaultValue?: Date;
  onValueChange?: (date: Date | undefined) => void;
  /** @default "Choose a date" */
  placeholder?: string;
  /** Starts with the calendar open. @default false */
  defaultOpen?: boolean;
  /** The language the date is written in, such as "en-GB". @default "en-US" */
  locale?: string;
  /** @default "md" @token control */
  size?: 'sm' | 'md' | 'lg';
}

// Opens on the picked day, or today, so the arrow keys work at once.
function focusDay(event: Event): void {
  keepFocusOutside(event);
  if (event.defaultPrevented) return;
  const day = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
    '.k-calendar-button[tabindex="0"]',
  );
  if (!day) return;
  event.preventDefault();
  day.focus();
}

/** Picks one day from a calendar that opens below. */
export function DatePicker(props: DatePickerProps) {
  const {
    value: _value,
    defaultValue: _defaultValue,
    onValueChange,
    placeholder = 'Choose a date',
    defaultOpen = false,
    locale = 'en-US',
    size = 'md',
    className,
    ...rest
  } = props;
  const [open, setOpen] = useState(defaultOpen);
  const [picked, setOwn] = useValue<Date | undefined>(props);
  const shown =
    picked?.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) ??
    placeholder;
  // The trigger is a button, so its name has to hold both what it is for and the date it shows.
  const labelId = useFieldLabel();
  const shownId = useId();
  const label = rest['aria-label'];
  const field = useField(rest);
  const [dir, mark] = useDirection(rest.dir);
  const named = label
    ? { 'aria-label': `${label}, ${shown}` }
    : labelId
      ? { 'aria-labelledby': `${labelId} ${shownId}` }
      : {};
  return (
    <>
      {mark}
      <RPopover.Root open={open} onOpenChange={setOpen}>
        <RPopover.Trigger asChild>
          <button
            type="button"
            className={cx(
              'k-input',
              'k-select-trigger',
              'k-date-trigger',
              `k-control-${size}`,
              className,
            )}
            data-placeholder={picked ? undefined : ''}
            {...field}
            {...rest}
            {...named}
          >
            <Icon name="calendar" />
            <span id={shownId} className="k-truncate">
              {shown}
            </span>
          </button>
        </RPopover.Trigger>
        <RPopover.Portal>
          <RPopover.Content
            align="start"
            sideOffset={4}
            collisionPadding={8}
            aria-label={placeholder}
            className="k-popover k-popover-calendar"
            onOpenAutoFocus={focusDay}
            dir={dir}
          >
            <Calendar
              mode="single"
              selected={picked}
              defaultMonth={picked}
              onSelect={(date) => {
                setOwn(date);
                onValueChange?.(date);
                setOpen(false);
              }}
            />
          </RPopover.Content>
        </RPopover.Portal>
      </RPopover.Root>
    </>
  );
}
