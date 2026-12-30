// What an artboard holds past its lower edge. Playing scrolls to it, and a picture of it leaves it out.
import type { LaidOut } from './protocol';

/** Less than this is a line that is a little taller than its box, not something that is missing. */
const LITTLE = 2;

/**
 * How high an artboard of this height would have to be to show all that it holds. What is placed freely can stand
 * over the edge on purpose, as a picture that runs off a poster. So of that only what is past the edge altogether
 * counts, and words that are for the most part.
 */
export function heightOf(nodes: LaidOut[], height: number): number {
  const by = new Map(nodes.map((n) => [n.key, n]));
  const alone = nodes.filter((n) => n.parent === null).length === 1;
  /** It and what it is in, up to the outermost that is placed freely. None when nothing is, as for the one that
   * all is in, which is the artboard itself. */
  const loose = (n: LaidOut): LaidOut[] => {
    const all = [n];
    let last = 0;
    for (let at = n; ;) {
      const above = at.parent === null ? undefined : by.get(at.parent);
      if (at.free && (above || !alone)) last = all.length;
      if (!above || all.includes(above)) break;
      all.push(above);
      at = above;
    }
    return all.slice(0, last);
  };
  /** A sheet that slides in, and what an animation begins with, have their place on the artboard. One can also be
   * kept right at the edge, wherever that is. */
  const slid = ({ at, from, box, free }: LaidOut) =>
    free &&
    box.y >= height - 1 &&
    (box.y <= height + 1 || (!!at && from.y + at.y + LITTLE < height));
  let most = 0;
  for (const n of nodes) {
    const { y, w, h } = n.seen ?? n.box;
    if (w <= 0 || h <= 0) continue;
    const around = loose(n);
    const past = n.words ? y + h / 2 >= height : (around.at(-1)?.box.y ?? 0) >= height;
    if (around.length > 0 && (!past || around.some(slid))) continue;
    // A card is shown whole with the words in it.
    for (const { seen, box } of [n, ...around]) {
      const b = seen ?? box;
      if (b.h > 0) most = Math.max(most, b.y + b.h);
    }
  }
  return Math.ceil(most);
}

/** How many pixels of it are past the lower edge of an artboard of this height, or 0. */
export function belowEdge(nodes: LaidOut[], height: number): number {
  const over = heightOf(nodes, Math.round(height)) - Math.round(height);
  return over > LITTLE ? over : 0;
}
