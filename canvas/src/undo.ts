// The person's own undo. A step remembers what each thing was before it and after it, as text. Taking it
// back puts the old one in place of the new one, and leaves what others changed beside it, also other words of
// one text. When somebody else has changed the very same thing since, the step stays as it is: half of each
// would be neither's.
// The undo of Yjs goes by letters and by who wrote them, so it makes such halves.
import * as Y from 'yjs';
import { mergeText, mergeValue, rewrite } from './merge';

/** Said when somebody wants back what was done before the canvas started again. */
export const FORGOT =
  'The canvas started again since then, so what was done before that cannot be undone here.';

/** Several changes that are one step because they are accepted at once. It is their origin too. */
export class Accepted {
  at = Date.now();
  /** How many changes it holds. */
  count = 0;
  /**
   * For a suggestion of which only one change was accepted, that change by itself, by the suggestion's id.
   * It comes back so when the others were answered since.
   */
  readonly alone = new Map<string, string>();

  constructor(
    /** What makes changes that are accepted one after the other the same step. */
    readonly tag: string,
  ) {}
}

/** Stands among what can be done again for a change of Claude's, which the engine keeps. */
export const CLAUDES = 'claudes';

type Side = 'before' | 'after';
/** What one thing was and what it became. Undefined is not there. */
type Change = Record<Side, string | undefined>;

/** Whether it was done, `not` for now, or `never`. It says why itself. */
export type Beside = 'done' | 'not' | 'never';

export interface Step {
  /** By map and key. */
  changes: Map<string, Change>;
  accepted: Accepted | null;
  /** For something done to files beside the document: how to take it back, and how to do it again. */
  aside?: Record<'undo' | 'redo', () => Promise<Beside>>;
}

/** What taking a step comes to: the texts to be, or null when somebody else has changed the same. */
type Plan = Map<string, string | undefined> | null;

export const SOURCES = 'sources';
export const SUGGESTIONS = 'suggestions';
/** Further back than this nobody goes, and each step has the code it changed. */
const KEPT = 500;
const nameOf = (map: string, key: string) => `${map}/${key}`;
const partsOf = (name: string): [string, string] => {
  const at = name.indexOf('/');
  return [name.slice(0, at), name.slice(at + 1)];
};

const merged = (map: string, base?: string, ours?: string, theirs?: string) => {
  if (map !== SOURCES || base === undefined || ours === undefined || theirs === undefined)
    return mergeValue(base, ours, theirs, true);
  const is = mergeText(base, ours, theirs, true);
  return is === null ? null : { is };
};

export class Undoing {
  readonly undoStack: Step[] = [];
  readonly redoStack: (Step | typeof CLAUDES)[] = [];
  private readonly texts = new Map<string, string>();
  private readonly names = new Map<unknown, string>();
  /**
   * Steps that cannot be taken as things are now, with what came of trying. They are passed over until
   * something else would come of it.
   */
  private readonly passed = new Map<Step, string>();
  /** Whether the next change goes with the last step. */
  private open = false;
  private taken: Step['changes'] | null = null;

  constructor(
    private readonly doc: Y.Doc,
    maps: string[],
    /** The origins of what the person does, beside what they accept. */
    private readonly mine: Set<unknown>,
    private readonly heard: () => void,
    /** Whether something is never taken back, by its map and its text. */
    private readonly stays: (map: string, text: string) => boolean = () => false,
  ) {
    for (const name of maps) {
      const map = doc.getMap(name);
      this.names.set(map, name);
      for (const [key, value] of map) this.texts.set(nameOf(name, key), String(value));
    }
    doc.on('afterTransaction', this.listen);
  }

  destroy() {
    this.doc.off('afterTransaction', this.listen);
  }

  get canUndo(): boolean {
    return !!this.next('undo');
  }
  get canRedo(): boolean {
    return !!this.next('redo');
  }

