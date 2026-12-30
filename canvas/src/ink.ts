// A line drawn by hand, made of as few points as show the same line.
import type { Point } from './geometry';

/** `points` without the ones that lie nearer than `near` to the line between those kept. */
export function simplified(points: Point[], near: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const parts: [number, number][] = [[0, points.length - 1]];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part;
    const [a, b] = [points[from]!, points[to]!];
    const d = { x: b.x - a.x, y: b.y - a.y };
    const length = Math.hypot(d.x, d.y);
    let [most, at] = [near, -1];
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!;
      // From the piece itself, not the line it is on: a line drawn back over itself keeps its end.
      const t = length
        ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (length * length)))
        : 0;
      const away = Math.hypot(p.x - a.x - t * d.x, p.y - a.y - t * d.y);
      if (away > most) [most, at] = [away, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    parts.push([from, at], [at, to]);
  }
  return points.filter((_, i) => keep[i]);
}
