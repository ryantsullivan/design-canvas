import type { ComponentProps, ReactNode } from 'react';
import {
  AlertDialog as RAlert,
  ContextMenu as RContext,
  Dialog as RDialog,
  DropdownMenu as RMenu,
  HoverCard as RHover,
  Popover as RPopover,
  Tooltip as RTooltip,
} from 'radix-ui';
import { Toaster as SonnerToaster, toast } from 'sonner';
import { Icon, type IconName } from './icon';
import { cx, part, useDirection } from './lib';
import { keepFocusOutside } from './select';

/** A window over the page for one short task. Set defaultOpen to design it open. */
export function Dialog(props: ComponentProps<typeof RDialog.Root>) {
  return <RDialog.Root {...props} />;
}
/** Opens the Dialog or Sheet. Use asChild around a Button. */
export function DialogTrigger(props: ComponentProps<typeof RDialog.Trigger>) {
  return <RDialog.Trigger {...props} />;
}
/** Closes the Dialog or Sheet. Use asChild around a Button. */
export function DialogClose(props: ComponentProps<typeof RDialog.Close>) {
  return <RDialog.Close {...props} />;
}
export interface DialogContentProps extends ComponentProps<typeof RDialog.Content> {
  /** @default "md" */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Shows a close button in the corner. @default true */
  closeButton?: boolean;
}
const CloseCorner = () => (
  <RDialog.Close
    className="k-button k-icon-button k-button-ghost k-button-sm k-dialog-close"
    aria-label="Close"
  >
    <Icon name="x" />
  </RDialog.Close>
);
/** The window itself. It needs a DialogTitle. */
export function DialogContent({
  size = 'md',
  closeButton = true,
  className,
  children,
  ...rest
}: DialogContentProps) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RDialog.Portal>
        <RDialog.Overlay className="k-scrim" />
        <RDialog.Content
          className={cx('k-dialog', `k-dialog-${size}`, className)}
          onOpenAutoFocus={keepFocusOutside}
          aria-describedby={undefined}
          {...rest}
          dir={dir}
        >
          {children}
          {closeButton && <CloseCorner />}
        </RDialog.Content>
      </RDialog.Portal>
    </>
  );
}
/** The title and description of a Dialog or Sheet. */
export const DialogHeader = part('div', 'k-dialog-header');
/** What the Dialog asks or does. */
export function DialogTitle({ className, ...rest }: ComponentProps<typeof RDialog.Title>) {
  return <RDialog.Title className={cx('k-dialog-title', className)} {...rest} />;
}
/** A sentence under the DialogTitle. */
export function DialogDescription({
  className,
  ...rest
}: ComponentProps<typeof RDialog.Description>) {
  return <RDialog.Description className={cx('k-dialog-description', className)} {...rest} />;
}
/** The content between the header and the footer. It scrolls when it is long. */
export const DialogBody = part('div', 'k-dialog-body');
/** The buttons, with the main one last. */
export const DialogFooter = part('div', 'k-dialog-footer');

/** A Dialog that must be answered, for something that cannot be undone. */
export function AlertDialog(props: ComponentProps<typeof RAlert.Root>) {
  return <RAlert.Root {...props} />;
}
/** Opens the AlertDialog. Use asChild around a Button. */
export function AlertDialogTrigger(props: ComponentProps<typeof RAlert.Trigger>) {
  return <RAlert.Trigger {...props} />;
}
/** The window of an AlertDialog. */
export function AlertDialogContent({ className, ...rest }: ComponentProps<typeof RAlert.Content>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RAlert.Portal>
        <RAlert.Overlay className="k-scrim" />
        <RAlert.Content
          className={cx('k-dialog', 'k-dialog-sm', className)}
          onOpenAutoFocus={keepFocusOutside}
          {...rest}
          dir={dir}
        />
      </RAlert.Portal>
    </>
  );
}
/** The question, naming the thing it is about. */
export function AlertDialogTitle({ className, ...rest }: ComponentProps<typeof RAlert.Title>) {
  return <RAlert.Title className={cx('k-dialog-title', className)} {...rest} />;
}
/** What will happen. */
export function AlertDialogDescription({
  className,
  ...rest
}: ComponentProps<typeof RAlert.Description>) {
  return <RAlert.Description className={cx('k-dialog-description', className)} {...rest} />;
}
export interface AlertDialogActionProps extends ComponentProps<typeof RAlert.Action> {
  /** @default "danger" */
  variant?: 'primary' | 'danger';
}
/** Goes ahead. Name the action, such as Delete project. */
export function AlertDialogAction({
  variant = 'danger',
  className,
  ...rest
}: AlertDialogActionProps) {
  return (
    <RAlert.Action
      className={cx('k-button', `k-button-${variant}`, 'k-button-md', className)}
      {...rest}
    />
  );
}
/** Changes nothing and closes. */
export function AlertDialogCancel({ className, ...rest }: ComponentProps<typeof RAlert.Cancel>) {
  return (
    <RAlert.Cancel
      className={cx('k-button', 'k-button-secondary', 'k-button-md', className)}
      {...rest}
    />
  );
}

