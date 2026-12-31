// The start of the top bar of a design or a board: the way to all files, and the title, which is
// renamed where it stands.
import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '@canvas/design';
import { LayoutGrid } from './icons';

export function FileTitle({
  allFiles,
  onAllFiles,
  title,
  path,
  disabled,
  renaming,
  onRenaming,
  onRename,
}: {
  /** Where the page of all files is. */
  allFiles: string;
  /** In place of going there at once, while the canvas may have stopped. */
  onAllFiles?: (() => void) | undefined;
  title: string;
  /** Stands in for a title while there is none. */
  path: string;
  disabled: boolean;
  renaming: boolean;
  onRenaming: (on: boolean) => void;
  /** Says whether the title could be changed. */
  onRename: (title: string) => boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="dz-title">
      <a
        className="dc-breadcrumb-home dz-home-link"
        href={allFiles}
        aria-label="All files"
        onClick={(e) => {
          if (!onAllFiles) return;
          e.preventDefault();
          onAllFiles();
        }}
      >
        {/* In place of the words where there is no room for them. */}
        <LayoutGrid size={16} aria-hidden="true" className="dz-home-short" />
        <span className="dz-home-word">All files</span>
      </a>
      <span aria-hidden="true">/</span>
      {renaming ? (
        <Field
          title={title}
          onDone={(next, back) => {
            // What was typed stays when it cannot be kept now.
            if (next && !onRename(next)) return false;
            onRenaming(false);
            // The field goes with this change, and the keyboard would go with it.
            if (back) requestAnimationFrame(() => button.current?.focus());
            return true;
          }}
        />
      ) : (
        <Tooltip content="Rename">
          <button
            ref={button}
            type="button"
            className="dz-title-name"
            data-bar-title
            dir="auto"
            aria-disabled={disabled || undefined}
            onClick={() => !disabled && onRenaming(true)}
          >
            {title || path}
          </button>
        </Tooltip>
      )}
    </div>
  );
}

/** The field a title is renamed in, where the title stood. */
export function Field({
  title,
  typed = title,
  onDone,
}: {
  title: string;
  /** What the field begins with, where something was typed before. */
  typed?: string;
  /** Gets the new title, or null for none, and whether the keyboard goes back to the title. Says
      whether the field may go. */
  onDone: (title: string | null, back: boolean) => boolean;
}) {
  // It starts as the title was: one that changes meanwhile does not take the words out of the hand.
  const [from] = useState(title);
  const [text, setText] = useState(typed);
  const field = useRef<HTMLInputElement>(null);
  // Only the first of Enter, Escape and leaving the field counts.
  const done = useRef(false);
  const close = (keep: boolean, back: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = text.trim();
    done.current = onDone(keep && next !== from.trim() ? next : null, back);
  };
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  return (
    <span className="dz-title-field" data-bar-title data-text={text}>
      <input
        ref={field}
        aria-label="Title"
        value={text}
        maxLength={200}
        autoComplete="off"
        dir="auto"
        size={1}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => close(true, false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
          e.preventDefault();
          e.stopPropagation();
          close(e.key === 'Enter', true);
        }}
      />
    </span>
  );
}
