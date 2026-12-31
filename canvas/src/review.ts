// Suggestions on the canvas: what each would make of its artboard, in a frame of its own over the
// artboard's, and what the person decides. The artboard's own frame stays as it is underneath.
import { changesOf, counted, type Change, type Changes } from './changes';
import { putWith } from './along';
import { boxOf, sourceOf, wholeOf, type Suggestion, type Whole } from './design';
import type { Editor } from './editor';
import { around, type Box, type Point } from './geometry';
import { awayNote } from './link';
import { idOf, type FromFrame, type Has, type LaidOut, type ToFrame } from './protocol';
import type { Compiled, MergeResult, OneChange, SourceElement } from './studio';
import { propsOf } from './tweaks';
import { fitted, isShort, LABEL, LEGIBLE, seeing, type View } from './view';

export type Shows = 'before' | 'after';

/** A suggestion as it would be if it were accepted now. */
export interface Preview {
  /** Counts up with every version, for the frame. */
  rev: number;
  /** Why it cannot be accepted any more. */
  stale: string | null;
  /** The artboard to be: with what the person changed since, unless it is stale. */
  result: Whole | null;
  /** What each element there now is called then. */
  ids: Record<string, string>;
  /** Its code, or null when it takes the artboard away. */
  drawn: Compiled | null;
  /** The code it was worked out against. */
  from: string | null;
  changes: Changes;
  /** Its changes one by one, when there are several. */
  parts: OneChange[];
  /** How many things are left out, because the same was changed since. */
  left: number;
  /** Where its elements are, once it is drawn. */
  nodes: LaidOut[];
  /** Where the words are that the person looks for. */
  has?: Has | undefined;
  /** Whether the frame shows this version. */
  loaded: boolean;
  failed: string | null;
}

/** What a preview is worked out from. When any of it changes, it is worked out again. */
type From = readonly (string | boolean | undefined)[];
const same = (a: From, b: From | undefined) => !!b && a.every((x, i) => x === b[i]);

/** So low a window has no room for a whole artboard with a card under it, as at 200%. */
const LOW = 480;
/** Room to leave in the window for the toolbar above an artboard and the card under it, in pixels. */
const [HEAD, FOOT] = [32, 130];
const NOTHING: Changes = { before: new Map(), after: new Map() };
const SILENT = 'The canvas did not answer.';

export class Review {
  private frames = new Map<string, (message: ToFrame) => void>();
  private started = new Set<string>();
  /** What each frame was last told to draw. */
  private told = new Map<string, string>();
  private done = new Map<string, From>();
  private working = new Map<string, Promise<void>>();
  private again = new Map<string, ReturnType<typeof setTimeout>>();
  /** Whether the first ones were read, so later ones are news. */
  private opened = false;
  private accepts = 0;
  /** The suggestions of which one change is being settled. */
  private settling = new Set<string>();
  /** The suggestions that show how it was only while the person is at something in their artboard. */
  private lent = new Set<string>();
  /** How long to wait before working out code with errors again. */
  private waits = new Map<string, number>();

  constructor(private readonly editor: Editor) {}

  private get state() {
    return this.editor.getState();
  }
  get list(): Suggestion[] {
    return this.state.design.suggestions;
  }
  find = (id: string | null): Suggestion | undefined => this.list.find((s) => s.id === id);

  /** The suggestion an artboard shows. There can be a second one, which follows once it is settled. */
  on(artboard: string): Suggestion | undefined {
    const reviewing = this.find(this.state.reviewing);
    if (reviewing?.artboard === artboard) return reviewing;
    return this.list.find((s) => s.artboard === artboard);
  }

  /** The suggestion the person is at: that of the artboard picked, or one that adds an artboard. */
  get active(): Suggestion | undefined {
    const { artboards } = this.state.selection;
    if (artboards.length === 0) return this.find(this.state.reviewing);
    return artboards.length === 1 ? this.on(artboards[0]!) : undefined;
  }

