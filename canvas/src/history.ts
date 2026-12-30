// The versions of the design in git: which there are, what was in each, and bringing an artboard back
// from one. That is a suggestion, so nothing on the canvas changes until the person accepts it.
import { wholeOf, type Suggestion } from './design';
import type { Editor } from './editor';
import { looks, placed } from './explorations';
import type { Source } from './SideBySide';
import type { Direction, KitInfo, Version, Versions, Way } from './studio';
import { ago } from './threads';

/** The design as it is on the canvas, in place of a version's id. */
export const NOW = 'now';

export interface HistoryState {
  /** Null until it is known. */
  list: Versions | null;
  /** Whether the studio did not answer. */
  failed: boolean;
  /** How often there was an answer, or none could be had. */
  answers: number;
  /** The two that are compared, each a version's id or `NOW`. */
  compared: [string, string] | null;
  /** Whether an artboard is being brought back. */
  busy: boolean;
}

/** How many versions are listed at first, and how many more each time. */
const SOME = 50;
const MOST = 1000;

/** What a version is called where there is one line for it. */
export const titleOf = (v: Version, now = Date.now()): string =>
  [v.subject || 'No message', ago(v.date, now)].filter(Boolean).join(', ');

export class History {
  private state: HistoryState = {
    list: null,
    failed: false,
    answers: 0,
    compared: null,
    busy: false,
  };
  private listeners = new Set<() => void>();
  private limit = SOME;
  private asked = 0;
  // A commit never changes, so what was read of one stays.
  private versions = new Map<string, Promise<Direction>>();
  private kits = new Map<string, Promise<KitInfo>>();
  private sources = new Map<string, Source>();
  /** Those that were compared while the list was read again, which may have left it. */
  private gone = new Map<string, Version>();

