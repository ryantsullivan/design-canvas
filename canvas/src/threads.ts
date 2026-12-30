// Comment threads as they are in a live document, a design's or a board's: the thread's entry in
// `threads`, and each comment in `comments` under `<thread>/<comment>`. docs/FORMAT.md is the contract.
import type * as Y from 'yjs';
import type { Point } from './geometry';

/** Somebody as a file has them, where the kind can be any word. */
type Named = { kind: string; name: string };
export interface Author {
  kind: 'person' | 'claude';
  name: string;
}

/** One of the copies of an element that a loop draws: which, from 1, of how many, with the words in it, and in
 * the row that it is in when that has more. */
export interface OneOf {
  element: string;
  n: number;
  of: number;
  words?: string;
  row?: string;
}

/** What a thread is about. One that names nothing is about the design as a whole. */
export interface Anchor {
  artboard?: string;
  /** All of them when it is about several artboards. `artboard` is the first. */
  artboards?: string[];
  /** The ids of the elements it is on, or of a board's items. */
  elements?: string[];
  /** Which of them it is on, for those that a loop draws several times. */
  copies?: OneOf[];
  /** The words it was on when it was made. */
  quote?: string;
  /** Where it was put: on the artboard, or on the canvas when it names none. */
  at?: Point;
  /** Where in the first element the press was, from its corner, when that is large. */
  within?: Point;
  /** On a board, the area it is about. */
  area?: { x: number; y: number; width: number; height: number };
}

/** What to call someone. Claude is called AI, also in files from before it was. Where git has no name for a
 * person, or has "Claude" since Claude set it up, the name alone would not say who wrote it. */
const nameless = (name: string) =>
  /^(claude\b|someone$)/i.test(name.trim()) || name.trim() === 'AI';
/** Whether two names can be one person's. */
export const sameName = (a: string, b: string): boolean => a === b || (nameless(a) && nameless(b));
export const calledIn = ({ kind, name }: Named, me: string): string =>
  kind === 'claude' ? 'AI' : !nameless(name) ? name : nameless(me) ? 'You' : 'A person';

/** What the author of a suggestion is called: `You` for what the person asked for themselves. */
export const askedBy = (author: Named, me: string): string =>
  author.kind === 'person' && sameName(author.name, me) ? 'You' : calledIn(author, me);

export interface Comment {
  id: string;
  author: Author;
  body: string;
  createdAt: string;
  toClaude?: boolean;
  /** `copy` for one that a reviewer wrote in an exported copy. It is not addressed to Claude. */
  via?: string;
  /** When it was last worded differently. */
  editedAt?: string;
}

export interface Thread {
  id: string;
  anchor: Anchor;
  status: string;
  /** Oldest first, and never empty. */
  comments: Comment[];
}

