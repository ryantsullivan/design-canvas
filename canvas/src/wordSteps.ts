// The steps of typing that the browser takes back and brings again. It keeps them for a whole page, so what was
// typed in one field is told apart from the rest by the events that the field itself gets.

/** How many steps of the typing are taken back, after an input event of the words. */
export function undoneNow(undone: number, e: Event): number {
  const { inputType } = e as Partial<InputEvent>;
  if (inputType === 'historyUndo') return undone + 1;
  if (inputType === 'historyRedo') return Math.max(0, undone - 1);
  // After new words the browser has nothing to bring back.
  return 0;
}

/**
 * Bring back all that was taken back, and say how many steps that was. `redo` says whether it changed the words.
 * The first one may only put back what the last undo changed elsewhere on the page.
 */
export function stepsBack(undone: number, redo: () => boolean): number {
  let again = 0;
  for (let i = 0; i <= undone && again < undone; i++) if (redo()) again++;
  return again;
}
