import { useState, type ComponentProps } from 'react';
import { Command as C } from 'cmdk';
import { Popover as RPopover, Select as RSelect } from 'radix-ui';
import { useField } from './form';
import { Icon, type IconName } from './icon';
import { cx, outer, part, useDirection, useValue } from './lib';

/** Picks one of a few known choices. For long lists, use a Combobox. */
export function Select(props: ComponentProps<typeof RSelect.Root>) {
  const [dir, mark] = useDirection(props.dir);
  return (
    <>
      {mark}
      <RSelect.Root {...props} dir={dir} />
    </>
  );
}

export interface SelectTriggerProps extends ComponentProps<typeof RSelect.Trigger> {
  /** @default "md" @token control */
  size?: 'sm' | 'md' | 'lg';
}

/** The closed Select. Put a SelectValue inside. */
export function SelectTrigger({ size = 'md', className, children, ...rest }: SelectTriggerProps) {
  return (
    <RSelect.Trigger
      className={cx('k-input', 'k-select-trigger', `k-control-${size}`, className)}
      {...useField(rest)}
      {...rest}
    >
      {children}
      <RSelect.Icon asChild>
        <Icon name="chevrons-up-down" size="sm" />
      </RSelect.Icon>
    </RSelect.Trigger>
  );
}

/** Shows the picked choice, or the placeholder until there is one. */
export function SelectValue(props: ComponentProps<typeof RSelect.Value>) {
  return <RSelect.Value {...props} />;
}

/** The list that opens. */
export function SelectContent({
  className,
  children,
  ...rest
}: ComponentProps<typeof RSelect.Content>) {
  return (
    <RSelect.Portal>
      <RSelect.Content
        position="popper"
        sideOffset={4}
        collisionPadding={8}
        className={cx('k-menu', 'k-select-content', className)}
        {...rest}
      >
        <RSelect.Viewport ref={holdFocus}>{children}</RSelect.Viewport>
      </RSelect.Content>
    </RSelect.Portal>
  );
}

/** One choice. */
export function SelectItem({ className, children, ...rest }: ComponentProps<typeof RSelect.Item>) {
  return (
    <RSelect.Item className={cx('k-menu-item', className)} {...rest}>
      <RSelect.ItemText>{children}</RSelect.ItemText>
      <RSelect.ItemIndicator className="k-menu-check">
        <Icon name="check" size="sm" />
      </RSelect.ItemIndicator>
    </RSelect.Item>
  );
}

/** Choices that belong together, under a SelectLabel. */
export function SelectGroup(props: ComponentProps<typeof RSelect.Group>) {
  return <RSelect.Group {...props} />;
}
/** The title of a SelectGroup. */
export function SelectLabel({ className, ...rest }: ComponentProps<typeof RSelect.Label>) {
  return <RSelect.Label className={cx('k-menu-label', className)} {...rest} />;
}
/** A line between groups of choices. */
export function SelectSeparator({ className, ...rest }: ComponentProps<typeof RSelect.Separator>) {
  return <RSelect.Separator className={cx('k-menu-separator', className)} {...rest} />;
}

export interface CommandProps extends ComponentProps<typeof C> {
  /** What the list is for, for screen readers. @default "Commands" */
  label?: string;
}

/** A searchable list of actions or things, worked from the keyboard. */
export function Command({ className, label = 'Commands', ...rest }: CommandProps) {
  return <C label={label} className={cx('k-command', className)} {...rest} />;
}
/** The search box of a Command. */
export function CommandInput(props: ComponentProps<typeof C.Input>) {
  const [box, input] = outer(props);
  return (
    <div {...box} className={cx('k-command-search', box.className)}>
      <Icon name="search" size="md" />
      <C.Input {...input} />
    </div>
  );
}
/** Holds the groups and items of a Command. */
export function CommandList({ className, ...rest }: ComponentProps<typeof C.List>) {
  return <C.List className={cx('k-command-list', className)} {...rest} />;
}
/** Shown when the search finds nothing. */
export function CommandEmpty({ className, ...rest }: ComponentProps<typeof C.Empty>) {
  return <C.Empty className={cx('k-command-empty', className)} {...rest} />;
}
/** Items that belong together, with a heading. */
export function CommandGroup({ className, ...rest }: ComponentProps<typeof C.Group>) {
  return <C.Group className={cx('k-command-group', className)} {...rest} />;
}

