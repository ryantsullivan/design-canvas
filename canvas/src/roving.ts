import type { KeyboardEvent } from 'react';

/** Left and right move along a toolbar's buttons; Home and End go to its ends. */
export function rove(e: KeyboardEvent<HTMLElement>) {
  const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')];
  const at = buttons.indexOf(document.activeElement as HTMLElement);
  const to = {
    ArrowLeft: (at - 1 + buttons.length) % buttons.length,
    ArrowRight: (at + 1) % buttons.length,
    Home: 0,
    End: buttons.length - 1,
  }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  e.stopPropagation();
  buttons[to]!.focus();
}
