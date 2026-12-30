// Artboards shown to look at, away from the canvas: small, still, and from any design. A frame here
// gets its kit, code and files like one on the canvas does, and nothing it says changes anything.
import type { Host } from './ArtboardFrame';
import type { FromFrame, ToFrame } from './protocol';

/** What one artboard shows. */
export interface Drawing {
  code: string;
  libraries: Record<string, Blob>;
  props: Record<string, unknown>;
  wireframe: boolean;
}

export interface Shelf {
  kit: { module: string; css: string };
  /** The kit's id. */
  name: string;
  file(src: string): Promise<Blob | null>;
}

export class Showcase implements Host {
  private frames = new Map<string, (message: ToFrame) => void>();
  private started = new Set<string>();
  private drawings = new Map<string, Drawing>();
  private told = new Map<string, { text: string; rev: number }>();
  private files = new Map<string, Promise<Blob | null>>();
  private dark = false;

  constructor(private readonly shelf: Shelf) {}

  attach(id: string, post: (message: ToFrame) => void): () => void {
    this.frames.set(id, post);
    return () => {
      if (this.frames.get(id) !== post) return;
      this.frames.delete(id);
      this.started.delete(id);
      this.told.delete(id);
    };
  }

  show(id: string, drawing: Drawing) {
    this.drawings.set(id, drawing);
    this.send(id);
  }
  setDark(dark: boolean) {
    this.dark = dark;
    for (const id of this.frames.keys()) this.send(id);
  }

  private send(id: string) {
    const drawing = this.drawings.get(id);
    if (!drawing || !this.started.has(id)) return;
    const { dark } = this;
    const text = JSON.stringify([drawing, dark]);
    const told = this.told.get(id);
    if (told?.text === text) return;
    const rev = (told?.rev ?? 0) + 1;
    this.told.set(id, { text, rev });
    const theme = dark ? 'dark' : 'light';
    this.frames.get(id)?.({ type: 'load', rev, ...drawing, kit: this.shelf.name, theme });
  }

  heard(id: string, m: FromFrame) {
    if (m.type === 'ready') {
      this.started.add(id);
      this.frames.get(id)?.({ type: 'kit', ...this.shelf.kit });
      this.send(id);
    } else if (m.type === 'asset') {
      this.give(id, m.src, m.has);
    }
  }

  /** Give a frame the file it asks for. One that is there does not change while it is looked at. */
  private give(id: string, src: string, has: number) {
    const asked = this.files.get(src) ?? this.shelf.file(src);
    this.files.set(src, asked);
    const forget = () => {
      if (this.files.get(src) === asked) this.files.delete(src);
    };
    asked.then(
      (file) => {
        if (!file) forget();
        const version = file ? 1 : 0;
        if (version !== has) this.frames.get(id)?.({ type: 'asset', src, file, version });
      },
      () => {
        forget();
        setTimeout(() => this.frames.has(id) && this.give(id, src, has), 3000);
      },
    );
  }
}