  shows(s: Suggestion): Shows {
    if (this.adds(s)) return 'after';
    return this.state.shows[s.id] ?? 'before';
  }
  /** The suggestion that covers an artboard as it is now. */
  covering(artboard: string): Suggestion | undefined {
    const s = this.on(artboard);
    return s && this.shows(s) === 'after' ? s : undefined;
  }
  /** Whether it would put an artboard where there is none. */
  adds = (s: Suggestion): boolean =>
    !!s.after && !this.state.design.artboards.some((a) => a.id === s.artboard);

  /** What a suggestion is called: the artboard it is about. */
  nameOf(s: Suggestion): string {
    const now = this.state.design.artboards.find((a) => a.id === s.artboard);
    return now?.name ?? s.after?.board.name ?? s.before?.board.name ?? s.artboard;
  }

  /** Why a suggestion cannot be accepted, or null when it can. */
  blocked(s: Suggestion): string | null {
    const preview = this.state.previews[s.id];
    const [error] = preview?.drawn?.errors ?? [];
    if (preview?.stale) return preview.stale;
    if (error || preview?.failed)
      return 'It cannot be drawn, because something in its code is wrong. Your design is as it was. Reject it, or ask the AI to try again.';
    return null;
  }

  /** What accepting a suggestion leaves out, or null when that is nothing. */
  leaves(s: Suggestion): string | null {
    const left = this.state.previews[s.id]?.left ?? 0;
    if (left === 0) return null;
    const what = left === 1 ? 'One change is' : `${left} changes are`;
    return `${what} left out: the same part of the artboard changed since.`;
  }

  /** Why Claude suggested what does not fit any more. */
  lost(s: Suggestion): string {
    const { parts = [] } = this.state.previews[s.id] ?? {};
    const out = parts.filter((part) => part.left_out);
    const all = [...(s.steps ?? []), s];
    return (out.length > 0 ? out : all).map((one) => one.reason).join(' ');
  }

  /** Where a suggestion is on the canvas, as it is shown. */
  boxOf(s: Suggestion): Box | null {
    const now = this.state.design.artboards.find((a) => a.id === s.artboard);
    const then = this.state.previews[s.id]?.result?.board ?? s.after?.board;
    const board = this.shows(s) === 'after' && then ? then : now;
    return board ? boxOf(board) : null;
  }

  // Working out what each one makes of its artboard.

  /** Take in the design as it is now. */
  refresh() {
    const { design, previews, shows, reviewing } = this.state;
    const here = new Set(design.suggestions.map((s) => s.id));
    for (const id of this.done.keys()) if (!here.has(id)) this.done.delete(id);
    const fresh = design.suggestions.filter((s) => !(s.id in shows));
    const kept = <T>(all: Record<string, T>) =>
      Object.fromEntries(Object.entries(all).filter(([id]) => here.has(id)));
    if (fresh.length > 0 || Object.keys(shows).some((id) => !here.has(id)))
      this.editor.set({
        previews: kept(previews),
        shows: {
          ...kept(shows),
          ...Object.fromEntries(
            fresh.map((s) => [s.id, this.busyIn(s.artboard) ? 'before' : 'after'] as const),
          ),
        },
        reviewing: reviewing && here.has(reviewing) ? reviewing : null,
      });
    for (const s of fresh) if (this.busyIn(s.artboard)) this.lent.add(s.id);
    const news = this.opened && fresh.filter((s) => s.author.kind === 'claude').at(-1);
    if (news) this.editor.set({ spoken: `The AI suggests: ${this.nameOf(news)}. ${news.reason}` });
    this.opened = true;
    for (const s of design.suggestions) void this.work(s.id);
    for (const id of this.frames.keys()) this.send(id);
  }

  /** Whether the person is in the middle of something in an artboard, which must not go from view. */
  private busyIn(artboard: string): boolean {
    const { selection, retyping } = this.state;
    const inside = selection.artboards[0] === artboard && selection.keys.length > 0;
    return inside || retyping?.artboard === artboard;
  }

