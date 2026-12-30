import type { ComponentProps } from 'react';
import { Icon } from './icon';
import { cx, part } from './lib';

export interface TableProps extends ComponentProps<'table'> {
  /** @default "comfortable" */
  density?: 'comfortable' | 'compact';
  /** What the table lists, for screen readers. */
  label?: string;
}

/** Rows to compare. It scrolls sideways on its own when the screen is narrow. */
export function Table({
  density = 'comfortable',
  label,
  className,
  style,
  children,
  ...rest
}: TableProps) {
  // The scrolling box is the outermost element, so what a design sets on the table lands on it.
  return (
    <div
      className={cx('k-table-scroll', className)}
      style={style}
      {...(rest as ComponentProps<'div'>)}
    >
      <table className={cx('k-table', `k-table-${density}`)} aria-label={label}>
        {children}
      </table>
    </div>
  );
}
/** The column titles. */
export const TableHeader = part('thead', 'k-thead');
/** The rows. */
export const TableBody = part('tbody', 'k-tbody');
/** Totals below the rows. */
export const TableFooter = part('tfoot', 'k-tfoot');
/** A line of text about the table, below it. */
export const TableCaption = part('caption', 'k-caption');

export interface TableRowProps extends ComponentProps<'tr'> {
  /** @default false */
  selected?: boolean;
}
/** One row. */
export function TableRow({ selected, className, ...rest }: TableRowProps) {
  return <tr data-selected={selected || undefined} className={cx('k-tr', className)} {...rest} />;
}

export interface TableHeadProps extends ComponentProps<'th'> {
  /** Lines numbers up at the end. @default false */
  numeric?: boolean;
  /** Shows that the table is sorted by this column. */
  sorted?: 'ascending' | 'descending';
}
/** The title of a column. */
export function TableHead({ numeric, sorted, className, children, ...rest }: TableHeadProps) {
  return (
    <th
      scope="col"
      aria-sort={sorted}
      className={cx('k-th', numeric && 'k-numeric', className)}
      {...rest}
    >
      {children}
      {sorted && (
        <Icon
          name={sorted === 'ascending' ? 'arrow-up' : 'arrow-down'}
          size="sm"
          className="k-sort"
        />
      )}
    </th>
  );
}

export interface TableCellProps extends ComponentProps<'td'> {
  /** Lines numbers up at the end. @default false */
  numeric?: boolean;
}
/** One value. */
export function TableCell({ numeric, className, ...rest }: TableCellProps) {
  return <td className={cx('k-td', numeric && 'k-numeric', className)} {...rest} />;
}
