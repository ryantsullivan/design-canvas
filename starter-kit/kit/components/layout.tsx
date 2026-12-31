import type { ComponentProps, CSSProperties, ElementType } from 'react';
import { ScrollArea as RScrollArea, Separator as RSeparator } from 'radix-ui';
import {
  cx,
  flex,
  part,
  space,
  styles,
  type Align,
  type Justify,
  type Space,
  useDirection,
} from './lib';

type Surface = 'none' | 'canvas' | 'surface' | 'sunken' | 'accent';

interface BoxProps extends Omit<ComponentProps<'div'>, 'color'> {
  /** Space inside the edges, on the space scale. @token space */
  padding?: Space;
  /** Space inside the left and right edges, over padding. @token space */
  paddingX?: Space;
  /** Space inside the top and bottom edges, over padding. @token space */
  paddingY?: Space;
  /** The color behind the content. @default "none" */
  background?: Surface;
  /** The element to render, when a div says too little. @default "div" */
  as?:
    | 'div'
    | 'section'
    | 'article'
    | 'header'
    | 'footer'
    | 'main'
    | 'nav'
    | 'aside'
    | 'form'
    | 'ul'
    | 'ol'
    | 'li';
}

export interface StackProps extends BoxProps {
  /** Space between the children, on the space scale. @default 4 @token space */
  gap?: Space;
  /** Where children sit across the stack. @default "stretch" */
  align?: Align;
  /** Where children sit along the stack. @default "start" */
  justify?: Justify;
}

export interface RowProps extends BoxProps {
  /** Space between the children, on the space scale. @default 3 @token space */
  gap?: Space;
  /** Where children sit across the row. @default "center" */
  align?: Align;
  /** Where children sit along the row. @default "start" */
  justify?: Justify;
  /** Lets children move to a new line when the row is full. @default false */
  wrap?: boolean;
}

export interface GridProps extends BoxProps {
  /** How many equal columns. Leave it out and set minColumn for columns that adapt to the width. */
  columns?: 1 | 2 | 3 | 4 | 5 | 6 | 12;
  /** The narrowest a column may get, such as "16rem". The grid fits as many as it can. */
  minColumn?: string;
  /** Space between the cells, on the space scale. @default 4 @token space */
  gap?: Space;
  /** Where children sit in their row. @default "stretch" */
  align?: Align;
}

const box = (p: { padding?: Space; paddingX?: Space; paddingY?: Space }): CSSProperties => ({
  paddingInline: space(p.paddingX ?? p.padding),
  paddingBlock: space(p.paddingY ?? p.padding),
});
const surface = (background?: Surface) =>
  background && background !== 'none' && `k-bg-${background}`;

/** Children in a column with even space between them. */
export function Stack({
  gap,
  align,
  justify,
  padding,
  paddingX,
  paddingY,
  background,
  as = 'div',
  className,
  style,
  ...rest
}: StackProps) {
  const Tag = as as ElementType;
  return (
    <Tag
      className={cx('k-stack', surface(background), className)}
      style={styles(
        {
          gap: space(gap),
          alignItems: flex(align),
          justifyContent: flex(justify),
          ...box({ padding, paddingX, paddingY }),
        },
        style,
      )}
      {...rest}
    />
  );
}

/** Children side by side with even space between them. */
export function Row({
  gap,
  align,
  justify,
  wrap,
  padding,
  paddingX,
  paddingY,
  background,
  as = 'div',
  className,
  style,
  ...rest
}: RowProps) {
  const Tag = as as ElementType;
  return (
    <Tag
      className={cx('k-row', wrap && 'k-row-wrap', surface(background), className)}
      style={styles(
        {
          gap: space(gap),
          alignItems: flex(align),
          justifyContent: flex(justify),
          ...box({ padding, paddingX, paddingY }),
        },
        style,
      )}
      {...rest}
    />
  );
}

/** Children in equal columns. */
export function Grid({
  columns,
  minColumn,
  gap,
  align,
  padding,
  paddingX,
  paddingY,
  background,
  as = 'div',
  className,
  style,
  ...rest
}: GridProps) {
  const Tag = as as ElementType;
  const template = minColumn
    ? `repeat(auto-fit, minmax(min(${minColumn}, 100%), 1fr))`
    : columns && `repeat(${columns}, minmax(0, 1fr))`;
  return (
    <Tag
      className={cx('k-grid', surface(background), className)}
      style={styles(
        {
          gridTemplateColumns: template || undefined,
          gap: space(gap),
          alignItems: flex(align),
          ...box({ padding, paddingX, paddingY }),
        },
        style,
      )}
      {...rest}
    />
  );
}

export interface ContainerProps extends ComponentProps<'div'> {
  /** The widest the content may get. @default "lg" @token container */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

/** Centers the page content and keeps it from getting too wide. */
export function Container({ size = 'lg', className, ...rest }: ContainerProps) {
  return <div className={cx('k-container', `k-container-${size}`, className)} {...rest} />;
}

export interface ScreenProps extends ComponentProps<'div'> {
  /** @default "canvas" */
  background?: 'canvas' | 'surface' | 'sunken';
}

/** The outermost element of a screen: fills the artboard and sets its background. */
export function Screen({ background = 'canvas', className, ...rest }: ScreenProps) {
  return <div className={cx('k-screen', `k-bg-${background}`, className)} {...rest} />;
}

/** A side panel and the main area next to it. Put a Sidebar and a ScreenMain inside. */
export const ScreenSplit = part('div', 'k-screen-split');
/** The main area of a screen, beside a Sidebar or below a TopBar. */
export const ScreenMain = part('main', 'k-screen-main');

export interface SeparatorProps extends ComponentProps<typeof RSeparator.Root> {
  /** @default "horizontal" */
  orientation?: 'horizontal' | 'vertical';
}

/** A hairline between two groups. */
export function Separator({ className, decorative = true, ...rest }: SeparatorProps) {
  return (
    <RSeparator.Root decorative={decorative} className={cx('k-separator', className)} {...rest} />
  );
}

export interface AspectRatioProps extends ComponentProps<'div'> {
  /** Width divided by height, such as 16/9. @default 1 */
  ratio?: number;
}

/** Holds its content to a fixed shape at any width. */
export function AspectRatio({ ratio = 1, className, style, ...rest }: AspectRatioProps) {
  return (
    <div className={cx('k-aspect', className)} style={{ aspectRatio: ratio, ...style }} {...rest} />
  );
}

/** Scrolls its content inside a fixed height, with a quiet scrollbar. Give it a height. */
export function ScrollArea({
  className,
  children,
  ...rest
}: ComponentProps<typeof RScrollArea.Root>) {
  const [dir, mark] = useDirection(rest.dir);
  return (
    <>
      {mark}
      <RScrollArea.Root className={cx('k-scroll', className)} {...rest} dir={dir}>
        <RScrollArea.Viewport className="k-scroll-view" tabIndex={0}>
          {children}
        </RScrollArea.Viewport>
        <RScrollArea.Scrollbar className="k-scrollbar" orientation="vertical">
          <RScrollArea.Thumb className="k-scroll-thumb" />
        </RScrollArea.Scrollbar>
        <RScrollArea.Scrollbar className="k-scrollbar" orientation="horizontal">
          <RScrollArea.Thumb className="k-scroll-thumb" />
        </RScrollArea.Scrollbar>
      </RScrollArea.Root>
    </>
  );
}