  private from(id: string): From | null {
    const { doc } = this.editor;
    const s = this.find(id);
    if (!s) return null;
    const { of } = s.after?.board ?? {};
    return [
      doc.getMap('suggestions').get(id) as string,
      doc.getMap('artboards').get(s.artboard) as string | undefined,
      sourceOf(doc, s.artboard)?.toString(),
      // What it belongs to has to be there before it can be accepted, unless it is not to come.
      !of || doc.getMap('artboards').has(of),
      this.list.some((x) => x.artboard === of && !x.before),
    ];
  }

  private work(id: string): Promise<void> {
    const running = this.working.get(id);
    if (running) return running;
    const from = this.from(id);
    if (!from || same(from, this.done.get(id))) return Promise.resolve();
    clearTimeout(this.again.get(id));
    const work = this.workOut(id)
      .catch(() => {
        const again = setTimeout(() => !this.editor.closed && void this.work(id), 2000);
        this.again.set(id, again);
      })
      .finally(() => this.working.delete(id));
    this.working.set(id, work);
    return work;
  }

  private async workOut(id: string) {
    for (;;) {
      const from = this.from(id);
      const s = this.find(id);
      if (!from || !s || same(from, this.done.get(id))) return;
      // The studio answers from its own copy of the design, so it has to have what the page has.
      await this.editor.saved();
      const now = wholeOf(this.editor.doc, s.artboard);
      const { studio } = this.editor;
      const merged: MergeResult =
        s.before && s.after && !now
          ? { ok: false, message: 'The artboard is not on the canvas any more.' }
          : await studio.merge(id, now);
      const result = merged.ok ? merged.result : (s.after ?? null);
      const drawn = result && (await studio.compile(s.artboard, result.source));
      const elements = now && drawn ? (await studio.compile(s.artboard, now.source)).elements : [];
      const still = this.from(id);
      if (!still) return;
      if (!same(from, still)) continue;
      this.done.set(id, from);
      const ids = merged.ok ? merged.ids : {};
      const { previews } = this.state;
      const preview: Preview = {
        rev: (previews[id]?.rev ?? 0) + 1,
        stale: merged.ok ? null : merged.message,
        result,
        ids,
        drawn,
        from: now?.source ?? null,
        changes: merged.ok && now && drawn ? changesOf(elements, drawn.elements, ids) : NOTHING,
        parts: merged.ok ? merged.changes : [],
        left: merged.ok ? merged.left_out : 0,
        nodes: [],
        loaded: false,
        failed: null,
      };
      const { shows } = this.state;
      // One that cannot be accepted any more no longer hides what the person has made since.
      const uncover = preview.stale && !previews[id]?.stale && !this.adds(s);
      this.editor.set({
        previews: { ...previews, [id]: preview },
        ...(uncover ? { shows: { ...shows, [id]: 'before' } } : {}),
      });
      this.send(id);
      if (drawn?.errors.length) this.askAgain(id, from);
      else this.waits.delete(id);
    }
  }

  /** Work out code that does not compile once more: it may name a file that is only now being added. */
  private askAgain(id: string, from: From) {
    const wait = this.waits.get(id) ?? 2000;
    this.waits.set(id, Math.min(2 * wait, 30000));
    clearTimeout(this.again.get(id));
    const again = setTimeout(() => {
      if (this.editor.closed || this.done.get(id) !== from) return;
      this.done.delete(id);
      void this.work(id);
    }, wait);
    this.again.set(id, again);
  }

  // Frames. This is the host of the ones that show a suggestion, by its id.

  attach = (id: string, post: (message: ToFrame) => void): (() => void) => {
    this.frames.set(id, post);
    return () => {
      if (this.frames.get(id) !== post) return;
      this.frames.delete(id);
      this.started.delete(id);
      this.told.delete(id);
      this.patch(id, { loaded: false, nodes: [] });
    };
  };

  private patch(id: string, patch: Partial<Preview>) {
    const { previews } = this.state;
    const preview = previews[id];
    if (preview) this.editor.set({ previews: { ...previews, [id]: { ...preview, ...patch } } });
  }

