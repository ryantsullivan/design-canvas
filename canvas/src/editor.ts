// Everything the canvas knows and does, apart from drawing it: the open design, each artboard's code
// and layout, what is selected, and every edit. React draws from its state; frames report to it.
import { isRtl } from './board/letters';
import { belowEdge } from './below';
import { movesTo, styleIn, type Landing } from './landing';
import { takePlace, type ConnectionState } from '@canvas/design';
import type * as Y from 'yjs';
import {
  PERSON,
  boxOf,
  addLinks,
  copyArtboard,
  copyLinks,
  drawnFrom,
  moveAdded,
  orderArtboards,
  putArtboard,
  putNote,
  readDesign,
  removeArtboard,
  removeReference,
  setArtboard,
  setReference,
  sourceOf,
  variantsOf,
  wholeOf,
  type Artboard,
  type Design,
  type Mode,
  type Reference,
  type Whole,
} from './design';
import {
  aligned,
  around,
  contains,
  distributed,
  elementAt,
  makeRoom as roomBelow,
  meets,
  type Axis,
  type Box,
  type Point,
  type Side,
  stretched,
} from './geometry';
import { flipOf, GAP as APART, middleAt, roomFor } from './insert';
import { Incoming } from './incoming';
import { Checks } from './checks';
import { Claudes, type Steps } from './claudes';
import { rewrite } from './merge';
import { letteringOf, valueOf as letteringValue } from './lettering';
import {
  dressed,
  flat,
  holderOf,
  isBare,
  joined,
  leads,
  lineIn,
  linesOf,
  piecesIn,
  runOf,
  withKitLinks,
  wordsIn,
  written as writtenIn,
  type Line,
  type Setting as LineSetting,
  type Said,
  type SomeWords,
} from './line';
import { mergeWords } from './mergeWords';
import { FORGOT, Undoing, SOURCES, SUGGESTIONS, type Accepted, type Beside } from './undo';
import type { Offer } from './Notice';
import { KitDesk } from './kit';
import { Pictures } from './pictures';
import { awayNote, connect, type AtWork, type Link } from './link';
import { lengthOps, type LengthStyle } from './lengths';
import {
  idOf,
  type FromFrame,
  type Which,
  type Has,
  type Inspected,
  type LaidOut,
  type Lettered,
  type Lettering,
  type Look as LetterLook,
  type ToFrame,
} from './protocol';
import {
  askedIn,
  httpStudio,
  Refused,
  type Compiled,
  type EditResult,
  type Diagnostic,
  type Finding,
  type KitInfo,
  type Look,
  type Measured,
  type Op,
  type Report,
  type SourceElement,
  type Data,
  type LastWords,
  type Studio,
  type Replaced,
  type StyleValues,
  type CopyAt,
} from './studio';
import { decide, reword, stateName, stays, type ReviewState } from './decisions';
import type { Suggestion } from './design';
import { placeOf, type Ground as Searched, type Hit } from './finding';
import { startOf } from './findings';
import { evened } from './wordPieces';
import { followed } from './follow';
import { keepSamples, keptSamples, markOf } from './kept';
import type { Opened } from './ContextMenu';
import type { DesignMenuOn } from './DesignMenu';
import { Drawing } from './drawing';
import { textJsx } from './drawn';
import { groupStyle } from './grouping';
import { Explorations } from './explorations';
import { Dragged } from './dragged';
import { holdKeys } from './heldKeys';
import { History } from './history';
import { drawnBetween, straightOf, type Ends, type Straight } from './straight';
import { propsOf, tweaksOf, type TweakValue } from './tweaks';
import {
  howToLink,
  linkOf,
  linksFrom,
  newId,
  WAIT,
  type Carried,
  type Flow,
  type Trigger,
} from './flows';
import { Recorder, type Recording } from './recorder';
import {
  isEmptySource,
  sampleNames,
  sampleOf,
  placeForState,
  stateLabel,
  statesOf,
  statesToDraw,
  withoutIds,
  withSuggested,
} from './states';
import { Widths, type AtWidths } from './widths';
import { Player, type Playing } from './player';
import { Rows } from './rows';
import { Review, type Preview, type Shows } from './review';
import { Talk, type Found, type Ground } from './talk';
import { copiesOf, sameCopy, type Copy } from './copies';
import type { Anchor, OneOf } from './threads';
import { moves, restack, type Way } from './order';
import { Carrying } from './carrying';
import { componentName, insideOf, outermostOf, kindOf, NAME, wordsOf, type Kind } from './names';
import { withParts, withRoom } from './pieces';
import { resend, type Unsent } from './unsent';
import {
  ABOVE,
  clearOfReview,
  closeTo,
  DOCK,
  fitted,
  isLow,
  revealed,
  stepped,
  toCanvas,
  toScreen,
  zoomedIn,
  zoomed,
  type Size,
  type View,
} from './view';
import { madeFrom, propData, typedLike, withSample } from './data';
import { besides, holdsWords, partIn, wordParts, wordSettings, type Part } from './words';

/** Why an artboard takes no background. */
export const NO_BACKGROUND =
  'Nothing on this artboard fills it, so it has no background of its own. Draw a rectangle behind the rest instead.';

/** How small a whole design is shown when it is opened. */
const READABLE = 0.1;

/** Below this, words that were found are too small to read, and the view goes closer. */
const SMALL = 0.5;

/** An artboard's code as it was last compiled. */
export interface Drawn extends Compiled {
  source: string;
  /** Counts up with every version sent to the frame. */
  rev: number;
}

export interface Layout {
  rev: number;
  nodes: LaidOut[];
  inspected: Inspected[];
  /** Where the words are that the person looks for. */
  has?: Has | undefined;
  /** How high the artboard was then. */
  height: number;
}

/** What the checker found on an artboard. */
export interface Checked {
  list: Finding[];
  /** The version of the artboard whose elements it names. */
  rev: number;
}

export interface Selection {
  /** The artboards picked, or the one whose elements are. */
  artboards: string[];
  /** The elements picked, by their keys in the frame. */
  keys: string[];
}

/** The elements that are a picture by themselves. */
export const PICTURES: ReadonlySet<string> = new Set(['img', 'svg', 'video', 'canvas']);

/**
 * What else an element needs to become `w` wide. A kit keeps pictures no wider than what holds them. One that is
 * placed freely can be: past the edge of its artboard, or in a group that it grows with.
 */
const unboundPicture = (node: LaidOut, w: number): { maxWidth?: 'none' } =>
  node.free && w > node.box.w && PICTURES.has(node.tag) ? { maxWidth: 'none' } : {};

/** How wide what holds an element lets it be, where that is known: a column of a grid is less than all of it. */
export function roomIn(node: LaidOut, holder?: LaidOut): number | undefined {
  if (!holder || node.free) return undefined;
  if (!holder.tracks) return holder.inner ?? holder.box.w;
  const n = node.spans?.columns;
  const middle = (t: { from: number; size: number }) => t.from + t.size / 2;
  const columns = holder.tracks.columns.toSorted((a, b) => a.from - b.from);
  if (!n || columns.length === 0) return undefined;
  if (n >= columns.length) return holder.inner ?? holder.box.w;
  // Those that it takes are the ones whose middle is nearest to its own.
  const own = node.box.x + node.box.w / 2;
  const taken = columns
    .slice(0, columns.length - n + 1)
    .map((first, i) => ({ from: first.from, size: end(columns[i + n - 1]!) - first.from }))
    .toSorted((a, b) => Math.abs(middle(a) - own) - Math.abs(middle(b) - own));
  return taken[0]!.size;
}
const end = (t: { from: number; size: number }) => t.from + t.size;

/** What else an element needs to become that large: without the limits written on it that would keep it from
 * that, as a piece that was inserted has. `room` is how wide what it is in lets it be. */
export function unbound(
  node: LaidOut,
  to: { w?: number; h?: number },
  e?: SourceElement,
  room?: number,
): { maxWidth?: 'none' | null; minWidth?: null; maxHeight?: null; minHeight?: null } {
  const { w, h } = to;
  /** Whether a limit is written that keeps it from that size. One that can't be worked out does when the size
   * goes past the one it has. */
  const stops = (name: keyof NonNullable<LaidOut['limits']>, asked?: number): boolean => {
    const written = e?.style[name];
    if (asked === undefined || !written) return false;
    const wide = name.endsWith('Width');
    const sign = name.startsWith('max') ? 1 : -1;
    const said = node.limits?.[name] ?? ('value' in written ? written.value : '');
    if (said === 'none') return false;
    const [, n, unit] = /^(-?[\d.]+)(px|%|)$/.exec(String(said)) ?? [];
    const share = unit === '%';
    const limit =
      n === undefined || (share && (!wide || room === undefined))
        ? wide
          ? node.box.w
          : node.box.h
        : share
          ? (Number(n) / 100) * room!
          : Number(n);
    return sign * (asked - limit) > 0;
  };
  return {
    ...(stops('maxWidth', w) ? { maxWidth: null } : {}),
    ...(stops('minWidth', w) ? { minWidth: null } : {}),
    ...(stops('maxHeight', h) ? { maxHeight: null } : {}),
    ...(stops('minHeight', h) ? { minHeight: null } : {}),
    ...(w !== undefined ? unboundPicture(node, w) : {}),
  };
}

export interface State {
  connection: ConnectionState;
  synced: boolean;
  /** Whether something changed here is not in the files yet. */
  unsaved: boolean;
  /** Whether Claude changed something that can be taken back or made again. */
  claudes: Steps;
  /** What a press beside the note does, for the note it was made for. */
  offer: Offer | null;
  problem: string | null;
  /** Whether the design is there and cannot be opened. */
  unopened: boolean;
  design: Design;
  drawn: Record<string, Drawn>;
  layouts: Record<string, Layout>;
  /** What went wrong in an artboard that compiled but did not draw. */
  failed: Record<string, string>;
  found: Record<string, Checked>;
  /** The artboard whose findings are open to read. */
  reading: string | null;
  selection: Selection;
  /** The references picked, which are never picked together with anything else. */
  references: string[];
  hovered: { artboard: string; key: string } | null;
  view: View;
  window: Size;
  /** The bar to find words with, while it is open, and where the words are that it shows. */
  finding: { found: Box | null } | null;
  kit: KitInfo | null;
  /** Counts up with every kit; a frame lives as long as its kit. */
  kitTurn: number;
  guides: boolean;
  /** Whether the links are drawn over the canvas. */
  flowView: boolean;
  /** The link that is picked there. */
  link: string | null;
  /** The sets of sample data each artboard can be drawn with, as its frame says. */
  samples: Record<string, string[]>;
  /** The set the person chose to look at, by artboard. It is no part of the design. */
  sampled: Record<string, string>;
  dark: boolean;
  /** The design as it is played, which has the pointer and the keys then. */
  playing: Playing | null;
  /** The screen that is seen at several widths. */
  widths: AtWidths | null;
  retyping: { artboard: string; key: string; rev: number } | null;
  /** How high the artboard shows that has words typed below its edge. */
  reach: { artboard: string; height: number } | null;
  /** Where on its artboard some of the open words are marked. */
  marking: (Box & { look?: LetterLook | undefined }) | null;
  /** The setting that a double-click on its words leads to. Its number tells one from the next. */
  leads: { setting: string; n: number; folded?: boolean } | null;
  /** Something the person should read: an edit that could not be made, and why. */
  note: string | null;
  /** The same for screen readers, and what a key press did. */
  spoken: string;
  /** The words the person looks for. */
  sought: string;
  /** Whether every artboard is to be laid out, also far away, to know if all of each shows. */
  measuring: boolean;
  claude: AtWork | null;
  /** The layer whose name is being typed. Without an `id` it is the artboard itself. */
  naming: { artboard: string; id: string; typed?: string } | null;
  /** The menu of a right click, while it is open. */
  menu: Opened<DesignMenuOn> | null;
  /** The animation that is being recorded. */
  recording: Recording | null;
  /** What each open suggestion would make of its artboard, once that is known. */
  previews: Record<string, Preview>;
  /** The one of several changes in a suggestion that the person points at. */
  pointed: { suggestion: string; change: number } | null;
  /** Whether each suggestion shows its artboard as it is now or as suggested. */
  shows: Record<string, Shows>;
  /** How high the cards of suggestions are that are on the screen, in points of it. */
  cardHeights: Record<string, number>;
  /** The suggestion the person went to last. */
  reviewing: string | null;
  /** Words that were typed are not in the design yet. */
  unwritten: boolean;
  /** The canvas started again, and what could be undone before cannot any more. Said once, when asked for. */
  forgot: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** An empty record, where even an artboard called `constructor` has nothing. */
const NOTHING = Object.create(null) as Record<string, never>;
/** A place among the elements of an artboard: beside one, or in it as its last or its first. */
export type Drop = { key: string } & (
  { how: 'before' | 'after' } | { how: 'inside'; first?: boolean }
);

const RESTACKED: Record<Way, string> = {
  front: 'Brought to the front.',
  forward: 'Brought forward.',
  backward: 'Sent backward.',
  back: 'Sent to the back.',
};

/** The settings that a component makes the words of that it shows, such as initials. */
const MADE_OF = /^(name|label|title|text|value|children|alt|placeholder)$/;
/** The names of styles with which a group shows something itself. */
const SHOWS = /background|border|shadow|padding|overflow/i;
const NONE: Selection = { artboards: [], keys: [] };
/** Presses of the same key closer together than this undo as one. */
const TOGETHER = 1000;
/** Edits that put something more on an artboard, which can need a higher one. */
const ADDS = new Set<Op['op']>([
  'duplicate',
  'copyItems',
  'insertLike',
  'insert',
  'insertPicture',
  'insertComponent',
  'paste',
]);
/** How long words that are typed wait for more before they are written. */
const TYPED = 400;
/** How long the keyboard may take to come back from an artboard. The artboard says when it has, mostly at once. */
const HANDING = 5000;

/** What is larger than this has the pin of a comment where the press was, and not at its corner. */
const LARGE = { w: 240, h: 120 };

/** Words that are open for typing. */
interface Words {
  key: string;
  rev: number;
  /** All that is typed from here on is one step to undo. */
  tag: string;
  /** Which of its lines they are, with the spaces around it. */
  line?: Line;
  /** Or data that code shows there. */
  part?: Part;
  /** Which way they go in their element: what its `dir` is to be, if any. */
  dir?: string | null;
  /** The element as they were opened. */
  from?: SourceElement;
  /** Where it was on the artboard then. */
  place?: LaidOut['box'] | undefined;
  /** The text that they go in instead, when the element was taken away while they were written. */
  instead?: { key: string; rev: number } | undefined;
  /** The element was just made to be written in, and goes when nothing is. */
  fresh?: boolean;
  /** What was typed when they were written last. */
  wrote?: string;
  /** How that looked, as JSON. */
  looked?: string | undefined;
  /** The element in the line that was meant, and how they were opened, to open that alone. */
  piece?: string;
  all?: boolean;
  at?: Point | undefined;
  /** What was typed for it before it was open. */
  typed?: string[] | undefined;
  /** What the code had then: that, and what others did to the same words. */
  there?: string;
  /** They replaced what somebody else wrote, which the person hears once they are done. */
  over?: boolean;
  /** The elements in its lines as they were opened. */
  pieces?: Map<string, SourceElement>;
  /** The styles of the element that were changed with the words. */
  styled?: Set<string>;
  /** The elements around the words, as they were in the code when they were opened or written last. */
  shape?: string;
  /** How the code treated their spaces before they got lines, or null when it said nothing. */
  space?: string | null;
}

/** The words in the code that are typed over, or null when they are not there or cannot be told. */
function wordsNow(e: SourceElement, { line, part, there }: Words): string | null {
  if (part) return null;
  if (!line) return e.texts.length > 1 ? null : (e.texts[0]?.trim() ?? '');
  const now = lineIn(e, line, there);
  return now && flat(now.said).trim();
}

/** Which elements stand around which of the words, whatever they are called now. */
const shapeOf = (said: Said[], elements: SourceElement[]): string =>
  JSON.stringify(said, (_, value: Said) => {
    if (typeof value !== 'object' || !('id' in value)) return value;
    const { name, props, style } = elements.find((e) => e.id === value.id) ?? {};
    return { name, props, style, words: value.words };
  });

/** What was typed, with what others did to the same words since. */
function withOthers(
  e: SourceElement | undefined,
  words: Words,
  text: string,
): { text: string; over: boolean } {
  const { from, line, part, wrote, there } = words;
  if (part) {
    // A number or a name is one or the other.
    const { copy, value } = dataAs(e, words, part, there ?? String(part.was)) ?? {};
    const now = e?.data?.find((d) => d.part === part.at)?.values[copy ?? -1];
    return { text, over: now !== undefined && now !== value && String(now) !== text };
  }
  const now = e && !words.instead ? wordsNow(e, words) : null;
  const opened = from && (line ? line.was.trim() : wordsNow(from, words));
  if (now === null || opened === null || opened === undefined) return { text, over: false };
  // A new line in the code is only a space, unless the words are shown in lines.
  const plain = (all: string) => (text.includes('\n') ? all : all.replace(/\s+/g, ' '));
  const last = there ?? opened;
  const alone = plain(now) === plain(last.trim());
  if (alone && wrote === there) return { text, over: false };
  const base = wrote ?? plain(opened);
  // The spaces around them are not told of what is in the code.
  const theirs = alone ? plain(last) : besides(base, plain(now));
  return mergeWords(plain(opened), base, text, theirs);
}

/** Data that is typed over, as an edit takes it. Null when it is not there any more. */
function dataAs(
  e: SourceElement | undefined,
  { there: wrote }: Words,
  part: Part,
  text: string,
): Omit<LastWords, 'id'> | null {
  const datum = e?.data?.find((d) => d.part === part.at);
  const last = wrote === undefined ? undefined : typedLike(part.was, wrote);
  const copy = !datum ? -1 : datum.each ? partIn(datum.values, part, last ?? undefined) : 0;
  const value = typedLike(part.was, text);
  return copy < 0 || value === null
    ? null
    : { text, part: part.at, copy, sample: part.sample, value };
}

/** What has to be known to write words: how they look, and the elements that are there now. */
interface Writing extends Pick<LineSetting, 'now' | 'value'> {
  lettered: Lettered | undefined;
  elements: SourceElement[];
}

/**
 * Words as an edit takes them: `text` is what was typed, and `there` that with what others did. Null when
 * they are not there any more. In `style` is what changes for all that the element says.
 */
function writtenAs(
  e: SourceElement | undefined,
  words: Words,
  { text, there }: { text: string; there: string },
  { lettered, elements, now, value }: Writing,
): Omit<LastWords, 'id'> | null {
  const { line, part, from, pieces, shape } = words;
  if (part) return dataAs(e, words, part, there);
  if (!line || !e || !from) return { text: there };
  const found = lineIn(e, line, words.there);
  if (!found) return null;
  const { said } = found;
  if (!lettered && said.every((s) => typeof s === 'string') && said.length < 2) {
    const all = besides(line.was, there);
    return linesOf(e).flat().length > 1 || (!e.text && e.texts.length > 0)
      ? { text: all, run: runOf(e, found.at, line.skip) }
      : { text: there };
  }
  const others = linesOf(from).some((l, i) => i !== line.at && flat(l).trim());
  const whole = !others && !line.skip.some((n) => n > 0) && !from.data?.some((d) => 'part' in d);
  const mine = lettered
    ? writtenIn(lettered, {
        e: from,
        pieces: pieces ?? new Map<string, SourceElement>(),
        now,
        value,
        whole,
        styled: (words.styled ??= new Set()),
      })
    : { words: [{ text }], style: {} };
  const theirs = wordsIn(said);
  const relaid = shapeOf(said, elements) !== shape;
  const all =
    relaid && !lettered?.changed
      ? // Whoever changed how they look meant it for these words.
        dressed(there, theirs, mine.words)
      : relaid || there !== text
        ? dressed(there, mine.words, theirs)
        : mine.words;
  const [, before, after] = /^(\s*)[^]*?(\s*)$/.exec(line.was)!;
  return {
    text: there,
    line: found.at,
    skip: line.skip,
    words: joined([{ text: before! }, ...all, { text: after! }]),
    ...(Object.keys(mine.style).length > 0 ? { style: mine.style } : {}),
  };
}

/** The same words without the styles that change on what is there, when one of those cannot be set. */
const unstyled = (words: SomeWords[]): SomeWords[] =>
  words.map((w) => ({
    ...w,
    in: (w.in ?? []).map((a) => (a.id === undefined ? a : { id: a.id })),
  }));

const wordsOp = (
  id: string,
  { text, run, line, skip, words, part, copy, sample, value }: Omit<LastWords, 'id'>,
): Op =>
  words
    ? { op: 'setWords', id, line: line!, skip: skip!, words }
    : part === undefined
      ? { op: 'setText', id, text, ...(run === undefined ? {} : { run }) }
      : { op: 'setData', id, part, copy: copy!, sample, value: value! };

/** The `dir` that an element gets for its words as they go now. Undefined when it has that already. */
function dirOf(e: SourceElement, words: Words, text: string): string | null | undefined {
  if (words.instead) return undefined;
  // What code shows there can go another way in each copy that a loop draws, so each goes as its words do.
  if (e.repeated || words.part) return isRtl(text) && !e.props.dir ? 'auto' : undefined;
  // What is typed before it is drawn says so by itself.
  const to = words.dir === undefined && isRtl(text) ? 'rtl' : words.dir;
  const { dir } = e.props;
  const fits = to === undefined || to === (dir && 'value' in dir ? dir.value : null);
  return fits || (dir && !('value' in dir)) ? undefined : to;
}

/** What tells the words of one element, or one of its texts, from all others. */
const draftOf = (artboard: string, { key, line, part }: Words) =>
  `${artboard} ${key} ${line?.at ?? ''} ${line?.skip.join() ?? ''} ${part?.at ?? ''}`;

/** Words that were typed and are not in the code yet. */
interface Draft {
  at: string;
  artboard: string;
  words: Words;
  text: string;
  /** How they look, when that is not all alike. */
  lettered?: Lettered | undefined;
  /** Goes on until they are written, or cannot be. */
  kept?: Promise<void>;
  timer?: ReturnType<typeof setTimeout> | undefined;
}

/** The kit's smallest space in pixels, which drags step by. */
function stepOf(kit: KitInfo | null): number {
  const space = (kit?.tokens.base.space ?? {}) as Record<string, { $value?: unknown }>;
  const sizes = Object.values(space).flatMap((t) => {
    const m = /^([\d.]+)(rem|px)$/.exec(String(t?.$value ?? ''));
    const px = m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : 0;
    return px >= 2 ? [px] : [];
  });
  return sizes.length > 0 ? Math.min(...sizes) : 4;
}

const px = (n: number) => Math.round(n);

/** The key of an element after its artboard's ids changed; nothing when it is gone. */
function keyIn(ids: Record<string, string>, key: string): [string] | null {
  const [id, n] = key.split('~') as [string, string?];
  const now = ids[id];
  return now ? [n ? `${now}~${n}` : now] : null;
}

/** How often the page asks whether the kit's files changed. */
const LOOK_EVERY = 1500;

/** What Claude is asked about an artboard that cannot be drawn. */
const REPAIR = 'This artboard cannot be drawn. Repair it, and keep how it looks.';

export const UNANSWERED = 'The canvas did not answer. Trying again.';

/** Where something that is dragged lands. */
export interface Lands extends Pick<Landing, 'parent' | 'before' | 'row' | 'column' | 'width'> {
  artboard: string;
  /** Its place where things lie freely. */
  at: Point | null;
  /** What it goes into, in words. */
  name: string;
  /** The version of the artboard that the ids are from. */
  rev: number;
}

/** Where `node` goes when the first of `nodes` goes to `to.at`. */
function placeIn(to: Lands, node: LaidOut, nodes: LaidOut[]): Point | null {
  // A place in the code is that of the margin's edge.
  const edge = ({ box, margins }: LaidOut) => ({
    x: box.x - (margins?.left ?? 0),
    y: box.y - (margins?.top ?? 0),
  });
  const [own, first] = [edge(node), edge(nodes[0]!)];
  return to.at && { x: to.at.x + px(own.x - first.x), y: to.at.y + px(own.y - first.y) };
}

/** A file of the design: when it was last asked for, and what came. */
interface Kept {
  at: number;
  now: Promise<{ version: number; file: Blob | null }>;
}

/** An edit's result, compiled before it is written. */
interface Ahead {
  source: string;
  next: Compiled;
  ids: Record<string, string>;
  /** What the edit made, to be picked. */
  made: string[];
}

/**
 * The style that words need to show the lines they have, or no longer need. What the element had before
 * comes back when its words are one line again.
 */
function linesIn(e: SourceElement | undefined, text: string, words: Words): StyleValues | null {
  const now = e?.style.whiteSpace;
  if (now && !('value' in now)) return null;
  const texts = e ? linesOf(e).map(flat) : [];
  const own = words.line && e ? (lineIn(e, words.line, words.there)?.at ?? -1) : -1;
  const lines = texts.some((t) => t.includes('\n'));
  // The other rows of a table show in the same style.
  if (words.part && !text.includes('\n') && now) return null;
  // Another of its texts needs them still.
  if (words.line && !text.includes('\n') && texts.some((t, i) => i !== own && t.includes('\n')))
    return null;
  const had = now ? String(now.value) : null;
  if (text.includes('\n')) {
    if (had && /^(pre|break-spaces)/.test(had)) return null;
    words.space = had;
    return { whiteSpace: had === 'nowrap' ? 'pre' : 'pre-line' };
  }
  if (words.space !== undefined && (had === 'pre' || had === 'pre-line'))
    return { whiteSpace: words.space };
  return lines && had === 'pre-line' ? { whiteSpace: null } : null;
}

/** What an edit made, or took away, and how things were before it. */
interface Made {
  artboard: string;
  before: string;
  made: string[];
  was: Selection;
  /** The code that `was` is about, when that is of another artboard. */
  whose?: string;
  /** The code that it made, once that was taken back, so that `made` is picked when it comes again. */
  after?: string;
}

export class Editor implements Ground {
  private state: State = {
    connection: 'connecting',
    synced: false,
    unsaved: false,
    claudes: null,
    offer: null,
    problem: null,
    unopened: false,
    design: {
      title: '',
      kit: 'starter',
      mode: 'auto',
      artboards: [],
      flows: [],
      notes: [],
      references: [],
      tweaks: new Map(),
      suggestions: [],
      review: { state: 'draft', decisions: [] },
    },
    drawn: {},
    layouts: {},
    failed: {},
    found: NOTHING,
    reading: null,
    selection: NONE,
    references: [],
    hovered: null,
    view: { x: 0, y: 0, zoom: 1 },
    window: { w: 0, h: 0 },
    finding: null,
    kit: null,
    kitTurn: 0,
    guides: false,
    flowView: false,
    link: null,
    samples: {},
    sampled: {},
    dark: false,
    playing: null,
    widths: null,
    retyping: null,
    reach: null,
    marking: null,
    leads: null,
    note: null,
    spoken: '',
    sought: '',
    measuring: false,
    claude: null,
    naming: null,
    menu: null,
    recording: null,
    previews: {},
    pointed: null,
    shows: {},
    cardHeights: {},
    reviewing: null,
    unwritten: false,
    forgot: false,
    canUndo: false,
    canRedo: false,
  };
  private listeners = new Set<() => void>();
  private frames = new Map<string, (message: ToFrame) => void>();
  /** The frames that have the kit, so they can take an artboard. */
  private started = new Set<string>();
  /** The frames that listen before the kit is here. */
  private ready = new Set<string>();
  /** The design's files that artboards show, as they last were. */
  private files = new Map<string, Kept>();
  readonly studio: Studio;
  /** Claude's suggestions, and what the person makes of them. */
  readonly review = new Review(this);
  /** The directions the design was saved in. */
  readonly explorations = new Explorations(this);
  /** The tools in the dock, and what is drawn with them. */
  readonly drawing = new Drawing(this);
  readonly history = new History(this);
  readonly rows: Rows = new Rows(this);
  /** The comments, and the one being written. */
  readonly talk: Talk;
  /** Files the person drops, pastes or chooses. */
  readonly incoming = new Incoming(this);
  readonly pictures: Pictures = new Pictures(this);
  /** Copy, cut and paste. */
  readonly carrying = new Carrying(this);
  /** The design as the person clicks through it. */
  readonly player: Player = new Player(this);
  /** One artboard as it is at several widths. */
  readonly widths: Widths = new Widths(this);
  /** Records its animations as videos. */
  readonly recorder: Recorder = new Recorder(this);
  private readonly link: Link;
  private readonly checks: Checks;
  /** Takes back what Claude did last. */
  readonly claudes: Claudes;
  /** What each frame was last given to draw. */
  private looks = new Map<string, { turn: number; look: Look | null }>();
  private turns = 0;
  /** What the last check said is wrong with the kit. */
  private kitProblem: string | null = null;
  private undoing: Undoing | null = null;
  private lastTag: { tag: string; at: number } | null = null;
  private laidOut: (() => void)[] = [];
  private queues = new Map<string, Promise<unknown>>();
  /** An edit's result, compiled before it is written, so its elements are known the moment it is. */
  private ahead = new Map<string, Ahead>();
  private compiling = new Map<string, Promise<void>>();
  private placed = false;
  /** The view that `place` or the canvas itself last chose. Once a person moves it, it is another. */
  private chosen: View | null = null;
  /** The elements whose words are open for typing, by artboard. */
  private words = new Map<string, Words[]>();
  /** Words that were typed and are not in the code yet, by artboard and element. */
  private drafts = new Map<string, Draft>();
  private typings = 0;
  /** Until when keys may still come from the artboard whose words are done. */
  private handingUntil = 0;
  /** The keys that are down, as far as the page was told. */
  private down = new Set<string>();
  /** Those let go before the artboard's word came that they were pressed, and how that was. */
  private early = new Map<string, KeyboardEventInit>();
  closed = false;
  /** Counts the times the kit was asked for, so only the last answer is used. */
  private kitTurn = 0;
  /** Whether the kit is being asked for. */
  private asking = false;
  private readonly watch: ReturnType<typeof setInterval>;
  /** What the kit panel shows and does. */
  readonly desk: KitDesk;
  /** The name of the kit the design had when it was last asked for. */
  private kitOf: string | null = null;
  /** How long to wait before asking the studio again for an artboard it did not answer about. */
  private waits = new Map<string, number>();
  /** What was wrong with those artboards before that. */
  private wrong = new Map<string, string>();
  private again = new Map<string, ReturnType<typeof setTimeout>>();
  /** What elements came to be called with each version of an artboard, by the version before it. */
  private steps = new Map<string, Map<number, Record<string, string>>>();

