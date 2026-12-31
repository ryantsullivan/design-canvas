// What opens at a field for a value that its list does not have: another color, or another size.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { useMenuPlace, type Box as Edges } from '@canvas/design';
import { Popover } from 'radix-ui';
import { isTyping, pressed } from './commands';
import type { Box } from './geometry';

/** How far it is from its button, and from the edges of the window. */
const [GAP, EDGE] = [6, 8];

/** What the lists and cards that open from a bar leave in view, on the screen: what the bar is about. */
export const KeepOff = createContext<(() => Edges | null) | undefined>(undefined);

/** The keys that go a step back or forth in the page. */
const STEPS = ['Mod-Z', 'Mod-Shift-Z', 'Mod-Y'];

export function Beside({
  label,
  className,
  anchor,
  onOpen,
  onPressElsewhere,
  onClose,
  onUndo,
  onRoom,
  children,
}: {
  label: string;
  className: string;
  /** Around the button it opens at, which gets the keyboard back. */
  anchor: RefObject<HTMLElement | null>;
  /** Gives the keyboard to what the person types in. */
  onOpen: () => void;
  /** Keeps what was typed, before the press picks something else that would take it. */
  onPressElsewhere: () => void;
  onClose: () => void;
  /** What it does besides when the page takes a step back or forth. Without it those keys do nothing here. */
  onUndo?: () => void;
  /** Hears what it takes of the page when it opens and whenever it gets wider. */
  onRoom?: (box: Box) => void;
  children: ReactNode;
}) {
  // What is around the button takes no room of its own, so the button is what it opens at.
  const button = () => anchor.current?.querySelector('button');
  const at = useRef({
    getBoundingClientRect: () => button()?.getBoundingClientRect() ?? new DOMRect(),
  });
  const content = useRef<HTMLDivElement>(null);
  const keepOff = useContext(KeepOff);
  const { place, came, look } = useMenuPlace(button, keepOff);
  // What it changes can grow, and the bar goes along.
  useLayoutEffect(look);
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      content.current = el;
      came(el);
    },
    [came],
  );
  const press = useRef(onPressElsewhere);
  press.current = onPressElsewhere;
  useEffect(() => {
    const heard = (e: PointerEvent) => {
      const at = e.target as Element;
      // What opens from it, such as a month to pick a day from, belongs to it.
      if (!content.current?.contains(at) && !at.closest?.('[data-beside]')) press.current();
    };
    window.addEventListener('pointerdown', heard, true);
    return () => window.removeEventListener('pointerdown', heard, true);
  }, []);
  const room = useRef(onRoom);
  room.current = onRoom;
  useEffect(() => {
    let widest = 0;
    const watch = new ResizeObserver(() => {
      const { offsetWidth: w, offsetHeight: h } = content.current!;
      const from = at.current.getBoundingClientRect();
      if (w <= widest || from.width === 0) return;
      widest = w;
      // It may still be on its way there.
      const x = Math.max(EDGE, Math.min(from.right, innerWidth - EDGE) - w);
      const y = Math.max(EDGE, Math.min(from.bottom + GAP, innerHeight - EDGE - h));
      room.current?.({ x, y, w, h });
    });
    watch.observe(content.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={at} />
      <Popover.Portal>
        <Popover.Content
          ref={ref}
          className={`dc-menu ${className}`}
          align="end"
          side={place?.side ?? 'bottom'}
          sideOffset={place?.sideOffset ?? GAP}
          collisionPadding={EDGE}
          // The bar that the button is in goes along with what is picked.
          updatePositionStrategy="always"
          aria-label={label}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            onOpen();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            button()?.focus({ preventScroll: true });
          }}
          // The first press takes back what is typed in a cell.
          onEscapeKeyDown={(e) =>
            document.activeElement?.hasAttribute('data-draft') && e.preventDefault()
          }
          data-undoes={onUndo && ''}
          onKeyDown={(e) => {
            if (e.key === 'Escape') return;
            const back = STEPS.some((keys) => pressed(e.nativeEvent, keys));
            if (onUndo && back && !isTyping(e.target)) onUndo();
            else e.stopPropagation();
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Shows a value before it is written, and takes it off again when the field goes without it. */
export function useTrying<T>(onTry: ((value: T | null) => void) | undefined) {
  const trying = useRef(false);
  const attempt = (value: T | null) => {
    trying.current = value !== null;
    onTry?.(value);
  };
  const leave = useRef(attempt);
  leave.current = attempt;
  useEffect(
    () => () => {
      if (trying.current) leave.current(null);
    },
    [],
  );
  return { attempt, kept: () => void (trying.current = false) };
}
