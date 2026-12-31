// The tools in the dock: which one is on, what is being drawn with it, and what that becomes.
import { holdKeys, wordsOf } from './heldKeys';
import {
  MOST_SIDE,
  freeId,
  orderArtboards,
  putArtboard,
  putNote,
  removeNote,
  type Artboard,
  type Note,
  type Whole,
} from './design';
import { lineJsx, shapeJsx, textJsx } from './drawn';
import type { Editor, Selection } from './editor';
import { around, contains, meets, type Box, type Point } from './geometry';
import { boxOf } from './design';
import { simplified } from './ink';
import { DESIGN_TOOLS, type DesignTool } from './tools';

type Shape = 'text' | 'rectangle' | 'ellipse' | 'line' | 'pen';
/** What is drawn on the canvas now. Places are the canvas's. */
export interface Sketch {
  tool: Exclude<DesignTool, 'select' | 'hand' | 'comment'>;
  /** Where it was pressed and where the pointer is, or for the pen everywhere it has been. */
  points: Point[];
  /** Whether the pointer has moved enough for a size. */
  sized: boolean;
  /** The artboard it goes on, for what goes on one. Null while it began beside them all. */
  on: string | null;
  /** Where it was pressed, before that went to the edge of an artboard. */
  from: Point;
}

export interface DrawingState {
  tool: DesignTool;
  now: Sketch | null;
  /** What is drawn and not in the design yet. */
  waiting: Sketch[];
  /** The note whose words are open. */
  writing: string | null;
  /** The note that is picked: the one with the keyboard, or with it on its toolbar. */
  noted: string | null;
}

const NOTE = { w: 200, h: 140 };
const SMALLEST_NOTE = { w: 80, h: 48 };
/** A common size of artboard. */
interface Size {
  name: string;
  width: number;
  height: number;
}
const ARTBOARD = { w: 1280, h: 800 };
const GAP = 80;
const LINE = 2;
const STROKE = 3;

const on = (tool: DesignTool): tool is Shape =>
  ['text', 'rectangle', 'ellipse', 'line', 'pen'].includes(tool);

/** The box from the first point to the last. */
export const sketched = ({ points }: Sketch): Box =>
  around(points.map((p) => ({ ...p, w: 0, h: 0 })))!;

export class Drawing {
  private state: DrawingState = {
    tool: 'select',
    now: null,
    waiting: [],
    writing: null,
    noted: null,
  };
  private listeners = new Set<() => void>();
  /** The note that was just made: left without words, it goes away again. */
  private fresh: string | null = null;
  /** Counts the times a note was opened, since what is typed in one go undoes as one. */
  private turn = 0;

