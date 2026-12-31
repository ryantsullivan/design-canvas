import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ElementType,
  type ReactNode,
} from 'react';

/** A step on the kit's space scale: 0 is none, 4 is 1rem, 8 is 4rem. */
export type Space = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type Align = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
export type Justify = 'start' | 'center' | 'end' | 'between';

/** Joins class names, skipping the empty ones. */
export const cx = (...names: (string | false | null | undefined)[]): string =>
  names.filter(Boolean).join(' ');

/** A space step as CSS. */
export const space = (step: Space | undefined): string | undefined =>
  step === undefined ? undefined : Number(step) === 0 ? '0' : `var(--space-${step})`;

const FLEX: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  between: 'space-between',
};
export const flex = (value: Align | Justify | undefined): string | undefined =>
  value === undefined ? undefined : (FLEX[value] ?? value);

/** Drops undefined values, so a prop left out never overrides the stylesheet. */
export function styles(own: CSSProperties, given?: CSSProperties): CSSProperties | undefined {
  // Padding given as a style replaces the padding props. React would otherwise write only the one that
  // changed, and the two would undo each other.
  const all = given?.padding !== undefined;
  const set = Object.entries(own).filter(
    ([k, v]) => v !== undefined && !(all && k.startsWith('padding')),
  );
  if (!set.length) return given;
  return { ...Object.fromEntries(set), ...given };
}

/**
 * A value the parent may hold. Once the parent has given one it stays the parent's, so that going back
 * to undefined clears it. A parent that never gives one leaves it here.
 */
export function useValue<T>(props: {
  value?: T;
  defaultValue?: T;
}): [T | undefined, (v: T) => void] {
  const [own, setOwn] = useState(props.defaultValue);
  const [held, setHeld] = useState(props.value !== undefined);
  if (props.value !== undefined && !held) setHeld(true);
  return [held ? props.value : own, setOwn];
}

/**
 * Splits props for a component whose working element sits inside another: what places and styles it
 * goes on the outermost element, the rest, `ref` included, on the element that does the work.
 */
export function outer<T extends { className?: string; style?: CSSProperties }>(
  props: T,
): [Pick<T, 'className' | 'style'>, Omit<T, 'className' | 'style'>] {
  const entries = Object.entries(props);
  const isOuter = ([k]: [string, unknown]) =>
    k === 'className' || k === 'style' || k.startsWith('data-dc-');
  return [
    Object.fromEntries(entries.filter(isOuter)) as Pick<T, 'className' | 'style'>,
    Object.fromEntries(entries.filter((e) => !isOuter(e))) as Omit<T, 'className' | 'style'>,
  ];
}

/**
 * A styled element with no behaviour of its own: its class, then whatever it is given. Used for the
 * named parts of a component, such as a card's header.
 */
export function part<
  T extends
    | 'div'
    | 'span'
    | 'p'
    | 'ul'
    | 'ol'
    | 'li'
    | 'nav'
    | 'header'
    | 'footer'
    | 'aside'
    | 'main'
    | 'dl'
    | 'dt'
    | 'dd'
    | 'section'
    | 'tr'
    | 'td'
    | 'th'
    | 'thead'
    | 'tbody'
    | 'tfoot'
    | 'caption'
    | 'h2'
    | 'h3',
>(tag: T, className: string, extra?: Record<string, string>) {
  const Tag = tag as ElementType;
  return function Part({ className: given, ...rest }: ComponentProps<T>): ReactNode {
    return <Tag className={cx(className, given)} {...extra} {...rest} />;
  };
}

export type Direction = 'ltr' | 'rtl';

/** The parts that go by the direction around them, each with the one it has. */
const following = new Map<() => void, Direction>();
let watching: MutationObserver | undefined;

function follow(read: () => void) {
  if (!watching && typeof MutationObserver !== 'undefined') {
    watching = new MutationObserver(() => following.forEach((_, each) => each()));
    watching.observe(document, { attributeFilter: ['dir'], subtree: true });
  }
  return () => {
    following.delete(read);
    if (following.size > 0) return;
    watching?.disconnect();
    watching = undefined;
  };
}

/**
 * The way the words around a part run, now and when that changes. The behaviour of the part has to know it,
 * and only the page does. The mark goes beside the part and is there until the first look, which comes before
 * anything shows.
 */
export function useDirection(given?: string): [Direction | undefined, ReactNode] {
  const [found, setFound] = useState<Direction>();
  const mark = useRef<HTMLSpanElement>(null);
  const around = useRef<Element>(null);
  const known = given === 'rtl' || given === 'ltr' ? given : undefined;
  useLayoutEffect(() => {
    if (known) return;
    around.current ??= mark.current?.parentElement ?? null;
    const read = () => {
      const at = around.current;
      if (!at) return;
      const now = getComputedStyle(at).direction === 'rtl' ? 'rtl' : 'ltr';
      following.set(read, now);
      setFound(now);
    };
    read();
    return follow(read);
  }, [known]);
  const dir = known ?? found;
  useLayoutEffect(() => {
    // What is in this part may have read what it said before it knew.
    if (dir) following.forEach((has, read) => has !== dir && read());
  }, [dir]);
  return [dir, dir ? null : <span ref={mark} hidden />];
}
