// The directions a design was saved in: what is there, and saving, comparing and bringing them back.
import type { Flow } from './flows';
import type { Doc } from 'yjs';
import { putArtboard, removeArtboard, wholeOf, type Artboard, type Whole } from './design';
import { awayNote } from './link';
import type { Editor } from './editor';
import type { Beside } from './undo';
import { boxOf } from './design';
import { meets } from './geometry';
import { putBack, Refused, remove, rename, tellOthers } from './home';
import { httpStudio, type Compiled, type Direction, type Exploration, type Way } from './studio';

export interface ExplorationsState {
  /** The saved directions, the newest first. Null until they are known. */
  saved: Exploration[] | null;
  /** The design this one was saved from, when it is itself a saved direction. */
  of: string | null;
  /** Whether the strip shows. */
  open: boolean;
  /** The direction that stands beside the design. */
  beside: string | null;
  /** Whether something is being saved or brought back. */
  busy: boolean;
}

/** The room between an artboard that is brought back and the others. */
const GAP = 80;

/** What makes two versions of an artboard look the same. Where it stands does not count. */
export const looks = (
  whole: Whole,
  kit: string,
  tweaks: Record<string, unknown> = {},
  flows: Partial<Flow>[] = [],
): string => {
  const { name, width, height, fidelity, animation } = whole.board;
  // git may keep other line ends than the ones on disk.
  const code = whole.source
    .replaceAll('\r\n', '\n')
    // The ids that comments and links write into it change nothing that shows.
    .replace(/\s*data-dc-id="[^"]*"/g, '');
  const links = flows
    .filter((f) => f.from?.artboard === whole.board.id)
    .map((f) => [f.id, f.from!.element, f.to, f.trigger, f.delay, f.transition])
    .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
  const values = Object.entries(tweaks).sort(([a], [b]) => (a < b ? -1 : 1));
  const runs = animation?.seconds ?? null;
  return JSON.stringify([kit, name, width, height, fidelity ?? 'full', runs, code, values, links]);
};

/** Where an artboard comes back among those there are: where it is now, or was, or beside them. */
export function placed(board: Artboard, artboards: Artboard[]): Artboard {
  const now = artboards.find((a) => a.id === board.id);
  const { of, ...rest } = board;
  const kept = of && !artboards.some((a) => a.id === of) ? rest : board;
  if (now) return { ...kept, x: now.x, y: now.y };
  const box = boxOf(board);
  const room = { x: box.x - GAP / 2, y: box.y - GAP / 2, w: box.w + GAP, h: box.h + GAP };
  if (!artboards.some((a) => meets(boxOf(a), room))) return kept;
  return { ...kept, x: Math.max(...artboards.map((a) => a.x + a.width)) + GAP };
}

