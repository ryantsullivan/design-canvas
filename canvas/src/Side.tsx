import { createContext, useContext, useRef, type ReactNode } from 'react';
import { IconButton } from '@canvas/design';
import { KeysBack } from './Fields';
import { useFocusKept } from './focusKept';
import { X } from './icons';

export type Panel = 'layers' | 'properties' | 'kit' | 'review' | 'history' | 'comments';

/** The place of a panel: beside the canvas, or over it with a way to close it. */
export function Side({
  over,
  onClose,
  children,
}: {
  /** The panel, while it lies over the canvas. */
  over: Panel | false | null;
  onClose: (() => void) | undefined;
  children: ReactNode;
}) {
  const back = useContext(KeysBack);
  const panel = useRef<HTMLDivElement>(null);
  useFocusKept(panel, back);
  return (
    <div
      ref={panel}
      className="dz-side"
      data-over={over || undefined}
      data-closes={!!onClose || undefined}
      onKeyDown={(e) => {
        // A menu or a field that is open takes the key first. A panel over the canvas closes with it.
        if (e.key === 'Escape' && !e.defaultPrevented && !over && !e.nativeEvent.isComposing)
          back();
      }}
    >
      {children}
      {over && onClose && (
        <IconButton size="sm" label="Close the panel" className="dz-side-close" onClick={onClose}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}

/** On which side a panel lies over the canvas now, for what should stay clear of it. */
export const Lying = createContext<'left' | 'right' | null>(null);

/** The least of the canvas's width that toolbars and cards make do with. */
const LEAST = 232;

/** What a panel leaves of the canvas's width. In a window with next to nothing left, some of it lies under
 * the panel. */
export function besidePanel(room: number, lying: 'left' | 'right' | null, w = LEAST) {
  // As wide as `.dz-side[data-over]` in canvas.css, which lies within the whole window.
  const panel = lying ? Math.min(300, innerWidth - 48) : 0;
  const free = Math.min(room, Math.max(room - panel, w));
  return { x: lying === 'left' ? room - free : 0, w: free };
}
