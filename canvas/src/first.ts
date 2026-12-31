// Asking Claude for the first draft of a design or a board that is still empty. The request goes the way
// that the page of all files sends one, so Claude hears of it alike and the page says how it stands.
import { useEffect, useRef, useState } from 'react';
import { begun } from '@canvas/design';
import { MOST_FILES } from './files';

/** The most letters of a request, as the engine has it. */
export const LONGEST = 2000;
const MOST_BYTES = 50 * 1024 * 1024;
const AGAIN = 2000;

/** What is still empty, as the engine names it. */
export interface Empty {
  kind: 'design' | 'board';
  path: string;
  title: string;
}

/** A file for Claude to work from: one from the person's computer, or one that is in the project. */
export type ForClaude = { name: string; bytes: File } | { name: string; path: string };

interface Ask {
  id: string;
  text: string;
  state: 'waiting' | 'seen' | 'answered' | 'away' | 'left' | 'stopped';
  file?: { kind: string; path: string };
  begins?: boolean;
  files?: string[];
  /** Claude has it beside other things, so whether it is done with it shows only where they talk. */
  there?: boolean;
}

const STOPPED = 'The canvas is not answering. Your words are still here, so try again in a moment.';

async function post<T>(route: string, body: object | File): Promise<T> {
  const isFile = body instanceof File;
  const response = await fetch(`/api/home/${route}`, {
    method: 'POST',
    ...(isFile ? {} : { headers: { 'content-type': 'application/json' } }),
    body: isFile ? body : JSON.stringify(body),
  }).catch(() => {
    throw new Error(STOPPED);
  });
  if (response.ok) return (await response.json()) as T;
  const type = response.headers.get('content-type') ?? '';
  // Where a file has gone, the answer has more in it than the reason.
  if (type.startsWith('application/json')) {
    const { why } = (await response.json().catch(() => ({}))) as { why?: string };
    throw new Error(why ?? STOPPED);
  }
  throw new Error((type.startsWith('text/plain') && (await response.text()).trim()) || STOPPED);
}

/** Those that can go along with the ones that are there, and why others cannot. */
export function along(there: ForClaude[], files: File[]): [ForClaude[], string | null] {
  const large = files.find((file) => file.size > MOST_BYTES);
  const fit = files.filter((file) => file.size <= MOST_BYTES);
  const all = [...there, ...fit.map((bytes) => ({ name: bytes.name, bytes }))];
  if (all.length > MOST_FILES)
    return [all.slice(0, MOST_FILES), `The AI gets up to ${MOST_FILES} files at once.`];
  return [all, large ? `“${large.name}” was not added. It is larger than 50 MB.` : null];
}

/** Ask for the first draft of `of`. Files from the computer are stored first, so that Claude can read them. */
export async function askForDraft(of: Empty, words: string, files: ForClaude[]): Promise<void> {
  const paths: string[] = [];
  let folder: string | undefined;
  for (const file of files) {
    if ('path' in file) {
      paths.push(file.path);
      continue;
    }
    const query = new URLSearchParams({ name: file.name, of: of.path, ...(folder && { folder }) });
    // Read first: a folder looks like a file until then, and one that was deleted does too.
    await file.bytes
      .slice(0, 1)
      .arrayBuffer()
      .catch(() => {
        throw new Error(`“${file.name}” could not be read. Take it out, or choose it again.`);
      });
    const kept = await post<{ path: string; folder: string }>(`context?${query}`, file.bytes);
    folder = kept.folder;
    paths.push(kept.path);
  }
  const { id } = await post<{ id: string }>('ask', {
    text: words.trim(),
    file: of,
    begins: true,
    files: paths,
  });
  begun.keep({ id, kind: of.kind, path: of.path });
  // The card that says how it stands looks for it when the page has moved.
  dispatchEvent(new PopStateEvent('popstate', { state: history.state as unknown }));
}

async function allAsks(): Promise<Ask[]> {
  const response = await fetch('/api/home/asks', { cache: 'no-store' });
  return ((await response.json()) as { asks: Ask[] }).asks;
}

/**
 * The request for the first draft of `of` that Claude has not answered, or null. It is looked for while
 * `looks`, since it can be sent from another tab and from the page of all files.
 */
export function useAsked({ kind, path }: Empty, looks: boolean): [Ask | null, () => Promise<void>] {
  const [asked, setAsked] = useState<Ask | null>(null);
  const look = useRef(() => Promise.resolve());
  useEffect(() => {
    if (!looks) return setAsked(null);
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    look.current = () => {
      clearTimeout(timer);
      const read = async () => {
        const asks = await allAsks();
        // The newest is first, and only that one counts.
        const mine = asks.find((a) => a.begins && a.file?.kind === kind && a.file.path === path);
        if (!closed) setAsked(mine && mine.state !== 'answered' ? mine : null);
      };
      return (
        read()
          // An engine that is away or older. The page says the first itself.
          .catch(() => {})
          .finally(() => {
            clearTimeout(timer);
            if (!closed) timer = setTimeout(() => void look.current(), AGAIN);
          })
      );
    };
    void look.current();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [kind, path, looks]);
  return [asked, () => look.current()];
}

/** Whether nobody works on a request, or will before the person does something. */
const isDropped = (state: Ask['state']) => state === 'left' || state === 'stopped';

/** Whether a request can be written again: not while Claude is at it, as far as can be known. */
export const canChange = ({ state, there }: Ask) => state !== 'seen' || !!there;

/** Take a request back, so that it can be written again. False when Claude is at it by now. */
export async function takeBack({ id, there }: Ask): Promise<boolean> {
  // It can have been asked again, or given to Claude, since the page last looked.
  const now = (await allAsks()).find((a) => a.id === id);
  if (now && !canChange(now)) return false;
  const unlessGiven = !!now && !isDropped(now.state) && !(there && now.there);
  const { given } = await post<{ given: boolean | null }>('ask/drop', { id, unlessGiven });
  if (given && unlessGiven) return false;
  begun.forget(id);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state as unknown }));
  return true;
}

const nameOf = (path: string) => `design-canvas.brief ${path}`;
const taken = new Map<string, ForClaude[]>();
/** The words of a brief that was not sent, which stay in the tab through a reload. */
export const briefs = {
  /** The files that were chosen for it, or that went along with a request that was taken back. */
  filesOf: (path: string): ForClaude[] => taken.get(path) ?? [],
  keepFiles: (path: string, files: ForClaude[]) => void taken.set(path, files),
  /** Put a request that was taken back into the field again, with its files. */
  again({ path }: Empty, { text, files = [] }: Ask) {
    briefs.keep(path, text);
    // Those that lie on the canvas go along anyway.
    const chosen = files.filter((file) => !file.startsWith(`${path}/`));
    taken.set(
      path,
      chosen.map((file) => ({ name: file.split('/').at(-1)!, path: file })),
    );
  },
  sent(path: string) {
    briefs.keep(path, '');
    taken.delete(path);
  },
  of(path: string): string {
    try {
      return sessionStorage.getItem(nameOf(path)) ?? '';
    } catch {
      return '';
    }
  },
  keep(path: string, words: string) {
    try {
      if (words) sessionStorage.setItem(nameOf(path), words);
      else sessionStorage.removeItem(nameOf(path));
    } catch {
      // Then they are there for as long as the page is.
    }
  },
};
