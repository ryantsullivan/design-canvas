import type { ComponentProps } from 'react';
import { NavigationMenu as RNav, Tabs as RTabs } from 'radix-ui';
import { Icon, type IconName } from './icon';
import { cx, part, useDirection } from './lib';

/** Switches between views of the same thing. */
export function Tabs({ className, ...rest }: ComponentProps<typeof RTabs.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RTabs.Root className={cx('k-tabs', className)} {...rest} dir={dir} />
    </>
  );
}
export interface TabsListProps extends ComponentProps<typeof RTabs.List> {
  /** Line for the sections of a page, segmented for a small switch. @default "line" */
  variant?: 'line' | 'segmented';
}
/** The row of tabs. */
export function TabsList({ variant = 'line', className, ...rest }: TabsListProps) {
  return <RTabs.List className={cx('k-tabs-list', `k-tabs-${variant}`, className)} {...rest} />;
}
/** One tab. Its value matches a TabsContent. */
export function TabsTrigger({ className, ...rest }: ComponentProps<typeof RTabs.Trigger>) {
  return <RTabs.Trigger className={cx('k-tab', className)} {...rest} />;
}
/** What one tab shows. */
export function TabsContent({ className, ...rest }: ComponentProps<typeof RTabs.Content>) {
  return <RTabs.Content className={cx('k-tabs-content', className)} {...rest} />;
}

/** Where this page sits. Put BreadcrumbItems inside; the last one is this page. */
export function Breadcrumb({ className, children, ...rest }: ComponentProps<'nav'>) {
  return (
    <nav aria-label="Breadcrumb" className={cx('k-breadcrumb', className)} {...rest}>
      <ol>{children}</ol>
    </nav>
  );
}
export interface BreadcrumbItemProps extends ComponentProps<'li'> {
  /** Where the step leads. Leave it out for this page. */
  href?: string;
}
/** One step of a Breadcrumb. */
export function BreadcrumbItem({ href, className, children, ...rest }: BreadcrumbItemProps) {
  return (
    <li className={cx('k-breadcrumb-item', className)} {...rest}>
      {href === undefined ? (
        <span aria-current="page">{children}</span>
      ) : (
        <a href={href}>{children}</a>
      )}
    </li>
  );
}

export interface PaginationProps extends Omit<ComponentProps<'nav'>, 'onChange'> {
  /** The page in view, from 1. */
  page: number;
  /** How many pages there are. */
  pages: number;
  onPageChange?: (page: number) => void;
}
/** Moves through a long list a page at a time. */
export function Pagination({ page, pages, onPageChange, className, ...rest }: PaginationProps) {
  const [dir, mark] = useDirection(rest.dir);
  const [back, on]: IconName[] =
    dir === 'rtl' ? ['chevron-right', 'chevron-left'] : ['chevron-left', 'chevron-right'];
  const near = [1, page - 1, page, page + 1, pages].filter((p) => p >= 1 && p <= pages);
  const shown = [...new Set(near)].sort((a, b) => a - b);
  const step = (to: number, label: string, icon: IconName) => (
    <button
      type="button"
      className="k-button k-icon-button k-button-ghost k-button-sm"
      aria-label={label}
      disabled={to < 1 || to > pages}
      onClick={() => onPageChange?.(to)}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <>
      {mark}
      <nav aria-label="Pages" className={cx('k-pagination', className)} {...rest}>
        {step(page - 1, 'Previous page', back!)}
        {shown.map((p, i) => (
          <span key={p} className="k-page-slot">
            {i > 0 && p - shown[i - 1]! > 1 && <span className="k-page-gap">…</span>}
            <button
              type="button"
              className="k-page"
              aria-label={`Page ${p}`}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPageChange?.(p)}
            >
              {p}
            </button>
          </span>
        ))}
        {step(page + 1, 'Next page', on!)}
      </nav>
    </>
  );
}

/** The bar across the top of a product: a brand, links and the person's menu. */
export const TopBar = part('header', 'k-topbar');
/** The product's name or logo in a TopBar or Sidebar. */
export const Brand = part('div', 'k-brand');

