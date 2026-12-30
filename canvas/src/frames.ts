// The frames that run artboards beside the ones that are edited: to play a design, or to see a screen
// at several widths. Each is told the kit, then its artboard, and after that only what changed.
import type { Host } from './ArtboardFrame';
import type { PlayedOn } from './player';
import type { FromFrame, ToFrame } from './protocol';

type Load = Extract<ToFrame, { type: 'load' }>;

export abstract class Frames implements Host {
  protected frames = new Map<string, (message: ToFrame) => void>();
  protected started = new Set<string>();
  /** What each frame was last told to draw, and with which props. */
  private told = new Map<string, { how: string; props: string }>();

  constructor(protected readonly editor: PlayedOn) {}

  get page() {
    return this.editor.page;
  }

  protected get state() {
    return this.editor.getState();
  }

  /** What a frame draws now, or null while it has nothing to draw. */
  protected abstract loadOf(id: string): Load | null;
  abstract heard(id: string, message: FromFrame): void;

  attach = (id: string, post: (message: ToFrame) => void): (() => void) => {
    this.frames.set(id, post);
    this.started.delete(id);
    this.told.delete(id);
    return () => {
      if (this.frames.get(id) !== post) return;
      this.frames.delete(id);
      this.started.delete(id);
      this.told.delete(id);
      this.gone(id);
    };
  };
  /** A frame was taken away. */
  protected gone(_id: string) {}

  /** Other styles for the same kit. */
  restyle(message: ToFrame) {
    for (const id of this.started) this.frames.get(id)?.(message);
  }

  protected send(id: string) {
    const post = this.frames.get(id);
    const { kit } = this.state;
    if (!post || !kit || !this.started.has(id)) return;
    let told = this.told.get(id);
    if (!told) {
      post({ type: 'kit', module: kit.module, css: kit.css });
      this.told.set(id, (told = { how: '', props: '' }));
    }
    const load = this.loadOf(id);
    if (!load) return;
    const { code: _, libraries: _libraries, props, sample, ...rest } = load;
    const next = { how: JSON.stringify(rest), props: JSON.stringify({ props, sample }) };
    if (next.how !== told.how) post(load);
    else if (next.props !== told.props) post({ type: 'props', props, sample });
    this.told.set(id, next);
  }

  /** What every frame needs when it is ready, or asks for a file. Whether that was all it said. */
  protected serve(id: string, m: FromFrame): boolean {
    if (m.type === 'ready') {
      this.started.add(id);
      this.send(id);
    } else if (m.type === 'asset')
      this.editor.giveFile(
        m,
        (answer) => this.frames.get(id)?.(answer),
        () => this.started.has(id),
      );
    else return false;
    return true;
  }
}