  private send(id: string) {
    const { kit, previews, design, dark } = this.state;
    const post = this.frames.get(id);
    const preview = previews[id];
    const s = this.find(id);
    if (!post || !s || !kit || !this.started.has(id)) return;
    if (!this.told.has(id)) {
      post({ type: 'kit', module: kit.module, css: kit.css });
      this.told.set(id, '');
    }
    if (!preview?.result || !preview.drawn?.code) return;
    const how = {
      rev: preview.rev,
      props: propsOf(preview.drawn.tweaks, s.with?.tweaks ?? design.tweaks.get(s.artboard) ?? {}),
      sample: this.state.sampled[s.artboard],
      kit: kit.id,
      theme: dark ? ('dark' as const) : ('light' as const),
      wireframe: preview.result.board.fidelity === 'wireframe',
    };
    const text = JSON.stringify(how);
    if (this.told.get(id) === text) return;
    this.told.set(id, text);
    post({
      type: 'load',
      code: preview.drawn.code,
      libraries: preview.drawn.libraries,
      ...how,
    });
  }

  /** Give the frames that have the kit its styles as they are now. */
  restyle(message: ToFrame) {
    for (const id of this.told.keys()) this.frames.get(id)?.(message);
  }

  /** Have every frame say where these words are. */
  seek(words: string) {
    for (const post of this.frames.values()) post({ type: 'find', words });
  }

  heard = (id: string, m: FromFrame) => {
    const rev = this.state.previews[id]?.rev;
    if (m.type === 'ready') {
      this.started.add(id);
      this.send(id);
      const { sought } = this.state;
      if (sought) this.frames.get(id)?.({ type: 'find', words: sought });
    } else if (m.type === 'asset') {
      this.editor.giveFile(
        m,
        (answer) => this.frames.get(id)?.(answer),
        () => this.started.has(id),
      );
    } else if (m.type === 'layout') {
      if (m.rev === rev) {
        this.patch(id, { nodes: m.nodes, has: m.has });
        this.arrive(id);
      }
    } else if (m.type === 'loaded') {
      if (m.rev === rev) {
        this.patch(id, { loaded: true, failed: null });
        this.arrive(id);
      }
    } else if (m.type === 'failed') {
      if (m.rev === rev) this.patch(id, { loaded: true, failed: m.message });
    }
  };

  /**
   * What to outline on an artboard: each element that changes, or all of it when the change is not in
   * one element, such as other data.
   */
  marks(s: Suggestion, every = false): { change: Change; box: Box | null }[] {
    const preview = this.state.previews[s.id];
    const shows = this.shows(s);
    if (!s.after || !preview || preview.stale || this.adds(s)) return [];
    if (shows === 'after' && !preview.loaded) return [];
    const { artboard } = s;
    const { drawn, layouts } = this.state;
    // The elements were worked out for one version of the code, and are called otherwise in others.
    if (shows === 'before' && drawn[artboard]?.source !== preview.from) return [];
    const nodes = shows === 'after' ? preview.nodes : (layouts[artboard]?.nodes ?? []);
    const elements =
      shows === 'after' ? preview.drawn!.elements : (drawn[artboard]?.elements ?? []);
    const byId = new Map<string, LaidOut[]>();
    for (const n of nodes) byId.set(idOf(n.key), [...(byId.get(idOf(n.key)) ?? []), n]);
    /** Where an element is, or the nearest one around it that is drawn. */
    const placesOf = (id: string): LaidOut[] => {
      const own = byId.get(id);
      const parent = !own && elements.find((e: SourceElement) => e.id === id)?.parent;
      return own ?? (parent ? placesOf(parent) : []);
    };
    const { pointed } = this.state;
    const only = !every && pointed?.suggestion === s.id && preview.parts[pointed.change];
    const lit = (id: string) =>
      !only || only.touches.includes((shows === 'after' ? id : preview.ids[id]) ?? '');
    const all = [...preview.changes[shows]];
    const some = all.filter(([id]) => lit(id));
    // A change that only takes something away has nothing of its own to point at.
    const out = (some.length > 0 ? some : all).flatMap(([id, change]) =>
      placesOf(id)
        .map((n) => n.seen ?? n.box)
        .filter((box) => box.w > 0 && box.h > 0)
        .map((box) => ({ change, box })),
    );
    const none = preview.changes.before.size + preview.changes.after.size === 0;
    return none ? [{ change: 'changed', box: null }] : out;
  }

