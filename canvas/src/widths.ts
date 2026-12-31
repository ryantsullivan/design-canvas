// One screen at several widths side by side: at the kit's breakpoints and at its own. Each runs in a
// frame that is as wide, so the screen lays itself out there as it would in a window of that width.
import type { Artboard } from './design';
import type { Editor } from './editor';
import { Frames } from './frames';
import type { FromFrame } from './protocol';
import type { KitInfo } from './studio';

export interface AtWidths {
  artboard: string;
  /** What went wrong at the widths where it could not be drawn. */
  broken: Record<string, string>;
}

export interface Width {
  name: string;
  width: number;
}

/** The widths of a kit that names none. */
const USUAL: Width[] = [
  { name: 'Phone', width: 390 },
  { name: 'Tablet', width: 834 },
  { name: 'Desktop', width: 1280 },
];
/** The most that are shown, and how wide or narrow one can be. */
const [MOST, NARROWEST, WIDEST] = [8, 120, 4000];

/** A length of a kit as pixels. */
function pixels(value: unknown): number | null {
  const found = typeof value === 'string' && /^\s*(\d*\.?\d+)(px|rem|em)\s*$/.exec(value);
  if (!found) return typeof value === 'number' ? value : null;
  return Number(found[1]) * (found[2] === 'px' ? 1 : 16);
}

/** The widths to show an artboard at, from narrow to wide. */
export function widthsFor(kit: KitInfo | null, own: number): Width[] {
  const named: Width[] = [];
  for (const [key, node] of Object.entries(kit?.tokens.base.breakpoint ?? {})) {
    if (key.startsWith('$') || !node || typeof node !== 'object') continue;
    const width = Math.round(pixels((node as { $value?: unknown }).$value) ?? 0);
    if (width < NARROWEST || width > WIDEST || named.some((w) => w.width === width)) continue;
    // As the sizes for a new artboard call it.
    const name = key === 'mobile' ? 'phone' : key.replaceAll('-', ' ');
    named.push({ name: name.charAt(0).toUpperCase() + name.slice(1), width });
  }
  const all = (named.length > 0 ? named : USUAL).slice(0, MOST);
  if (!all.some((w) => w.width === own)) all.push({ name: 'As drawn', width: own });
  return all.sort((a, b) => a.width - b.width);
}

/** The name of the frame that shows a width. */
export const frameAt = (width: number) => `at ${width}`;

export class Widths extends Frames {
  constructor(protected override readonly editor: Editor) {
    super(editor);
  }

  protected override get state() {
    return this.editor.getState();
  }
  get now(): AtWidths | null {
    return this.state.widths;
  }

  open = (id: string) => {
    const artboard = this.editor.artboard(id);
    if (!artboard) return;
    this.editor.player.stop();
    this.editor.talk.aim(false);
    this.editor.drawing.put();
    this.editor.set({
      widths: { artboard: id, broken: {} },
      hovered: null,
      spoken: `${artboard.name} at several widths. Press Escape to go back to the canvas.`,
    });
  };

  close = () => {
    if (this.now) this.editor.set({ widths: null, spoken: 'Back to the canvas.' });
  };

  get artboard(): Artboard | undefined {
    return this.now ? this.editor.artboard(this.now.artboard) : undefined;
  }

  protected loadOf() {
    return this.now && this.editor.loadOf(this.now.artboard);
  }

  /** Take in the design as it is now, which can change while it is looked at. */
  refresh() {
    if (!this.now) return;
    if (!this.artboard) return this.close();
    for (const id of this.frames.keys()) this.send(id);
  }

  heard = (id: string, m: FromFrame) => {
    const { now } = this;
    if (this.serve(id, m)) {
      // It can be used as when it is played, with no links to follow.
      if (m.type === 'ready') this.frames.get(id)?.({ type: 'play', spots: [] });
    } else if (m.type === 'leave') this.close();
    else if (now && (m.type === 'loaded' || m.type === 'failed')) {
      if (m.type === 'loaded') this.editor.takeSamples(now.artboard, m.samples);
      const { [id]: was, ...broken } = now.broken;
      if (m.type === 'failed')
        this.editor.set({ widths: { ...now, broken: { ...broken, [id]: m.message } } });
      else if (was !== undefined) this.editor.set({ widths: { ...now, broken } });
    }
  };
}
