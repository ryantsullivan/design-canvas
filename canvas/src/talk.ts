// The comments on a canvas: which thread is open, the one being written, and what the person does to
// them. It knows nothing of designs: a canvas tells it where things are, so boards can use it too.
import type * as Y from 'yjs';
import { typesIn } from './commands';
import { sameBox, type Box, type Point } from './geometry';
import type { Asked } from './studio';
import {
  answer,
  begin,
  goesToClaude,
  readThreads,
  removeThread,
  reword,
  setStatus,
  takeBack,
  type Anchor,
  type Comment,
  type Thread,
  plainWords,
} from './threads';
import { Kept as Store } from './kept';

/** Where what a thread is about is now, on the canvas. */
export interface Found {
  /** Where its pin goes, or null when it has no place. */
  at: Point | null;
  /** Whether the pin sits at the corner of something, and not on a point someone chose. */
  corner?: boolean;
  /** Whether it is about all of an artboard. */
  whole?: boolean;
  /** The artboard that it is on, and the others, which its pin keeps off. */
  ground?: { own: Box; others: Box[] };
  /** What it is on. */
  boxes: Box[];
  /** Whether what it was on is gone. */
  gone: boolean;
  /** What it is on, in words: "Heading 1, Launch poster". */
  name: string;
}

/** The canvas the comments are on. */
export interface Ground {
  readonly doc: Y.Doc;
  /** What tells it from every other canvas and copy, which what is not sent yet is kept under. */
  readonly known: string;
  /** Whether changes can be made now; when not, it says so to the person. */
  guard(what?: 'talk'): boolean;
  /** Whether it is a copy, where Claude is not and threads stay open. */
  readonly copy?: boolean;
  /** Ask what the person is called, when it is a page that cannot know, and then go on. */
  introduce?(then: () => void): void;
  /** `turn` is the version of the canvas that `anchor` was made in, for a thread not yet begun. */
  find(anchor: Anchor, turn?: number): Found;
  /** The anchor as it can be stored, with ids that last. Null when that cannot be done now. */
  settle(anchor: Anchor, turn: number): Promise<Anchor | null>;
  /** The anchor with the ids that its elements have now, and a mark of the code that has them. */
  leave(anchor: Anchor, turn: number): { anchor: Anchor; mark?: string | undefined };
  /** The version of what an anchor is on now, for `find` and `settle` later on. */
  versionOf(anchor: Anchor): number;
  /** The anchor again, with only the ids that are surely of the same elements still. */
  comeBack(anchor: Anchor, mark?: string): Anchor;
  /** What the person is called. */
  me(): Promise<string>;
  /** Where what waits on Claude in a thread stands. */
  standing(thread: string): Promise<Asked>;
  /** Bring a place into view. */
  bring(found: Found): void;
  /** Tell the person, for screen readers. */
  say(spoken: string): void;
  focusCanvas(): void;
}

/** A thread that is being written. */
export interface Draft {
  anchor: Anchor;
  turn: number;
  /** Tells one draft from the next. */
  n: number;
  /** The words that are on their way. */
  sending?: string;
}

/** One that was closed before it was sent. */
export interface Kept extends Draft {
  words: string;
  /** Whether it was for Claude. */
  toClaude: boolean;
}

export interface TalkState {
  threads: Thread[];
  /** Whether the next press on the canvas is where a comment goes. */
  aiming: boolean;
  draft: Draft | null;
  /** The new comments that are not sent, each where it was begun. */
  kept: Kept[];
  /** The thread that is open. */
  open: string | null;
  /** Whether the list of all threads shows. */
  listed: boolean;
  /** The threads Claude answered in that the person has not opened since. */
  unread: string[];
  /** Whether what the person writes next goes to Claude. */
  toClaude: boolean;
  /** The thread that asks whether it is really to be deleted. */
  removing: string | null;
  me: string;
  /** Whether that was asked, so that nobody's own comments look like a stranger's until then. */
  met: boolean;
  /** Counts the times that the words in a field were put there, or taken out, by something else. */
  again: number;
  /** Where words went back to that could not be sent. */
  back: string | null;
  /** Where the card of the open comment lies, on the screen. */
  card: Box | null;
}

