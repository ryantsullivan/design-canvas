// What is typed between the press that opens words and the moment they have the keyboard.

const FIELDS = 'input, textarea, select, [contenteditable], [role="menu"], [role="dialog"]';
/** What Enter and the space bar press. On the canvas itself that is the name of what is selected. */
const PRESSED = 'button, a[href]';
const CANVAS = '#dz-stage';

/** What a key types into words that have the keyboard, or null when it does something else. */
export function typing(e: KeyboardEvent): string | null {
  if (e.isComposing) return null;
  // AltGraph makes letters, and is told as both of these on some systems.
  if ((e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState('AltGraph')) return null;
  return [...e.key].length === 1 || e.key === 'Enter' || e.key === 'Backspace' ? e.key : null;
}

/** Which way a key goes through the screens of a presentation. */
export function steps(e: KeyboardEvent): 1 | -1 | null {
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return null;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') return 1;
  return e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : null;
}

/** The same where nothing has the keyboard that takes such keys itself. */
export function typedBy(e: KeyboardEvent): string | null {
  const at = e.target instanceof Element ? e.target : null;
  if (at?.closest(FIELDS)) return null;
  const presses = e.key === 'Enter' || e.key === ' ';
  return presses && at?.closest(PRESSED) && !at.closest(CANVAS) ? null : typing(e);
}

type Move = 'Tab' | 'Shift+Tab' | 'Escape';
/** Whether a key goes on from the cell of a table that is typed in: Tab, or Escape once there are words. */
export function movingOn(e: KeyboardEvent, words: boolean): Move | null {
  if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.shiftKey) return e.key === 'Tab' ? 'Shift+Tab' : null;
  return e.key === 'Tab' || (e.key === 'Escape' && words) ? e.key : null;
}
/** Whether what was kept is such a key. */
export const isMove = (key: string) => key === 'Tab' || key === 'Shift+Tab' || key === 'Escape';

/** What `words` are once such keys are pressed at their end. */
export function wordsOf(typed: string[], words = ''): string {
  for (const key of typed) {
    if (key === 'Backspace') words = [...words].slice(0, -1).join('');
    else if (key !== 'Enter') words += key;
    else if (words) words += '\n';
  }
  return words;
}

/**
 * Keep every letter that is pressed from now on. What this gives back ends that and says which. A press
 * elsewhere, Escape and Tab end it too, since the person then goes on to something else. `left` says that
 * Escape or Tab did: those can leave what is picked as it is. In the cells of a table, `cells`, Tab goes on
 * to the next one and Escape ends what was typed, so both are kept among the letters.
 */
export function holdKeys(cells = false): () => { typed: string[]; left: boolean } {
  const typed: string[] = [];
  let left = false;
  const key = (e: KeyboardEvent) => {
    const moves = cells ? movingOn(e, typed.length > 0) : null;
    if ((e.key === 'Escape' || e.key === 'Tab') && !moves) {
      left = true;
      return end();
    }
    const one = moves ?? typedBy(e);
    if (!one) return;
    typed.push(one);
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const end = () => {
    removeEventListener('keydown', key, true);
    removeEventListener('pointerdown', end, true);
  };
  addEventListener('keydown', key, true);
  addEventListener('pointerdown', end, true);
  return () => {
    end();
    return { typed, left };
  };
}

/**
 * The browser takes a moment to give a frame the keyboard, and until then the page hears what is pressed.
 * Give `frame` the keyboard, and those keys. `left` is called once something else gets it.
 */
export function focusFrame(
  frame: HTMLIFrameElement,
  give: (typed: string) => void,
  left: () => void,
) {
  const key = (e: KeyboardEvent) => {
    if (document.activeElement !== frame) return;
    // Escape and Tab are for the words too, which are not open yet as far as the page can tell.
    const ends = e.key === 'Escape' || (e.key === 'Tab' && !e.shiftKey);
    const typed = ends && !e.isComposing ? e.key : typing(e);
    if (!typed) return;
    give(typed);
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  addEventListener('keydown', key, true);
  frame.focus();
  // Some may still be on their way to the page when the frame has the keyboard, so this goes on until
  // something else gets it.
  frame.addEventListener(
    'blur',
    () => {
      removeEventListener('keydown', key, true);
      left();
    },
    { once: true },
  );
}
