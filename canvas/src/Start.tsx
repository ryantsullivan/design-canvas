// What an empty canvas offers: a first draft by Claude, or to begin by hand with an artboard in a common
// size or a template for a board.
import { useEffect, useRef, type ReactNode } from 'react';
import { IconButton, justMade } from '@canvas/design';
import { X } from '@canvas/design/icons';
import { Brief } from './Brief';
import type { Reference } from './design';
import type { Editor } from './editor';
import type { Empty } from './first';
import { SIZES } from './Properties';

/** The space the outline of a screen has, whatever its size. */
const ROOM = 56;

export function Start({
  title,
  of,
  example,
  disabled,
  byHand,
  children,
  onAsked,
  onClose,
}: {
  title: string;
  of: Empty;
  /** Something to ask Claude for, as a person would say it. */
  example: string;
  disabled: boolean;
  /** How to begin without Claude, before the things to begin with. */
  byHand: string;
  children: ReactNode;
  onAsked: () => Promise<void>;
  onClose: () => void;
}) {
  const section = useRef<HTMLElement>(null);
  // Who came here by giving it a title goes on typing.
  useEffect(() => {
    if (!disabled && justMade.take(of.kind, of.path))
      section.current?.querySelector('textarea')?.focus();
  }, [disabled, of.kind, of.path]);
  return (
    <section ref={section} className="dz-start" data-scrolls aria-label={title}>
      <h2>{title}</h2>
      <IconButton label="Close" size="sm" className="dz-start-close" onClick={onClose}>
        <X size={14} aria-hidden="true" />
      </IconButton>
      <p>Say what it is for, and the AI makes the first draft.</p>
      <Brief of={of} example={example} disabled={disabled} onAsked={onAsked} />
      <p className="dz-start-or">{byHand}</p>
      {children}
    </section>
  );
}

/** One thing to begin with: what it looks like, its name, and a few more words. */
export function StartWith({
  look,
  name,
  detail,
  disabled,
  onStart,
}: {
  look: ReactNode;
  name: string;
  detail: string;
  disabled: boolean;
  onStart: () => void;
}) {
  return (
    <button type="button" className="dz-start-with" disabled={disabled} onClick={onStart}>
      <span className="dz-start-look" aria-hidden="true">
        {look}
      </span>
      <span className="dz-start-name">{name}</span>
      <span className="dz-start-detail">{detail}</span>
    </button>
  );
}

interface StartDesignProps {
  editor: Editor;
  of: Empty;
  onAsked: () => Promise<void>;
  onClose: () => void;
}

export function StartDesign({ editor, of, onAsked, onClose }: StartDesignProps) {
  return (
    <Start
      title="Nothing is on this canvas yet."
      of={of}
      example="a sign-in screen for phone and desktop, with a way to get a new password"
      disabled={!editor.editable}
      byHand="Or begin by hand with an artboard. You can change its size later."
      onAsked={onAsked}
      onClose={onClose}
    >
      <div className="dz-start-choices">
        {SIZES.map(({ name, width, height }) => {
          const scale = ROOM / Math.max(width, height);
          return (
            <StartWith
              key={name}
              look={
                <span
                  className="dz-start-screen"
                  style={{ width: width * scale, height: height * scale }}
                />
              }
              name={name}
              detail={`${width} × ${height}`}
              disabled={!editor.editable}
              onStart={() => editor.drawing.begin({ name, width, height })}
            />
          );
        })}
      </div>
    </Start>
  );
}

/** The files that somebody put on the canvas are there, and nothing is drawn from them yet. */
export function StartFromFiles({
  editor,
  of,
  references,
  onAsked,
  onClose,
}: StartDesignProps & { references: Reference[] }) {
  const title = `The AI can draw from ${references.length === 1 ? 'this file' : 'these files'}.`;
  return (
    <section className="dz-start dz-start-files" data-scrolls aria-label={title}>
      <h2>{title}</h2>
      <IconButton label="Close" size="sm" className="dz-start-close" onClick={onClose}>
        <X size={14} aria-hidden="true" />
      </IconButton>
      <Brief
        of={of}
        example="the three screens in this sketch, for a phone"
        files={references.map((r) => ({ name: r.name, path: `${of.path}/${r.file}` }))}
        disabled={!editor.editable}
        onAsked={onAsked}
      />
    </section>
  );
}
