let brush: CanvasRenderingContext2D | null = null;
const known = new Map<string, string>();

/** Any CSS colour as `#rrggbbaa`, which is what a colour picker can take. */
export function hexOf(css: string): string {
  const before = known.get(css);
  if (before) return before;
  brush ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!brush) return '#000000ff';
  brush.clearRect(0, 0, 1, 1);
  // One that is no colour leaves this as it is.
  brush.fillStyle = '#000';
  brush.fillStyle = css;
  brush.fillRect(0, 0, 1, 1);
  const parts = [...brush.getImageData(0, 0, 1, 1).data];
  const hex = `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  known.set(css, hex);
  return hex;
}
