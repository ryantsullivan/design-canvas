// Where the tracks of a grid are, from the styles that the browser worked out.
import type { Track } from '../src/protocol';

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * The columns or rows of a grid, which begin at `from` and have `room`. Without a size for each, as in a
 * subgrid, there are none. `turned` is for columns that go from right to left.
 */
export function tracksOf(
  list: string,
  gap: string,
  align: string,
  from: number,
  room: number,
  turned = false,
): Track[] {
  const sizes = (list.match(/[\d.]+(?=px)/g) ?? []).map(Number);
  const between = parseFloat(gap) || 0;
  const n = sizes.length;
  const long = sizes.reduce((sum, size) => sum + size, between * (n - 1));
  const free = room - long;
  const way = align.split(' ').pop()!;
  const spread = free > 0 ? free : 0;
  const [before, extra] =
    way === 'center'
      ? [free / 2, 0]
      : ['end', 'flex-end', 'right'].includes(way)
        ? [free, 0]
        : way === 'space-between' && n > 1
          ? [0, spread / (n - 1)]
          : way === 'space-around'
            ? [spread / n / 2, spread / n]
            : way === 'space-evenly'
              ? [spread / (n + 1), spread / (n + 1)]
              : [0, 0];
  let at = before;
  return sizes.map((size) => {
    const start = turned ? room - at - size : at;
    at += size + between + extra;
    return { from: round(from + start), size: round(size) };
  });
}

/** How many tracks something takes, or null when its lines have names. `all` is how many there are. */
export function spanOf(start: string, end: string, all: () => number): number | null {
  const spans = [start, end].map((line) => /^span (\d+)$/.exec(line)?.[1]).find(Boolean);
  if (spans) return Number(spans);
  if (start === 'auto' || end === 'auto')
    return [start, end].every((line) => /^(auto|-?\d+)$/.test(line)) ? 1 : null;
  if (![start, end].every((line) => /^-?\d+$/.test(line))) return null;
  const [a, b] = [start, end].map(Number).map((line) => (line < 0 ? all() + 2 + line : line));
  return Math.max(1, Math.abs(b! - a!));
}
