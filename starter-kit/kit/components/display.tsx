import type { ComponentProps, ReactNode } from 'react';
import { Avatar as RAvatar, Progress as RProgress } from 'radix-ui';
import { Icon, type IconName } from './icon';
import { cx, part } from './lib';

export interface CardProps extends ComponentProps<'div'> {
  /** Outline sits flat on the page, raised lifts off it, quiet has no edge. @default "outline" */
  variant?: 'outline' | 'raised' | 'quiet';
  /** Reacts to the pointer, for a card that is itself a link or button. @default false */
  interactive?: boolean;
}

/** Holds one thing and what can be done with it. */
export function Card({ variant = 'outline', interactive, className, ...rest }: CardProps) {
  return (
    <div
      className={cx('k-card', `k-card-${variant}`, interactive && 'k-card-interactive', className)}
      {...rest}
    />
  );
}
/** The top of a Card: a CardTitle, a CardDescription and sometimes a CardAction. */
export const CardHeader = part('div', 'k-card-header');
/** What the Card is about. */
export const CardTitle = part('h3', 'k-card-title');
/** A line under the CardTitle. */
export const CardDescription = part('p', 'k-card-description');
/** A button or menu at the end of a CardHeader. */
export const CardAction = part('div', 'k-card-action');
/** The body of a Card. */
export const CardContent = part('div', 'k-card-content');
/** The bottom of a Card, usually its buttons. */
export const CardFooter = part('div', 'k-card-footer');

type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends ComponentProps<'span'> {
  /** @default "neutral" */
  tone?: Tone;
  /** @default "soft" */
  variant?: 'soft' | 'solid' | 'outline';
  /** Adds a small dot before the text, for a state such as Active. @default false */
  dot?: boolean;
}

/** A word or number that marks a state, a type or a count. The text always says it; color only helps. */
export function Badge({
  tone = 'neutral',
  variant = 'soft',
  dot,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span className={cx('k-badge', `k-badge-${variant}`, `k-status-${tone}`, className)} {...rest}>
      {dot && <span className="k-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export interface AvatarProps extends ComponentProps<typeof RAvatar.Root> {
  /** The person's name. It gives the initials and the accessible name. */
  name: string;
  /** A picture. The initials show until it loads. */
  src?: string;
  /** @default "md" */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]];
  return ends.map((w) => [...(w ?? '')][0]?.toUpperCase() ?? '').join('');
};

/** A person or team, as a picture or their initials. */
export function Avatar({ name, src, size = 'md', className, ...rest }: AvatarProps) {
  return (
    <RAvatar.Root
      role="img"
      aria-label={name}
      className={cx('k-avatar', `k-avatar-${size}`, className)}
      {...rest}
    >
      {src && <RAvatar.Image src={src} alt="" />}
      <RAvatar.Fallback aria-hidden="true">{initials(name)}</RAvatar.Fallback>
    </RAvatar.Root>
  );
}
/** Overlapping Avatars. */
export const AvatarGroup = part('div', 'k-avatar-group');

export interface AlertProps extends Omit<ComponentProps<'div'>, 'title'> {
  /** @default "neutral" */
  tone?: Tone;
  /** An icon other than the tone's own. */
  icon?: IconName;
}

const ALERT_ICONS: Record<Tone, IconName> = {
  neutral: 'info',
  accent: 'info',
  success: 'circle-check',
  warning: 'triangle-alert',
  danger: 'circle-alert',
};

/** A message that stays on the page until its cause is gone. */
export function Alert({ tone = 'neutral', icon, className, children, ...rest }: AlertProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx('k-alert', `k-status-${tone}`, className)}
      {...rest}
    >
      <Icon name={icon ?? ALERT_ICONS[tone]} />
      <div className="k-alert-body">{children}</div>
    </div>
  );
}
/** What happened, in a few words. */
export const AlertTitle = part('p', 'k-alert-title');
/** What it means and what to do. */
export const AlertDescription = part('div', 'k-alert-description');

/** The empty state of a list or screen: what belongs here and how to add the first one. */
export function EmptyState({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cx('k-empty', className)} {...rest} />;
}
export interface EmptyStateIconProps extends ComponentProps<'span'> {
  name: IconName;
}
/** The icon above an EmptyState. */
export function EmptyStateIcon({ name, className, ...rest }: EmptyStateIconProps) {
  return (
    <span className={cx('k-empty-icon', className)} {...rest}>
      <Icon name={name} size="lg" />
    </span>
  );
}
/** What is missing. */
export const EmptyStateTitle = part('h3', 'k-empty-title');
/** Why it is empty and what to do next. */
export const EmptyStateDescription = part('p', 'k-empty-description');
/** The buttons of an EmptyState. */
export const EmptyStateActions = part('div', 'k-empty-actions');

export interface ProgressProps extends ComponentProps<typeof RProgress.Root> {
  /** How much is done, from 0 to max. Leave it out when nobody knows. */
  value?: number | null;
  /** How much all of it is. @default 100 */
  max?: number;
  /** What is in progress, for screen readers. @default "Progress" */
  label?: string;
  /** @default "accent" */
  tone?: 'accent' | 'success' | 'warning' | 'danger';
}

