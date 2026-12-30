// A few components in the shape of a kit, enough to work on the canvas without one installed.
import type { CSSProperties, HTMLAttributes } from 'react';

type Rest = HTMLAttributes<HTMLElement>;
const SPACE = ['0', 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (n === '0' ? '0' : `var(--space-${n})`));
const JUSTIFY = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  between: 'space-between',
};
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' };

interface Layout extends Rest {
  gap?: number;
  padding?: number;
  align?: keyof typeof ALIGN;
  justify?: keyof typeof JUSTIFY;
}

const layout =
  (flexDirection: CSSProperties['flexDirection']) =>
  ({ gap = 0, padding = 0, align = 'stretch', justify = 'start', style, ...rest }: Layout) => (
    <div
      {...rest}
      style={{
        display: 'flex',
        flexDirection,
        gap: SPACE[gap],
        padding: SPACE[padding],
        alignItems: ALIGN[align],
        justifyContent: JUSTIFY[justify],
        ...style,
      }}
    />
  );

export const Stack = layout('column');
export const Row = layout('row');

export function Button({
  variant = 'primary',
  style,
  children,
  ...rest
}: Rest & { variant?: 'primary' | 'secondary' }) {
  const primary = variant === 'primary';
  return (
    <button
      type="button"
      {...rest}
      style={{
        height: 40,
        padding: '0 var(--space-4)',
        border: primary ? '1px solid transparent' : '1px solid var(--color-border-strong)',
        borderRadius: 'var(--radius-md)',
        background: primary ? 'var(--color-accent)' : 'var(--color-surface)',
        color: primary ? 'var(--color-accent-text)' : 'var(--color-text)',
        font: 'inherit',
        fontSize: 'var(--size-md)',
        fontWeight: 600,
        ...style,
      }}
    >
      <span>{children}</span>
    </button>
  );
}

export function Card({ style, ...rest }: Rest) {
  return (
    <div
      {...rest}
      style={{
        padding: 'var(--space-4)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--color-surface)',
        ...style,
      }}
    />
  );
}

const part = ({ style, ...rest }: Rest) => (
  <div {...rest} style={{ padding: '0 var(--space-4)', ...style }} />
);
/** Parts of a card that has no room of its own at its sides. */
export const CardHeader = part;
export const CardContent = part;
