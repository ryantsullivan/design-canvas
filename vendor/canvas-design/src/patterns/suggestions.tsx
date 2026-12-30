import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check, ChevronDown, ChevronUp, X } from '../icons';
import { IconButton } from '../components/Button';

/** Shortens a change for the card: whitespace folded, at most `max` characters. */
export function clipChange(text: string, max = 90): string {
  const t = text.replace(/\s+/g, ' ');
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

export interface SuggestionCardProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  /** Who suggested it, as shown: "Claude", "You", a name. */
  author: string;
  /** Claude's suggestions are drawn in clay. */
  claude?: boolean;
  /** The card beside the suggestion the person is on. */
  active?: boolean;
  /** Why, in a sentence. */
  reason?: string | null;
  /** The text the suggestion removes, and the text it adds. */
  deleted?: string | null;
  inserted?: string | null;
  /** A short description of the change for the buttons' accessible names: "Replace “x” with “y”". */
  summary: string;
  onAccept: () => void;
  onReject: () => void;
  /** Key hints shown in the buttons' tooltips, usually only on the active card. */
  acceptShortcut?: string;
  rejectShortcut?: string;
}

/**
 * One suggestion, waiting for the person: who, why, and the change, with Accept and Reject. Nothing is
 * applied until the person chooses. Focusable as a whole, so a product can bind Enter and Backspace.
 */
export const SuggestionCard = forwardRef<HTMLElement, SuggestionCardProps>(function SuggestionCard(
  {
    author,
    claude,
    active,
    reason,
    deleted,
    inserted,
    summary,
    onAccept,
    onReject,
    acceptShortcut,
    rejectShortcut,
    className,
    ...rest
  },
  ref,
) {
  return (
    <article
      ref={ref}
      tabIndex={-1}
      className={clsx('dc-suggestion-card', className)}
      data-author={claude ? 'claude' : 'person'}
      data-active={active ? '' : undefined}
      aria-label={`Suggestion from ${author}`}
      {...rest}
    >
      <header className="dc-suggestion-head">
        <span className="dc-suggestion-author">
          <span className="dc-suggestion-dot" aria-hidden="true" />
          {author}
        </span>
        <span className="dc-suggestion-actions">
          <IconButton
            size="sm"
            label="Accept"
            aria-label={`Accept: ${summary}`}
            shortcut={acceptShortcut}
            className="dc-suggestion-accept"
            onClick={onAccept}
          >
            <Check size={16} aria-hidden="true" />
          </IconButton>
          <IconButton
            size="sm"
            label="Reject"
            aria-label={`Reject: ${summary}`}
            shortcut={rejectShortcut}
            className="dc-suggestion-reject"
            onClick={onReject}
          >
            <X size={16} aria-hidden="true" />
          </IconButton>
        </span>
      </header>
      {reason && <p className="dc-suggestion-reason">{reason}</p>}
      <p className="dc-suggestion-change">
        <ChangePreview deleted={deleted} inserted={inserted} />
      </p>
    </article>
  );
});

/** Removed text struck through in red, added text in green, each named for screen readers. */
export function ChangePreview({
  deleted,
  inserted,
}: {
  deleted?: string | null;
  inserted?: string | null;
}) {
  return (
    <>
      {deleted && (
        <del>
          <span className="dc-sr-only">Delete </span>
          {clipChange(deleted)}
        </del>
      )}
      {deleted && inserted && ' '}
      {inserted && (
        <ins>
          <span className="dc-sr-only">Add </span>
          {clipChange(inserted)}
        </ins>
      )}
    </>
  );
}

export interface ReviewBarProps {
  /** "3 suggestions". */
  count: string;
  onPrevious: () => void;
  onNext: () => void;
  previousShortcut?: string;
  nextShortcut?: string;
  /** The settle actions: Accept all and Reject all, usually menus. */
  children?: ReactNode;
}

/** The pill that floats over the bottom of the page while suggestions are open. */
export function ReviewBar({
  count,
  onPrevious,
  onNext,
  previousShortcut,
  nextShortcut,
  children,
}: ReviewBarProps) {
  return (
    <div className="dc-review-bar" role="toolbar" aria-label="Review suggestions">
      <span className="dc-review-count" aria-live="off">
        {count}
      </span>
      <span className="dc-review-nav">
        <IconButton
          size="sm"
          label="Previous suggestion"
          shortcut={previousShortcut}
          onClick={onPrevious}
        >
          <ChevronUp size={16} aria-hidden="true" />
        </IconButton>
        <IconButton size="sm" label="Next suggestion" shortcut={nextShortcut} onClick={onNext}>
          <ChevronDown size={16} aria-hidden="true" />
        </IconButton>
      </span>
      {children}
    </div>
  );
}
