// The canvas away from its project: a copy answers what the studio would, and what a reviewer says is
// kept in this browser until it goes back as a file.
import type * as Yjs from 'yjs';
import * as Y from 'yjs';
import { Editor } from '../src/editor';
import type { Link } from '../src/link';
import type { Studio } from '../src/studio';
import { readThreads, type Comment, type Thread } from '../src/threads';
import { librariesOf, type ReviewCopy } from './data';

/** What goes back to the project, as `crates/design-canvas/src/bring.rs` reads it. */
export interface Comments {
  format: 'design-canvas-comments';
  version: 1;
  /** The export the comments were made on. */
  copy: string;
  title: string;
  /** The code of the artboards they are on, by id, as the copy showed it. */
  sources: Record<string, string>;
  threads: (Pick<Thread, 'id' | 'anchor'> & { comments: Omit<Comment, 'toClaude'>[] })[];
}

/** The origin of what another tab wrote. */
const STORE = 'store';

/** The parts of a document that a reviewer writes. */
type Said = Record<'threads' | 'comments', Record<string, unknown>>;

const said = (doc: Yjs.Doc): Said => ({
  threads: doc.getMap('threads').toJSON(),
  comments: doc.getMap('comments').toJSON(),
});

const nothing = (): Said => ({ threads: {}, comments: {} });

/** This browser's store for one copy. It can be full, or closed to files opened from a disk. */
class Store {
  constructor(private readonly copy: string) {}
  read<T>(name: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(this.key(name)) ?? 'null') as T | null;
    } catch {
      return null;
    }
  }
  /** Whether it is stored. The person is asked before the page closes with something that is not. */
  write(name: string, value: unknown): boolean {
    try {
      localStorage.setItem(this.key(name), JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  /** Whether another tab changed something of this copy, or all of the store. */
  isMine(key: string | null) {
    return key === null || ['said', 'name', 'saved'].some((name) => key === this.key(name));
  }
  private key(name: string) {
    // A name is the person's, on every copy.
    return name === 'name'
      ? 'design-canvas.review.name'
      : `design-canvas.review.${this.copy}.${name}`;
  }
}

function documentOf(copy: ReviewCopy, before: Said | null): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => {
    const canvas = doc.getMap('canvas');
    const { title, kit, artboards, flows, drawn } = copy;
    const about = { version: 1, title, kit: kit.id, artboards: artboards.map((a) => a.id) };
    for (const [key, value] of Object.entries(about)) canvas.set(key, JSON.stringify(value));
    for (const a of artboards) {
      doc.getMap('artboards').set(a.id, JSON.stringify(a));
      doc.getMap('sources').set(a.id, new Y.Text(drawn[a.id]?.source ?? ''));
      for (const [name, value] of Object.entries(drawn[a.id]?.chosen ?? {}))
        doc.getMap('tweaks').set(`${a.id}/${name}`, JSON.stringify(value));
    }
    for (const f of flows) doc.getMap('flows').set(f.id, JSON.stringify(f));
    for (const name of ['threads', 'comments'] as const)
      for (const [key, value] of Object.entries(before?.[name] ?? {}))
        doc.getMap(name).set(key, value);
  });
  return doc;
}

const no = () => Promise.reject(new Error('A copy cannot be changed.'));

function studioOf(copy: ReviewCopy, me: () => string): Studio {
  const { kit, drawn, files } = copy;
  const libraries = librariesOf(copy);
  const about = { name: kit.id, look: '', tokens: { light: {}, dark: {}, base: {} } };
  return {
    kit: () =>
      Promise.resolve({
        ...kit,
        ...about,
        components: {},
        states: { screen: [], optional: [] },
      }),
    look: () => Promise.resolve(''),
    asset: (src) => {
      const file = Object.hasOwn(files, src) ? files[src] : undefined;
      if (!file) return Promise.resolve(null);
      const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
      return Promise.resolve(new Blob([bytes], { type: file.type }));
    },
    compile: (artboard) => Promise.resolve({ ...drawn[artboard]!, libraries, errors: [] }),
    me: () => Promise.resolve(me()),
    explorations: () => Promise.resolve({ saved: [], of: null }),
    // What does not follow the kit is for the people of the project.
    check: () => Promise.resolve({ findings: [], unmeasured: [] }),
    about: no,
    changeTokens: no,
    specimen: no,
    lastWords: () => {},
    edit: no,
    replace: no,
    merge: no,
    settle: no,
    exploration: no,
    saveExploration: no,
    makeWay: no,
    history: no,
    version: no,
    at: () => ({ kit: no, asset: no, compile: no }),
    makeWayFrom: no,
    export: no,
    film: no,
    claimFilm: no,
    filming: no,
    filmed: no,
    stopFilming: no,
    exported: () => '',
    bringBack: no,
    addAsset: no,
    addReference: no,
  };
}

export interface AwayState {
  /** What the reviewer is called; empty until they say. */
  name: string;
  /** How many comments are there, and whether all of them are in a file already. */
  count: number;
  saved: boolean;
}

