// Plays an export: everything the player asks of the editor, answered from what the page holds.
import { Player, type PlayedOn } from '../src/player';
import type { ToFrame } from '../src/protocol';
import { sampleNames } from '../src/states';
import { propsOf } from '../src/tweaks';
import { librariesOf, type Copy } from './data';

type State = ReturnType<PlayedOn['getState']> & { dark: boolean };

export class Show implements PlayedOn {
  readonly stays = true;
  readonly page: string;
  readonly player: Player;
  private state: State;
  private listeners = new Set<() => void>();
  private files = new Map<string, Blob>();
  private readonly libraries: Record<string, Blob>;

  constructor(readonly copy: Copy) {
    const { artboards, flows, title, kit } = copy;
    this.page = copy.frame;
    this.libraries = librariesOf(copy);
    this.state = {
      design: {
        title,
        kit: kit.id,
        mode: 'auto',
        artboards,
        flows,
        notes: [],
        references: [],
        tweaks: new Map(),
        suggestions: [],
        review: { state: 'draft', decisions: [] },
      },
      drawn: Object.fromEntries(
        artboards.map((a) => [
          a.id,
          {
            ...copy.drawn[a.id]!,
            libraries: this.libraries,
            elements: [],
            errors: [],
            source: '',
            rev: 1,
          },
        ]),
      ),
      kit: {
        ...kit,
        name: kit.id,
        look: '',
        tokens: { light: {}, dark: {}, base: {} },
        components: {},
        states: { screen: [], optional: [] },
      },
      kitTurn: 1,
      playing: null,
      samples: {},
      sampled: Object.fromEntries(
        Object.entries(copy.drawn).flatMap(([id, { sample }]) => (sample ? [[id, sample]] : [])),
      ),
      spoken: '',
      view: { x: 0, y: 0, zoom: 1 },
      window: { w: 0, h: 0 },
      dark: copy.theme === 'dark',
    };
    this.player = new Player(this);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): State => this.state;
  set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  loadOf(id: string): Extract<ToFrame, { type: 'load' }> | null {
    const artboard = this.state.design.artboards.find((a) => a.id === id);
    const drawn = this.copy.drawn[id];
    if (!artboard || !drawn) return null;
    return {
      type: 'load',
      rev: 1,
      code: drawn.code,
      libraries: this.libraries,
      props: propsOf(drawn.tweaks, drawn.chosen ?? {}),
      sample: this.state.sampled[id],
      kit: this.copy.kit.id,
      theme: this.state.dark ? 'dark' : 'light',
      wireframe: artboard.fidelity === 'wireframe',
    };
  }
  takeSamples = (id: string, names: unknown) =>
    this.set({ samples: { ...this.state.samples, [id]: sampleNames(names) } });
  showSample = (id: string, name: string) => {
    this.set({ sampled: { ...this.state.sampled, [id]: name } });
    this.player.refresh();
  };
  errorsOf = () => [];
  look() {}

  giveFile: PlayedOn['giveFile'] = ({ src, has }, post) => {
    const file = this.fileOf(src);
    if (file && has < 1) post({ type: 'asset', src, file, version: 1 });
  };
  private fileOf(src: string): Blob | undefined {
    const known = this.files.get(src);
    const held = Object.hasOwn(this.copy.files, src) ? this.copy.files[src] : undefined;
    if (known || !held) return known;
    const bytes = Uint8Array.from(atob(held.data), (c) => c.charCodeAt(0));
    const file = new Blob([bytes], { type: held.type });
    this.files.set(src, file);
    return file;
  }

  toggleDark = () => {
    const dark = !this.state.dark;
    this.set({ dark, spoken: dark ? 'Shown in dark.' : 'Shown in light.' });
    this.player.refresh();
  };

  /** Give the one artboard of a page the size its window has for it. */
  size(w: number, h: number) {
    const { design } = this.state;
    const [now] = design.artboards;
    if (!now || (now.width === w && now.height === h)) return;
    this.set({ design: { ...design, artboards: [{ ...now, width: w, height: h }] } });
  }
}
