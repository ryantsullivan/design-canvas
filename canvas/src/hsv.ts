// Colors by hue, strength and brightness, which is how a person mixes them.

/** `h` in degrees, the others from 0 to 1. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

/** From `#rrggbb`, with or without how clear it is. */
export function hsvOf(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const v = Math.max(r, g, b);
  const c = v - Math.min(r, g, b);
  const sixth =
    c === 0 ? 0 : v === r ? ((g - b) / c + 6) % 6 : v === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return { h: sixth * 60, s: v === 0 ? 0 : c / v, v };
}

export function hexOfHsv({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    const one = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(one * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${part(5)}${part(3)}${part(1)}`;
}