export class Away {
  readonly editor: Editor;
  private readonly store: Store;
  private readonly doc: Y.Doc;
  /** What the store had when this page last read or wrote it. */
  private stored: Said;
  private state: AwayState;
  private listeners = new Set<() => void>();

  constructor(readonly copy: ReviewCopy) {
    this.store = new Store(copy.id);
    const comments = copy.access === 'comment';
    const before = comments ? this.store.read<Said>('said') : null;
    this.stored = before ?? nothing();
    this.doc = documentOf(copy, before);
    this.state = {
      name: this.store.read<string>('name') ?? '',
      count: this.doc.getMap('comments').size,
      saved: this.store.read<boolean>('saved') ?? true,
    };
    const { doc } = this;
    const link: Link = { doc, share() {}, close() {} };
    this.editor = new Editor(copy.title, {
      id: copy.id,
      studio: studioOf(copy, () => this.state.name),
      page: copy.frame,
      samples: Object.fromEntries(
        Object.entries(copy.drawn).flatMap(([id, { sample }]) => (sample ? [[id, sample]] : [])),
      ),
      connect: (_, on) => {
        // Once the editor has the link.
        queueMicrotask(() => {
          on.state('connected');
          on.opened(doc, null);
        });
        return link;
      },
    });
    if (copy.theme === 'dark') this.editor.toggleDark();
    if (!comments) return;
    doc.on('update', (_: Uint8Array, from: unknown) => {
      if (from === STORE) return;
      this.put();
      this.keep(false);
    });
    // The name may have changed on another copy since.
    if (this.state.name) this.call(this.state.name);
    // Another tab with the same copy writes to the same store, so each keeps up with the other.
    addEventListener('storage', (e) => this.store.isMine(e.key) && this.catchUp());
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): AwayState => this.state;

  private keep(saved: boolean) {
    const count = this.doc.getMap('comments').size;
    this.store.write('saved', saved || count === 0);
    this.set({ count, saved: saved || count === 0 });
  }
  private set(patch: Partial<AwayState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Whether anything is said in a thread. */
  private said(thread: string): boolean {
    return [...this.doc.getMap('comments').keys()].some((key) => key.startsWith(`${thread}/`));
  }

  /** Store what is on the page. */
  private put() {
    const now = said(this.doc);
    if (this.store.write('said', now)) this.stored = now;
  }

  /** Take in what another tab stored. */
  private catchUp() {
    // A store that was emptied takes nothing away from here.
    const stored = this.store.read<Said>('said');
    const there = stored ?? nothing();
    const before = stored ? this.stored : nothing();
    // Whether something that was said here did not get into the store, so only this page has it.
    let only = false;
    this.doc.transact(() => {
      for (const name of ['comments', 'threads'] as const) {
        const here = this.doc.getMap(name);
        for (const key of new Set([...here.keys(), ...Object.keys(there[name])])) {
          const now = there[name][key];
          if (here.get(key) === now) continue;
          if (here.get(key) !== before[name][key]) only = true;
          else if (now !== undefined) here.set(key, now);
          // A thread stays for what was said in it only here.
          else if (name === 'comments' || !this.said(key)) here.delete(key);
          else only = true;
        }
      }
    }, STORE);
    this.stored = there;
    if (only) {
      // There may be room by now, but no file has it yet, whatever another tab saved.
      this.put();
      this.store.write('saved', false);
    }
    const name = this.store.read<string>('name') ?? this.state.name;
    this.set({
      name,
      count: this.doc.getMap('comments').size,
      saved: !only && (this.store.read<boolean>('saved') ?? true),
    });
    this.editor.talk.call(name);
  }

  /** Call the reviewer this, also on what they said before. */
  call = (name: string) => {
    const comments = this.doc.getMap<string>('comments');
    const editedAt = new Date().toISOString();
    this.doc.transact(() => {
      for (const [key, text] of [...comments]) {
        const comment = JSON.parse(text) as Comment;
        if (comment.author.name === name) continue;
        const author = { ...comment.author, name };
        comments.set(key, JSON.stringify({ ...comment, author, editedAt }));
      }
    });
    this.store.write('name', name);
    this.set({ name });
    this.editor.talk.call(name);
  };

  /** Everything the reviewer said, to bring back to the project. */
  comments(): Comments {
    const { id, title, drawn } = this.copy;
    const threads = readThreads(this.doc).map(({ id, anchor, comments }) => ({
      id,
      anchor,
      comments: comments.map(({ id, author, body, createdAt, editedAt }) => ({
        id,
        author,
        body,
        createdAt,
        editedAt,
      })),
    }));
    const on = new Set(
      threads.flatMap((t) => (t.anchor.elements?.length ? [t.anchor.artboard!] : [])),
    );
    const sources = Object.fromEntries([...on].map((id) => [id, drawn[id]?.source ?? '']));
    return { format: 'design-canvas-comments', version: 1, copy: id, title, sources, threads };
  }

  /** Save them as a file. Gives its name. */
  save = (): string => {
    const text = JSON.stringify(this.comments(), null, 2);
    const who = this.state.name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '');
    const link = document.createElement('a');
    link.download = `${this.copy.name}-comments${who && `-${who}`}.json`;
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    this.keep(true);
    return link.download;
  };
}