  /** Whether it shows a copy that is away from its project, where nothing can be changed. */
  readonly copy: boolean;
  /** Asks the person's name before their first comment, in a copy. */
  introduce?: (then: () => void) => void;
  readonly known: string;
  /** The page of a frame, in a copy. */
  readonly page?: string;

  constructor(
    readonly path: string,
    away?: {
      id: string;
      studio: Studio;
      connect: typeof connect;
      page: string;
      samples: Record<string, string>;
    },
  ) {
    this.copy = !!away;
    this.known = away ? `copy:${away.id}` : `design:${path}`;
    this.page = away?.page;
    this.studio = away?.studio ?? httpStudio(path);
    this.talk = new Talk(this);
    this.claudes = new Claudes(this, `design:${path}`);
    this.state.sampled = away ? away.samples : keptSamples(path);
    this.checks = new Checks(
      (measured) => this.check(measured),
      (id) => this.lookOf(id),
      () => {
        const { drawn } = this.state;
        return (findings) => this.found(findings, drawn);
      },
    );
    this.link = (away?.connect ?? connect)(`design:${path}`, {
      state: (connection) => this.set({ connection }),
      unsaved: (unsaved) => this.set({ unsaved }),
      opened: (doc, unsent) => this.opened(doc, unsent),
      claude: (claude) => {
        if (JSON.stringify(claude) !== JSON.stringify(this.state.claude)) this.set({ claude });
        this.talk.works(claude !== null);
        if (claude?.film) void this.recorder.asked(claude.film);
      },
    });
    this.desk = new KitDesk(this.studio, {
      kit: () => this.state.kit,
      reload: () => this.fetchKit(),
      tell: (note) => this.set({ note }),
      speak: (spoken) => this.set({ spoken }),
      step: this.stepBeside,
      settled: async () => {
        await this.saved();
        await this.fetchKit();
      },
    });
    void this.fetchKit();
    this.watch = setInterval(() => void this.lookAtKit(), LOOK_EVERY);
    addEventListener('pagehide', this.lastWords);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): State => this.state;
  set(patch: Partial<State>) {
    // Something else that is picked is no copy, even where it has the key that one had.
    if (patch.selection && this.copied) {
      if (JSON.stringify(patch.selection) !== JSON.stringify(this.copied.selection))
        this.copied = null;
    }
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
  close() {
    this.closed = true;
    this.later?.stop();
    this.lastWords();
    removeEventListener('pagehide', this.lastWords);
    clearInterval(this.watch);
    this.desk.close();
    this.player.stop();
    this.link.close();
    this.checks.close();
    this.claudes.close();
    this.undoing?.destroy();
  }

  /** Get the design's kit, asking again until the studio answers. */
  private async fetchKit() {
    const turn = ++this.kitTurn;
    this.asking = true;
    for (let wait = 1000; !this.closed && turn === this.kitTurn; wait = Math.min(2 * wait, 15000)) {
      try {
        const kit = await this.studio.kit();
        if (turn !== this.kitTurn) return;
        this.asking = false;
        this.takeKit(kit, turn);
        return;
      } catch (e) {
        // A kit that is known stays in use. Its design may still come back, so this goes on asking.
        const refused = e instanceof Refused ? e : null;
        if (!this.state.kit)
          this.set({
            problem: refused?.message ?? UNANSWERED,
            // What was wrong with it still is, for all that is known.
            unopened: refused ? refused.broken : this.state.unopened,
          });
        await new Promise((done) => setTimeout(done, wait));
      }
    }
  }

  private takeKit(kit: KitInfo, turn: number) {
    const old = this.state.kit;
    // A frame takes one kit's components for life, so with others every frame starts again. Other
    // colours and sizes only restyle it.
    const same = old?.id === kit.id && old.module === kit.module;
    this.set({
      kit,
      ...(same ? {} : { kitTurn: turn }),
      problem: null,
      ...(kit.problem && kit.problem !== old?.problem ? { note: kit.problem } : {}),
    });
    if (same) {
      this.restyle({ type: 'restyle', css: kit.css });
      // Given anew, so that what is measured from here on is of this kit.
      for (const id of this.started) this.tune(id);
    }
    for (const id of [...this.ready]) this.begin(id);
    this.review.refresh();
    this.checks.soon();
    this.player.refresh();
    this.widths.refresh();
  }

  /** Show the kit as its files are now, whoever changed them. */
  private async lookAtKit() {
    if (document.hidden || this.asking || !this.state.kit) return;
    const turn = this.kitTurn;
    try {
      const look = await this.studio.look();
      if (turn === this.kitTurn && look !== this.state.kit.look) await this.fetchKit();
    } catch {
      // The studio is away. It is asked again soon.
    }
  }

  /** Show a rule over the kit's styles on every artboard, or none. */
  tryStyles = (trial: string) => this.restyle({ type: 'restyle', trial });

  private restyle(message: ToFrame) {
    for (const id of this.started) this.post(id, message);
    this.review.restyle(message);
    this.player.restyle(message);
    this.widths.restyle(message);
  }

  /** Draw the design with another kit. */
  useKit = (kit: string) => {
    if (!this.guard()) return;
    this.person(() => this.link.doc.getMap('canvas').set('kit', JSON.stringify(kit)));
  };

  // The document.

  get doc(): Y.Doc {
    return this.link.doc;
  }

  /** Once the studio has every change made here. */
  async saved(): Promise<void> {
    // Back after a break, it is connected for a moment before what was not sent goes out again. So look
    // once more each time.
    while (!this.closed && this.state.connection !== 'connected') {
      await new Promise<void>((done) => {
        const stop = this.subscribe(() => {
          stop();
          done();
        });
      });
    }
  }

  /** Says whether it could be changed. */
  setTitle = (title: string): boolean => {
    if (!this.guard()) return false;
    this.person(() => this.doc.getMap('canvas').set('title', JSON.stringify(title)));
    this.set({ spoken: `The design is now called ${title}.` });
    return true;
  };

  setMode = (mode: Mode) => {
    if (!this.guard()) return;
    this.person(() => this.doc.getMap('canvas').set('mode', JSON.stringify(mode)));
  };

  /**
   * Move the design to another review state, or record a decision, as the person. That is no edit of
   * the design, so undo leaves it: the log says what was approved when. Words that were recorded are taken back
   * as anything else. Says whether it could be done.
   */
  decide = async (to: { state?: ReviewState; decision?: string }): Promise<boolean> => {
    const by = await this.talk.know();
    if (!this.guard()) return false;
    if (to.state) decide(this.doc, by, to);
    else this.person(() => decide(this.doc, by, to));
    this.set({ spoken: to.state ? `The design is now: ${stateName(to.state)}.` : 'Recorded.' });
    return true;
  };
  /** Write a decision anew, or with null take it out of the log. Says whether it could be done. */
  reword = (key: string, words: string | null): boolean => {
    if (!this.guard()) return false;
    this.person(() => reword(this.doc, key, words));
    if (words !== null) this.set({ spoken: 'Saved.' });
    else {
      const note = 'The decision is deleted.';
      this.set({ note, offer: { note, label: 'Undo', run: () => this.undo('undo') } });
    }
    return true;
  };

  private opened(doc: Y.Doc, unsent: Unsent | null) {
    if (this.state.canUndo) this.set({ forgot: true });
    this.undoing?.destroy();
    const undos = () =>
      this.set({ canUndo: undoing.canUndo || this.doing.size > 0, canRedo: undoing.canRedo });
    const changes = [
      'artboards',
      SOURCES,
      'canvas',
      'flows',
      'notes',
      'references',
      'tweaks',
      'decisions',
    ];
    const undoing = new Undoing(doc, [...changes, SUGGESTIONS], new Set([PERSON]), undos, stays);
    this.undoing = undoing;
    const read = (others = false) => {
      const more = this.state.design.artboards.length;
      const design = readDesign(doc);
      const here = new Set(design.artboards.map((a) => a.id));
      const { selection, design: old, retyping } = this.state;
      const kept = selection.artboards.filter((id) => here.has(id));
      const drawing = (d: Design, id: string) =>
        JSON.stringify([d.kit, d.artboards.find((a) => a.id === id)?.fidelity]);
      const tuned = (d: Design, id: string) => JSON.stringify(d.tweaks.get(id));
      const changed = design.artboards.filter((a) => drawing(old, a.id) !== drawing(design, a.id));
      const retuned = design.artboards.filter(
        (a) => !changed.includes(a) && tuned(old, a.id) !== tuned(design, a.id),
      );
      this.set({
        design,
        ...(retyping && !here.has(retyping.artboard) ? { retyping: null } : {}),
      });
      const cards = this.state.references.filter((id) =>
        design.references.some((r) => r.id === id),
      );
      if (cards.length < this.state.references.length) this.selectReferences(cards);
      if (kept.length < selection.artboards.length) {
        const was =
          kept.length === 0 && this.goingBack && this.cameFrom.get(selection.artboards[0]!);
        if (this.goingBack && kept.length === 0 && !was) this.deleted.push(selection.artboards);
        const there = was ? was.filter((id) => here.has(id)) : kept;
        this.select({ artboards: there, keys: kept.length > 0 ? selection.keys : [] });
        // In view again, since what was made can be far from what it was made of.
        if (was && there.length > 0) this.reveal();
      }
      // Those that were deleted are picked again when that is undone.
      const were = new Set(old.artboards.map((a) => a.id));
      const at = this.deleted.findLastIndex((ids) =>
        ids.every((id) => here.has(id) && !were.has(id)),
      );
      if (at >= 0) {
        const back = this.deleted.splice(at, 1)[0]!;
        const none = selection.artboards.length === 0 && this.state.references.length === 0;
        if (this.goingBack && none) {
          this.select({ artboards: back, keys: [] });
          this.reveal();
        }
      }
      if (this.kitOf !== null && this.kitOf !== design.kit) void this.fetchKit();
      this.kitOf = design.kit;
      for (const a of changed) this.send(a.id);
      for (const a of retuned) this.tune(a.id);
      for (const a of design.artboards) void this.compile(a.id);
      this.checks.soon();
      this.review.refresh();
      this.talk.refresh();
      this.player.refresh();
      this.widths.refresh();
      // While Claude draws the first screens, all of them stay in view, until the person moves it or
      // does something on the canvas, which must not jump.
      const busy =
        retyping || selection.artboards.length > 0 || this.drawing.getState().tool !== 'select';
      if (others && !busy && design.artboards.length > more && this.state.view === this.chosen)
        this.showWhole();
    };
    this.checks.forgotten();
    doc.on('update', (_: Uint8Array, __: unknown, ___: Y.Doc, by: Y.Transaction) => {
      if (this.link.doc === doc) read(!by.local);
    });
    if (!this.copy) this.claudes.follow(doc, undoing);
    read();
    undos();
    this.set({ synced: true });
    this.place();
    // Words that were typed while the canvas was away.
    const late = () => {
      for (const draft of this.drafts.values()) void this.keep(draft);
    };
    if (!unsent) return late();
    let whole = true;
    this.person(() => {
      whole = resend(doc, unsent);
    });
    late();
    if (!whole)
      this.set({
        note: 'Your last changes were lost: the connection dropped, and the design changed meanwhile.',
      });
  }

  get editable(): boolean {
    return (
      !this.copy && ['connected', 'saving'].includes(this.state.connection) && this.state.synced
    );
  }

  /**
   * Change the document as the person. Changes with the same `tag` undo as one when nothing else comes
   * between them and each is made `within` so many milliseconds of the last.
   */
  person(change: () => void, tag?: string, within = TOGETHER, by: unknown = PERSON) {
    this.claudes.touched();
    const now = Date.now();
    const again = tag && this.lastTag?.tag === tag && now - this.lastTag.at < within;
    if (!again) this.undoing?.stopCapturing();
    this.lastTag = tag ? { tag, at: now } : null;
    this.link.doc.transact(change, by);
    this.made += 1;
  }
  /** How many steps there were, without those that the engine works out. */
  private made = 0;

  guard(what?: 'talk'): boolean {
    if (this.copy) return what === 'talk' && this.state.synced;
    if (this.editable) return true;
    this.set({ note: awayNote(this.state.synced) });
    return false;
  }

  undo = (way: 'undo' | 'redo') => {
    if (!this.guard()) return;
    const { changing } = this.desk;
    if (changing) return void changing.then(() => this.undo(way));
    if (way === 'undo' && !this.state.canUndo && this.drafts.size === 0)
      return this.set({ forgot: false, ...(this.state.forgot && { note: FORGOT }) });
    this.copied = null;
    // Words that are on their way to the code are the last thing that was done.
    if (this.drafts.size > 0) {
      const kept = [...this.drafts.values()].map((draft) => this.keep(draft));
      void Promise.all(kept).then(() => this.drafts.size === 0 && this.undo(way));
      return;
    }
    // So is a change that the engine still works out, unless something was done after it. When nothing
    // comes of it, there is nothing to take back, except the step that it would have been a part of.
    const [last, was] = [...this.doing].pop() ?? [];
    if (last && was?.after === this.made) {
      void last.then((done) => void ((done || was.part) && this.claudes.byHand(way)));
      return;
    }
    void this.claudes.byHand(way);
  };
  /** Something was done to files beside the design, which undo takes back in its turn. Gives what takes it back
   * whenever that is asked for. */
  didBeside(undo: () => Promise<Beside>, redo: () => Promise<Beside>): () => void {
    const { undoing } = this;
    const step = this.beside(undo, redo);
    // The design can have been opened anew since, and knows no steps from before.
    return () =>
      void (step && undoing === this.undoing && undoing!.has(step)
        ? this.claudes.takeBeside(step, 'undo')
        : undo());
  }
  private beside(undo: () => Promise<Beside>, redo: () => Promise<Beside>) {
    this.claudes.touched();
    this.lastTag = null;
    this.made += 1;
    return this.undoing?.beside({ undo, redo });
  }
  /** The same for what has an undo of its own as well. Gives how to take the step there, or null when it is
   * not among those that can be taken that way. */
  private stepBeside = (undo: () => Promise<Beside>, redo: () => Promise<Beside>) => {
    const { undoing } = this;
    const step = this.beside(undo, redo);
    return (way: 'undo' | 'redo') =>
      step && undoing === this.undoing && undoing!.stands(step, way)
        ? this.claudes.takeBeside(step, way)
        : null;
  };
  /** The changes that are not in the code yet, with the steps that there were before each. */
  private doing = new Map<Promise<boolean>, { after: number; part: boolean }>();

  /** Take back or make again something that was done in this page, as a step of its own. */
  takeStep(take: () => boolean): boolean {
    this.undoing?.stopCapturing();
    this.lastTag = null;
    this.goingBack = true;
    try {
      return take();
    } finally {
      this.goingBack = false;
      this.neverBlank();
    }
  }
  /** Where the artboards are that are only suggested, but for one. */
  addedBoxes = (but?: string) =>
    this.state.design.suggestions
      .filter((s) => this.review.adds(s) && s.artboard !== but)
      .map((s) => boxOf(s.after!.board));
  /** What was taken back can have been all that was in view. */
  private neverBlank() {
    if (this.isBlank()) this.fit();
  }
  /** Whether there is something on the canvas, and none of it is in view. */
  isBlank(): boolean {
    const { design, view, window } = this.state;
    const boxes = [
      ...design.artboards.map(this.shownBox),
      ...design.references.map(boxOf),
      ...design.notes.map(boxOf),
      ...this.addedBoxes(),
    ];
    const all = { x: 0, y: 0, ...window };
    if (window.w === 0 || boxes.length === 0) return false;
    return !boxes.some((b) => meets(toScreen(view, b), all));
  }
  /** Where things are while they are dragged, for what shows it in numbers. */
  readonly dragged = new Dragged();

  /** Whether a step is being taken back or made again right now. */
  private goingBack = false;
  /** The artboards that were picked before one was made of them, by the one that was made. */
  private readonly cameFrom = new Map<string, string[]>();
  /** The artboards that went away while they were picked, together as they were, so that undo picks them again. */
  private readonly deleted: string[][] = [];
  private pickMade(made: string[], from: string[]) {
    for (const id of made) this.cameFrom.set(id, from);
    this.select({ artboards: made, keys: [] });
  }

  /** Whether every artboard still can be drawn with this code. One that cannot be now is no reason not to. */
  async draws(code: Map<string, string>): Promise<boolean> {
    const all = [...code].map(async ([id, source]) => {
      const { errors } = await this.studio.compile(id, source);
      return errors.length === 0 || !!this.state.drawn[id]?.errors.length;
    });
    return (await Promise.all(all)).every(Boolean);
  }

  // Artboards' code.

  /**
   * Bring an artboard's compiled code up to its source. When the studio does not answer, it is asked
   * again later, and what is drawn stays as it was.
   */
  private compile(id: string): Promise<void> {
    const running = this.compiling.get(id);
    if (running) return running;
    const now = () => sourceOf(this.link.doc, id)?.toString();
    const upToDate = () => {
      const ahead = this.ahead.get(id);
      this.ahead.delete(id);
      if (ahead && ahead.source === now()) this.take(id, ahead.source, ahead.next, ahead);
      return now() === undefined || now() === this.state.drawn[id]?.source;
    };
    const answered = (wrong?: string) => {
      this.wrong.delete(id);
      if (!this.waits.delete(id) || this.state.failed[id] !== UNANSWERED) return;
      const { [id]: _, ...failed } = this.state.failed;
      this.set({ failed: wrong === undefined ? failed : { ...failed, [id]: wrong } });
    };
    if (upToDate()) {
      const drawn = this.state.drawn[id];
      // Back to code that is drawn already, with whatever was wrong with it.
      if (this.waits.has(id) && drawn?.errors.length) this.askAgain(id, drawn.source);
      answered(this.wrong.get(id));
      return Promise.resolve();
    }
    const work = (async () => {
      try {
        while (!upToDate()) {
          const source = now()!;
          this.take(id, source, await this.studio.compile(id, source));
        }
        answered();
      } catch {
        const wait = this.waits.get(id) ?? 1000;
        this.waits.set(id, Math.min(2 * wait, 15000));
        const wrong = this.state.failed[id];
        if (wrong !== undefined && wrong !== UNANSWERED) this.wrong.set(id, wrong);
        this.set({ failed: { ...this.state.failed, [id]: UNANSWERED } });
        clearTimeout(this.again.get(id));
        const again = setTimeout(() => !this.closed && void this.compile(id), wait);
        this.again.set(id, again);
      }
    })().finally(() => this.compiling.delete(id));
    this.compiling.set(id, work);
    return work;
  }

  /**
   * Ask again about code that did not compile, without it having changed: it may name a file that is
   * only now being added.
   */
  private askAgain(id: string, source: string, wait = 2000) {
    clearTimeout(this.again.get(id));
    const still = () =>
      !this.closed &&
      this.state.drawn[id]?.source === source &&
      sourceOf(this.link.doc, id)?.toString() === source;
    const again = setTimeout(() => {
      if (!still()) return;
      void this.studio
        .compile(id, source)
        .catch(() => null)
        .then((next) => {
          if (!still()) return;
          const same =
            !next || JSON.stringify(next.errors) === JSON.stringify(this.state.drawn[id]!.errors);
          if (same) this.askAgain(id, source, Math.min(2 * wait, 30000));
          else this.take(id, source, next);
        });
    }, wait);
    this.again.set(id, again);
  }

  /** What the last edits made that picked it, with the code and what was picked before each. For what
   * was taken away, `made` is empty. */
  private readonly madeOf: Made[] = [];
  private remember(one: Made) {
    this.madeOf.push(one);
    if (this.madeOf.length > 50) this.madeOf.shift();
  }

  /** What the last edits called every element, so that taking them back and making them again knows each. */
  private readonly hops: {
    artboard: string;
    from: string;
    to: string;
    ids: Record<string, string>;
  }[] = [];
  /** Which element is which between two versions of the code that the edits of this page lead between. */
  private wentOver(artboard: string, from: string, to: string): Record<string, string> | null {
    const own = this.hops.filter((h) => h.artboard === artboard);
    /** The edits that lead from one version to the other. A step to undo can be several of them. */
    const path = (from: string, to: string) => {
      const steps: typeof own = [];
      let at = to;
      for (const hop of own.toReversed()) {
        if (hop.to !== at) continue;
        steps.unshift(hop);
        at = hop.from;
        if (at === from) return steps;
      }
      return null;
    };
    const join = (all: Record<string, string>[]) =>
      all.reduce((ids, next) =>
        Object.fromEntries(
          Object.entries(ids).flatMap(([was, is]) =>
            next[is] === undefined ? [] : [[was, next[is]]],
          ),
        ),
      );
    const on = path(from, to);
    if (on) return join(on.map((h) => h.ids));
    const back = path(to, from);
    const turned = (ids: Record<string, string>) =>
      Object.fromEntries(Object.entries(ids).map(([was, is]) => [is, was]));
    return back && join(back.toReversed().map((h) => turned(h.ids)));
  }

  /** What is picked again once the artboard that it is on has its code back. */
  private comesBack: { from: string; whose: string; was: Selection } | null = null;

  /** By artboard, a mark of the code that the ids of its elements are from. */
  private readonly named = new Map<string, string>();

  /** Show an artboard as it was compiled from `source`, and keep hold of what is picked on it. */
  private take(id: string, source: string, next: Compiled, by?: Pick<Ahead, 'ids' | 'made'>) {
    const before = this.state.drawn[id];
    const broken = next.errors.length > 0;
    const rev = before?.rev ?? 0;
    const drawn: Drawn = {
      ...next,
      // An artboard that does not compile stays as it last was, with the error beside it.
      code: broken ? (before?.code ?? '') : next.code,
      elements: broken ? (before?.elements ?? []) : next.elements,
      tweaks: broken ? (before?.tweaks ?? []) : next.tweaks,
      libraries: broken ? (before?.libraries ?? {}) : next.libraries,
      source,
      rev: rev + (broken ? 0 : 1),
    };
    this.set({ drawn: { ...this.state.drawn, [id]: drawn } });
    if (broken) {
      this.post(id, { type: 'settle' });
      this.askAgain(id, source);
      return;
    }
    this.named.set(id, markOf(source));
    if (before) {
      const ids =
        by?.ids ??
        this.wentOver(id, before.source, source) ??
        followed(before.elements, next.elements);
      if (by) {
        this.hops.push({ artboard: id, from: before.source, to: source, ids });
        if (this.hops.length > 100) this.hops.shift();
      }
      const steps = this.steps.get(id) ?? new Map<number, Record<string, string>>();
      this.steps.set(id, steps.set(rev, ids));
      // A drag that began a hundred versions ago has nothing left to hold on to.
      steps.delete(rev - 100);
      const { selection } = this.state;
      const undone = this.madeOf.findLast((m) => m.artboard === id && m.before === source);
      // A delete is taken back once. The code can come to be the same again for another reason.
      if (!by && undone?.made.length === 0) this.madeOf.splice(this.madeOf.indexOf(undone), 1);
      const gone =
        !by &&
        (undone?.made.length === 0
          ? selection.keys.length === 0 &&
            selection.artboards.length === 0 &&
            this.state.references.length === 0 &&
            // Something was taken from another artboard since, and the person goes on there.
            (this.takenFrom ?? id) === id
          : selection.keys.length > 0 &&
            selection.keys.every((key) => undone?.made.includes(idOf(key))));
      const again =
        !by &&
        this.madeOf.findLast(
          (m) => m.artboard === id && m.after === source && this.isPicked(m.was),
        );
      this.renamed(id, ids, by?.made ?? []);
      // Made again, it is what is picked, as when it was made.
      if (again) this.select({ artboards: [id], keys: again.made });
      // What was picked before it was made is picked again, as with every other step that is undone.
      if (gone && undone) {
        const { was, whose } = undone;
        if (undone.made.length > 0) undone.after = before.source;
        const from = was.artboards[0]!;
        // The other artboard may have its old code only after this one, and with it the old ids.
        if (whose === undefined || this.state.drawn[from]?.source === whose) this.select(was);
        else {
          this.select(NONE);
          this.comesBack = { from, whose, was };
        }
      }
    }
    const { comesBack: waits } = this;
    if (waits?.from === id && waits.whose === source) {
      this.comesBack = null;
      if (this.isPicked(NONE)) this.select(waits.was);
    }
    this.send(id);
    this.player.refresh();
    this.widths.refresh();
  }

  errorsOf(id: string): Diagnostic[] {
    const failed = this.state.failed[id];
    const errors = this.state.drawn[id]?.errors ?? [];
    return errors.length > 0 || !failed ? errors : [{ message: failed, line: 0, column: 0 }];
  }

  // Frames.

  attach(id: string, post: (message: ToFrame) => void): () => void {
    this.frames.set(id, post);
    return () => {
      if (this.frames.get(id) !== post) return;
      this.frames.delete(id);
      // What the frame was in the middle of went with it.
      this.words.delete(id);
      if (this.state.retyping?.artboard === id) this.set({ retyping: null });
      this.ready.delete(id);
      this.started.delete(id);
      this.wake();
    };
  }

  post(id: string, message: ToFrame) {
    this.frames.get(id)?.(message);
  }

  /** Give a frame that listens the kit, and then its artboard. */
  private begin(id: string) {
    const { kit } = this.state;
    if (!kit) {
      this.ready.add(id);
      return;
    }
    this.ready.delete(id);
    this.post(id, { type: 'kit', module: kit.module, css: kit.css });
    this.started.add(id);
    this.send(id);
    this.inspect();
    const { sought } = this.state;
    if (sought) this.post(id, { type: 'find', words: sought });
  }

  /** Give a frame its artboard. */
  private send(id: string) {
    const load = this.started.has(id) && this.loadOf(id);
    if (load) this.post(id, { ...load, turn: this.turnOf(id) });
  }

  /** An artboard as it is written now, for a frame to draw. Throws a sentence when that cannot be. */
  async readyToDraw(id: string): Promise<Extract<ToFrame, { type: 'load' }>> {
    // Claude may have added it a moment ago, and its change may still be on the way to this page.
    for (let n = 0; n < 50 && !sourceOf(this.link.doc, id); n++)
      await new Promise((done) => setTimeout(done, 100));
    await this.compile(id);
    const name = this.state.design.artboards.find((a) => a.id === id)?.name ?? id;
    const { source, errors } = this.state.drawn[id] ?? {};
    const load = this.loadOf(id);
    // What it throws while it runs is seen when it does, and the one on the canvas ran for longer.
    if (errors?.[0])
      throw new Error(
        `${name} cannot be drawn, because something in its code is wrong. Ask the AI to repair it.`,
        // For Claude, when it asked for the video.
        { cause: `Line ${errors[0].line}: ${errors[0].message}` },
      );
    if (!load || source !== sourceOf(this.link.doc, id)?.toString())
      throw new Error(`${name} cannot be drawn, because the canvas did not answer.`);
    return load;
  }

  /** An artboard as it is now, for a frame to draw, or null when it never compiled. */
  loadOf(id: string): Extract<ToFrame, { type: 'load' }> | null {
    const { drawn, design, dark } = this.state;
    const d = drawn[id];
    const artboard = design.artboards.find((a) => a.id === id);
    if (!d?.code || !artboard) return null;
    return {
      type: 'load',
      rev: d.rev,
      code: d.code,
      libraries: d.libraries,
      props: this.propsOf(id),
      sample: this.state.sampled[id],
      // The kit it is drawn with, which stands in when the design's own is not there.
      kit: this.state.kit?.id ?? design.kit,
      theme: dark ? 'dark' : 'light',
      wireframe: artboard.fidelity === 'wireframe',
    };
  }

  /** Note what a frame is given to draw. Null while that is something the person only tries or looks at. */
  private turnOf(id: string): number | null {
    const look = this.tried.has(id) || this.showsOther(id) ? null : this.lookOf(id);
    const turn = ++this.turns;
    this.looks.set(id, { turn, look });
    return look && turn;
  }

  /** How an artboard looks as its code now draws it, or null when that code does not compile. */
  private lookOf(id: string): Look | null {
    const { drawn, design, kit } = this.state;
    const [d, a] = [drawn[id], design.artboards.find((x) => x.id === id)];
    if (!d?.code || d.errors.length > 0 || !a || !kit) return null;
    return {
      source: d.source,
      width: a.width,
      height: a.height,
      fidelity: a.fidelity ?? 'full',
      tweaks: design.tweaks.get(id) ?? {},
      kit: design.kit,
      kit_look: kit.look,
    };
  }

  // What does not follow the kit.

  private async check(measured: Measured[]): Promise<Report> {
    const report = await this.studio.check(measured);
    const { kit } = this.state;
    const problem = report.problem ?? null;
    if (problem && problem !== this.kitProblem && problem !== kit?.problem)
      this.set({ note: problem });
    this.kitProblem = problem;
    return report;
  }

  private found(findings: Finding[], drawn: State['drawn']) {
    const found = Object.create(NOTHING) as State['found'];
    for (const f of findings) {
      // Code that does not compile is said beside the label already.
      if (!f.artboard || f.rule === 'broken-code') continue;
      const rev = drawn[f.artboard]?.rev ?? 0;
      (found[f.artboard] ??= { list: [], rev }).list.push(f);
    }
    for (const { list } of Object.values(found))
      list.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
    if (JSON.stringify(found) === JSON.stringify(this.state.found)) return;
    this.set({ found });
  }

  /** The link that a finding is about, when what it starts on is not there any more. */
  deadLink = (artboard: string, finding: Finding): { id: string; to: string } | null => {
    const flow =
      startOf(finding) !== undefined &&
      this.state.design.flows.find((f) => f.id === finding.flow && f.from.artboard === artboard);
    const to = flow && this.artboard(flow.to);
    return to ? { id: flow.id, to: to.name } : null;
  };

  /** Pick what a finding is about, and bring it into view. */
  goTo = (artboard: string, finding: Finding, rev: number) => {
    const key = finding.element ? this.now(artboard, finding.element, rev) : null;
    const there = key && (this.node(artboard, key) ?? this.element(artboard, key));
    this.select({ artboards: [artboard], keys: there ? [key] : [] });
    this.reveal();
  };

  /** Open what the check found on a picked artboard, or on the first that it found something on. */
  readFindings = () => {
    const picked = this.state.selection.artboards;
    const found = this.state.design.artboards.filter((a) => this.foundOn(a)?.list.length);
    const one = found.find((a) => picked.includes(a.id)) ?? found[0];
    if (!one) return this.set({ note: 'The check found nothing to look at.' });
    this.select({ artboards: [one.id], keys: [] });
    this.reveal();
    this.set({ reading: one.id });
  };

  // Tweaks.

  /** Values the person is trying out and has not let go of yet, by artboard. */
  private tried = new Map<string, Record<string, unknown>>();

  propsOf(id: string) {
    const { drawn, design } = this.state;
    const chosen = { ...design.tweaks.get(id), ...this.tried.get(id) };
    return propsOf(drawn[id]?.tweaks ?? [], chosen);
  }
  private tune(id: string) {
    const sample = this.state.sampled[id];
    if (this.started.has(id))
      this.post(id, { type: 'props', turn: this.turnOf(id), props: this.propsOf(id), sample });
    this.player.refresh();
    this.widths.refresh();
  }

  /** Show an artboard with a tweak at `value`, which nobody else sees yet. Null takes it back. */
  tryTweak = (id: string, name: string, value: TweakValue | null) => {
    const { [name]: was, ...others } = this.tried.get(id) ?? {};
    if (value === null && was === undefined) return;
    if (value !== null) this.tried.set(id, { ...others, [name]: value });
    else if (Object.keys(others).length > 0) this.tried.set(id, others);
    else this.tried.delete(id);
    this.tune(id);
  };

  /** Save the value of a tweak. Null, or its default, takes the choice away. */
  setTweak = (id: string, name: string, value: TweakValue | null) => {
    if (this.guard()) {
      const key = `${id}/${name}`;
      const tweak = tweaksOf(this.state.drawn[id]?.tweaks ?? []).find((t) => t.name === name);
      const map = this.link.doc.getMap('tweaks');
      const next = value === null || value === tweak?.value ? undefined : JSON.stringify(value);
      if (map.get(key) !== next)
        this.person(
          () => (next === undefined ? map.delete(key) : map.set(key, next)),
          `tweak ${key}`,
        );
    }
    this.tryTweak(id, name, null);
  };

  /** Put every tweak of an artboard back to its default. */
  resetTweaks = (id: string) => {
    if (!this.guard()) return;
    const map = this.link.doc.getMap('tweaks');
    this.person(() => {
      for (const key of [...map.keys()]) if (key.startsWith(`${id}/`)) map.delete(key);
    });
    this.set({ spoken: 'The tweaks are back to their defaults.' });
  };

  toggleDark = () => {
    this.set({ dark: !this.state.dark });
    for (const id of this.frames.keys()) this.send(id);
    this.review.refresh();
    this.player.refresh();
    this.widths.refresh();
  };

  heard(id: string, m: FromFrame) {
    const { drawn, layouts } = this.state;
    const rev = drawn[id]?.rev ?? 0;
    if (m.type === 'ready') {
      this.begin(id);
    } else if (m.type === 'asset') {
      this.giveFile(
        m,
        (answer) => this.post(id, answer),
        () => this.started.has(id),
      );
    } else if (m.type === 'layout') {
      // A layout of code that has since been edited names elements by ids they no longer have. While
      // words are typed the frame keeps the code it has, and they move what is around them.
      const typing = m.rev < rev && this.state.retyping?.artboard === id;
      if ((m.rev !== rev && !typing) || (!typing && m.rev < (layouts[id]?.rev ?? 0))) return;
      const { nodes: all, inspected: seen, has } = typing ? this.carriedOver(id, m) : m;
      const isText = (n: LaidOut) => this.editsOf(id, n.key) === 'words';
      const nodes = withRoom(withParts(all, this.elementsOf(id)), isText);
      // Only words that are typed over have the pointer, and what it does to them is not their look.
      const over = this.state.retyping?.artboard === id && layouts[id]?.rev === rev;
      const inspected = over
        ? seen.map((i) => layouts[id]!.inspected.find((was) => was.key === i.key) ?? i)
        : seen;
      this.set({ layouts: { ...layouts, [id]: { rev, nodes, inspected, has, height: m.height } } });
      this.reachDown(id);
      this.wake();
      this.prune(id);
      this.retell(id);
      if (this.later?.artboard === id) this.later.go();
    } else if (m.type === 'audit') {
      const given = this.looks.get(id);
      const a = this.state.design.artboards.find((x) => x.id === id);
      if (!given?.look || given.turn !== m.turn || !a) return;
      // While the artboard is being resized its frame is ahead of the design. What it measures then is
      // kept, and counts once the design has that size too.
      const near = (own: number, seen: number) => (Math.abs(own - seen) < 1 ? own : seen);
      // One that shows what is below its edge is checked as high as it is.
      const own = this.state.reach?.artboard === id ? a.height : near(a.height, m.height);
      const [width, height] = [near(a.width, m.width), own];
      const look = { ...given.look, width, height };
      this.checks.measured(id, look, m.drawn);
    } else if (m.type === 'loaded') {
      this.takeSamples(id, m.samples);
      this.redrawn(id);
      this.wrong.delete(id);
      if (this.state.failed[id]) {
        const { [id]: _, ...failed } = this.state.failed;
        this.set({ failed });
      }
    } else if (m.type === 'failed') {
      if (this.later?.artboard === id) this.later.stop();
      if (m.rev === rev) this.set({ failed: { ...this.state.failed, [id]: m.message } });
      this.wake();
    } else if (m.type === 'typing') this.typing(id, m);
    else if (m.type === 'retyped') this.retyped(id, m);
    else if (m.type === 'marking') {
      if (this.state.retyping?.artboard === id)
        this.set({ marking: m.box && { ...m.box, look: m.look } });
    } else if (m.type === 'lettered') this.lettered(id, m);
    else if (m.type === 'key') this.handed(m);
    else if (m.type === 'handed') this.handingUntil = 0;
    else if (m.type === 'beside') {
      // The keys that waited for this come from there next, whether or not it ends the words.
      this.handingUntil = performance.now() + HANDING;
      this.post(id, { type: 'beside' });
    }
  }

  /** A layout of older code, with the keys its elements have now. */
  private carriedOver(
    id: string,
    { rev, nodes, inspected, has }: Extract<FromFrame, { type: 'layout' }>,
  ) {
    const now = (key: string) => this.now(id, key, rev);
    return {
      nodes: nodes.flatMap((n) => {
        const key = now(n.key);
        return key ? [{ ...n, key, parent: n.parent === null ? null : now(n.parent) }] : [];
      }),
      inspected: inspected.flatMap((i) => {
        const key = now(i.key);
        return key ? [{ ...i, key }] : [];
      }),
      has: has && {
        ...has,
        found: has.found.flatMap((f) => {
          const key = now(f.key);
          return key ? [{ ...f, key }] : [];
        }),
      },
    };
  }

  /** Give a frame the file it asks for, for as long as it is `there`. */
  giveFile(
    ask: Extract<FromFrame, { type: 'asset' }>,
    post: (message: ToFrame) => void,
    there: () => boolean,
  ) {
    const { src, has } = ask;
    this.fileOf(src).then(
      ({ version, file }) => {
        if (version !== has) post({ type: 'asset', src, file, version });
      },
      // The studio is away: what shows stays, and it is asked again.
      () => setTimeout(() => there() && this.giveFile(ask, post, there), 3000),
    );
  }

  /** One of the design's files as it is now. Frames that ask at the same time share one answer. */
  private fileOf(src: string): Promise<{ version: number; file: Blob | null }> {
    const last = this.files.get(src);
    if (last && Date.now() - last.at < 1000) return last.now;
    const now = (async () => {
      const before = await last?.now.catch(() => null);
      const file = await this.studio.asset(src);
      if (!file) return { version: 0, file };
      const bytes = new Uint8Array(await file.arrayBuffer());
      const old = before?.file && new Uint8Array(await before.file.arrayBuffer());
      if (old && old.length === bytes.length && old.every((b, i) => b === bytes[i])) return before;
      return { version: ++this.versions, file };
    })();
    this.files.set(src, { at: Date.now(), now });
    return now;
  }
  private versions = 0;

  /** Drop picked elements that are gone. One that is in the code but draws nothing itself can stay. */
  private prune(id: string) {
    const { selection, layouts } = this.state;
    if (selection.artboards[0] !== id || selection.keys.length === 0) return;
    const there = new Set(layouts[id]?.nodes.map((n) => n.key));
    const keys = selection.keys.filter(
      (k) => there.has(k) || !!(k === idOf(k) && this.element(id, k)),
    );
    if (keys.length === selection.keys.length) return;
    if (keys.length > 0) return this.select({ artboards: [id], keys });
    // Not the whole artboard, which the next key would then move or delete.
    this.select(NONE);
    this.takenFrom = id;
    this.emptiedAt = null;
  }

  // What is selected.

  select = (selection: Selection) => {
    if (this.state.link) this.set({ link: null });
    this.takenFrom = null;
    // A note is picked by having the keyboard, which goes on to what is picked now.
    if (selection.artboards.length > 0 && this.drawing.getState().noted !== null) {
      this.drawing.pickNote(null);
      this.focusCanvas();
    }
    const old = this.state.selection;
    if (
      this.state.references.length === 0 &&
      old.artboards.join() === selection.artboards.join() &&
      old.keys.join() === selection.keys.join()
    ) {
      if (this.state.reach && selection.keys.length === 0) this.set({ reach: null });
      return;
    }
    // What is picked is in the artboard as it is now, so that is what shows.
    if (selection.keys.length > 0) this.review.uncover(selection.artboards[0]!);
    this.set({ selection, references: [] });
    const { reach } = this.state;
    if (reach && (selection.keys.length === 0 || selection.artboards[0] !== reach.artboard))
      this.set({ reach: null });
    const { note, offer } = this.state;
    if (offer?.picked && offer.note === note) this.set({ note: null, offer: null });
    this.review.cover();
    this.inspect();
    this.tell();
  };

  /** Pick nothing, but go on with that artboard, which shows as much as it did. */
  letGo(artboard: string) {
    const { reach } = this.state;
    this.select(NONE);
    if (reach?.artboard === artboard) this.set({ reach });
    this.takenFrom = artboard;
    this.emptiedAt = null;
  }

  /** What Claude was last told of the copies that are picked. */
  private toldCopies = '{}';

  /** Tell Claude what is picked. */
  private tell(still = false) {
    const { artboards, keys } = this.state.selection;
    const copies = this.copiesIn(artboards[0], keys);
    this.toldCopies = JSON.stringify(copies);
    this.link.share(
      {
        artboard: artboards.length === 1 ? artboards[0]! : null,
        elements: [...new Set(keys.map(idOf))],
        ...copies,
      },
      still,
    );
  }

  /** Tell it again when the list that they are in has changed. */
  private retell(id: string) {
    const { artboards, keys } = this.state.selection;
    if (keys.length === 0 || artboards[0] !== id) return;
    if (JSON.stringify(this.copiesIn(id, keys)) !== this.toldCopies) this.tell(true);
  }

  selectReferences = (references: string[]) => {
    this.takenFrom = null;
    this.set({ selection: NONE, references, link: null, reach: null });
    this.review.cover();
    this.inspect();
    this.link.share({ artboard: null, elements: [], references });
  };

  /** Look for words in every artboard, or for none. What has them comes with the layouts. */
  seek = (words: string) => {
    if (words === this.state.sought) return;
    this.set({ sought: words });
    for (const id of this.frames.keys()) this.post(id, { type: 'find', words });
    this.review.seek(words);
  };

  /** Every artboard as it shows: as it is now, or as a suggestion would have it. */
  grounds(): Searched[] {
    const { design, layouts, previews } = this.state;
    const suggested = (s: Suggestion): Searched => {
      const preview = previews[s.id];
      return {
        id: `suggestion ${s.id}`,
        suggestion: s.id,
        artboard: s.artboard,
        name: this.review.nameOf(s),
        box: this.review.boxOf(s)!,
        layout: preview?.loaded ? { nodes: preview.nodes, has: preview.has } : undefined,
        broken: !!this.review.blocked(s),
      };
    };
    return [
      ...design.artboards.map((a): Searched => {
        const over = this.review.covering(a.id);
        // One that takes the artboard away has nothing of its own to show.
        if (over?.after) return suggested(over);
        return {
          id: a.id,
          suggestion: null,
          artboard: a.id,
          name: a.name,
          box: boxOf(a),
          layout: Object.hasOwn(layouts, a.id) ? layouts[a.id] : undefined,
          broken: this.errorsOf(a.id).length > 0,
        };
      }),
      ...design.suggestions.filter((s) => this.review.adds(s)).map(suggested),
    ];
  }

  /** Pick what has the words, and bring them into view at a size that can be read. */
  show = (hit: Hit) => {
    const { design, window } = this.state;
    const grounds = this.grounds();
    const box = placeOf(grounds, design.notes, hit);
    if (!box) return;
    if ('note' in hit) this.select(NONE);
    else {
      const on = grounds.find((g) => g.id === hit.on)!;
      const s = this.review.find(on.suggestion);
      // What is only suggested cannot be picked by itself.
      if (s) this.review.pick(s);
      else this.select({ artboards: [on.artboard], keys: hit.key === null ? [] : [hit.key] });
    }
    const { view } = this.state;
    const size = { ...window, h: window.h - DOCK };
    // An artboard is found by its name, which can be read at any size.
    const small = view.zoom < SMALL && !('key' in hit && hit.key === null);
    // Clear of the bar with the words and that of the selection, which lie over the top of the canvas.
    this.look(small ? fitted(box, size, 1) : revealed(view, box, window, 112));
  };

  private inspect() {
    const { selection } = this.state;
    for (const id of this.frames.keys())
      this.post(id, {
        type: 'inspect',
        keys: selection.artboards[0] === id ? this.asked(id) : [],
      });
  }
  /** What is asked about on the picked artboard: the picked elements, or what holds everything on it. */
  private asked(id: string): string[] {
    const { artboards, keys } = this.state.selection;
    if (keys.length > 0 || artboards.length !== 1) return keys;
    return [this.backOf(id) ?? []].flat();
  }

  /** The one artboard the selection is in, or null. */
  get current(): Artboard | null {
    const { selection, design } = this.state;
    if (selection.artboards.length !== 1) return null;
    return design.artboards.find((a) => a.id === selection.artboards[0]) ?? null;
  }

  node = (artboard: string, key: string): LaidOut | undefined =>
    this.state.layouts[artboard]?.nodes.find((n) => n.key === key);
  /** With the data of the set of sample data that is shown, or of another one. */
  element = (
    artboard: string,
    key: string,
    sample = sampleOf(this.state, artboard),
  ): SourceElement | undefined => {
    const e = this.state.drawn[artboard]?.elements.find((e) => e.id === idOf(key));
    return e && withSample(e, sample);
  };

  /** Tell what is picked now, for whoever does not see it. */
  tellPicked() {
    const { artboards, keys } = this.state.selection;
    const [on] = artboards;
    const [key] = keys;
    const called = on && key ? this.called(on, idOf(key)) : null;
    const spoken = called
      ? `${called.name}${called.words ? `: ${called.words}` : ''}`
      : on
        ? `${this.artboard(on)?.name ?? 'Artboard'}, artboard`
        : 'Nothing is picked.';
    this.set({ spoken });
  }

  /** What people call an element: what it is, and the words it is known by. */
  called(artboard: string, key: string): (Kind & { words: string }) | null {
    const e = this.element(artboard, key);
    if (!e) return null;
    const all = this.state.drawn[artboard]!.elements;
    const inside = insideOf(all);
    return { ...kindOf(e, inside(e.id), outermostOf(all)?.id === e.id), words: wordsOf(e, inside) };
  }

  /** The picked elements that can be changed: the ones in the code, once each, outermost first. */
  picked(
    selection = this.state.selection,
  ): { artboard: string; nodes: LaidOut[]; elements: SourceElement[] } | null {
    const artboard = selection.artboards[0];
    if (!artboard || selection.keys.length === 0) return null;
    const nodes = selection.keys.flatMap((k) => this.node(artboard, k) ?? []);
    const elements = [...new Set(selection.keys.map(idOf))].flatMap(
      (id) => this.element(artboard, id) ?? [],
    );
    return { artboard, nodes, elements };
  }

  /** The picked elements that are not inside another picked one. */
  outermost(selection = this.state.selection): SourceElement[] {
    const { artboard, elements = [] } = this.picked(selection) ?? {};
    const ids = new Set(elements.map((e) => e.id));
    const inside = (e: SourceElement): boolean => {
      const parent = e.parent && artboard ? this.element(artboard, e.parent) : undefined;
      return !!parent && (ids.has(parent.id) || inside(parent));
    };
    return elements.filter((e) => !inside(e));
  }

  /** All that is picked, in the order of the code, without what is in something else that is picked. Two copies
   * of one element are one in the code. */
  outermostNodes(selection = this.state.selection): LaidOut[] {
    const { artboard, nodes = [] } = this.picked(selection) ?? {};
    if (!artboard) return [];
    const elements = this.state.drawn[artboard]?.elements ?? [];
    const outer = new Set(this.outermost(selection).map((e) => e.id));
    return elements
      .filter((e) => outer.has(e.id))
      .flatMap((e) => nodes.find((n) => idOf(n.key) === e.id) ?? []);
  }

  /** The picked elements that are placed freely, without the ones that move along with another. */
  freeNodes(selection = this.state.selection): LaidOut[] {
    const { artboard, nodes = [] } = this.picked(selection) ?? {};
    const keys = new Set(nodes.map((n) => n.key));
    const carried = (n: LaidOut): boolean => {
      const parent = n.parent !== null && artboard ? this.node(artboard, n.parent) : undefined;
      return !!parent && (keys.has(parent.key) || carried(parent));
    };
    return nodes.filter((n) => n.free && !carried(n));
  }

  /**
   * What is picked now, to be asked for later: an edit may wait its turn, and by then the person may
   * have picked something else. Elements are followed to the keys they have by then.
   */
  hold(): () => Selection {
    const { artboards, keys } = this.state.selection;
    const [artboard = ''] = artboards;
    const rev = this.revOf(artboard);
    return () => ({ artboards, keys: keys.flatMap((k) => this.now(artboard, k, rev) ?? []) });
  }
  private isPicked(selection: Selection): boolean {
    const now = this.state.selection;
    return (
      JSON.stringify([now.artboards, now.keys]) ===
      JSON.stringify([selection.artboards, selection.keys])
    );
  }

  // Edits to an artboard's code.

  /**
   * Edit an artboard's code. Edits to one artboard wait for each other, and `make` is asked for its
   * ops only once the ones before it are in, so it always speaks of elements as they are now.
   */
  edit(
    artboard: string,
    make: () => Op[] | null,
    /**
     * `select` picks what the edit makes, if this is still what is picked. A `quiet` one changes nothing
     * the person would see, so it is no step to undo. `made` hears the ids of what it made.
     */
    {
      tag,
      select,
      quiet,
      made,
      typed,
      refused,
      links,
    }: {
      /** Edits after each other with the same one undo as one. Asked for once it is this one's turn. */
      tag?: string | (() => string | undefined);
      select?: () => Selection;
      quiet?: boolean;
      made?: (ids: string[]) => void;
      /** It is one of many while words are typed, which undo as one. */
      typed?: boolean;
      /** The code does not allow it, so that trying again is of no use. */
      refused?: () => void;
      /** The links that what each op makes gets. By itself what it copies on this artboard keeps its own. */
      links?: () => Carried[][];
    } = {},
  ): Promise<boolean> {
    if (!this.guard()) {
      this.post(artboard, { type: 'settle' });
      this.post(artboard, { type: 'unretype' });
      return Promise.resolve(false);
    }
    const { note } = this.state;
    let grow: (() => Promise<void>) | undefined;
    const done = this.inTurn(artboard, async () => {
      try {
        const source = this.state.drawn[artboard]?.source;
        const wrote = await this.write(
          artboard,
          make,
          tag,
          select,
          quiet,
          made,
          typed,
          refused,
          links,
          (more) => (grow = more),
        );
        // What was said before it is over now. What was said since is not, nor when nothing changed.
        if (wrote && this.state.note === note && this.state.drawn[artboard]?.source !== source)
          this.set({ note: null });
        return wrote;
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        this.set({ note: `Nothing changed: ${why}` });
        this.post(artboard, { type: 'settle' });
        return false;
      }
    });
    if (quiet) return done;
    // Ahead of the next edit, so that this one's own room is known.
    if (!typed) void this.inTurn(artboard, async () => grow?.());
    this.doing.set(done, { after: this.made, part: !!typed });
    if (!this.state.canUndo) this.set({ canUndo: true });
    return done.finally(() => {
      this.doing.delete(done);
      if (this.doing.size === 0) this.set({ canUndo: !!this.undoing?.canUndo });
    });
  }

  /** Do something to an artboard once the edits before it are in. It must not fail. */
  inTurn<T>(artboard: string, work: () => Promise<T>): Promise<T> {
    const done = (this.queues.get(artboard) ?? Promise.resolve()).then(work);
    this.queues.set(artboard, done);
    return done;
  }

  /** Make a whole artboard what `to` says, or take it away, together with what `also` changes. */
  replace(
    id: string,
    to: Whole | null,
    how: {
      tag?: string;
      drawn: Compiled | null;
      ids: Record<string, string>;
      accepted?: Accepted;
    },
    also: () => void,
  ) {
    const { tag, drawn, ids, accepted } = how;
    if (to && drawn) this.ahead.set(id, { source: to.source, next: drawn, ids, made: [] });
    this.person(
      () => {
        putArtboard(this.doc, id, to);
        also();
      },
      tag,
      Infinity,
      accepted,
    );
  }

  /** Whether the frame has said where everything is in the code as it is now, or never will. */
  private isLaidOut(id: string) {
    const { drawn, layouts, failed } = this.state;
    return !this.started.has(id) || !!failed[id] || layouts[id]?.rev === drawn[id]?.rev;
  }

  /** Whether edits are still worked out, or the artboard they are on is not laid out yet. */
  onItsWay = () =>
    this.doing.size > 0 || this.state.selection.artboards.some((id) => !this.isLaidOut(id));

  /** Wait until the frame has said where everything is in the code as it is now. */
  async settled(id: string) {
    const since = Date.now();
    // A busy computer can take a while, and an edit worked out from an older layout can be wrong or lost.
    // While words are open, the frame may hold back the code it was given, and say nothing of it.
    const until = () => since + (this.state.retyping?.artboard === id ? 500 : 5000);
    // A frame that does not answer in time is not waited for; the edit goes by what is known.
    while (!this.isLaidOut(id) && Date.now() < until())
      await new Promise<void>((done) => {
        this.laidOut.push(done);
        setTimeout(done, Math.min(250, Math.max(0, until() - Date.now())));
      });
  }
  /** Let those who wait for a layout look again. */
  private wake() {
    for (const fn of this.laidOut.splice(0)) fn();
  }

  /** Leaves out styles for components that take none, which would be in the code and change nothing, and says so. */
  private withoutLost(artboard: string, ops: Op[] | null): Op[] | null {
    const lost = (op: Op) =>
      op.op === 'setStyle' &&
      Object.values(op.style).some((value) => value !== null) &&
      !!this.node(artboard, op.id)?.fixed;
    const [one, ...more] = ops?.filter(lost) ?? [];
    if (!ops || !one || !('id' in one)) return ops;
    const e = this.element(artboard, one.id)!;
    const name = kindOf(e).name;
    // Without its place, what goes elsewhere would lie where nobody put it.
    const goes = (op: Op) =>
      (op.op === 'move' && !!op.parent && this.node(artboard, op.id)?.fixed) ||
      (op.op === 'group' && op.ids.some((id) => this.node(artboard, id)?.fixed));
    if (ops.some(goes)) {
      this.fixed(
        `“${name}” takes no place of its own, so it cannot lie freely. Put it in a box, or ask the AI.`,
      );
      return null;
    }
    const inside = this.elementsOf(artboard).some((x) => x.component === e.name);
    this.fixed(
      `${more.length > 0 ? 'Some of these components decide their' : `“${name}” decides its`} own size and look. ${inside ? 'Change what is in it, or ask the AI.' : 'The AI can change that in its code.'}`,
    );
    return ops.filter((op) => !lost(op));
  }

  /** How often something was added by an edit that has no tag of its own. */
  private adding = 0;
  private async write(
    artboard: string,
    make: () => Op[] | null,
    tag?: string | (() => string | undefined),
    select?: () => Selection,
    quiet = false,
    heard?: (ids: string[]) => void,
    typed = false,
    refused?: () => void,
    links?: () => Carried[][],
    grows?: (more: () => Promise<void>) => void,
  ): Promise<boolean> {
    // Someone else may change the code while the studio works out the edit; then it is asked again.
    for (let tries = 0; tries < 4; tries++) {
      await this.compile(artboard);
      const { doc } = this.link;
      const text = sourceOf(doc, artboard);
      if (text && text.toString() !== this.state.drawn[artboard]?.source) {
        // Changed again meanwhile, or the studio did not answer.
        if (this.waits.has(artboard)) throw new Error('the canvas did not answer.');
        continue;
      }
      // While words are typed the frame holds back what it was given, and says nothing of it.
      if (!typed) await this.settled(artboard);
      const ops = this.withoutLost(artboard, make());
      if (!text || !ops || ops.length === 0) {
        this.post(artboard, { type: 'settle' });
        return false;
      }
      const source = text.toString();
      const adds = !typed && !quiet && ops.some(({ op }) => ADDS.has(op));
      const own = typeof tag === 'function' ? tag() : tag;
      const as = own ?? (adds ? `add ${++this.adding}` : undefined);
      const below = this.belowEdge(artboard);
      const answer = await this.studio.edit(artboard, source, ops);
      if (!answer.ok) {
        refused?.();
        if (answer.reason === 'placement')
          this.fixed('Code decides where this is and how often, so that has to change there.');
        else this.set({ note: answer.message });
        this.post(artboard, { type: 'settle' });
        this.post(artboard, { type: 'unretype' });
        return false;
      }
      // Copies lead where what they are copies of does.
      const given = ops.find((op) => op.op === 'paste')?.source;
      const copied = (op: Op) =>
        op.op === 'duplicate' || (op.op === 'paste' && given === source)
          ? this.linksOf(artboard, op.id)
          : [];
      const { edited: result, flows } = await this.withLinks(
        artboard,
        answer,
        links?.() ?? ops.map(copied),
      );
      const next =
        result.source === source ? null : await this.studio.compile(artboard, result.source);
      if (this.link.doc !== doc || text.toString() !== source) continue;
      if (!this.editable) break;
      // What is taken away takes its links along.
      const lost = this.state.design.flows.filter(
        ({ from }) =>
          from.artboard === artboard &&
          from.element !== undefined &&
          this.element(artboard, from.element) &&
          !result.ids[from.element],
      );
      if (result.source === source) this.post(artboard, { type: 'settle' });
      const was = select?.();
      const made = was && this.isPicked(was) ? result.created.filter((id) => id !== null) : [];
      if (was && was.keys.length > 0 && made.length > 0) {
        this.remember({ artboard, before: source, made, was });
      }
      if (next) this.ahead.set(artboard, { source: result.source, next, ids: result.ids, made });
      if (quiet) this.quietly(artboard, text, result.source);
      else {
        this.person(
          () => {
            rewrite(text, result.source);
            addLinks(doc, flows);
            for (const { id } of lost) doc.getMap('flows').delete(id);
          },
          as,
          typed ? Infinity : undefined,
        );
        this.made -= 1;
      }
      await this.compile(artboard);
      const ids = result.created.filter((id) => id !== null);
      if (adds) grows?.(() => this.growWith(artboard, ids, below, as!));
      heard?.(ids);
      return true;
    }
    this.set({ note: 'Nothing changed: the artboard was being changed at the same time.' });
    this.post(artboard, { type: 'settle' });
    return false;
  }

  /** An element with all that is in it, in the order of the code. */
  private treeOf = (elements: SourceElement[], id: string): string[] => [
    id,
    ...elements.flatMap((e) => (e.parent === id ? this.treeOf(elements, e.id) : [])),
  ];

  /** The links that lead out of an element and of what is in it, for a copy of it. */
  linksOf(artboard: string, id: string): Carried[] {
    const { flows, artboards } = this.state.design;
    const there = this.treeOf(this.elementsOf(artboard), id);
    return linksFrom(flows, artboards, artboard).flatMap(({ id: _, from, ...link }) => {
      const at = from.element === undefined ? -1 : there.indexOf(from.element);
      return at < 0 ? [] : [{ at, link }];
    });
  }

  /** Give what `edited` made the links of what it was made from. Their ids are written into the code first,
   * so that they last. */
  private async withLinks(
    artboard: string,
    edited: Extract<EditResult, { ok: true }>,
    links: Carried[][],
  ) {
    const none = { edited, flows: [] as Omit<Flow, 'id'>[] };
    if (!links.some((l, i) => l.length > 0 && edited.created[i])) return none;
    const { elements } = await this.studio.compile(artboard, edited.source);
    const { artboards } = this.state.design;
    const wanted = links.flatMap((list, i) => {
      const id = edited.created[i];
      const there = id ? this.treeOf(elements, id) : [];
      return list.flatMap(({ at, link }) => {
        const to = link.to !== artboard && artboards.some((a) => a.id === link.to);
        return there[at] !== undefined && to ? [{ id: there[at], link }] : [];
      });
    });
    if (wanted.length === 0) return none;
    const ids = [...new Set(wanted.map((w) => w.id))];
    const pins = ids.map((id): Op => ({ op: 'pin', id }));
    const pinned = await this.studio.edit(artboard, edited.source, pins);
    if (!pinned.ok) return none;
    const now = (id: string) => pinned.ids[id] ?? id;
    return {
      edited: {
        ...edited,
        source: pinned.source,
        ids: Object.fromEntries(Object.entries(edited.ids).map(([was, id]) => [was, now(id)])),
        created: edited.created.map((id) => id && now(id)),
      },
      flows: wanted.map(({ id, link }) => ({ ...link, from: { artboard, element: now(id) } })),
    };
  }

  /** Write an id into the code as no step of its own to undo. It goes away with the element it is on. */
  private quietly(artboard: string, text: Y.Text, next: string) {
    const now = text.toString();
    this.doc.transact(() => rewrite(text, next));
    this.undoing?.woven(artboard, now, next);
  }

  /** The version of an artboard that its elements' keys now go by. */
  revOf = (artboard: string): number => this.state.drawn[artboard]?.rev ?? 0;

  /** The key an element has now that had `key` in version `rev`, or null when it is gone. */
  now = (artboard: string, key: string, rev: number): string | null => {
    let at = key;
    for (let r = rev; r < this.revOf(artboard); r++) {
      const ids = this.steps.get(artboard)?.get(r);
      const next = ids && keyIn(ids, at);
      if (!next) return null;
      at = next[0]!;
    }
    return at;
  };

  /** Follow elements to the ids they have after an edit, in the selection and the last layout. */
  private renamed(artboard: string, ids: Record<string, string>, made: string[]) {
    const follow = (key: string): string[] => keyIn(ids, key) ?? [];
    const { layouts, selection, hovered, naming } = this.state;
    const layout = layouts[artboard];
    const patch: Partial<State> = {};
    if (layout) {
      const nodes = layout.nodes.flatMap((n) =>
        follow(n.key).map((key) => ({
          ...n,
          key,
          parent: n.parent === null ? null : (follow(n.parent)[0] ?? null),
        })),
      );
      const inspected = layout.inspected.flatMap((i) =>
        follow(i.key).map((key) => ({ ...i, key })),
      );
      const has = layout.has && {
        ...layout.has,
        found: layout.has.found.flatMap((f) => follow(f.key).map((key) => ({ ...f, key }))),
      };
      patch.layouts = { ...layouts, [artboard]: { ...layout, nodes, inspected, has } };
    }
    if (hovered?.artboard === artboard) patch.hovered = null;
    // Its row is another one now, which goes on with what is typed.
    if (naming?.artboard === artboard) {
      // Without an id it is the artboard itself.
      const id = naming.id && follow(naming.id)[0];
      patch.naming = id === undefined ? null : { ...naming, id };
    }
    this.set(patch);
    if (selection.artboards[0] !== artboard) return;
    const { note, offer } = this.state;
    const keys = made.length > 0 ? made : selection.keys.flatMap(follow);
    if (keys.length === 0 && selection.keys.length > 0) {
      // Not the whole artboard, which the next key would then move or delete.
      this.select(NONE);
      this.takenFrom = artboard;
      this.emptiedAt = null;
      return;
    }
    this.select({ artboards: [artboard], keys });
    // The same is picked under another name, so what was said of it still holds.
    if (made.length === 0 && keys.length > 0) this.set({ note, offer });
  }

  /** Write styles on the picked elements, the same on all or for each by its id. */
  style = (style: StyleValues | ((id: string) => StyleValues), tag?: string) => {
    const picked = this.picked();
    if (!picked) return;
    const held = this.hold();
    void this.edit(
      picked.artboard,
      () =>
        this.picked(held())?.elements.flatMap((e): Op[] => {
          const own = typeof style === 'function' ? style(e.id) : style;
          const all = this.state.drawn[picked.artboard]?.elements ?? [];
          const fit = SHOWS.test(Object.keys(own).join()) && this.asLarge(picked.artboard, e.id);
          return [
            ...(fit ? fit.inside : []),
            { op: 'setStyle', id: e.id, style: fit ? { ...fit.own, ...own } : own },
            ...evened(e, all, own),
          ];
        }) ?? null,
      { tag: tag && `${tag} ${picked.elements.map((e) => e.id).join()}` },
    );
  };

  /** The artboard on which styles are tried. */
  private trying: string | null = null;

  /** Show styles on the picked elements before they are written, or take them off again. */
  tryLook = (styles: Record<string, string> | ((id: string) => Record<string, string>) | null) => {
    // By then something else can be picked.
    const { trying } = this;
    this.trying = null;
    if (!styles) {
      if (trying) this.post(trying, { type: 'settle' });
      return;
    }
    const picked = this.picked();
    if (!picked) return;
    this.trying = picked.artboard;
    const all = Object.fromEntries(
      picked.nodes.map((n) => [n.key, typeof styles === 'function' ? styles(idOf(n.key)) : styles]),
    );
    this.post(picked.artboard, { type: 'preview', styles: all });
  };

  /** Give the picked elements a text size or a space: a value of the kit, a number of pixels, or null. */
  setLength = (style: LengthStyle, to: string | number | null) => {
    const picked = this.picked();
    if (!picked) return;
    const held = this.hold();
    void this.edit(
      picked.artboard,
      () =>
        this.picked(held())?.elements.flatMap((e) => lengthOps(this.state.kit, e, style, to)) ??
        null,
    );
  };

  /** Change data of the element that is picked where it is written, in one step to undo. */
  setData = (
    /** Called with what the props are by then. Null changes nothing. */
    change: (now: (prop: string) => Data | undefined) => Record<string, Data> | null,
    tag?: string,
  ): Promise<boolean> => {
    const picked = this.picked();
    if (!picked) return Promise.resolve(false);
    const held = this.hold();
    return this.edit(
      picked.artboard,
      () => {
        const { artboards, keys } = held();
        const key = keys[0];
        const e = this.picked({ artboards, keys })?.elements[0];
        if (!e || !key) return null;
        const { copy: at, copies } = this.copyOf(artboards[0]!, key);
        const to = change((prop) => propData(e, prop, at, copies));
        if (!to) return null;
        return Object.entries(to).map(([prop, value]) => {
          const datum = e.data?.find((d) => d.prop === prop);
          const copy = datum?.each ? { copy: at } : {};
          return { op: 'setData', id: e.id, prop, ...copy, sample: datum?.sample, value };
        });
      },
      tag ? { tag } : {},
    );
  };

  setProp = (name: string, value: string | number | boolean | null) => {
    const picked = this.picked();
    if (!picked) return;
    const held = this.hold();
    void this.edit(
      picked.artboard,
      () =>
        this.picked(held())?.elements.map((e) => ({ op: 'setProp', id: e.id, name, value })) ??
        null,
    );
  };

  nameArtboard = (artboard: string, name: string) => {
    this.set({ naming: null });
    this.changeArtboard(artboard, { name });
  };

  /** Give a layer a name of its own, or take it back with nothing. */
  nameLayer = (artboard: string, id: string, name: string) => {
    this.set({ naming: null });
    const rev = this.revOf(artboard);
    void this.edit(artboard, () => [
      { op: 'setProp', id: this.now(artboard, id, rev) ?? id, name: NAME, value: name || null },
    ]);
  };

  /**
   * The style that puts a free element at a place. Anchors on the other sides would fight it. Near the edge
   * of what they are in, words without a width would break, and so they get one. `anew` is for a place in
   * something else, where nobody knows yet how much room there is.
   */
  private at(
    e: SourceElement | undefined,
    p: Partial<Point>,
    { hugs, at }: LaidOut,
    anew = false,
  ): StyleValues {
    const kept =
      hugs &&
      p.x !== undefined &&
      (anew || hugs.width !== 'max-content' || p.x - (at?.x ?? 0) > hugs.room);
    return {
      ...(kept ? { width: hugs.width } : {}),
      ...(p.x !== undefined ? { left: px(p.x), ...(e?.style.right ? { right: null } : {}) } : {}),
      ...(p.y !== undefined ? { top: px(p.y), ...(e?.style.bottom ? { bottom: null } : {}) } : {}),
    };
  }

  /** Where a free element is now: as its code says, or else as it is laid out. */
  private placeOf(artboard: string, node: LaidOut): Point {
    const e = this.element(artboard, node.key);
    const said = (name: string, laid: number) => {
      const v = e?.style[name];
      return v && 'value' in v && typeof v.value === 'number' ? v.value : laid;
    };
    return { x: said('left', node.at?.x ?? 0), y: said('top', node.at?.y ?? 0) };
  }

  /**
   * Copies of elements, each with its style. Those of several free things that lie together go on top of
   * all of them, as pasting puts them, and not one between each two.
   */
  private onTop(artboard: string, of: { id: string; style: StyleValues }[]): Op[] {
    const beside = of.length > 1 ? this.siblings(artboard, of[0]!.id) : [];
    const places = of.map(({ id }) => beside.findIndex((s) => s.id === id));
    const parent = beside[0]?.parent;
    // Where code says where one is, it cannot be put beside itself, and the person is told so.
    const fixed = of.some(({ id, style }) => {
      const now = this.element(artboard, id)?.style ?? {};
      return Object.keys(style).some((name) => now[name] && 'code' in now[name]);
    });
    if (!parent || fixed || places.includes(-1))
      return of.map(({ id, style }) => ({ op: 'duplicate', id, style }));
    const { source } = this.state.drawn[artboard]!;
    const top = Math.max(...places) + 1;
    return of
      .map((one, i) => ({ ...one, place: places[i]! }))
      .sort((a, b) => a.place - b.place)
      .map(({ id, style }, i) => ({
        op: 'paste',
        parent,
        index: top + i,
        // The code is needed once.
        ...(i === 0 ? { source } : {}),
        id,
        style,
      }));
  }

  /** What it takes to move elements that far, or copies of them. */
  private movesOf(
    artboard: string,
    moves: { node: LaidOut; by: Point }[],
    rev = this.revOf(artboard),
    copies = false,
  ): Op[] {
    const seen = new Set<string>();
    const moved = moves.flatMap(({ node, by }) => {
      const key = this.now(artboard, node.key, rev);
      const id = key && idOf(key);
      if (!id || !node.free || seen.has(id) || (px(by.x) === 0 && px(by.y) === 0)) return [];
      seen.add(id);
      const at = node.at ?? { x: 0, y: 0 };
      const style = this.at(
        this.element(artboard, id),
        {
          ...(by.x !== 0 ? { x: at.x + by.x } : {}),
          ...(by.y !== 0 ? { y: at.y + by.y } : {}),
        },
        node,
      );
      return [{ id, style }];
    });
    if (copies) return this.onTop(artboard, moved);
    return moved.map(({ id, style }) => ({ op: 'setStyle', id, style }));
  }

  /** Move free elements, or copies of them, each by its own amount, from where they were laid out. */
  move(
    artboard: string,
    moves: { node: LaidOut; by: Point }[],
    rev = this.revOf(artboard),
    copies = false,
  ): Promise<boolean> {
    const make = () => this.movesOf(artboard, moves, rev, copies);
    // The copies are picked in the order of the code.
    const order = this.elementsOf(artboard).map((e) => e.id);
    const place = ({ node }: { node: LaidOut }) => order.indexOf(idOf(node.key));
    const [first] = [...moves].sort((a, b) => place(a) - place(b));
    const from = first && this.placeOf(artboard, first.node);
    return this.edit(artboard, make, copies ? { select: this.hold() } : {}).then((done) => {
      if (done && copies) {
        this.keepDistance(artboard, from);
        this.set({ spoken: 'Duplicated.' });
      }
      return done;
    });
  }

  /** The last copies that are picked, and where the first of what they are copies of was. */
  private copied: { selection: Selection; from: Point } | null = null;
  private keepDistance(artboard: string, from: Point | undefined) {
    const { selection } = this.state;
    const own = selection.artboards[0] === artboard && from;
    this.copied = own ? { selection, from: { x: from.x, y: from.y } } : null;
  }
  /** How far the picked copies are from what they were made of, which the next ones are from them. */
  private distance(selection: Selection, now: Point | undefined): Point | null {
    const last = this.copied;
    if (!last || !now || JSON.stringify(last.selection) !== JSON.stringify(selection)) return null;
    const by = { x: now.x - last.from.x, y: now.y - last.from.y };
    return px(by.x) === 0 && px(by.y) === 0 ? null : by;
  }

  /** What gets another size when these do: what a group holds in place of a group. */
  sized(artboard: string, nodes: LaidOut[]): LaidOut[] {
    const all = this.state.layouts[artboard]?.nodes ?? [];
    return nodes.flatMap((node) =>
      node.holding
        ? this.sized(
            artboard,
            all.filter((n) => n.parent === node.key),
          )
        : [node],
    );
  }

  /** Give what is picked a place or a size, measured as it is seen. */
  give(field: keyof Box, value: number) {
    const picked = this.picked();
    if (!picked) return;
    const { artboard, elements } = picked;
    const place = field === 'x' || field === 'y';
    const held = this.hold();
    // From the boxes there are once the edits before this one are in.
    const sizes = () =>
      (this.picked(held())?.nodes ?? []).flatMap((node) => {
        const by = place ? value - (node.at?.[field] ?? 0) - (node.holding?.[field] ?? 0) : 0;
        const to = { ...node.box, [field]: place ? node.box[field] + by : Math.max(1, value) };
        if (place) return [{ node, to }];
        return this.sized(artboard, [node]).map((n) => ({
          node: n,
          to: stretched(n.box, node.box, to),
        }));
      });
    const tag = `${field} ${elements.map((e) => e.id).join()}`;
    void this.resize(artboard, sizes, null, tag);
  }

  /** What makes a group as large in the code as what it holds, for when it is to show something itself. */
  private asLarge(artboard: string, id: string): { own: StyleValues; inside: Op[] } | null {
    const node = this.node(artboard, id);
    if (!node?.holding || !node.at) return null;
    const { holding: by, at, box } = node;
    const inside = (this.state.layouts[artboard]?.nodes ?? []).flatMap((n): Op[] => {
      if (n.parent !== node.key || !n.at) return [];
      const to = { x: n.at.x - by.x, y: n.at.y - by.y };
      const style = this.at(this.element(artboard, n.key), to, n, true);
      return [{ op: 'setStyle', id: idOf(n.key), style }];
    });
    const own = {
      left: px(at.x + by.x),
      top: px(at.y + by.y),
      width: px(box.w),
      height: px(box.h),
    };
    return { own, inside };
  }

  /** Give elements a size, and the free ones a place. Without `rev` the nodes are the ones there are by then. */
  resize(
    artboard: string,
    sizes: { node: LaidOut; to: Box }[] | (() => { node: LaidOut; to: Box }[]),
    rev: number | null,
    tag?: string,
  ): Promise<boolean> {
    const seen = new Set<string>();
    const one = ({ node, to }: { node: LaidOut; to: Box }): Op[] => {
      const from = node.box;
      const at = node.free ? node.at : null;
      const key = rev === null ? node.key : this.now(artboard, node.key, rev);
      if (!key || seen.has(idOf(key))) return [];
      seen.add(idOf(key));
      const e = this.element(artboard, key);
      const style: StyleValues = {
        ...(at
          ? this.at(
              e,
              {
                ...(to.x !== from.x || e?.style.right ? { x: at.x + to.x - from.x } : {}),
                ...(to.y !== from.y || e?.style.bottom ? { y: at.y + to.y - from.y } : {}),
              },
              node,
            )
          : {}),
        ...(px(to.w) !== px(from.w)
          ? { width: px(to.w), ...this.unbound(artboard, node, { w: to.w }, key) }
          : {}),
        ...(px(to.h) !== px(from.h)
          ? { height: px(to.h), ...this.unbound(artboard, node, { h: to.h }, key) }
          : {}),
      };
      return Object.keys(style).length > 0 ? [{ op: 'setStyle', id: idOf(key), style }] : [];
    };
    const make = () => {
      seen.clear();
      const ops = (typeof sizes === 'function' ? sizes() : sizes).flatMap(one);
      return ops.length > 0 ? ops : null;
    };
    return this.edit(artboard, make, { tag });
  }

  /** What else an element of an artboard needs to become that large. `key` is the one it has now. */
  unbound(artboard: string, node: LaidOut, to: { w?: number; h?: number }, key = node.key) {
    const parent = (this.node(artboard, key) ?? node).parent;
    const holder = parent === null ? undefined : this.node(artboard, parent);
    return unbound(node, to, this.element(artboard, key), roomIn(node, holder));
  }

  /** What is picked and can get another size by hand, without what lies in something else picked. */
  sizable(selection = this.state.selection): LaidOut[] {
    const { artboard, nodes = [] } = this.picked(selection) ?? {};
    if (!artboard) return [];
    const keys = new Set(nodes.map((n) => n.key));
    const carried = (n: LaidOut): boolean => {
      const parent = n.parent === null ? undefined : this.node(artboard, n.parent);
      return !!parent && (keys.has(parent.key) || carried(parent));
    };
    const changes = (e?: SourceElement) => !!(e?.parent ?? e?.component);
    return nodes.filter(
      (n) => !n.opens && !carried(n) && !n.fixed && changes(this.element(artboard, n.key)),
    );
  }

  /**
   * What holds everything on an artboard, where a new element goes after all the others in it, and
   * where the left and top of a free one in it are measured from.
   */
  rootOf(artboard: string): { root: string; index: number; origin: Point } | null {
    const elements = this.state.drawn[artboard]?.elements ?? [];
    const { layouts, design } = this.state;
    // Code that can return one of several shows only one of them. In a fragment, one may still be behind
    // all the others.
    const all = (layouts[artboard]?.nodes ?? []).filter((n) => n.parent === null);
    const a = design.artboards.find((x) => x.id === artboard);
    const fills = ({ box }: LaidOut) => a && box.w * box.h >= a.width * a.height * 0.98;
    let node = all.length > 1 ? all.find(fills) : all[0];
    // Of a part that is all of the artboard, what it draws first is what holds everything.
    while (node?.part) node = layouts[artboard]!.nodes.find((n) => n.parent === node!.key);
    const outer = elements.filter((e) => !e.parent);
    const root = node ? this.element(artboard, node.key) : outer.length === 1 ? outer[0] : null;
    if (!root) return null;
    const index = elements.filter((e) => e.parent === root.id && e.direct).length;
    return { root: root.id, index, origin: node?.holds ?? node?.from ?? { x: 0, y: 0 } };
  }

  /** The element whose fill is seen as the background: the one around everything, as wide as the artboard. */
  backOf(artboard: string): string | null {
    const root = this.rootOf(artboard)?.root;
    if (!root) return null;
    const a = this.state.design.artboards.find((x) => x.id === artboard);
    const node = this.node(artboard, root);
    return a && node && node.box.w < a.width - 1 ? null : root;
  }

  /** Give an artboard a color behind everything on it, or take it away with null. */
  setBackground = (artboard: string, colour: string | null) =>
    this.edit(artboard, () => {
      const root = this.backOf(artboard);
      if (!root) {
        this.set({ note: NO_BACKGROUND });
        return null;
      }
      const e = this.element(artboard, root);
      const name = e?.style.backgroundColor ? 'backgroundColor' : 'background';
      const style: StyleValues = { [name]: colour };
      // With little or nothing on it, what holds everything is not as high as the artboard.
      const a = this.state.design.artboards.find((x) => x.id === artboard);
      const high = this.node(artboard, root)?.box.h;
      if (colour && a && high !== undefined && high < a.height - 1) style.minHeight = '100%';
      return [{ op: 'setStyle', id: root, style }];
    });

  /** The elements in the flow beside one, itself included, in the order of the code. */
  siblings(artboard: string, id: string): SourceElement[] {
    const e = this.element(artboard, id);
    if (!e || (!e.parent && !e.direct)) return [];
    return this.state.drawn[artboard]!.elements.filter((x) => x.parent === e.parent && x.direct);
  }

  /** Put elements of the flow, or copies of them, in their order just before another, or just after it. */
  reorder(
    artboard: string,
    keys: string[],
    to: { beside: string; after: boolean },
    rev: number,
    copies = false,
  ): Promise<boolean> {
    const make = (): Op[] | null => {
      const beside = this.now(artboard, to.beside, rev);
      const ids = keys.flatMap((k) => idOf(this.now(artboard, k, rev) ?? '') || []);
      if (!beside || ids.length < keys.length) return null;
      const parent = this.element(artboard, beside)?.parent;
      // Counted among everything in the code beside them, free elements too.
      const all = this.siblings(artboard, idOf(beside)).map((s) => s.id);
      const still = all.filter((id) => copies || !ids.includes(id));
      const at = still.indexOf(idOf(beside));
      if (at < 0 || !parent) return null;
      const before = still[to.after ? at + 1 : at] ?? null;
      const { source } = this.state.drawn[artboard]!;
      if (copies)
        return this.pasteAll(ids, parent, before ? all.indexOf(before) : all.length, source);
      return movesTo(all, ids, before).map((m): Op => {
        const own = this.element(artboard, m.id)!.parent === parent;
        return { op: 'move', ...(own ? {} : { parent }), ...m };
      });
    };
    return this.edit(artboard, make, copies ? { select: this.hold() } : {}).then((done) => {
      if (done && copies) this.set({ spoken: 'Duplicated.' });
      return done;
    });
  }

  /** What puts copies of elements of `source` into `parent`, one after the other. */
  private pasteAll(
    ids: string[],
    parent: string,
    index: number,
    source: string,
    style: (id: string) => StyleValues = () => ({}),
  ): Op[] {
    // The code is needed once.
    return ids.map((id, i): Op => {
      const code = i === 0 ? { source } : {};
      return { op: 'paste', parent, index: index + i, ...code, id, style: style(id) };
    });
  }

  /**
   * Put elements, or copies of them, into something else on their artboard: just before `before` there, or
   * last. Where things lie freely the first goes to `at`. `to` is of version `to.rev`, since the artboard can
   * change during the drag.
   */
  land(
    artboard: string,
    nodes: LaidOut[],
    to: Lands,
    rev: number,
    copies = false,
  ): Promise<boolean> {
    const make = (): Op[] | null => {
      const ids = nodes.flatMap((n) => idOf(this.now(artboard, n.key, rev) ?? '') || []);
      const into = this.now(artboard, to.parent, to.rev);
      const next = to.before && this.now(artboard, to.before, to.rev);
      if (ids.length < nodes.length || !into || (to.before && !next)) return null;
      const parent = idOf(into);
      const { elements, source } = this.state.drawn[artboard]!;
      const there = elements.filter((e) => e.parent === parent && e.direct).map((e) => e.id);
      const before = next ? idOf(next) : null;
      if (before && !there.includes(before)) return null;
      const all = this.state.layouts[artboard]?.nodes ?? [];
      const style = (id: string) => {
        const node = nodes[ids.indexOf(id)]!;
        return styleIn(this.element(artboard, id)!, node, all, {
          ...to,
          at: placeIn(to, node, nodes),
        });
      };
      if (copies) {
        const index = before ? there.indexOf(before) : there.length;
        return this.pasteAll(ids, parent, index, source, style);
      }
      const styles = ids.map((id) => ({ op: 'setStyle', id, style: style(id) }) as const);
      return [
        ...styles.filter((s) => Object.keys(s.style).length > 0),
        ...movesTo(there, ids, before).map((m): Op => ({ op: 'move', parent, ...m })),
      ];
    };
    return this.edit(artboard, make, copies ? { select: this.hold() } : {}).then((done) => {
      if (done) this.set({ spoken: `${copies ? 'Copied' : 'Moved'} into ${to.name}.` });
      return done;
    });
  }

  /**
   * Take elements, or copies of them, to another artboard, in one step to undo. `to` is as in `land`, and
   * the first of them goes to `to.at` where things lie freely.
   */
  async sendTo(from: string, all: LaidOut[], to: Lands, rev: number, copies = false) {
    if (!this.guard()) return this.post(from, { type: 'settle' });
    const tag = `send ${Date.now()}`;
    this.review.uncover(to.artboard);
    const held = this.hold();
    // Two copies of one element are one in the code.
    const nodes = all.filter((n, i) => all.findIndex((o) => idOf(o.key) === idOf(n.key)) === i);
    const idsNow = () => nodes.flatMap((n) => idOf(this.now(from, n.key, rev) ?? '') || []);
    const inside = (artboard: string, id: string): string[] =>
      (this.state.drawn[artboard]?.elements ?? []).flatMap((e) =>
        e.parent === id ? [e.id, ...inside(artboard, e.id)] : [],
      );
    let before = '';
    /** What is sent, each with all that is in it. */
    let sent: string[][] = [];
    const make = (): Op[] | null => {
      const into = this.now(to.artboard, to.parent, to.rev);
      const next = to.before && this.now(to.artboard, to.before, to.rev);
      const { drawn, layouts } = this.state;
      const ids = idsNow();
      if (!into || (to.before && !next) || ids.length < nodes.length) return null;
      const parent = idOf(into);
      const there = drawn[to.artboard]!.elements.filter((e) => e.parent === parent && e.direct);
      const index = next ? there.findIndex((e) => e.id === idOf(next)) : there.length;
      if (index < 0) return null;
      before = drawn[to.artboard]!.source;
      sent = ids.map((id) => [id, ...inside(from, id)]);
      const { source, elements } = drawn[from]!;
      const style = (id: string) => {
        const node = nodes[ids.indexOf(id)]!;
        const at = placeIn(to, node, nodes);
        const element = elements.find((e) => e.id === id)!;
        return styleIn(element, node, layouts[from]?.nodes ?? [], { ...to, at });
      };
      return this.pasteAll(ids, parent, index, source, style);
    };
    let made: string[] = [];
    // What is moved takes its links along by itself.
    const links = () => sent.map(([id]) => (copies ? this.linksOf(from, id!) : []));
    const done = await this.edit(to.artboard, make, { tag, links, made: (ids) => (made = ids) });
    if (!done) return this.post(from, { type: 'settle' });
    // Only now, so that a key pressed meanwhile is never for the whole artboard.
    const was = held();
    if (this.isPicked(was)) {
      const whose = this.state.drawn[from]?.source;
      this.remember({ artboard: to.artboard, before, made, was, whose });
      this.select({ artboards: [to.artboard], keys: made });
    }
    this.set({ spoken: `${copies ? 'Copied' : 'Moved'} into ${to.name}.` });
    if (copies) return this.post(from, { type: 'settle' });
    this.relink(from, sent, to.artboard, made, tag);
    const gone = () => this.emptied(from, idsNow()).map((id): Op => ({ op: 'remove', id }));
    await this.edit(from, gone, { tag, typed: true });
  }

  /** The links of what went to another artboard go along, in one step with what had the same `tag`. */
  private relink(from: string, sent: string[][], to: string, made: string[], tag: string) {
    const all = this.state.drawn[to]?.elements ?? [];
    const inside = (id: string): string[] =>
      all.flatMap((e) => (e.parent === id ? [e.id, ...inside(e.id)] : []));
    const now = new Map(
      sent.flatMap((ids, i) => {
        const there = made[i] === undefined ? [] : [made[i], ...inside(made[i])];
        return there.length === ids.length ? ids.map((id, n) => [id, there[n]!] as const) : [];
      }),
    );
    const flows = this.doc.getMap('flows');
    const links = this.state.design.flows.flatMap(({ id, from: at, to: end }) => {
      const element = at.artboard === from && at.element && now.get(at.element);
      // One to the artboard that it is on now leads nowhere.
      return element && end !== to ? [{ id, element }] : [];
    });
    if (links.length === 0) return;
    this.person(
      () => {
        for (const { id, element } of links) {
          const flow = JSON.parse(String(flows.get(id))) as object;
          flows.set(id, JSON.stringify({ ...flow, from: { artboard: to, element } }));
        }
      },
      tag,
      Infinity,
    );
  }

  /**
   * An arrow key: a free element moves by a pixel, or by ten when it is to go `far`. One in the flow
   * changes places with the one beside it.
   */
  arrow = (d: Point, far: boolean) => {
    const { selection, design, references } = this.state;
    const by = far ? 10 : 1;
    if (references.length > 0) {
      const tag = `nudge ${references.join()}`;
      this.moveReferences(references, { x: d.x * by, y: d.y * by }, tag);
      return;
    }
    if (selection.keys.length === 0) {
      if (selection.artboards.length === 0 || !this.guard()) return;
      this.person(() => {
        for (const a of design.artboards)
          if (selection.artboards.includes(a.id))
            setArtboard(this.link.doc, a.id, { x: a.x + d.x * by, y: a.y + d.y * by });
      }, `nudge ${selection.artboards.join()}`);
      return;
    }
    const picked = this.picked();
    if (!picked) return;
    const held = this.hold();
    void this.edit(
      picked.artboard,
      () => {
        const now = this.picked(held());
        if (!now) return null;
        // Asked only now, since what was made a moment ago may not have been drawn at the press.
        if (now.nodes.some((n) => n.free))
          return this.freeNodes(held()).map((n) => {
            const at = this.placeOf(now.artboard, n);
            const e = this.element(now.artboard, n.key);
            const to = {
              ...(d.x ? { x: at.x + d.x * by } : {}),
              ...(d.y ? { y: at.y + d.y * by } : {}),
            };
            return { op: 'setStyle', id: idOf(n.key), style: this.at(e, to, n) };
          });
        const e = now.elements.length === 1 ? now.elements[0]! : undefined;
        if (!e) return null;
        if (!e.direct) {
          this.fixed('Code decides where this goes, so it stays there.');
          return null;
        }
        const all = this.siblings(now.artboard, e.id);
        const parent = now.nodes[0] ? now.nodes[0].parent : e.parent;
        const flip = flipOf(parent ? this.node(now.artboard, parent) : undefined);
        const way = d.x + d.y > 0 !== (flip === (d.x ? 'x' : 'y')) ? 1 : -1;
        const container = idOf(parent ?? '');
        // Its place is among what the same container shows in the flow.
        const inFlow = (x: SourceElement) => {
          const n = this.node(now.artboard, x.id);
          return !!n && !n.free && idOf(n.parent ?? '') === container;
        };
        const list = all.filter((x) => x.id === e.id || inFlow(x));
        const to = list.findIndex((x) => x.id === e.id) + way;
        const next = list[to];
        if (next) {
          this.set({ spoken: `Moved to place ${to + 1} of ${list.length}.` });
          return [{ op: 'move', id: e.id, index: all.indexOf(next) }];
        }
        // A component may show something without saying where, so it can still be passed.
        const at = all.findIndex((x) => x.id === e.id);
        const rest = way > 0 ? all.slice(at + 1) : all.slice(0, at).reverse();
        const unseen = rest.find((x) => !this.node(now.artboard, x.id));
        if (!unseen) {
          this.set({ spoken: way < 0 ? 'Already the first.' : 'Already the last.' });
          return null;
        }
        this.set({ spoken: `Moved past ${unseen.name}.` });
        return [{ op: 'move', id: e.id, index: all.indexOf(unseen) }];
      },
      {
        tag: () => {
          const { nodes = [], elements = [] } = this.picked(held()) ?? {};
          return nodes.some((n) => n.free)
            ? `nudge ${elements.map((e) => e.id).join()}`
            : undefined;
        },
      },
    );
  };

  get step(): number {
    return stepOf(this.state.kit);
  }

  /** The box a free element lines up inside: what it is placed in, or the artboard. */
  frameOf(artboard: string, node: LaidOut): Box {
    const parent = node.parent && this.node(artboard, node.parent);
    if (parent) return parent.box;
    const a = this.state.design.artboards.find((x) => x.id === artboard);
    return { x: 0, y: 0, w: a?.width ?? 0, h: a?.height ?? 0 };
  }

  /** The artboard whose frame has yet to say where something is that is picked and was just made. */
  private get undrawn(): string | null {
    const { artboard, nodes } = this.picked() ?? {};
    if (!artboard || !nodes || !this.started.has(artboard)) return null;
    const { layouts, drawn } = this.state;
    const late = layouts[artboard]?.rev !== drawn[artboard]?.rev;
    return late && nodes.length < this.state.selection.keys.length ? artboard : null;
  }

  align = (side: Side): void => {
    const { selection, design } = this.state;
    if (selection.keys.length === 0) {
      const list = design.artboards.filter((a) => selection.artboards.includes(a.id));
      if (list.length < 2 || !this.guard()) return;
      this.shift(list, aligned(list.map(boxOf), side, around(list.map(boxOf))!));
      return;
    }
    const [artboard] = selection.artboards;
    if (!artboard) return;
    const held = this.hold();
    // Worked out in its turn, since what was made a moment ago may not have been drawn at the press.
    void this.edit(artboard, () => {
      const free = this.freeNodes(held());
      if (free.length > 0) {
        const boxes = free.map((n) => n.box);
        const frame = free.length > 1 ? around(boxes)! : this.frameOf(artboard, free[0]!);
        const by = aligned(boxes, side, frame);
        return this.movesOf(
          artboard,
          free.map((node, i) => ({ node, by: by[i]! })),
        );
      }
      const style = this.alongStyle(side, held());
      const { elements = [] } = this.picked(held()) ?? {};
      return style && elements.map((e) => ({ op: 'setStyle', id: e.id, style }));
    });
  };

  /** How an element in the flow lines up across it, or null when its container has no such side. */
  private alongStyle(side: Side, selection = this.state.selection): StyleValues | null {
    const picked = this.picked(selection);
    const parent = picked?.nodes[0]?.parent;
    const around = picked && parent ? this.node(picked.artboard, parent) : undefined;
    const lays = around?.lays;
    const upright = side === 'top' || side === 'middle' || side === 'bottom';
    const first = side === 'top' || side === (around?.rtl ? 'right' : 'left');
    const value = side === 'center' || side === 'middle' ? 'center' : first ? 'start' : null;
    if (lays === 'grid') return { [upright ? 'alignSelf' : 'justifySelf']: value ?? 'end' };
    if ((lays === 'row' && upright) || (lays === 'column' && !upright))
      return { alignSelf: value === 'center' ? 'center' : value ? 'flex-start' : 'flex-end' };
    return null;
  }

  canAlign = (side: Side): boolean => {
    const { selection } = this.state;
    if (selection.keys.length === 0) return selection.artboards.length > 1;
    if (this.undrawn) return true;
    const nodes = this.picked()?.nodes ?? [];
    return nodes.some((n) => n.free) || this.alongStyle(side) !== null;
  };

  get canDistribute(): boolean {
    const { selection } = this.state;
    if (selection.keys.length === 0) return selection.artboards.length > 2;
    return this.freeNodes().length > 2;
  }

  distribute = (axis: Axis) => {
    const { selection, design } = this.state;
    if (!this.canDistribute || !this.guard()) return;
    if (selection.keys.length === 0) {
      const list = design.artboards.filter((a) => selection.artboards.includes(a.id));
      this.shift(list, distributed(list.map(boxOf), axis));
      return;
    }
    const { artboard } = this.picked()!;
    const free = this.freeNodes();
    const by = distributed(
      free.map((n) => n.box),
      axis,
    );
    void this.move(
      artboard,
      free.map((node, i) => ({ node, by: by[i]! })),
    );
  };

  private shift(list: Artboard[], by: Point[], tag?: string) {
    this.person(() => {
      list.forEach((a, i) => {
        const to = { x: px(a.x + by[i]!.x), y: px(a.y + by[i]!.y) };
        if (to.x !== a.x || to.y !== a.y) setArtboard(this.link.doc, a.id, to);
      });
    }, tag);
  }

  /** Pick the copies that were just made of some items, each of which is right after its own. */
  pickItems(artboard: string, items: CopyAt[], was: Selection) {
    if (items.length === 0 || !this.isPicked(was)) return;
    const before = (one: CopyAt) =>
      items.filter((other) => other.id === one.id && other.copy < one.copy).length;
    const keys = items.map((one) => `${one.id}~${one.copy + before(one) + 1}`);
    this.select({ artboards: [artboard], keys });
  }

  /** Whether what is picked can be taken away. Says why when it cannot. */
  canRemove(): boolean {
    const all = this.outermost().find((e) => !e.parent);
    if (all)
      this.set({
        note: all.component
          ? `This holds everything in “${componentName(all.component)}”. To delete one of those, select it as a whole.`
          : 'This element holds the whole artboard. Delete the artboard instead.',
      });
    return !all;
  }

  /** With a group in place of everything that it holds, since nothing would be left in it. */
  private emptied(artboard: string, ids: string[]): string[] {
    const elements = this.state.drawn[artboard]?.elements ?? [];
    const group = ids
      .map((id) => this.element(artboard, id)?.parent)
      .find(
        (id) =>
          id &&
          this.node(artboard, id)?.holding &&
          elements.every((e) => e.parent !== id || ids.includes(e.id)),
      );
    if (!group) return ids;
    const still = ids.filter((id) => this.element(artboard, id)?.parent !== group);
    return this.emptied(artboard, [...still, group]);
  }

  remove = () => this.takeAway();
  /** `said` is what screen readers hear instead of that it was deleted. */
  takeAway(said?: string) {
    const { selection, references } = this.state;
    if (references.length > 0) {
      if (!this.guard()) return;
      this.person(() => references.forEach((id) => removeReference(this.link.doc, id)));
      this.set({ spoken: references.length > 1 ? 'References deleted.' : 'Reference deleted.' });
      this.focusCanvas();
      return;
    }
    if (selection.keys.length === 0) {
      if (selection.artboards.length === 0 || !this.guard()) return;
      const many = selection.artboards.length > 1;
      this.person(() => selection.artboards.forEach((id) => removeArtboard(this.link.doc, id)));
      this.deleted.push(selection.artboards);
      this.set({ spoken: said ?? (many ? 'Artboards deleted.' : 'Artboard deleted.') });
      this.select(NONE);
      this.focusCanvas();
      return;
    }
    const artboard = selection.artboards[0]!;
    if (!this.canRemove() || !this.guard()) return;
    const held = this.hold();
    // A cell alone cannot go, or the columns would no longer be in line.
    if (this.rows.areCells(selection)) return this.emptyCells(artboard, said);
    let before = '';
    let was = NONE;
    const gone = this.edit(artboard, () => {
      [before, was] = [this.state.drawn[artboard]?.source ?? '', held()];
      const items: CopyAt[] = [];
      const others = this.outermost(was).filter((e) => {
        const picked = this.rows.picked(artboard, e, was);
        items.push(...picked);
        return picked.length === 0;
      });
      const ids = this.emptied(
        artboard,
        others.map((e) => e.id),
      );
      const [first] = others;
      const beside = first?.parent && first.direct ? this.siblings(artboard, first.id) : [];
      const at = beside.findIndex((e) => e.id === first!.id);
      const left = beside.filter((e, i) => i < at && !ids.includes(e.id)).length;
      this.emptiedAt =
        at < 0
          ? null
          : { artboard, parent: first!.parent!, index: left, rev: this.revOf(artboard) };
      return [
        ...ids.map((id): Op => ({ op: 'remove', id })),
        ...(items.length > 0 ? [this.rows.removeItems(artboard, items)] : []),
      ];
    });
    // Nothing is picked at once, so that pressing the key again does not take the artboard as well.
    this.select(NONE);
    this.takenFrom = artboard;
    this.focusCanvas();
    void gone.then((done) => {
      if (done) {
        this.remember({ artboard, before, made: [], was });
        return this.set({ spoken: said ?? 'Deleted.' });
      }
      const { note, offer, selection: now } = this.state;
      if (now.artboards.length > 0) return;
      this.select(held());
      this.set({ note, offer });
    });
  }
  /** Take out what is in the picked cells of a table. */
  private emptyCells(artboard: string, said?: string) {
    const held = this.hold();
    let full = true;
    const gone = this.edit(artboard, () => {
      const ops = this.rows.emptied(artboard, held());
      if (!ops) this.fixed('Code writes what is in this cell, so it stays.');
      full = ops?.length !== 0;
      return ops;
    });
    this.focusCanvas();
    void gone.then((done) => {
      if (done) this.set({ spoken: said ?? 'The cell is empty.' });
      else if (!full)
        this.set({ note: 'This cell is empty. Its menu has “Delete row” and “Delete column”.' });
    });
  }
  /** Where on it that was. */
  private emptiedAt: { artboard: string; parent: string; index: number; rev: number } | null = null;
  /** Whether something was just taken from it, and nothing else is picked since. */
  justTaken = (artboard: string): boolean =>
    this.takenFrom === artboard && this.state.selection.artboards.length === 0;
  /** The place that was taken from last, once that is done. */
  placeTaken(artboard: string): { parent: string; index: number } | null {
    const { artboard: on, parent, index, rev } = this.emptiedAt ?? {};
    if (on !== artboard) return null;
    const now = this.now(artboard, parent!, rev!);
    if (now === null) return null;
    const there = this.elementsOf(artboard).filter((e) => e.parent === now && e.direct);
    // Where things lie freely they have a place of their own.
    if (there.length === 0 || there.some((e) => this.node(artboard, e.id)?.free)) return null;
    return { parent: now, index: Math.min(index!, there.length) };
  }
  /** The artboard that something was just taken from, until something else is picked. */
  private takenFrom: string | null = null;
  /** The artboard that what has no place goes on: the only picked one, or else that one. */
  get open(): Artboard | null {
    const { selection, design } = this.state;
    const from = selection.artboards.length === 0 ? this.takenFrom : null;
    return this.current ?? design.artboards.find((a) => a.id === from) ?? null;
  }

  duplicate = () => {
    const { selection, design } = this.state;
    if (selection.keys.length === 0) {
      const list = design.artboards.filter((a) => selection.artboards.includes(a.id));
      if (list.length === 0 || !this.guard()) return;
      const made: string[] = [];
      const copies = new Map<string, string>();
      const by = this.distance(selection, list[0]);
      this.person(() => {
        for (const a of list) {
          const spot = { x: a.x + (by?.x ?? 0), y: a.y + (by?.y ?? 0) };
          const taken = () =>
            [...readDesign(this.link.doc).artboards.map(boxOf), ...this.addedBoxes()].find((b) =>
              meets(b, { ...spot, w: a.width, h: a.height }),
            );
          // As far again as the last one, or else the first free place to its right.
          if (!by || taken()) [spot.x, spot.y] = [a.x + a.width + 80, a.y];
          for (let hit = taken(); hit; hit = taken()) spot.x = hit.x + hit.w + 80;
          const id = copyArtboard(this.link.doc, a.id, spot);
          if (id) made.push(id);
          if (id) copies.set(a.id, id);
        }
        copyLinks(this.link.doc, copies);
      });
      this.pickMade(made, selection.artboards);
      this.keepDistance(made[0] ?? '', list[0]);
      this.reveal();
      this.set({ spoken: 'Artboard duplicated.' });
      return;
    }
    const picked = this.picked();
    if (!picked) return;
    // One cell more in one row would leave the columns out of line.
    if (this.rows.areCells(selection)) {
      if (selection.keys.length === 1) return void this.rows.insertColumn('right', true);
      return this.set({ note: 'Pick one cell to copy its column, or a row to copy that.' });
    }
    const held = this.hold();
    let from: Point | undefined;
    let items: CopyAt[] = [];
    void this.edit(
      picked.artboard,
      () => {
        const [free, flow]: [{ id: string; style: StyleValues }[], Op[]] = [[], []];
        items = [];
        const list = this.outermost(held());
        const all = this.elementsOf(picked.artboard);
        const first = all.find((e) => {
          return list.some((x) => x.id === e.id) && this.node(picked.artboard, e.id)?.free;
        });
        from = first && this.placeOf(picked.artboard, this.node(picked.artboard, first.id)!);
        const step = this.step * 4;
        const by = this.distance(held(), from) ?? { x: step, y: step };
        for (const e of list) {
          const copies = this.rows.picked(picked.artboard, e, held());
          if (copies.length > 0) {
            items.push(...copies);
            continue;
          }
          const node = this.node(picked.artboard, e.id);
          if (!node?.free) {
            flow.push({ op: 'duplicate', id: e.id });
            continue;
          }
          const at = this.placeOf(picked.artboard, node);
          free.push({ id: e.id, style: this.at(e, { x: at.x + by.x, y: at.y + by.y }, node) });
        }
        // Those on top first, since they are counted among what is there now.
        const more = items.length > 0 ? [this.rows.copyItems(picked.artboard, items)] : [];
        return [...this.onTop(picked.artboard, free), ...flow, ...more];
      },
      { select: held },
    ).then((done) => {
      if (!done) return;
      this.pickItems(picked.artboard, items, held());
      this.keepDistance(picked.artboard, from);
      this.set({ spoken: 'Duplicated.' });
      void this.revealMade(picked.artboard);
    });
  };

  // What lies over what.

  /** Whether something picked can go in front of or behind what is beside it. */
  get canRestack(): boolean {
    const artboard = this.state.selection.artboards[0];
    return !!artboard && this.outermost().some((e) => e.direct && this.node(artboard, e.id)?.free);
  }

  restack = (way: Way) => {
    const picked = this.picked();
    if (!picked || !this.canRestack) return;
    const { artboard } = picked;
    const held = this.hold();
    void this.edit(artboard, () => {
      const list = this.outermost(held()).filter((e) => e.direct);
      const ops = [...new Set(list.map((e) => e.parent))].flatMap((id) => {
        const inside = this.siblings(artboard, list.find((e) => e.parent === id)!.id);
        const layers = inside.map((e) => {
          const z = e.style.zIndex;
          return {
            id: e.id,
            free: !!this.node(artboard, e.id)?.free,
            z: z && 'value' in z ? Number(z.value) || 0 : 0,
          };
        });
        const isolated = !!this.element(artboard, id ?? '')?.style.isolation;
        return (
          restack(
            id === undefined ? null : { id, isolated },
            layers,
            list.map((e) => e.id),
            way,
          ) ?? []
        );
      });
      const up = way === 'front' || way === 'forward';
      if (ops.length === 0)
        this.set({ spoken: up ? 'Already at the front.' : 'Already at the back.' });
      return ops;
    }).then((done) => done && this.set({ spoken: RESTACKED[way] }));
  };

  /** Put elements at another place in the code, where they stay where they are if they are free. */
  put(artboard: string, keys: string[], to: Drop, rev = this.revOf(artboard)): Promise<boolean> {
    return this.edit(artboard, () => {
      const [anchor, ...moved] = [to.key, ...keys].map((k) => this.now(artboard, k, rev));
      const ids = moved.flatMap((k) => (k ? [idOf(k)] : []));
      const beside = anchor ? this.element(artboard, anchor) : undefined;
      const parent = to.how === 'inside' ? beside : this.element(artboard, beside?.parent ?? '');
      if (!parent || ids.length === 0) return null;
      const all = this.state.drawn[artboard]!.elements.filter((e) => e.parent === parent.id);
      const direct = all.filter((e) => e.direct).map((e) => e.id);
      // What code decides about is no place an edit counts, so it is the ones before it.
      const before =
        to.how === 'inside'
          ? all
          : all.slice(
              0,
              all.findIndex((e) => e.id === beside!.id),
            );
      const passed = before.filter((e) => e.direct && !ids.includes(e.id)).length;
      const past = to.how === 'after' && beside!.direct && !ids.includes(beside!.id) ? 1 : 0;
      const here = this.node(artboard, parent.id);
      const from = here?.holds ?? here?.from;
      const placed = ids.flatMap((id): Op[] => {
        const e = this.element(artboard, id);
        const n = this.node(artboard, id);
        if (!n?.free || !n.at || !from || e?.parent === parent.id) return [];
        const at = { x: n.at.x + n.from.x - from.x, y: n.at.y + n.from.y - from.y };
        return [{ op: 'setStyle', id, style: this.at(e, at, n, true) }];
      });
      const order = moves(direct, ids, to.how === 'inside' && to.first ? 0 : passed + past);
      if (order.length === 0) return null;
      return [...placed, ...order.map((m): Op => ({ op: 'move', parent: parent.id, ...m }))];
    });
  }

  /** Put artboards at another place in the list, which is also the order they lie over each other. */
  orderArtboards = (ids: string[], at: number) => {
    if (!this.guard()) return;
    const order = this.state.design.artboards.map((a) => a.id);
    const still = order.filter((id) => !ids.includes(id));
    still.splice(at, 0, ...order.filter((id) => ids.includes(id)));
    this.person(() => orderArtboards(this.link.doc, still));
  };

  get canGroup(): boolean {
    const list = this.outermost();
    return list.length > 0 && list.every((e) => e.direct && e.parent === list[0]!.parent);
  }

  group = () => {
    const picked = this.picked();
    if (!picked) return;
    if (!this.canGroup) {
      this.set({ note: 'Only elements that sit side by side can be grouped.' });
      return;
    }
    const { artboard } = picked;
    const held = this.hold();
    void this.edit(
      artboard,
      () => {
        const list = this.outermost(held());
        // In the order of the code, whichever was picked first, so that they lie as they did.
        const beside = this.siblings(artboard, list[0]!.id).map((e) => e.id);
        const ids = list.map((e) => e.id).sort((a, b) => beside.indexOf(a) - beside.indexOf(b));
        const nodes = ids.flatMap((id) => this.node(artboard, id) ?? []);
        if (nodes.some((n) => !n.free)) {
          const { parent } = nodes[0]!;
          const all = this.state.layouts[artboard]?.nodes ?? [];
          const style = groupStyle(
            nodes,
            all.find((n) => n.key === parent),
            all.filter((n) => n.parent === parent && !n.free),
          );
          return [{ op: 'group', ids, style }];
        }
        const box = around(nodes.map((n) => n.box))!;
        const origin = nodes[0]!.from;
        // It takes the place of the topmost, so that nothing that lay between them covers that one.
        const top = beside.indexOf(ids.at(-1)!);
        const below = beside.slice(0, top).filter((id) => !ids.includes(id)).length;
        return [
          ...moves(beside, ids, below).map((m): Op => ({ op: 'move', ...m })),
          ...nodes.map((n): Op => ({
            op: 'setStyle',
            id: idOf(n.key),
            style: this.at(
              this.element(artboard, n.key),
              {
                x: n.at!.x - (box.x - origin.x),
                y: n.at!.y - (box.y - origin.y),
              },
              n,
              true,
            ),
          })),
          {
            op: 'group',
            ids,
            style: {
              position: 'absolute',
              left: px(box.x - origin.x),
              top: px(box.y - origin.y),
              width: px(box.w),
              height: px(box.h),
            },
          },
        ];
      },
      { select: held },
    ).then((done) => done && this.set({ spoken: 'Grouped.' }));
  };

  /** Whether the one picked element is a plain container that can be taken apart. */
  get canUngroup(): boolean {
    const picked = this.picked();
    const e = picked?.elements.length === 1 ? picked.elements[0]! : undefined;
    if (!picked || !e || e.name !== 'div' || !e.direct) return false;
    return this.state.drawn[picked.artboard]!.elements.some((x) => x.parent === e.id);
  }

  ungroup = () => {
    if (!this.canUngroup) return;
    const { artboard, elements } = this.picked()!;
    const [key, rev, held] = [elements[0]!.id, this.revOf(artboard), this.hold()];
    void this.edit(artboard, () => {
      const id = this.now(artboard, key, rev);
      if (!id) return null;
      const inside = this.state.drawn[artboard]!.elements.filter((x) => x.parent === id);
      const group = this.node(artboard, id);
      const moved = inside.flatMap((e): Op[] => {
        const n = this.node(artboard, e.id);
        if (!n?.free || !n.at || !group) return [];
        // From what holds the group, where it was from the group itself.
        const to = {
          x: n.at.x + n.from.x - group.from.x,
          y: n.at.y + n.from.y - group.from.y,
        };
        return [{ op: 'setStyle', id: e.id, style: this.at(e, to, n, true) }];
      });
      // Select what it held. The edit then follows them to the ids they get.
      if (this.isPicked(held()))
        this.select({ artboards: [artboard], keys: inside.map((e) => e.id) });
      return [...moved, { op: 'ungroup', id }];
    }).then((done) => done && this.set({ spoken: 'Ungrouped.' }));
  };

  // Retyping.

  /**
   * Open an element's words for typing where they stand, or go to the setting that they are. Of several
   * texts, the one at `at` of the artboard is meant. `typed` was typed for them before they could be open.
   */
  retype = (
    artboard: string,
    key: string,
    all = true,
    at?: Point,
    typed?: string[],
    /** The step to undo that made the element. */
    made?: string,
    /** The element in its line that was meant, whose words stand among the others. */
    piece?: string,
  ): boolean => {
    if (!this.guard()) return false;
    // The words are under the design that is played.
    this.player.stop();
    if (this.state.failed[artboard]) {
      this.set({
        note: 'This artboard shows an older version, so its words cannot be changed here.',
      });
      return false;
    }
    const e = this.element(artboard, key);
    if (!e) return false;
    const holder = piece === undefined ? holderOf(e, this.elementsOf(artboard)) : null;
    if (holder && !made) {
      const [, copy] = key.split('~');
      const around = holder.id + (copy ? `~${copy}` : '');
      if (this.node(artboard, around))
        return this.retype(artboard, around, all, at, typed, undefined, key);
    }
    const { copy, copies } = this.copyOf(artboard, key);
    const among =
      e.text || this.isEmptyCell(artboard, key, e)
        ? null
        : {
            lines: linesOf(e),
            settings: wordSettings(e, this.state.kit, (name) => propData(e, name, copy, copies)),
            parts: wordParts(e, copy, copies),
            ...(this.isBare(artboard, e) ? { bare: true as const } : {}),
          };
    if (among && !this.saysWords(artboard, e)) {
      const parts = this.holdsParts(artboard, e);
      const says = !!this.node(artboard, key)?.words;
      // Under the pointer can be words that have a field of their own.
      if ((!at || Object.keys(among.settings).length === 0) && this.leadOn(artboard, key))
        return true;
      // With the keyboard, what holds other elements is gone into.
      if (Object.keys(among.settings).length === 0 || (parts && !at)) {
        if (says) this.fromCode(artboard, key);
        return false;
      }
    }
    this.select({ artboards: [artboard], keys: [key] });
    if (!this.started.has(artboard) || (!typed && !this.state.layouts[artboard])) {
      // Too far away to be drawn yet, or still being drawn: first show it.
      this.reveal();
      if (typed?.length) return false;
      this.openLater(artboard, (typed) => this.retype(artboard, key, all, at, typed, made, piece));
      return true;
    }
    // Words that are still being written open with what was typed in them.
    const writing = [...this.drafts.values()].filter(
      ({ artboard: on, words }) => on === artboard && this.now(on, words.key, words.rev) === key,
    );
    if (writing.length > 0 && !typed && !made) {
      const rev = this.revOf(artboard);
      this.openLater(artboard, (typed) => {
        const now = this.now(artboard, key, rev);
        if (now) this.retype(artboard, now, all, at, typed, made, piece);
      });
      const { later } = this;
      void Promise.all(writing.map((draft) => this.keep(draft))).then(
        () => this.later === later && later?.go(),
      );
      return true;
    }
    this.later?.stop();
    const rev = this.revOf(artboard);
    this.words.set(artboard, [
      ...(this.words.get(artboard) ?? []),
      {
        key,
        rev,
        tag: made ?? this.aStep(),
        from: e,
        ...(piece !== undefined && piece !== key ? { piece, all, at, typed } : {}),
        place: this.node(artboard, key)?.box,
        ...(made ? { fresh: true } : {}),
        ...(e.text ? this.lineOf(artboard, e, 0, [0, 0]) : {}),
      },
    ]);
    this.set({ retyping: { artboard, key, rev }, marking: null });
    this.reachDown(artboard);
    this.post(artboard, {
      type: 'retype',
      key,
      rev,
      all,
      ...(among ? { among } : e.texts.length === 1 ? { says: e.texts[0] } : {}),
      ...(among && piece !== undefined && piece !== key ? { piece: idOf(piece) } : {}),
      ...(at ? { at } : {}),
      ...(typed && { typed }),
      ...(made ? { joined: true } : {}),
    });
    return true;
  };

  /** Words that open once their artboard is drawn. What is typed until then is kept for them. */
  private later: { artboard: string; go: () => void; stop: () => void } | null = null;
  private openLater(artboard: string, open: (typed?: string[]) => void) {
    this.later?.stop();
    const { selection } = this.state;
    const end = holdKeys();
    const stop = () => {
      clearTimeout(timer);
      this.later = null;
      return end();
    };
    const timer = setTimeout(() => {
      const { typed, left } = stop();
      if (!left && typed.length > 0 && this.isPicked(selection))
        this.set({ note: 'This artboard is still being drawn. Try again once it is there.' });
    }, 10_000);
    const go = () => {
      const { typed, left } = stop();
      // Whoever went on to something else no longer wants them.
      if (!left && this.isPicked(selection)) open(typed.length > 0 ? typed : undefined);
    };
    this.later = { artboard, go, stop };
  }

  private elementsOf = (artboard: string) => this.state.drawn[artboard]?.elements ?? [];

  /** What is remembered of a line that is opened. */
  private lineOf(
    artboard: string,
    e: SourceElement,
    at: number,
    skip: [number, number],
  ): Pick<Words, 'line' | 'pieces' | 'shape'> {
    const lines = linesOf(e);
    const line = { at, skip, was: '', of: lines.length };
    const said = (lines[at] ?? []).slice(skip[0], (lines[at]?.length ?? 0) - skip[1]);
    const elements = this.elementsOf(artboard);
    return {
      line: { ...line, was: flat(said) },
      pieces: piecesIn(e, elements),
      shape: shapeOf(said, elements),
    };
  }

  private saysWords = (artboard: string, e: SourceElement) =>
    holdsWords(e) || this.isBare(artboard, e);
  private isBare = (artboard: string, e: SourceElement) =>
    isBare(e, (id) => this.elementsOf(artboard).find((x) => x.id === id));

  /** A cell of a table with nothing in it is there to be written in. */
  private isEmptyCell = (artboard: string, key: string, e: SourceElement) =>
    /^t[dh]$/.test(this.node(artboard, key)?.tag ?? '') &&
    !e.lines?.length &&
    !this.node(artboard, key)?.words &&
    !this.saysWords(artboard, e) &&
    !this.holdsParts(artboard, e);

  private holdsParts = (artboard: string, e: SourceElement) =>
    !!this.state.drawn[artboard]?.elements.some((x) => x.parent === e.id);

  /** A step to undo that all that is typed belongs to. */
  aStep = () => `words ${++this.typings}`;

  /** Take a text away again that was made to be written in, when nothing was. */
  unmade(artboard: string, key: string, rev: number, tag: string) {
    const gone = () => {
      const now = this.now(artboard, key, rev);
      return now ? [{ op: 'remove', id: idOf(now) } as Op] : null;
    };
    void this.edit(artboard, gone, {
      tag,
      typed: true,
      select: () => ({ artboards: [artboard], keys: [] }),
    });
  }

  /** What there is to edit in an element: its words, or the data or the date that it is drawn from. */
  editsOf(artboard: string, key: string): 'words' | 'data' | 'date' | null {
    const e = this.element(artboard, key);
    if (!e) return null;
    if (this.saysWords(artboard, e) || this.isEmptyCell(artboard, key, e)) return 'words';
    const kind = this.source(artboard, key)?.kind;
    return kind === 'data' || kind === 'date' ? kind : null;
  }

  private source(artboard: string, key: string) {
    const e = this.element(artboard, key);
    if (!e || this.saysWords(artboard, e) || this.holdsParts(artboard, e)) return null;
    const { copy, copies } = this.copyOf(artboard, key);
    return madeFrom(e, this.state.kit, (name) => propData(e, name, copy, copies));
  }

  /** Go to the field that changes what an element is drawn from, if there is one. */
  private leadOn(artboard: string, key: string, words = false): boolean {
    const to = this.source(artboard, key);
    if (!to || (to.kind === 'setting' && !words)) return false;
    this.select({ artboards: [artboard], keys: [key] });
    this.lead(to.setting);
    return true;
  }

  private lead(setting: string) {
    const { artboards, keys } = this.state.selection;
    const e = keys[0] && this.element(artboards[0]!, keys[0]);
    // What the kit does not know is under More.
    const folded = !!e && !this.state.kit?.components[e.name.split('.')[0]!]?.props?.[setting];
    this.set({
      leads: { setting, n: (this.state.leads?.n ?? 0) + 1, folded },
      // One about the words of something else says nothing about this.
      ...(this.state.offer?.picked ? { note: null, offer: null } : {}),
    });
  }

  /** Say why something cannot be done by hand, and offer to ask Claude for it. */
  fixed(note: string) {
    const run = () => this.askAboutSelection();
    this.set({ note, offer: { note, label: 'Ask AI', claude: true, run, picked: true } });
  }

  /** Words that cannot be typed over: Claude can change them where they come from. */
  private fromCode(artboard: string, key: string) {
    if (this.leadToPart(artboard, key)) return;
    const note = this.state.samples[artboard]?.length
      ? 'These words come from the sample data or from code, so they cannot be typed over here.'
      : 'These words come from elsewhere in the design, so they cannot be typed over here.';
    const rev = this.revOf(artboard);
    const run = () => {
      const now = this.now(artboard, key, rev);
      if (!now) return;
      this.select({ artboards: [artboard], keys: [now] });
      this.askAboutSelection();
    };
    this.set({ note, offer: { note, label: 'Ask AI', claude: true, run, picked: true } });
  }

  /** Go to the field of the part around an element that its words come from, when the part is one of several
   * that are written in the artboard. */
  leadToPart(artboard: string, key: string): boolean {
    const e = this.element(artboard, key);
    if (!e?.component) return false;
    let around = this.node(artboard, key);
    const says = around?.says;
    const isWords = !this.holdsParts(artboard, e) && !e.texts.some((t) => t.trim());
    while (around && !(around.part && this.element(artboard, around.key)?.name === e.component))
      around = around.parent === null ? undefined : this.node(artboard, around.parent);
    const part = around && this.element(artboard, around.key);
    if (!part) return false;
    const { copy, copies } = this.copyOf(artboard, around!.key);
    const valueOf = (name: string) => propData(part, name, copy, copies);
    const setting =
      Object.keys(part.props).find((name) => says && String(valueOf(name) ?? '').trim() === says) ??
      // Made of it, such as the initials of a name.
      Object.entries(isWords ? e.props : {})
        .flatMap(([name, v]) => (MADE_OF.test(name) && 'code' in v ? v.code.trim() : []))
        .find((code) => typeof valueOf(code) === 'string');
    if (!setting) return false;
    this.select({ artboards: [artboard], keys: [around!.key] });
    this.lead(setting);
    return true;
  }

  private retyped(artboard: string, m: Extract<FromFrame, { type: 'retyped' }>) {
    // Only words the person was asked for count, each once.
    const open = this.words.get(artboard) ?? [];
    const asked = open.find((w) => w.key === m.key);
    if (!asked) return;
    this.words.set(
      artboard,
      open.filter((w) => w !== asked),
    );
    // Another element may be open by now, when a double click went straight from one to the next.
    const now = this.state.retyping;
    const reopened = this.words.get(artboard)!.some((w) => w.key === m.key);
    if (now?.artboard === artboard && now.key === m.key && !reopened) {
      this.set({ retyping: null, marking: null });
      this.review.cover();
    }
    if (m.instead) {
      const { piece } = asked;
      // What stands apart from the words around it, such as a label in a row, is a text of its own.
      if (m.instead === 'apart' && piece !== undefined) {
        const key = this.now(artboard, piece, asked.rev);
        if (key) this.retype(artboard, key, asked.all, asked.at, asked.typed, undefined, key);
        return;
      }
      this.focusCanvas();
      if (typeof m.instead === 'object') this.lead(m.instead.setting);
      else if (!this.leadOn(artboard, m.key, m.instead === 'code') && m.instead === 'code')
        this.fromCode(artboard, m.key);
      return;
    }
    this.which(artboard, asked, m);
    const here = m.on && this.now(artboard, m.key, asked.rev);
    const rev = this.revOf(artboard);
    const on = here ? this.rows.beside(artboard, here, m.on!) : null;
    // First of all that follows, so that no key is lost on the way there.
    if (on)
      queueMicrotask(async () => {
        // On the way back all that was typed is written first, so that the cell opens with its new words
        // and those of the others stay.
        const { selection } = this.state;
        if (m.on === -1)
          for (const draft of [...this.drafts.values()])
            if (draft.artboard === artboard) await this.keep(draft);
        // Whoever went on to something else meanwhile stays there.
        if (!this.isPicked(selection)) return this.post(artboard, { type: 'stay' });
        const now = this.now(artboard, on, rev);
        if (now && this.retype(artboard, now)) return;
        // It cannot be typed in now, so the keys are not kept for it.
        this.post(artboard, { type: 'stay' });
        this.focusCanvas();
      });
    else if (m.on) this.post(artboard, { type: 'stay' });
    if (!on && m.how !== 'leave') {
      this.focusCanvas();
      this.handingUntil = performance.now() + HANDING;
      this.early.clear();
    }
    const { fresh, wrote } = asked;
    if (
      fresh &&
      !m.text?.trim() &&
      wrote === undefined &&
      !this.drafts.has(draftOf(artboard, asked))
    )
      return this.unmade(artboard, m.key, asked.rev, asked.tag);
    if (m.text === null) return;
    if (!m.text) {
      this.post(artboard, { type: 'unretype', key: m.key });
      this.set({ note: 'The words were kept. To take the element away, delete it.' });
    }
    // Without words it gets back those it had, also when some were written meanwhile.
    let text = m.text || m.was;
    if (asked.part && typedLike(asked.part.was, text) === null) {
      this.set({
        note: `“${text}” is not a number, and only a number fits here. It was left as it was.`,
      });
      text = String(asked.part.was);
      this.post(artboard, { type: 'unretype', key: m.key });
    }
    const waits = this.drafts.has(draftOf(artboard, asked));
    // Emptied, they come with what they were.
    const looks = m.lettered;
    const same = text === asked.wrote && JSON.stringify(looks) === asked.looked;
    if (same && !waits && this.lost(artboard, asked)) delete asked.wrote;
    if (!same || asked.wrote === undefined || waits)
      void this.keep(this.draft(artboard, asked, text, looks));
    else {
      this.post(artboard, { type: 'unretype' });
      if (asked.over) this.saysOver();
    }
  }

  /** Make the marked words bold, italic or underlined, from the bar over them. */
  letter = (what: Lettering) => {
    const { retyping } = this.state;
    if (retyping) this.post(retyping.artboard, { type: 'letter', what });
  };
  /** Words that come from data look alike. All of them get another look with their element. */
  private lettered(
    artboard: string,
    { key: opened, what, some }: Extract<FromFrame, { type: 'lettered' }>,
  ) {
    const words = this.words.get(artboard)?.find((w) => w.key === opened);
    const key = words && this.now(artboard, words.key, words.rev);
    if (!key) return;
    if (!some) return void this.style(letteringOf(this, this.state).turned(what));
    this.fixed('One word of these cannot look different, because code writes them.');
  }

  /** Whether what was typed and written is not in the code any more. */
  private lost(artboard: string, words: Words): boolean {
    const { wrote, ...typed } = words;
    const to = words.instead ?? words;
    const key = this.now(artboard, to.key, to.rev);
    const e = key ? this.element(artboard, key) : undefined;
    if (!e || wrote === undefined) return false;
    const now = wordsNow(e, words);
    const flat = (all: string) => all.replace(/\s+/g, ' ').trim();
    return now !== null && flat(withOthers(e, typed, wrote).text) !== flat(now);
  }

  private saysOver() {
    const note = 'These words were changed meanwhile. Yours are there now.';
    this.set({ note, offer: { note, label: 'Undo', run: () => this.undo('undo') } });
  }

  /** A key that came to the artboard while the keyboard was on its way back from it. */
  private handed({ type: _, press, ...key }: Extract<FromFrame, { type: 'key' }>) {
    // Only then: an artboard must not press keys by itself. Letting one go is always heard, or the
    // space bar would stay down.
    if (press === 'keydown' && performance.now() > this.handingUntil) return;
    const at = document.activeElement ?? document.body;
    const send = (type: 'keydown' | 'keyup', how: KeyboardEventInit) =>
      at.dispatchEvent(new KeyboardEvent(type, { ...how, bubbles: true, cancelable: true }));
    send(press, key);
    const letGo = press === 'keydown' && this.early.get(key.code ?? '');
    if (!letGo) return;
    this.early.delete(key.code ?? '');
    send('keyup', letGo);
  }

  /**
   * Every key that comes to the page, before anything else has it. The browser brings one that is let
   * go at once, while the artboard's word of its press can still be on the way. It then waits for that.
   */
  hearKey(e: KeyboardEvent) {
    if (e.type === 'keydown') {
      // An artboard that has the keyboard hears it being let go, and the page does not.
      if (!(document.activeElement instanceof HTMLIFrameElement)) this.down.add(e.code);
    } else if (!this.down.delete(e.code) && e.isTrusted && performance.now() <= this.handingUntil) {
      const { key, code, ctrlKey, metaKey, altKey, shiftKey } = e;
      this.early.set(code, { key, code, ctrlKey, metaKey, altKey, shiftKey });
      // One that is held with others may have gone down before the words were done, and no word comes.
      if (!['Alt', 'Control', 'Meta', 'Shift'].includes(key)) e.stopImmediatePropagation();
    }
  }

  /** The page lost the keyboard, and does not hear of keys that are let go. */
  forgetKeys() {
    this.down.clear();
  }

  /** Words are written while they are typed, so that what the page calls saved is. */
  private typing(artboard: string, m: Extract<FromFrame, { type: 'typing' }>) {
    const open = this.words.get(artboard)?.find((w) => w.key === m.key);
    if (!open) return;
    if (!m.text) {
      // Nothing is left of what waits for the artboard to draw it.
      if (m.undrawn) this.forget(draftOf(artboard, open));
      return;
    }
    this.which(artboard, open, m);
    // Half a number is not one yet.
    if (open.part && typedLike(open.part.was, m.text) === null) return;
    const draft = this.draft(artboard, open, m.text, m.lettered);
    // Each version that is written would have the artboard begin anew, and the words never be drawn.
    if (m.undrawn) return;
    draft.timer ??= setTimeout(() => {
      draft.timer = undefined;
      void this.keep(draft);
    }, TYPED);
  }

  /** Remember which words of the element are typed over. */
  private which(artboard: string, words: Words, { line, skip, part, dir }: Which) {
    if (dir !== undefined) words.dir = dir;
    const { from } = words;
    if (!from) return;
    if (line !== undefined && !words.line)
      Object.assign(words, this.lineOf(artboard, from, line, skip ?? [0, 0]));
    const datum = part === undefined ? undefined : from.data?.find((d) => d.part === part);
    if (!datum || words.part) return;
    const copy = datum.each ? Number(words.key.split('~')[1] ?? 0) : 0;
    const was = datum.values[copy];
    if (typeof was === 'string' || typeof was === 'number')
      words.part = { at: part!, copy, was, of: datum.values.length, sample: datum.sample };
  }

  /** The key of an element that a loop may draw several times: the one that is nearest to what is picked. */
  nearestCopy(artboard: string, id: string): string {
    const { selection, layouts } = this.state;
    const nodes = layouts[artboard]?.nodes ?? [];
    const copies = nodes.filter((n) => idOf(n.key) === id);
    if (copies.length < 2 || selection.artboards[0] !== artboard) return id;
    const by = new Map(nodes.map((n) => [n.key, n]));
    const around = (key: string | null | undefined): string[] =>
      key ? [key, ...around(by.get(key)?.parent)] : [];
    const own = copies.map((n) => ({ key: n.key, in: around(n.key) }));
    for (const near of around(selection.keys.at(-1))) {
      const inside = own.filter((c) => c.in.includes(near));
      if (inside.length > 0) return inside[0]!.key;
    }
    return id;
  }

  /** Which copy of its element a key is, and how many a loop draws. */
  copyOf(artboard: string, key: string): { copy: number; copies: number } {
    const [id, n] = key.split('~');
    const nodes = this.state.layouts[artboard]?.nodes ?? [];
    return { copy: Number(n ?? 0), copies: nodes.filter((x) => idOf(x.key) === id).length };
  }

  /** Write words that were typed for a text of version `rev` while it could not be open for them. */
  typedAway(artboard: string, key: string, rev: number, text: string, tag: string) {
    const words = { key, rev, tag };
    void this.keep(this.draft(artboard, words, text));
  }

  private forget(at: string) {
    const draft = this.drafts.get(at);
    if (!draft) return;
    clearTimeout(draft.timer);
    this.drafts.delete(at);
    if (this.drafts.size === 0) this.set({ unwritten: false });
  }

  private draft(artboard: string, words: Words, text: string, lettered?: Lettered): Draft {
    const at = draftOf(artboard, words);
    let draft = this.drafts.get(at);
    if (draft?.words !== words) this.drafts.set(at, (draft = { at, artboard, words, text }));
    draft.text = text;
    draft.lettered = lettered;
    if (!this.state.unwritten) this.set({ unwritten: true });
    return draft;
  }

  /** What has to be in the code for a link in the kit's look. None where the kit has no such component, or
   * where the code has something else by that name. */
  kitLink(artboard: string): Op[] {
    if (!this.state.kit?.components.Link) return [];
    const source = String(sourceOf(this.doc, artboard) ?? '');
    const imported = /import\s*\{(?:[^}]*,)?\s*Link\s*(?:,[^}]*)?\}\s*from\s*['"]@kit['"]/;
    if (/\bLink\b/.test(source) && !imported.test(source)) return [];
    return [{ op: 'import', from: '@kit', name: 'Link', local: 'Link' }];
  }

