import type { ComponentProps } from 'react';
import { Accordion as RAccordion, Collapsible as RCollapsible } from 'radix-ui';
import { Icon } from './icon';
import { cx, outer, useDirection } from './lib';

/** Sections that open one at a time (type "single") or together (type "multiple"). */
export function Accordion({ className, ...rest }: ComponentProps<typeof RAccordion.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RAccordion.Root className={cx('k-accordion', className)} {...rest} dir={dir} />
    </>
  );
}
/** One section. */
export function AccordionItem({ className, ...rest }: ComponentProps<typeof RAccordion.Item>) {
  return <RAccordion.Item className={cx('k-accordion-item', className)} {...rest} />;
}
/** The title that opens and closes the section. */
export function AccordionTrigger({
  children,
  ...props
}: ComponentProps<typeof RAccordion.Trigger>) {
  const [box, rest] = outer(props);
  return (
    <RAccordion.Header {...box} className={cx('k-accordion-header', box.className)}>
      <RAccordion.Trigger className="k-accordion-trigger" {...rest}>
        {children}
        <Icon name="chevron-down" />
      </RAccordion.Trigger>
    </RAccordion.Header>
  );
}
/** What the section holds. */
export function AccordionContent({
  className,
  children,
  ...rest
}: ComponentProps<typeof RAccordion.Content>) {
  return (
    <RAccordion.Content className={cx('k-accordion-content', className)} {...rest}>
      <div className="k-accordion-inner">{children}</div>
    </RAccordion.Content>
  );
}

/** Shows or hides one part of a screen. */
export function Collapsible({ className, ...rest }: ComponentProps<typeof RCollapsible.Root>) {
  return <RCollapsible.Root className={cx('k-collapsible', className)} {...rest} />;
}
/** Opens and closes the Collapsible. Use asChild around a Button. */
export function CollapsibleTrigger(props: ComponentProps<typeof RCollapsible.Trigger>) {
  return <RCollapsible.Trigger {...props} />;
}
/** The part that shows and hides. */
export function CollapsibleContent({
  className,
  ...rest
}: ComponentProps<typeof RCollapsible.Content>) {
  return <RCollapsible.Content className={cx('k-collapsible-content', className)} {...rest} />;
}
