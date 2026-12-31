// Records animations as videos. Each artboard runs in a frame of its own whose time the page steps from
// one picture to the next, so a slow computer makes the same video as a fast one, only later.
import type { Host } from './ArtboardFrame';
import type { Artboard, Design } from './design';
import type { FromFrame, ToFrame } from './protocol';
import type { Exported, Filming, KitInfo, Studio } from './studio';

/** The clock of a frame that is recorded, in ticks in a second. */
const TICKS = 60;
/** How long a frame may take to begin or to give a picture. */
const PATIENCE = 45_000;
/** How often the studio hears that a recording goes on. */
const BEAT = 3000;
/** A tab in front goes first when Claude asks for a video. */
const YIELD = 1500;
/** The long side a video has at least, when the artboard can be drawn that much sharper. */
const LONG = 1920;
const SHARPEST = 3;

/** How short and how long an animation can be, in seconds. */
export const SHORTEST = 0.1;
export const LONGEST = 120;

export const isAnimation = (a: Artboard) => {
  const { seconds } = a.animation ?? {};
  return typeof seconds === 'number' && seconds >= SHORTEST && seconds <= LONGEST;
};

/** How many pixels a video has for each of the artboard's, when nobody says. */
export const sharpnessOf = ({ width, height }: Pick<Artboard, 'width' | 'height'>) =>
  Math.min(SHARPEST, Math.max(1, Math.floor(LONG / Math.max(width, height))));

/** A recording as the page shows it. */
export interface Recording {
  /** Counts up, so each video begins in a frame of its own. */
  turn: number;
  artboard: Pick<Artboard, 'id' | 'name' | 'width' | 'height'>;
  /** Which video it is of how many, from 1. */
  nth: number;
  of: number;
  /** How much of this one is there, from 0 to 1. */
  done: number;
}

/** What the recorder needs of the editor. */
export interface Recorded {
  getState(): { design: Design; kit: KitInfo | null; recording: Recording | null };
  set(patch: { recording?: Recording | null; note?: string; spoken?: string }): void;
  /** An artboard as it is written now, for a frame to draw. Throws a sentence when it cannot be drawn. */
  readyToDraw(id: string): Promise<Extract<ToFrame, { type: 'load' }>>;
  giveFile(
    ask: Extract<FromFrame, { type: 'asset' }>,
    post: (message: ToFrame) => void,
    there: () => boolean,
  ): void;
  readonly studio: Studio;
}

type Wanted = ({ ok: true } & Exported) | { ok: false; message: string; secret?: boolean };

/** The person or the studio wants no video any more. */
class Stopped extends Error {}

export class Recorder implements Host {
  private post: ((message: ToFrame) => void) | null = null;
  private hears: ((message: FromFrame) => void) | null = null;
  private ends: ((why: Error) => void) | null = null;
  private turns = 0;
  /** Set from the moment a video is asked for until all are done, since only one can be made at once. */
  private busy = false;
  /** Never comes to anything unless the recording is stopped. */
  private stopped: Promise<never> | null = null;
  /** The requests of Claude that this page has seen. */
  private seen = new Set<string>();

  constructor(private readonly editor: Recorded) {}

  attach = (_id: string, post: (message: ToFrame) => void) => {
    this.post = post;
    return () => {
      if (this.post === post) this.post = null;
    };
  };

  heard = (_id: string, message: FromFrame) => {
    const { post } = this;
    if (message.type === 'asset' && post)
      this.editor.giveFile(message, post, () => this.post === post);
    else this.hears?.(message);
  };

  stop = () => this.ends?.(new Stopped('Recording was stopped.'));

  /** Record what the person asked for. */
  async export(args: object): Promise<Wanted> {
    if (this.busy)
      return { ok: false, message: 'Another video is being recorded. Try again once it is done.' };
    this.busy = true;
    try {
      const filming = await this.editor.studio.film(args);
      return filming.ok ? await this.make(filming) : filming;
    } finally {
      this.busy = false;
    }
  }

  /** Claude asked the pages of this design for videos. The first page to take it on records them. */
  async asked(id: string) {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    if (document.hidden) await new Promise((done) => setTimeout(done, YIELD));
    if (this.busy) return;
    this.busy = true;
    try {
      const filming = await this.editor.studio.claimFilm(id);
      if (!filming.ok) return;
      const made = await this.make(filming);
      this.editor.set({ note: made.ok ? 'The video for the AI is ready.' : made.message });
    } catch {
      this.editor.set({ note: 'The canvas did not answer. Nothing was recorded.' });
    } finally {
      this.busy = false;
    }
  }