export interface CommandItemProps extends ComponentProps<typeof C.Item> {
  /** An icon before the text. */
  icon?: IconName;
}
/** One thing to pick in a Command. */
export function CommandItem({ icon, className, children, ...rest }: CommandItemProps) {
  return (
    <C.Item className={cx('k-menu-item', className)} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </C.Item>
  );
}
/** The key for an item, at its end. */
export const CommandShortcut = part('span', 'k-menu-shortcut');

export interface ComboboxOption {
  value: string;
  label: string;
}

export interface ComboboxProps extends Omit<
  ComponentProps<'button'>,
  'value' | 'defaultValue' | 'onChange'
> {
  /** The choices, each with a value and a label. */
  options: ComboboxOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** @default "Choose one" */
  placeholder?: string;
  /** @default "Search" */
  searchPlaceholder?: string;
  /** Says that nothing matches. @default "Nothing matches." */
  emptyText?: string;
  /** Starts with the list open. @default false */
  defaultOpen?: boolean;
  /** @default "md" @token control */
  size?: 'sm' | 'md' | 'lg';
}

/** Picks one choice from a long list by typing. */
export function Combobox(props: ComboboxProps) {
  const {
    options,
    value: _value,
    defaultValue: _defaultValue,
    onValueChange,
    placeholder = 'Choose one',
    searchPlaceholder = 'Search',
    emptyText = 'Nothing matches.',
    defaultOpen = false,
    size = 'md',
    className,
    ...rest
  } = props;
  const [open, setOpen] = useState(defaultOpen);
  const [picked, setOwn] = useValue(props);
  const label = options.find((o) => o.value === picked)?.label;
  const field = useField(rest);
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RPopover.Root open={open} onOpenChange={setOpen}>
        <RPopover.Trigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            className={cx('k-input', 'k-select-trigger', `k-control-${size}`, className)}
            data-placeholder={label === undefined ? '' : undefined}
            {...field}
            {...rest}
          >
            <span className="k-truncate">{label ?? placeholder}</span>
            <Icon name="chevrons-up-down" size="sm" />
          </button>
        </RPopover.Trigger>
        <RPopover.Portal>
          <RPopover.Content
            align="start"
            sideOffset={4}
            collisionPadding={8}
            aria-label={searchPlaceholder}
            className="k-menu k-combobox-content"
            onOpenAutoFocus={keepFocusOutside}
            dir={dir}
          >
            <C label={searchPlaceholder}>
              <CommandInput placeholder={searchPlaceholder} />
              <CommandList>
                <CommandEmpty>{emptyText}</CommandEmpty>
                {options.map((o) => (
                  <C.Item
                    key={o.value}
                    value={o.value}
                    keywords={[o.label]}
                    className="k-menu-item"
                    onSelect={() => {
                      setOwn(o.value);
                      onValueChange?.(o.value);
                      setOpen(false);
                    }}
                  >
                    <span className="k-truncate">{o.label}</span>
                    {o.value === picked && <Icon name="check" size="sm" className="k-menu-check" />}
                  </C.Item>
                ))}
              </CommandList>
            </C>
          </RPopover.Content>
        </RPopover.Portal>
      </RPopover.Root>
    </>
  );
}

/**
 * A panel that opens because the screen starts that way, not because someone pressed something, must
 * not pull the keyboard away from the page the screen is shown in.
 */
export function keepFocusOutside(event: Event): void {
  if (!document.hasFocus()) event.preventDefault();
}

/** The same for a Select, which focuses its picked item with no way to say no. */
function holdFocus(list: HTMLElement | null): void {
  if (!list || document.hasFocus()) return;
  const held = [
    list.closest<HTMLElement>('[role="listbox"]'),
    ...list.querySelectorAll('*'),
  ].filter((e) => e instanceof HTMLElement);
  for (const e of held) e.focus = () => {};
  const release = () => held.forEach((e) => Reflect.deleteProperty(e, 'focus'));
  window.addEventListener('focus', release, { once: true });
}
