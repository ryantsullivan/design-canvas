// The page's connection to one live design or board: its Y.Doc and the WebSocket to the engine
// (`/ws?doc=design:<path>` or `board:<path>`, the y-websocket protocol).
//
// When the connection drops, the page keeps showing the design as it last saw it and connects again
// with a fresh Y.Doc. A restarted engine builds its document from disk with new client ids, so merging
// the page's old history into it could bring back values the disk has since replaced.
import type { ConnectionState } from '@canvas/design';
import { WebsocketProvider } from 'y-websocket';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as sync from 'y-protocols/sync';
import * as Y from 'yjs';
import type { OneOf } from './threads';
import { Unsaved, type Unsent } from './unsent';

/** How long the engine may take to confirm a change before the connection counts as lost. */
const PATIENCE = 8000;
/** How often a quiet connection asks for a word, so that y-websocket, which takes 30 seconds without one for
 * a lost connection, does not start again on a fresh document and lose what can be undone. */
const PULSE = 10_000;
/** How long after a change the files are asked for, which is a moment after the engine writes them of
 * itself, and how long at most after an answer that it could not. */
const WRITTEN = 700;
const MOST = 5000;

/** Whether all that the engine has of a document is in its files, once that is so. */
async function written(key: string): Promise<boolean> {
  const at = key.indexOf(':');
  const response = await fetch('/api/design/written', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: key.slice(at + 1), board: key.slice(0, at) === 'board' }),
  });
  return response.ok && ((await response.json()) as { written: boolean }).written;
}

/** What to say when nothing can be changed: `opened` is whether the page has had the document. */
export const awayNote = (opened: boolean) =>
  opened
    ? 'Nothing changed, because the canvas has stopped. You can go on once it is back.'
    : 'Nothing changed: the canvas is still connecting.';

/** What Claude is doing, as the engine shares it. */
export interface AtWork {
  /** One short line, such as "Editing Inbox". */
  status?: string;
  artboard?: string | null;
  elements?: string[];
  /** Where on the artboard the comment is that it is about, when it is about one. */
  at?: { x: number; y: number };
  /** The videos it waits for, which one of the pages records. */
  film?: string;
  /** Where it last changed a board, and when, for a page that follows it. */
  view?: { x: number; y: number; width: number; height: number; at: number };
}

export interface Shared {
  artboard: string | null;
  elements: string[];
  /** Which are meant of those that a loop draws several times. */
  copies?: OneOf[];
  /** The references picked, when there are any. */
  references?: string[];
}

export interface Link {
  readonly doc: Y.Doc;
  /** `still` when it is what was picked before, said anew. */
  share(selection: Shared | { items: string[] }, still?: boolean): void;
  close(): void;
}

function claudeAtWork(states: Iterable<unknown>): AtWork | null {
  for (const state of states) {
    const s = state as ({ user?: { kind?: string } } & AtWork) | null;
    if (s?.user?.kind === 'claude') return s;
  }
  return null;
}

/**
 * Connect to a live document. `opened` gets each fresh one once it holds what the engine has, and any changes the
 * last connection was lost with.
 */