const read = <T>(text: unknown): T | null => {
  try {
    return typeof text === 'string' ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
};

const millis = (c: Comment): number => Date.parse(c.createdAt) || 0;

/** Every thread that says something, in the order they were begun. */
export function readThreads(doc: Y.Doc): Thread[] {
  const said = new Map<string, Comment[]>();
  for (const [key, text] of doc.getMap('comments')) {
    const [thread, id] = key.split('/') as [string, string?];
    const comment = read<Comment>(text);
    if (!id || !comment?.author || typeof comment.body !== 'string') continue;
    said.set(thread, [...(said.get(thread) ?? []), { ...comment, id }]);
  }
  const threads = [...doc.getMap('threads')].flatMap(([id, text]): Thread[] => {
    const entry = read<Partial<Thread>>(text);
    const comments = said.get(id);
    if (!entry || !comments) return [];
    comments.sort((a, b) => millis(a) - millis(b) || (a.id < b.id ? -1 : 1));
    return [{ id, anchor: entry.anchor ?? {}, status: entry.status ?? 'open', comments }];
  });
  return threads.sort((a, b) => millis(a.comments[0]!) - millis(b.comments[0]!));
}

/** `@ai` as a word of its own, in any case, or `@claude`, as files from before it was called AI have it.
 * A package such as `@ai-kit/react` is none. */
export const mentionsClaude = (body: string): boolean =>
  /(?<![\p{L}\p{N}_])@(?:ai|claude)(?![\p{L}\p{N}_]|[-/.][\p{L}\p{N}_])/iu.test(body);

/** Whether what a person says in a thread goes to Claude whatever it says. */
export function goesToClaude({ comments }: Thread): boolean {
  const first = comments[0]?.via ? undefined : comments[0];
  return (
    !!first?.toClaude ||
    mentionsClaude(first?.body ?? '') ||
    comments.some((c) => c.author.kind === 'claude')
  );
}

/** The words that wait on Claude, if there are any, as `needs_claude` in the engine decides it. */
export function waitsOnClaude(thread: Thread): Comment | undefined {
  const last = thread.comments.findLast((c) => !c.via && c.body.trim());
  const asks = last?.toClaude || mentionsClaude(last?.body ?? '') || goesToClaude(thread);
  return thread.status === 'open' && last?.author.kind === 'person' && asks ? last : undefined;
}

const random = () =>
  [...crypto.getRandomValues(new Uint8Array(6))].map((n) => (n % 36).toString(36)).join('');
const newId = (kind: string) => `${kind}-${Date.now().toString(36)}${random()}`;

/** The time now, and always after `last`, also when that one comes from a clock that is ahead. */
const after = (last?: Comment) =>
  new Date(Math.max(Date.now(), last ? millis(last) + 1 : 0)).toISOString();

export interface Words {
  author: Author;
  body: string;
  toClaude: boolean;
}

function put(doc: Y.Doc, thread: string, { author, body, toClaude }: Words, last?: Comment) {
  const id = newId('c');
  const comment = { id, author, body, createdAt: after(last), ...(toClaude ? { toClaude } : {}) };
  doc.getMap('comments').set(`${thread}/${id}`, JSON.stringify(comment));
}

/** Begin a thread, and give its id. */
export function begin(doc: Y.Doc, anchor: Anchor, words: Words): string {
  const id = newId('t');
  doc.transact(() => {
    doc.getMap('threads').set(id, JSON.stringify({ anchor, status: 'open' }));
    put(doc, id, words);
  });
  return id;
}

/** Say something in a thread. One that was resolved opens again. */
export function answer(doc: Y.Doc, thread: Thread, words: Words) {
  doc.transact(() => {
    put(doc, thread.id, words, thread.comments.at(-1));
    if (thread.status !== 'open') setStatus(doc, thread.id, 'open');
  });
}

export function setStatus(doc: Y.Doc, id: string, status: 'open' | 'resolved') {
  const threads = doc.getMap('threads');
  const entry = read<object>(threads.get(id));
  if (entry) threads.set(id, JSON.stringify({ ...entry, status }));
}

export function reword(doc: Y.Doc, thread: string, comment: string, body: string) {
  const comments = doc.getMap('comments');
  const key = `${thread}/${comment}`;
  const now = read<object>(comments.get(key));
  if (now) comments.set(key, JSON.stringify({ ...now, body, editedAt: after() }));
}

/** Take one comment away, and the whole thread with its last one. */
export function takeBack(doc: Y.Doc, thread: string, comment: string) {
  const comments = doc.getMap('comments');
  doc.transact(() => {
    comments.delete(`${thread}/${comment}`);
    if (![...comments.keys()].some((key) => key.startsWith(`${thread}/`)))
      doc.getMap('threads').delete(thread);
  });
}

/** Take a thread away with everything said in it. */
export function removeThread(doc: Y.Doc, id: string) {
  const comments = doc.getMap('comments');
  doc.transact(() => {
    doc.getMap('threads').delete(id);
    for (const key of [...comments.keys()]) if (key.startsWith(`${id}/`)) comments.delete(key);
  });
}

/** What is said in bold or as code in a comment, with its marks. */
export const MARKED = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/;

/** The words of a comment where they cannot be bold or code, such as in a list or in the name of a pin. */
export const plainWords = (body: string): string =>
  body
    .split(MARKED)
    .map((part, i) => (i % 2 === 0 ? part : part.replace(/^(`|\*\*)(.*)\1$/, '$2')))
    .join('');

/** How long ago something was said, in a few words. */
export function ago(then: string, now: number): string {
  const at = Date.parse(then);
  if (Number.isNaN(at)) return '';
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`;
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Date(at).toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}