  /** Write the words of a draft. While the canvas is away they wait, and are written once it is back. */
  private keep(draft: Draft): Promise<void> {
    clearTimeout(draft.timer);
    draft.timer = undefined;
    return (draft.kept ??= this.writeWords(draft).finally(() => (draft.kept = undefined)));
  }
  private async writeWords(draft: Draft) {
    const { artboard, at, words } = draft;
    const last = () => this.drafts.get(at) === draft;
    // A style that comes from code cannot be set. The words are kept all the same.
    let plain = false;
    for (let tries = 0; tries < 5 && last() && this.editable; tries++) {
      const { text, lettered } = draft;
      let gone = false;
      let lost = false;
      let styled = false;
      let refused = false;
      let there = text;
      let over = false;
      const written = await this.edit(
        artboard,
        () => {
          const to = words.instead ?? words;
          const key = this.now(artboard, to.key, to.rev);
          gone = !key;
          if (!key) return null;
          const id = idOf(key);
          const e = this.element(artboard, key, words.part?.sample);
          ({ text: there, over } = withOthers(e, words, text));
          const look = this.writingOf(artboard, words, lettered);
          const said = words.instead ? { text } : writtenAs(e, words, { text, there }, look);
          gone = lost = !said;
          if (!said) return null;
          // What others wrote is a step back from here.
          if (over) words.tag = this.aStep();
          const { style: looks, words: some } = said as LastWords;
          const lines = linesIn(e, there, words);
          const style = plain || !(looks || lines) ? null : { ...looks, ...lines };
          styled = !!style || !!some?.some((w) => w.in?.some((a) => a.style));
          if (plain && some) (said as LastWords).words = unstyled(some);
          const saying = (said as LastWords).words;
          const dir = e && dirOf(e, words, text);
          const link = saying?.some(leads) ? this.kitLink(artboard) : [];
          if (link.length > 0) (said as LastWords).words = withKitLinks(saying!);
          return [
            ...link,
            wordsOp(id, said),
            ...(dir === undefined ? [] : [{ op: 'setProp', id, name: 'dir', value: dir } as Op]),
            ...(style ? [{ op: 'setStyle', id, style } as Op] : []),
          ];
        },
        { tag: () => words.tag, typed: true, refused: () => (refused = true) },
      );
      if (written) {
        [words.wrote, words.there, words.looked] = [text, there, JSON.stringify(lettered)];
        this.shaped(artboard, words);
      }
      if (written && over) words.over = true;
      if (written && (draft.text !== text || draft.lettered !== lettered)) {
        // More was typed meanwhile.
        tries = -1;
        continue;
      }
      if (written || gone) {
        if (last()) this.drafts.delete(at);
        this.post(artboard, {
          type: 'unretype',
          ...(gone ? { key: words.key } : { saved: words.key }),
        });
        if (lost)
          this.offerWords('These words were changed by someone else at the same time.', text);
        else if (gone) await this.putBack(artboard, words, text);
        if (written && plain)
          this.set({
            note: 'The style of these words comes from code, so their lines show as one. Ask the AI to keep them apart.',
          });
        else if (written && words.over && !this.words.get(artboard)?.includes(words))
          this.saysOver();
        break;
      }
      if (styled && refused && this.editable) {
        plain = true;
        continue;
      }
      // The engine may have stopped just now, before the page knows of it.
      await new Promise((again) => setTimeout(again, 500));
    }
    if (last() && this.editable) {
      // What is wrong was said by the edit.
      this.drafts.delete(at);
      this.post(artboard, { type: 'unretype', key: words.key });
    } else if (last()) this.set({ note: null });
    if (this.drafts.size === 0 && this.state.unwritten) this.set({ unwritten: false });
  }

