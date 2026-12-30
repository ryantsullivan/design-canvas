/** How far the handles around something of this width or height stand off it, so that its middle can be pressed. */
export const standOff = (size: number): number => Math.max(0, (32 - size) / 2);
