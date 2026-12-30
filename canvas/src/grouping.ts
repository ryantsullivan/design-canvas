// A group around things in the flow, laid out so that nothing moves when it is made.
import type { LaidOut, Track } from './protocol';
import type { StyleValues } from './studio';

const near = (a: number, b: number) => Math.abs(a - b) < 1;

/** The style of a group around `nodes`, which stand one after another in `parent` among `beside` them all. */
export function groupStyle(
  nodes: LaidOut[],
  parent: LaidOut | undefined,
  beside: LaidOut[],
): StyleValues {
  const boxes = nodes.map((n) => n.box);
  if (parent?.lays === 'grid') return inGrid(nodes, parent.tracks);
  const row = parent?.lays === 'row';
  if (!row && parent?.lays !== 'column') return inText(boxes);
  const style: StyleValues = {
    display: 'flex',
    flexDirection: 'inherit',
    alignItems: 'inherit',
    gap: 'inherit',
  };
  if (parent.wraps) style.flexWrap = 'inherit';
  const usual = parent.gap ?? 0;
  // From edge to edge with the margins, which they keep.
  const ends = nodes
    .map(({ box, margins: m }) =>
      row
        ? [box.x - (m?.left ?? 0), box.x + box.w + (m?.right ?? 0)]
        : [box.y - (m?.top ?? 0), box.y + box.h + (m?.bottom ?? 0)],
    )
    .map(([from, to]) => [from, to] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const gaps = ends.slice(1).map(([from], i) => from - ends[i]![1]);
  const long = Math.max(...ends.map(([, to]) => to)) - ends[0]![0];
  const grows = nodes.reduce((sum, n) => sum + (n.grows?.by ?? 0), 0);
  if (grows > 0) {
    // It takes the part of the room that they took together, their gaps included.
    const even = nodes.every((n) => !n.grows || n.grows.even);
    // Those that do not grow have their size, and margins stay as they are.
    const fixed = nodes.reduce((sum, { grows, box, margins: m }) => {
      const around = row ? (m?.left ?? 0) + (m?.right ?? 0) : (m?.top ?? 0) + (m?.bottom ?? 0);
      return sum + around + (grows ? 0 : row ? box.w : box.h);
    }, 0);
    const basis = Math.round((fixed + usual * (nodes.length - 1)) * 100) / 100;
    style.flex = `${grows} 1 ${even ? `${basis}px` : 'auto'}`;
    style[row ? 'minWidth' : 'minHeight'] = 0;
  } else if (gaps.some((gap) => gap > usual + 1)) {
    // Their container pushes them apart. All of them go on being pushed, and some keep their distance.
    if (beside.length === nodes.length) {
      style.justifyContent = 'inherit';
      style[row ? 'width' : 'height'] = '100%';
    } else if (gaps.every((gap) => near(gap, gaps[0]!))) style.gap = Math.round(gaps[0]!);
    else {
      style[row ? 'width' : 'height'] = Math.round(long);
      style.flexShrink = 0;
    }
  }
  return style;
}

type Box = LaidOut['box'];

/** The tracks that something is in: as many as it takes, where most of it is. */
function under(all: Track[], from: number, to: number, span: number | null): number[] {
  const end = (t: Track) => t.from + t.size;
  const ids = all.map((_, i) => i);
  if (span === null) return ids.filter((i) => from < end(all[i]!) - 1 && to > all[i]!.from + 1);
  const n = Math.min(span, all.length);
  // Columns that go from right to left count from there.
  const over = (i: number) => {
    const [a, b] = [all[i]!, all[i + n - 1]!];
    return Math.min(to, Math.max(end(a), end(b))) - Math.max(from, Math.min(a.from, b.from));
  };
  const first = ids.slice(0, all.length - n + 1);
  const best = first.reduce((most, i) => (over(i) > over(most) + 0.5 ? i : most), 0);
  return ids.slice(best, best + n);
}

/** Tracks as the things in them show them: one for each place that something begins at. */
function byPlace(boxes: [number, number][]): Track[] {
  const places = boxes.map(([from]) => from).sort((a, b) => a - b);
  const apart = places.filter((p, i) => i === 0 || !near(p, places[i - 1]!));
  return apart.map((from) => ({
    from,
    size: Math.min(...boxes.filter((b) => near(b[0], from)).map(([, size]) => size)),
  }));
}

/** Over the same columns and rows of the grid, with the same ones in it. */
function inGrid(nodes: LaidOut[], tracks: LaidOut['tracks']): StyleValues {
  const covered = (way: 'columns' | 'rows') => {
    const spans = nodes.map(({ box: b }): [number, number] =>
      way === 'columns' ? [b.x, b.w] : [b.y, b.h],
    );
    const all = tracks?.[way] ?? [];
    // A subgrid does not say where its tracks are.
    if (all.length === 0) return byPlace(spans);
    const on = nodes.flatMap((n, i) => {
      const [from, size] = spans[i]!;
      return under(all, from, from + size, n.spans?.[way] ?? null);
    });
    return on.length > 0 ? all.slice(Math.min(...on), Math.max(...on) + 1) : [];
  };
  const columns = covered('columns');
  const rows = covered('rows');
  const same = columns.every(({ size }) => near(size, columns[0]!.size));
  return {
    display: 'grid',
    gap: 'inherit',
    alignItems: 'inherit',
    justifyItems: 'inherit',
    ...(columns.length > 1
      ? {
          gridColumn: `span ${columns.length}`,
          gridTemplateColumns: same
            ? `repeat(${columns.length}, minmax(0, 1fr))`
            : columns.map(({ size }) => `minmax(0, ${Math.round(size)}fr)`).join(' '),
        }
      : {}),
    ...(rows.length > 1 ? { gridRow: `span ${rows.length}` } : {}),
  };
}

/** Among words and blocks a plain box does, unless they stand on one line. */
function inText(boxes: Box[]): StyleValues {
  const beside = boxes.slice(1).some((b, i) => b.x >= boxes[i]!.x + boxes[i]!.w - 1);
  return beside ? { display: 'inline-block' } : {};
}
