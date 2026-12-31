// Everything the page of a board knows and does, apart from drawing it: the live board, what is
// selected, the tool in hand, and every change the person makes.
import type { Opened } from '../ContextMenu';
import type { BoardMenuOn } from './BoardMenu';
import { same } from '../merge';
import type { Then } from './versions';
import { Claudes, type Steps } from '../claudes';
import { FORGOT, Undoing } from '../undo';
import type { Offer } from '../Notice';
import { fromClipboard, NO_CLIPBOARD, packed, toClipboard, unpacked } from '../clipboard';
import { takePlace, type ConnectionState } from '@canvas/design';
import type * as Y from 'yjs';
import { PERSON, type Mode } from '../design';
import {
  contains,
  aligned,
  around,
  distributed,
  freePlace,
  holds,
  meets,
  grownBy,
  resized,
  type Axis,
  type Box,
  type Point,
  type Side,
  type Sides,
} from '../geometry';
import { bring, drawingIn, MOST_FILES, problemsOf } from '../files';
import { picturesOf, read, type Pictured } from '../copied';
import { simplified } from '../ink';
import { hasWords } from '../matching';
import { goesOnFrom, holdsAll, mergeWords } from '../mergeWords';
import { boldIn, turnedBold, withBolds, type Range } from './bolds';
import { pastedOf, piecesPasted } from './pasted';
import { awayNote, connect, type AtWork, type Link } from '../link';
import type { Shows } from '../review';
import { askedIn, whoAmI } from '../studio';
import { Talk, type Found, type Ground } from '../talk';
import type { Anchor } from '../threads';
import type { BoardTool } from '../tools';
import { resend, type Unsent } from '../unsent';
import {
  ABOVE,
  DOCK,
  fitted as viewOf,
  partway,
  revealed,
  closeTo,
  isLow,
  isShort,
  LEGIBLE,
  stepped,
  zoomedIn,
  toScreen,
  zoomed,
  type Size,
  type View,
  clearOfReview,
  seeing,
  toCanvas,
} from '../view';
import {
  MOST,
  SIZES,
  addsTo,
  afterTwins,
  isTwin,
  loosened,
  boundTo,
  boxOf,
  sectionsOf,
  goneAlong,
  titled,
  holdsWords,
  farTitles,
  inOrder,
  raised,
  isFar,
  isBold,
  looseEnds,
  movedWith,
  newId,
  readItem,
  removal,
  reworded,
  settledIn,
  titleBox,
  shifted,
  withGroups,
  write,
  type Color,
  type End,
  type Item,
  type Items,
  type Shape,
} from './items';
import { equal } from '../json';
import { Lines, spotOn } from './lines';
import { besideEdge, emptyAfter, hasNext, nextTo, roomFor } from './next';
import { Media, assetUrl, take, type Taken } from './media';
import {
  accepting,
  adds,
  carried,
  placed,
  readSuggestions,
  rejecting,
  roomTaken,
  standing,
  withSuggestions,
  writePlaces,
  type ItemSuggestion,
  type Mark,
} from './review';
import { distanceTo, isOn, middle, outline } from './shapes';
import { steppedSize } from './letters';
import {
  fitted,
  hugged,
  kept,
  range,
  reset,
  resizedBy,
  roomy,
  widened,
  scaled,
  sizeOf,
  linkIn,
  notesOf,
  labelBox,
  MOST_NOTES,
} from './words';

export interface Finding {
  words: string;
  /** Goes up each time the bar is asked for. */
  again: number;
}

export interface State {
  connection: ConnectionState;
  /** Whether the studio answers and has no such board. It may still come. */
  gone: boolean;
  synced: boolean;
  /** Whether something changed here is not in the files yet. */
  unsaved: boolean;
  /** Whether Claude changed something that can be taken back or made again. */
  claudes: Steps;
  /** What a press beside the note does, for the note it was made for. */
  offer: Offer | null;
  title: string;
  items: Items;
  /** The same, from the back to the front. */
  order: Item[];
  /** Claude's suggestions, the oldest first. */
  suggestions: ItemSuggestion[];
  /** The board as it is drawn: with the suggestions in it that show as they would be. */
  shown: Items;
  layers: Item[];
  /** The items those are about, and how to draw them. */
  marks: ReadonlyMap<string, Mark>;
  /** The suggestions that show as it is now. */
  before: ReadonlySet<string>;
  /** The suggestion the person is at. */
  reviewing: string | null;
  mode: Mode;
  selection: string[];
  tool: BoardTool;
  /** The item that an arrow from the selected one would go to, chosen with the keys. */
  target: string | null;
  /** Whether the arrow tool draws a plain line. */
  plain: boolean;
  /** The shape and the sticker the tools put down next. */
  shape: Shape;
  sticker: string;
  /** The item whose words are open for typing. */
  writing: string | null;
  /** The words that are looked for, while the bar for it is open. */
  finding: Finding | null;
  view: View;
  window: Size;
  /** How high the card of the suggestion that is looked at is. */
  cardHeight: number;
  /** Something the person should read. */
  note: string | null;
  /** The same for screen readers, and what a key press did. */
  spoken: string;
  claude: AtWork | null;
  /** Whether the board goes along to where Claude works. */
  following: boolean;
  /** Where Claude changed the board just now. */
  work: Box | null;
  /** Where it did while the person was busy elsewhere. */
  missed: Box | null;
  /** Counts the pictures that came to be drawn. */
  pictures: number;
  /** The menu of a right click, while it is open. */
  menu: Opened<BoardMenuOn> | null;
  /** The video that plays. */
  playing: string | null;
  /** The canvas started again, and what could be undone before cannot any more. Said once, when asked for. */
  forgot: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** Presses of the same key closer together than this undo as one. */
const TOGETHER = 1000;
/** How near a press comes to an arrow or a stroke to be on it, in screen pixels. */
const NEAR = 7;
/** How near an item an arrow is let go to be attached to it, on the screen. */
const ATTACH = 16;
/** How long the board stays put after the person did something, before it goes along with Claude. */
const PAUSE = 15_000;
/** How long it takes to get there, and how long it is marked where Claude worked. */
const GLIDE = 450;
const SHOWN = 4000;
/** Room around where Claude works, clear of the tools. */
const ROUND = 96;
/** The part of the window that the tools leave open. */
const clear = ({ w, h }: Size): Size => ({ w, h: h - DOCK });
const FOLLOWS = 'design-canvas.follows-claude';
const keptFollowing = (): boolean => {
  try {
    return localStorage.getItem(FOLLOWS) === 'true';
  } catch {
    return false;
  }
};
/** How large a picture comes in at most, how far apart several are, and how many go in a row. */
const LONGEST = 480;
/** What a move changes of an item. */
const PLACE = { x: 0, y: 0, z: 0 };
/** The space around what is pasted. */
const GAP = 20;
const BETWEEN = 24;
const ABREAST = 4;
const MODES: Mode[] = ['auto', 'suggest', 'direct'];

const NAMES: Record<string, string> = {
  note: 'Sticky note',
  shape: 'Shape',
  text: 'Text',
  arrow: 'Arrow',
  section: 'Section',
  image: 'Picture',
  video: 'Video',
  stroke: 'Drawing',
  sticker: 'Sticker',
};
export const nameOf = (item: Item): string => NAMES[item.type] ?? 'Item';

/** What a press on the board puts down. */
type Placed = Exclude<BoardTool, 'select' | 'hand' | 'arrow' | 'stroke'>;
export const places = (tool: BoardTool): tool is Placed =>
  !['select', 'hand', 'arrow', 'stroke'].includes(tool);

/** Whether a drag at that corner makes the words larger, and not only their box. */
export const scales = (item: Item, sides: Sides): boolean =>
  item.type === 'text' && !!(sides.left || sides.right) && !!(sides.top || sides.bottom);

/** Whether an arrow can be bound to it. */
export const canHoldArrow = (item: Item): boolean =>
  ['note', 'shape', 'text', 'image', 'video'].includes(item.type);
export const canWrite = (item: Item): boolean =>
  ['note', 'shape', 'text', 'section', 'arrow'].includes(item.type);

const count = (n: number) => (n === 1 ? '1 item' : `${n} items`);

const boxAround = (items: Item[]): Box => around(items.map(boxOf))!;

/** The box around items, with the ends of arrows that are on nothing. */
export const aroundAll = (items: Item[]): Box | null =>
  around(items.flatMap((i) => (i.type === 'arrow' ? looseEnds(i) : [boxOf(i)])));

const samePlace = (a: End, b: End | undefined): boolean =>
  a.item === undefined && b?.item === undefined && a.x === b?.x && a.y === b?.y;

/** An item in words, with the first of its own. */
const named = (item: Item): string => {
  const words = item.text?.replace(/\s+/g, ' ').trim() ?? '';
  const some = words.length > 40 ? `${words.slice(0, 39).trimEnd()}…` : words;
  return some ? `${nameOf(item)} “${some}”` : nameOf(item);
};

/** The items in what was copied from a board, if that is what the HTML is. */
function readHeld(html: string): { board: string; items: unknown[] } | null {
  try {
    const own = JSON.parse(unpacked(html) ?? 'null') as { board?: unknown; items?: unknown } | null;
    if (typeof own?.board !== 'string' || !Array.isArray(own.items)) return null;
    return { board: own.board, items: own.items };
  } catch {
    return null;
  }
}

/** The words of an item as a comment on it quotes them. */
const quoted = (text = '') => [...text.replace(/\s+/g, ' ').trim()].slice(0, 200).join('');

const LOCKED = 'It is locked, so it stays as it is. Unlock it first.';

const HOW_TO_CONNECT = 'Press what the arrow goes to, or choose it with Tab and press Enter.';

/** How many of the texts there were are kept while somebody types, to find what others began from. */
const MOST_WERE = 500;
/** How long nothing is typed before what others wrote comes into the words, in milliseconds. */
const JOIN_AFTER = 600;

export class BoardEditor implements Ground {
  private state: State = {
    connection: 'connecting',
    synced: false,
    unsaved: false,
    claudes: null,
    offer: null,
    gone: false,
    title: '',
    items: new Map(),
    order: [],
    suggestions: [],
    shown: new Map(),
    layers: [],
    marks: new Map(),
    before: new Set(),
    reviewing: null,
    mode: 'auto',
    selection: [],
    tool: 'select',
    target: null,
    plain: false,
    shape: 'rectangle',
    sticker: 'thumbs-up',
    writing: null,
    finding: null,
    view: { x: 0, y: 0, zoom: 1 },
    window: { w: 0, h: 0 },
    cardHeight: 96,
    note: null,
    spoken: '',
    claude: null,
    following: keptFollowing(),
    work: null,
    missed: null,
    pictures: 0,
    playing: null,
    menu: null,
    forgot: false,
    canUndo: false,
    canRedo: false,
  };
  private listeners = new Set<() => void>();
  private readonly link: Link;
  private undoing: Undoing | null = null;
  private lastTag: { tag: string; at: number } | null = null;
  private placed = false;
  /** The colour each kind was last given, for the next one. */
  private colors = new Map<string, Color>();
  /** The lines of the arrows as the board is drawn, with what is suggested. */
  readonly lines = new Lines();
  /** What the pictures and videos look like. */
  readonly media: Media;
  readonly talk = new Talk(this);
  /** Takes back what Claude did last. */
  readonly claudes: Claudes;
  /** Puts the keyboard back on the board. The stage sets it. */
  focusCanvas: () => void = () => {};

  private refusals = 0;
  /** Counts what was accepted, so each time is a step of its own. */
  private accepts = 0;

  readonly known: string;

  constructor(readonly path: string) {
    this.known = `board:${path}`;
    this.media = new Media(path, () => this.set({ pictures: this.state.pictures + 1 }));
    this.claudes = new Claudes(this, `board:${path}`);
    this.link = connect(`board:${path}`, {
      state: (connection) => {
        const back = connection === 'connected' && this.state.connection !== 'connected';
        if (back) this.media.retry();
        this.set({ connection, ...(back ? { pictures: this.state.pictures + 1 } : {}) });
      },
      unsaved: (unsaved) => this.set({ unsaved }),
      opened: (doc, unsent) => this.opened(doc, unsent),
      refused: () => void this.refused(),
      claude: (claude) => {
        if (JSON.stringify(claude) === JSON.stringify(this.state.claude)) return;
        this.set({ claude });
        this.talk.works(claude !== null);
        const at = claude?.view?.at;
        if (at === undefined || at === this.workedAt) return;
        // On a page just opened, what Claude last did may be long ago.
        const old = this.workedAt === null && Date.now() - at > PAUSE;
        this.workedAt = at;
        if (!old && this.state.synced) this.worked(claude!.view!);
      },
    });
  }

  /** Tell a board that is not there from a studio that is away: then nothing answers. */
  private async refused() {
    if (++this.refusals < 2 || this.state.gone) return;
    const answers = await whoAmI().then(
      () => true,
      () => false,
    );
    if (answers) this.set({ gone: true });
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = (): State => this.state;
  set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }
  close() {
    this.halt();
    clearTimeout(this.worn);
    this.link.close();
    this.claudes.close();
    this.undoing?.destroy();
  }

  // The document.

  /** Once the studio has every change made here. */
  async saved(): Promise<void> {
    // Back after a break, it is connected for a moment before what was not sent goes out again. So look
    // once more each time.
    while (this.state.connection !== 'connected') {
      await new Promise<void>((done) => {
        const stop = this.subscribe(() => {
          stop();
          done();
        });
      });
    }
  }