const KEPT = 'design-canvas.to-claude';
const kept = (): boolean => {
  try {
    return localStorage.getItem(KEPT) === 'true';
  } catch {
    return false;
  }
};

/** What is typed, by where, which tells of every change. */
class Typed extends Map<string, string> {
  changed: (() => void) | undefined;
  override set(key: string, words: string) {
    super.set(key, words);
    this.changed?.();
    return this;
  }
  override delete(key: string) {
    const had = super.delete(key);
    this.changed?.();
    return had;
  }
}

export class Talk {
  private state: TalkState = {
    threads: [],
    aiming: false,
    draft: null,
    kept: [],
    open: null,
    listed: false,
    unread: [],
    toClaude: kept(),
    removing: null,
    me: '',
    met: false,
    again: 0,
    back: null,
    card: null,
  };
  private listeners = new Set<() => void>();
  /** What the person chose last for `toClaude`, which a question for Claude does not change. */
  private usual = kept();
  private drafts = 0;
  /** Whether the threads were read once, so later answers are news. */
  private opened = false;
  /** What is typed and not sent yet, by thread; `draft` for a new one and `edit` for a rewording. */
  readonly typed = new Typed();
  private readonly store: Store;
  /** Whether what was kept has been read. */
  private read = false;

  constructor(private readonly ground: Ground) {
    this.store = new Store(ground.known);
    if (!this.copy) return;
    this.state.toClaude = this.usual = false;
    this.state.met = true;
  }

  get copy(): boolean {
    return !!this.ground.copy;
  }
  /** When Claude was last at work here, in milliseconds: Infinity while it is. */
  private worked = 0;
  works(now: boolean) {
    if (now) this.worked = Infinity;
    else if (this.worked === Infinity) this.worked = Date.now();
  }
  /** Whether Claude did nothing here since something was said, as far as this page has seen. */
  unheard = (c: Comment) => Date.parse(c.createdAt) > this.worked;

  /** Where what waits on Claude in a thread stands. */
  standing = (id: string): Promise<Asked> => this.ground.standing(id);

  /** Call the person this from now on. */
  call(me: string) {
    this.set({ me });
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): TalkState => this.state;
  /** Says where the card of the open comment lies, or that it is gone. */
  lay = (card: Box | null) => {
    if (!sameBox(card, this.state.card)) this.set({ card });
  };
  private set(patch: Partial<TalkState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
    if (patch.kept || 'draft' in patch) this.keep();
  }

  /** Keep what is not sent for when this page is opened again. */
  /** Whether the browser keeps what is not sent, for when the page comes back. */
  private safe = false;
  private keep = () => {
    // Not over what is still to be read.
    if (!this.read) return;
    const { draft, kept, toClaude } = this.state;
    const words = this.typed.get('draft') ?? '';
    const begun = draft && draft.sending === undefined && words.trim();
    const all = begun ? [...kept, { ...draft, words, toClaude }] : kept;
    const replies = [...this.typed].filter(
      ([key, said]) => key !== 'draft' && key !== 'edit' && said.trim(),
    );
    const written = this.store.write({
      comments: all.map((k) => ({
        ...this.ground.leave(k.anchor, k.turn),
        words: k.words,
        toClaude: k.toClaude,
      })),
      replies: Object.fromEntries(replies),
    });
    // One on its way is written down again only if it did not arrive.
    this.safe = written && !(words.trim() && !begun);
  };
  /** What was not sent when this page was left, or a tab that is closed by now. */
  private restore() {
    this.typed.changed = this.keep;
    // The ids of elements change with the code, so they are written once more as they are at the end.
    addEventListener('pagehide', this.keep);
    void this.store
      .open(({ comments, replies }) => {
        for (const [id, words] of Object.entries(replies))
          if (!this.typed.has(id)) this.typed.set(id, words);
        const back = comments.map(({ anchor, mark, words, toClaude }) => ({
          anchor: this.ground.comeBack(anchor, mark),
          words,
          toClaude,
          turn: this.ground.versionOf(anchor),
          n: ++this.drafts,
        }));
        this.read = true;
        this.set({ kept: [...back, ...this.state.kept] });
      })
      .then(() => {
        this.read = true;
        this.keep();
      });
  }

  thread = (id: string | null): Thread | undefined => this.state.threads.find((t) => t.id === id);

