// Playing a design: the person clicks through its artboards along the links between them. Every screen
// runs in a frame of its own, apart from the one that is edited, so playing changes nothing there.
import { boxOf, type Artboard } from './design';
import type { State } from './editor';
import { linksFrom, waiting, WAIT, type Flow, type Transition } from './flows';
import { Frames } from './frames';
import type { Box } from './geometry';
import type { FromFrame, LaidOut, ToFrame } from './protocol';
import { fitted, toScreen, type View } from './view';

/** How long a transition takes. */
export const MOVE = 320;
/** How long to wait for a screen that is not drawn yet before going there all the same. */
const PATIENCE = 1500;

/** One screen giving way to another. */
export interface Moving {
  /** Counts up, so each is drawn once. */
  turn: number;
  from: string;
  by: Transition;
  back: boolean;
}

export interface Playing {
  /** In the artboard's own place on the canvas, or over the whole window. */
  place: 'here' | 'full';
  /** Where it began. */
  start: string;
  /** The screen that shows. */
  at: string;
  /** The screens before it, each with the transition that led on from there. */
  trail: { at: string; by: Transition }[];
  /** The screens with a frame: the ones that were shown, and the ones that can come next. */
  screens: string[];
  /** Counts up with every start, which begins every screen afresh. */
  turn: number;
  moving: Moving | null;
  /** Whether the hotspots stay marked. */
  hints: boolean;
  /** Counts the clicks that did nothing, after each of which the hotspots show for a moment. */
  missed: number;
  /** Where everything is on the screen that shows. */
  nodes: LaidOut[];
  /** The screens that are there and hear the keyboard. */
  hears: string[];
  /** What went wrong on the screens that could not be drawn. */
  broken: Record<string, string>;
}

/** What a design is played on: the editor, or the page of an export, which has nothing else. */
export interface PlayedOn {
  getState(): Pick<
    State,
    | 'design'
    | 'drawn'
    | 'kit'
    | 'kitTurn'
    | 'playing'
    | 'sampled'
    | 'samples'
    | 'spoken'
    | 'view'
    | 'window'
  >;
  set(patch: Partial<Pick<State, 'hovered' | 'playing' | 'spoken'>>): void;
  /** An artboard as it is now, for a frame to draw, or null when there is nothing to draw. */
  loadOf(id: string): Extract<ToFrame, { type: 'load' }> | null;
  errorsOf(id: string): { message: string }[];
  giveFile(
    ask: Extract<FromFrame, { type: 'asset' }>,
    post: (message: ToFrame) => void,
    there: () => boolean,
  ): void;
  /** Note the names of the sample data an artboard brings, and show it with another set. */
  takeSamples(id: string, names: unknown): void;
  showSample(id: string, name: string): void;
  look(view: View): void;
  /** Stop placing a comment, where there are any. */
  readonly talk?: { aim(on: boolean): void };
  /** Put a drawing tool away, where there are any. */
  readonly drawing?: { put(): void };
  readonly player: Player;
  /** The page of a frame, where it cannot be loaded from the studio. */
  readonly page?: string;
  /** There is nothing to go back to, so playing never stops. */
  readonly stays?: boolean;
}

