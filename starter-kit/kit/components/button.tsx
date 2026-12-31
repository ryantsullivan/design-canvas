import type { ComponentProps, MouseEvent } from 'react';
import { Slot, Toggle as RToggle, ToggleGroup as RToggleGroup } from 'radix-ui';
import { Icon, type IconName } from './icon';
import { cx, useDirection } from './lib';

export interface ButtonProps extends ComponentProps<'button'> {
  /** One primary button per view; the rest are secondary or ghost. @default "primary" */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'link';
  /** @default "md" @token control */
  size?: 'sm' | 'md' | 'lg';
  /** Shows a spinner and ignores presses. @default false */
  loading?: boolean;
  /** Fills the width it is given. @default false */
  block?: boolean;
  /** Puts the button's look on the single child, such as a Link. @default false */
  asChild?: boolean;
}

/** Does something when pressed. Say what in one or two words, starting with a verb. */
export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  block,
  asChild,
  className,
  type = 'button',
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const classes = cx(
    'k-button',
    `k-button-${variant}`,
    `k-button-${size}`,
    block && 'k-block',
    className,
  );
  const busy = loading && {
    'aria-busy': true,
    'aria-disabled': true,
    // On the way down, so that a child's own handler is not run either.
    onClickCapture: (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    },
  };
  const spinner = loading && (
    <span className="k-spinner k-spinner-sm" aria-hidden="true" key="spinner" />
  );
  if (asChild) {
    return (
      <Slot.Root className={classes} onClick={onClick as never} {...(rest as object)} {...busy}>
        {/* Only a busy button has something to add; otherwise the child is passed on untouched. */}
        {loading ? [spinner, <Slot.Slottable key="child">{children}</Slot.Slottable>] : children}
      </Slot.Root>
    );
  }
  return (
    <button type={type} className={classes} onClick={onClick} {...rest} {...busy}>
      {spinner}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<
  ButtonProps,
  'loading' | 'block' | 'asChild' | 'children'
> {
  /** The icon inside. */
  icon: IconName;
  /** What the button does, for people who cannot see the icon. */
  label: string;
  /** @default "ghost" */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}

/** A square button with only an icon. Wrap it in a Tooltip when the icon is not obvious. */
export function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cx(
        'k-button',
        'k-icon-button',
        `k-button-${variant}`,
        `k-button-${size}`,
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === 'lg' ? 'lg' : 'md'} />
    </button>
  );
}

export interface ButtonGroupProps extends ComponentProps<'div'> {
  /** What the buttons do together, for screen readers. */
  label?: string;
}

/** Joins related buttons into one control. */
export function ButtonGroup({ label, className, ...rest }: ButtonGroupProps) {
  return (
    <div role="group" aria-label={label} className={cx('k-button-group', className)} {...rest} />
  );
}

export interface ToggleProps extends ComponentProps<typeof RToggle.Root> {
  /** @default "md" @token control */
  size?: 'sm' | 'md' | 'lg';
}

/** A button that stays pressed, such as Bold. */
export function Toggle({ size = 'md', className, ...rest }: ToggleProps) {
  return <RToggle.Root className={cx('k-toggle', `k-button-${size}`, className)} {...rest} />;
}

/** A row of choices where one (type "single") or several (type "multiple") stay pressed. */
export function ToggleGroup({ className, ...rest }: ComponentProps<typeof RToggleGroup.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RToggleGroup.Root className={cx('k-toggle-group', className)} {...rest} dir={dir} />
    </>
  );
}

/** One choice in a ToggleGroup. */
export function ToggleGroupItem({ className, ...rest }: ComponentProps<typeof RToggleGroup.Item>) {
  return <RToggleGroup.Item className={cx('k-toggle', className)} {...rest} />;
}
