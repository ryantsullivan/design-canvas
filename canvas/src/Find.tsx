import { useEffect, useRef } from 'react';
import { IconButton } from '@canvas/design';
import { besidePanel } from './Side';
import type { Box } from './geometry';
import type { Size } from './view';
import { ChevronDown, ChevronRight, Search, X } from './icons';

/** Where the bar is on the screen, for what keeps off it. As `.dz-find` in canvas.css. */
export function findBarIn(room: Size, lying: 'left' | 'right' | null): Box {
  const free = besidePanel(room.w, lying);
  const w = Math.min(320, Math.max(240, free.w * 0.39), free.w - 24);
  return { x: free.x + free.w - 12 - w, y: 12, w, h: 40 };
}

/**
 * The bar to find words with. It knows nothing of what it searches: the page finds the matches, selects
 * the one shown and moves the view to it.
 */
export function FindBar({
  words,
  onWords,
  at,
  count,
  note,
  onStep,
  onClose,
  again,
}: {
  words: string;
  onWords: (words: string) => void;
  /** The match that is shown, from 0, or -1 while none is. */
  at: number;
  count: number;
  /** Said in place of how many there are, such as while some of it is still being read. */
  note?: string | undefined;
  /** On to the next match, or back to the one before. */
  onStep: (by: 1 | -1) => void;
  /** The page puts the keyboard back on the canvas. */
  onClose: () => void;
  /** Goes up when the person asks for the bar while it is open: its words are selected again. */
  again: number;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [again]);

  const step = useRef(onStep);
  step.current = onStep;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F3' || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target instanceof Element ? e.target : null;
      if (document.querySelector('dialog:modal') || at?.closest('[role="menu"], [role="dialog"]'))
        return;
      e.preventDefault();
      step.current(e.shiftKey ? -1 : 1);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const some = words.trim() !== '';
  const says =
    note ??
    (!some ? '' : count === 0 ? 'No matches' : at < 0 ? `${count}` : `${at + 1} of ${count}`);
  return (
    <div
      className="dz-find"
      role="search"
      aria-label="Find"
      data-region
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <Search size={16} aria-hidden="true" />
      <input
        ref={field}
        type="search"
        aria-label="Find words"
        placeholder="Find words"
        autoComplete="off"
        spellCheck={false}
        value={words}
        onChange={(e) => onWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          e.preventDefault();
          onStep(e.shiftKey ? -1 : 1);
        }}
      />
      <span className="dz-find-says" role="status">
        {says}
      </span>
      <IconButton
        label="Match before"
        shortcut="Shift-F3"
        size="sm"
        disabled={count === 0}
        onClick={() => onStep(-1)}
      >
        <ChevronRight size={16} aria-hidden="true" className="dz-find-up" />
      </IconButton>
      <IconButton
        label="Next match"
        shortcut="F3"
        size="sm"
        disabled={count === 0}
        onClick={() => onStep(1)}
      >
        <ChevronDown size={16} aria-hidden="true" />
      </IconButton>
      <IconButton label="Close" size="sm" onClick={onClose}>
        <X size={16} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
