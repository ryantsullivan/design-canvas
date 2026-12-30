import type { ComponentProps, ElementType } from 'react';
import { cx, part } from './lib';

type Tone = 'default' | 'muted' | 'faint' | 'accent' | 'danger' | 'warning' | 'success' | 'inherit';

export interface HeadingProps extends ComponentProps<'h2'> {
  /** The level in the page outline, from 1 to 6. It also sets the size. @default 2 */
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  /** A size other than the level's own, so the outline stays right. @token size */
  size?: 'display' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  /** @default "sans" @token font */
  font?: 'sans' | 'serif';
}

/** A title. Pick the level for the outline and the size for the look. */
export function Heading({ level = 2, size, font = 'sans', className, ...rest }: HeadingProps) {
  const Tag = `h${level}` as ElementType;
  return (
    <Tag
      className={cx(
        'k-heading',
        `k-heading-${size ?? `h${level}`}`,
        font === 'serif' && 'k-serif',
        className,
      )}
      {...rest}
    />
  );
}

export interface TextProps extends Omit<ComponentProps<'p'>, 'color'> {
  /** @default "md" @token size */
  size?: 'xs' | 'sm' | 'md' | 'body' | 'lg';
  /** @default "default" */
  tone?: Tone;
  /** @default "regular" @token weight */
  weight?: 'regular' | 'medium' | 'semibold';
  /** @default "sans" @token font */
  font?: 'sans' | 'serif' | 'mono';
  align?: 'start' | 'center' | 'end';
  /** Keeps the text on one line and ends it with an ellipsis. @default false */
  truncate?: boolean;
  /** Lines figures up in columns. @default false */
  tabular?: boolean;
  /** @default "p" */
  as?: 'p' | 'span' | 'div' | 'strong' | 'em' | 'time' | 'figcaption' | 'legend';
}

/** A run of text. */
export function Text({
  size = 'md',
  tone = 'default',
  weight,
  font,
  align,
  truncate,
  tabular,
  as = 'p',
  className,
  ...rest
}: TextProps) {
  const Tag = as as ElementType;
  return (
    <Tag
      className={cx(
        'k-text',
        `k-text-${size}`,
        tone !== 'default' && `k-tone-${tone}`,
        weight && `k-weight-${weight}`,
        font && font !== 'sans' && `k-${font}`,
        align && `k-align-${align}`,
        truncate && 'k-truncate',
        tabular && 'k-tabular',
        className,
      )}
      {...rest}
    />
  );
}

export interface LinkProps extends ComponentProps<'a'> {
  /** Accent for links in text, quiet for lists and footers. @default "accent" */
  variant?: 'accent' | 'quiet';
}

/** A link to somewhere else. For something that happens here, use a Button. */
export function Link({ variant = 'accent', href = '#', className, ...rest }: LinkProps) {
  return <a href={href} className={cx('k-link', `k-link-${variant}`, className)} {...rest} />;
}

/** A short piece of code inside a sentence. */
export function Code({ className, ...rest }: ComponentProps<'code'>) {
  return <code className={cx('k-code', className)} {...rest} />;
}

/** A key or key combination, such as ⌘K. */
export function Kbd({ className, ...rest }: ComponentProps<'kbd'>) {
  return <kbd className={cx('k-kbd', className)} {...rest} />;
}

/** Long-form reading text: plain headings, paragraphs, lists and quotes inside it are styled. */
export const Prose = part('div', 'k-prose');