  /** Take in the threads as they are now. */
  refresh() {
    if (!this.opened && !this.state.met) {
      void this.know();
      // What is said shows without a name for its author sooner than not at all.
      setTimeout(() => this.set({ met: true }), 2000);
    }
    const before = new Set(
      this.state.threads.flatMap((t) => t.comments.map((c) => `${t.id}/${c.id}`)),
    );
    const threads = readThreads(this.ground.doc);
    const news = threads.filter((t) => {
      const last = t.comments.at(-1)!;
      return this.opened && last.author.kind === 'claude' && !before.has(`${t.id}/${last.id}`);
    });
    if (!this.opened) this.restore();
    this.opened = true;
    const here = new Set(threads.map((t) => t.id));
    const { open, unread } = this.state;
    this.set({
      threads,
      open: open && here.has(open) ? open : null,
      unread: [...new Set([...unread, ...news.map((t) => t.id)])].filter(
        (id) => here.has(id) && id !== open,
      ),
    });
    const last = news.at(-1);
    if (last)
      this.ground.say(
        `The AI answered on ${this.ground.find(last.anchor).name}: ${plainWords(last.comments.at(-1)!.body)}`,
      );
  }

  // Which card shows.

  /** Let the next press on the canvas say where a comment goes, or stop that. */
  aim = (on = !this.state.aiming) => {
    if (on && this.strange(() => this.aim(true))) return;
    this.set({ aiming: on });
    if (on) this.ground.focusCanvas();
    this.ground.say(
      on
        ? 'Press where the comment goes, or press Enter to comment on what is picked. Escape stops.'
        : 'No comment.',
    );
  };

  /** Whether the person has to say who they are first. `then` runs once they did. */
  private strange(then: () => void): boolean {
    if (this.state.me || !this.ground.introduce) return false;
    this.ground.introduce(then);
    return true;
  }

  /** The anchor of a comment that is not sent, on the same elements. */
  notSentOn(anchor: Anchor): Anchor | undefined {
    if (!anchor.elements) return undefined;
    const about = (a: Anchor) => JSON.stringify([a.artboard, a.elements]);
    return this.state.kept.find((k) => about(k.anchor) === about(anchor))?.anchor;
  }

  /** Write a new thread, or a question for Claude. What was typed for this place and not sent is there. */
  write(anchor: Anchor, turn: number, ask = false) {
    if (!this.ground.guard('talk')) return;
    if (this.strange(() => this.write(anchor, turn, ask))) return;
    // What is typed in a card that is still open comes along.
    const along = !!this.typed.get('draft')?.trim();
    const place = JSON.stringify(anchor);
    // One whose place is gone has no pin to go back to.
    const { kept } = this.state;
    const here =
      kept.find((k) => JSON.stringify(k.anchor) === place) ??
      kept.find((k) => !this.ground.find(k.anchor, k.turn).at);
    this.begin(
      anchor,
      turn,
      ask || (!along && here?.toClaude) || this.usual,
      along ? undefined : here,
    );
  }

  /** Open a card for a new comment, with the words of one that was closed. */
  private begin(anchor: Anchor, turn: number, toClaude: boolean, from?: Kept) {
    void this.know();
    this.typed.delete('edit');
    if (from) this.typed.set('draft', from.words);
    this.set({
      aiming: false,
      open: null,
      draft: { anchor, turn, n: ++this.drafts },
      kept: this.state.kept.filter((k) => k !== from),
      back: null,
      toClaude,
    });
  }

  /** Go on with a new comment that was closed before it was sent. */
  resume = (n: number) => {
    const kept = this.state.kept.find((k) => k.n === n);
    if (!kept || !this.ground.guard('talk')) return;
    this.setAside();
    this.begin(kept.anchor, kept.turn, kept.toClaude, kept);
  };

  /** Keep a new comment that is not sent where it was begun. */
  private setAside(): boolean {
    const { draft, kept, toClaude } = this.state;
    const words = this.typed.get('draft') ?? '';
    this.typed.delete('draft');
    if (!draft || draft.sending !== undefined || !words.trim()) return false;
    this.set({ kept: [...kept, { ...draft, words, toClaude }] });
    return true;
  }