  /** What the person's next undo or redo is about. */
  next(way: 'undo'): Step | undefined;
  next(way: 'undo' | 'redo'): Step | typeof CLAUDES | undefined;
  next(way: 'undo' | 'redo') {
    const stack: (Step | typeof CLAUDES)[] = way === 'undo' ? this.undoStack : this.redoStack;
    return stack.findLast((s) => s === CLAUDES || !this.passed.has(s));
  }
  /** What was accepted last and is still in, or, for `redo`, what was taken back last of Claude's. */
  nextOfClaudes(way: 'undo' | 'redo') {
    const stack: (Step | typeof CLAUDES)[] = way === 'undo' ? this.undoStack : this.redoStack;
    return stack.findLast((s) => s === CLAUDES || (!!s.accepted && !this.passed.has(s)));
  }

  /** Whether a step is still among those that can be taken. */
  has(step: Step): boolean {
    return this.undoStack.includes(step) || this.redoStack.includes(step);
  }

  /** Whether it is among those to take back, or to do again. */
  stands(step: Step, way: 'undo' | 'redo'): boolean {
    return (way === 'undo' ? this.undoStack : this.redoStack).includes(step);
  }

  /** Leave a step for later, when what is in its way may be gone. */
  pass(step: Step) {
    this.passed.set(step, this.tried(step));
    this.heard();
  }

  private tried(step: Step): string {
    const plan = this.plan(step, this.undoStack.includes(step) ? 'undo' : 'redo');
    return JSON.stringify(plan && [...plan]);
  }

  /** What is done next is a step of its own. */
  stopCapturing() {
    this.open = false;
  }

  /** Something was done beside the document, as a step among the others. */
  beside(aside: NonNullable<Step['aside']>): Step {
    const step: Step = { changes: new Map(), accepted: null, aside };
    this.undoStack.push(step);
    this.redoStack.length = 0;
    this.open = false;
    this.heard();
    return step;
  }
  /** Take a step beside the document back, or do it again. It changes places at once, since more can be done
   * while the work is on its way. */
  async takeBeside(step: Step, way: 'undo' | 'redo') {
    const [from, to] =
      way === 'undo' ? [this.undoStack, this.redoStack] : [this.redoStack, this.undoStack];
    const at = from.indexOf(step);
    if (at < 0) return;
    const more = this.undoStack.length;
    this.drop(step);
    this.open = false;
    to.push(step);
    this.heard();
    const came = await step.aside![way]();
    if (came === 'done') return;
    const cleared = way === 'redo' && this.undoStack.length > more + 1;
    this.drop(step);
    // What can never be done again would be in the way of the steps before it.
    if (came === 'not' && !cleared) from.splice(at, 0, step);
    this.heard();
  }

  /** Claude's change was taken back, and can be made again before what the person took back earlier. */
  tookClaudes() {
    this.redoStack.push(CLAUDES);
    this.heard();
  }
  /** It was made again, or cannot be any more. */
  dropClaudes(all = false) {
    for (let i = this.redoStack.length - 1; i >= 0; i--)
      if (this.redoStack[i] === CLAUDES) {
        this.redoStack.splice(i, 1);
        if (!all) break;
      }
    this.heard();
  }

  private readonly listen = (t: Y.Transaction) => {
    const changes: Step['changes'] = new Map();
    const look = (map: string, key: string) => {
      const name = nameOf(map, key);
      const value = this.doc.getMap(map).get(key);
      const [before, after] = [this.texts.get(name), value === undefined ? value : String(value)];
      if (before === after) return;
      if (after === undefined) this.texts.delete(name);
      else this.texts.set(name, after);
      if (this.stays(map, after ?? before!)) return;
      changes.set(name, { before, after });
    };
    for (const [type, keys] of t.changed) {
      const map = this.names.get(type);
      if (map) for (const key of keys) look(map, key!);
      else if (type instanceof Y.Text && type.parent === this.doc.getMap(SOURCES)) {
        const key = type._item?.parentSub;
        if (key) look(SOURCES, key);
      }
    }
    if (changes.size === 0) return;
    for (const [step, came] of this.passed)
      if (this.tried(step) !== came) {
        this.passed.delete(step);
        this.heard();
      }
    if (t.origin === this) {
      this.taken = changes;
      return;
    }
    const accepted = t.origin instanceof Accepted ? t.origin : null;
    if (!accepted && !this.mine.has(t.origin)) return;
    const last = this.undoStack.at(-1);
    if (this.open && last && last.accepted === accepted) extend(last.changes, changes);
    else this.undoStack.push({ changes, accepted });
    if (this.undoStack.length > KEPT) this.undoStack.shift();
    this.open = true;
    this.redoStack.length = 0;
    this.heard();
  };