const still = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Player extends Frames {
  /** The screens the person has come to. The others wait, with only the kit, for theirs to begin. */
  private due = new Set<string>();
  /** The screens whose frame shows something. */
  private shown = new Set<string>();
  private nodes = new Map<string, LaidOut[]>();
  private timers = new Map<'wait' | 'move', ReturnType<typeof setTimeout>>();
  private arriving: (() => void)[] = [];
  /** The links as the screen that shows was last told, so it is told again when they change. */
  private lastLinks = '';
  private turns = 0;
  /** Counts every step, so one that was waited for is dropped when another came first. */
  private steps = 0;
  /** The step that waits for its screen to be drawn, to take again. */
  private going: (() => void) | null = null;
  /** The screen that step goes to. */
  private heading: string | null = null;
  /** The view before playing, when it was moved to show the artboard, and what it was moved to. */
  private view: { before: View; moved: View } | null = null;

  constructor(protected override readonly editor: PlayedOn) {
    super(editor);
  }

  get now(): Playing | null {
    return this.state.playing;
  }
  private set(patch: Partial<Playing>) {
    if (this.now) this.editor.set({ playing: { ...this.now, ...patch } });
  }
  artboard = (id: string): Artboard | undefined =>
    this.state.design.artboards.find((a) => a.id === id);

  /** The links of the screen that shows. */
  get links(): Flow[] {
    const { design, playing } = this.state;
    return playing ? linksFrom(design.flows, design.artboards, playing.at) : [];
  }

  // Starting and ending.

  play = (id: string, place: Playing['place'] = 'here') => {
    const artboard = this.artboard(id);
    if (!artboard) return;
    const hints = this.now?.hints ?? false;
    this.clear();
    this.editor.talk?.aim(false);
    this.editor.drawing?.put();
    this.begin(id, place, hints);
    this.editor.set({
      hovered: null,
      spoken: `Playing ${artboard.name}.${this.editor.stays ? '' : ' Press Escape to go back to the canvas.'}`,
    });
    if (place === 'full') this.fill();
    else this.show(artboard);
  };

  private begin(id: string, place: Playing['place'], hints: boolean) {
    this.steps++;
    this.due.add(id);
    this.editor.set({
      playing: {
        place,
        start: id,
        at: id,
        trail: [],
        screens: this.near(id, place),
        turn: ++this.turns,
        moving: null,
        hints,
        missed: 0,
        nodes: [],
        hears: [],
        broken: {},
      },
    });
    this.arrive(0);
  }

  /** Go on over the whole window, from the screen that shows. */
  present = () => {
    const { now } = this;
    if (!now || now.place === 'full') return;
    // The frames begin again in their new place, and a step that was on its way is taken there.
    const { going } = this;
    this.clear();
    this.steps++;
    this.due.add(now.at);
    const screens = [...new Set([...now.screens, ...this.near(now.at, 'full')])];
    this.set({
      place: 'full',
      screens,
      turn: ++this.turns,
      moving: null,
      nodes: [],
      hears: [],
      broken: {},
    });
    this.restoreView();
    this.fill();
    this.arrive(0);
    going?.();
  };

  restart = () => {
    const { now } = this;
    if (!now) return;
    if (!this.artboard(now.start)) return this.stop();
    this.clear();
    this.begin(now.start, now.place, now.hints);
    const start = this.artboard(now.start)!;
    this.editor.set({ spoken: `${start.name}, again.` });
    if (now.place === 'here') this.show(start);
  };

  stop = () => {
    if (!this.now || this.editor.stays) return;
    this.clear();
    this.steps++;
    this.editor.set({ playing: null, spoken: 'Back to the canvas.' });
    this.restoreView();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };

  private clear() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.going = null;
    this.heading = null;
    this.due.clear();
    this.shown.clear();
    this.nodes.clear();
  }

  /** Ask for the whole screen. Where that is not allowed, the window does. */
  private fill() {
    if (this.editor.stays) return;
    document.documentElement
      .requestFullscreen?.()
      .then(() => {
        // The person may be done before the browser is.
        if (this.now?.place !== 'full') return document.exitFullscreen();
      })
      .catch(() => {});
  }

  /** Where a screen plays on the canvas: in the middle of where the first one is. */
  placeOf(artboard: Artboard): Box {
    const box = boxOf(artboard);
    const start = this.artboard(this.now?.start ?? '');
    if (!start) return box;
    const x = Math.round(start.x + (start.width - box.w) / 2);
    return { ...box, x, y: Math.round(start.y + (start.height - box.h) / 2) };
  }

  /** Bring a screen into view when it is not, or too small to use. */
  private show(artboard: Artboard) {
    const { view, window: room } = this.state;
    const box = this.placeOf(artboard);
    const b = toScreen(view, box);
    const seen = b.x >= 0 && b.y >= 0 && b.x + b.w <= room.w && b.y + b.h <= room.h;
    if ((seen && view.zoom >= 0.5) || room.w === 0) return;
    const moved = fitted(box, room);
    if (seen && moved.zoom <= view.zoom) return;
    this.view = { before: this.view?.before ?? view, moved };
    this.editor.look(moved);
  }
  /** Look at the canvas as before, unless the person has moved it since. */
  private restoreView() {
    const { view } = this;
    this.view = null;
    if (view && this.state.view === view.moved) this.editor.look(view.before);
  }

  // Going from screen to screen.

  /** A screen, and the ones it leads to, so that their frames are ready before they are needed. */
  private near(id: string, place = this.now?.place): string[] {
    const { design } = this.state;
    const keys = place === 'full' ? this.beside(id).flatMap((a) => a?.id ?? []) : [];
    const links = linksFrom(design.flows, design.artboards, id).map((f) => f.to);
    return [...new Set([id, ...links, ...keys])];
  }

  follow = (flow: Flow) => {
    const { now } = this;
    if (!now || flow.from.artboard !== now.at) return;
    const last = now.trail.at(-1);
    // A link to where the person came from is the way back.
    if (last?.at === flow.to) void this.go(flow.to, flow.transition, now.trail.slice(0, -1), true);
    else
      void this.go(flow.to, flow.transition, [...now.trail, { at: now.at, by: flow.transition }]);
  };

  back = () => {
    const last = this.now?.trail.at(-1);
    if (last) void this.go(last.at, last.by, this.now!.trail.slice(0, -1), true);
  };

  /** To the next screen or the one before, in the order of the canvas, whether or not a link leads there. */
  step = (by: 1 | -1) => {
    const { now } = this;
    if (now?.place !== 'full') return;
    // Pressed again before a screen is there, it goes on from that one.
    const next = this.beside(this.heading ?? now.at)[by > 0 ? 1 : 0];
    if (!next)
      this.editor.set({ spoken: by > 0 ? 'This is the last screen.' : 'This is the first one.' });
    else if (next.id !== now.at) this.jump(next.id);
    else {
      // Back before it was there: this one stays.
      this.steps++;
      this.going = null;
      this.heading = null;
      this.editor.set({ spoken: next.name });
      this.arrive(0);
    }
  };

  /** The screens before and after one, in the order of the canvas. A state is where its screen is. */
  private beside(id: string): (Artboard | undefined)[] {
    const screens = this.state.design.artboards.filter((a) => a.kind !== 'state');
    const at = this.artboard(id);
    const i = screens.findIndex((a) => a.id === (at?.kind === 'state' ? at.of : at?.id));
    return i < 0 ? [] : [screens[i - 1], screens[i + 1]];
  }

  /** Go straight to another state of the screen that shows. */
  jump = (id: string) => {
    const { now } = this;
    if (now && now.at !== id)
      void this.go(id, 'instant', [...now.trail, { at: now.at, by: 'instant' }]);
  };

  private async go(id: string, by: Transition, trail: Playing['trail'], back = false) {
    const step = ++this.steps;
    clearTimeout(this.timers.get('wait'));
    const { now } = this;
    if (!now || !this.artboard(id)) return;
    if (!now.screens.includes(id)) this.set({ screens: [...now.screens, id] });
    this.going = () => void this.go(id, by, trail, back);
    this.heading = id;
    this.due.add(id);
    this.send(id);
    const until = Date.now() + PATIENCE;
    while (!this.shown.has(id) && Date.now() < until && this.steps === step)
      await new Promise<void>((done) => {
        this.arriving.push(done);
        setTimeout(done, until - Date.now());
      });
    const artboard = this.artboard(id);
    if (this.steps !== step) return;
    this.going = null;
    this.heading = null;
    if (!this.now || !artboard) return;
    const moves = by !== 'instant' && !still();
    clearTimeout(this.timers.get('move'));
    const from = this.now.at;
    this.set({
      at: id,
      trail,
      screens: [...new Set([...this.now.screens, ...this.near(id)])],
      moving: moves ? { turn: step, from, by, back } : null,
      nodes: this.nodes.get(id) ?? [],
      missed: 0,
    });
    if (moves)
      this.timers.set(
        'move',
        setTimeout(() => this.set({ moving: null }), MOVE),
      );
    this.editor.set({ spoken: artboard.name });
    if (this.now.place === 'here') this.show(artboard);
    this.arrive(moves ? MOVE : 0);
  }

  /** The screen that shows has the pointer and the keys, and goes on by itself when it should. */
  private arrive(after: number) {
    for (const id of this.frames.keys()) this.hand(id);
    clearTimeout(this.timers.get('wait'));
    this.lastLinks = JSON.stringify(this.links);
    const next = waiting(this.links);
    if (next)
      this.timers.set(
        'wait',
        setTimeout(() => this.follow(next), after + (next.delay ?? WAIT)),
      );
  }

  /** Tell a frame what can be clicked in it, or that it is not its turn. */
  private hand(id: string) {
    const { now } = this;
    const spots = this.links.flatMap((f) =>
      f.trigger === 'delay' ? [] : [{ flow: f.id, on: f.trigger, element: f.from.element ?? null }],
    );
    this.frames.get(id)?.({
      type: 'play',
      spots: now?.at === id ? spots : null,
      full: now?.place === 'full',
    });
  }

  toggleHints = () => {
    if (!this.now) return;
    const hints = !this.now.hints;
    this.set({ hints });
    this.editor.set({ spoken: hints ? 'Links are marked.' : 'Links are not marked.' });
  };

  // Frames. This is the host of the ones that play, by the id of their artboard.

  protected override gone(id: string) {
    this.shown.delete(id);
  }

  /** Take in the design as it is now, which can change while it is played. */
  refresh() {
    const { now } = this;
    if (!now) return;
    if (!this.artboard(now.at)) return this.stop();
    const screens = now.screens.filter(this.artboard);
    const trail = now.trail.filter((t) => this.artboard(t.at));
    const near = this.near(now.at).filter((id) => !screens.includes(id));
    if (near.length > 0 || screens.length < now.screens.length || trail.length < now.trail.length)
      this.set({ screens: [...screens, ...near], trail });
    if (JSON.stringify(this.links) !== this.lastLinks) this.arrive(0);
    for (const id of this.frames.keys()) this.send(id);
  }

  /** Its timers and its motion begin when the person gets there, not before. */
  protected loadOf(id: string) {
    return this.due.has(id) ? this.editor.loadOf(id) : null;
  }

  heard = (id: string, m: FromFrame) => {
    const { now } = this;
    if (this.serve(id, m)) {
      if (m.type === 'ready') this.hand(id);
    } else if (m.type === 'layout') {
      this.nodes.set(id, m.nodes);
      if (now?.at === id) this.set({ nodes: m.nodes });
    } else if (m.type === 'loaded' || m.type === 'failed') {
      this.shown.add(id);
      if (m.type === 'loaded') this.editor.takeSamples(id, m.samples);
      if (now) {
        const { [id]: _, ...broken } = now.broken;
        if (m.type === 'failed') this.set({ broken: { ...broken, [id]: m.message } });
        else if (_ !== undefined) this.set({ broken });
        if (!now.hears.includes(id)) this.set({ hears: [...this.shown] });
      }
      for (const go of this.arriving.splice(0)) go();
    } else if (m.type === 'leave') {
      this.stop();
    } else if (m.type === 'step') {
      // The keyboard may still be in the screen before, or in the next one already.
      this.step(m.by);
    } else if (now?.at !== id) {
      // Only the screen that shows is the person's.
    } else if (m.type === 'missed') this.set({ missed: now.missed + 1 });
    else if (m.type === 'follow') {
      const flow = this.links.find((f) => f.id === m.flow);
      if (flow) this.follow(flow);
    }
  };
}