/** A panel that slides in from an edge, for details beside the page. It uses the Dialog parts inside. */
export function Sheet(props: ComponentProps<typeof RDialog.Root>) {
  return <RDialog.Root {...props} />;
}
export interface SheetContentProps extends ComponentProps<typeof RDialog.Content> {
  /** The edge it comes from. Use bottom on a phone. @default "right" */
  side?: 'right' | 'left' | 'bottom' | 'top';
}
/** The panel of a Sheet. It needs a DialogTitle. */
export function SheetContent({ side = 'right', className, children, ...rest }: SheetContentProps) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RDialog.Portal>
        <RDialog.Overlay className="k-scrim" />
        <RDialog.Content
          className={cx('k-sheet', `k-sheet-${side}`, className)}
          onOpenAutoFocus={keepFocusOutside}
          aria-describedby={undefined}
          {...rest}
          dir={dir}
        >
          {children}
          <CloseCorner />
        </RDialog.Content>
      </RDialog.Portal>
    </>
  );
}

/** A small panel that opens beside its trigger and holds controls. */
export function Popover(props: ComponentProps<typeof RPopover.Root>) {
  return <RPopover.Root {...props} />;
}
/** Opens the Popover. Use asChild around a Button. */
export function PopoverTrigger(props: ComponentProps<typeof RPopover.Trigger>) {
  return <RPopover.Trigger {...props} />;
}
/** The panel of a Popover. */
export function PopoverContent({
  className,
  align = 'start',
  sideOffset = 6,
  ...rest
}: ComponentProps<typeof RPopover.Content>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RPopover.Portal>
        <RPopover.Content
          align={align}
          sideOffset={sideOffset}
          collisionPadding={8}
          className={cx('k-popover', className)}
          onOpenAutoFocus={keepFocusOutside}
          {...rest}
          dir={dir}
        />
      </RPopover.Portal>
    </>
  );
}

/** A preview that shows while the pointer rests on a link. Never put the only copy of something in it. */
export function HoverCard(props: ComponentProps<typeof RHover.Root>) {
  return <RHover.Root {...props} />;
}
/** What the pointer rests on. */
export function HoverCardTrigger(props: ComponentProps<typeof RHover.Trigger>) {
  return <RHover.Trigger {...props} />;
}
/** The preview. */
export function HoverCardContent({
  className,
  sideOffset = 6,
  ...rest
}: ComponentProps<typeof RHover.Content>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RHover.Portal>
        <RHover.Content
          sideOffset={sideOffset}
          collisionPadding={8}
          className={cx('k-popover', className)}
          {...rest}
          dir={dir}
        />
      </RHover.Portal>
    </>
  );
}

export interface TooltipProps extends Omit<ComponentProps<typeof RTooltip.Content>, 'content'> {
  /** The words in the tooltip. */
  content: ReactNode;
  /** Starts open, to design it. @default false */
  defaultOpen?: boolean;
  /** @default "top" */
  side?: 'top' | 'right' | 'bottom' | 'left';
}
/** Names the one control inside it when the pointer or keyboard reaches it. */
export function Tooltip({
  content,
  defaultOpen,
  side = 'top',
  className,
  children,
  ...rest
}: TooltipProps) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RTooltip.Provider delayDuration={400}>
        <RTooltip.Root defaultOpen={defaultOpen}>
          <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
          <RTooltip.Portal>
            <RTooltip.Content
              side={side}
              sideOffset={6}
              collisionPadding={8}
              className={cx('k-tooltip', className)}
              {...rest}
              dir={dir}
            >
              {content}
            </RTooltip.Content>
          </RTooltip.Portal>
        </RTooltip.Root>
      </RTooltip.Provider>
    </>
  );
}