export interface NavProps extends ComponentProps<'nav'> {
  /** What the links are for, when a screen has more than one Nav. @default "Main" */
  label?: string;
  /** @default "vertical" */
  orientation?: 'vertical' | 'horizontal';
}
/** The product's links. Vertical in a Sidebar, horizontal in a TopBar. */
export function Nav({ label = 'Main', orientation = 'vertical', className, ...rest }: NavProps) {
  return (
    <nav aria-label={label} className={cx('k-nav', `k-nav-${orientation}`, className)} {...rest} />
  );
}
/** A small title above some NavItems. */
export const NavLabel = part('div', 'k-nav-label');
export interface NavItemProps extends ComponentProps<'a'> {
  icon?: IconName;
  /** Marks the page in view. @default false */
  active?: boolean;
  /** A count or short word at the end, such as unread items. */
  badge?: string;
}
/** One link in a Nav. */
export function NavItem({
  icon,
  active,
  badge,
  href = '#',
  className,
  children,
  ...rest
}: NavItemProps) {
  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx('k-nav-item', className)}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      <span className="k-nav-text">{children}</span>
      {badge !== undefined && <span className="k-nav-badge">{badge}</span>}
    </a>
  );
}

/** The panel at the side of a product, with its Nav. */
export const Sidebar = part('aside', 'k-sidebar');
/** The top of a Sidebar. */
export const SidebarHeader = part('div', 'k-sidebar-header');
/** The part of a Sidebar that scrolls. */
export const SidebarContent = part('div', 'k-sidebar-content');
/** The bottom of a Sidebar, often the person's account. */
export const SidebarFooter = part('div', 'k-sidebar-footer');

/** A row of links where some open a panel, for the top of a public site. */
export function NavigationMenu({ className, children, ...rest }: ComponentProps<typeof RNav.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RNav.Root className={cx('k-navmenu', className)} {...rest} dir={dir}>
        <RNav.List className="k-navmenu-list">{children}</RNav.List>
      </RNav.Root>
    </>
  );
}
/** One entry of a NavigationMenu: a link, or a trigger with content. */
export function NavigationMenuItem({ className, ...rest }: ComponentProps<typeof RNav.Item>) {
  return <RNav.Item className={cx('k-navmenu-item', className)} {...rest} />;
}
/** Opens the NavigationMenuContent beside it. */
export function NavigationMenuTrigger({
  className,
  children,
  ...rest
}: ComponentProps<typeof RNav.Trigger>) {
  return (
    <RNav.Trigger className={cx('k-navmenu-link', className)} {...rest}>
      {children}
      <Icon name="chevron-down" size="sm" />
    </RNav.Trigger>
  );
}
/** The panel under a NavigationMenuTrigger. */
export function NavigationMenuContent({ className, ...rest }: ComponentProps<typeof RNav.Content>) {
  return <RNav.Content className={cx('k-popover', 'k-navmenu-content', className)} {...rest} />;
}
/** A link in a NavigationMenu or its panel. */
export function NavigationMenuLink({ className, ...rest }: ComponentProps<typeof RNav.Link>) {
  return <RNav.Link className={cx('k-navmenu-link', className)} {...rest} />;
}

/** The steps of a longer task, in order. */
export function Stepper({ className, ...rest }: ComponentProps<'ol'>) {
  return <ol className={cx('k-stepper', className)} {...rest} />;
}
export interface StepProps extends ComponentProps<'li'> {
  /** @default "upcoming" */
  state?: 'done' | 'current' | 'upcoming';
}
/** One step, named by its children. */
export function Step({ state = 'upcoming', className, children, ...rest }: StepProps) {
  return (
    <li
      className={cx('k-step', className)}
      data-state={state}
      aria-current={state === 'current' ? 'step' : undefined}
      {...rest}
    >
      <span className="k-step-mark">
        {state === 'done' && <Icon name="check" size="sm" label="Done" />}
      </span>
      <span>{children}</span>
    </li>
  );
}