  constructor(private readonly editor: Editor) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): DrawingState => this.state;
  private set(patch: Partial<DrawingState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Take a tool from the dock. */
  pick = (tool: DesignTool) => {
    const { editor } = this;
    editor.player.stop();
    this.set({ tool: tool === 'comment' ? 'select' : tool, now: null });
    if (tool === 'comment') return editor.talk.aim();
    if (editor.talk.getState().aiming) editor.talk.aim(false);
    const { label } = DESIGN_TOOLS.find((t) => t.id === tool)!;
    const how = tool === 'hand' ? 'Drag to move the canvas.' : HOW;
    editor.say(tool === 'select' ? label : `${label}. ${how}`);
    editor.focusCanvas();
  };

  // Drawing with the pointer.

  start(p: Point, onto?: Artboard) {
    const { tool } = this.state;
    if (tool === 'select' || tool === 'hand' || tool === 'comment') return;
    if (!this.editor.guard()) return;
    // What begins beside an artboard can still go over one, which is known at the end.
    const beside = !onto && !this.artboardAt(p);
    const artboard = on(tool) && !beside ? this.under(p, onto) : null;
    if (on(tool) && !beside && !artboard) return;
    this.set({ now: { tool, points: [p], sized: false, on: artboard, from: p } });
  }

  /** `straight` keeps a shape as wide as it is high, and a line on the nearest eighth of a turn. A side of a
   * shape goes to an edge of an artboard that is within `reach`. */
  move(points: Point[], straight: boolean, enough: number, reach = 0) {
    const { now } = this.state;
    const filled = now?.tool === 'rectangle' || now?.tool === 'ellipse';
    const near = (p: Point) => (filled ? this.atEdge(p, reach) : p);
    const [first, to] = [now && near(now.from), points.at(-1)];
    const last = to && (straight ? to : near(to));
    if (!now || !first || !last) return;
    const far = Math.hypot(points.at(-1)!.x - now.from.x, points.at(-1)!.y - now.from.y);
    const sized = now.sized || far >= enough;
    const next =
      now.tool === 'pen'
        ? [...now.points, ...points]
        : [first, straight ? straightened(now.tool, first, last) : last];
    this.set({ now: { ...now, points: next, sized } });
  }

  /** A place, moved to the edges of the artboard that are that near. */
  private atEdge(p: Point, reach: number): Point {
    const { design } = this.editor.getState();
    const boxes = design.artboards.map(this.editor.shownBox).filter((b) => {
      const along = { x: b.x - reach, y: b.y - reach, w: b.w + 2 * reach, h: b.h + 2 * reach };
      return contains(along, p);
    });
    const to = (at: number, edges: number[]) =>
      edges
        .filter((e) => Math.abs(e - at) <= reach)
        .sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0] ?? at;
    return {
      x: to(
        p.x,
        boxes.flatMap((b) => [b.x, b.x + b.w]),
      ),
      y: to(
        p.y,
        boxes.flatMap((b) => [b.y, b.y + b.h]),
      ),
    };
  }

  cancel = () => this.set({ now: null });

  end(zoom: number) {
    const { now } = this.state;
    if (!now) return;
    this.set({ now: null });
    if (now.on || !on(now.tool)) return this.make(now, zoom);
    const over = now.sized ? this.mostUnder(sketched(now)) : undefined;
    const artboard = this.under(now.from, over);
    if (artboard) this.make({ ...now, on: artboard }, zoom);
  }

  /** Draw it with the keyboard: in the middle of the artboard that is picked, or of the window. */
  place = (middle: Point) => {
    const { tool } = this.state;
    if (tool === 'pen') return this.editor.say('The pen draws where the pointer is dragged.');
    const { open } = this.editor;
    if (on(tool) && open) this.start(centre(boxOf(open)), open);
    else this.start(middle);
    this.end(1);
  };

  /** Put one down at a place, without taking up its tool. */
  putAt = (tool: 'note' | 'artboard', p: Point) => {
    this.editor.talk.aim(false);
    this.set({ tool, now: null });
    this.start(p);
    this.end(1);
    this.put();
  };

  private make(sketch: Sketch, zoom: number) {
    const { tool, sized } = sketch;
    // The pen stays in the hand; the others give way to what they made.
    if (tool !== 'pen') this.set({ tool: 'select' });
    const box = sized ? sketched(sketch) : null;
    const from = sketch.points[0]!;
    if (tool === 'note') this.addNote(box ?? { ...from, ...NOTE });
    else if (tool === 'artboard') this.addArtboard(from, box);
    else void this.insert(sketch, tool, zoom);
  }

  // What goes on an artboard.

  /** Put the tool away, without a word. */
  put = () => this.set({ tool: 'select', now: null });

  private artboardAt(p: Point): Artboard | undefined {
    const { design } = this.editor.getState();
    return [...design.artboards].reverse().find((a) => contains(this.editor.shownBox(a), p));
  }

  /** The artboard that the most of a box is on. A straight line has no width or height, and is on one too. What only
   * touches an edge is beside it. */
  private mostUnder(box: Box): Artboard | undefined {
    const shared = (a: Artboard) => {
      const b = this.editor.shownBox(a);
      const w = Math.min(b.x + b.w, box.x + box.w) - Math.max(b.x, box.x);
      const h = Math.min(b.y + b.h, box.y + box.h) - Math.max(b.y, box.y);
      const beside = (shared: number, size: number) => (size > 0 ? shared <= 0 : shared < 0);
      return beside(w, box.w) || beside(h, box.h) ? 0 : (w + 1) * (h + 1);
    };
    const all = this.editor.getState().design.artboards.map((a) => ({ a, by: shared(a) }));
    return all.filter(({ by }) => by > 0).sort((a, b) => b.by - a.by)[0]?.a;
  }

  /** The artboard under a point, or the one that was picked, if something can be put on it. Says why when it cannot. */
  private under(p: Point, onto?: Artboard): string | null {
    const { editor } = this;
    const { failed } = editor.getState();
    const a = onto ?? this.artboardAt(p);
    // Work goes on in the artboard as it is, and what is suggested shows again after it.
    if (a) editor.review.uncover(a.id);
    const why = !a
      ? 'Start on an artboard. Press A to add one.'
      : failed[a.id] || editor.errorsOf(a.id).length > 0
        ? 'This artboard shows an older version, so nothing can be drawn on it.'
        : null;
    if (why) editor.set({ note: why });
    return why || !a ? null : a.id;
  }

  private async insert(sketch: Sketch, tool: Shape, zoom: number) {
    const { editor } = this;
    const id = sketch.on!;
    this.set({ waiting: [...this.state.waiting, sketch] });
    let made: string[] = [];
    const held: Selection = { artboards: [id], keys: [] };
    // The pen stays in the hand, so what it drew is not selected. Nothing else is either, since Delete goes by that.
    if (tool === 'pen') editor.letGo(id);
    else editor.select(held);
    editor.review.uncover(id);
    const letGo = tool === 'text' ? holdKeys() : null;
    let rev = 0;
    // A text and the words that are typed at once are one step to undo.
    const step = editor.aStep();
    const done = await editor.edit(
      id,
      () => {
        const a = editor.getState().design.artboards.find((a) => a.id === id);
        const place = editor.rootOf(id);
        if (!a || !place) {
          editor.set({
            note: 'Nothing on this artboard is around everything else, so it cannot hold what you drew.',
          });
          return null;
        }
        const { root, index, origin } = place;
        const local = (p: Point) => ({ x: p.x - a.x - origin.x, y: p.y - a.y - origin.y });
        const points = sketch.points.map(local);
        const jsx = jsxOf(tool, { ...sketch, points }, zoom);
        return [{ op: 'insert', parent: root, index, jsx }];
      },
      {
        made: (ids) => ([made, rev] = [ids, editor.revOf(id)]),
        ...(tool === 'pen' ? {} : { select: () => held }),
        ...(tool === 'text' ? { tag: step } : {}),
      },
    );
    // The words are open at once, and the artboard keeps what is typed for them until it has drawn them.
    if (letGo) this.openNew(id, done ? made[0] : undefined, rev, letGo(), step);
    if (done) await editor.settled(id);
    this.set({ waiting: this.state.waiting.filter((s) => s !== sketch) });
    if (done && tool !== 'text') editor.say(`${SAID[tool]} added.`);
  }

  /** Type in a text that was just made, unless the person has gone on to something else. */
  private openNew(
    id: string,
    key: string | undefined,
    rev: number,
    { typed, left }: { typed: string[]; left: boolean },
    step: string,
  ) {
    if (!key) return;
    const { editor } = this;
    const { artboards, keys } = editor.getState().selection;
    const there = artboards[0] === id && keys.length === 1 && keys[0] === editor.now(id, key, rev);
    if (there && !left && editor.retype(id, keys[0]!, true, undefined, typed, step)) return;
    const words = wordsOf(typed).trim();
    if (words) editor.typedAway(id, key, rev, words, step);
    else if (!there || left) editor.unmade(id, key, rev, step);
  }

  // Artboards.

  /** Begin an empty design with an artboard of a common size. */
  begin = ({ name, width, height }: Size) => {
    if (!this.editor.guard()) return;
    this.addArtboard({ x: 0, y: 0 }, { x: 0, y: 0, w: width, h: height }, name);
    // Once its label is there to take the keyboard.
    requestAnimationFrame(() => this.editor.focusCanvas());
  };

  /** The artboard the person is at, or the first of several. */
  private open(): Artboard | undefined {
    const { design, selection } = this.editor.getState();
    return this.editor.open ?? design.artboards.find((a) => a.id === selection.artboards[0]);
  }

  /** Add an artboard beside the one that is open, and after it in the list. */
  addNext = (of?: Size) => {
    const { editor } = this;
    if (!editor.guard()) return;
    const { design } = editor.getState();
    const beside = this.open() ?? design.artboards.at(-1);
    const at = beside ? { x: beside.x + beside.width + GAP, y: beside.y } : { x: 0, y: 0 };
    this.addArtboard(at, of ?? null, of?.name, beside?.id);
  };

  private addArtboard(at: Point, drawn: Box | Size | null, name = 'Artboard', after?: string) {
    const { editor } = this;
    const { design } = editor.getState();
    const like = this.open();
    const size = like ? { w: like.width, h: like.height } : ARTBOARD;
    const placed = !!drawn && 'x' in drawn;
    let box = placed
      ? { ...drawn, w: side(drawn.w), h: side(drawn.h) }
      : { ...at, ...(drawn ? { w: drawn.width, h: drawn.height } : size) };
    if (!placed) {
      // Beside what is there already, not over it.
      const room = (b: Box) => ({ x: b.x - GAP / 2, y: b.y, w: b.w + GAP, h: b.h });
      const others = [...design.artboards.map(editor.shownBox), ...editor.addedBoxes()];
      const hit = () => others.find((b) => meets(b, room(box)));
      for (let b = hit(); b; b = hit()) box = { ...box, x: b.x + b.w + GAP };
    }
    const id = freeId(editor.doc, 'artboard');
    const number = /\d+$/.exec(id)?.[0];
    const board: Artboard = {
      id,
      name: number ? `${name} ${number}` : name,
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: box.w,
      height: box.h,
    };
    const whole: Whole = { board, source: emptyOf(number) };
    const order = design.artboards.map((a) => a.id);
    if (after) order.splice(order.indexOf(after) + 1, 0, id);
    editor.person(() => {
      putArtboard(editor.doc, id, whole);
      if (after) orderArtboards(editor.doc, order);
    });
    editor.select({ artboards: [id], keys: [] });
    // The first one is all there is to see.
    if (design.artboards.length === 0) editor.fit();
    else editor.reveal();
    editor.say(`${board.name} added.`);
  }

  // Notes. They are the canvas's own, in canvas.json, and never on an artboard.

  private addNote(box: Box) {
    const id = newNoteId();
    this.fresh = id;
    this.editor.select({ artboards: [], keys: [] });
    this.turn++;
    this.writeNote({ id, ...sizeOfNote(box), text: '' }, this.tag);
    this.set({ writing: id });
  }
  private get tag(): string {
    return `note ${this.turn}`;
  }
  private writeNote(note: Note, tag?: string, within?: number) {
    const { editor } = this;
    if (editor.guard()) editor.person(() => putNote(editor.doc, note), tag, within);
  }

  write = (id: string) => {
    if (!this.editor.guard()) return;
    this.turn++;
    this.set({ writing: id });
  };
  type = (note: Note, text: string) => this.writeNote({ ...note, text }, this.tag, Infinity);
  /** The words are done. A new note without any was not wanted, and goes: then this is false. */
  stopWriting = (): boolean => {
    const { writing } = this.state;
    if (!writing) return true;
    this.set({ writing: null });
    const { editor } = this;
    const note = editor.getState().design.notes.find((n) => n.id === writing);
    const unwanted = !!note && this.fresh === writing && !note.text.trim() && editor.editable;
    if (unwanted) editor.person(() => removeNote(editor.doc, writing), this.tag, Infinity);
    this.fresh = null;
    return !unwanted;
  };

  moveNote = (note: Note, box: Box, tag?: string) =>
    this.writeNote({ ...note, ...sizeOfNote(box) }, tag);
  deleteNote = (note: Note, said = 'Note deleted.') => {
    const { editor } = this;
    if (!editor.guard()) return;
    editor.person(() => removeNote(editor.doc, note.id));
    editor.say(said);
    editor.focusCanvas();
  };
  duplicateNote = (note: Note) =>
    this.copyNote(note, { x: note.x + 24, y: note.y + 24 }, 'Note duplicated.');
  /** Put a copy of a note at a place, and pick it. */
  copyNote = (note: Note, at: Point, said: string) => {
    if (!this.editor.guard()) return;
    const id = newNoteId();
    this.writeNote({ ...note, id, ...at });
    this.editor.select({ artboards: [], keys: [] });
    this.pickNote(id);
    this.editor.say(said);
  };
  /** The note that is picked, which takes the keyboard when it does not have it. */
  pickNote = (noted: string | null) => {
    if (this.state.noted !== noted) this.set({ noted });
  };
  get picked(): Note | undefined {
    const { noted } = this.state;
    return noted === null
      ? undefined
      : this.editor.getState().design.notes.find((n) => n.id === noted);
  }
}

