import type { ComponentProps, ReactNode } from 'react';
import { cx } from './lib';

// Parts for structure before polish. They work in any artboard, but belong with wireframe mode
// (data-fidelity="wireframe"), where every other component turns gray as well.

export interface PlaceholderProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** What will be here, such as "Product photo". */
  label?: string;
  /** Width divided by height, such as 16/9. */
  ratio?: number;
  /** Any CSS length. Leave it out when ratio is set. */
  height?: string;
}
/** A crossed box where a picture, video or map will go. */
export function Placeholder({ label, ratio, height, className, style, ...rest }: PlaceholderProps) {
  return (
    <div
      role="img"
      aria-label={label ?? 'Picture'}
      className={cx('k-placeholder', className)}
      style={{ aspectRatio: ratio, height: height ?? (ratio ? undefined : '8rem'), ...style }}
      {...rest}
    >
      <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
        <path d="M0 0 100 100M100 0 0 100" vectorEffect="non-scaling-stroke" />
      </svg>
      {label && <span>{label}</span>}
    </div>
  );
}

export interface TextLinesProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** How many lines. The last one is shorter. @default 3 */
  lines?: number;
  /** @default "body" */
  size?: 'title' | 'body' | 'small';
}
/** Gray bars where text will go, when the words do not matter yet. */
export function TextLines({ lines = 3, size = 'body', className, ...rest }: TextLinesProps) {
  return (
    <div
      role="img"
      aria-label="Text"
      className={cx('k-lines', `k-lines-${size}`, className)}
      {...rest}
    >
      {Array.from({ length: Math.max(1, lines) }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}

export interface BlockProps extends ComponentProps<'div'> {
  /** What the area is for, such as "Filters". */
  label: string;
  /** Any CSS length. */
  height?: string;
}
/** A labeled area of the screen that is not worked out yet. */
export function Block({ label, height, className, style, children, ...rest }: BlockProps) {
  return (
    <div
      className={cx('k-block-area', className)}
      style={{ minHeight: height, ...style }}
      {...rest}
    >
      <span className="k-block-label">{label}</span>
      {children}
    </div>
  );
}

export interface AnnotationProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** The number that ties the note to a spot. */
  number: number;
  /** The note. Leave it out to show only the number at the spot itself. */
  children?: ReactNode;
}
/** A numbered note about how something works, for the people reading the wireframe. */
export function Annotation({ number, className, children, ...rest }: AnnotationProps) {
  return (
    <div className={cx('k-annotation', className)} {...rest}>
      <span className="k-annotation-number">{number}</span>
      {children && <span className="k-annotation-text">{children}</span>}
    </div>
  );
}
