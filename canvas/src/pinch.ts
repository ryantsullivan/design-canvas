// Two fingers on the canvas move and scale it, whatever is under them.
import type { Point } from './geometry';
import { zoomed, type View } from './view';

interface Ground {
  getState(): { view: View };
  look(view: View): void;
  /** What is picked now, as a way to pick it again. */
  asPicked(): () => void;
}

/** Listens on `el`, which lies over the canvas `stage`, and says how to stop. `giveUp` ends what the
 * first finger began. */
export function pinches(
  el: HTMLElement,
  stage: HTMLElement,
  ground: Ground,
  giveUp: () => void,
): () => void {
  const fingers = new Map<number, Point>();
  let from: { view: View; mid: Point; apart: number } | null = null;
  /** Once two fingers were down, the one that is left does nothing until it is up too. */
  let pinching = false;
  let pickAgain = () => {};

  const read = () => {
    const [a, b] = [...fingers.values()];
    if (!a || !b) return null;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return { mid, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const begin = () => {
    const now = read();
    from = now && { view: ground.getState().view, ...now };
  };
  const at = (e: PointerEvent): Point => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const take = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    // The first finger of a new touch: whatever was lost of the last one is over.
    if (e.isPrimary) {
      fingers.clear();
      pickAgain = ground.asPicked();
      pinching = false;
    }
    fingers.set(e.pointerId, at(e));
    if (fingers.size < 2) return;
    take(e);
    if (!pinching) {
      giveUp();
      // The first finger did not mean to pick anything.
      pickAgain();
    }
    pinching = true;
    begin();
  };
  const move = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, at(e));
    if (!pinching) return;
    take(e);
    const now = read();
    if (!from || !now) return;
    const { view, mid, apart } = from;
    const scaled = zoomed(view, (view.zoom * now.apart) / apart, mid);
    ground.look({
      ...scaled,
      x: scaled.x + now.mid.x - mid.x,
      y: scaled.y + now.mid.y - mid.y,
    });
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || !pinching) return;
    take(e);
    begin();
    if (fingers.size === 0) pinching = false;
  };
  const all = { capture: true };
  el.addEventListener('pointerdown', down, all);
  el.addEventListener('pointermove', move, all);
  el.addEventListener('pointerup', up, all);
  el.addEventListener('pointercancel', up, all);
  return () => {
    el.removeEventListener('pointerdown', down, all);
    el.removeEventListener('pointermove', move, all);
    el.removeEventListener('pointerup', up, all);
    el.removeEventListener('pointercancel', up, all);
  };
}
