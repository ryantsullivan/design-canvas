import { IconButton } from '@canvas/design';
import { X } from './icons';

/** Empties a search field that has something in it, in place of the browser's own sign. */
export function ClearButton({ words, onClear }: { words: string; onClear: () => void }) {
  if (!words) return null;
  return (
    <IconButton
      label="Clear the search"
      size="sm"
      className="dz-clear"
      onClick={(e) => {
        // It goes away itself, so the keyboard goes back to the field.
        e.currentTarget.parentElement?.querySelector('input')?.focus();
        onClear();
      }}
    >
      <X size={14} aria-hidden="true" />
    </IconButton>
  );
}
