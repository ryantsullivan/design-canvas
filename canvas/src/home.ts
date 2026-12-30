// The designs and boards of the project, as the home page asks the studio for them.

/** A design or a board as `GET /api/design/files` lists it. */
export interface Listed {
  path: string;
  kind: 'design' | 'board';
  /** When it last changed, in milliseconds since 1970. */
  changed: number;
  title?: string;
  /** How many artboards a design has, or items a board. */
  size?: number;
  /** Another text once its picture is another one. */
  cover?: string;
  /** What is in it by name: its artboards, or the words on a board. */
  names?: string[];
  /** Why it cannot be opened. */
  problem?: string;
  /** Whether Claude can repair it then, and was asked to. */
  repair?: boolean;
  asked?: boolean;
}

/** A design or a board that was deleted, and can be put back. */
export interface Deleted {
  id: string;
  path: string;
  kind: Listed['kind'];
  title: string;
  /** When, in milliseconds since 1970. */
  at: number;
}

/** What people know it by. */
export const titleOf = ({ title, path }: Pick<Listed, 'title' | 'path'>): string =>
  title?.trim() || path;

/** The address of a design or a board, from the page that shows any of them. */
export const addressOf = ({ kind, path }: Pick<Listed, 'kind' | 'path'>): string =>
  `./?${new URLSearchParams({ doc: `${kind}:${path}` })}`;

/** The picture of one, or null when it has nothing to show. */
export function coverOf(file: Listed, dark: boolean): string | null {
  if (!file.cover || !file.size) return null;
  const q = new URLSearchParams({ path: file.path, v: file.cover });
  // A board takes the colours of the page, and a design keeps its own.
  if (dark && file.kind === 'board') q.set('dark', 'true');
  return `/api/design/cover?${q}`;
}

/** The last picture that was drawn at that address, whatever has changed since. */
export const lastOf = (cover: string) => `${cover}&last=true`;

/** How much is in it, in its own words. */
export function sizeOf({ kind, size = 0 }: Listed): string {
  const one = kind === 'design' ? 'artboard' : 'item';
  if (size === 0) return 'Empty';
  return `${size.toLocaleString('en')} ${size === 1 ? one : `${one}s`}`;
}

/** Letters as people look for them: without case or accents. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const wordsIn = (text: string) => plain(text).split(/\s+/).filter(Boolean);
const outside = (file: Listed) => plain(`${file.title ?? ''} ${file.path}`);

/** Every word in each file, by its path, once the search has asked for them. */
export type Inside = Record<string, string[]>;

const insideOf = (file: Listed, inside: Inside | null) => [
  ...(file.names ?? []),
  ...(inside?.[file.path] ?? []),
];

/** Those with every word of `words` in the title, the folder or what is in them, and those that have
    them all in the title or the folder first. */
export function found(files: Listed[], words: string, inside: Inside | null = null): Listed[] {
  const all = wordsIn(words);
  if (all.length === 0) return files;
  const near: Listed[] = [];
  const far: Listed[] = [];
  for (const file of files) {
    const text = outside(file);
    if (all.every((word) => text.includes(word))) near.push(file);
    else {
      const said = plain(insideOf(file, inside).join(' '));
      if (all.every((word) => text.includes(word) || said.includes(word))) far.push(file);
    }
  }
  return [...near, ...far];
}

/** What in a file the search found, or null when its title and folder say it already. */
export function hitOf(
  file: Listed,
  words: string,
  inside: Inside | null = null,
): { text: string; artboard: boolean } | null {
  const text = outside(file);
  const rest = wordsIn(words).filter((word) => !text.includes(word));
  if (rest.length === 0) return null;
  const all = insideOf(file, inside);
  const has = (count: (hits: boolean[]) => boolean) =>
    all.findIndex((said) => {
      const line = plain(said);
      return count(rest.map((word) => line.includes(word)));
    });
  const whole = has((hits) => hits.every(Boolean));
  const at = whole >= 0 ? whole : has((hits) => hits.some(Boolean));
  if (at < 0) return null;
  const artboard = file.kind === 'design' && at < (file.names?.length ?? 0);
  return { text: around(all[at]!, rest), artboard };
}