  private opened(doc: Y.Doc, unsent: Unsent | null) {
    if (this.state.canUndo) this.set({ forgot: true });
    this.undoing?.destroy();
    const undos = () => this.set({ canUndo: undoing.canUndo, canRedo: undoing.canRedo });
    const undoing = new Undoing(doc, ['items', 'board', 'suggestions'], new Set([PERSON]), undos);
    this.undoing = undoing;

    const map = doc.getMap('items');
    const field = (name: string): unknown => {
      try {
        return JSON.parse(String(doc.getMap('board').get(name) ?? 'null'));
      } catch {
        return null;
      }
    };
    const head = (): Partial<State> => ({
      title: String(field('title') ?? ''),
      mode: MODES.find((mode) => mode === field('mode')) ?? 'auto',
    });
    const suggested = () => {
      const suggestions = readSuggestions(doc.getMap('suggestions'));
      const here = new Set(suggestions.map((s) => s.id));
      const { reviewing, before, writing, selection, suggestions: were } = this.state;
      const known = new Set(were.map((s) => s.id));
      // What the person has in hand stays as it is under it.
      const held = new Set([...(writing ? [writing] : []), ...(this.pressing ? selection : [])]);
      const covered = suggestions.filter((s) => !known.has(s.id) && !adds(s) && held.has(s.item));
      this.withSuggestions({
        suggestions,
        before: new Set([...[...before].filter((id) => here.has(id)), ...covered.map((s) => s.id)]),
        reviewing: reviewing && here.has(reviewing) ? reviewing : null,
      });
    };
    const take = (items: Map<string, Item>) => {
      const { selection, writing } = this.state;
      const kept = selection.filter((id) => items.has(id));
      this.withSuggestions({
        items,
        order: inOrder(items),
        ...(writing && !items.has(writing) ? { writing: null } : {}),
      });
      if (kept.length === selection.length) return;
      this.pick(kept);
      if (selection === this.brought) this.brought = kept;
    };
    // What was made a moment ago may have to be put back first, and the person may be writing in it.
    const { writing: open, selection: chosen } = this.state;
    // What they wrote before may be changed or gone by now, as what they write while it is away.
    const writes = open ? this.item(open) : undefined;
    if (open && writes && this.typed && !this.late.has(open)) {
      const { text } = this.typed;
      const on = new Map(boundTo(writes).map((one) => [one, this.item(one)!]));
      this.late.set(open, { was: text, text, item: writes, on });
    }
    const all = new Map<string, Item>();
    for (const [id, value] of map) {
      const item = readItem(value);
      if (item) all.set(id, item);
    }
    take(all);
    suggested();
    this.talk.refresh();
    // Only what changed is read again, so typing on a large board stays quick.
    map.observe((event) => {
      if (this.link.doc !== doc) return;
      const items = new Map(this.state.items);
      for (const id of event.keysChanged) {
        const item = readItem(map.get(id as string));
        if (item) items.set(id as string, item);
        else items.delete(id as string);
      }
      if (!event.transaction.local) this.holdWords(items);
      take(items);
    });
    doc.getMap('board').observe(() => this.link.doc === doc && this.set(head()));
    doc.getMap('suggestions').observe(() => this.link.doc === doc && suggested());
    // Once for a thread and what is said in it, which come together.
    doc.on('afterTransaction', (t: Y.Transaction) => {
      const talks = [doc.getMap('threads'), doc.getMap('comments')];
      if (this.link.doc === doc && talks.some((map) => t.changed.has(map as never)))
        this.talk.refresh();
    });
    this.claudes.follow(doc, undoing);
    undos();
    // The board is there, so what was refused before says nothing about it any more.
    this.refusals = 0;
    this.set({ synced: true, gone: false, ...head() });
    this.place();
    /** The person goes on in the words that were open, which may have come back only now. */
    const goOn = () => {
      this.typeLate();
      const item = open && this.item(open);
      if (!item) return;
      if (this.typed) this.typed = { text: item.text ?? '', at: 0, were: [item.text ?? ''] };
      this.set({ writing: open });
    };
    if (!unsent) return goOn();
    let whole = true;
    this.person(() => {
      whole = resend(doc, unsent);
      this.unlinked(new Set(unsent.after.items.keys()));
    });
    this.pick(chosen.filter((id) => this.item(id)));
    if (open && this.item(open)) this.set({ writing: open });
    goOn();
    if (!whole)
      this.set({
        note: 'Your last changes were lost: the connection dropped, and the board changed meanwhile.',
      });
  }

  /** Something typed is only on this page. */
  get unwritten(): boolean {
    return this.late.size > 0;
  }

  get editable(): boolean {
    return ['connected', 'saving'].includes(this.state.connection) && this.state.synced;
  }

  /** As in the editor of a design: changes with the same `tag` in a row undo as one. */
  private person(change: () => void, tag?: string, within = TOGETHER, by: unknown = PERSON) {
    this.touched();
    this.claudes.touched();
    const now = Date.now();
    const again = tag && this.lastTag?.tag === tag && now - this.lastTag.at < within;
    if (!again) this.undoing?.stopCapturing();
    this.lastTag = tag ? { tag, at: now } : null;
    this.link.doc.transact(change, by);
  }

  guard(): boolean {
    if (this.editable) return true;
    this.set({ note: awayNote(this.state.synced) });
    return false;
  }

  private change(
    put: Item[],
    gone: string[] = [],
    tag?: string,
    within?: number,
    /** Which suggestions may go along, and where those go that make room. */
    { may, ghosts = [] }: { may?: ReadonlySet<string>; ghosts?: Item[] } = {},
  ) {
    const { items, shown, suggestions } = this.state;
    put = put.map((item) => {
      const was = items.get(item.id);
      return item.type !== 'arrow' || (was && isTwin({ ...was, id: '' }, item))
        ? item
        : afterTwins(items, item);
    });
    // What is only moved can still be seen as it was suggested.
    const moved = (item: Item) => {
      const was = items.get(item.id);
      return was && equal({ ...was, ...PLACE }, { ...item, ...PLACE });
    };
    this.uncover(put.flatMap((item) => (moved(item) ? [] : [item.id])));
    const all = new Map(put.map((item) => [item.id, item]));
    for (const section of roomTaken(items, shown, put)) all.set(section.id, section);
    const goes = [...carried(items, suggestions, put)].filter(([id]) => !may || may.has(id));
    const along = placed(suggestions, new Map(goes), ghosts);
    this.person(
      () => {
        write(this.link.doc, [...all.values()], gone);
        writePlaces(this.link.doc.getMap('suggestions'), along.values());
      },
      tag,
      within,
    );
  }

  /** Take away arrows on an item that was there and is gone: someone else may have linked it, or
   * removed it. An arrow on what never was there stays, so that its file can be put right. */
  private unlinked(were: Set<string>) {
    const map = this.link.doc.getMap('items');
    for (const value of [...map.values()]) {
      const item = readItem(value);
      if (!item || !boundTo(item).some((on) => were.has(on) && !map.has(on))) continue;
      this.apart.set(item.id, item);
      map.delete(item.id);
    }
  }
  /** Those arrows, to come back when an undo or a redo brings back what they were on. */
  private apart = new Map<string, Item>();
  private linkedAgain() {
    const map = this.link.doc.getMap('items');
    for (const [id, item] of this.apart) {
      if (!boundTo(item).every((on) => map.has(on))) continue;
      if (!map.has(id)) map.set(id, JSON.stringify(item));
      this.apart.delete(id);
    }
  }

  undo = (way: 'undo' | 'redo') => {
    if (!this.guard()) return;
    this.stopWriting();
    if (way === 'undo' && !this.state.canUndo)
      return this.set({ forgot: false, ...(this.state.forgot && { note: FORGOT }) });
    void this.claudes.byHand(way);
  };

  /** Take back the step before the words that are being written, and those first when they were `typed` in. */
  undoWords(id: string, typed: boolean) {
    this.undo('undo');
    // Words that began with their item went with it.
    if (typed)
      void this.claudes.settled().then(() => {
        if (this.item(id)) this.undo('undo');
      });
  }

  /** Where the view was before a template was put down, and where it went to show it. */
  private went: { from: View; to: View; ids: string[] } | null = null;
  /** After a step back or forward, show what came back, and never an empty window. */
  private lookBack(back: string[]) {
    const { went } = this;
    const { items, view, window, layers } = this.state;
    // An arrow is where it goes from and to.
    const place = (item: Item): Box[] => {
      const all = aroundAll([item, ...boundTo(item).flatMap((id) => items.get(id) ?? [])]);
      return all ? [all] : [];
    };
    if (went?.ids.every((id) => back.includes(id))) return this.look(went.to);
    if (went && went.to === view && !went.ids.some((id) => items.has(id)))
      return this.look(went.from);
    const all = { x: 0, y: 0, ...window };
    const inView = (item: Item) => place(item).some((box) => meets(toScreen(view, box), all));
    const came = layers.filter((item) => back.includes(item.id));
    const shown = came.length > 0 ? came : layers;
    if (window.w === 0 || shown.length === 0 || shown.some(inView)) return;
    const box = around(came.flatMap(place));
    if (box) this.look(revealed(view, box, window));
    else this.fit();
  }

  /** What a step back or forward picked, which gives way to what the next one brings. */
  private brought: string[] | null = null;

  /** Take back or make again something that was done in this page, as a step of its own. */
  takeStep(take: () => boolean): boolean {
    this.stopWriting();
    this.undoing?.stopCapturing();
    this.lastTag = null;
    const were = new Set(this.state.items.keys());
    if (!take()) return false;
    // Not one of the person's own steps, since that would end what can be done again.
    this.link.doc.transact(() => {
      this.linkedAgain();
      this.unlinked(were);
    });
    // What came back is picked, so that the person can go on with it.
    const back = [...this.state.items.values()].filter((i) => !were.has(i.id));
    const things = back.filter((i) => i.type !== 'arrow');
    const { selection } = this.state;
    if (back.length > 0 && (selection.length === 0 || selection === this.brought)) {
      this.select((things.length > 0 ? things : back).map((i) => i.id));
      this.brought = this.state.selection;
    }
    this.lookBack(back.map((i) => i.id));
    return true;
  }

  /** Says whether it could be changed. */
  setTitle = (title: string): boolean => {
    if (!this.guard()) return false;
    this.person(() => this.link.doc.getMap('board').set('title', JSON.stringify(title)));
    this.say(`The board is now called ${title}.`);
    return true;
  };

  setMode = (mode: Mode) => {
    if (!this.guard()) return;
    this.person(() => this.link.doc.getMap('board').set('mode', JSON.stringify(mode)));
  };

  // Suggestions.