  private async make(filming: Filming): Promise<Wanted> {
    const { studio } = this.editor;
    const { id, artboards } = filming;
    // It holds for all of them, also while one is put together or handed in.
    const stopped = new Promise<never>((_, fail) => (this.ends = fail));
    // It may be stopped while nothing waits for that.
    stopped.catch(() => {});
    this.stopped = stopped;
    const beat = setInterval(() => {
      studio.filming(id).then(
        (goes) => goes || this.ends?.(new Stopped('The recording is not waited for any more.')),
        // The studio may be back for the next one.
        () => {},
      );
    }, BEAT);
    try {
      let last: Wanted = { ok: false, message: 'There was nothing to record.' };
      for (const [n, artboard] of artboards.entries()) {
        const { video, remarks } = await this.record(artboard, filming, [n + 1, artboards.length]);
        last = await Promise.race([studio.filmed(id, video, remarks), stopped]);
        if (!last.ok) return last;
      }
      return last;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const exact = error instanceof Error && typeof error.cause === 'string' ? error.cause : '';
      await studio.stopFilming(id, exact ? `${message} ${exact}` : message).catch(() => {});
      return { ok: false, message };
    } finally {
      clearInterval(beat);
      this.hears = this.ends = null;
      this.editor.set({ recording: null });
    }
  }

  private async record(id: string, how: Filming, [nth, of]: [number, number]) {
    const { editor } = this;
    const stopped = this.stopped!;
    const load = await Promise.race([editor.readyToDraw(id), stopped]);
    const { design, kit } = editor.getState();
    const artboard = design.artboards.find((a) => a.id === id);
    if (!artboard || !kit) throw new Error(`The artboard ${id} is not there any more.`);
    const { name, width, height } = artboard;
    if (!isAnimation(artboard)) throw new Error(`${name} does not say how long it runs.`);

    let answers: ((message: FromFrame) => void) | null = null;
    let threw: string | null = null;
    this.hears = (message) => {
      if (message.type === 'failed') threw = message.message;
      answers?.(message);
    };
    /** Wait for what the frame says next of this kind. */
    const next = async <T extends FromFrame['type']>(type: T, begin: () => void) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const said = new Promise<Extract<FromFrame, { type: T }>>((done, fail) => {
        answers = (message) => {
          if (threw !== null) fail(new Error(`${name} could not be recorded: ${threw}`));
          else if (message.type === type) done(message as Extract<FromFrame, { type: T }>);
        };
        timer = setTimeout(
          () => fail(new Error(`${name} took too long to draw. Nothing was recorded.`)),
          PATIENCE,
        );
        begin();
      });
      try {
        return await Promise.race([said, stopped]);
      } finally {
        clearTimeout(timer);
      }
    };
    const recording: Recording = {
      turn: ++this.turns,
      artboard: { id, name, width, height },
      nth,
      of,
      done: 0,
    };
    await next('ready', () => editor.set({ recording, spoken: `Recording ${name}.` }));
    const scale = how.scale ?? sharpnessOf(artboard);
    await next('loaded', () => {
      this.post?.({ type: 'record', scale });
      this.post?.({ type: 'kit', module: kit.module, css: kit.css });
      this.post?.({ ...load, sample: how.samples?.[id], theme: how.theme, turn: null });
    });

    const count = Math.max(1, Math.round(artboard.animation!.seconds * how.fps));
    let hidden = false;
    const shoot = (n: number) =>
      next('shot', () => this.post?.({ type: 'shoot', tick: Math.round((n * TICKS) / how.fps) }));
    const { Film } = await import('./film');
    let film: Awaited<ReturnType<typeof Film.of>> | null = null;
    try {
      for (let n = 0; n < count; n++) {
        hidden ||= document.hidden;
        const { image, message } = await shoot(n);
        if (!(image instanceof ImageBitmap))
          throw new Error(`${name} could not be recorded: ${message ?? 'there was no picture.'}`);
        try {
          film ??= await Film.of(image.width, image.height, how.fps);
          await Promise.race([film.add(image, n), stopped]);
        } finally {
          image.close();
        }
        // A bar that moves in small steps is enough, and drawing it takes time of its own.
        const done = Math.floor((100 * (n + 1)) / count) / 100;
        if (done !== editor.getState().recording?.done)
          editor.set({ recording: { ...recording, done } });
      }
      const video = await Promise.race([film!.end(), stopped]);
      const remarks = [
        ...film!.remarks,
        ...(hidden
          ? [
              `The canvas was in a tab that was not in front while ${name} was recorded, so parts that fit themselves to their size may be off.`,
            ]
          : []),
      ];
      return { video, remarks };
    } catch (error) {
      // One that is being put together already cannot be dropped, and is of no use to anybody.
      await film?.drop().catch(() => {});
      throw error;
    }
  }
}
