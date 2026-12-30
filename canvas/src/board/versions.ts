// The versions of a board in git, as the studio tells them.
import type { Item } from './items';

/** How many items are new, other than they were, and gone. */
export interface Counts {
  added: number;
  changed: number;
  removed: number;
  renamed: boolean;
  /** Whether it is drawn with another kit. */
  kit: boolean;
}

export interface BoardVersion {
  /** The commit's id. */
  id: string;
  subject: string;
  author: string;
  date: string;
  /** Null when what it did is not known. */
  counts: Counts | null;
  /** Whether this copy of the project begins here. */
  oldest_here?: boolean;
  /** Why the board cannot be read as it was then, when it cannot. */
  problem?: string;
}

export interface BoardVersions {
  /** The newest first. */
  versions: BoardVersion[];
  more: boolean;
  shallow: boolean;
  /** What is different now from the newest one, or null when that is not known. */
  now: Counts | null;
  /** Why there is no history, when there is none. */
  problem?: string;
}

/** What was on the board, with the pictures that are not as they were then or are gone. */
export interface Then {
  title: string;
  kit: string;
  items: Item[];
  files_changed: string[];
  files_missing: string[];
}

const address = (route: string, about: Record<string, string>) =>
  `/api/design/board/${route}?${new URLSearchParams(about)}`;

export async function versionsOf(board: string, limit: number): Promise<BoardVersions> {
  const answer = await fetch(address('history', { board, limit: String(limit) }));
  if (!answer.ok) throw new Error(await answer.text());
  return (await answer.json()) as BoardVersions;
}

export async function boardThen(board: string, version: string): Promise<Then> {
  const answer = await fetch('/api/design/board/bring-back', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ board, version }),
  });
  if (!answer.ok) throw new Error(await answer.text());
  return (await answer.json()) as Then;
}

/** Where a picture of a version is, or of the board as it is at the moment `now`. */
export const pictureOf = (
  board: string,
  of: { version: string } | { now: number },
  dark: boolean,
  large = false,
): string =>
  address('picture', {
    board,
    dark: String(dark),
    large: String(large),
    ...('version' in of ? { version: of.version } : { at: String(of.now) }),
  });

/** Whether anything is different. */
export const differs = (c: Counts): boolean =>
  c.added + c.changed + c.removed > 0 || c.renamed || c.kit;

/** What a version did, in a few words. */
export function sayCounts({ added, changed, removed, renamed, kit }: Counts): string {
  const parts = [
    added && `${added} added`,
    changed && `${changed} changed`,
    removed && `${removed} removed`,
    renamed && 'another title',
    kit && 'another kit',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'No item is different';
}