  /** Take in what changed with the board as it is drawn. */
  private withSuggestions(patch: Partial<State>) {
    const { items, order, suggestions, before, playing } = { ...this.state, ...patch };
    const { shown, marks } = withSuggestions(items, suggestions, (s) =>
      before.has(s.id) ? 'before' : 'after',
    );
    this.lines.update(shown);
    // What Claude did there was taken back: nothing leads to an empty place.
    const { items: were, work, missed } = this.state;
    const lies = (all: Items, box: Box) =>
      [...all.values()].some((i) => i.type !== 'arrow' && meets(boxOf(i), box));
    const left = (box: Box | null) => {
      if (!box || items === were) return box;
      const gone = lies(were, box) && !lies(items, box);
      return goneAlong(were, items, box) ?? (gone ? null : box);
    };
    const plays = playing && shown.has(playing) ? playing : null;
    this.set({
      ...patch,
      playing: plays,
      work: left(work),
      missed: left(missed),
      shown,
      marks,
      layers: shown === items ? order : inOrder(shown),
    });
  }
  get reviewed(): ItemSuggestion | null {
    return this.state.suggestions.find((s) => s.id === this.state.reviewing) ?? null;
  }
  shows = (s: ItemSuggestion): Shows => (this.state.before.has(s.id) ? 'before' : 'after');
  show = (s: ItemSuggestion, shows: Shows) => {
    const before = new Set(this.state.before);
    if (shows === 'before') before.add(s.id);
    else before.delete(s.id);
    this.withSuggestions({ before });
    this.set({ spoken: shows === 'after' ? 'As suggested.' : 'As it is now.' });
  };
  toggle = () => {
    const s = this.reviewed;
    if (s && !adds(s)) this.show(s, this.shows(s) === 'after' ? 'before' : 'after');
  };
  /** Show items as they are now, because the person works on them. */
  uncover(ids: string[]) {
    const about = ids.flatMap((id) => this.state.marks.get(id)?.suggestion ?? []);
    if (about.length > 0)
      this.withSuggestions({ before: new Set([...this.state.before, ...about]) });
  }
  /** Go on working with what a suggestion is about, as it is now. Null where there is nothing yet. */
  goOnWith(s: ItemSuggestion): { words: () => void } | null {
    const item = this.item(s.item);
    if (!item || item.locked || !this.editable) return null;
    this.review(null);
    this.uncover([item.id]);
    this.selectWhole([item.id]);
    return { words: () => this.startWriting(item.id) };
  }
  /** Where a suggestion is on the board as it shows, or null when it has no place. After `until` the
   * line of an arrow counts as straight, as when the board is drawn. */
  placeOf(s: ItemSuggestion, until?: number): Box | null {
    const item = this.state.shown.get(s.item) ?? s.after ?? s.before!;
    if (item.type !== 'arrow') return boxOf(item);
    const { path } = this.lines.of(item, until);
    return path && around(path.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })));
  }
  /** The words of an arrow, or the point halfway along one that has none. */
  middleOf(id: string, until?: number): Box | null {
    const item = this.state.shown.get(id);
    const path = item?.type === 'arrow' && this.lines.of(item, until).path;
    if (!path) return null;
    const spot = spotOn(path);
    return item.text ? labelBox(item, spot) : { x: spot.x, y: spot.y, w: 0, h: 0 };
  }
  kindOf = (s: ItemSuggestion): string => nameOf((s.after ?? s.before)!).toLowerCase();
  whatIs = (s: ItemSuggestion): string => named((s.before ?? s.after)!);
  /** The suggestion that shows at a place on the board. */
  suggestionAt(p: Point): ItemSuggestion | null {
    const { marks, layers, suggestions } = this.state;
    if (marks.size === 0) return null;
    const on = this.under(p, () => true, layers);
    const mark = on && marks.get(on.id);
    return (mark && suggestions.find((s) => s.id === mark.suggestion)) ?? null;
  }
  review = (s: ItemSuggestion | null) => {
    if (this.state.reviewing !== (s?.id ?? null)) this.set({ reviewing: s?.id ?? null });
  };
  /** Go to a suggestion, as it would be. */
  goTo = (s: ItemSuggestion) => {
    this.select([]);
    if (this.shows(s) === 'before') this.show(s, 'after');
    this.review(s);
    const box = this.placeOf(s);
    const { view, window } = this.state;
    // Its beginning is over the card where there is no more room.
    const over = { w: window.w, h: window.h - 88 };
    if (box && isShort(window)) this.look(closeTo(box, over, 1, 8));
    else if (box) this.look(revealed(view, box, window, 140));
    const suggestions = this.inPlace();
    const at = suggestions.indexOf(s) + 1;
    this.set({
      spoken: `Suggestion ${at} of ${suggestions.length}. ${this.whatIs(s)}. ${s.reason}`,
    });
  };
  /** The suggestions as the board is read: from left to right, and then the next row. */
  private inPlace(): ItemSuggestion[] {
    const all = this.state.suggestions.map((s) => ({ s, at: this.placeOf(s) }));
    const placed = all.flatMap(({ s, at }) => (at ? [{ s, at }] : []));
    placed.sort((a, b) => a.at.y - b.at.y);
    const rows: (typeof placed)[] = [];
    for (const one of placed) {
      const row = rows.at(-1);
      const first = row?.[0]!.at;
      if (row && first && one.at.y < first.y + Math.max(1, first.h) / 2) row.push(one);
      else rows.push([one]);
    }
    const read = rows.flatMap((row) => row.sort((a, b) => a.at.x - b.at.x)).map(({ s }) => s);
    return [...read, ...all.flatMap(({ s, at }) => (at ? [] : [s]))];
  }
  goToNext = (by: 1 | -1) => {
    const all = this.inPlace();
    if (all.length === 0) return;
    const now = this.reviewed;
    const at = now ? all.indexOf(now) : by > 0 ? -1 : 0;
    this.goTo(all[(at + by + all.length) % all.length]!);
  };
  /** The one that follows the one the person is at, when that is all they are done with. */
  private onward(list: ItemSuggestion[], gone: string[] = []): string | undefined {
    const now = this.reviewed;
    if (list.length !== 1 || !now || list[0]!.id !== now.id) return undefined;
    const all = this.inPlace();
    const at = all.indexOf(now);
    return [...all.slice(at + 1), ...all.slice(0, at)].find((s) => !gone.includes(s.id))?.id;
  }
  private goOn(next: string | undefined, done: string) {
    const to = this.state.suggestions.find((s) => s.id === next);
    if (!to) return;
    this.goTo(to);
    this.set({ spoken: `${done} ${this.state.spoken}` });
  }

  /** Nothing changes unseen: with none of these in view, it goes there. */
  private seeing(places: Box[]) {
    const { view, window } = this.state;
    const to = seeing(view, places, window);
    if (to !== view) this.look(to);
  }

  /** Accept suggestions, all in one step to undo. */
  accept = (list: ItemSuggestion[]) => {
    if (!this.guard()) return;
    const next = this.onward(list);
    const places = list.flatMap((s) => this.placeOf(s) ?? []);
    const { items, suggestions } = this.state;
    const { put, gone, done, refused } = accepting(list, items, suggestions);
    const { doc } = this.link;
    if (done.length > 0) {
      const accepted = this.claudes.accepting(`accept ${++this.accepts}`, done.length);
      const change = () => {
        write(doc, [...put.values()], [...gone]);
        for (const id of done) doc.getMap('suggestions').delete(id);
      };
      this.person(change, undefined, undefined, accepted);
    }
    const spoken = done.length === 1 ? 'Accepted.' : `${done.length} suggestions accepted.`;
    if (refused.length === 0) {
      this.set({ note: null, spoken });
      return next ? this.goOn(next, spoken) : this.seeing(places);
    }
    const [first] = refused;
    const some = done.length > 0 ? `${spoken} ` : '';
    const were = refused.length === 1 ? 'One was' : `${refused.length} were`;
    this.set({
      note: `${some}${were} not accepted. ${this.whatIs(first!.suggestion)}: ${first!.why}`,
    });
  };
  reject = (list: ItemSuggestion[]) => {
    if (!this.guard()) return;
    const gone = rejecting(list, this.state.suggestions);
    const next = this.onward(list, gone);
    const places = list.flatMap((s) => this.placeOf(s) ?? []);
    this.person(() => {
      for (const id of gone) this.link.doc.getMap('suggestions').delete(id);
    });
    const spoken = gone.length === 1 ? 'Rejected.' : `${gone.length} suggestions rejected.`;
    this.set({ spoken });
    if (next) this.goOn(next, spoken);
    else this.seeing(places);
  };

  // Comments.

  get doc(): Y.Doc {
    return this.link.doc;
  }
  linkOf = (id: string): URL | null => linkIn(this.item(id)?.text);
  openLink(id: string) {
    const link = this.linkOf(id);
    if (link) open(link.href, '_blank', 'noopener');
  }

  asPicked = () => {
    const { selection } = this.state;
    return () => this.select(selection);
  };
  leave = (anchor: Anchor) => ({ anchor });
  versionOf = () => 0;
  comeBack = (anchor: Anchor) => anchor;
  me = whoAmI;
  standing = (thread: string) => askedIn('board', this.path, thread);
  say = (spoken: string) => this.set({ spoken });
  find = ({ elements = [], area, at }: Anchor): Found => {
    const { shown, title } = this.state;
    const there = elements.flatMap((id) => shown.get(id) ?? []);
    const boxes = there.flatMap((item) => {
      if (item.type !== 'arrow') return [boxOf(item)];
      // Around its words, since a line through them would strike them out.
      const middle = this.middleOf(item.id);
      if (middle && middle.w > 0) return [middle];
      const { path } = this.lines.of(item);
      return path ? (around(path.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))) ?? []) : [];
    });
    const place = area && { x: area.x, y: area.y, w: area.width, h: area.height };
    const all = place ?? around(boxes);
    const [only] = there;
    // At its middle, which nothing else is as near to as to its ends.
    const on = place || there.length !== 1 ? all : (this.middleOf(only!.id) ?? all);
    const one = there.length === 1 ? named(only!) : there.length > 0 ? count(there.length) : null;
    return {
      at: on ? { x: on.x + on.w, y: on.y } : (at ?? null),
      corner: !!all,
      boxes: place ? [place] : boxes,
      gone: !area && elements.length > 0 && there.length === 0,
      name: place ? 'an area of the board' : (one ?? (title || 'the board')),
    };
  };
  /** The ids of items last, so only those that went meanwhile are left out. */
  settle = (anchor: Anchor): Promise<Anchor | null> => {
    const elements = anchor.elements?.filter((id) => this.state.shown.has(id)) ?? [];
    const { elements: _, ...rest } = anchor;
    return Promise.resolve(elements.length > 0 ? { ...rest, elements } : rest);
  };
  bring = ({ at, boxes }: Found) => {
    const box = around([...boxes, ...(at ? [{ ...at, w: 0, h: 0 }] : [])]);
    if (box) this.look(revealed(this.state.view, box, this.state.window, 80));
  };
  private about(ids: string[]): Anchor {
    const only = ids.length === 1 ? this.state.shown.get(ids[0]!) : undefined;
    const quote = quoted(only?.text);
    return { elements: ids, ...(quote ? { quote } : {}) };
  }
  /** Write a comment about what is at a place on the board. */
  commentAt(p: Point, ask = false) {
    const on = this.under(p, () => true, this.state.layers);
    const at = { x: Math.round(p.x), y: Math.round(p.y) };
    this.talk.write({ ...(on ? this.about([on.id]) : {}), at }, 0, ask);
  }
  /** Write a comment about an area, whatever comes to be in it. */
  commentOnArea(box: Box) {
    const [x, y] = [Math.round(box.x), Math.round(box.y)];
    const [width, height] = [Math.max(1, Math.round(box.w)), Math.max(1, Math.round(box.h))];
    this.talk.write({ area: { x, y, width, height } }, 0);
  }
  commentOnSelection = () => this.sayOnSelection(false);
  askAboutSelection = () => this.sayOnSelection(true);
  askAboutSuggestion = () => {
    const s = this.reviewed;
    if (!s) return;
    if (this.state.shown.has(s.item)) return this.talk.write(this.about([s.item]), 0, true);
    // The item is gone since: the question goes where it was, with the words it had.
    const box = this.placeOf(s);
    // An arrow has no place without what it was linked to, so its question goes where the person looks.
    const { view, window } = this.state;
    const p = box
      ? { x: box.x + box.w, y: box.y }
      : toCanvas(view, { x: window.w / 2, y: window.h / 2 });
    const at = { x: Math.round(p.x), y: Math.round(p.y) };
    const quote = quoted(s.before?.text ?? s.after?.text);
    this.talk.write({ ...(quote ? { quote } : {}), at }, 0, true);
  };
  private sayOnSelection(ask: boolean) {
    const { selection } = this.state;
    if (selection.length > 0) return this.talk.write(this.about(selection), 0, ask);
    // With nothing selected, it is about what the person looks at.
    const { view, window } = this.state;
    const p = toCanvas(view, { x: window.w / 2, y: window.h / 2 });
    if (ask) this.commentAt(p, true);
  }

  // What is where.

  item = (id: string): Item | undefined => this.state.items.get(id);
  get picked(): Item[] {
    return this.state.selection.flatMap((id) => this.item(id) ?? []);
  }

  /** What is selected and not locked, which is what can be changed. */
  get free(): Item[] {
    return this.picked.filter((i) => !i.locked);
  }
  /** Whether what is selected can be changed. Says why not when it is locked. */
  private freed(): boolean {
    if (!this.guard()) return false;
    if (this.picked.length === 0 || this.free.length > 0) return true;
    this.set({ note: LOCKED });
    return false;
  }

  /** Where an item is drawn: with other words that are suggested it can be larger than it is. */
  drawnAt(item: Item): Box {
    const as = this.state.shown.get(item.id);
    return boxOf(as && !this.away(item) ? as : item);
  }

  /** The box around what is selected, with the lines of arrows. When there are many to find, the rest
   * count as straight, so that the page does not wait for them. */
  selectedBox(): Box | null {
    const until = performance.now() + 4;
    return around(
      this.picked.flatMap((item) => {
        if (item.type !== 'arrow') return [this.drawnAt(item)];
        const { path } = this.lines.of(item, until);
        return path ? path.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })) : [];
      }),
    );
  }

  /** The front item under a place on the board. A section is only there by its title and its edge. */
  under(
    p: Point,
    what: (item: Item) => boolean = () => true,
    order = this.state.order,
  ): Item | null {
    const { view } = this.state;
    const near = NEAR / view.zoom;
    const live = order === this.state.order;
    // From far away the titles are on top of everything.
    if (isFar(view.zoom))
      for (const { at, item } of farTitles(order, view.zoom))
        if (what(item) && !(live && this.away(item)) && holds(at, { ...p, w: 0, h: 0 }))
          return item;
    for (let i = order.length - 1; i >= 0; i--) {
      const item = order[i]!;
      if (!what(item) || (live && this.away(item))) continue;
      if (item.type === 'arrow') {
        const path = this.lines.known(item.id)?.path;
        if (!path) continue;
        if (distanceTo(path, p) <= near) return item;
        // Its words may stand beside it.
        if (item.text && holds(labelBox(item, spotOn(path)), { ...p, w: 0, h: 0 })) return item;
        continue;
      }
      const b = boxOf(item);
      if (item.type === 'section') {
        const edge = Math.max(near, 6);
        const inside =
          p.x > b.x + edge && p.x < b.x + b.w - edge && p.y > b.y + 64 && p.y < b.y + b.h - edge;
        if (isOn(item, p, b) && !inside) return item;
      } else if (item.type === 'stroke') {
        const points = (item.points ?? []).map(([x, y]) => ({ x: b.x + x, y: b.y + y }));
        if (distanceTo(points, p) <= near) return item;
      } else if (isOn(item, p, b)) return item;
    }
    return null;
  }

  /** What is suggested and goes along with sections that come to be as in `put`, as it would show. */
  going(put: Item[]): Item[] {
    const { items, shown, suggestions } = this.state;
    return [...carried(items, suggestions, put)].flatMap(([id, { item, after }]) => {
      const as = shown.get(item);
      const was = suggestions.find((s) => s.id === id)?.after;
      if (!as || !after || !was || !this.state.marks.has(item)) return [];
      if (after.type === 'arrow') return [{ ...as, from: after.from!, to: after.to! }];
      const d = { x: (after.x ?? 0) - (was.x ?? 0), y: (after.y ?? 0) - (was.y ?? 0) };
      return d.x === 0 && d.y === 0 ? [] : [shifted(as, d)];
    });
  }
  /** What takes up room, suggestions included. */
  private get filled(): Items {
    const { items, shown, marks } = this.state;
    return standing(items, shown, marks);
  }
  /** What a suggestion is about when that is drawn where it is, so that a press on it is on the item. */
  ownOf(s: ItemSuggestion | null): Item | null {
    const item = s && this.item(s.item);
    if (!item || this.away(item)) return null;
    // The line of an arrow is where its ends are.
    const as = this.state.shown.get(item.id) ?? item;
    const bends = ['from', 'to', 'route'].some((key) => !equal(as[key], item[key]));
    return item.type === 'arrow' && bends ? null : item;
  }

  /** Whether an item is drawn at another place, where a suggestion would have it. */
  private away(item: Item): boolean {
    const as = this.state.shown.get(item.id);
    // A section that would grow for what is suggested in it is still where it was.
    if (!as || as === item || item.type === 'arrow' || !this.state.marks.has(item.id)) return false;
    // With other words it can be larger, from its corner or around its middle.
    const [a, b] = [boxOf(item), boxOf(as)];
    const near = (d: number) => Math.abs(d) <= 1;
    const corner = near(a.x - b.x) && near(a.y - b.y);
    return !corner && !(near(a.x + a.w / 2 - b.x - b.w / 2) && near(a.y + a.h / 2 - b.y - b.h / 2));
  }

  /** What a marquee picks: all that it meets, but only the sections it holds whole. */
  within(box: Box): string[] {
    return this.state.order.flatMap((item) => {
      if (this.away(item) || item.locked) return [];
      if (item.type === 'arrow') {
        const path = this.lines.known(item.id)?.path;
        const held = path?.every(
          (p) => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h,
        );
        return held ? [item.id] : [];
      }
      const b = boxOf(item);
      const whole =
        b.x >= box.x && b.y >= box.y && b.x + b.w <= box.x + box.w && b.y + b.h <= box.y + box.h;
      return (item.type === 'section' ? whole : meets(b, box)) ? [item.id] : [];
    });
  }

  // Selection.

  select = (selection: string[]) => {
    const { selection: was } = this.state;
    if (selection.length === was.length && selection.every((id, i) => id === was[i])) return;
    this.touched();
    // What was selected is where an arrow would have come from.
    if (this.state.target) this.set({ target: null, note: null });
    this.pick(selection);
  };
  /** What was said about something locked goes once that is not so, or something else is selected. */
  private unsaid() {
    if (this.state.note === LOCKED) this.set({ note: null });
  }
  private pick(selection: string[]) {
    this.unsaid();
    // The card of another item is not about what is picked now.
    const about = this.reviewed?.item;
    if (about && this.item(about) && selection.length > 0 && !selection.includes(about))
      this.review(null);
    this.set({ selection });
    this.link.share({ items: selection });
  }

  /** The same with the rest of the groups they are in. */
  selectWhole = (ids: string[]) => this.select(withGroups(this.state.items, ids));
  /** All but what is locked, which is mostly what the rest lies on. */
  selectAll = () => {
    const free = this.state.order.filter((i) => !i.locked);
    this.select(free.map((i) => i.id));
    this.set({ spoken: `${count(free.length)} selected.` });
  };

  // Groups and locks.

  /** Whether what is selected is one group and nothing else. */
  private get isGroup(): boolean {
    const [first, ...more] = this.picked;
    return !!first?.group && more.length > 0 && more.every((i) => i.group === first.group);
  }
  get canGroup(): boolean {
    return this.free.length > 1 && !this.isGroup;
  }
  get canUngroup(): boolean {
    return this.free.some((i) => i.group);
  }
  group = () => {
    if (!this.canGroup || !this.guard()) return;
    const { free } = this;
    // Two people never make up the same one.
    const group = `group-${Math.random().toString(36).slice(2, 7)}`;
    this.change(free.map((item) => ({ ...item, group })));
    this.set({ spoken: `${count(free.length)} grouped.` });
  };
  ungroup = () => {
    const grouped = this.free.filter((i) => i.group);
    if (grouped.length === 0 || !this.guard()) return;
    this.change(grouped.map(({ group: _, ...item }) => item));
    this.set({ spoken: 'Ungrouped.' });
  };
  get isLocked(): boolean {
    return this.picked.length > 0 && this.free.length === 0;
  }
  toggleLock = () => {
    const { picked, isLocked } = this;
    if (picked.length === 0 || !this.guard()) return;
    this.change(
      picked.map(({ locked: _, ...item }) => (isLocked ? item : { ...item, locked: true })),
    );
    this.set({ spoken: isLocked ? 'Unlocked.' : 'Locked.' });
    this.unsaid();
  };

  /** Everything in reading order, for going through it with the keyboard: a section, then what is in it. */
  private reading(items: Items = this.state.items, order = this.state.order): Item[] {
    const at = (item: Item) => {
      if (item.type !== 'arrow') return boxOf(item);
      const from = boundTo(item)[0];
      const on = from && items.get(from);
      return on
        ? { ...boxOf(on), h: 1e6 }
        : { x: item.from?.x ?? 0, y: item.from?.y ?? 0, w: 0, h: 0 };
    };
    const row = (b: Box) => Math.round(b.y / 120);
    const inside = this.bySection(items, order);
    const read = (items: Item[]): Item[] =>
      items
        .map((item) => ({ item, b: at(item) }))
        .sort((a, b) => row(a.b) - row(b.b) || a.b.x - b.b.x || a.b.h - b.b.h)
        .flatMap(({ item }) =>
          item.type === 'section' ? [item, ...read(inside.get(item.id) ?? [])] : [item],
        );
    return read(inside.get(undefined) ?? []);
  }
  /** What stands straight in each section, and what is in none. An arrow is where it starts. */
  private bySection(items: Items, order: Item[]): Map<string | undefined, Item[]> {
    const homes = sectionsOf(items);
    const inside = new Map<string | undefined, Item[]>();
    for (const item of order) {
      const from = item.type === 'arrow' ? boundTo(item)[0] : item.id;
      const home = from === undefined ? undefined : homes.get(from);
      inside.set(home, [...(inside.get(home) ?? []), item]);
    }
    return inside;
  }
  /** Where an item is, for who cannot see it: its section, and its number when it has no words. */
  private placeSaid(item: Item, empty: boolean): string {
    const all = this.reading().filter((i) => i.type === item.type);
    const homes = sectionsOf(this.state.items);
    const home = homes.get(item.id);
    const section = home === undefined ? undefined : this.item(home);
    const name = section && (section.text?.trim() || 'a section without a title');
    if (!empty) return name ? `, in ${name}` : '';
    const beside = all.filter((i) => homes.get(i.id) === home);
    const number = beside.length > 1 ? ` ${beside.indexOf(item) + 1} of ${beside.length}` : '';
    if (!number) return name ? `, in ${name}` : '';
    return `,${number} ${name ? `in ${name}` : 'on the board'}`;
  }

  /** Select the next item or the one before. False at the end, so that Tab can leave the board. */
  step(by: 1 | -1): boolean {
    const all = this.reading();
    const last = this.state.selection.at(-1);
    const at = last ? all.findIndex((i) => i.id === last) : by > 0 ? -1 : all.length;
    const next = all[at + by];
    if (!next) return false;
    this.select([next.id]);
    this.reveal();
    this.set({ spoken: this.said(next) });
    return true;
  }

  // Finding words.

  /** Where typing in the bar looks from: what was selected when it was opened, or the match stepped to. */
  private foundFrom: string | undefined;
  /** What was looked for last, which the bar opens with. */
  private lastFound = '';
  /** What has the words that are looked for, in reading order: as it shows, with what is suggested. */
  get found(): Item[] {
    const words = this.state.finding?.words;
    if (!words?.trim()) return [];
    return this.asShown().filter((item) =>
      [item.text, item.alt, item.owner].some((text) => text && hasWords(text, words)),
    );
  }
  private asShown = () => this.reading(this.state.shown, this.state.layers);
  /** The match that the person is at: selected, or with its card when it is only suggested. */
  get foundNow(): string | undefined {
    return this.state.selection[0] ?? this.reviewed?.item;
  }
  openFind = () => {
    this.stopWriting();
    this.foundFrom = this.foundNow;
    this.set({ finding: { words: this.lastFound, again: (this.state.finding?.again ?? 0) + 1 } });
  };
  /** Look for other words: the first match from where the search began is shown. */
  findWords = (words: string) => {
    this.lastFound = words;
    this.set({ finding: { words, again: this.state.finding?.again ?? 1 } });
    this.showFound(this.foundAfter(true));
  };
  findNext = (by: 1 | -1) => {
    const item = by > 0 ? this.foundAfter(false) : this.foundBefore();
    this.foundFrom = item?.id ?? this.foundFrom;
    this.showFound(item);
  };
  /** Close the bar with the match still selected, so that Enter goes on to write in it. */
  closeFind = () => {
    this.set({ finding: null });
    this.focusCanvas();
  };
  private places(): Map<string, number> {
    return new Map(this.asShown().map((item, at) => [item.id, at]));
  }
  private foundAfter(orThis: boolean): Item | undefined {
    const [places, found] = [this.places(), this.found];
    const from = places.get((orThis ? this.foundFrom : this.foundNow) ?? '') ?? -1;
    return found.find((i) => places.get(i.id)! >= from + (orThis ? 0 : 1)) ?? found[0];
  }
  private foundBefore(): Item | undefined {
    const [places, found] = [this.places(), this.found];
    const from = places.get(this.foundNow ?? '') ?? Infinity;
    return found.findLast((i) => places.get(i.id)! < from) ?? found.at(-1);
  }
  /** Select a match and bring its words where they can be read, clear of the bar. */
  private showFound(item: Item | undefined) {
    if (!item) return;
    this.stopWriting();
    const { marks, suggestions, view, window } = this.state;
    const own = this.item(item.id);
    const mark = marks.get(item.id)?.suggestion;
    const suggested = own && !this.away(own) ? null : suggestions.find((s) => s.id === mark);
    this.select(suggested ? [] : [item.id]);
    this.review(suggested ?? null);
    const box = this.wordsAt(item);
    const near = view.zoom < 0.5 ? viewOf(box, clear(window), 1) : view;
    this.look(revealed(near, box, window, 72));
    this.set({ spoken: this.said(item) });
  }
  /** About where the words of an item are: at the top of a section and halfway along an arrow. */
  private wordsAt(item: Item): Box {
    const box = boxOf(item);
    if (item.type === 'section') return { ...box, w: Math.min(box.w, 320), h: Math.min(box.h, 48) };
    if (item.type !== 'arrow') return box;
    const { path } = this.lines.of(item, performance.now() + 4);
    if (!path?.length) return box;
    const { x, y } = spotOn(path);
    return { x: x - 80, y: y - 20, w: 160, h: 40 };
  }

  said(item: Item): string {
    if (item.type === 'arrow') {
      const on = (e: End | undefined) =>
        (e?.item && (this.item(e.item)?.text || e.item)) || 'a place on the board';
      return `Arrow${item.text ? `, ${item.text},` : ''} from ${on(item.from)} to ${on(item.to)}`;
    }
    const words = item.text || item.alt || item.sticker;
    return `${nameOf(item)}${words ? `: ${words}` : ', empty'}${this.placeSaid(item, !words)}`;
  }

  // The view.

  resizedWindow(window: Size) {
    this.set({ window });
    this.place();
  }
  private place() {
    const { synced, window } = this.state;
    if (this.placed || !synced || window.w === 0) return;
    this.placed = true;
    const whole = this.whole();
    this.set({ view: whole });
    // In so low a window all of it can be too small to read. It opens on the beginning then.
    const [first] = this.reading();
    if (first && isLow(clear(window)) && whole.zoom < LEGIBLE)
      this.look(closeTo(boxOf(first), clear(window), 1));
    // An item that the address asks for, such as one that a search found, no larger than it is.
    const at = takePlace();
    if (!at || !this.item(at)) return;
    this.select([at]);
    const box = this.selectedBox();
    if (box) this.look(closeTo(box, clear(window), 1));
  }
  private whole(): View {
    const box = aroundAll(this.state.layers);
    const { window, suggestions } = this.state;
    if (!box) return { x: window.w / 2, y: window.h / 2, zoom: 1 };
    return clearOfReview(box, window, suggestions.length > 0, (size) => viewOf(box, size));
  }

  // Following Claude.

  private last = -Infinity;
  private frame = 0;
  /** When Claude last changed the board, also from before the connection was lost. */
  private workedAt: number | null = null;
  private worn: ReturnType<typeof setTimeout> | undefined;
  /** Whether a press is going on. The stage says so. */
  pressing = false;

  /** The person does something, so for a while the board stays where they are. */
  private touched() {
    this.last = performance.now();
    this.halt();
  }
  private halt() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
  private busy(): boolean {
    const { writing, reviewing, playing } = this.state;
    const { draft, open, aiming } = this.talk.getState();
    const now = performance.now() - this.last < PAUSE;
    return now || this.pressing || !!(writing || reviewing || playing || draft || open || aiming);
  }
  /** Claude changed the board there. */
  private worked({ x, y, width, height }: NonNullable<AtWork['view']>) {
    const work = { x, y, w: width, h: height };
    clearTimeout(this.worn);
    this.worn = setTimeout(() => this.set({ work: null }), SHOWN);
    const goes = this.state.following && !this.busy();
    const { missed } = this.state;
    this.set({ work, missed: goes ? null : this.inSight(work) ? missed : work });
    if (goes) this.goAlong(work);
  }
  /** Go to where Claude works: no further than it takes, and at a size at which it all fits. */
  private goAlong(box: Box) {
    const { view, window } = this.state;
    if (window.w === 0) return;
    const [w, h] = [box.w * view.zoom, box.h * view.zoom];
    const fits = w + 2 * ROUND <= window.w && h + 2 * ROUND <= window.h;
    // So small that nobody could read what is made there.
    const tiny = view.zoom < 0.4 && Math.max(w / window.w, h / window.h) < 0.4;
    this.glide(fits && !tiny ? revealed(view, box, window, ROUND) : viewOf(box, window, 1, ROUND));
  }
  private glide(to: View) {
    this.halt();
    const { view: from, window } = this.state;
    if (from.x === to.x && from.y === to.y && from.zoom === to.zoom) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.set({ view: to });
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / GLIDE);
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      this.set({ view: partway(from, to, eased, window) });
      this.frame = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.frame = requestAnimationFrame(step);
  }
  /** Go to what Claude did while the person was busy, and along with it from there. */
  catchUp = () => {
    const { missed } = this.state;
    if (!missed) return;
    this.set({ missed: null });
    this.last = -Infinity;
    this.goAlong(missed);
  };
  toggleFollowing = () => {
    const following = !this.state.following;
    this.set({
      following,
      spoken: following ? 'The board follows the AI.' : 'The board stays where you are.',
    });
    try {
      localStorage.setItem(FOLLOWS, String(following));
    } catch {
      // It still holds until the page closes.
    }
    if (following) this.catchUp();
  };

  /** The person looks somewhere, which ends any way there that was going on. */
  look = (view: View) => {
    this.touched();
    this.set({ view });
    this.saw();
  };
  /** What Claude did is not missed once it was in view. */
  private saw() {
    const { missed } = this.state;
    if (missed && this.inSight(missed)) this.set({ missed: null });
  }
  private inSight(box: Box): boolean {
    const { view, window } = this.state;
    const b = toScreen(view, box);
    // One larger than the window is seen when it fills it.
    const all = (from: number, long: number, room: number) =>
      (from >= 0 && from + long <= room) || (from <= 0 && from + long >= room);
    if (all(b.x, b.w, window.w) && all(b.y, b.h, window.h)) return true;
    // Most of it shows that something is there.
    const seen = (from: number, long: number, room: number) =>
      Math.max(0, Math.min(from + long, room) - Math.max(from, 0));
    return seen(b.x, b.w, window.w) * seen(b.y, b.h, window.h) > (b.w * b.h) / 2;
  }
  zoomTo = (zoom: number) => {
    const { view, window } = this.state;
    this.look(zoomed(view, zoom, { x: window.w / 2, y: window.h / 2 }));
  };
  zoomBy = (by: 1 | -1) => {
    const { view, window, layers } = this.state;
    const all = layers.flatMap((i) => aroundAll([i]) ?? []);
    const size = clear(window);
    this.look(zoomedIn(view, stepped(view.zoom, by), all, size, this.selectedBox()));
  };
  fit = () => this.look(this.whole());
  /** Whether there is something on the board, and none of it is in view. */
  isBlank(): boolean {
    const { layers, view, window } = this.state;
    const all = { x: 0, y: 0, ...window };
    const shows = (i: Item) => {
      const box = aroundAll([i]);
      return !!box && meets(toScreen(view, box), all);
    };
    return window.w > 0 && layers.length > 0 && !layers.some(shows);
  }
  fitSelection = () => {
    const box = this.selectedBox();
    if (box) this.look(closeTo(box, clear(this.state.window), 2, undefined, ABOVE));
  };
  reveal = () => {
    const box = this.selectedBox();
    if (box) this.look(revealed(this.state.view, box, this.state.window));
  };

  // Tools.

  take = (tool: BoardTool) => {
    if (tool !== 'select' && tool !== 'hand' && !this.guard()) return;
    this.stopWriting();
    if (this.talk.getState().aiming) this.talk.aim(false);
    this.set({ tool, plain: false, target: null, ...(this.state.target ? { note: null } : {}) });
    // On a board that was only just opened nothing has the keyboard, and Enter puts the thing down.
    if (document.activeElement === document.body) this.focusCanvas();
  };
  /** Take a tool for one kind of thing. */
  takeShape = (shape: Shape) => {
    this.set({ shape });
    this.take('shape');
  };
  takeSticker = (sticker: string) => {
    this.set({ sticker });
    this.take('sticker');
  };
  takeLine = () => {
    this.take('arrow');
    if (this.state.tool === 'arrow') this.set({ plain: true });
  };

  /** Over everything it lies on, also what is only suggested. */
  private above(box: Box): { z?: number } {
    const under = [...this.filled.values()].filter(
      (i) => i.type !== 'arrow' && i.type !== 'section' && meets(boxOf(i), box),
    );
    return under.length > 0 ? { z: Math.max(...under.map((i) => i.z ?? 0)) + 1 } : {};
  }

  /** Put one down at a place, without the tool for it. */
  putAt = (tool: 'note' | 'text', at: Point) => {
    this.take(tool);
    this.put(at);
  };

  /** What the tool in hand would put down: around `at`, or in the box that was drawn. */
  sketch(at: Point, drawn?: Box): Item | null {
    const { tool, shape, sticker, view } = this.state;
    if (!places(tool)) return null;
    const usual = SIZES[tool];
    const wasDrawn = !!drawn && Math.min(drawn.w, drawn.h) * view.zoom >= 16 && tool !== 'sticker';
    let box = wasDrawn
      ? kept({ id: '', type: tool, ...(tool === 'shape' ? { shape } : {}) }, drawn, {})
      : tool === 'text'
        ? { x: at.x, y: at.y - usual.h / 2, ...usual }
        : { x: at.x - usual.w / 2, y: at.y - usual.h / 2, ...usual };
    // One that is put down in a section by a press is all in it. A sticker may be on its edge.
    if (!wasDrawn && tool !== 'sticker' && tool !== 'section') {
      const [home, inside] = settledIn(this.filled.values(), at, box) ?? [];
      // What the AI only suggests is not covered by accident, and does not hide what is new.
      box = this.offSuggested(inside ?? box, home);
    }
    if (wasDrawn && tool === 'section') box = titled(box, this.state.items.values());
    const color = this.colors.get(tool);
    return {
      id: ' ',
      type: tool,
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.w),
      height: Math.round(box.h),
      ...(color ? { color } : tool === 'note' ? { color: 'yellow' as const } : {}),
      ...(tool === 'shape' ? { shape } : {}),
      ...(tool === 'sticker' ? { sticker } : {}),
    };
  }
  /** A box a little further, where it would lie on something that is only suggested. In a section without
   * any room for that it stays, over what is there. */
  private offSuggested(box: Box, home?: Box): Box {
    const { items } = this.state;
    const lies = [...this.filled.values()].some(
      (i) => !items.has(i.id) && holdsWords(i) && i.type !== 'arrow' && meets(boxOf(i), box),
    );
    if (!lies) return box;
    const by = this.clear(box, undefined, { x: box.x + box.w / 2, y: box.y + box.h / 2 });
    const to = { ...box, x: box.x + by.x, y: box.y + by.y };
    return home && !holds(home, to) ? box : to;
  }
  /** Put that down, with its words open for typing. */
  put(at: Point, drawn?: Box): void {
    const sketch = this.sketch(at, drawn);
    if (!sketch || !this.guard()) return;
    const item: Item = {
      ...sketch,
      id: newId(this.state.items, sketch.type),
      ...(sketch.type === 'section' ? {} : this.above(boxOf(sketch))),
    };
    this.putNew(item);
    this.set({ tool: 'select' });
  }
  /** With the keyboard alone: in the middle of the window, or as near to it as it covers nothing. */
  putInMiddle = () => {
    const at = this.center();
    const sketch = this.sketch(at);
    // A section goes around what is there, and a sticker on it.
    const free = sketch && sketch.type !== 'section' && sketch.type !== 'sticker';
    const by = free ? this.clear(boxOf(sketch), undefined, at) : { x: 0, y: 0 };
    this.put({ x: at.x + by.x, y: at.y + by.y });
    this.reveal();
  };
  /** One new item, which undoes together with the words that are typed in it right away. */
  private putNew(item: Item, along: Item[] = [], ghosts: Item[] = []) {
    this.change([item, ...along], [], `made ${item.id}`, undefined, { ghosts });
    this.select([item.id]);
    this.set({ spoken: `${nameOf(item)} added.` });
    if (canWrite(item)) this.startWriting(item.id);
  }

  get canGoOn(): boolean {
    const { picked } = this;
    return picked.length === 1 && !picked[0]!.locked && hasNext(picked[0]!);
  }
  /** The next empty one after the note or shape that is selected or being written, open for typing. When
   * none waits, another like it is made beside it. A shape is linked to the one before. */
  next = () => {
    const [item] = this.picked;
    if (!this.canGoOn || !item || !hasNext(item) || !this.guard()) return;
    // Whatever tool was on, the link is an arrow, and the next press picks.
    this.take('select');
    const { items } = this.state;
    const empty = emptyAfter(items, item);
    if (empty) {
      this.startWriting(empty.id);
      this.reveal();
      this.set({ spoken: this.said(empty) });
      return;
    }
    const next = nextTo(this.filled, item);
    const { box } = next;
    const along = next.along.filter((i) => items.has(i.id));
    const ghosts = next.along.filter((i) => !items.has(i.id));
    const { type, color, shape, fontSize, bold } = item;
    const made: Item = {
      id: newId(items, type),
      type,
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.round(box.w),
      height: Math.round(box.h),
      ...(color ? { color } : {}),
      ...(shape ? { shape } : {}),
      ...(fontSize ? { fontSize } : {}),
      ...(bold ? { bold } : {}),
      ...this.above(box),
    };
    const link: Item[] =
      type === 'shape'
        ? [
            {
              ...this.arrowBetween({ item: item.id }, { item: made.id }),
              id: newId(items, 'arrow'),
            },
          ]
        : [];
    this.putNew(made, [...link, ...along], ghosts);
    this.reveal();
  };

  /** The arrow being drawn between two places, each on an item when one is there. */
  arrowBetween(from: End, to: End): Item {
    const color = this.colors.get('arrow');
    const plain = this.state.plain && { route: 'straight' as const, heads: 'none' as const };
    return { id: ' ', type: 'arrow', from, to, ...plain, ...(color ? { color } : {}) };
  }
  /** The end of an arrow at a place: on the item under it or just beside it, or there. `exact` leaves
   * out the ones beside it. */
  endAt(p: Point, but?: string, exact = false): End {
    const may = (i: Item) =>
      i.type !== 'arrow' && i.type !== 'stroke' && i.id !== but && i.type !== 'section';
    const on = this.under(p, may);
    let beside: Item | undefined;
    let least = exact ? 0 : ATTACH / this.state.view.zoom;
    const { order } = this.state;
    // The upper one of two that are as near.
    for (let i = order.length - 1; !on && least > 0 && i >= 0; i--) {
      const item = order[i]!;
      const b = boxOf(item);
      const near = { x: b.x - least, y: b.y - least, w: b.w + 2 * least, h: b.h + 2 * least };
      if (!contains(near, p) || !may(item) || this.away(item)) continue;
      const line = outline(item, b);
      const far = distanceTo([...line, line[0]!], p);
      if (far < least) [least, beside] = [far, item];
    }
    const to = on ?? beside;
    return to ? { item: to.id } : { x: Math.round(p.x), y: Math.round(p.y) };
  }
  /** What an arrow can be bound to. */
  private get bindable(): Item[] {
    return this.reading().filter((i) => canHoldArrow(i));
  }
  get canConnect(): boolean {
    const { picked } = this;
    if (!picked.every(canHoldArrow)) return false;
    if (picked.length !== 1) return picked.length === 2;
    return this.state.order.some((i) => i !== picked[0] && canHoldArrow(i));
  }
  /** An arrow between the two that are selected, or from the one that is to one that the keys choose. */
  connectSelected = () => {
    if (!this.canConnect || !this.guard()) return;
    const [from, to] = this.state.selection;
    if (to) {
      this.take('arrow');
      return this.connect({ item: from! }, { item: to });
    }
    this.take('arrow');
    this.aim();
  };
  /** Take the arrow tool, for the pointer or the keys. The board stays where it is. */
  takeArrow = () => {
    this.take('arrow');
    const { view, window, tool } = this.state;
    if (tool !== 'arrow' || !this.linking || this.bindable.length < 2) return;
    const [from] = this.picked;
    const seen = this.bindable.some((item) => {
      if (item.id === from!.id) return false;
      return meets({ x: 0, y: 0, ...window }, toScreen(view, boxOf(item)));
    });
    if (seen) this.set({ note: HOW_TO_CONNECT, spoken: HOW_TO_CONNECT });
  };
  /** Begin to choose where an arrow from the one selected goes. */
  private aim() {
    this.aimAt(1);
    if (this.state.target)
      this.set({ note: HOW_TO_CONNECT, spoken: `${HOW_TO_CONNECT} ${this.state.spoken}` });
    else this.set({ note: 'There is nothing else on the board to connect it to.' });
  }
  /** Whether the keys choose where an arrow goes. */
  get linking(): boolean {
    const { tool, selection } = this.state;
    const [from] = this.picked;
    return tool === 'arrow' && selection.length === 1 && !!from && canHoldArrow(from);
  }
  /** Go to another one that the arrow could go to: the next in reading order, or the nearest that way. */
  aimAt(way: 1 | -1 | Point) {
    const from = this.picked[0]!;
    const all = this.bindable;
    const now = this.item(this.state.target ?? '') ?? from;
    let next: Item | undefined;
    if (typeof way === 'number') {
      const others = all.filter((i) => i.id !== from.id);
      // After the one it starts from, and then around.
      const after = all.indexOf(now);
      const turned = [...all.slice(after + 1), ...all.slice(0, Math.max(0, after))];
      const rest = turned.filter((i) => others.includes(i));
      next = way > 0 ? rest[0] : rest.at(-1);
    } else {
      const at = middle(boxOf(now));
      let least = Infinity;
      for (const item of all) {
        if (item.id === from.id || item.id === now.id) continue;
        const p = middle(boxOf(item));
        const d = { x: p.x - at.x, y: p.y - at.y };
        const along = d.x * way.x + d.y * way.y;
        const aside = Math.abs(d.x * way.y) + Math.abs(d.y * way.x);
        const far = along + 2 * aside;
        if (along > 0 && aside <= 2 * along && far < least) [least, next] = [far, item];
      }
    }
    if (!next) return;
    this.set({ target: next.id, spoken: `To ${this.said(next)}` });
    this.look(revealed(this.state.view, boxOf(next), this.state.window));
  }
  /** Draw the arrow to the one that was chosen. */
  land() {
    const { target } = this.state;
    if (target && this.item(target))
      this.connect({ item: this.state.selection[0]! }, { item: target });
    else this.aim();
  }
  connect(from: End, to: End) {
    if (samePlace(from, to) || !this.guard()) return;
    const id = newId(this.state.items, 'arrow');
    const spoken = this.state.plain ? 'Line added.' : 'Arrow added.';
    this.change([{ ...this.arrowBetween(from, to), id }]);
    this.select([id]);
    this.set({ tool: 'select', plain: false, target: null, note: null, spoken });
  }
  /** Put one end of an arrow somewhere else. */
  attach(id: string, key: 'from' | 'to', end: End) {
    const item = this.item(id);
    if (
      !item ||
      item.locked ||
      samePlace(end, item[key === 'from' ? 'to' : 'from']) ||
      !this.guard()
    )
      return;
    this.change([{ ...item, [key]: end }]);
  }

  /** A line drawn by hand, given where it went. */
  drawn(points: Point[]) {
    if (!this.guard()) return;
    const few = simplified(points, 0.75 / this.state.view.zoom);
    const box = around(few.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })));
    if (!box || few.length < 2) return;
    if (Math.max(box.w, box.h) > MOST)
      return this.set({
        note: 'That drawing is too large for a board. Zoom in and draw it smaller.',
      });
    const color = this.colors.get('stroke');
    const [x, y] = [Math.round(box.x), Math.round(box.y)];
    this.change([
      {
        id: newId(this.state.items, 'stroke'),
        type: 'stroke',
        x,
        y,
        width: Math.max(1, Math.round(box.w)),
        height: Math.max(1, Math.round(box.h)),
        points: few.map((p) => [Math.round((p.x - x) * 10) / 10, Math.round((p.y - y) * 10) / 10]),
        ...(color ? { color } : {}),
        ...this.above(box),
      },
    ]);
    this.set({ spoken: 'Drawing added.' });
  }

  // Changes to what is selected.

  move(ids: Iterable<string>, d: Point, tag?: string, may?: ReadonlySet<string>) {
    if (!this.guard() || (d.x === 0 && d.y === 0)) return;
    this.change(this.moved(ids, d), [], tag, undefined, may && { may });
  }
  /** Let go of what was dragged by `d`, on top of what it lies on. */
  drop(ids: Iterable<string>, d: Point) {
    if (!this.guard() || (d.x === 0 && d.y === 0)) return;
    const put = this.moved(ids, d);
    const up = raised(put, this.state.order);
    const mine = new Set(put.map((item) => item.id));
    const on = [...up.keys()].flatMap((id) => (mine.has(id) ? [] : (this.item(id) ?? [])));
    this.change(
      [...put, ...on].map((item) => (up.has(item.id) ? { ...item, z: up.get(item.id)! } : item)),
      [],
    );
  }
  /**
   * Where the things in somebody's hand were when they were taken. What Claude or another tab does with
   * their places meanwhile gives way, so they stay under the pointer and land where they are let go.
   */
  private hand = new Map<string, Point>();
  grip(ids: Iterable<string>) {
    this.hand = new Map(
      [...ids].flatMap((id) => {
        const item = this.item(id);
        return item && item.type !== 'arrow' ? [[id, { x: item.x ?? 0, y: item.y ?? 0 }]] : [];
      }),
    );
  }
  letGo() {
    this.hand = new Map();
  }
  /** Items as they are once they are moved by `d`. */
  moved(ids: Iterable<string>, d: Point): Item[] {
    return [...ids].flatMap((id) => {
      const item = this.item(id);
      return item ? [shifted({ ...item, ...this.hand.get(id) }, d)] : [];
    });
  }
  /** How far things go that are dragged by `d`, so that none of them is let go on the title of the
   * section it comes to lie in. They go on to just below it. */
  clearOfTitles(ids: Iterable<string>, d: Point): Point {
    const moving = new Set(ids);
    // The smaller ones first, since what is in two is in the smaller.
    const still = this.state.order
      .filter((i) => i.type === 'section' && !moving.has(i.id))
      .reverse();
    if (still.length === 0) return d;
    const boxes = this.moved(moving, d).flatMap((item) =>
      ['arrow', 'section'].includes(item.type) ? [] : [boxOf(item)],
    );
    const homeOf = (box: Box) => still.find((s) => contains(boxOf(s), middle(box)));
    const covered = (box: Box) => {
      const home = homeOf(box);
      const title = home && titleBox(home);
      return title && meets(title, box) ? title : null;
    };
    const down = Math.max(
      0,
      ...boxes.map((box) => {
        const title = covered(box);
        return title ? title.y + title.h + 12 - box.y : 0;
      }),
    );
    if (down === 0) return d;
    // All of them go as far, so it has to suit each one.
    const suits = boxes.every((box) => {
      const to = { ...box, y: box.y + down };
      const home = homeOf(box);
      if (homeOf(to) !== home || covered(to)) return false;
      if (!home) return true;
      const b = boxOf(home);
      return to.y + to.h <= Math.max(b.y + b.h, box.y + box.h);
    });
    return suits ? { x: d.x, y: d.y + Math.round(down) } : d;
  }
  private nudged = new Set<string>();
  private nudgedAlong = new Set<string>();
  nudge = (d: Point) => {
    const { items } = this.state;
    if (this.picked.length === 0 || !this.freed()) return;
    const selection = this.free.map((i) => i.id);
    const tag = `nudge ${selection.join()}`;
    // What a section comes to lie over on its way does not join it.
    const goesOn = this.lastTag?.tag === tag && Date.now() - this.lastTag.at < TOGETHER;
    if (!goesOn) {
      this.nudged = movedWith(items, selection);
      const { suggestions } = this.state;
      this.nudgedAlong = new Set(carried(items, suggestions, this.moved(this.nudged, d)).keys());
    }
    this.move(this.nudged, d, tag, this.nudgedAlong);
  };

  /** What is selected, with what is in it, as it would be when all of it is made larger or smaller by a
   * corner of the box around it. */
  resizedTogether(box: Box, d: Point, sides: Sides): Item[] {
    const { items } = this.state;
    const ids = movedWith(
      items,
      this.free.map((i) => i.id),
    );
    const all = [...ids].flatMap((id) => items.get(id) ?? []).filter((i) => !i.locked);
    const [least, most] = range(all);
    const wish = resized(box, d, sides, true).w / (box.w || 1);
    const by = Math.min(most, Math.max(least, wish));
    // The corner across from it stays where it is.
    const still = {
      x: sides.left ? box.x + box.w : box.x,
      y: sides.top ? box.y + box.h : box.y,
    };
    return resizedBy(all, by, still, still);
  }
  resizeTogether(to: Item[]) {
    if (!this.guard()) return;
    this.change(to);
    this.set({ spoken: `${count(this.free.length)} resized.` });
  }

  resize(id: string, to: Box, sides: Sides = {}) {
    const item = this.item(id);
    if (!item || item.locked || !this.guard()) return;
    this.change([scales(item, sides) ? scaled(item, to, sides) : this.sized(item, to)]);
  }
  /** An item in another box, with what is in it. */
  private sized(item: Item, to: Box): Item {
    const was = boxOf(item);
    const next: Item = {
      ...item,
      x: to.x,
      y: to.y,
      width: to.w,
      height: to.h,
    };
    if (item.points) {
      const [sx, sy] = [to.w / (was.w || 1), to.h / (was.h || 1)];
      next.points = item.points.map(([x, y]) => [
        Math.round(x * sx * 10) / 10,
        Math.round(y * sy * 10) / 10,
      ]);
    }
    const fits = hugged(fitted(next));
    // Words may need more height than was left. It comes on at the top when that is what was moved.
    if (to.y !== was.y) fits.y = to.y + to.h - (fits.height ?? to.h);
    fits.x = to.x === was.x ? to.x : to.x + to.w - (fits.width ?? to.w);
    return fits;
  }
  /** What those that keep their proportions were when the presses began, and how much wider since. */
  private grown = new Map<string, { was: Pick<Item, 'width' | 'height' | 'points'>; by: number }>();
  /** Make what is selected wider or narrower, taller or shorter, by its right and bottom edges. */
  grow = (d: Point) => {
    const { selection } = this.state;
    if (this.picked.length === 0 || !this.freed()) return;
    const chosen = this.free.filter((i) => i.type !== 'arrow');
    if (chosen.length === 0) return;
    const tag = `grow ${selection.join()}`;
    const goesOn = this.lastTag?.tag === tag && Date.now() - this.lastTag.at < TOGETHER;
    const put = chosen.flatMap((item): Item[] => {
      if (['image', 'video', 'sticker', 'stroke'].includes(item.type)) {
        // These keep their proportions, counted from where the presses began so that no rounding adds up.
        const { width, height, points } = item;
        const first = goesOn ? this.grown.get(item.id) : undefined;
        const { was, by: before } = first ?? { was: { width, height, points }, by: 0 };
        // Only its size is from then. Someone else may have moved it since.
        const start = { ...item, ...was };
        const box = boxOf(start);
        const sides = { right: true, bottom: true };
        const drawn = item.type === 'stroke';
        const by = before + (d.x || (drawn ? d.y : (d.y * box.w) / (box.h || 1)));
        this.grown.set(item.id, { was, by });
        const to = drawn
          ? grownBy(box, { x: by, y: by }, sides)
          : resized(box, { x: by, y: 0 }, sides, true);
        return [this.sized(start, kept(start, to, sides))];
      }
      // Words alone are as high as they are.
      if (item.type === 'text' && d.y !== 0) return [];
      const sides = d.x !== 0 ? { right: true } : { bottom: true };
      return [this.sized(item, kept(item, resized(boxOf(item), d, sides), sides))];
    });
    if (put.length === 0) return;
    this.change(put, [], tag);
    const [only] = this.picked;
    const { w, h } = boxOf(only!);
    if (selection.length === 1) this.set({ spoken: `${w} by ${h}` });
  };

  /** Set fields on everything selected that `fits`. A field that is undefined goes. */
  style(fields: Partial<Item>, fits: (item: Item) => boolean = () => true) {
    if (!this.freed()) return;
    const chosen = this.free.filter(fits);
    if (fields.color) for (const item of chosen) this.colors.set(item.type, fields.color);
    this.change(chosen.map((item) => fitted({ ...item, ...fields })));
  }

  /** Give the words of what is selected a size, or none, which has them fill a note again. */
  setSize = (fontSize: number | undefined) => {
    this.setWords(() => ({ fontSize }));
    this.set({ spoken: fontSize ? `Text size ${fontSize}.` : 'Automatic text size.' });
  };
  stepSize = (by: 1 | -1) => {
    this.setWords((item) => ({ fontSize: steppedSize(sizeOf(item), by) }));
    const sizes = new Set(this.picked.filter(holdsWords).map((item) => sizeOf(item)));
    this.set({
      spoken: sizes.size === 1 ? `Text size ${[...sizes][0]}.` : by > 0 ? 'Larger.' : 'Smaller.',
    });
  };
  /** Whether the words of what is selected are bold: all of them, or only some. */
  get isBold(): boolean | 'mixed' {
    const words = this.picked.filter((item) => holdsWords(item) && item.text?.trim());
    const all = words.length > 0 ? words : this.picked.filter(holdsWords);
    if (all.length > 0 && all.every(isBold)) return true;
    return all.some((item) => isBold(item) || boldIn(item).length > 0) && 'mixed';
  }
  toggleBold = () => {
    const bold = this.isBold !== true;
    this.setWords(() => ({ bold }));
    this.set({ spoken: bold ? 'Bold.' : 'Not bold.' });
  };
  /** Bold for what is marked in the open words, which stay open. */
  boldMarked = (from: number, to: number) => {
    const { writing } = this.state;
    const item = writing && this.item(writing);
    if (!item || !holdsWords(item) || !this.guard()) return;
    const next = turnedBold(item, from, to);
    this.change([widened(item, next)]);
    const on = next.bold || boldIn(next).some(([a, b]) => a < to && b > from);
    this.set({ spoken: on ? 'Bold.' : 'Not bold.' });
  };
  /** Bold for words that were bold where they were copied, once they are in the open words. */
  boldPasted(id: string, ranges: Range[]) {
    const item = this.item(id);
    if (!item || item.bold || ranges.length === 0 || !holdsWords(item)) return;
    const next = widened(item, withBolds(item, [...boldIn(item), ...ranges]));
    const late = this.late.get(id);
    if (this.editable) this.change([next], [], this.lastTag?.tag, Infinity);
    else if (late) {
      // It waits with the words, which are not written yet either.
      this.late.set(id, { ...late, item: next, bold: true });
      const items = new Map(this.state.items).set(id, next);
      this.withSuggestions({ items, order: inOrder(items) });
    }
  }
  private setWords(to: (item: Item) => { fontSize?: number | undefined; bold?: boolean }) {
    if (!this.freed()) return;
    this.change(this.free.filter(holdsWords).map((item) => reset(item, to(item))));
  }

  /** To the front of what it lies on, or behind it. */
  stack = (to: 'front' | 'back') => {
    if (!this.freed()) return;
    const mine = new Set(this.free.map((i) => i.id));
    const others = this.state.order.filter((i) => !mine.has(i.id)).map((i) => i.z ?? 0);
    const chosen = this.state.order.filter(
      (i) => mine.has(i.id) && i.type !== 'arrow' && i.type !== 'section',
    );
    if (chosen.length === 0) return;
    const start =
      to === 'front' ? Math.max(0, ...others) + 1 : Math.min(0, ...others) - chosen.length;
    this.change(chosen.map((item, i) => ({ ...item, z: start + i })));
    this.set({ spoken: to === 'front' ? 'Brought to the front.' : 'Sent to the back.' });
  };

  /** The selected items that have a place of their own, each with what moves along. A group beside other
   * things counts as one. */
  private get tops(): Item[][] {
    const items = this.free.filter((i) => i.type !== 'arrow');
    if (this.isGroup) return items.map((item) => [item]);
    const groups = new Map<string, Item[]>();
    for (const item of items) {
      const key = item.group ? `group ${item.group}` : item.id;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.values()];
  }
  canAlign = (): boolean => this.tops.length > 1;
  get canDistribute(): boolean {
    return this.tops.length > 2;
  }
  private moveEach(by: Point[]) {
    const { items } = this.state;
    const put = new Map<string, Item>();
    const size = ({ item }: { item: Item }) => boxOf(item).w * boxOf(item).h;
    // Smaller ones first, so that what is in a section within another goes with the inner one.
    const each = this.tops.flatMap((all, i) => all.map((item) => ({ item, by: by[i]! })));
    for (const { item, by } of each.sort((a, b) => size(a) - size(b)))
      for (const id of movedWith(items, [item.id]))
        if (!put.has(id) || id === item.id) put.set(id, shifted(items.get(id)!, by));
    this.change([...put.values()]);
  }
  align = (side: Side) => {
    const boxes = this.tops.map(boxAround);
    const frame = around(boxes);
    if (frame && this.guard()) this.moveEach(aligned(boxes, side, frame));
  };
  distribute = (axis: Axis) => {
    if (this.guard()) this.moveEach(distributed(this.tops.map(boxAround), axis));
  };

  remove = () => {
    if (this.picked.length === 0 || !this.freed()) return;
    const ids = this.free.map((i) => i.id);
    this.change([], removal(this.state.items, ids));
    this.set({ spoken: `${count(ids.length)} deleted.` });
  };

  /** Copies of items beside each other as they are, with the arrows between them. They lie over what
   * is where they go, and in the same order among themselves. */
  private copies = (taken: Item[], d: Point): Item[] =>
    this.pairs(taken, d).map(([, copy]) => copy);
  /** Each with its copy. */
  private pairs(taken: Item[], d: Point): [Item, Item][] {
    const from = inOrder(new Map(taken.map((item) => [item.id, item])));
    const to = aroundAll(from);
    const { z = 0 } = to ? this.above({ ...to, x: to.x + d.x, y: to.y + d.y }) : {};
    const marks = new Map<string, string>();
    const groups = new Map<string, string>();
    const used = new Set(this.state.items.keys());
    const ids = new Map<string, string>();
    for (const item of from) {
      const id = newId(used, item.type);
      used.add(id);
      ids.set(item.id, id);
    }
    const end = (e: End | undefined) => (e?.item ? { ...e, item: ids.get(e.item)! } : e);
    return from
      .filter((item) => boundTo(item).every((on) => ids.has(on)))
      .map((item, i): [Item, Item] => {
        const { by: _, locked: _l, group, ...rest } = shifted(item, d);
        // Whoever made the first one, this one is the person's.
        const copy: Item = { ...rest, id: ids.get(item.id)! };
        // The copy of a group is another group, and one of a group by itself is in none.
        if (group && from.filter((i) => i.group === group).length > 1) {
          if (!groups.has(group)) groups.set(group, copy.id);
          copy.group = groups.get(group);
        }
        // A copy of a timeline is another timeline, so that laying one out leaves the other alone.
        if (copy.timeline !== undefined) {
          if (!marks.has(copy.timeline)) marks.set(copy.timeline, copy.id);
          copy.timeline = marks.get(copy.timeline);
        }
        if (item.type === 'arrow')
          return [item, { ...copy, from: end(copy.from), to: end(copy.to) }];
        return [item, item.type === 'section' ? copy : { ...copy, z: z + i }];
      });
  }
  /** What is selected with what is in it, and the arrows that link two of them. An arrow on something
   * that is left behind ends where it does now. */
  private taken(): Item[] {
    return this.withIn(this.state.selection);
  }
  /** The same without what is locked, there or in a section. */
  private takenFree(): Item[] {
    return this.withIn(this.free.map((i) => i.id)).filter((i) => !i.locked);
  }
  private withIn(selection: string[]): Item[] {
    const { items } = this.state;
    const ids = movedWith(items, selection);
    for (const item of items.values())
      if (item.type === 'arrow' && boundTo(item).length === 2)
        if (boundTo(item).every((on) => ids.has(on))) ids.add(item.id);
    return [...ids].flatMap((id) => {
      const item = items.get(id);
      if (!item) return [];
      if (boundTo(item).every((on) => ids.has(on))) return [item];
      const { path } = this.lines.of(item);
      if (!path) return [];
      const end = (e: End | undefined, p: Point) =>
        e?.item !== undefined && !ids.has(e.item) ? { x: Math.round(p.x), y: Math.round(p.y) } : e;
      return [{ ...item, from: end(item.from, path[0]!), to: end(item.to, path.at(-1)!) }];
    });
  }
  private add(made: Item[], said: string) {
    if (made.length === 0) return;
    this.change(made);
    this.select(made.map((i) => i.id));
    this.set({ spoken: said });
  }
  /** Put down what a template has: on an empty board, or beside all there is. */
  start(items: Item[], name: string) {
    if (!this.guard()) return;
    const [there, own] = [aroundAll(this.state.layers), aroundAll(items)];
    const d =
      there && own ? { x: there.x + there.w + 120 - own.x, y: there.y - own.y } : { x: 0, y: 0 };
    const [made, from] = [this.copies(items, d), this.state.view];
    this.add(made, `${name} added.`);
    if (there) {
      this.fitSelection();
      this.went = { from, to: this.state.view, ids: made.map((i) => i.id) };
    } else {
      this.select([]);
      this.fit();
    }
    this.focusCanvas();
  }
  /** Make the board what it was in a version, as one step that can be undone. */
  bringBack({ title, kit, items, files_changed, files_missing }: Then, name: string) {
    if (!this.guard()) return;
    const other = files_changed.length + files_missing.length;
    const pictures =
      other === 0
        ? ''
        : ` ${other === 1 ? 'One picture is' : `${other} pictures are`} not as then, or not in the project any more.`;
    const note = `The board is as it was in “${name}”.${pictures}`;
    const then = new Map(items.map((item) => [item.id, item]));
    const now = this.state.items;
    const put = items.filter((item) => !same(now.get(item.id), item));
    const gone = [...now.keys()].filter((id) => !then.has(id));
    const board = this.link.doc.getMap('board');
    const head = Object.entries({ title, kit }).flatMap(([key, value]) => {
      const text = JSON.stringify(value);
      return board.get(key) === text ? [] : [[key, text] as const];
    });
    if (put.length + gone.length + head.length === 0) return this.set({ note });
    this.select([]);
    this.uncover(put.map((item) => item.id));
    this.person(() => {
      write(this.link.doc, put, gone);
      for (const [key, text] of head) board.set(key, text);
    });
    this.set({ note, offer: { note, label: 'Undo', run: () => this.undo('undo') } });
    this.fit();
  }
  /** Copies of what is selected that far away, as they would come to lie there. */
  copiesBy = (d: Point): Item[] => this.copies(this.taken(), d);
  copyTo(d: Point) {
    // Brought back to where it was, it would lie unseen on the first one.
    if (d.x === 0 && d.y === 0) return;
    if (this.guard()) this.again(d, 'Copied.');
  }
  /** The first of the last copies, how many there were, and where what it is a copy of was. */
  private copied: { id: string; of: number; from: Point } | null = null;
  private again(d: Point, said: string) {
    const made = this.pairs(this.taken(), d);
    this.add(
      made.map(([, copy]) => copy),
      said,
    );
    const [of, copy] = made.find(([item]) => item.type !== 'arrow') ?? [];
    this.copied = of && copy ? { id: copy.id, of: made.length, from: boxOf(of) } : null;
  }
  /** The next copy is as far from the last one as that is from what it was made of. */
  duplicate = () => {
    if (!this.guard()) return;
    const { copied: last } = this;
    const { selection, items } = this.state;
    const item = last && selection.length === last.of && selection.includes(last.id);
    const box = item ? boxOf(items.get(last.id)!) : null;
    const d = box && last ? { x: box.x - last.from.x, y: box.y - last.from.y } : { x: 0, y: 0 };
    this.again(d.x === 0 && d.y === 0 ? { x: 40, y: 40 } : d, 'Duplicated.');
  };

  /** What is selected, as words in the order they are read in, and as the HTML that carries the items. */
  private held(items: Item[]): { words: string; html: string } {
    const own = new Set(items.map((i) => i.id));
    const read = this.reading().filter((i) => own.has(i.id));
    const words = read.flatMap((i) => i.text || []).join('\n');
    return { words, html: packed(JSON.stringify({ board: this.path, items }), words) };
  }
  /** Put what is selected in the clipboard. */
  carry(data: DataTransfer, items = this.taken()): boolean {
    if (items.length === 0) return false;
    const { words, html } = this.held(items);
    data.setData('text/html', html);
    data.setData('text/plain', words);
    return true;
  }
  /** Copied and taken away, with what is in it: just what a paste puts back. */
  cut(data: DataTransfer): boolean {
    if (!this.editable) return this.carry(data);
    if (this.picked.length > 0 && !this.freed()) return true;
    const items = this.takenFree();
    if (!this.carry(data, items)) return false;
    this.takeAway(items);
    return true;
  }
  private takeAway(items: Item[]) {
    this.change(
      [],
      removal(
        this.state.items,
        items.map((i) => i.id),
      ),
    );
    this.set({ spoken: `${count(items.length)} cut.` });
  }
  /** The same from a menu, which has to ask the browser for the clipboard. */
  carryFromMenu = async (cut: boolean) => {
    if (cut && !this.freed()) return;
    const items = cut ? this.takenFree() : this.taken();
    if (items.length === 0) return;
    const { words, html } = this.held(items);
    if (!(await toClipboard(words, html))) this.set({ note: NO_CLIPBOARD });
    else if (!cut) this.set({ spoken: `${count(items.length)} copied.` });
    else if (this.guard()) this.takeAway(items);
  };
  pasteFromMenu = async (at?: Point) => {
    const data = await fromClipboard();
    if (!data) this.set({ note: NO_CLIPBOARD });
    else if (!this.paste(data, at) && this.editable)
      this.set({ note: 'There is nothing in the clipboard that a board can hold.' });
  };
  /** Put what was copied at a place, or else near the pointer where nothing is; words from elsewhere
   * come as a note. */
  paste(data: DataTransfer, at?: Point): boolean {
    const own = readHeld(data.getData('text/html'));
    const html = data.getData('text/html');
    const text = data.getData('text/plain').replace(/\r\n?/g, '\n').trim();
    let files = [...data.files];
    // Some systems give the names of copied files as words, and some programs a picture of the words.
    const names = files.map((f) => f.name);
    if (text && !text.split('\n').every((l) => names.some((name) => l.trim().endsWith(name))))
      files = [];
    const drawing = drawingIn(text);
    if (drawing) files = [drawing];
    if ((!own && !text && files.length === 0) || !this.guard()) return false;
    const { items } = this.state;
    if (!own && files.length > 0) {
      void this.addFiles(files, at);
      return true;
    }
    if (own) {
      const { board, items: held } = own;
      const all = held.flatMap((i) => readItem(JSON.stringify(i)) ?? []);
      if (board === this.path || all.every((i) => i.src === undefined)) this.putDown(all, at);
      else void this.pasteFrom(board, all, at);
      return true;
    }
    const design = read(data.getData('text/html'));
    const pictures = design && picturesOf(design);
    if (pictures) {
      void this.putPictures(pictures, at);
      return true;
    }
    const { w, h } = SIZES.note;
    const color = this.colors.get('note') ?? 'yellow';
    const rows = notesOf(text);
    if (rows && rows !== 'many') {
      const taken = new Set(items.keys());
      let y = 0;
      const notes = piecesPasted(html, text, rows).flatMap((row) => {
        const made = row.flatMap(({ text, bolds }, i): Item[] => {
          if (!text) return [];
          const id = newId(taken, 'note');
          taken.add(id);
          const x = i * (w + GAP);
          const size = { x, y, width: w, height: h };
          return [fitted(withBolds({ id, type: 'note', ...size, text, color }, bolds))];
        });
        y += Math.max(h, ...made.map((i) => boxOf(i).h)) + GAP;
        return made;
      });
      this.putDown(notes, at);
      return true;
    }
    const id = newId(items, 'note');
    const said = pastedOf(html, text);
    const plain: Item = { id, type: 'note', width: w, height: h, text: said.text, color };
    const note = roomy(withBolds(plain, said.bolds));
    const by = this.clear(boxOf(note), at);
    const placed = shifted(note, by);
    this.add([{ ...placed, ...this.above(boxOf(placed)) }], 'Pasted as a note.');
    this.reveal();
    if (rows === 'many')
      this.set({
        note: `This is one note, since a paste makes at most ${MOST_NOTES.toLocaleString('en-US')} notes. Paste it in parts to get a note for each line.`,
      });
    return true;
  }
  /** Where the pointer is on the board. The stage says so. */
  pointer: () => Point | null = () => null;
  /** How far a box goes to come to a place. Without one it goes where the pointer is, or to the middle
   * of the window, or as near to that as it covers nothing. */
  private clear(box: Box, at?: Point, near = this.pointer() ?? this.center()): Point {
    const by = (to: Point) => ({ x: Math.round(to.x - box.x), y: Math.round(to.y - box.y) });
    const middleOf = at ?? near;
    const wish = { ...box, x: middleOf.x - box.w / 2, y: middleOf.y - box.h / 2 };
    if (at) return by(wish);
    const things = [...this.filled.values()].filter((i) => i.type !== 'arrow');
    // In the section that the place is in, it stays in that when there is room, clear of the edge.
    const settled = settledIn(things, middleOf, wish);
    if (settled) {
      const [home, near] = settled;
      const others = things.map(boxOf).filter((b) => !holds(b, home));
      const titles = things.flatMap((i) => (i.type === 'section' && titleBox(i)) || []);
      // Clear of the titles too, but in a section so low that it can only lie on one.
      const low = titles.some((b) => meets(b, near));
      const inside = freePlace(near, low ? others : [...others, ...titles], GAP);
      if (holds(home, { ...wish, ...inside })) return by(inside);
    }
    return by(freePlace(wish, things.map(boxOf), GAP));
  }

  /** Wait for the connection, when it was lost while files were on their way. */
  private back(): Promise<boolean> {
    if (this.editable) return Promise.resolve(true);
    return new Promise((done) => {
      const settle = (here: boolean) => {
        clearTimeout(timer);
        off();
        if (!here) this.set({ note: 'The connection was lost, so please add the files again.' });
        done(here);
      };
      const timer = setTimeout(() => settle(false), 30_000);
      const off = this.subscribe(() => this.editable && settle(true));
    });
  }
  private center(): Point {
    const { view, window } = this.state;
    return { x: (window.w / 2 - view.x) / view.zoom, y: (window.h / 2 - view.y) / view.zoom };
  }
  private putDown(from: Item[], at?: Point) {
    const box = aroundAll(from);
    if (!box) return;
    this.add(this.copies(from, this.clear(box, at)), `${count(from.length)} pasted.`);
    this.reveal();
  }
  /** The file of a picture is in the folder of its own board, so it is copied into this one's. */
  private async pasteFrom(board: string, all: Item[], at?: Point) {
    const files = new Map<string, string>();
    const srcs = [...new Set(all.flatMap((i) => i.src ?? []))];
    await Promise.allSettled(
      srcs.map(async (src) => {
        const response = await fetch(assetUrl(board, src));
        if (!response.ok) return;
        const file = await response.blob();
        const name = src.split('/').at(-1)!;
        const { src: here } = await take(this.path, new File([file], name, { type: file.type }));
        files.set(src, here);
      }),
    );
    if (!(await this.back())) return;
    const from = all.flatMap((i) => {
      if (i.src === undefined) return [i];
      const src = files.get(i.src);
      return src ? [{ ...i, src }] : [];
    });
    const kept = new Set(from.map((i) => i.id));
    this.putDown(
      from.filter((i) => boundTo(i).every((on) => kept.has(on))),
      at,
    );
    const lost = srcs.length - files.size;
    if (lost > 0)
      this.set({ note: `${lost === 1 ? 'A file' : `${lost} files`} could not be copied.` });
  }

  /** Put pictures of what was copied from a design on the board, beside each other as they were there. */
  private async putPictures(all: Pictured[], at?: Point) {
    const near = this.pointer() ?? this.center();
    const some = all.slice(0, MOST_FILES);
    const what = some.length === 1 ? `“${some[0]!.name}”` : `${some.length} pictures`;
    const drawing = `Drawing ${what}.`;
    this.set({ note: drawing });
    let problem =
      all.length > some.length ? `Only ${MOST_FILES} pictures can be pasted at once.` : null;
    const drawn = await Promise.all(
      some.map(async (one) => {
        try {
          return { ...one, ...(await take(this.path, await one.draw())) };
        } catch (e) {
          problem = `${what} could not be drawn here. ${e instanceof Error ? e.message : String(e)}`;
          return null;
        }
      }),
    );
    const there = drawn.filter((one) => one !== null);
    if (there.length > 0) {
      if (!(await this.back())) return;
      const by = Math.min(1, LONGEST / Math.max(...there.map(({ box }) => Math.max(box.w, box.h))));
      const taken = new Set(this.state.items.keys());
      const { z = 0 } = this.above({ x: -1e7, y: -1e7, w: 2e7, h: 2e7 });
      const made = there.map(({ name, box, src }, i): Item => {
        const id = newId(taken, 'image');
        taken.add(id);
        const side = (n: number) => Math.max(8, Math.round(n * by));
        const place = { x: Math.round(box.x * by), y: Math.round(box.y * by) };
        const size = { width: side(box.w), height: side(box.h) };
        return { id, type: 'image', ...place, ...size, src, ...(name && { alt: name }), z: z + i };
      });
      const d = this.clear(aroundAll(made)!, at, near);
      this.add(
        made.map((item) => shifted(item, d)),
        `${count(made.length)} pasted.`,
      );
      this.reveal();
    }
    if (problem || this.state.note === drawing) this.set({ note: problem });
  }

  /** Bring pictures and videos into the board, side by side around a place, or else where nothing is. */
  addFiles = async (files: File[], at?: Point) => {
    if (files.length === 0 || !this.guard()) return;
    const said = files.length === 1 ? `Adding ${files[0]!.name}.` : `Adding ${files.length} files.`;
    this.set({ note: said });
    const all = await bring(files, (file) => take(this.path, file));
    const there = all.flatMap((one) => ('got' in one ? [{ ...one.got, name: one.name }] : []));
    if (there.length > 0) {
      if (!(await this.back())) return;
      this.add(this.sideBySide(there, at), `${count(there.length)} added.`);
      this.reveal();
    }
    this.set({ note: problemsOf(all) });
  };
  private sideBySide(files: (Taken & { name: string })[], at?: Point): Item[] {
    const made: Item[] = [];
    const taken = new Set(this.state.items.keys());
    const { z = 0 } = this.above({ x: -1e7, y: -1e7, w: 2e7, h: 2e7 });
    let [x, y, tall] = [0, 0, 0];
    files.forEach(({ src, kind, size, name }, i) => {
      if (i > 0 && i % ABREAST === 0) [x, y, tall] = [0, y + tall + BETWEEN, 0];
      const { w, h } = size ?? SIZES[kind];
      const by = Math.min(1, LONGEST / Math.max(w, h));
      const [width, height] = [Math.max(8, Math.round(w * by)), Math.max(8, Math.round(h * by))];
      const id = newId(taken, kind);
      taken.add(id);
      // What a screenshot in the clipboard is called says nothing.
      const alt = /^image\.\w+$/i.test(name)
        ? ''
        : name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ');
      made.push({ id, type: kind, x, y, width, height, src, ...(alt ? { alt } : {}), z: z + i });
      x += width + BETWEEN;
      tall = Math.max(tall, height);
    });
    const d = this.clear(aroundAll(made)!, at);
    return made.map((item) => shifted(item, d));
  }
  play = (id: string | null) => {
    if (this.state.playing === id) return;
    this.touched();
    this.set({ playing: id });
  };

  // Words.

  /** Whether what is typed goes after the words that are there, and not in their place. */
  goesOn = false;
  /** Open the words of an item. `goesOn` puts what is typed after them, and `spaced` a space in between. */
  startWriting = (id: string, goesOn = false, spaced = false) => {
    const item = this.item(id);
    if (!item || !canWrite(item) || !this.guard()) return;
    if (item.locked) return this.set({ note: LOCKED });
    this.goesOn = goesOn;
    this.uncover([id]);
    this.select([id]);
    this.typed = null;
    this.set({ writing: id });
    if (spaced && /\S$/.test(item.text ?? '')) this.type(id, `${item.text} `);
  };
  /** What the person typed last in the words that are open, and whether others wrote over it since, or
   * had when the person went on. */
  private typed: {
    text: string;
    /** What others wrote there, which is not among these words yet. */
    theirs?: string;
    /** When the last letter came. */
    at: number;
    /** Whether it took the place of what others wrote. */
    over?: boolean;
    /** What the words were, from when they were opened. One of these is what others began from. */
    were: string[];
  } | null = null;
  /**
   * Somebody else, or Claude, changed what the person is writing in. What is typed stays: an item that was
   * taken away comes back with it, and other words wait until the person is done.
   */
  private holdWords(items: Map<string, Item>) {
    const { writing, items: were } = this.state;
    const open = writing ? were.get(writing) : undefined;
    if (!open) return;
    const now = items.get(open.id);
    if (now) {
      const { typed } = this;
      const theirs = now.text ?? '';
      if (!typed) return;
      delete typed.theirs;
      if (theirs === typed.text) return;
      const { were } = typed;
      // With all that was typed still in it, both have their words.
      if (addsTo(typed.text, theirs) || holdsAll(were[0]!, typed.text, theirs)) {
        were.push(theirs);
        typed.text = theirs;
        return;
      }
      typed.theirs = theirs;
      // What others wrote is a step back from here.
      this.lastTag = null;
      items.set(open.id, hugged(fitted(reworded(now, typed.text))));
      this.joinSoon();
      return;
    }
    // With the arrows that went with it.
    const there = (id: string) => id === open.id || items.has(id);
    const whole = [...were.values()].flatMap((i) => {
      // What it was on may be gone too. Then it ends where that was.
      if (i === open) return loosened(i, there, were);
      return !items.has(i.id) && boundTo(i).includes(open.id) && boundTo(i).every(there) ? i : [];
    });
    for (const item of whole) items.set(item.id, item);
    // Once the page has heard all of the change that took it away.
    queueMicrotask(() => {
      const map = this.link.doc.getMap('items');
      if (!this.editable) return;
      this.lastTag = null;
      const gone = whole.filter((i) => !map.has(i.id)).map((i) => this.item(i.id) ?? i);
      this.change(gone, [], `write ${open.id}`, Infinity);
      this.set({
        note: `This ${nameOf(open).toLowerCase()} was removed while you were writing in it, so it is back.`,
      });
    });
  }
  private joining: ReturnType<typeof setTimeout> | undefined;
  /** Join both once the person pauses. In the middle of a word it would be cut in two. */
  private joinSoon() {
    clearTimeout(this.joining);
    if (this.typed?.theirs === undefined) return;
    const left = this.typed.at + JOIN_AFTER - performance.now();
    this.joining = setTimeout(() => this.joinWords(), Math.max(0, left));
  }
  /** Put what others wrote among the words that are open. Where that cannot be, those of the person take
   * its place, but not before they are done or write on. */
  private joinWords(done = false) {
    const { typed } = this;
    const { writing } = this.state;
    const item = writing && this.item(writing);
    if (!item || typed?.theirs === undefined || !(this.editable || done)) return;
    const { theirs, were } = typed;
    const base = were.findLast((words) => goesOnFrom(words, theirs)) ?? were[0]!;
    const { text, over } = mergeWords(were[0]!, base, typed.text, theirs);
    if (over && !done) return;
    delete typed.theirs;
    typed.over ||= over;
    were.push(theirs);
    this.type(item.id, text);
  }
  /** Words typed while the canvas is away, with those that were there before. */
  private late = new Map<
    string,
    /** `bold` is for words that became bold as well. */
    { was: string; text: string; item: Item; on: Map<string, Item>; bold?: boolean }
  >();
  private typeLate() {
    let over = false;
    let lost = false;
    for (const [id, { was, text, item: before, on, bold }] of this.late) {
      // Someone else may have written there meanwhile, in the file, or taken it away.
      const item = this.item(id);
      if (item && (!canWrite(item) || item.locked)) {
        lost = true;
        continue;
      }
      if (!item && !text.trim()) continue;
      const now = item?.text ?? '';
      if (item && was === text && addsTo(text, now)) continue;
      if (!item || (item.text ?? '') !== was) {
        over = true;
        // A step of its own, so that undo brings back what was there.
        this.lastTag = null;
      }
      // A text without words cannot be seen, unless it is still being written.
      if (item?.type === 'text' && !text.trim() && this.state.writing !== id)
        this.change([], removal(this.state.items, [id]), `write ${id}`, Infinity);
      else {
        const old = item ?? loosened(before, (one) => !!this.item(one), on);
        this.change(this.written(old, text), [], `write ${id}`, Infinity);
        if (bold) this.boldPasted(id, boldIn(before));
      }
    }
    this.late.clear();
    if (lost)
      this.set({
        note: 'The words you typed last were lost: what they were in was changed on the board meanwhile.',
      });
    else if (over) this.saysOver();
  }
  private saysOver() {
    const note = 'These words were changed meanwhile. Yours are there now.';
    this.set({ note, offer: { note, label: 'Undo', run: () => this.undo('undo') } });
  }
  /** Each letter is on the board as it is typed, and the whole of it undoes as one. */
  type(id: string, text: string) {
    const item = this.item(id);
    if (!item) return;
    const { over, theirs, were = [item.text ?? ''] } = this.typed ?? {};
    were.push(text);
    if (were.length > MOST_WERE) were.splice(1, were.length - MOST_WERE);
    this.typed = { text, over, theirs, were, at: performance.now() };
    this.joinSoon();
    if (!this.editable) {
      // The canvas is away. The words stay in sight, and are written once it is back.
      const next = besideEdge(this.state.items, item, hugged(fitted(reworded(item, text))));
      const { was = item.text ?? '', bold } = this.late.get(id) ?? {};
      const on = new Map(boundTo(item).flatMap((one) => [[one, this.item(one)!]]));
      this.late.set(id, { was, text, item: next, on, bold });
      const items = new Map(this.state.items).set(id, next);
      this.withSuggestions({ items, order: inOrder(items) });
      return;
    }
    const tag = this.lastTag?.tag === `made ${id}` ? this.lastTag.tag : `write ${id}`;
    this.change(this.written(item, text), [], tag, Infinity);
  }
  /** An item with other words, and what makes room for it. */
  private written(item: Item, text: string): Item[] {
    const { items } = this.state;
    const next = besideEdge(items, item, hugged(fitted(reworded(item, text))));
    const makes = item.type === 'shape' || item.type === 'note';
    return [next, ...(makes ? roomFor(items, item, next) : [])];
  }
  /** Close the words that are open, or only those of `id`. */
  stopWriting = (id?: string) => {
    const { writing } = this.state;
    if (!writing || (id !== undefined && id !== writing)) return;
    clearTimeout(this.joining);
    this.joinWords(true);
    const { typed } = this;
    this.set({ writing: null });
    if (typed?.over && this.editable) this.saysOver();
    this.typed = null;
    const item = this.item(writing);
    // A text without words cannot be seen, so nothing would say it is there.
    if (item?.type === 'text' && !item.text?.trim() && this.editable)
      this.change([], removal(this.state.items, [writing]), this.lastTag?.tag, Infinity);
    this.lastTag = null;
  };
}