/** How many letters of a line fit on a card, and how many words show before the first that was found. */
const [FITS, LEAD] = [40, 2];

/** A long line from shortly before the first word that was found. */
function around(line: string, words: string[]): string {
  if (line.length <= FITS) return line;
  const all = line.split(' ');
  const at = all.findIndex((one) => words.some((word) => plain(one).includes(word)));
  return at <= LEAD ? line : `…${all.slice(at - LEAD).join(' ')}`;
}

/** A studio that was started anew does not know this browser yet. */
const LINK =
  'Claude Code was started again, and this page is from before that. Ask it to open the canvas, and use the new link.';

/** Ask the studio, and give what it answers or throw a sentence for the person. */
async function ask<T>(route: string, body?: object): Promise<T> {
  const response = await fetch(`/api/design/${route}`, {
    cache: 'no-store',
    ...(body && {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (response.status === 401) throw new Refused(LINK);
  if (!response.ok) {
    const why = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Refused(why?.message ?? '');
  }
  return (await response.json()) as T;
}

/** An answer that says why not, unlike a studio that does not answer. */
export class Refused extends Error {}

export const listed = () => ask<Listed[]>('files');
export const allWords = () => ask<Inside>('words');
export const begin = (title: string, kind: Listed['kind']) =>
  ask<{ path: string }>('new', { title, board: kind === 'board' });
export const deleted = () => ask<Deleted[]>('deleted');
export const rename = (path: string, title: string) => ask<object>('rename', { path, title });
export const duplicate = (path: string) =>
  ask<{ path: string; title: string }>('duplicate', { path });
export const remove = (path: string) => ask<Deleted>('delete', { path });
export const putBack = (id: string) => ask<{ path: string }>('put-back', { id });

/** The pages of this canvas in one browser tell each other when a file goes or comes back. */
const CHANNEL = 'design-canvas.files';

export function tellOthers(path: string) {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(path);
  channel.close();
}

/** Hear from the other pages. Gives the way to stop. */
export function whenOthers(heard: (path: string) => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<unknown>) => {
    if (typeof e.data === 'string') heard(e.data);
  };
  return () => channel.close();
}

/** Look at a file anew when another page deleted it, or the folder it is in, or put it back. */
export const reloadWithFile = (path: string): (() => void) =>
  whenOthers((other) => {
    if (path === other || path.startsWith(`${other}/`)) location.reload();
  });

/** Whether a design or a board can be opened, and why not. */
export type Standing =
  { state: 'open' | 'missing' } | { state: 'broken'; why: string; repair: boolean; asked: boolean };

export const standingOf = (kind: Listed['kind'], path: string): Promise<Standing> =>
  ask<Standing>(
    `standing?${new URLSearchParams({ path, ...(kind === 'board' && { board: 'true' }) })}`,
  );

/** Why what is changed on an open one is not saved, and what can be done about it. */
export interface Unsaved {
  why: string;
  /** Whether Claude can put the file right, and whether it was asked to. */
  repair: boolean;
  asked: boolean;
  /** Whether what is open can be saved in place of the file, or again when the file is gone. */
  over: boolean;
}

export const unsavedOf = (kind: Listed['kind'], path: string): Promise<Unsaved | null> =>
  ask<Unsaved | null>(`unsaved?path=${encodeURIComponent(path)}&board=${kind === 'board'}`);

/** Save what is open over its damaged file, and say where that file is kept. */
export const saveOver = (kind: Listed['kind'], path: string): Promise<{ kept: string | null }> =>
  ask<{ kept: string | null }>('save-over', { path, board: kind === 'board' });

/** Ask Claude to repair one that cannot be opened. */
export const askToRepair = (path: string): Promise<object> => ask('repair', { path });

/** Why something did not work, as a sentence. */
export const reasonOf = (why: unknown, instead: string): string =>
  why instanceof Refused && why.message ? why.message : instead;
