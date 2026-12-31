// What Claude did last, to take back in one step. There are two kinds. Claude's own changes have an undo
// in the engine, where one step is all that was changed for one request. What Claude suggested and the
// person accepted is the person's step in this page, so it is taken back here, and Ctrl+Z reaches it too.
import type * as Y from 'yjs';
import { AI_COMMANDS } from '@canvas/design';
import type { Command } from './commands';
import type { Offer } from './Notice';
import { Accepted, CLAUDES, type Undoing, type Step } from './undo';

/** Which steps there are. Null while that is not known, and then both can be tried. */
export type Steps = { undo: boolean; redo: boolean } | null;

/** The same, as the engine says it: `ago` is how long ago Claude made the last change, in ms. */
type Answer = NonNullable<Steps> & { ago: number | null };

type Counts = Partial<Record<'artboards' | 'items' | 'notes' | 'suggestions', number>>;

interface Page {
  readonly editable: boolean;
  getState(): { claudes: Steps; offer: Offer | null; note: string | null };
  set(patch: {
    spoken?: string;
    note?: string | null;
    offer?: Offer | null;
    claudes?: Steps;
  }): void;
  /** Take a step that is made in this page, with what always goes along with one. */
  takeStep(take: () => boolean): boolean;
  /** Whether this code, by artboard, can be drawn. A board has none. */
  draws?(code: Map<string, string>): Promise<boolean>;
}

type Way = 'undo' | 'redo';

const NAMES = { artboards: 'artboard', items: 'item', notes: 'note', suggestions: 'suggestion' };

/** "2 artboards and 1 note", or nothing. */
function things(counts: Counts): string {
  const all = Object.entries(NAMES).flatMap(([key, name]) => {
    const n = counts[key as keyof Counts] ?? 0;
    return n > 0 ? [`${n} ${name}${n === 1 ? '' : 's'}`] : [];
  });
  return new Intl.ListFormat('en').format(all);
}

export class Claudes {
  private undoing: Undoing | null = null;
  private asked = 0;
  private turn: Promise<unknown> = Promise.resolve();
  /** How many steps are being taken or wait for their turn. */
  private busy = 0;

  /** `name` is the live document: `design:<path>` or `board:<path>`. */
  constructor(
    private readonly page: Page,
    private readonly name: string,
  ) {}

  /** Keep up with the document that is open now, whose steps `undoing` has. */
  follow(doc: Y.Doc, undoing: Undoing) {
    this.undoing = undoing;
    let soon: ReturnType<typeof setTimeout> | undefined;
    doc.on('afterTransaction', (t: Y.Transaction) => {
      // Claude's changes come from the engine, and so does what a step brings.
      if (t.local || t.changed.size === 0 || this.undoing !== undoing) return;
      this.asked++;
      if (this.page.getState().claudes) this.page.set({ claudes: null });
      clearTimeout(soon);
      soon = setTimeout(() => void this.ask(), 200);
    });
    void this.ask();
  }

  close() {
    this.undoing = null;
  }

  /** Ask which steps the engine has. Null when it does not say. */
  private async ask(): Promise<Answer | null> {
    const [mine, { undoing }] = [++this.asked, this];
    const url = `/api/design/claude?doc=${encodeURIComponent(this.name)}`;
    const answer = await fetch(url).catch(() => null);
    const steps = answer?.ok ? ((await answer.json().catch(() => null)) as Answer | null) : null;
    if (mine === this.asked && this.undoing === undoing) {
      this.page.set({ claudes: steps });
      // Claude went on in the meantime, which ends what can be made again.
      if (steps?.redo === false) undoing?.dropClaudes(true);
    }
    return steps;
  }

  /** The origin of `count` changes that the person accepts now. Those with the same `tag` are one step. */
  accepting(tag: string, count = 1): Accepted {
    const last = this.undoing?.undoStack.at(-1)?.accepted;
    const accepted = last?.tag === tag ? last : new Accepted(tag);
    accepted.count += count;
    accepted.at = Date.now();
    return accepted;
  }

