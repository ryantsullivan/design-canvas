// Claude's name beside what it works on, in view for as long as that is.
import type { Box } from './geometry';
import { tagBeside } from './view';

export function ClaudeTag({
  box,
  window,
  words,
  marks,
}: {
  box: Box;
  window: { w: number; h: number };
  /** Boxes with words, which it keeps off where it can. */
  words?: Box[];
  /** Marks and cards over the canvas, which it stands beside. */
  marks?: Box[];
}) {
  const { x, y, moved } = tagBeside(box, window, words, marks);
  return (
    <span
      className="dz-claude-name"
      data-moved={moved || undefined}
      style={{ left: x - box.x, top: y - box.y }}
      aria-hidden="true"
    >
      AI
    </span>
  );
}
