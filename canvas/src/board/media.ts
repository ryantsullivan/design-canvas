// The pictures and videos of a board: bringing files into its folder, and what is drawn of them.
import { addAsset } from '../files';
import type { Size } from '../view';

export const assetUrl = (path: string, src: string): string =>
  `/api/design/asset?${new URLSearchParams({ design: path, src })}`;

/** A picture or a video that is in the folder of a board. */
export interface Taken {
  src: string;
  kind: 'image' | 'video';
  size: Size | null;
}

const NEITHER = 'A board shows pictures and videos, and this is neither.';

/** Put a file into the folder of a board. Fails with a sentence that says why it cannot be used. */
export async function take(path: string, file: File): Promise<Taken> {
  // What is known to be something else is not put in the folder for nothing.
  if (file.type && !/^(image|video)\//.test(file.type)) throw new Error(NEITHER);
  const { src, kind, width, height } = await addAsset(path, file);
  if (kind === 'audio') throw new Error(NEITHER);
  const known = width && height ? { w: width, h: height } : null;
  return { src, kind, size: known ?? (await sizeOf(assetUrl(path, src), kind)) };
}

/** Wait for a picture or a video to say how large it is; nothing when it cannot be shown. */
async function sizeOf(url: string, kind: 'image' | 'video'): Promise<Size | null> {
  const from = await (kind === 'image' ? loadImage(url) : loadFrame(url));
  const size = natural(from);
  letGo(from);
  return size;
}
/** A video that is not shown would keep its connection to the engine, and there are only a few. */
function letGo(from: Drawable | null) {
  if (!(from instanceof HTMLVideoElement)) return;
  from.onerror = from.onloadeddata = from.onseeked = null;
  from.removeAttribute('src');
  from.load();
}
const natural = (from: Drawable | null): Size | null => {
  if (!from) return null;
  const size =
    from instanceof HTMLVideoElement
      ? { w: from.videoWidth, h: from.videoHeight }
      : { w: from.width, h: from.height };
  return size.w > 0 && size.h > 0 ? size : null;
};

type Drawable = HTMLImageElement | HTMLVideoElement;

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((done) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => done(null);
    image.src = url;
  });
}

/** The first frame of a video that has something to see. */
function loadFrame(url: string): Promise<HTMLVideoElement | null> {
  return new Promise((done) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.onloadeddata = () => {
      video.onseeked = () => done(video);
      // Many videos start with a black frame.
      video.currentTime = Math.min(0.1, (video.duration || 0) / 2);
    };
    video.onerror = () => done(null);
    video.src = url;
  });
}

/** The longest side of the small copy that is drawn from far away, which is much quicker. */
const SMALL = 480;
/** How many pictures are held in full. The ones not drawn for the longest go first. */
const HELD = 60;
/** One drawn this short a time ago, in milliseconds, is still in view. */
const RECENT = 2000;
/** How long until a file that was missing is looked for again. */
const AGAIN = 5000;

/** What can be drawn of a picture, which knows its own size. */
export type Drawn = HTMLCanvasElement | HTMLImageElement;

interface Held {
  state: 'loading' | 'there' | 'missing';
  /** When it was last asked for. */
  at: number;
  /** When its file was not there. */
  missed?: number;
  /** When the full picture may be asked for again. While it is on its way that is never. */
  again: number;
  full?: Drawn;
  small?: HTMLCanvasElement;
}

const copyOf = (from: Drawable, size: Size, most: number): HTMLCanvasElement => {
  const by = Math.min(1, most / Math.max(size.w, size.h));
  const sheet = document.createElement('canvas');
  sheet.width = Math.max(1, Math.round(size.w * by));
  sheet.height = Math.max(1, Math.round(size.h * by));
  sheet.getContext('2d')!.drawImage(from, 0, 0, sheet.width, sheet.height);
  return sheet;
};

/** What the pictures and videos of a board look like. Each is loaded when it is first in view. */
export class Media {
  private held = new Map<string, Held>();

  /** `ready` is called when something that was asked for can be drawn. */
  constructor(
    private readonly path: string,
    private readonly ready: () => void,
  ) {}

  /** What to draw for a file at a size on the screen, or whether it is on its way or missing. */
  of(src: string, video: boolean, pixels: number): Drawn | 'loading' | 'missing' {
    const key = `${video ? 'video' : 'image'} ${src}`;
    const now = performance.now();
    let one = this.held.get(key);
    if (!one || (one.missed !== undefined && now - one.missed > AGAIN)) {
      one = { state: 'loading', at: now, again: Infinity };
      void this.load(one, src, video);
    }
    one.at = now;
    // The last asked for is the last in line to go.
    this.held.delete(key);
    this.held.set(key, one);
    if (one.state !== 'there') return one.state;
    if (pixels <= SMALL) return one.small!;
    if (!one.full && now > one.again) {
      one.again = Infinity;
      void this.load(one, src, video);
    }
    return one.full ?? one.small!;
  }

  private async load(one: Held, src: string, video: boolean) {
    const url = assetUrl(this.path, src);
    const from = await (video ? loadFrame(url) : loadImage(url));
    const size = natural(from);
    if (from && size) {
      one.small ??= copyOf(from, size, SMALL);
      one.full = from instanceof HTMLVideoElement ? copyOf(from, size, 1920) : from;
      one.state = 'there';
    } else if (!one.small) {
      one.state = 'missing';
      one.missed = performance.now();
    }
    letGo(from);
    // One whose full picture did not come again makes do with the small one for a while.
    one.again = one.full ? 0 : performance.now() + AGAIN;
    this.trim();
    this.ready();
  }

  private trim() {
    const full = [...this.held.values()].filter((one) => one.full);
    const now = performance.now();
    for (const one of full.slice(0, Math.max(0, full.length - HELD)))
      if (now - one.at > RECENT) delete one.full;
  }

  /** Look for what was missing again the next time it is drawn. */
  retry() {
    for (const one of this.held.values()) {
      if (one.missed !== undefined) one.missed = -Infinity;
      if (one.again !== Infinity) one.again = 0;
    }
  }
}