  private writingOf(artboard: string, { rev }: Words, lettered?: Lettered): Writing {
    return {
      lettered,
      elements: this.elementsOf(artboard),
      now: (id) => this.now(artboard, id, rev),
      value: (what, on) => letteringValue(this.state.kit, what, on),
    };
  }

  /** Remember the elements around words as they were just written, to tell when others change them. */
  private shaped(artboard: string, words: Words) {
    const key = this.now(artboard, words.key, words.rev);
    const e = key && this.element(artboard, key);
    const found = e && words.line && lineIn(e, words.line, words.there);
    if (found) words.shape = shapeOf(found.said, this.elementsOf(artboard));
  }

  /** What was typed in was taken away meanwhile: the words go in a text where it was. */
  private async putBack(artboard: string, words: Words, text: string) {
    const { from, place, fresh } = words;
    if (!text.trim() || (!fresh && from?.texts.join(' ') === text)) return;
    const note = 'What you were writing in was removed meanwhile. Your words are in a text there.';
    const back = await this.edit(
      artboard,
      () => {
        const on = this.rootOf(artboard);
        if (!on) return null;
        const at = { x: (place?.x ?? 48) - on.origin.x, y: (place?.y ?? 48) - on.origin.y };
        const jsx = textJsx(at, place && Math.max(24, place.w), text);
        return [{ op: 'insert', parent: on.root, index: on.index, jsx }];
      },
      {
        tag: words.tag,
        typed: true,
        made: ([key]) => (words.instead = key ? { key, rev: this.revOf(artboard) } : undefined),
      },
    );
    if (back) words.wrote = text;
    if (back) this.set({ note, offer: { note, label: 'Undo', run: () => this.undo('undo') } });
    else this.offerWords('What you were writing in was removed meanwhile.', text);
  }