  show = (id: string) => {
    const thread = this.thread(id);
    if (!thread) return;
    void this.know();
    if (this.state.open !== id) this.typed.delete('edit');
    this.setAside();
    this.set({
      back: null,
      open: id,
      draft: null,
      aiming: false,
      removing: null,
      toClaude: this.usual,
      unread: this.state.unread.filter((x) => x !== id),
    });
  };

  /** Open a thread to answer in it. */
  answer = (id: string) => {
    this.show(id);
    this.set({ again: this.state.again + 1, back: id });
  };

  /** Ask whether a thread is to be deleted, or one comment in it, or stop asking. There is no way back from that. */
  doubt = (id: string | null, comment?: string) => {
    if (id && this.state.open !== id) this.show(id);
    this.set({ removing: id && comment ? `${id}/${comment}` : id });
  };

  /** Open a thread and go to where it is. */
  goTo = (id: string) => {
    this.show(id);
    this.reveal(id);
  };

  /** Bring where a thread is into view. */
  reveal(id: string) {
    const thread = this.thread(id);
    if (thread) this.ground.bring(this.ground.find(thread.anchor));
  }

  /** Close the card. An answer that is not sent yet is there when its thread is opened again. */
  close = () => {
    this.typed.delete('draft');
    this.typed.delete('edit');
    this.set({ open: null, draft: null, removing: null });
  };

  /** Close the card and go back to the canvas. */
  dismiss = () => {
    this.close();
    this.ground.focusCanvas();
  };

  /** A key for the canvas was pressed on a pin whose card is closed. Says whether it is still to be passed
   * on: Escape is for another card that is open. */
  leavePin(key: string): boolean {
    const { open, draft } = this.state;
    if (key === 'Escape' && (open || draft)) {
      this.escape();
      return false;
    }
    this.ground.focusCanvas();
    return true;
  }

  /** Escape: the card goes, and what was typed is kept at its pin, or in its thread. */
  escape() {
    const { open } = this.state;
    const answers = !!open && !!this.typed.get(open)?.trim();
    const kept = this.setAside();
    this.dismiss();
    if (kept) this.ground.say('Your comment is not sent. Its pin has it.');
    else if (answers) this.ground.say('Your reply is not sent. It is kept in its thread.');
  }

  /** Whether something typed here would be lost with this page. */
  get loses(): boolean {
    return !!this.typed.get('edit')?.trim() || (!this.safe && this.unsent);
  }

  /** Whether something typed here is not sent. */
  get unsent(): boolean {
    if (this.state.kept.length > 0) return true;
    const left = [...this.typed].filter(([, words]) => words.trim());
    return left.some(([key]) => key === 'draft' || key === 'edit' || !!this.thread(key));
  }

  /** The person went on to something else: the card goes, unless it holds words that are not sent. */
  leave() {
    const { open, draft } = this.state;
    const holds = (key: string | null) => !!key && !!this.typed.get(key)?.trim();
    if ((open || draft) && !holds(open ?? 'draft') && !holds('edit')) this.close();
  }

  list = (on = !this.state.listed) => this.set({ listed: on });

  setToClaude = (toClaude: boolean) => {
    this.usual = toClaude;
    this.set({ toClaude });
    try {
      localStorage.setItem(KEPT, String(toClaude));
    } catch {
      // It still holds until the page closes.
    }
  };

  // What the person says.

  private asking: Promise<string> | null = null;
  /** What the person is called. */
  async know(): Promise<string> {
    if (!this.state.me) {
      this.asking ??= this.ground.me().catch(() => '');
      const me = await this.asking;
      this.asking = null;
      if (me || !this.state.met) this.set({ me: me || this.state.me, met: true });
    }
    return this.state.me || 'Someone';
  }
  private words = async (body: string, toClaude: boolean) => ({
    author: { kind: 'person' as const, name: await this.know() },
    body,
    toClaude,
  });

  /** Put words that could not be sent back into their field. */
  private back(key: string, body: string) {
    this.typed.set(key, body);
    this.set({ again: this.state.again + 1, back: key });
  }

  /** Drop an answer that is not sent yet. */
  forget = (key: string) => {
    this.typed.delete(key);
    this.set({ again: this.state.again + 1, back: null });
  };

