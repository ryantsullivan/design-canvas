// Comments and replies that are written and not sent. The browser keeps them for the tab they are written
// in, through a reload or a visit to another page. When that tab is closed, the next one that opens the
// same canvas has them. Two tabs that are both open never show the same ones, which could be sent twice.
import type { Anchor } from './threads';

export interface Waiting {
  comments: { anchor: Anchor; mark?: string | undefined; words: string; toClaude: boolean }[];
  /** By the id of their thread. */
  replies: Record<string, string>;
}

const TAB = 'design-canvas.tab';
const lockOf = (tab: string) => `design-canvas.tab.${tab}`;
const nameFor = (canvas: string, tab: string) => `design-canvas.not-sent.${canvas}#${tab}`;
const newTab = () => Math.random().toString(36).slice(2, 12);
/** How long the page that was here before can take to let go of its tab. */
const LEAVING = 1000;

/** Tells one version of an artboard's code from another, in a few letters. */
export function markOf(source: string): string {
  let hash = 5381;
  for (let i = 0; i < source.length; i++) hash = (Math.imul(hash, 33) ^ source.charCodeAt(i)) | 0;
  return `${source.length} ${hash}`;
}

function read(name: string): Waiting | null {
  try {
    const held = JSON.parse(localStorage.getItem(name) ?? 'null') as Partial<Waiting> | null;
    return held && { comments: held.comments ?? [], replies: held.replies ?? {} };
  } catch {
    return null;
  }
}

/** What is not sent on one canvas, for the tab that this page is in. */
export class Kept {
  private tab: string;
  constructor(private readonly canvas: string) {
    let tab: string | null = null;
    try {
      tab = sessionStorage.getItem(TAB);
      if (!tab) sessionStorage.setItem(TAB, (tab = newTab()));
    } catch {
      // Then nothing is kept for longer than the page.
    }
    this.tab = tab ?? newTab();
  }

  /** Says whether the next page of this canvas finds them, also in another tab. */
  write({ comments, replies }: Waiting): boolean {
    const name = nameFor(this.canvas, this.tab);
    try {
      if (comments.length === 0 && Object.keys(replies).length === 0) localStorage.removeItem(name);
      else localStorage.setItem(name, JSON.stringify({ comments, replies }));
      return !!(navigator.locks as LockManager | undefined);
    } catch {
      // They are on the page still, and the browser asks before it is left.
      return false;
    }
  }

  /** What this tab had when its page was left, and then, to `found`, what tabs left that are closed. */
  async open(found: (waiting: Waiting) => void): Promise<void> {
    const own = read(nameFor(this.canvas, this.tab));
    // Files that are opened from a disk can have no locks, and then nobody knows which tabs are open.
    const locks = navigator.locks as LockManager | undefined;
    if (!locks) {
      if (own) found(own);
      return;
    }
    // Held for as long as the page is there.
    const mine = await new Promise<boolean>((said) => {
      const wait = AbortSignal.timeout(LEAVING);
      locks
        .request(lockOf(this.tab), { signal: wait }, () => {
          said(true);
          return new Promise(() => {});
        })
        .catch(() => said(false));
    });
    if (mine) {
      if (own) found(own);
    } else {
      // A tab that was made as a copy of another one, which has them.
      this.tab = newTab();
      try {
        sessionStorage.setItem(TAB, this.tab);
      } catch {
        // As above.
      }
      void locks.request(lockOf(this.tab), () => new Promise(() => {})).catch(() => {});
    }
    for (const name of this.left()) {
      const tab = name.slice(name.lastIndexOf('#') + 1);
      await locks
        .request(lockOf(tab), { ifAvailable: true }, (lock) => {
          const waiting = lock && read(name);
          if (!waiting) return;
          // This tab writes them down before the other's are taken away.
          found(waiting);
          localStorage.removeItem(name);
        })
        .catch(() => {});
    }
  }
  private left(): string[] {
    try {
      const own = nameFor(this.canvas, this.tab);
      return Object.keys(localStorage).filter(
        (name) => name.startsWith(nameFor(this.canvas, '')) && name !== own,
      );
    } catch {
      return [];
    }
  }
}

const samplesOf = (canvas: string) => `design-canvas.samples.${canvas}`;

/** Which sample data the artboards of a design show in this tab. It is in no file, since it is only a way to look. */
export function keepSamples(canvas: string, sampled: Record<string, string>) {
  try {
    sessionStorage.setItem(samplesOf(canvas), JSON.stringify(sampled));
  } catch {
    // Then it is so for as long as the page is there.
  }
}
export function keptSamples(canvas: string): Record<string, string> {
  try {
    const held = JSON.parse(sessionStorage.getItem(samplesOf(canvas)) ?? '{}') as unknown;
    return Object.fromEntries(
      Object.entries(held ?? {}).filter(
        (one): one is [string, string] => typeof one[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}