  /** The person changed something, so no Redo is offered any more. */
  touched() {
    const { note, offer } = this.page.getState();
    // Its words can speak of the button, so they go with it.
    if (offer) this.page.set({ offer: null, ...(offer.note === note ? { note: null } : {}) });
  }

  /** Steps are taken one after the other, and at once when none is on its way. */
  private inTurn(work: () => Promise<void>): Promise<void> {
    const next = this.busy > 0 ? this.turn.then(work) : work();
    this.busy++;
    const turn = next.catch(() => this.silent()).finally(() => this.busy--);
    this.turn = turn;
    return turn;
  }

  /**
   * Take a step that this page has. When somebody else changed the same since, or the code would not work
   * with what they did, it stays as it is and `note` is shown.
   */
  private async take(step: Step, way: Way, note: string): Promise<'done' | 'none' | 'not'> {
    const { undoing, page } = this;
    if (!undoing) return 'not';
    for (;;) {
      const code = undoing.mixes(step, way);
      if (code.size === 0) break;
      const draws = (await page.draws?.(code)) ?? true;
      if (this.undoing !== undoing || !page.editable || !undoing.has(step)) return 'not';
      if (!draws) return this.pass(step, note);
      const now = undoing.mixes(step, way);
      if (now.size === code.size && [...code].every(([id, text]) => now.get(id) === text)) break;
    }
    let came = 'none' as ReturnType<Undoing['take']>;
    page.takeStep(() => (came = undoing.take(step, way)) === 'done');
    if (came === 'theirs') return this.pass(step, note);
    if (came === 'done' && way === 'redo' && step.accepted) step.accepted.at = Date.now();
    return came === 'done' ? 'done' : 'none';
  }

  private pass(step: Step, note: string): 'not' {
    this.undoing!.pass(step);
    this.page.set({ note, offer: null });
    return 'not';
  }

  // The person's own undo and redo. What Claude did last is among what can be done again once it is taken
  // back.

  /** Once all that was asked for so far is taken back or done again. */
  settled = (): Promise<unknown> => this.turn;

  byHand = (way: Way) => this.inTurn(() => this.hand(way));

  /** Take back something done beside the document, or do it again, also when more was done since. */
  takeBeside = (step: Step, way: Way) =>
    this.inTurn(async () => {
      if (this.undoing?.stands(step, way)) await this.undoing.takeBeside(step, way);
    });

  private async hand(way: Way): Promise<void> {
    const next = this.undoing?.next(way);
    if (!next) return;
    if (next === CLAUDES) return this.post(true, () => this.hand('redo'));
    if (next.aside) return this.undoing!.takeBeside(next, way);
    const came = await this.take(
      next,
      way,
      `Not ${way === 'undo' ? 'undone' : 'done again'}: the AI or somebody else changed the same part since.`,
    );
    if (came === 'none') return this.hand(way);
    if (came !== 'done') return;
    // The log can be out of sight, so what happened to it is said.
    const log = [...next.changes.keys()].every((name) => name.startsWith('decisions/'));
    const said = way === 'undo' ? 'undone' : 'made again';
    this.page.set({
      spoken: way === 'undo' ? 'Undone.' : 'Done again.',
      note: log ? `The change to the decisions is ${said}.` : null,
      offer: null,
    });
  }

  // Claude's.

  /** What was accepted last and is still in. */
  private get last(): Step | undefined {
    return this.undoing?.nextOfClaudes('undo') as Step | undefined;
  }

  get canUndo(): boolean {
    return this.page.getState().claudes?.undo !== false || !!this.last;
  }

  get canRedo(): boolean {
    return this.page.getState().claudes?.redo !== false || !!this.undoing?.nextOfClaudes('redo');
  }

  /** Take back what Claude did last, whether the person accepted it or Claude made it at once. */
  undo = () => this.inTurn(() => this.takeBack());
  /** Make again what was taken back last, or say that there is nothing. */
  redo = () => this.inTurn(() => this.makeAgain());

