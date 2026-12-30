// Two people, or a person and Claude, change the same words at once: what both did, in one text.

const pieces = (text: string) =>
  text.match(/\s+|[\p{L}\p{N}\p{M}_]+|[^\s\p{L}\p{N}\p{M}_]/gu) ?? [];

/** The pieces from `start` to `end` were taken out, and `put` came in their place. */
interface Change {
  start: number;
  end: number;
  put: string[];
}

/** More steps than this are not taken to find which pieces stayed. */
const MOST = 4_000_000;

/** What was done to `from` to get `to`. */
function changes(from: string[], to: string[]): Change[] {
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) head++;
  let tail = 0;
  while (
    tail < from.length - head &&
    tail < to.length - head &&
    from[from.length - 1 - tail] === to[to.length - 1 - tail]
  )
    tail++;
  const a = from.slice(head, from.length - tail);
  const b = to.slice(head, to.length - tail);
  if (a.length === 0 && b.length === 0) return [];
  if (a.length * b.length > MOST) return [{ start: head, end: head + a.length, put: b }];
  // How many pieces the rests of both have in common.
  const wide = b.length + 1;
  const common = new Uint32Array((a.length + 1) * wide);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      common[i * wide + j] =
        a[i] === b[j]
          ? common[(i + 1) * wide + j + 1]! + 1
          : Math.max(common[(i + 1) * wide + j]!, common[i * wide + j + 1]!);
  const found: Change[] = [];
  let open: Change | null = null;
  const at = (i: number) => {
    if (!open) found.push((open = { start: head + i, end: head + i, put: [] }));
    return open;
  };
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      open = null;
      i++;
      j++;
    } else if (
      j === b.length ||
      (i < a.length && common[(i + 1) * wide + j]! >= common[i * wide + j + 1]!)
    )
      at(i++).end++;
    else at(i).put.push(b[j++]!);
  }
  return found;
}

/** Whether `all` has the pieces of `some`, in their order. */
function has(all: string[], some: string[]): boolean {
  let at = 0;
  for (const piece of all) if (at < some.length && piece === some[at]) at++;
  return at === some.length;
}

const same = (a: Change, b: Change) =>
  a.start === b.start && a.end === b.end && a.put.join('') === b.put.join('');

/** Whether what was typed stands right beside words that somebody else put others in place of. */
function besideOthers(base: string[], mine: Change, theirs: Change): boolean {
  if (mine.start > theirs.end || mine.end < theirs.start || theirs.start === theirs.end)
    return false;
  // Whoever finishes a word that is half typed puts none in place of it.
  const was = base.slice(theirs.start, theirs.end).join('');
  return !theirs.put.join('').includes(was);
}

/** The pieces of `text`, each with where it is in `from`, or -1 when it is new. */
export function alignedTo(from: string, text: string): { text: string; at: number }[] {
  const [was, now] = [pieces(from), pieces(text)];
  const starts: number[] = [];
  was.reduce((at, piece) => (starts.push(at), at + piece.length), 0);
  const found: { text: string; at: number }[] = [];
  let at = 0;
  const kept = (until: number) => {
    for (; at < until; at++) found.push({ text: was[at]!, at: starts[at]! });
  };
  for (const { start, end, put } of changes(was, now)) {
    kept(start);
    found.push(...put.map((piece) => ({ text: piece, at: -1 })));
    at = end;
  }
  kept(was.length);
  return found;
}

const WORD = /^[\p{L}\p{N}\p{M}_]/u;
/** Both changes of one place as one, or null when only one of them can be. */
function joined(mine: Change, theirs: Change): string[] | null {
  if (mine.start !== theirs.start || mine.end !== theirs.end) return null;
  if (has(theirs.put, mine.put)) return theirs.put;
  if (has(mine.put, theirs.put)) return mine.put;
  if (mine.start !== mine.end) return null;
  // Two words that both came after one space stay two words.
  const meet = WORD.test(theirs.put.at(-1) ?? '') && WORD.test(mine.put[0] ?? '');
  return [...theirs.put, ...(meet ? [' '] : []), ...mine.put];
}

function merged(base: string[], mine: Change[], theirs: Change[]): string[] | null {
  const out: string[] = [];
  let at = 0;
  let [m, t] = [0, 0];
  while (m < mine.length || t < theirs.length) {
    const [a, b] = [mine[m], theirs[t]];
    // One that only adds goes before what is changed from there on.
    const first = !b || (a && (a.start < b.start || (a.start === b.start && a.end < b.end)));
    const here = !!a && !!b && a.start === b.start && a.end === b.end;
    const [one, other] = first ? [a!, b] : [b, a];
    const put = here ? joined(a, b) : one.put;
    if (!put || (!here && other && other.start < one.end)) return null;
    if (here || first) m++;
    if (here || !first) t++;
    out.push(...base.slice(at, one.start), ...put);
    at = one.end;
  }
  return [...out, ...base.slice(at)];
}

/**
 * The words that a person typed, with what somebody else did to the same text since it was `base`. Where
 * both cannot be, the person's own stay, and `over` says that they replaced the others.
 *
 * `opened` is the text before the person typed at all: whatever they added to that has to be in it.
 */
export function mergeWords(
  opened: string,
  base: string,
  mine: string,
  theirs: string,
): { text: string; over: boolean } {
  if (theirs === base || theirs === mine) return { text: mine, over: false };
  const [was, now, other] = [pieces(base), pieces(mine), pieces(theirs)];
  const [does, did] = [changes(was, now), changes(was, other)];
  const apart = !does.some((a) => did.some((b) => !same(a, b) && besideOthers(was, a, b)));
  const both = apart && merged(was, does, did);
  const added = changes(pieces(opened), now).flatMap((change) => change.put);
  if (!both || !has(both, added)) return { text: mine, over: true };
  return { text: both.join(''), over: false };
}

/** Whether all of `words` are in `theirs`, in their order. */
export const goesOnFrom = (words: string, theirs: string): boolean =>
  has(pieces(theirs), pieces(words));

/** Whether all that `mine` adds to `opened` is in `theirs` too, wherever it is there. */
export function holdsAll(opened: string, mine: string, theirs: string): boolean {
  if (changes(pieces(opened), pieces(mine)).some((change) => change.start < change.end))
    return false;
  const left = new Map<string, number>();
  for (const piece of pieces(theirs)) left.set(piece, (left.get(piece) ?? 0) + 1);
  return pieces(mine).every((piece) => {
    const n = left.get(piece) ?? 0;
    left.set(piece, n - 1);
    return n > 0 || !piece.trim();
  });
}