export function connect(
  key: string,
  on: {
    state: (state: ConnectionState) => void;
    /** Whether something changed here is not in the files yet, as far as is known. */
    unsaved: (some: boolean) => void;
    opened: (doc: Y.Doc, unsent: Unsent | null) => void;
    claude: (at: AtWork | null) => void;
    /** The connection was turned away before it held anything, which happens again and again when the
     * document is not there. */
    refused?: () => void;
  },
): Link {
  let doc!: Y.Doc;
  let provider!: WebsocketProvider;
  let closed = false;
  let shared: ((Shared | { items: string[] }) & { at: number }) | null = null;

  let unsent: Unsent | null = null;
  let stop = () => {};

  const open = () => {
    const fresh = new Y.Doc();
    const base = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
    // y-websocket builds `${server}/${room}?params`, so the room is the route.
    const mine = new WebsocketProvider(base, 'ws', fresh, {
      params: { doc: key },
      maxBackoffTime: 4000,
      disableBc: true,
    });
    doc = fresh;
    provider = mine;
    let files: ReturnType<typeof setTimeout> | undefined;
    stop = () => {
      clearInterval(pulse);
      clearTimeout(files);
    };
    mine.awareness.setLocalStateField('user', { name: 'You', kind: 'person' });
    if (shared) mine.awareness.setLocalStateField('selection', shared);
    let synced = false;
    mine.awareness.on('change', () => {
      if (provider === mine) on.claude(claudeAtWork(mine.awareness.getStates().values()));
    });
    mine.on('sync', (now: boolean) => {
      if (!now || synced || provider !== mine) return;
      synced = true;
      unsaved = new Unsaved(fresh);
      const carried = unsent;
      unsent = null;
      on.state('connected');
      on.opened(fresh, carried);
      // What was carried over may have been in the files all along, so that nothing changed.
      if (!unsaved.some) on.unsaved(false);
    });

    // After every change of ours the engine is asked where it stands. It answers in order, so once it
    // has answered as often as it was asked, it has every change.
    let asked = 0;
    // Questions that only keep the connection, which the answers to come first belong to.
    let pulses = 0;
    let unsaved: Unsaved | null = null;
    /** Ask until everything is in the files, however long the person goes on. */
    const watch = (wait = WRITTEN) => {
      clearTimeout(files);
      files = setTimeout(() => {
        const left = unsaved!;
        const mark = left.mark;
        void written(key)
          .catch(() => false)
          .then((all) => {
            if (provider !== mine || closed) return;
            if (all) left.saved(mark);
            if (left.some) watch(all ? WRITTEN : Math.min(MOST, wait * 2));
            else {
              files = undefined;
              on.unsaved(false);
            }
          });
      }, wait);
    };
    let patience: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, 0);
      sync.writeSyncStep1(e, fresh);
      mine.ws?.send(encoding.toUint8Array(e));
    };
    const pulse = setInterval(() => {
      if (!synced || asked > 0 || pulses > 0) return;
      pulses++;
      ask();
    }, PULSE);
    fresh.on('afterTransaction', (change: Y.Transaction) => {
      if (!unsaved || provider !== mine) return;
      const had = unsaved.some;
      unsaved.took(change, change.origin !== mine);
      if (had || !unsaved.some) return;
      on.unsaved(true);
      watch();
    });
    fresh.on('update', (_update: Uint8Array, origin: unknown) => {
      if (!synced || origin === mine || provider !== mine) return;
      ask();
      if (asked++ === 0) {
        on.state('saving');
        patience = setTimeout(() => mine.ws?.close(), PATIENCE);
      }
    });
    const read = mine.messageHandlers[0]!;
    mine.messageHandlers[0] = (e, d, ...rest) => {
      const answer = decoding.peekVarUint(d) === sync.messageYjsSyncStep2;
      // Reading the first answer may send changes again, which this answer says nothing about.
      const waited = asked > 0;
      read(e, d, ...rest);
      if (answer && pulses > 0) {
        pulses--;
        return;
      }
      if (!answer || !waited || provider !== mine) return;
      clearTimeout(patience);
      if (--asked === 0) {
        unsaved?.confirm();
        on.state('connected');
      } else patience = setTimeout(() => mine.ws?.close(), PATIENCE);
    };
    mine.on('connection-close', () => {
      if (provider === mine && !synced && !closed) on.refused?.();
    });
    mine.on('status', ({ status }: { status: string }) => {
      if (provider !== mine || status === 'connected' || !synced) return;
      clearTimeout(patience);
      stop();
      unsent = unsaved?.left() ?? null;
      // Lost after a sync: keep the last view and start again on a fresh document.
      on.state('offline');
      on.claude(null);
      mine.destroy();
      if (!closed) open();
    });
  };
  open();
  return {
    get doc() {
      return doc;
    },
    share(selection, still) {
      shared = { ...selection, at: (still && shared?.at) || Date.now() };
      provider.awareness.setLocalStateField('selection', shared);
    },
    close() {
      closed = true;
      stop();
      provider.destroy();
    },
  };
}