  /** What a suggestion does, in a few words. */
  says(s: Suggestion): string {
    if (!s.after) return 'Removes this artboard';
    if (this.adds(s)) return 'A new artboard';
    const preview = this.state.previews[s.id];
    if (preview && preview.parts.length > 1) return `${preview.parts.length} changes`;
    return (preview && counted(preview.changes)) || 'Changed';
  }

  // What the person does.

  show = (s: Suggestion, shows: Shows) => {
    const { selection } = this.state;
    if (shows === 'after' && selection.artboards[0] === s.artboard && selection.keys.length > 0)
      this.editor.select({ artboards: [s.artboard], keys: [] });
    this.lent.delete(s.id);
    const name = this.nameOf(s);
    this.editor.set({
      shows: { ...this.state.shows, [s.id]: shows },
      spoken: shows === 'after' ? `${name}, as suggested.` : `${name}, as it is now.`,
    });
  };
  toggle = () => {
    const s = this.active;
    if (s && !this.adds(s)) this.show(s, this.shows(s) === 'after' ? 'before' : 'after');
  };
  /** Show an artboard as it is now, because the person is about to work in it. */
  uncover(artboard: string) {
    const s = this.covering(artboard);
    if (!s || this.adds(s)) return;
    this.lent.add(s.id);
    this.editor.set({ shows: { ...this.state.shows, [s.id]: 'before' } });
  }
  /** Whether it is out of sight only while the person works on what is there now. */
  steppedAside = (s: Suggestion) => this.lent.has(s.id) && this.state.shows[s.id] === 'before';
  /** Show again what is suggested, where the person is done with the artboard as it is. */
  cover() {
    const done = [...this.lent].filter((id) => !this.busyIn(this.find(id)?.artboard ?? ''));
    for (const id of done) this.lent.delete(id);
    const { shows, previews } = this.state;
    // One that no longer fits would hide what the person made of the artboard instead.
    const back = done.filter((id) => shows[id] === 'before' && !previews[id]?.stale);
    if (back.length > 0)
      this.editor.set({
        shows: { ...shows, ...Object.fromEntries(back.map((id) => [id, 'after' as const])) },
      });
  }

  /** Make a suggestion the one the person is at. */
  pick = (s: Suggestion) => {
    const there = this.state.design.artboards.some((a) => a.id === s.artboard);
    this.editor.select({ artboards: there ? [s.artboard] : [], keys: [] });
    this.editor.set({ reviewing: s.id });
  };

  /** Go to the next suggestion or the one before, and show what it would change. */
  go = (by: 1 | -1) => {
    const { list, active } = this;
    if (list.length === 0) return;
    const at = active ? list.indexOf(active) : by > 0 ? -1 : 0;
    const to = (at + by + list.length) % list.length;
    this.goTo(list[to]!);
  };
  goTo = (s: Suggestion) => {
    this.pick(s);
    if (this.shows(s) === 'before') this.show(s, 'after');
    const box = this.boxOf(s);
    const { w, h } = this.state.window;
    if (box) {
      const view = fitted(box, { w, h: Math.max(h / 2, h - HEAD - FOOT) });
      const small = h < LOW && view.zoom < LEGIBLE;
      const near = small && this.closeTo(s, box);
      this.editor.look(near || { ...view, y: view.y + HEAD });
      this.going = small && !near ? { id: s.id, from: this.state.view } : null;
    }
    const { list } = this;
    this.editor.set({
      spoken: `Suggestion ${list.indexOf(s) + 1} of ${list.length}. ${this.nameOf(s)}. ${s.reason}`,
    });
  };