  /** What taking `step` comes to. One to do again holds what the undo did, so both go the same way. */
  private plan(step: Step, way: 'undo' | 'redo'): Plan {
    const out: NonNullable<Plan> = new Map();
    for (const [name, { before, after }] of step.changes) {
      if (before === after) continue;
      const [map, key] = partsOf(name);
      const now = this.texts.get(name);
      const alone = way === 'undo' && map === SUGGESTIONS && step.accepted?.alone.get(key);
      if (alone && now !== after) {
        // The others were answered since, and stay answered.
        out.set(nameOf(map, this.free(map, key)), alone);
        continue;
      }
      const to = merged(map, after, now, before);
      // A suggestion that only went along with something does not hold that back once it is settled or another.
      const along = map === SUGGESTIONS && before !== undefined && after !== undefined;
      if (!to && along) continue;
      if (!to) return null;
      if (to.is !== now) out.set(name, to.is);
    }
    return out;
  }

  private free(map: string, key: string): string {
    for (let n = 2; ; n++) if (!this.texts.has(nameOf(map, `${key}-${n}`))) return `${key}-${n}`;
  }

  /** The code that taking `step` would write where somebody else changed that code since. */
  mixes(step: Step, way: 'undo' | 'redo'): Map<string, string> {
    const out = new Map<string, string>();
    for (const [name, to] of this.plan(step, way) ?? []) {
      const [map, key] = partsOf(name);
      if (map === SOURCES && to !== undefined && to !== step.changes.get(name)?.before)
        out.set(key, to);
    }
    return out;
  }

  /**
   * Take a step back, or do one again. It says whether it did, or `theirs` when somebody else changed the
   * same since. `none` is a step that is as it was already.
   */
  take(step: Step, way: 'undo' | 'redo'): 'done' | 'theirs' | 'none' {
    const plan = this.plan(step, way);
    if (!plan) return 'theirs';
    this.drop(step);
    this.open = false;
    this.taken = null;
    this.doc.transact(() => {
      for (const [name, to] of plan) {
        const [map, key] = partsOf(name);
        const all = this.doc.getMap(map);
        const text = all.get(key);
        if (to === undefined) all.delete(key);
        else if (map !== SOURCES) all.set(key, to);
        else if (text instanceof Y.Text) rewrite(text, to);
        else all.set(key, new Y.Text(to));
      }
    }, this);
    const changes = this.taken as Step['changes'] | null;
    this.taken = null;
    if (changes) (way === 'undo' ? this.redoStack : this.undoStack).push({ ...step, changes });
    this.heard();
    return changes ? 'done' : 'none';
  }

  private drop(step: Step) {
    for (const stack of [this.undoStack, this.redoStack]) {
      const at = stack.indexOf(step);
      if (at >= 0) stack.splice(at, 1);
    }
    this.passed.delete(step);
  }

  /** Something was written into the code as no step, so it is in every step that has that code. */
  woven(artboard: string, before: string, after: string) {
    const name = nameOf(SOURCES, artboard);
    for (const step of [...this.undoStack, ...this.redoStack]) {
      const change = step === CLAUDES ? undefined : step.changes.get(name);
      if (!change) continue;
      for (const side of ['before', 'after'] as const) {
        const text = change[side];
        if (text !== undefined) change[side] = mergeText(before, text, after) ?? text;
      }
    }
  }
}

/** Add what was done now to a step. What others did in between is no part of it. */
function extend(step: Step['changes'], more: Step['changes']) {
  for (const [name, { before, after }] of more) {
    const was = step.get(name);
    const [map] = partsOf(name);
    if (!was) step.set(name, { before, after });
    else if (was.after === before) was.after = after;
    else {
      const start = merged(map, was.after, before, was.before);
      step.set(name, { before: start ? start.is : before, after });
    }
  }
}