const newNoteId = () => `note-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`;

const HOW = 'Drag on the canvas, or press Enter to add one in the middle. Escape stops.';

const SAID = { rectangle: 'Rectangle', ellipse: 'Ellipse', line: 'Line', pen: 'Stroke' };

/** A side as the files allow it. */
const side = (n: number, least = 1) => Math.min(MOST_SIDE, Math.max(least, Math.round(n)));

const centre = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The place and size of a note as the files allow them. */
export const sizeOfNote = (b: Box) => ({
  x: Math.round(b.x),
  y: Math.round(b.y),
  width: side(b.w, SMALLEST_NOTE.w),
  height: side(b.h, SMALLEST_NOTE.h),
});

/** Exactly what the engine writes for an empty artboard, so it knows that Claude may fill it at once. */
const emptyOf = (number = '') =>
  `export default function Artboard${number}() {\n  return <div data-dc-id="root" />;\n}\n`;

export function straightened(tool: Sketch['tool'], from: Point, to: Point): Point {
  const d = { x: to.x - from.x, y: to.y - from.y };
  if (tool === 'line') {
    const turn = (Math.round((Math.atan2(d.y, d.x) / Math.PI) * 4) / 4) * Math.PI;
    const long = d.x * Math.cos(turn) + d.y * Math.sin(turn);
    return { x: from.x + long * Math.cos(turn), y: from.y + long * Math.sin(turn) };
  }
  const side = Math.max(Math.abs(d.x), Math.abs(d.y));
  return { x: from.x + (d.x < 0 ? -side : side), y: from.y + (d.y < 0 ? -side : side) };
}

function jsxOf(tool: Shape, sketch: Sketch, zoom: number): string {
  const { points, sized } = sketch;
  const from = points[0]!;
  const box = sketched(sketch);
  // Without a size of its own, a thing gets a usual one around where it was pressed.
  const usual = (w: number, h: number) => ({ x: from.x - w / 2, y: from.y - h / 2, w, h });
  if (tool === 'text')
    return sized ? textJsx(box, Math.max(24, box.w)) : textJsx({ x: from.x, y: from.y - 14 });
  if (tool === 'line')
    return lineJsx(
      sized
        ? points
        : [
            { x: from.x - 60, y: from.y },
            { x: from.x + 60, y: from.y },
          ],
      LINE,
    );
  if (tool === 'pen') return lineJsx(sized ? simplified(points, 0.75 / zoom) : [from], STROKE);
  return shapeJsx(tool, sized ? box : usual(120, 120));
}