  /** Words that have no place any more can still be taken along. */
  private offerWords(why: string, text: string) {
    const note = `${why} Your words are not on the canvas.`;
    const run = () =>
      void navigator.clipboard.writeText(text).then(
        () => this.set({ note: null, offer: null, spoken: 'Your words are copied.' }),
        () => this.set({ note: `Your words: ${text}`, offer: null }),
      );
    this.set({ note, offer: { note, label: 'Copy your words', run } });
  }

  /** The page goes, and its own edits with it: the engine writes the words that still wait for one. */
  private lastWords = () => {
    const typed = [...this.drafts.values()];
    for (const artboard of new Set(typed.map((draft) => draft.artboard))) {
      const source = sourceOf(this.link.doc, artboard)?.toString();
      if (!source) continue;
      // Only an edit of this page is known to go with the elements that were drawn before it.
      const drawn = source === this.state.drawn[artboard]?.source;
      const ahead = this.ahead.get(artboard);
      if (!drawn && ahead?.source !== source) continue;
      const drafts = typed.filter((draft) => draft.artboard === artboard);
      const words = drafts.flatMap(({ words, text, lettered }) => {
        const now = this.now(artboard, words.key, words.rev);
        const key = now && !drawn ? keyIn(ahead!.ids, now)?.[0] : now;
        if (!key) return [];
        const all = drawn ? this.state.drawn[artboard]!.elements : ahead!.next.elements;
        const found = all.find((x) => x.id === idOf(key));
        const e = found && withSample(found, words.part?.sample);
        const { text: whole } = withOthers(e, words, text);
        const { now: here, ...look } = this.writingOf(artboard, words, lettered);
        const after = (id: string) => {
          const at = here(id);
          return at && !drawn ? (keyIn(ahead!.ids, at)?.[0] ?? null) : at;
        };
        const said = writtenAs(
          e,
          words,
          { text, there: whole },
          { ...look, elements: all, now: after },
        );
        if (!said) return [];
        const style = { ...said.style, ...linesIn(e, whole, words) };
        const turn = e && dirOf(e, words, whole);
        return {
          id: idOf(key),
          ...said,
          ...(Object.keys(style).length > 0 ? { style } : {}),
          ...(turn === undefined ? {} : { dir: turn ?? '' }),
        };
      });
      if (words.length > 0) this.studio.lastWords(artboard, source, words);
    }
  };