/** A list of actions that opens from a button. */
export function DropdownMenu({ modal = false, ...rest }: ComponentProps<typeof RMenu.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  // Not modal: a modal menu hides the page from assistive tech while its controls stay focusable.
  return (
    <>
      {mark}
      <RMenu.Root modal={modal} {...rest} dir={dir} />
    </>
  );
}
/** Opens the DropdownMenu. Use asChild around a Button or IconButton. */
export function DropdownMenuTrigger(props: ComponentProps<typeof RMenu.Trigger>) {
  return <RMenu.Trigger {...props} />;
}
/** The menu. */
export function DropdownMenuContent({
  className,
  align = 'end',
  sideOffset = 4,
  ...rest
}: ComponentProps<typeof RMenu.Content>) {
  return (
    <RMenu.Portal>
      <RMenu.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cx('k-menu', className)}
        {...guard}
        {...rest}
      />
    </RMenu.Portal>
  );
}
// Radix takes this on a menu too, and leaves it out of the type.
const guard = { onOpenAutoFocus: keepFocusOutside } as object;
export interface DropdownMenuItemProps extends ComponentProps<typeof RMenu.Item> {
  icon?: IconName;
  /** The key for it, such as ⌘D. */
  shortcut?: string;
  /** For actions that remove something. @default "default" */
  tone?: 'default' | 'danger';
}
/** One action. */
export function DropdownMenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...rest
}: DropdownMenuItemProps) {
  return (
    <RMenu.Item
      className={cx('k-menu-item', tone === 'danger' && 'k-menu-danger', className)}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
      {shortcut && <span className="k-menu-shortcut">{shortcut}</span>}
    </RMenu.Item>
  );
}
/** An option in the menu that is on or off. */
export function DropdownMenuCheckboxItem({
  className,
  children,
  ...rest
}: ComponentProps<typeof RMenu.CheckboxItem>) {
  return (
    <RMenu.CheckboxItem className={cx('k-menu-item', className)} {...rest}>
      {children}
      <RMenu.ItemIndicator className="k-menu-check">
        <Icon name="check" size="sm" />
      </RMenu.ItemIndicator>
    </RMenu.CheckboxItem>
  );
}
/** A title above some actions. */
export function DropdownMenuLabel({ className, ...rest }: ComponentProps<typeof RMenu.Label>) {
  return <RMenu.Label className={cx('k-menu-label', className)} {...rest} />;
}
/** A line between groups of actions. */
export function DropdownMenuSeparator({
  className,
  ...rest
}: ComponentProps<typeof RMenu.Separator>) {
  return <RMenu.Separator className={cx('k-menu-separator', className)} {...rest} />;
}

/** Actions for the thing under the pointer, opened with the other mouse button. */
export function ContextMenu({ modal = false, ...rest }: ComponentProps<typeof RContext.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RContext.Root modal={modal} {...rest} dir={dir} />
    </>
  );
}
/** The area the ContextMenu belongs to. */
export function ContextMenuTrigger(props: ComponentProps<typeof RContext.Trigger>) {
  return <RContext.Trigger {...props} />;
}
/** The menu of a ContextMenu. */
export function ContextMenuContent({
  className,
  ...rest
}: ComponentProps<typeof RContext.Content>) {
  return (
    <RContext.Portal>
      <RContext.Content className={cx('k-menu', className)} {...rest} />
    </RContext.Portal>
  );
}
export interface ContextMenuItemProps extends ComponentProps<typeof RContext.Item> {
  icon?: IconName;
  shortcut?: string;
  /** @default "default" */
  tone?: 'default' | 'danger';
}
/** One action in a ContextMenu. */
export function ContextMenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...rest
}: ContextMenuItemProps) {
  return (
    <RContext.Item
      className={cx('k-menu-item', tone === 'danger' && 'k-menu-danger', className)}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
      {shortcut && <span className="k-menu-shortcut">{shortcut}</span>}
    </RContext.Item>
  );
}
/** A line between groups of actions in a ContextMenu. */
export function ContextMenuSeparator({
  className,
  ...rest
}: ComponentProps<typeof RContext.Separator>) {
  return <RContext.Separator className={cx('k-menu-separator', className)} {...rest} />;
}

/** Where toasts appear. Put one at the end of the screen, then call toast("Saved"). */
export function Toaster({ className, ...rest }: ComponentProps<typeof SonnerToaster>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <SonnerToaster
        className={cx('k-toaster', className)}
        position="bottom-right"
        icons={{
          success: <Icon name="circle-check" />,
          error: <Icon name="circle-alert" />,
          warning: <Icon name="triangle-alert" />,
          info: <Icon name="info" />,
        }}
        toastOptions={{
          unstyled: true,
          classNames: {
            toast: 'k-toast',
            title: 'k-toast-title',
            description: 'k-toast-description',
            actionButton: 'k-button k-button-secondary k-button-sm',
            cancelButton: 'k-button k-button-ghost k-button-sm',
          },
        }}
        {...rest}
        dir={dir}
      />
    </>
  );
}
export { toast };

export interface ToastProps extends Omit<ComponentProps<'div'>, 'title'> {
  /** @default "neutral" */
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  title: ReactNode;
  description?: ReactNode;
  /** A button, such as Undo. */
  action?: ReactNode;
}
const TOAST_ICONS = {
  neutral: undefined,
  success: 'circle-check',
  warning: 'triangle-alert',
  danger: 'circle-alert',
} as const;
/** A toast drawn in place, to design a screen at the moment one shows. */
export function Toast({
  tone = 'neutral',
  title,
  description,
  action,
  className,
  ...rest
}: ToastProps) {
  const icon = TOAST_ICONS[tone];
  return (
    <div role="status" className={cx('k-toast', `k-status-${tone}`, className)} {...rest}>
      {icon && <Icon name={icon} />}
      <div className="k-toast-text">
        <div className="k-toast-title">{title}</div>
        {description && <div className="k-toast-description">{description}</div>}
      </div>
      {action}
    </div>
  );
}