  /** The one to go closer to once it is known where its changes are, unless the view is elsewhere by then. */
  private going: { id: string; from: View } | null = null;
  private arrive(id: string) {
    if (this.going?.id !== id) return;
    const s = this.find(id);
    const box = s && this.boxOf(s);
    const near = box && this.state.view === this.going.from && this.closeTo(s, box);
    if (near) this.editor.look(near);
    if (near || this.state.view !== this.going.from) this.going = null;
  }

  /** What a suggestion changes, or the first of it, large enough to read above its card. */
  private closeTo(s: Suggestion, on: Point): View | null {
    const { window, cardHeights } = this.state;
    const parts = this.state.previews[s.id]?.parts.length ?? 1;
    const card = cardHeights[s.id] ?? 80 + (parts > 1 ? 40 * parts : 0);
    // The lowest window has only the card, and no room for the artboard's name.
    const short = isShort(window);
    const [head, foot] = short ? [0, 8] : [LABEL, 116];
    const room = { w: window.w, h: Math.max(window.h / 3, window.h - foot - card - head) };
    let best: View | null = null;
    let seen: Box | null = null;
    const boxes = this.marks(s, true).flatMap(({ box }) => box ?? []);
    for (const box of boxes.sort((a, b) => a.y - b.y)) {
      const all: Box = around(seen ? [seen, box] : [box])!;
      const next = fitted({ ...all, x: all.x + on.x, y: all.y + on.y }, room, 1, 12);
      if (best && next.zoom < LEGIBLE) break;
      [best, seen] = [next, all];
    }
    if (!best || !seen) return null;
    if (best.zoom < LEGIBLE) {
      // One that is too large for that shows its beginning.
      const zoom = LEGIBLE;
      best = { zoom, x: 12 - (seen.x + on.x) * zoom, y: 12 - (seen.y + on.y) * zoom };
    }
    return { ...best, y: best.y + head };
  }

  /** The one to go on to when the person is done with those in `list`: the next after the one they are at. */
  private onward(list: Suggestion[]): { id: string; from: string } | undefined {
    const { active, list: all } = this;
    if (list.length !== 1 || list[0] !== active) return undefined;
    const at = all.indexOf(active!);
    const next = [...all.slice(at + 1), ...all.slice(0, at)][0];
    return next && { id: next.id, from: this.picked };
  }
  private get picked(): string {
    const { artboards, keys } = this.state.selection;
    return [...artboards, ...keys].join();
  }
  /** Go on to it, if it is still there and the person has not gone to something else. */
  private goOn(next: { id: string; from: string } | undefined, done: string) {
    const to = next?.from === this.picked && this.find(next.id);
    if (!to) return;
    this.goTo(to);
    this.editor.set({ spoken: `${done} ${this.state.spoken}` });
  }

  /** Where what a suggestion changes is on the canvas. */
  private placesOf = (s: Suggestion): Box[] => {
    const on = this.boxOf(s);
    if (!on) return [];
    const boxes = this.marks(s, true).flatMap(({ box }) => box ?? []);
    return boxes.length > 0 ? boxes.map((b) => ({ ...b, x: b.x + on.x, y: b.y + on.y })) : [on];
  };
  /** Nothing changes unseen: with none of these in view, it goes there. */
  private seeing(places: Box[]) {
    const { view, window } = this.state;
    const to = seeing(view, places, window);
    if (to !== view) this.editor.look(to);
  }

  /** Accept suggestions, all in one step to undo. */
  accept = async (list: Suggestion[]) => {
    if (!this.editor.guard()) return;
    const next = this.onward(list);
    const places = list.flatMap(this.placesOf);
    const tag = `accept ${++this.accepts}`;
    // One that belongs to an artboard that is suggested too comes after it.
    const adding = new Set(list.filter(this.adds).map((s) => s.artboard));
    const later = (s: Suggestion) => adding.has(s.after?.board.of ?? '');
    const why: string[] = [];
    let done = 0;
    for (const s of [...list.filter((s) => !later(s)), ...list.filter(later)]) {
      const went = { in: false };
      const refused = await this.editor.inTurn(s.artboard, () =>
        this.acceptOne(s.id, tag, went).catch(() => SILENT),
      );
      if (refused) why.push(`${this.nameOf(s)}: ${refused}`);
      // Of one that is refused, some changes can be in.
      if (!refused || went.in) done++;
    }
    const spoken = done === 1 ? 'Accepted.' : `${done} suggestions accepted.`;
    if (why.length === 0) {
      this.editor.set({ note: null, spoken });
      this.goOn(next, spoken);
      if (!next) this.seeing(places);
    } else {
      const some = done > 0 ? `${spoken} ` : '';
      this.editor.set({
        note: `${some}${why.length === 1 ? 'One was' : `${why.length} were`} not accepted. ${why[0]}`,
      });
    }
  };

