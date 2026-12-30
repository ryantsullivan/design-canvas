// Moving over tiles in rows with the arrow keys.

/** Which of some tiles an arrow key goes to from the one that has the keyboard, by where they
 * are on the screen. */
export function nextTile(tiles: HTMLElement[], key: string): HTMLElement | 'field' | null {
  const at = tiles.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return key === 'ArrowDown' ? (tiles[0] ?? null) : null;
  if (key === 'ArrowRight') return tiles[at + 1] ?? null;
  if (key === 'ArrowLeft') return tiles[at - 1] ?? 'field';
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return null;
  const boxes = tiles.map((t) => t.getBoundingClientRect());
  const from = boxes[at]!;
  const down = key === 'ArrowDown';
  const rows = boxes.map((b) => b.top).filter((top) => (down ? top > from.top : top < from.top));
  if (rows.length === 0) return down ? null : 'field';
  const row = down ? Math.min(...rows) : Math.max(...rows);
  const away = (i: number) => Math.abs(boxes[i]!.left - from.left);
  const inRow = tiles.map((_, i) => i).filter((i) => boxes[i]!.top === row);
  return tiles[inRow.sort((a, b) => away(a) - away(b))[0]!]!;
}