  private async takeBack(): Promise<void> {
    const steps = await this.ask();
    if (!steps) return this.silent();
    const { last } = this;
    const { at, count } = last?.accepted ?? { at: 0, count: 0 };
    if (!last || (steps.ago !== null && at < Date.now() - steps.ago)) return this.post(false);
    const [n, are] = count === 1 ? ['change', 'is'] : [`${count} changes`, 'are'];
    const came = await this.take(
      last,
      'undo',
      `The ${n} you accepted last ${are} not taken back: the same part was changed since.`,
    );
    if (came === 'none') return this.takeBack();
    if (came === 'done') this.say(`The ${n} you accepted last ${are} open again.`);
  }

  private async makeAgain(): Promise<void> {
    const last = this.undoing?.nextOfClaudes('redo');
    if (!last || last === CLAUDES) return this.post(true);
    const note = 'Not accepted again: the same part was changed since.';
    const came = await this.take(last, 'redo', note);
    if (came === 'none') return this.makeAgain();
    if (came === 'done') this.page.set({ note: null, spoken: 'Accepted again.' });
  }

  private silent() {
    this.page.set({ note: 'Nothing changed: the canvas did not answer.' });
  }

  private say(note: string) {
    this.page.set({
      note,
      offer: { note, label: 'Redo', run: () => void this.redo() },
    });
  }

  private async post(again: boolean, instead?: () => Promise<void>) {
    const answer = await fetch('/api/design/claude', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ doc: this.name, again }),
    }).catch(() => null);
    if (!answer?.ok) return this.silent();
    const {
      done,
      spent,
      kept,
      went,
      came,
      back: same = [],
    } = (await answer.json()) as {
      done: boolean;
      spent: boolean;
      /** How many things stay, because the person changed the same in them since. */
      kept: number;
      went: Counts;
      came: Counts;
      /** What stays and is as it was, in sentences. */
      back?: string[];
    };
    if (done && again) {
      this.undoing?.dropClaudes();
      this.page.set({ note: null, spoken: 'The AI change is back.' });
    } else if (done) {
      this.undoing?.tookClaudes();
      const [gone, back] = [things(went), things(came)];
      const what = [gone && `${gone} went away.`, back && `${back} came back.`].filter(Boolean);
      what.push(...same);
      if (kept > 0) what.push('What you changed since stays.');
      this.say(['The AI’s last change is undone.', ...what].join(' '));
    } else if (kept > 0) {
      const way = again ? 'not made again' : 'not undone';
      this.page.set({
        note: `The AI’s last change is ${way}: you changed the same part since.`,
        claudes: null,
      });
      void this.ask();
    } else {
      // Claude went on in the meantime, which ends what can be made again.
      if (again) {
        this.undoing?.dropClaudes(true);
        this.page.set({ claudes: null });
        if (instead) return instead();
      }
      const { claudes } = this.page.getState();
      this.page.set({
        claudes: again ? null : { undo: spent, redo: claudes?.redo ?? true },
        note: again
          ? 'There is no undone change of the AI’s to bring back.'
          : spent
            ? 'Nothing is left of the AI’s last change to undo. Undo once more for the one before.'
            : 'The AI has changed nothing here since the canvas was opened. Version history has what is older.',
      });
    }
  }
}

export const claudesCommands = (page: Page, claude: Claudes): Command[] => [
  {
    id: 'claude.undo',
    title: AI_COMMANDS.undo,
    group: 'Edit',
    keys: 'Alt-Z',
    keywords: ['take back', 'revert', 'Claude'],
    enabled: page.editable && claude.canUndo,
    run: () => void claude.undo(),
  },
  {
    id: 'claude.redo',
    title: AI_COMMANDS.redo,
    group: 'Edit',
    keys: '',
    keywords: ['again', 'bring back', 'Claude'],
    enabled: page.editable && claude.canRedo,
    run: () => void claude.redo(),
  },
];