  /** Puts the keyboard back on the canvas. The canvas sets this once it is drawn. */
  focusCanvas: () => void = () => {};
  /** An artboard was drawn anew, without what a drag shows on it. The canvas sets this too. */
  redrawn: (artboard: string) => void = () => {};
  /** Opens the name of an artboard for typing. The canvas sets this too. */
  rename: (artboard: string) => void = () => {};

  // Comments.

  /** Where on the canvas an artboard is that a comment can be on, one that is only suggested included. */
  private groundOf(id: string): { name: string; box: Box } | null {
    const a = this.state.design.artboards.find((x) => x.id === id);
    if (a) return { name: a.name, box: this.shownBox(a) };
    const s = this.review.list.find((x) => x.artboard === id && this.review.adds(x));
    const box = s && this.review.boxOf(s);
    return box ? { name: this.review.nameOf(s), box } : null;
  }

  /** Where the elements of an artboard are as it shows, by the ids they have in the design. */
  private laidOf(id: string): { id: string; node: LaidOut }[] {
    const over = this.review.covering(id);
    if (!over)
      return (this.state.layouts[id]?.nodes ?? []).map((node) => ({ id: idOf(node.key), node }));
    const preview = this.state.previews[over.id];
    const was = new Map(Object.entries(preview?.ids ?? {}).map(([then, now]) => [now, then]));
    return (preview?.nodes ?? []).flatMap((node) => {
      const id = was.get(idOf(node.key));
      return id ? [{ id, node }] : [];
    });
  }