  post = async (body: string) => {
    const { draft, toClaude } = this.state;
    if (!draft || draft.sending) return;
    this.typed.delete('draft');
    if (!this.ground.guard('talk')) return this.back('draft', body);
    this.set({ draft: { ...draft, sending: body } });
    const words = await this.words(body, toClaude);
    const anchor = await this.ground.settle(draft.anchor, draft.turn);
    // It goes out also when its card was closed meanwhile, but nothing opens over what came after.
    const still = this.state.draft?.n === draft.n;
    if (!anchor || !this.ground.guard('talk')) {
      // Another one may be begun by now, and then the words go before what is typed in it.
      const typed = still ? '' : this.typed.get('draft')?.trim();
      if (this.state.draft && !still) this.set({ open: null });
      // It goes to Claude again when it did before, also when another thread was opened meanwhile.
      else this.set({ open: null, draft, toClaude });
      return this.back('draft', typed ? `${body}\n\n${typed}` : body);
    }
    const id = begin(this.ground.doc, anchor, words);
    if (still) {
      // A second thought can be typed at once, unless the person types somewhere else by now.
      const at = document.activeElement;
      const here = !typesIn(at) || !!at?.closest('.dz-thread');
      const { again } = this.state;
      this.set({ draft: null, open: id, again: again + 1, back: here ? id : null });
    }
    this.ground.say(toClaude ? 'Waiting for the AI.' : 'Comment added.');
  };

  /** Begin a thread for Claude from somewhere else on the page. Says whether it could be done. */
  ask = async (anchor: Anchor, body: string): Promise<boolean> => {
    const words = await this.words(body, true);
    if (!this.ground.guard('talk')) return false;
    begin(this.ground.doc, anchor, words);
    this.ground.say('Waiting for the AI.');
    return true;
  };

  /** Ask Claude for something, unless that waits already, and show where it stands: the card says when Claude
   * does not listen. Whether it could be done. */
  askInSight = async (anchor: Anchor, body: string): Promise<boolean> => {
    if (!this.waiting(anchor, body)) {
      if (!(await this.ask(anchor, body))) return false;
      this.refresh();
    }
    const thread = this.waiting(anchor, body);
    if (thread) this.show(thread.id);
    return true;
  };

  /** The thread in which Claude was asked exactly this there and has not answered yet. */
  waiting = (anchor: Anchor, body: string): Thread | undefined => {
    const about = (a: Anchor) => JSON.stringify([a.artboard, a.elements]);
    return this.state.threads.find((t) => {
      const last = t.comments.at(-1);
      const open = t.status === 'open' && last?.author.kind !== 'claude';
      return open && last?.body === body && about(t.anchor) === about(anchor);
    });
  };
  waits = (anchor: Anchor, body: string): boolean => !!this.waiting(anchor, body);

  reply = async (id: string, body: string) => {
    this.typed.delete(id);
    const words = await this.words(body, this.state.toClaude);
    const thread = this.thread(id);
    if (!thread) return;
    if (!this.ground.guard('talk')) return this.back(id, body);
    answer(this.ground.doc, thread, words);
    this.ground.say(
      words.toClaude || goesToClaude(thread) ? 'Waiting for the AI.' : 'Reply added.',
    );
  };

  resolve = (id: string, status: 'open' | 'resolved') => {
    if (!this.ground.guard('talk')) return;
    setStatus(this.ground.doc, id, status);
    if (status === 'resolved') {
      if (this.state.open === id) this.close();
      this.ground.focusCanvas();
    }
    this.ground.say(status === 'resolved' ? 'Resolved.' : 'Open again.');
  };

  /** Whether it could be done. */
  reword = (thread: string, comment: string, body: string): boolean => {
    if (!this.ground.guard('talk')) {
      this.back('edit', body);
      return false;
    }
    this.typed.delete('edit');
    reword(this.ground.doc, thread, comment, body);
    return true;
  };

  takeBack = (thread: string, comment: Comment) => {
    if (!this.ground.guard('talk')) return;
    takeBack(this.ground.doc, thread, comment.id);
    this.set({ removing: null });
    this.ground.say('Comment deleted.');
  };

  remove = (id: string) => {
    if (!this.ground.guard('talk')) return;
    removeThread(this.ground.doc, id);
    this.ground.focusCanvas();
    this.ground.say('Thread deleted.');
  };
}