  /** Mark where one of the changes of a suggestion is, or all of them again. */
  point = (s: Suggestion, change: number | null) => {
    const { pointed } = this.state;
    const same = pointed?.suggestion === s.id;
    if (change === null ? !same : same && pointed.change === change) return;
    this.editor.set({ pointed: change === null ? null : { suggestion: s.id, change } });
  };

  /** Accept or reject one change of a suggestion, and leave the others open. */
  settle = async (s: Suggestion, change: number, accept: boolean) => {
    if (!this.editor.guard()) return;
    // Which change is meant is told by its place in what was shown, so one press comes at a time, and
    // none before what the last one left shows.
    const shown = this.done.get(s.id)?.[0];
    if (this.settling.has(s.id) || shown !== this.editor.doc.getMap('suggestions').get(s.id))
      return;
    this.settling.add(s.id);
    const next = this.onward([s]);
    const refused = await this.editor
      .inTurn(s.artboard, () => this.settleOne(s.id, change, accept, shown).catch(() => SILENT))
      .finally(() => this.settling.delete(s.id));
    this.point(s, null);
    if (refused) this.editor.set({ note: refused });
    else {
      const left = this.state.previews[s.id]?.parts.length ?? 0;
      const more = left > 1 ? ` ${left - 1} left.` : '';
      const spoken = `${accept ? 'Accepted.' : 'Rejected.'}${more}`;
      this.editor.set({ note: null, spoken });
      if (!this.find(s.id)) this.goOn(next, spoken);
    }
  };

  private async settleOne(
    id: string,
    change: number,
    accept: boolean,
    shown: unknown,
    tag = `accept ${++this.accepts}`,
  ): Promise<string | null> {
    const { studio } = this.editor;
    // The document is another one after a lost connection, so it is asked for each time.
    const open = () => this.editor.doc.getMap('suggestions');
    for (let tries = 0; tries < 4; tries++) {
      const from = this.from(id);
      const s = this.find(id);
      if (!from || !s) return null;
      if (open().get(id) !== shown) break;
      await this.editor.saved();
      const now = wholeOf(this.editor.doc, s.artboard);
      if (!now) return 'The artboard is not on the canvas any more.';
      const settled = await studio.settle(id, now, change, accept);
      if (!settled.ok) return settled.message;
      const { result, ids, rest } = settled;
      const drawn = accept ? await studio.compile(s.artboard, result.source) : null;
      const still = this.from(id);
      if (!still || !same(from, still)) continue;
      if (!this.editor.editable) return awayNote(true);
      if (drawn?.errors.length)
        return 'This change cannot be drawn by itself, because it needs another one. Accept that one first, or all of them.';
      const put = () => {
        if (rest) open().set(id, JSON.stringify(rest));
        else open().delete(id);
      };
      if (accept) {
        const accepted = this.editor.claudes.accepting(tag);
        // What this change is by itself, for when the others are answered before it is taken back.
        const { id: _, steps: __, ...whole } = s;
        const { reason } = this.state.previews[id]!.parts[change] ?? s;
        // Several that are accepted as one step come back as one.
        const others = accepted.alone.get(id);
        const first = others && (JSON.parse(others) as Omit<Suggestion, 'id'>);
        const alone = {
          ...whole,
          reason: first ? `${first.reason} ${reason}` : reason,
          before: first ? first.before : now,
          after: result,
        };
        accepted.alone.set(id, JSON.stringify(alone));
        this.editor.replace(s.artboard, result, { tag, drawn, ids, accepted }, put);
      } else this.editor.person(put);
      return null;
    }
    return 'The AI changed this suggestion just now. Look at it again.';
  }