/** All of a design that a direction takes the place of, to tell whether it changed. */
const everything = (doc: Doc): string =>
  JSON.stringify(
    ['canvas', 'artboards', 'sources', 'flows', 'notes', 'tweaks'].map((name) =>
      Object.entries(doc.getMap(name).toJSON()).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  );

interface Ready {
  id: string;
  now: Whole | null;
  to: Whole;
  drawn: Compiled;
  ids: Record<string, string>;
}

export class Explorations {
  private state: ExplorationsState = {
    saved: null,
    of: null,
    open: false,
    beside: null,
    busy: false,
  };
  private listeners = new Set<() => void>();
  private turns = 0;

  constructor(private readonly editor: Editor) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): ExplorationsState => this.state;
  private set(patch: Partial<ExplorationsState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Read which there are. When the studio does not answer, what was known stays. */
  refresh = async () => {
    try {
      const { saved, of } = await this.editor.studio.explorations();
      const { beside } = this.state;
      this.set({ saved, of, beside: saved.some((s) => s.id === beside) ? beside : null });
    } catch {
      // It is asked again the next time the strip opens or Claude has done something.
    }
  };

  toggle = () => {
    const open = !this.state.open;
    this.set({ open });
    if (open) void this.refresh();
  };
  compare = (id: string | null) => this.set({ beside: id });

  /** Save the design as it is now. Says why when that cannot be done. */
  save = async (name: string): Promise<string | null> => {
    if (!this.editor.guard()) return awayNote(this.editor.getState().synced);
    if (this.state.busy) return null;
    this.set({ busy: true });
    try {
      // The studio saves its own copy of the design, so it has to have what the page has.
      await this.editor.saved();
      const saved = await this.editor.studio.saveExploration(name);
      if (!saved.ok) return saved.message;
      await this.refresh();
      this.editor.set({ note: null, spoken: `${name} is saved. The canvas stays as it is.` });
      return null;
    } catch {
      return 'The canvas did not answer. Nothing was saved.';
    } finally {
      this.set({ busy: false });
    }
  };

  /** Do something with the files of a saved direction. Gives whether it was done, and says why not. */
  private async change(work: () => Promise<void>): Promise<Beside> {
    if (!this.editor.guard() || this.state.busy) return 'not';
    this.set({ busy: true });
    try {
      await work();
      await this.refresh();
      return 'done';
    } catch (e) {
      const why = e instanceof Refused && e.message;
      this.editor.set({ note: `Nothing changed: ${why || 'the canvas did not answer.'}` });
      return why ? 'never' : 'not';
    } finally {
      this.set({ busy: false });
    }
  }
  rename = (saved: Exploration, name: string) =>
    this.change(async () => {
      await rename(saved.path, name);
      this.editor.set({ note: null, spoken: `Renamed to ${name}.` });
    });
  /** Take a saved direction away. Its files are kept, so it can come back. */
  delete = async (saved: Exploration) => {
    let gone = '';
    const done = await this.change(async () => {
      gone = (await remove(saved.path)).id;
      tellOthers(saved.path);
    });
    if (done !== 'done') return;
    let { path } = saved;
    const back = () =>
      this.change(async () => {
        ({ path } = await putBack(gone));
        tellOthers(path);
        this.editor.set({ note: null, spoken: `${saved.name} is back.` });
      });
    const again = () =>
      this.change(async () => {
        gone = (await remove(path)).id;
        tellOthers(path);
        this.editor.set({ note: `“${saved.name}” is deleted.` });
      });
    const undo = this.editor.didBeside(back, again);
    // Only now, since its button does nothing while something else is still on its way.
    const note = `“${saved.name}” is deleted.`;
    this.editor.set({ note, offer: { note, label: 'Undo', run: undo } });
  };

  /** Bring artboards back from a saved direction, or return to all of it, in one step to undo. */
  bringBack = async (id: string, artboards: string[] | null) => {
    const { editor } = this;
    if (!editor.guard() || this.state.busy) return;
    this.set({ busy: true });
    try {
      await editor.saved();
      const saved = await editor.studio.exploration(id);
      const coming = saved.artboards.filter((w) => !artboards || artboards.includes(w.board.id));
      const ids = new Set(coming.map((w) => w.board.id));
      if (!artboards) for (const a of editor.getState().design.artboards) ids.add(a.id);
      // Once the edits to each of them are in.
      const put = [...ids].reduce(
        (work, artboard) => () => editor.inTurn(artboard, work),
        () => this.put(id, saved, coming, artboards),
      );
      const way = await put();
      if (!way.ok) return editor.set({ note: `Nothing changed. ${way.message}` });
      const what = artboards ? coming.map((w) => w.board.name).join(', ') : saved.name;
      const kept = way.kept ? ` What was here is saved as ${way.kept.name}.` : '';
      const files =
        way.files_changed.length > 0
          ? ` ${way.files_changed.join(', ')} changed since, and shows as it is now.`
          : '';
      editor.set({ note: `${what} is back.${kept}${files} Undo takes it away again.` });
      if (artboards && coming[0]) editor.select({ artboards: [coming[0].board.id], keys: [] });
      else editor.fit();
      if (!artboards) this.set({ beside: null });
      await this.refresh();
    } catch {
      editor.set({ note: 'Nothing changed: the canvas did not answer.' });
    } finally {
      this.set({ busy: false });
    }
  };

  private async put(
    direction: string,
    saved: Direction,
    coming: Whole[],
    artboards: string[] | null,
  ): Promise<Way> {
    const { editor } = this;
    const { doc, studio } = editor;
    const all = !artboards;
    const failed: Way = { ok: false, message: `${saved.name} could not be brought back.` };
    // Someone else may change an artboard while the studio works; then it is asked again.
    for (let tries = 0; tries < 4; tries++) {
      // All of a direction takes the place of all there is, so none of that may have changed since
      // the studio saved it.
      const there = all ? everything(doc) : '';
      // An error must not get out of the queues this waits in.
      const way = await editor
        .saved()
        .then(() => studio.makeWay(direction, artboards))
        .catch(() => failed);
      if (!way.ok) return way;
      const ready = await Promise.all(
        coming.map(async ({ board, source }): Promise<Ready> => {
          const { id } = board;
          const now = wholeOf(doc, id);
          const fitted = now ? await studio.replace(id, now.source, source) : { source, ids: {} };
          const drawn = await studio.compile(id, fitted.source);
          return { id, now, to: { board, source: fitted.source }, drawn, ids: fitted.ids };
        }),
      ).catch(() => null);
      if (!ready || editor.doc !== doc || !editor.editable) return failed;
      const same = ({ id, now }: Ready) => JSON.stringify(wholeOf(doc, id)) === JSON.stringify(now);
      if (!ready.every(same) || (all && everything(doc) !== there)) continue;
      const tag = `bring back ${++this.turns}`;
      for (const one of ready) {
        const board = all ? one.to.board : placed(one.to.board, editor.getState().design.artboards);
        const { drawn, ids } = one;
        editor.replace(one.id, { ...one.to, board }, { tag, drawn, ids }, () => {
          const tweaks = doc.getMap('tweaks');
          for (const key of [...tweaks.keys()])
            if (key.startsWith(`${one.id}/`)) tweaks.delete(key);
          for (const [name, value] of Object.entries(saved.tweaks[one.id] ?? {}))
            tweaks.set(`${one.id}/${name}`, JSON.stringify(value));
        });
      }
      if (all) editor.person(() => this.putRest(saved), tag, Infinity);
      return way;
    }
    return failed;
  }

  /** Everything beside the artboards that come back, when all of a direction does. */
  private putRest(saved: Direction) {
    const { doc } = this.editor;
    const order = saved.artboards.map((w) => w.board.id);
    for (const id of [...doc.getMap('artboards').keys()])
      if (!order.includes(id)) removeArtboard(doc, id);
    // Taking one away also cleans up what pointed at it, so the saved ones go in once more.
    for (const { board } of saved.artboards)
      putArtboard(doc, board.id, { board, source: wholeOf(doc, board.id)!.source });
    const canvas = doc.getMap('canvas');
    canvas.set('artboards', JSON.stringify(order));
    if (canvas.get('kit') !== JSON.stringify(saved.kit))
      canvas.set('kit', JSON.stringify(saved.kit));
    for (const name of ['flows', 'notes'] as const) {
      const map = doc.getMap(name);
      const list = new Map(saved[name].map((x) => [x.id, JSON.stringify(x)]));
      for (const id of [...map.keys()]) if (!list.has(id)) map.delete(id);
      for (const [id, text] of list) if (map.get(id) !== text) map.set(id, text);
    }
  }

  /** The address where a direction, or the design this one was saved from, opens by itself. */
  addressOf(path: string): string {
    return `${location.pathname}?${new URLSearchParams({ doc: `design:${path}` })}`;
  }
  studioOf = (saved: Exploration) => httpStudio(saved.path);
}