  /** The elements of an artboard where they show, which a suggestion that covers it may change. */
  nodesShown(artboard: string): LaidOut[] {
    const nodes = this.state.layouts[artboard]?.nodes ?? [];
    const over = this.review.covering(artboard);
    if (!over) return nodes;
    // Until what is suggested is drawn, the artboard shows as it is.
    const preview = this.state.previews[over.id];
    if (!preview?.loaded || preview.nodes.length === 0) return nodes;
    const copy = (key: string) => key.slice(idOf(key).length);
    const shown = new Map(this.laidOf(artboard).map(({ id, node }) => [id + copy(node.key), node]));
    return nodes.flatMap((n) => {
      const at = shown.get(n.key);
      return at ? { ...n, box: at.box, seen: at.seen } : [];
    });
  }

  find = (anchor: Anchor, turn?: number): Found => {
    const { artboard, at, elements = [], copies = [] } = anchor;
    const { drawn, design } = this.state;
    // About several artboards, it is on those that are left of them.
    if (anchor.artboards && elements.length === 0) {
      const boxes = anchor.artboards.flatMap((id) => this.groundOf(id)?.box ?? []);
      const [id] = anchor.artboards.filter((x) => this.groundOf(x));
      if (id === undefined || boxes.length < 2)
        return this.find({ artboard: id ?? anchor.artboard! }, turn);
      return { ...this.find({ artboard: id }, turn), boxes, name: `${boxes.length} artboards` };
    }
    if (!artboard)
      return { at: at ?? null, boxes: [], gone: false, name: design.title || 'the design' };
    const on = this.groundOf(artboard);
    if (!on) return { at: null, boxes: [], gone: true, name: 'an artboard that is gone' };
    const { box, name } = on;
    const onCanvas = <T extends Point>(p: T): T => ({ ...p, x: p.x + box.x, y: p.y + box.y });
    const spot = at && onCanvas(at);
    const now = elements.flatMap((id) =>
      turn === undefined ? id : (this.now(artboard, id, turn) ?? []),
    );
    const there = now.flatMap((key) => this.element(artboard, key) ?? []);
    const laid = this.laidOf(artboard);
    // In a list that has changed, a comment stays with its row.
    const told = new Map(
      copies.map((c) => [c.element, copies.filter((x) => x.element === c.element)]),
    );
    const drawnIn = laid.map((n) => n.node);
    let lost = laid.length > 0 && told.size > 0;
    const nodes = [...new Set(now)].flatMap((key) => {
      const which = told.get(idOf(key));
      if (which) {
        // The first says for all the rest what is written with it.
        told.delete(idOf(key));
        const all = this.copiesAt(
          laid.filter((n) => n.id === idOf(key)).map((n) => n.node),
          drawnIn,
        );
        // Where none is drawn, the list is empty or hidden just now.
        if (all.length === 0) lost = false;
        const found = which.flatMap((one) => sameCopy(all, one) ?? []);
        if (found.length > 0) lost = false;
        return found;
      }
      // A loop draws an element several times: the comment is on the one it was made on.
      if (copies.some((c) => c.element === idOf(key))) return [];
      const all = laid.filter((n) => n.id === idOf(key));
      lost = false;
      const one =
        all.find(({ node }) => node.key === key && key !== idOf(key)) ??
        all.find(({ node }) => at && contains(node.box, at)) ??
        all[0];
      return one?.node ?? [];
    });
    const boxes = nodes.map((n) => onCanvas(n.box));
    const tags = there.map((e) => this.called(artboard, e.id)!.name);
    const what = tags.length > 2 ? `${tags.length} elements` : tags.join(' and ');
    // Code that does not compile, or did not yet, says nothing about what is gone.
    const known = !!drawn[artboard] && drawn[artboard].errors.length === 0;
    const all = around(boxes) ?? (elements.length === 0 && !spot ? box : null);
    const { within: inIt } = anchor;
    const [first] = boxes;
    // The place in it goes along with the element, and stays in it when that is smaller now.
    const pressed = first &&
      inIt && {
        x: first.x + Math.min(inIt.x, first.w),
        y: first.y + Math.min(inIt.y, first.h),
      };
    const corner = !pressed && all ? { x: all.x + all.w, y: all.y } : null;
    return {
      at: pressed ?? corner ?? spot ?? { x: box.x + box.w, y: box.y },
      corner: !pressed && (!!corner || !spot),
      whole: elements.length === 0 && !spot,
      ground: {
        own: box,
        others: [
          ...design.artboards.filter((a) => a.id !== artboard).map(this.shownBox),
          ...this.addedBoxes(artboard),
        ],
      },
      boxes: boxes.length > 0 ? boxes : elements.length === 0 && !spot ? [box] : [],
      gone: elements.length > 0 && known && (there.length === 0 || lost),
      name: what ? `${what}, ${name}` : name,
    };
  };

  /** By the first of them, which is another object in each layout. */
  private copiesSeen = new WeakMap<LaidOut, Copy[]>();
  private copiesAt(all: LaidOut[], nodes: LaidOut[]): Copy[] {
    const [first] = all;
    if (!first) return [];
    const seen = this.copiesSeen.get(first);
    if (seen) return seen;
    const made = copiesOf(all, nodes);
    this.copiesSeen.set(first, made);
    return made;
  }

  /** What a comment at a place on an artboard is about, or nothing when it is about the place itself. */
  private commentedAt(id: string, p: Point) {
    const { box } = this.groundOf(id)!;
    const laid = this.laidOf(id);
    const hit = elementAt(
      laid.map((n) => n.node),
      box,
      { x: px(p.x - box.x), y: px(p.y - box.y) },
    );
    return hit && laid.find((n) => n.node === hit)!;
  }
  /** The same by the key that `nodesShown` has, to outline it before the press. */
  aimedAt(id: string, p: Point): string | null {
    const on = this.commentedAt(id, p);
    if (!on) return null;
    return this.review.covering(id)
      ? on.id + on.node.key.slice(idOf(on.node.key).length)
      : on.node.key;
  }

  /** Write a comment about what is at a place on the canvas. */
  commentAt(p: Point, artboard?: string, ask = false) {
    const { design } = this.state;
    this.set({ hovered: null });
    if (artboard) return this.talk.write({ artboard }, 0, ask);
    const ids = [
      ...design.artboards.map((a) => a.id).reverse(),
      ...this.review.list.filter(this.review.adds).map((s) => s.artboard),
    ];
    const id = ids.find((x) => contains(this.groundOf(x)!.box, p));
    if (!id) return this.talk.write({ at: { x: px(p.x), y: px(p.y) } }, 0, ask);
    const { box } = this.groundOf(id)!;
    const at = { x: px(p.x - box.x), y: px(p.y - box.y) };
    const on = this.commentedAt(id, p);
    // Under a suggestion the keys are the suggestion's own, and the id is the design's.
    const key = on && (this.review.covering(id) ? on.id : on.node.key);
    const anchor: Anchor = { artboard: id, ...(key ? this.about(id, [key]) : {}), at };
    // Beside something small the pin covers none of it. On something large it is where the press was.
    if (on && (on.node.box.w > LARGE.w || on.node.box.h > LARGE.h))
      anchor.within = { x: px(at.x - on.node.box.x), y: px(at.y - on.node.box.y) };
    this.talk.write(anchor, this.revOf(id), ask);
  }

  /** Write a comment about what is picked. */
  commentOnSelection = () => this.sayOnSelection(false);
  askAboutSelection = () => this.sayOnSelection(true);
  private sayOnSelection(ask: boolean) {
    const { artboards, keys } = this.state.selection;
    const [artboard] = artboards;
    if (!artboard) {
      // With nothing selected, it is about what the person looks at.
      const { view, window } = this.state;
      const middle = { x: window.w / 2, y: window.h / 2 };
      return ask ? this.commentAt(toCanvas(view, middle), undefined, true) : undefined;
    }
    if (artboards.length > 1) {
      // In the order of the design, whichever was picked first.
      const all = this.state.design.artboards.map((a) => a.id).filter((x) => artboards.includes(x));
      return this.talk.write({ artboard: all[0]!, artboards: all }, 0, ask);
    }
    // The middle of the first one tells it from its copies, when a loop draws it several times.
    const box = keys.map((key) => this.node(artboard, key)).find((n) => n)?.box;
    const at = box && { at: { x: px(box.x + box.w / 2), y: px(box.y + box.h / 2) } };
    const anchor: Anchor = { artboard, ...this.about(artboard, keys), ...at };
    // It can have moved since something was written about it and not sent.
    this.talk.write(this.talk.notSentOn(anchor) ?? anchor, this.revOf(artboard), ask);
  }

  /** Ask Claude about something of the canvas itself, which its words or its name tell apart. */
  askAbout(at: Point, words: string) {
    const quote = [...words.replace(/\s+/g, ' ').trim()].slice(0, 200).join('');
    this.talk.write({ at: { x: px(at.x), y: px(at.y) }, ...(quote ? { quote } : {}) }, 0, true);
  }

  /** Ask Claude about a link: about what leads to the other artboard. */
  askAboutLink({ from }: Flow) {
    const { artboard, element } = from;
    this.talk.write(
      { artboard, ...(element ? this.about(artboard, [element], false) : {}) },
      this.revOf(artboard),
      true,
    );
  }

  /** An element as it shows: as it is, or as the suggestion that covers its artboard has it. */
  private elementShown(artboard: string, key: string): SourceElement | undefined {
    const over = this.review.covering(artboard);
    const preview = over && this.state.previews[over.id];
    const then = preview?.ids[idOf(key)];
    return preview?.drawn?.elements.find((e) => e.id === then) ?? this.element(artboard, key);
  }

  /** Which are meant of what a loop draws several times, in words that tell them apart. */
  private copiesIn(artboard: string | undefined, keys: string[]): Pick<Anchor, 'copies'> {
    const nodes = (artboard && this.state.layouts[artboard]?.nodes) || [];
    const known = new Map<string, Copy[]>();
    const picked = new Set(keys);
    const copies = keys.slice(0, 500).flatMap((key, i): OneOf[] => {
      const id = idOf(key);
      let all = known.get(id);
      if (!all) {
        const same = nodes.filter((n) => idOf(n.key) === id);
        known.set(id, (all = copiesOf(same, nodes)));
      }
      const at = all.findIndex((c) => c.node.key === key);
      // All of them are the element itself.
      if (all.length < 2 || at < 0 || all.every((c) => picked.has(c.node.key))) return [];
      const which = { element: id, n: at + 1, of: all.length };
      const { words, row } = all[at]!;
      // Of many, the words of the first ones say enough.
      if (i >= 20) return [which];
      return [{ ...which, ...(words ? { words } : {}), ...(row ? { row } : {}) }];
    });
    return copies.length > 0 ? { copies } : {};
  }

  /** Elements, with the words of a single one that holds only words. */
  private about(
    artboard: string,
    elements: string[],
    /** Whether they are certain ones of those that a loop draws, and not all of them. */
    certain = true,
  ): Pick<Anchor, 'elements' | 'quote' | 'copies'> {
    if (elements.length === 0) return {};
    const { copies } =
      certain && !this.review.covering(artboard) ? this.copiesIn(artboard, elements) : {};
    if (copies) {
      const quote = elements.length === 1 ? copies[0]!.words : undefined;
      return { elements, copies, ...(quote ? { quote } : {}) };
    }
    const only = elements.length === 1 ? this.elementShown(artboard, elements[0]!) : undefined;
    const quote = only?.text
      ? [...only.texts.join(' ').replace(/\s+/g, ' ').trim()].slice(0, 200).join('')
      : '';
    return { elements, ...(quote ? { quote } : {}) };
  }

  /** What is said of copies, by the names that their elements have now. */
  private copiesNow(artboard: string, copies: OneOf[], turn: number): Pick<Anchor, 'copies'> {
    const all = copies.flatMap((c) => {
      const key = this.now(artboard, c.element, turn);
      return key ? { ...c, element: idOf(key) } : [];
    });
    return all.length > 0 ? { copies: all } : {};
  }

  /** The ids of elements are written into the code first, so that they last through later edits. */
  settle = async (anchor: Anchor, turn: number): Promise<Anchor | null> => {
    const { artboard, elements = [], copies = [], ...rest } = anchor;
    if (!artboard || elements.length === 0) return anchor;
    const which = () => this.copiesNow(artboard, copies, turn);
    const found = () => [
      ...new Set(elements.flatMap((key) => this.now(artboard, key, turn) ?? []).map(idOf)),
    ];
    // In a copy they are written into the code once the comment is back.
    if (this.copy) return { artboard, elements: found(), ...which(), ...rest };
    let done = found().length > 0;
    // One at a time, so that each only adds its own few letters to the code.
    for (let i = 0; done && i < found().length; i++) {
      const pin = (): Op[] =>
        found()
          .slice(i, i + 1)
          .map((id) => ({ op: 'pin', id }));
      done = await this.edit(artboard, pin, { quiet: true });
    }
    if (done) return { artboard, elements: found(), ...which(), ...rest };
    // Taken away while the comment was being written: it is about the place then.
    return this.editable && found().length === 0 ? { artboard, ...rest } : null;
  };

  leave = (anchor: Anchor, turn: number) => {
    const { copies = [], ...said } = anchor;
    const { artboard, elements } = said;
    if (!artboard || !elements) return { anchor };
    const now = elements.flatMap((id) => this.now(artboard, id, turn) ?? []);
    return {
      anchor: { ...said, elements: now, ...this.copiesNow(artboard, copies, turn) },
      mark: this.named.get(artboard),
    };
  };

  versionOf = ({ artboard }: Anchor) => (artboard ? Math.max(1, this.revOf(artboard)) : 0);

  comeBack = (anchor: Anchor, mark?: string): Anchor => {
    const { artboard, elements, copies: _, ...rest } = anchor;
    if (!artboard || !elements) return anchor;
    const source = String(sourceOf(this.doc, artboard) ?? '');
    const now = this.named.get(artboard) ?? markOf(source);
    // Left again before the artboard is drawn, the ids are still those of this code.
    this.named.set(artboard, now);
    if (now === mark) return anchor;
    // Ids go by place, but for those that are written in the code. It is about the place when one of
    // them is not: "make these the same" says something else about fewer elements.
    const sure = elements.every((key) => source.includes(`data-dc-id="${idOf(key)}"`));
    return sure ? anchor : { artboard, ...rest };
  };

  asPicked = () => {
    const { selection } = this.state;
    return () => this.select(selection);
  };

  me = (): Promise<string> => this.studio.me();
  standing = (thread: string) => askedIn('design', this.path, thread);
  say = (spoken: string) => this.set({ spoken });
  bring = ({ at, boxes }: Found) => {
    const box = around([...boxes, ...(at ? [{ ...at, w: 0, h: 0 }] : [])]);
    if (box) this.look(revealed(this.state.view, box, this.state.window, 80));
  };

  goToClaude = () => {
    const { artboard, elements } = this.state.claude ?? {};
    if (!artboard) return;
    const there = this.find({ artboard, elements });
    this.bring(there.boxes.length > 0 ? there : this.find({ artboard }));
  };

  // Artboards.

  /** Move artboards by so much from where they were in `from`, whatever became of their places since. */
  moveArtboards(from: Artboard[], by: Point, copies = false) {
    if (!this.guard()) return;
    const ids = from.map((a) => a.id);
    const list = this.state.design.artboards.filter((a) => ids.includes(a.id));
    const was = (a: Artboard) => from.find((x) => x.id === a.id)!;
    if (copies) {
      // A copy right over the original would hide it.
      if (px(by.x) === 0 && px(by.y) === 0) return;
      const made: string[] = [];
      const own = new Map<string, string>();
      this.person(() => {
        for (const a of list) {
          const at = { x: px(was(a).x + by.x), y: px(was(a).y + by.y) };
          const id = copyArtboard(this.link.doc, a.id, at);
          if (id) made.push(id);
          if (id) own.set(a.id, id);
        }
        copyLinks(this.link.doc, own);
      });
      this.pickMade(made, ids);
      this.keepDistance(made[0] ?? '', list[0] && was(list[0]));
      this.set({ spoken: made.length > 1 ? 'Artboards duplicated.' : 'Artboard duplicated.' });
      return;
    }
    this.shift(
      list,
      list.map((a) => ({ x: was(a).x + by.x - a.x, y: was(a).y + by.y - a.y })),
    );
  }

  // References.

  /** Put references on the canvas that the studio has the files of. */
  addReferences(references: Reference[]): boolean {
    if (!this.guard()) return false;
    const map = this.link.doc.getMap('references');
    this.person(() => references.forEach((r) => map.set(r.id, JSON.stringify(r))));
    return true;
  }

  moveReferences(ids: string[], by: Point, tag?: string) {
    if (!this.guard()) return;
    this.person(() => {
      for (const r of this.state.design.references)
        if (ids.includes(r.id))
          setReference(this.link.doc, r.id, { x: px(r.x + by.x), y: px(r.y + by.y) });
    }, tag);
  }

  /** Take references off the canvas that nothing is drawn from, in one step with what had the same `tag`. */
  usedUp(ids: string[], tag: string) {
    const { design } = this.state;
    const idle = ids.filter((id) => drawnFrom(design, id).length === 0);
    if (idle.length === 0 || !this.guard()) return;
    this.person(() => idle.forEach((id) => removeReference(this.link.doc, id)), tag, Infinity);
  }

  /** Put `what` into an artboard. `make` gets the element that is picked in it, if there is one. */
  putIn(
    artboard: string,
    what: string,
    make: (after?: string) => Op[] | null,
    tag?: string,
    made?: (ids: string[]) => void,
  ): Promise<boolean> {
    const held = this.hold();
    return this.edit(
      artboard,
      () => {
        const { artboards, keys } = held();
        const last = artboards[0] === artboard ? keys.at(-1) : undefined;
        const ops = make(last && idOf(last));
        if (!ops) this.set({ note: `This artboard has nothing that can hold ${what}.` });
        return ops;
      },
      { select: held, tag, made },
    );
  }

  /**
   * What goes after all the others in the flow can come to lie on what was placed freely there. Then it is placed
   * freely too, below everything. `foot` is how high the artboard has to be for that.
   */
  private offOthers(artboard: string, put: LaidOut[], board: Box): { ops: Op[]; foot: number } {
    const none = { ops: [], foot: 0 };
    const nodes = this.state.layouts[artboard]?.nodes ?? [];
    const keys = new Set(put.map((n) => n.key));
    const near = nodes.filter((n) => n.parent === put[0]!.parent && !n.free);
    if (!near.slice(-put.length).every((n) => keys.has(n.key))) return none;
    const around = new Set<string>();
    for (let key = put[0]!.parent; key; key = this.node(artboard, key)?.parent ?? null)
      around.add(key);
    const isIn = (n: LaidOut | undefined): boolean =>
      !!n && (keys.has(n.key) || (!!n.parent && isIn(this.node(artboard, n.parent) ?? undefined)));
    const others = nodes.filter((n) => !around.has(n.key) && !isIn(n));
    const back = (b: Box) => b.w * b.h >= board.w * board.h * 0.95;
    // What the others lie on already is there for that, such as a panel behind them.
    const under = (b: Box) => near.some((n) => !keys.has(n.key) && meets(n.box, b));
    const free = others
      .filter((n) => n.free && !back(n.box) && meets(n.box, board) && !under(n.box))
      .map((n) => n.box);
    if (!put.some((n) => free.some((b) => meets(b, n.box)))) return none;
    const taken = others.map((n) => n.box);
    let foot = 0;
    const ops = put.map((node): Op => {
      const { box, from } = node;
      const ends = taken.filter((b) => !back(b) && meets(b, board)).map((b) => b.y + b.h);
      const below = { ...box, y: Math.ceil(Math.max(0, ...ends)) + APART };
      const to = below.y + box.h <= board.h ? below : roomFor(box, board, taken, this.step * 6);
      taken.push({ ...box, x: to.x, y: to.y });
      if (to.y + box.h > board.h) foot = Math.max(foot, Math.ceil(to.y + box.h + APART));
      const style = this.element(artboard, node.key)?.style;
      return {
        op: 'setStyle',
        id: idOf(node.key),
        style: {
          position: 'absolute',
          left: px(to.x - from.x),
          top: px(to.y - from.y),
          // One that is as wide as its words stays so.
          ...(style?.alignSelf ? { alignSelf: null } : { width: Math.ceil(box.w) }),
        },
      };
    });
    return { ops, foot };
  }

  /**
   * Move what the step `tag` just put somewhere by itself to where it covers nothing. Only now that it is
   * drawn is its size known, for which it has to start where nothing makes it narrower. What was dropped at
   * `p` has its middle there from then on. It is part of that step, so nothing moves when something else was
   * done since.
   */
  async makeRoom(
    artboard: string,
    ids: string[],
    tag: string,
    p?: Point,
    /** How high each is for its width, where that is known before it is drawn. */
    shapes: (number | null)[] = [],
  ) {
    const rev = this.revOf(artboard);
    // In line at once, ahead of what the person does next.
    void this.inTurn(artboard, () => this.settled(artboard));
    /** How high the artboard has to be for what found no room on it. */
    let high = 0;
    await this.edit(
      artboard,
      () => {
        high = 0;
        const a = this.state.design.artboards.find((x) => x.id === artboard);
        if (!a || this.lastTag?.tag !== tag) return null;
        const board = { x: 0, y: 0, w: a.width, h: a.height };
        const put = ids.flatMap((id, i): LaidOut[] => {
          const node = this.node(artboard, this.now(artboard, id, rev) ?? '');
          const [high, box] = [shapes[i], node?.box];
          return node && box ? [high ? { ...node, box: { ...box, h: box.w * high } } : node] : [];
        });
        if (!p && put.length > 0 && put.every((n) => !n.free)) {
          const { ops, foot } = this.offOthers(artboard, put, board);
          high = foot;
          return ops;
        }
        return ids.flatMap((id): Op[] => {
          const node = this.node(artboard, this.now(artboard, id, rev) ?? '');
          if (!node?.free || !node.at) return [];
          const { box, at } = node;
          const beside = (this.state.layouts[artboard]?.nodes ?? []).filter(
            (n) => n.parent === node.parent && n.key !== node.key,
          );
          const taken = beside.map((n) => n.box);
          let to = p
            ? middleAt(p, box, board, taken, this.step * 6)
            : roomFor(box, board, taken, this.step * 6);
          // A higher artboard is no way out of what gets higher with it, so that counts as its ground.
          if (!p && to.y + box.h > a.height) {
            const firm = beside.filter((n) => !this.stretches(artboard, n.key)).map((n) => n.box);
            if (firm.length < taken.length) to = roomFor(box, board, firm, this.step * 6);
          }
          if (!p && taken.length > 0 && to.y + box.h > a.height) {
            // What is held at the foot goes down with it, and needs its room there.
            const foot = taken.filter((b) => b.y > a.height / 2 && b.y + b.h >= a.height - 1);
            const bar = Math.max(0, ...foot.map((b) => a.height - b.y));
            high = Math.max(high, Math.ceil(to.y + box.h + APART + bar));
          }
          const by = { x: Math.round(to.x - box.x), y: Math.round(to.y - box.y) };
          if (!by.x && !by.y) return [];
          const style = this.at(
            this.element(artboard, node.key),
            {
              x: at.x + by.x,
              y: at.y + by.y,
            },
            node,
          );
          return [{ op: 'setStyle', id: idOf(node.key), style }];
        });
      },
      { tag, typed: true },
    );
    const a = this.artboard(artboard);
    if (!a || high <= a.height || this.lastTag?.tag !== tag || !this.editable) return;
    this.person(
      () => {
        setArtboard(this.link.doc, artboard, { height: high });
        this.roomFor([{ id: artboard, was: a.height, height: high }]);
      },
      tag,
      Infinity,
    );
    this.set({ note: `${a.name} is now ${high} pixels high, so that everything on it shows.` });
  }

  /** Whether something is as high as what it is in lets it be. */
  private stretches(artboard: string, key: string): boolean {
    const style = this.element(artboard, key)?.style ?? {};
    const { height, minHeight } = style;
    const share = [height, minHeight].some((v) => v && 'value' in v && /%/.test(String(v.value)));
    return share || !!style.inset || !!(style.top && style.bottom);
  }

  /** The straight line that is picked, whose ends can go elsewhere. */
  straight(artboard: string, node: LaidOut): Straight | null {
    return straightOf(this.state.drawn[artboard]?.elements ?? [], node);
  }
  /** Give a straight line other ends. */
  straighten(artboard: string, { node, path }: Straight, ends: Ends, rev: number) {
    return this.edit(artboard, () => {
      const [id, line] = [node.key, path].map((key) => this.now(artboard, key, rev));
      const now = id && this.node(artboard, id);
      if (!id || !line || !now || !now.at) return null;
      const { box, viewBox, d } = drawnBetween(ends);
      const to = { x: now.at.x + box.x - now.box.x, y: now.at.y + box.y - now.box.y };
      const style: StyleValues = {
        ...this.at(this.element(artboard, id), to, now),
        width: box.w,
        height: box.h,
      };
      return [
        { op: 'setStyle', id, style },
        { op: 'setProp', id, name: 'viewBox', value: viewBox },
        { op: 'setProp', id: line, name: 'd', value: d },
      ];
    });
  }

  changeArtboard = (id: string, fields: Partial<Artboard>, tag?: string) => {
    if (!this.guard()) return;
    this.person(() => setArtboard(this.link.doc, id, fields), tag);
  };

