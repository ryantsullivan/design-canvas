// The pictures of the kit's components in the Insert panel. They are drawn where artboards are, in a frame
// of the browser, which is many times faster than the engine and looks just like what is inserted. They are
// kept until the kit or the theme is another one.
import type { Host } from './ArtboardFrame';
import { CELL, COLUMNS, PAGE, aloneOf, piecesOf, sheetOf, type Piece } from './insertable';
import type { FromFrame, ToFrame } from './protocol';
import type { KitInfo, Studio } from './studio';

/** How long the frame may take to answer. */
const PATIENCE = 20_000;
/** How sharp they are, for screens with small pixels too. */
const SCALE = 1.5;
/** The time between two pictures of a frame, in its sixtieths of a second. What opens is open by then. */
const OPEN = 60;

/** Where the picture of a piece is, as the style of the box that shows it. */
export type Placed = {
  backgroundImage: string;
  backgroundSize: string;
  backgroundPosition: string;
};

/** The frame that draws them now. Each has a `turn` of its own. */
export interface Drawing {
  turn: number;
  width: number;
  height: number;
}

export interface Shown {
  placed: Record<string, Placed>;
  drawing: Drawing | null;
}

/** Where each of `n` pieces is in the picture of a sheet. */
export function placeOf(
  i: number,
  n: number,
): Pick<Placed, 'backgroundSize' | 'backgroundPosition'> {
  const rows = Math.ceil(n / COLUMNS);
  const part = (at: number, all: number) => (all > 1 ? (at / (all - 1)) * 100 : 0);
  return {
    backgroundSize: `${COLUMNS * 100}% ${rows * 100}%`,
    backgroundPosition: `${part(i % COLUMNS, COLUMNS)}% ${part(Math.floor(i / COLUMNS), rows)}%`,
  };
}

class Silent extends Error {}

/** The whole of a picture is of one. */
const whole = (p: Piece, backgroundImage: string) => ({
  [p.name]: { backgroundImage, backgroundSize: '100% 100%', backgroundPosition: '0 0' },
});

export class Pictures implements Host {
  private shown: Shown = { placed: {}, drawing: null };
  private readonly listeners = new Set<() => void>();
  private post: ((message: ToFrame) => void) | null = null;
  private hears: ((message: FromFrame) => void) | null = null;
  /** What they are pictures of. */
  private key = '';
  private urls: string[] = [];
  private turns = 0;
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly of: { readonly studio: Pick<Studio, 'compile'> }) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = (): Shown => this.shown;
  private set(patch: Partial<Shown>) {
    this.shown = { ...this.shown, ...patch };
    this.listeners.forEach((hear) => hear());
  }

  attach = (_id: string, post: (message: ToFrame) => void) => {
    this.post = post;
    return () => {
      if (this.post === post) this.post = null;
    };
  };
  heard = (_id: string, message: FromFrame) => this.hears?.(message);

  /** Have pictures of the components of a kit, unless they are there or on their way. */
  want(kit: KitInfo, dark: boolean) {
    const key = JSON.stringify([kit.id, kit.look, dark]);
    if (key === this.key) return;
    this.key = key;
    this.urls.forEach((url) => URL.revokeObjectURL(url));
    this.urls = [];
    this.set({ placed: {} });
    const all = piecesOf(kit);
    const inRows = all.filter((p) => !p.over);
    const over = all.filter((p) => p.over);
    const wanted = () => this.key === key;
    // One after another: there is one frame at a time.
    this.last = this.last.then(async () => {
      try {
        await this.sheet(kit, dark, inRows, wanted);
        await this.draw(kit, dark, PAGE, over, aloneOf, wanted, whole);
      } catch (e) {
        // The names are there without them, and the next time the panel opens they are tried again.
        console.warn('The components could not be drawn.', e);
        if (wanted()) this.key = '';
      } finally {
        this.hears = null;
        this.set({ drawing: null });
      }
    });
  }

  /** Draw many in one picture. When something is wrong with one of them, each gets a picture of its own. */
  private async sheet(kit: KitInfo, dark: boolean, pieces: Piece[], wanted: () => boolean) {
    const size = {
      width: COLUMNS * CELL.width,
      height: Math.ceil(pieces.length / COLUMNS) * CELL.height,
    };
    const all = (_: Piece[], backgroundImage: string) =>
      Object.fromEntries(
        pieces.map((p, i) => [p.name, { backgroundImage, ...placeOf(i, pieces.length) }]),
      );
    if (await this.draw(kit, dark, size, [pieces], sheetOf, wanted, all)) return;
    await this.draw(kit, dark, CELL, pieces, (p) => sheetOf([p]), wanted, whole);
  }

  /**
   * Take a picture of each of `list` in one frame, as the artboard that `source` makes of it. One that
   * cannot be drawn is left out. Gives whether all are there.
   */
  private async draw<T extends Piece | Piece[]>(
    kit: KitInfo,
    dark: boolean,
    size: { width: number; height: number },
    list: T[],
    source: (one: T) => string,
    wanted: () => boolean,
    place: (one: T, url: string) => Record<string, Placed>,
  ): Promise<boolean> {
    if (list.length === 0 || !wanted()) return true;
    let complete = true;
    await this.next('ready', () => this.set({ drawing: { turn: ++this.turns, ...size } }));
    this.post?.({ type: 'record', scale: SCALE });
    this.post?.({ type: 'kit', module: kit.module, css: kit.css });
    for (const [n, one] of list.entries()) {
      try {
        const image = await this.shoot(kit, dark, source(one), n + 1);
        const url = image && (await urlOf(image));
        if (!url) complete = false;
        else if (!wanted()) URL.revokeObjectURL(url);
        else {
          this.urls.push(url);
          this.set({ placed: { ...this.shown.placed, ...place(one, `url("${url}")`) } });
        }
      } catch (e) {
        // One that never answered will not answer for the next either.
        if (e instanceof Silent) throw e;
        complete = false;
      }
      if (!wanted()) return true;
    }
    return complete;
  }

  private async shoot(kit: KitInfo, dark: boolean, source: string, turn: number) {
    const { code, libraries } = await this.of.studio.compile('pieces', source);
    if (!code) return null;
    await this.next('loaded', () =>
      this.post?.({
        type: 'load',
        rev: turn,
        turn: null,
        code,
        libraries,
        props: {},
        kit: kit.id,
        theme: dark ? 'dark' : 'light',
        wireframe: false,
      }),
    );
    const shot = await this.next('shot', () => this.post?.({ type: 'shoot', tick: turn * OPEN }));
    return shot.image;
  }

  /** Wait for what the frame says next of this kind. */
  private next<T extends FromFrame['type']>(type: T, begin: () => void) {
    return new Promise<Extract<FromFrame, { type: T }>>((done, fail) => {
      const timer = setTimeout(() => fail(new Silent('The frame did not answer.')), PATIENCE);
      this.hears = (message) => {
        if (message.type !== type && message.type !== 'failed') return;
        clearTimeout(timer);
        if (message.type === type) done(message as Extract<FromFrame, { type: T }>);
        else if (message.type === 'failed') fail(new Error(message.message));
      };
      begin();
    });
  }
}

async function urlOf(image: ImageBitmap): Promise<string> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  image.close();
  return URL.createObjectURL(await canvas.convertToBlob());
}