  constructor(private readonly editor: Editor) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): HistoryState => this.state;
  private set(patch: Partial<HistoryState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Read which versions there are. When the studio does not answer, what was known stays. */
  refresh = async () => {
    const turn = ++this.asked;
    try {
      const list = await this.editor.studio.history(this.limit);
      if (turn !== this.asked) return;
      for (const id of this.state.compared ?? []) {
        const known = this.find(id);
        if (known) this.gone.set(id, known);
      }
      this.set({ list, failed: false, answers: this.state.answers + 1 });
    } catch {
      if (turn === this.asked) this.set({ failed: true, answers: this.state.answers + 1 });
    }
  };
  get canShowOlder(): boolean {
    return !!this.state.list?.more && this.limit < MOST;
  }
  older = () => {
    this.limit = Math.min(MOST, this.limit * 2);
    return this.refresh();
  };

  compare = (compared: [string, string] | null) => {
    // A kit is drawn as it is now, so it is read again for each comparison.
    if (!this.state.compared) this.kits.clear();
    this.set({ compared });
  };

  find = (id: string): Version | undefined =>
    this.state.list?.versions.find((v) => v.id === id) ?? this.gone.get(id);

  /** The design as it was in a version. */
  version = (id: string): Promise<Direction> =>
    kept(this.versions, id, () => this.editor.studio.version(id));

  /** A version as something to show. */
  sourceOf(id: string): Source {
    const known = this.sources.get(id);
    if (known) return known;
    const studio = this.editor.studio.at(id);
    const source: Source = {
      key: id,
      read: () => this.version(id),
      studio: {
        ...studio,
        // Most have the kit the design has now, and it is large.
        kit: async () => {
          const { kit } = await this.version(id);
          const now = this.editor.getState();
          if (now.kit && now.design.kit === kit) return now.kit;
          return kept(this.kits, kit, studio.kit);
        },
      },
    };
    this.sources.set(id, source);
    return source;
  }

  /** Suggest an artboard as it was in a version, and show that on the canvas. */
  restore = async (id: string, artboard: string) => {
    const { editor } = this;
    if (this.state.busy || !editor.guard()) return;
    this.set({ busy: true });
    try {
      const note = await this.suggest(id, artboard);
      editor.set({ note });
    } catch {
      editor.set({ note: 'Nothing changed: the canvas did not answer.' });
    } finally {
      this.set({ busy: false });
    }
  };

  /** Gives what the person should know, if anything. */
  private async suggest(id: string, artboard: string): Promise<string | null> {
    const { editor } = this;
    const { studio } = editor;
    const version = this.find(id);
    await editor.saved();
    const [then, name] = await Promise.all([this.version(id), editor.me()]);
    const whole = then.artboards.find((w) => w.board.id === artboard);
    if (!version || !whole) return 'Nothing changed: the artboard is not in that version.';
    const way = await studio.makeWayFrom(id, [artboard]);
    if (!way.ok) return `Nothing changed. ${way.message}`;
    const files = filesOf(way);
    // Someone else may change the artboard while the studio works; then it is asked again.
    for (let tries = 0; tries < 4; tries++) {
      const { doc } = editor;
      const now = wholeOf(doc, artboard);
      const source = now
        ? (await studio.replace(artboard, now.source, whole.source)).source
        : whole.source;
      if (editor.doc !== doc || !editor.guard()) return editor.getState().note;
      if (JSON.stringify(wholeOf(doc, artboard)) !== JSON.stringify(now)) continue;
      const { design } = editor.getState();
      const after = { board: placed(whole.board, design.artboards), source };
      const { kit, tweaks, flows } = design;
      const differing = [
        ...(kit === then.kit ? [] : ['the kit']),
        ...(looks(after, '', tweaks.get(artboard)) === looks(after, '', then.tweaks[artboard])
          ? []
          : ['the tweaks']),
        ...(looks(after, '', {}, flows) === looks(after, '', {}, then.flows) ? [] : ['the links']),
      ];
      const more = [differing.slice(0, -1).join(', '), ...differing.slice(-1)]
        .filter(Boolean)
        .join(' and ');
      if (now && looks(now, '') === looks(after, ''))
        return [
          more
            ? `${whole.board.name} has the code of that version already. A suggestion cannot bring back ${more}, which differed then.`
            : files
              ? `${whole.board.name} has the code of that version already.`
              : `${whole.board.name} is as it was in that version already.`,
          files,
        ]
          .filter(Boolean)
          .join(' ');
      const createdAt = new Date().toISOString();
      const suggestion: Omit<Suggestion, 'id'> = {
        author: { kind: 'person', name },
        createdAt,
        reason: `Bring back the version “${version.subject}” of ${dayOf(version.date)}.`,
        artboard,
        from: id,
        ...(now ? { before: now } : {}),
        after,
      };
      const key = `${artboard.slice(0, 40)}-${createdAt.replace(/\D/g, '')}`;
      // One of these at a time: choosing another version takes the place of the one before.
      const earlier = design.suggestions.filter(
        (s) => s.artboard === artboard && s.from && s.author.name === name,
      );
      editor.person(() => {
        const map = doc.getMap('suggestions');
        for (const s of earlier) map.delete(s.id);
        map.set(key, JSON.stringify(suggestion));
      });
      this.compare(null);
      const made = editor.review.find(key);
      if (made) editor.review.goTo(made);
      // What was pressed goes with this, and the keyboard goes to the suggestion.
      requestAnimationFrame(() => editor.focusCanvas());
      return files;
    }
    return `Nothing changed, because someone is working in ${whole.board.name}. Try again in a moment.`;
  }
}

/** What the person should know of the files that an artboard from a version shows, if anything. */
function filesOf({ files_changed: changed, files_missing: missing = [] }: Way & { ok: true }) {
  const said = [];
  if (changed.length > 0)
    said.push(`${changed.join(', ')} changed since then, and shows as it is now.`);
  if (missing.length > 0)
    said.push(
      `${missing.join(', ')} cannot show, because this copy of the project does not have it.`,
    );
  return said.join(' ') || null;
}

const dayOf = (date: string): string => {
  const at = new Date(date);
  if (Number.isNaN(at.getTime())) return 'an unknown day';
  return at.toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
};

/** What `map` has for `key`, or what `ask` gives. A failure is not kept. */
function kept<T>(map: Map<string, Promise<T>>, key: string, ask: () => Promise<T>): Promise<T> {
  const known = map.get(key);
  if (known) return known;
  const asked = ask();
  map.set(key, asked);
  asked.catch(() => map.get(key) === asked && map.delete(key));
  return asked;
}