  /** How many pixels of what an artboard holds are past its lower edge. */
  belowEdge = (id: string): number => {
    const layout = this.state.layouts[id];
    if (!layout) return 0;
    const a = this.state.reach?.artboard === id && this.artboard(id);
    if (!a) return belowEdge(layout.nodes, layout.height);
    // What ends where the frame does got higher with it.
    const own = layout.nodes.filter(({ box }) => Math.abs(box.y + box.h - layout.height) > 1);
    return belowEdge(own, a.height);
  };
  /** The picked artboards that hold more than they show, or the one that something is picked on. */
  private get cut(): string[] {
    return this.state.selection.artboards.filter((id) => this.belowEdge(id) > 0);
  }
  get canFitHeight(): boolean {
    return this.editable && this.cut.length > 0;
  }
  /** Make artboards as high as what they hold: these, or those that are picked. */
  fitHeight = async (ids = this.cut) => {
    const { reach } = this.state;
    const higher = reach && ids.includes(reach.artboard) && this.artboard(reach.artboard);
    if (higher) {
      // What it holds is known at the height that it has.
      this.set({ reach: null });
      await this.measuredAt(higher.id, higher.height);
    }
    const list = ids.flatMap((id) => {
      const [a, below] = [this.artboard(id), this.belowEdge(id)];
      return a && below > 0
        ? [{ id, name: a.name, was: a.height, height: Math.round(a.height) + below }]
        : [];
    });
    if (list.length === 0 || !this.guard()) return;
    if (!(await this.raise(list, `fit ${ids.join()}`))) return;
    this.set({
      spoken:
        list.length === 1
          ? `Now ${list[0]!.height} pixels high, as what it holds.`
          : `${list.length} artboards are now as high as what they hold.`,
    });
  };
  /**
   * Make an artboard as high as what it holds after the step `tag` put something in its layout, when that has more
   * past the edge than the `was` pixels there were before. It is part of that step. What lies freely has no part in
   * it, since it can stand over the edge on purpose. Runs in the artboard's turn.
   */
  private async growWith(id: string, made: string[], was: number, tag: string) {
    const rev = this.revOf(id);
    const stands = () => this.lastTag?.tag === tag && this.editable;
    let { note } = this.state;
    /** Says whether there is nothing more to do. */
    const grow = async (): Promise<boolean> => {
      await this.settled(id);
      const nodes = made.flatMap((one) => this.node(id, this.now(id, one, rev) ?? '') ?? []);
      if (!stands() || (nodes.length > 0 && nodes.every((n) => n.free))) return true;
      const { reach } = this.state;
      const higher = reach?.artboard === id && this.artboard(id);
      if (higher) {
        // What it holds is known at the height that it has.
        this.set({ reach: null });
        await this.measuredAt(id, higher.height);
      }
      const [a, below] = [this.artboard(id), this.belowEdge(id)];
      if (!a || !stands() || below <= was) {
        const { selection } = this.state;
        if (higher && !this.state.reach && selection.artboards[0] === id && selection.keys.length)
          this.set({ reach });
        return !a || !stands();
      }
      const height = Math.round(a.height) + below;
      if (!(await this.raise([{ id, name: a.name, was: a.height, height }], tag, true)))
        return true;
      was = 0;
      const said = `${a.name} is now ${height} pixels high, so that everything on it shows.`;
      // What was said since, such as that a file could not be read, matters more.
      if (this.state.note === note) this.set({ note: (note = said) });
      else this.set({ spoken: said });
      if (this.state.selection.artboards.join() === id) this.reveal();
      return false;
    };
    if (await grow()) return;
    // In a layout a picture has its height only once its file is there, also in a component of the kit.
    void (async () => {
      const until = Date.now() + 2000;
      while (Date.now() < until) {
        await this.laidOutWhen(() => !stands() || this.belowEdge(id) > was);
        if (this.belowEdge(id) <= was || (await this.inTurn(id, grow))) return;
      }
    })();
  }
  /** Give artboards other heights, with room for them. Says whether all have them now, and why one could not. */
  private async raise(
    list: { id: string; name: string; was: number; height: number }[],
    tag: string,
    /** It is worked out by the page, so that it counts as no step. */
    own = false,
  ): Promise<boolean> {
    const { doc } = this.link;
    const step = (work: () => void) => {
      this.person(work, tag, Infinity);
      if (own) this.made -= 1;
    };
    let takeBack = () => {};
    step(() => {
      list.forEach(({ id, height }) => setArtboard(doc, id, { height }));
      takeBack = this.roomFor(list);
    });
    // What it holds can get taller with it, such as a part that is as high as the window. Then no height fits.
    await Promise.all(list.map(({ id, height }) => this.measuredAt(id, height)));
    const still = list.filter(({ id, height }) => this.artboard(id)?.height === height);
    // It was undone meanwhile.
    if (still.length === 0 || !this.editable) return false;
    const grew = still.filter(
      ({ id, height }) => this.isDrawnAt(id, height) && this.belowEdge(id) > 0,
    );
    if (grew.length === 0) return true;
    // Once something else was done, this is no step that anyone knows of.
    const back = this.lastTag?.tag === tag ? step : (work: () => void) => doc.transact(work);
    back(() => {
      grew.forEach(({ id, was }) => setArtboard(doc, id, { height: was }));
      takeBack();
    });
    // Those that did fit keep the room they need.
    const fits = list.filter((one) => !grew.includes(one));
    if (fits.length > 0) back(() => void this.roomFor(fits));
    const names = grew.length === 1 ? grew[0]!.name : `${grew.length} artboards`;
    this.set({
      note: `The height of ${names} stays as it was: a part of the content is as high as the artboard, and gets taller with it.`,
    });
    return false;
  }
  /** Move what is below artboards that got higher down, for as far as they need. Gives what takes that back. */
  private roomFor(grown: { id: string; was: number; height: number }[]): () => void {
    const { doc } = this.link;
    const { artboards, notes, references } = this.state.design;
    const ids = grown.map(({ id }) => id);
    const own = grown.flatMap(({ id, was, height }) => {
      const a = this.artboard(id);
      return a ? [{ a, box: { ...boxOf(a), h: was }, height }] : [];
    });
    const boards = [...own.map(({ a }) => a), ...artboards.filter((a) => !ids.includes(a.id))];
    // Those that are only suggested stand on the canvas as well.
    const added = this.state.design.suggestions.filter((s) => this.review.adds(s));
    const others = [
      ...boards.slice(own.length),
      ...notes,
      ...references,
      ...added.map((s) => s.after!.board),
    ];
    const by = roomBelow(own, others.map(boxOf));
    const move = (way: 1 | -1) => {
      const { design } = this.state;
      const to = <T extends { id: string; y: number }>(were: T[], now: T[], from: number) =>
        were.flatMap(({ id }, i) => {
          const one = by[from + i] ? now.find((x) => x.id === id) : undefined;
          return one ? [{ one, id, y: one.y + way * by[from + i]! }] : [];
        });
      for (const { id, y } of to(boards, design.artboards, 0)) setArtboard(doc, id, { y });
      for (const { one, y } of to(notes, design.notes, boards.length)) putNote(doc, { ...one, y });
      for (const { id, y } of to(references, design.references, boards.length + notes.length))
        setReference(doc, id, { y });
      const from = boards.length + notes.length + references.length;
      added.forEach(({ id }, i) => by[from + i] && moveAdded(doc, id, way * by[from + i]!));
    };
    move(1);
    return () => move(-1);
  }
  /** How often in a row an artboard got higher for words that were still below its edge. */
  private reaching = 0;
  /**
   * An artboard shows what is below its edge while words are typed there, and for as long as something on it
   * stays picked. Words that go down with the edge never get there, so it stops after a few tries in a row.
   */
  private reachDown(id: string) {
    const { retyping, layouts, reach } = this.state;
    const [a, layout] = [this.artboard(id), layouts[id]];
    if (!a || !layout || retyping?.artboard !== id) return;
    const shown = this.shownBox(a).h;
    const key = this.now(id, retyping.key, retyping.rev);
    const words = key && this.node(id, key);
    if (!words || Math.abs(layout.height - shown) > 1) return;
    const { y, h } = words.typing ?? words.box;
    const foot = Math.ceil(y + h);
    if (reach?.artboard !== id || foot + 24 <= shown) this.reaching = 0;
    if (foot <= a.height + 2 || foot + 24 <= shown) return;
    if (this.reaching >= 4) return;
    this.reaching++;
    this.set({ reach: { artboard: id, height: foot + 24 } });
  }
  /** Wait until an artboard is laid out at this height, for as long as that usually takes. */
  private measuredAt = (id: string, height: number) =>
    this.laidOutWhen(() => this.isDrawnAt(id, height));
  /** Whether the layout is from a frame of that height, or a higher one while words below the edge show. */
  private isDrawnAt(id: string, height: number) {
    const { reach, layouts } = this.state;
    return (
      layouts[id]?.height === (reach?.artboard === id ? Math.max(height, reach.height) : height)
    );
  }
  /** Wait until layouts show something, for two seconds at most. */
  async laidOutWhen(holds: () => boolean) {
    const until = Date.now() + 2000;
    while (!holds() && Date.now() < until)
      await new Promise<void>((done) => {
        this.laidOut.push(done);
        setTimeout(done, 250);
      });
  }

  /** Say how many seconds a video of an artboard is. Null says it is no animation. */
  setAnimation = (id: string, seconds: number | null) =>
    this.changeArtboard(
      id,
      { animation: seconds === null ? undefined : { seconds } },
      `animation ${id}`,
    );

  /** Draw artboards as wireframes, or in full. */
  setFidelity = (ids: string[], fidelity: 'full' | 'wireframe') => {
    const list = this.state.design.artboards.filter(
      (a) => ids.includes(a.id) && (a.fidelity ?? 'full') !== fidelity,
    );
    if (list.length === 0 || !this.guard()) return;
    this.person(() => {
      // Full is what counts when nothing is said.
      const to = fidelity === 'full' ? undefined : fidelity;
      for (const a of list) setArtboard(this.link.doc, a.id, { fidelity: to });
    });
    const how = fidelity === 'full' ? 'in full fidelity' : 'as wireframes';
    this.set({ spoken: `Drawn ${how}.` });
  };

  /** What switching between wireframe and full is about: the picked artboards, or all of them. */
  private get sketched(): Artboard[] {
    const { design, selection } = this.state;
    const picked = design.artboards.filter((a) => selection.artboards.includes(a.id));
    return picked.length > 0 ? picked : design.artboards;
  }
  get isWireframe(): boolean {
    return this.sketched.some((a) => a.fidelity === 'wireframe');
  }
  toggleWireframe = () =>
    this.setFidelity(
      this.sketched.map((a) => a.id),
      this.isWireframe ? 'full' : 'wireframe',
    );

  // Variants.

  /** The artboard that the picked one belongs with: what it is a variant of, or itself. */
  private get explored(): Artboard | undefined {
    const a = this.current;
    const { artboards } = this.state.design;
    return a?.kind === 'variant' ? artboards.find((x) => x.id === a.of) : (a ?? undefined);
  }
  get hasVariants(): boolean {
    return !!this.explored && variantsOf(this.state.design, this.explored.id).length > 0;
  }
  /** Bring an artboard and its variants into view together. */
  compareVariants = () => {
    const of = this.explored;
    if (!of) return;
    const all = [of, ...variantsOf(this.state.design, of.id)];
    const box = around(all.map(this.shownBox));
    if (box) this.look(fitted(box, this.state.window));
    this.set({ spoken: `${of.name} and its variants, side by side.` });
  };

  /** An artboard as it shows, which may be as a suggestion has it, with its code compiled. */
  private shown(a: Artboard): { whole: Whole; drawn: Compiled } | null {
    const over = this.review.covering(a.id);
    const preview = over && this.state.previews[over.id];
    const whole = over ? preview?.result : wholeOf(this.link.doc, a.id);
    const drawn = over ? preview?.drawn : this.state.drawn[a.id];
    if (!whole || !drawn?.code || drawn.errors.length > 0 || (over && this.review.blocked(over)))
      return null;
    return { whole, drawn };
  }
  get canUseVariant(): boolean {
    const a = this.current;
    return this.editable && a?.kind === 'variant' && !!this.explored && !!this.shown(a);
  }
  /** Give the artboard a variant belongs to the look of that variant, which stays. */
  useVariant = async () => {
    const [a, of] = [this.current, this.explored];
    if (!a || !of || !this.canUseVariant || !this.guard()) return;
    // Once the edits to both are in.
    await this.inTurn(a.id, () => this.inTurn(of.id, () => this.wear(a, of)));
  };

  private async wear(a: Artboard, of: Artboard) {
    const { doc } = this.link;
    // Someone else may change the artboard while the studio works; then it is asked again.
    for (let tries = 0; tries < 4; tries++) {
      await this.compile(a.id);
      const [from, now] = [this.shown(a), wholeOf(doc, of.id)];
      if (!from || !now) break;
      const { width, height, fidelity, animation } = from.whole.board;
      let fitted: Replaced;
      let drawn: Compiled;
      try {
        fitted = await this.studio.replace(of.id, now.source, from.whole.source);
        drawn = await this.studio.compile(of.id, fitted.source);
      } catch {
        break;
      }
      if (this.link.doc !== doc || !this.editable) break;
      if (JSON.stringify(wholeOf(doc, of.id)) !== JSON.stringify(now)) continue;
      const board = { ...now.board, width, height, fidelity, animation };
      this.replace(of.id, { board, source: fitted.source }, { drawn, ids: fitted.ids }, () => {
        const tweaks = doc.getMap('tweaks');
        for (const key of [...tweaks.keys()]) if (key.startsWith(`${of.id}/`)) tweaks.delete(key);
        for (const [key, value] of [...tweaks])
          if (key.startsWith(`${a.id}/`)) tweaks.set(of.id + key.slice(a.id.length), value);
      });
      this.select({ artboards: [of.id], keys: [] });
      this.reveal();
      const lost = fitted.gone.length > 0;
      this.set({
        note: `${of.name} now looks like ${a.name}.${lost ? ' Some of its comments or links point at things this variant does not have.' : ''} Undo brings it back.`,
      });
      return;
    }
    this.set({ note: `Nothing changed: ${a.name} could not be used just now.` });
  }

  // Sample data and states.

  takeSamples = (id: string, names: unknown) => {
    const all = sampleNames(names);
    const { samples } = this.state;
    if (JSON.stringify(samples[id] ?? []) === JSON.stringify(all)) return;
    const other = this.showsOther(id);
    this.set({ samples: { ...samples, [id]: all } });
    // Whether it is to be measured was decided before these names were known.
    if (this.showsOther(id) !== other) this.tune(id);
  };

  /** Whether an artboard shows other data than it does by itself, which is not what the check is about. */
  private showsOther(id: string): boolean {
    const { samples } = this.state;
    return Object.hasOwn(samples, id) && sampleOf(this.state, id) !== samples[id]![0];
  }

  /** The sets that artboards show in place of their first one, by the artboard. */
  otherSamples(): Record<string, string> {
    const { design, samples, sampled } = this.state;
    return Object.fromEntries(
      design.artboards.flatMap(({ id }) => {
        if (this.showsOther(id)) return [[id, sampleOf(this.state, id)!]];
        // The frame of one that is far from the view has not told its sets yet.
        const waits = !Object.hasOwn(samples, id) && Object.hasOwn(sampled, id);
        return waits ? [[id, sampled[id]!]] : [];
      }),
    );
  }

  /** What the check says of an artboard, as it shows now: other sample data can go on below the edge. */
  foundOn(a: Artboard): Checked | undefined {
    const found = this.state.found[a.id];
    if (!this.showsOther(a.id)) return found;
    const list = (found?.list ?? []).filter((f) => f.rule !== 'below-edge');
    const below = this.belowEdge(a.id);
    if (below > 0)
      list.push({
        rule: 'below-edge',
        severity: 'warning',
        artboard: a.id,
        message: `${below} px of what it holds are below its edge. Playing scrolls to them, but pictures and exports leave them out. A height of ${Math.round(a.height) + below} px shows all of it.`,
      });
    return list.length > 0 ? { list, rev: found?.rev ?? 0 } : undefined;
  }

  /** What to call the element that a finding is about, with its words, and where it is. */
  aboutOf(artboard: string, finding: Finding, rev: number): { key: string; name: string } | null {
    const key = finding.element ? this.now(artboard, finding.element, rev) : null;
    const called = key ? this.called(artboard, key) : null;
    if (!key || !called) return null;
    const words = called.words.trim();
    const short = words.length > 40 ? `${words.slice(0, 40).trimEnd()}…` : words;
    return { key, name: short ? `${called.name} “${short}”` : called.name };
  }

  showSample = (id: string, name: string) => {
    this.set({ sampled: { ...this.state.sampled, [id]: name } });
    if (!this.copy) keepSamples(this.path, this.state.sampled);
    this.tune(id);
    this.review.refresh();
  };

  /** Pick an artboard and bring it into view. */
  showArtboard = (id: string) => {
    this.select({ artboards: [id], keys: [] });
    this.reveal();
  };

  /** Add an artboard for a state of a screen, which begins as a copy of it. */
  addState = (screen: string, state: string) => {
    const from = this.artboard(screen);
    if (!from || !this.guard()) return;
    const label = stateLabel(state);
    let made: string | null = null;
    this.person(() => {
      const at = placeForState(withSuggested(this.state.design), from);
      made = copyArtboard(this.link.doc, screen, at, {
        id: `${screen.slice(0, 40)}-${state
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .slice(0, 20)}`,
        board: { kind: 'state', of: screen, state, name: `${from.name}, ${label.toLowerCase()}` },
        after: statesOf(this.state.design.artboards, screen).at(-1)?.id,
      });
      if (made) copyLinks(this.link.doc, new Map([[screen, made]]));
    });
    if (!made) return;
    this.pickMade([made], [screen]);
    this.reveal();
    const name = `${from.name}, ${label.toLowerCase()}`;
    const note = `“${name}” begins as a copy of ${from.name}. Change it by hand, or have the AI draw it.`;
    const run = () => void this.askForState(screen, made!);
    this.set({ note, offer: { note, label: 'Ask AI', claude: true, run } });
    // The button is gone, and the next key is for the new artboard.
    this.focusCanvas();
  };

  /** The states of a screen that nothing was drawn on yet: they are empty, or still copies of it. */
  private copiesOf(screen: string): Artboard[] {
    const { artboards, tweaks } = this.state.design;
    const looks = (id: string) => {
      const set = Object.entries(tweaks.get(id) ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
      return JSON.stringify([withoutIds(String(sourceOf(this.doc, id) ?? '')), set]);
    };
    const usual = looks(screen);
    return statesOf(artboards, screen).filter(
      (a) => looks(a.id) === usual || isEmptySource(String(sourceOf(this.doc, a.id) ?? '')),
    );
  }

  /** What to ask Claude for, to have every state of a screen, or null when nothing is missing. */
  wantedStates(screen: string): string | null {
    const { design, kit } = this.state;
    return statesToDraw(withSuggested(design), screen, this.copiesOf(screen), kit?.states);
  }

  /** Have Claude draw the states a screen still lacks. */
  askForStates = async (screen: string) => {
    const words = this.wantedStates(screen);
    if (!words) return;
    await this.talk.askInSight({ artboard: screen }, words);
  };

  /** The same for one that was just added. */
  private async askForState(screen: string, id: string) {
    const { design } = this.state;
    const added = design.artboards.filter((a) => a.id === id);
    const words = statesToDraw(design.artboards, screen, added, { screen: [], optional: [] });
    if (words) await this.talk.askInSight({ artboard: screen }, words);
  }

  /** Have Claude write the design as a folder to build the real feature from. */
  askForHandoff = async () => {
    const { design, selection } = this.state;
    const artboard = selection.artboards[0] ?? design.artboards[0]?.id;
    if (!artboard) return;
    const words = 'Hand the whole design off, with /design-canvas:handoff.';
    // It is about all of the design, so once is enough, whatever is picked by then.
    const { design: all } = this.state;
    const asked = all.artboards.find((a) => this.talk.waits({ artboard: a.id }, words));
    await this.talk.askInSight({ artboard: asked?.id ?? artboard }, words);
  };

  /** Whether anything of an artboard is drawn, also when it is how it looked before. */
  showsSomething = (id: string): boolean => {
    const { layouts } = this.state;
    // An artboard can be called what every object has, such as `constructor`.
    return Object.hasOwn(layouts, id) && layouts[id]!.nodes.length > 0;
  };

  /** The thread in which Claude was asked to repair an artboard and has not answered yet. */
  askedToRepair = (id: string) => this.talk.waiting({ artboard: id }, REPAIR);

  /** Ask Claude to repair an artboard that cannot be drawn. */
  askToRepair = async (id: string): Promise<boolean> =>
    !!this.askedToRepair(id) || this.talk.ask({ artboard: id }, REPAIR);

  /** Take back what Claude changed last. */
  undoClaudes = () => this.claudes.undo();

  // Links between artboards.

  artboard = (id: string): Artboard | undefined =>
    this.state.design.artboards.find((a) => a.id === id);

  toggleFlows = () => {
    const flowView = !this.state.flowView;
    this.set({
      flowView,
      link: null,
      spoken: flowView
        ? this.state.design.flows.length > 0
          ? 'Links shown.'
          : howToLink(this)
        : 'Links hidden.',
    });
  };

  pickLink = (id: string) => {
    this.select(NONE);
    this.set({ link: id, hovered: null });
  };

  /**
   * Link an artboard, or an element of it by its key when the code was `rev`, to another artboard. A
   * hotspot that has a link for this trigger leads to the new place instead.
   */
  linkTo = async (
    artboard: string,
    key: string | null,
    to: string,
    rev: number,
    trigger: Trigger = 'click',
  ): Promise<string | null> => {
    if (!this.guard()) return null;
    const spot = await this.settle({ artboard, elements: key ? [key] : [] }, rev);
    const element = spot?.elements?.[0];
    const [from, target] = [this.artboard(artboard), this.artboard(to)];
    if ((key && !element) || !from || !target) {
      this.set({ note: 'Nothing was linked: it has changed meanwhile.' });
      return null;
    }
    const { flows } = this.state.design;
    const hotspot = { artboard, ...(element ? { element } : {}) };
    const old = linkOf(flows, hotspot, trigger);
    const id = old?.id ?? newId(flows, artboard, to);
    if (old) this.changeLink(id, { to });
    else {
      const delay = trigger === 'delay' ? { delay: WAIT } : {};
      const flow: Flow = { id, from: hotspot, to, trigger, ...delay, transition: 'instant' };
      this.person(() => this.doc.getMap('flows').set(id, JSON.stringify(flow)));
    }
    this.set({ spoken: `Linked to ${target.name}.` });
    return id;
  };

  /** Link something from the canvas, and pick the link unless the person has gone on meanwhile. */
  drawLink = async (artboard: string, key: string | null, to: string, rev: number) => {
    const held = this.hold();
    const id = await this.linkTo(artboard, key, to, rev);
    const { flowView, playing } = this.state;
    if (id && flowView && !playing && this.isPicked(held())) this.pickLink(id);
  };

  changeLink = (id: string, fields: Partial<Flow>, again = false) => {
    if (!this.guard()) return;
    const flows = this.doc.getMap('flows');
    const now = flows.get(id);
    if (typeof now !== 'string') return;
    // What this version does not know about a link stays in it.
    const next = JSON.stringify({ ...(JSON.parse(now) as Flow), ...fields });
    if (next !== now) this.person(() => flows.set(id, next), again ? `link ${id}` : undefined);
  };

  removeLink = (id: string) => {
    if (!this.guard()) return;
    this.person(() => this.doc.getMap('flows').delete(id));
    if (this.state.link) this.focusCanvas();
    this.set({ link: null, spoken: 'Link removed.' });
  };

  // Looking.

  look = (view: View) =>
    // What was under the pointer moves away from it.
    this.set(this.state.hovered ? { view, hovered: null } : { view });

  resizedWindow(size: Size) {
    this.set({ window: size });
    this.place();
  }

  /** Show the whole design the first time there is one, and a window to show it in. */
  private place() {
    if (this.placed || !this.state.synced || this.state.window.w === 0) return;
    this.placed = true;
    this.showWhole();
    this.showPlace(takePlace());
  }

  /** Show an artboard, a note or a reference that the address asks for, such as one that a search found. */
  private showPlace(at: string | null) {
    const { design, window } = this.state;
    const artboard = design.artboards.find((a) => a.id === at);
    const beside = [...design.notes, ...design.references].find((one) => one.id === at);
    const box = artboard ? this.shownBox(artboard) : beside && boxOf(beside);
    if (!box) return;
    if (artboard) this.select({ artboards: [artboard.id], keys: [] });
    this.look(closeTo(box, { ...window, h: window.h - DOCK }));
  }

  private showWhole() {
    this.fit();
    const [first, ...more] = this.state.design.artboards;
    // So small that nothing can be read, it opens on the first one instead.
    const { w, h } = this.state.window;
    const alone = more.length === 0 && !isLow({ w, h: h - DOCK });
    if (first && !alone && this.state.view.zoom < READABLE) {
      this.look(closeTo(this.shownBox(first), { w, h: h - DOCK }));
    }
    this.chosen = this.state.view;
  }

  fit = () => {
    const { design, window } = this.state;
    const all = around([
      ...design.artboards.map(boxOf),
      ...design.notes.map(boxOf),
      ...design.references.map(boxOf),
      ...design.suggestions.flatMap((s) => (this.review.adds(s) ? boxOf(s.after!.board) : [])),
    ]);
    if (!all) return;
    // The toolbar of what is near the top of an artboard goes over its name.
    const isReviewed = design.suggestions.length > 0;
    this.look(
      clearOfReview(all, window, isReviewed, (size) => fitted(all, size, 1, undefined, ABOVE)),
    );
  };

  /** Where the selection is on the canvas. */
  selectedBox(): Box | null {
    const { selection, design, references } = this.state;
    if (references.length > 0)
      return around(design.references.filter((r) => references.includes(r.id)).map(boxOf));
    const a = this.current;
    if (a && selection.keys.length > 0) {
      const nodes = selection.keys.flatMap((k) => this.node(a.id, k) ?? []);
      const box = around(nodes.map((n) => n.opens ?? n.box));
      // Not drawn yet: the artboard stands for what is on it.
      return box ? { ...box, x: box.x + a.x, y: box.y + a.y } : boxOf(a);
    }
    const picked = design.artboards.filter((x) => selection.artboards.includes(x.id));
    return around(picked.map(this.shownBox));
  }

  /** Where an artboard is shown, which a suggestion that covers it may change. */
  shownBox = (a: Artboard): Box => {
    const over = this.review.covering(a.id);
    const box = (over && this.review.boxOf(over)) || boxOf(a);
    const { reach } = this.state;
    return reach?.artboard === a.id ? { ...box, h: Math.max(box.h, reach.height) } : box;
  };

  /** Bring what is selected beside a `card` of the page that would lie over it, smaller where it has to be. */
  keepClear = (card: Box) => {
    const stage = document.getElementById('dz-stage')?.getBoundingClientRect();
    const box = this.selectedBox();
    if (!stage || !box) return;
    const { view, window } = this.state;
    const at = toScreen(view, box);
    const over = { ...card, x: card.x - stage.x, y: card.y - stage.y };
    const free = over.x - 16;
    if (!meets(at, over) || free < 240) return;
    const h = window.h - DOCK;
    const zoom = Math.min(view.zoom, (free - 16) / box.w);
    const left = free - box.w * zoom;
    // One that is higher than the window begins at its top.
    const top = Math.max(16, (h - box.h * zoom) / 2);
    const y = zoom === view.zoom ? view.y : top - box.y * zoom;
    this.look({ zoom, x: left - box.x * zoom, y });
  };

  fitSelection = () => {
    const box = this.selectedBox();
    const { w, h } = this.state.window;
    if (box) this.look(closeTo(box, { w, h: h - DOCK }, 2, undefined, ABOVE));
  };

  /** Bring what was just made and picked on an artboard into view once it is laid out, unless the person has gone
   * on by then. */
  async revealMade(artboard: string) {
    const { selection: was, view } = this.state;
    const rev = this.revOf(artboard);
    await this.settled(artboard);
    const { selection: is } = this.state;
    const same =
      is.artboards.join() === artboard &&
      is.keys.length > 0 &&
      is.keys.join() === was.keys.map((key) => this.now(artboard, key, rev)).join();
    if (same && this.state.view === view) this.reveal();
  }

  /** Bring the selection into view, moving no further than it takes. */
  reveal = () => {
    const box = this.selectedBox();
    if (box) {
      const { view, window } = this.state;
      this.look(revealed(view, box, window));
    }
  };

  private get middle(): Point {
    const { w, h } = this.state.window;
    return { x: w / 2, y: h / 2 };
  }
  zoomTo = (zoom: number) => this.look(zoomed(this.state.view, zoom, this.middle));
  zoomBy = (by: 1 | -1) => {
    const { view, window, design } = this.state;
    const all = [
      ...design.artboards.map(this.shownBox),
      ...design.notes.map(boxOf),
      ...design.references.map(boxOf),
      ...design.suggestions.flatMap((s) => (this.review.adds(s) ? boxOf(s.after!.board) : [])),
    ];
    const size = { ...window, h: window.h - DOCK };
    this.look(zoomedIn(view, stepped(view.zoom, by), all, size, this.selectedBox()));
  };
}
