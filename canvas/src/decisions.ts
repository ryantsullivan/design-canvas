// The review of a design as it is in its live document: the state in `review`, and each decision in
// `decisions` under its date. docs/FORMAT.md is the contract.
import type * as Y from 'yjs';

export const STATES = [
  { state: 'draft', name: 'Draft', says: 'Still being worked on', logged: 'Back to draft' },
  {
    state: 'in-review',
    name: 'In review',
    says: 'People are looking at it',
    logged: 'Sent for review',
  },
  { state: 'approved', name: 'Approved', says: 'Agreed on as it is', logged: 'Approved' },
] as const;

export type ReviewState = (typeof STATES)[number]['state'];

export interface Decision {
  /** Where it is in the document. */
  key: string;
  date: string;
  decision: string;
  by: string;
  /** The state the design got with it, when it got another one. */
  state?: string;
}

export interface Review {
  /** One that this version does not know can be here too. */
  state: string;
  /** Oldest first. */
  decisions: Decision[];
}

const read = <T>(text: unknown): T | null => {
  try {
    return typeof text === 'string' ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
};

/** What a state is called. */
export const stateName = (state: string): string =>
  STATES.find((s) => s.state === state)?.name ??
  `${state.slice(0, 1).toUpperCase()}${state.slice(1)}`;

export function readReview(doc: Y.Doc): Review {
  const decisions = [...doc.getMap('decisions')].flatMap(([key, text]): Decision[] => {
    const d = read<Partial<Decision>>(text);
    if (typeof d?.decision !== 'string') return [];
    const { date = '', decision, by = '', state } = d;
    return [{ key, date, decision, by, ...(state ? { state } : {}) }];
  });
  const order = (a: Decision, b: Decision) =>
    a.date === b.date
      ? a.key.localeCompare(b.key, 'en', { numeric: true })
      : a.date < b.date
        ? -1
        : 1;
  return {
    state: read<string>(doc.getMap('review').get('state')) ?? 'draft',
    decisions: decisions.sort(order),
  };
}

/** The decisions that are being written anew, by their keys, with the words so far. */
export type Rewording = Readonly<Record<string, string>>;

/** Whether a decision can still be written anew or taken out. What happened to the state stays as it was. */
export const isWords = (d: Decision): boolean => !d.state;

/** Whether something in the document is what happened to the state, which no undo takes back. */
export const stays = (map: string, text: string): boolean =>
  map === 'decisions' && !!read<Decision>(text)?.state;

/** Write a decision anew, or with null take it out. Its day, its name and what others put beside them stay. */
export function reword(doc: Y.Doc, key: string, words: string | null) {
  const all = doc.getMap('decisions');
  const was = read<Decision>(all.get(key));
  if (!was) return;
  if (words === null) all.delete(key);
  else if (words !== was.decision) all.set(key, JSON.stringify({ ...was, decision: words }));
}

/**
 * Move the design to a state, record a decision, or both. Each is an entry of the log, always later
 * than the last one, also when that comes from a clock that is ahead. How much later is left to chance
 * then, since the date is also the key, and two pages may do this at once.
 */
export function decide(doc: Y.Doc, by: string, to: { state?: ReviewState; decision?: string }) {
  const now = readReview(doc);
  const state = to.state === now.state ? undefined : to.state;
  const decision = to.decision ?? STATES.find((s) => s.state === state)?.logged;
  if (!decision) return;
  const last = Date.parse(now.decisions.at(-1)?.date ?? '') || 0;
  const date = new Date(
    Math.max(Date.now(), last + 1 + Math.floor(Math.random() * 1000)),
  ).toISOString();
  doc.transact(() => {
    if (state) doc.getMap('review').set('state', JSON.stringify(state));
    const entry = { date, decision, by, ...(state ? { state } : {}) };
    doc.getMap('decisions').set(date, JSON.stringify(entry));
  });
}