  /** Wait until it is worked out what a suggestion comes to now. Says whether that came. */
  private async upToDate(id: string): Promise<boolean> {
    const until = Date.now() + 8000;
    for (;;) {
      const from = this.from(id);
      if (!from || same(from, this.done.get(id))) return true;
      if (Date.now() > until) return false;
      const soon = (wait: number) => new Promise<void>((done) => setTimeout(done, wait));
      await Promise.race([this.work(id), soon(1000)]);
      // It failed, or is still going: the studio is not asked faster than this.
      if (!same(from, this.done.get(id))) await soon(300);
    }
  }

  /** Accept the changes that still fit, one after the other as one step, and leave the others open. */
  private async acceptSome(id: string, tag: string, went: { in: boolean }): Promise<string | null> {
    // How many were refused since the last one that went in: one can need another that comes later.
    let past = 0;
    let why = '';
    for (;;) {
      if (!(await this.upToDate(id))) return SILENT;
      const s = this.find(id);
      if (!s) return null;
      const fits = this.fitting(s).flatMap((fit, i) => (fit ? [i] : []));
      const change = fits[past];
      if (change === undefined) {
        const { parts = [] } = this.state.previews[id] ?? {};
        // The last one that is left has no parts, and is one that did not fit.
        const what = parts.length > 1 ? `${parts.length} changes are` : `“${this.lost(s)}” is`;
        return fits.length > 0
          ? `${what} still open. ${why}`
          : `${what} still open, because the same part of the artboard changed since.`;
      }
      const shown = this.editor.doc.getMap('suggestions').get(id);
      const refused = await this.settleOne(id, change, true, shown, tag);
      if (refused) {
        // Another suggestion than the one the person accepted.
        if (this.editor.doc.getMap('suggestions').get(id) !== shown) return refused;
        why = refused;
        past++;
      } else {
        went.in = true;
        past = 0;
      }
    }
  }

  /** Which of the changes of a suggestion still fit as a whole. Empty where it is only one. */
  fitting(s: Suggestion): boolean[] {
    const { parts = [] } = this.state.previews[s.id] ?? {};
    return parts.length > 1 ? parts.map((part) => !part.left_out) : [];
  }

  /** Put a suggestion in. Says why when that cannot be done. */
  private async acceptOne(id: string, tag: string, went: { in: boolean }): Promise<string | null> {
    if (!this.from(id)) return null;
    if (!(await this.upToDate(id))) return SILENT;
    if (!this.find(id)) return null;
    if (!this.editor.editable) return awayNote(true);
    const s = this.find(id)!;
    const { result, drawn, ids } = this.state.previews[id]!;
    const blocked = this.blocked(s);
    if (blocked) return blocked;
    if (this.fitting(s).some(Boolean) && !this.fitting(s).every(Boolean))
      return this.acceptSome(id, tag, went);
    this.editor.replace(
      s.artboard,
      result,
      { tag, drawn, ids, accepted: this.editor.claudes.accepting(tag) },
      () => {
        this.editor.doc.getMap('suggestions').delete(id);
        if (s.with) putWith(this.editor.doc, s.artboard, s.with);
      },
    );
    return null;
  }

  reject = (list: Suggestion[]) => {
    if (list.length === 0 || !this.editor.guard()) return;
    const { doc } = this.editor;
    const next = this.onward(list);
    const places = list.flatMap(this.placesOf);
    this.editor.person(() => list.forEach((s) => doc.getMap('suggestions').delete(s.id)));
    const spoken = list.length === 1 ? 'Rejected.' : `${list.length} suggestions rejected.`;
    this.editor.set({ note: null, spoken });
    this.goOn(next, spoken);
    if (!next) this.seeing(places);
  };
}