/** How far along something is. */
export function Progress({
  value = null,
  max = 100,
  label = 'Progress',
  tone = 'accent',
  className,
  ...rest
}: ProgressProps) {
  const done = value === null ? null : Math.min(max, Math.max(0, value));
  return (
    <RProgress.Root
      value={done}
      max={max}
      aria-label={label}
      className={cx('k-progress', `k-status-${tone}`, className)}
      {...rest}
    >
      <RProgress.Indicator
        className="k-progress-bar"
        style={done === null ? undefined : { width: `${(done / max) * 100}%` }}
      />
    </RProgress.Root>
  );
}

export interface SpinnerProps extends ComponentProps<'span'> {
  /** @default "md" */
  size?: 'sm' | 'md' | 'lg';
  /** @default "Loading" */
  label?: string;
}
/** Something is loading and will not take long. */
export function Spinner({ size = 'md', label = 'Loading', className, ...rest }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cx('k-spinner', `k-spinner-${size}`, className)}
      {...rest}
    />
  );
}

export interface SkeletonProps extends ComponentProps<'span'> {
  /** @default "text" */
  shape?: 'text' | 'block' | 'circle';
  /** Any CSS length. @default "100%" */
  width?: string;
  /** Any CSS length. */
  height?: string;
}
/** Holds the place of content while it loads. Match the shape of what is coming. */
export function Skeleton({
  shape = 'text',
  width,
  height,
  className,
  style,
  ...rest
}: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('k-skeleton', `k-skeleton-${shape}`, className)}
      style={{ width, height, ...style }}
      {...rest}
    />
  );
}

export interface StatProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** What is counted. */
  label: ReactNode;
  /** The number, already formatted. */
  value: ReactNode;
  /** The change and the period it covers, such as "+12% on last week". */
  delta?: ReactNode;
  /** Which way the number moved. */
  trend?: 'up' | 'down' | 'flat';
  /** Whether the change is welcome; it sets the color. @default "neutral" */
  tone?: 'neutral' | 'success' | 'danger';
  /** A Sparkline or other small extra below. */
  children?: ReactNode;
}
/** One number that matters, with its label and change. */
export function Stat({
  label,
  value,
  delta,
  trend,
  tone = 'neutral',
  className,
  children,
  ...rest
}: StatProps) {
  return (
    <div className={cx('k-stat', className)} {...rest}>
      <div className="k-stat-label">{label}</div>
      <div className="k-stat-value">{value}</div>
      {delta && (
        <div className={cx('k-stat-delta', `k-status-${tone}`)}>
          {trend && (
            <Icon
              name={
                trend === 'up'
                  ? 'arrow-up-right'
                  : trend === 'down'
                    ? 'arrow-down-right'
                    : 'arrow-right'
              }
              size="sm"
            />
          )}
          {delta}
        </div>
      )}
      {children}
    </div>
  );
}

/** Pairs of a term and its value, such as the facts of a record. */
export const DescriptionList = part('dl', 'k-dl');
/** One pair in a DescriptionList: a DescriptionTerm and a DescriptionValue. */
export const DescriptionItem = part('div', 'k-dl-item');
/** The name of a fact. */
export const DescriptionTerm = part('dt', 'k-dt');
/** The fact. */
export const DescriptionValue = part('dd', 'k-dd');

/** A list of Items with hairlines between them. */
export const ItemGroup = part('div', 'k-item-group');
export interface ItemProps extends ComponentProps<'div'> {
  /** Shows the item as the one in view. @default false */
  selected?: boolean;
  /** Reacts to the pointer. @default false */
  interactive?: boolean;
}
/** One row in a list: an ItemMedia, an ItemContent and ItemActions. */
export function Item({ selected, interactive, className, ...rest }: ItemProps) {
  return (
    <div
      data-selected={selected || undefined}
      className={cx('k-item', interactive && 'k-item-interactive', className)}
      {...rest}
    />
  );
}
/** An Avatar, Icon or picture at the start of an Item. */
export const ItemMedia = part('div', 'k-item-media');
/** The text of an Item. */
export const ItemContent = part('div', 'k-item-content');
/** The first line of an Item. */
export const ItemTitle = part('div', 'k-item-title');
/** The second line of an Item. */
export const ItemDescription = part('div', 'k-item-description');
/** A badge, time or buttons at the end of an Item. */
export const ItemActions = part('div', 'k-item-actions');

export interface ImageProps extends ComponentProps<'img'> {
  /** What the picture shows. Use an empty string when it is only decoration. */
  alt: string;
  /** @default "md" @token radius */
  radius?: 'none' | 'sm' | 'md' | 'lg' | 'full';
  /** How the picture fills its box. @default "cover" */
  fit?: 'cover' | 'contain';
}
/** A picture from the design's assets folder. */
export function Image({ radius = 'md', fit = 'cover', alt, className, ...rest }: ImageProps) {
  return (
    <img
      alt={alt}
      className={cx('k-image', `k-radius-${radius}`, `k-fit-${fit}`, className)}
      {...rest}
    />
  );
}
