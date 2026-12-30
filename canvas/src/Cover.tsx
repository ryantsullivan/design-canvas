import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The size of the window, as it changes. */
export function useWindowSize() {
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const measure = () => setSize({ w: innerWidth, h: innerHeight });
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);
  return size;
}

/** Something that has the whole window until the person leaves it. The page behind it takes nothing. */
export function Cover(props: {
  label: string;
  /** What screen readers hear, since the page's own voice is behind this. */
  spoken: string;
  /** Whether the keys of the commands that are enabled work here too. */
  commands?: boolean;
  onLeave: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const page = document.getElementById('root')!;
    page.inert = true;
    // What is inside may have taken the keyboard already.
    if (!ref.current!.contains(document.activeElement)) ref.current!.focus();
    return () => {
      page.inert = false;
    };
  }, []);
  return createPortal(
    <div
      ref={ref}
      className="dz-cover"
      role="dialog"
      aria-modal="true"
      data-commands={props.commands || undefined}
      aria-label={props.label}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.stopPropagation();
        props.onLeave();
      }}
    >
      {props.children}
      <div className="dc-sr-only" aria-live="polite">
        {props.spoken}
      </div>
    </div>,
    document.body,
  );
}
