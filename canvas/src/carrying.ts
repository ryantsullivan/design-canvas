// Copy, cut and paste: elements and artboards of this design or another one, and words from anywhere.
// Pictures from elsewhere are files, which `incoming.ts` takes.
import { followed } from './follow';
import { fromClipboard, NO_CLIPBOARD, packed, toClipboard } from './clipboard';
import { read, type Element, type Held, type HeldElements, type Whole } from './copied';
import {
  boxOf,
  addLinks,
  copyName,
  idLike,
  orderArtboards,
  putArtboard,
  sourceOf,
  type Artboard,
  type Note,
} from './design';
import { sizeOfNote } from './drawing';
import { textJsx, wordsJsx } from './drawn';
import type { Editor, Selection } from './editor';
import { flowOf, isVisual, linksFrom, type Carried, type Flow } from './flows';
import { drawingIn, filesOf } from './files';
import { around, contains, freePlace, meets, type Box, type Point } from './geometry';
import { spotFor, type Spot } from './insert';
import { insideOf, onlyWords } from './names';
import { idOf } from './protocol';
import { richWords, type RichWords } from './richWords';
import { fileUrl, type CopyAt, type Op } from './studio';
import { toCanvas, toScreen } from './view';

/** What tells this page from others, whose versions are counted anew. */
const PAGE = Math.random().toString(36).slice(2);

/** Words as they are meant, without what another program lays them out with. */
const cleaned = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t]/g, ' ')
    // Not every invisible character: some languages and emoji are not themselves without theirs.
    .replace(/[^\P{Cc}\n]|[\p{Cs}\u200b\ufeff]/gu, '')
    .replace(/ +$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const FILES = /(['"])\.\.\/(assets\/[^'"\n]+)\1/g;
/** The files of a design that some code shows. */
const filesIn = (source: string): string[] => [
  ...new Set([...source.matchAll(FILES)].map((m) => m[2]!)),
];

const GAP = 80;
/** The widest a line of pasted words gets by itself. */
const WIDE = 480;

const count = (n: number, one: string) => (n === 1 ? one : `${n} ${one.toLowerCase()}s`);

/** The links that came with an element through the clipboard, which any page can write. */
const leading = (links?: Carried[]): Carried[] =>
  (Array.isArray(links) ? links : []).flatMap(({ at, link }) => {
    const read = flowOf('', { ...link, from: { artboard: '' } });
    if (!read || !Number.isInteger(at)) return [];
    const { id: _, from: __, ...rest } = read;
    return [{ at, link: rest }];
  });

export class Carrying {
  constructor(private readonly editor: Editor) {}

  /** What is picked, as words for other programs and as the HTML that carries it. */
  private held(): { words: string; html: string; said: string } | null {
    const { editor } = this;
    const { selection, design, drawn, dark } = editor.getState();
    const pack = (held: Held, words: string, said: string) => ({
      words,
      said,
      html: packed(JSON.stringify(held), words),
    });
    const note = editor.drawing.picked;
    if (note) return this.heldNote(note);
    const [artboard] = selection.artboards;
    if (selection.keys.length > 0) {
      const source = artboard && drawn[artboard]?.source;
      if (!source) return null;
      const list = editor.outermost();
      const elements = list.map(({ id, style }): Element => {
        const key = selection.keys.find((k) => idOf(k) === id) ?? id;
        const node = editor.node(artboard, key) ?? editor.node(artboard, id);
        const { box = { x: 0, y: 0, w: 0, h: 0 }, free = false, at, from } = node ?? {};
        const place = free && at && from ? { x: from.x + at.x, y: from.y + at.y } : box;
        const held = {
          w: !style.width && !!(style.inset || (style.left && style.right)),
          h: !style.height && !!(style.inset || (style.top && style.bottom)),
        };
        const links = editor.linksOf(artboard, id);
        const leads = links.length > 0 ? { links } : {};
        return { id, free, box, at: { x: place.x, y: place.y }, held, ...leads };
      });
      const items = list.flatMap((e) => editor.rows.picked(artboard, e, selection));
      const sample = editor.rows.sample(artboard);
      if (elements.length === 0) return null;
      const called = list.map(({ id }) => editor.called(artboard, id)!);
      const inside = insideOf(drawn[artboard]!.elements);
      const only = list.map((e) => onlyWords(e, inside(e.id)));
      const words = called.map(({ words, name }, i) => only[i] ?? (words || name));
      const board = design.artboards.find((a) => a.id === artboard);
      const parts = list.flatMap(({ id }, i) =>
        selection.keys.flatMap((key) => {
          const box = idOf(key) === id && editor.node(artboard, key)?.box;
          return box ? [{ name: words[i]!, box }] : [];
        }),
      );
      const own = {
        design: editor.path,
        artboard,
        source,
        tweaks: editor.propsOf(artboard),
        ...sample,
        elements,
        ...(board && only.includes(null) ? { look: { board, ...sample, parts } } : {}),
        ...(dark ? { dark } : {}),
        ...(items.length > 0
          ? {
              items: items.map((i) => ({ ...i, ...sample })),
              rev: editor.revOf(artboard),
              page: PAGE,
            }
          : {}),
      };
      return pack(own, words.join('\n'), count(elements.length, 'Element'));
    }
    const artboards = design.artboards
      .filter((a) => selection.artboards.includes(a.id))
      .flatMap((board): Whole[] => {
        const source = sourceOf(editor.doc, board.id)?.toString();
        const tweaks = design.tweaks.get(board.id) ?? {};
        const flows = linksFrom(design.flows, design.artboards, board.id);
        const leads = flows.length > 0 ? { flows } : {};
        const looks = isVisual(board, design.artboards) ? { visual: true } : {};
        const sample = editor.rows.sample(board.id);
        return source ? [{ board, source, tweaks, ...sample, ...leads, ...looks }] : [];
      });
    if (artboards.length === 0) return null;
    const names = artboards.map((a) => a.board.name).join('\n');
    return pack(
      { design: editor.path, artboards, ...(dark ? { dark } : {}) },
      names,
      count(artboards.length, 'Artboard'),
    );
  }

  private heldNote({ x, y, width, height, text }: Note) {
    const held: Held = { design: this.editor.path, note: { x, y, width, height, text } };
    return { words: text, said: 'Note', html: packed(JSON.stringify(held), text) };
  }
  /** Copy or cut a note from its menu. */
  note = async (note: Note, cut: boolean) => {
    const { editor } = this;
    if (cut && !editor.guard()) return;
    const held = this.heldNote(note);
    if (!(await toClipboard(held.words, held.html))) return editor.set({ note: NO_CLIPBOARD });
    if (cut) editor.drawing.deleteNote(note, 'Cut.');
    else editor.set({ spoken: 'Note copied.' });
  };
  /** Put a copied note at a place, or where it was, off the ones that are there and in sight. */
  private putNote(note: Omit<Note, 'id'>, at?: Point) {
    const { editor } = this;
    const { design, view, window } = editor.getState();
    const { width, height } = sizeOfNote({ x: 0, y: 0, w: note.width, h: note.height });
    const size = { w: width, h: height };
    let to = at ? { x: at.x - size.w / 2, y: at.y - size.h / 2 } : { x: note.x, y: note.y };
    const shows = toScreen(view, { ...to, ...size });
    if (!at && !meets(shows, { x: 0, y: 0, ...window })) to = this.middle({ x: 0, y: 0, ...size });
    to = { x: Math.round(to.x), y: Math.round(to.y) };
    while (design.notes.some((n) => n.x === to.x && n.y === to.y))
      to = { x: to.x + 24, y: to.y + 24 };
    editor.drawing.copyNote({ id: '', ...to, width, height, text: note.text }, to, 'Note pasted.');
  }

  /** Whether there is something to copy. Says why when a card is picked, which cannot be. */
  private refuses(): boolean {
    const cards = this.editor.getState().references.length > 0;
    if (cards)
      this.editor.set({ note: 'References cannot be copied. Download one from its menu instead.' });
    return cards;
  }

  /** Put what is picked in the clipboard. */
  copy(data: DataTransfer): boolean {
    if (this.refuses()) return true;
    const held = this.held();
    if (!held) return false;
    data.setData('text/html', held.html);
    data.setData('text/plain', held.words);
    this.editor.set({ spoken: `${held.said} copied.` });
    return true;
  }
  cut(data: DataTransfer): boolean {
    const { editor } = this;
    if (this.refuses()) return true;
    if (!this.held() || !editor.guard()) return false;
    const note = editor.drawing.picked;
    if (note) {
      this.copy(data);
      editor.drawing.deleteNote(note, 'Cut.');
      return true;
    }
    if (!editor.canRemove()) return true;
    this.copy(data);
    this.takeAway();
    return true;
  }
  private takeAway() {
    this.editor.takeAway('Cut.');
  }
  /** The same from a menu, which has to ask the browser for the clipboard. */
  fromMenu = async (cut: boolean) => {
    const { editor } = this;
    if (this.refuses()) return;
    const held = this.held();
    if (!held || (cut && !(editor.guard() && editor.canRemove()))) return;
    const { selection } = editor.getState();
    if (!(await toClipboard(held.words, held.html))) return editor.set({ note: NO_CLIPBOARD });
    if (!cut) return editor.set({ spoken: `${held.said} copied.` });
    // What was picked meanwhile was not copied.
    if (editor.getState().selection === selection) this.takeAway();
  };

  /** Paste from a menu, at a place on the canvas or where the keys would. */
  pasteFromMenu = async (at?: Point) => {
    const { editor } = this;
    const data = await fromClipboard();
    if (!data) return editor.set({ note: NO_CLIPBOARD });
    if (this.paste(data, at)) return;
    const files = filesOf(data, true);
    if (files.length === 0) this.nothing();
    else if (at) void editor.incoming.drop(files, at, false);
    else void editor.incoming.paste(files);
  };
  nothing = () =>
    this.editor.set({ note: 'There is nothing in the clipboard that a design can hold.' });

  /** Put what was copied at a place on the canvas, or beside what is picked. False for files. */
  paste(data: DataTransfer, at?: Point): boolean {
    const { editor } = this;
    const own = read(data.getData('text/html'));
    const words = cleaned(data.getData('text/plain'));
    // Some systems give the names of copied files as words, and some programs a picture of the words.
    const names = [...data.files].map((f) => f.name);
    const named = words.split('\n').every((l) => names.some((name) => l.trim().endsWith(name)));
    if (!own && (!words || (names.length > 0 && named) || drawingIn(words))) return false;
    if (!editor.guard()) return true;
    if (own && 'note' in own) {
      this.putNote(own.note, at);
      return true;
    }
    if (own && 'artboards' in own) {
      void this.putArtboards(own.design, own.artboards, at);
      return true;
    }
    const artboard = this.target(at);
    if (!artboard) return true;
    if (own) void this.putElements(own, artboard, at);
    else void this.putWords(words, richWords(data.getData('text/html'), words), artboard, at);
    return true;
  }

  /** The artboard that takes a paste: the one at the place, the picked one, or the one in the middle. */
  private target(at?: Point): Artboard | null {
    const { editor } = this;
    const { design, view, window, failed } = editor.getState();
    const middle = toCanvas(view, { x: window.w / 2, y: window.h / 2 });
    const under = (p: Point) =>
      [...design.artboards].reverse().find((a) => contains(editor.shownBox(a), p));
    const a = at ? under(at) : (editor.open ?? under(middle));
    // Work goes on in the artboard as it is, and what is suggested shows again after it.
    if (a) editor.review.uncover(a.id);
    const why = !a
      ? 'Pick the artboard to paste into first.'
      : failed[a.id] || editor.errorsOf(a.id).length > 0
        ? 'This artboard shows an older version, so nothing can be pasted into it.'
        : null;
    if (why) editor.set({ note: why });
    return why || !a ? null : a;
  }

  /**
   * Bring the files of another design along that some code shows. Gives the code with their names here,
   * or null and says so when one could not be had.
   */
  private async withFiles(
    design: string,
    source: string,
    files = filesIn(source),
  ): Promise<string | null> {
    const { editor } = this;
    if (design === editor.path) return source;
    const here = new Map<string, string>();
    for (const src of files) {
      const name = src.split('/').at(-1)!;
      try {
        const response = await fetch(fileUrl(design, src));
        if (!response.ok) throw new Error(response.statusText);
        const file = await response.blob();
        const added = await editor.studio.addAsset(new File([file], name, { type: file.type }));
        here.set(src, added.src);
      } catch {
        editor.set({ note: `Nothing was pasted: ${name} could not be copied from its design.` });
        return null;
      }
    }
    // All at once, since one may get the name that another had.
    return source.replace(FILES, (all, mark: string, src: string) =>
      here.has(src) ? `${mark}../${here.get(src)}${mark}` : all,
    );
  }

  /** The files that copied elements show, out of all that their artboard does. */
  private async filesOfElements(held: HeldElements): Promise<string[]> {
    const { source, elements, tweaks, sample } = held;
    const all = filesIn(source);
    if (all.length === 0) return all;
    // Put into an empty artboard, they bring along only what they need.
    const empty = 'export default function Empty() {\n  return <div></div>;\n}\n';
    const { studio } = this.editor;
    const parent = (await studio.compile('empty', empty)).elements[0]!.id;
    const ops = elements.map(({ id }, index): Op => {
      const code = index === 0 ? { source, values: tweaks, shown: { sample } } : {};
      return { op: 'paste', parent, index, ...code, id, style: {} };
    });
    const made = await studio.edit('empty', empty, ops);
    return made.ok ? filesIn(made.source) : all;
  }

  /** Put new elements into an artboard, and pick them unless the person has gone on meanwhile. */
  private async put(
    a: Artboard,
    at: Point | undefined,
    make: (last?: string) => Op[] | null,
    /** Whether it looks for a place where it covers nothing. */
    free = false,
    links?: () => Carried[][],
  ): Promise<void> {
    const { editor } = this;
    const { selection } = editor.getState();
    if (at || selection.artboards.join() !== a.id) editor.select({ artboards: [a.id], keys: [] });
    editor.review.uncover(a.id);
    const held: () => Selection = editor.hold();
    const tag = `paste ${Date.now()}`;
    let made: string[] = [];
    const done = await editor.edit(
      a.id,
      () => {
        const last = held().keys.at(-1);
        const ops = make(last === undefined ? undefined : idOf(last));
        if (!ops) editor.set({ note: 'This artboard has nothing that can hold what you paste.' });
        return ops;
      },
      { select: held, tag, made: (ids) => (made = ids), links },
    );
    if (!done) return;
    editor.set({ spoken: 'Pasted.' });
    if (free) await editor.makeRoom(a.id, made, tag);
    // Items of a list are only picked once this is done.
    if (made.length > 0) void editor.revealMade(a.id);
  }

  /** Where free things go: beside the one that is picked, or over everything. */
  private over(a: Artboard, last?: string): { parent: string; index: number; from: Point } | null {
    const { editor } = this;
    const e = last === undefined ? undefined : editor.element(a.id, last);
    const node = e && editor.node(a.id, e.id);
    if (e?.parent && e.direct && node?.free) {
      const beside = editor.siblings(a.id, e.id);
      return {
        parent: e.parent,
        index: beside.findIndex((x) => x.id === e.id) + 1,
        from: node.from,
      };
    }
    const root = editor.rootOf(a.id);
    return root && { parent: root.root, index: root.index, from: root.origin };
  }
  private spot(a: Artboard, where: { p?: Point; after?: string }) {
    const { drawn, layouts } = this.editor.getState();
    const box = { x: 0, y: 0, w: a.width, h: a.height };
    return spotFor(drawn[a.id]?.elements ?? [], layouts[a.id]?.nodes ?? [], box, where);
  }

  /** How far copied things move so that they are at a place, or in sight and not on their originals. */
  private shift(a: Artboard, boxes: Box[], p?: Point): Point {
    const { editor } = this;
    const all = around(boxes)!;
    const centred = (c: Point) => ({ x: c.x - all.x - all.w / 2, y: c.y - all.y - all.h / 2 });
    if (p) return centred(p);
    const board = { x: 0, y: 0, w: a.width, h: a.height };
    if (!meets(all, board)) return centred({ x: a.width / 2, y: a.height / 2 });
    const there = editor.getState().layouts[a.id]?.nodes ?? [];
    const near = (m: number, n: number) => Math.abs(m - n) < 1;
    const taken = (by: number) =>
      boxes.some((b) =>
        there.some(
          ({ box }) =>
            near(box.x, b.x + by) && near(box.y, b.y + by) && near(box.w, b.w) && near(box.h, b.h),
        ),
      );
    const step = editor.step * 4;
    let by = 0;
    while (taken(by) && by < step * 100) by += step;
    return { x: by, y: by };
  }

  private async putElements(held: HeldElements, a: Artboard, at?: Point): Promise<void> {
    const taken = !at && this.editor.justTaken(a.id);
    const files = held.design === this.editor.path ? [] : await this.filesOfElements(held);
    const source = await this.withFiles(held.design, held.source, files);
    if (source === null) return;
    const p = at && { x: at.x - a.x, y: at.y - a.y };
    const { editor } = this;
    const mine = held.design === editor.path && held.artboard === a.id ? (held.items ?? []) : [];
    const known = (id: string) =>
      held.page === PAGE && held.rev !== undefined ? editor.now(a.id, id, held.rev) : null;
    // From another page, or from long ago, the code of then has to be compared with that of now.
    const then = mine.some(({ id }) => !known(id))
      ? (await editor.studio.compile('empty', held.source).catch(() => null))?.elements
      : undefined;
    /** The id that an element of the code as it was copied has now. */
    const now = (id: string) => {
      const there = known(id);
      if (there || !then) return there;
      return followed(then, editor.getState().drawn[a.id]?.elements ?? [])[id] ?? null;
    };
    let carried: Carried[][] = [];
    let listed: { id: string; after: CopyAt; from: CopyAt[]; first: number }[] = [];
    await this.put(
      a,
      at,
      (last) => {
        listed = [...new Set(mine.map((one) => one.id))].flatMap((id) => {
          const there = now(id);
          const after = there && editor.rows.after(a.id, there, editor.getState().selection);
          if (!after) return [];
          const first = editor.copyOf(a.id, after.id).copies === 0 ? 0 : after.copy + 1;
          return [{ id, after, from: mine.filter((one) => one.id === id), first }];
        });
        const back = listed.map(({ after, from }): Op => {
          return { ...editor.rows.copyItems(a.id, [after]), source: held.source, from } as Op;
        });
        const elements = held.elements.filter((e) => !listed.some(({ id }) => id === e.id));
        // In another design there is nothing for them to lead to.
        const own = held.design === editor.path ? elements.map(({ links }) => leading(links)) : [];
        carried = [...back.map(() => []), ...own];
        if (elements.length === 0) return back;
        const from = taken && last === undefined ? editor.placeTaken(a.id) : null;
        const flow = from ?? this.spot(a, p ? { p } : { after: last });
        // Where everything is placed freely, so is what comes from a flow.
        const isFree = (e: Element) => e.free || (!from && !!(flow as Spot | null)?.from);
        const free = elements.filter(isFree);
        const by =
          free.length > 0 &&
          this.shift(
            a,
            free.map((e) => e.box),
            p,
          );
        const over = by && this.over(a, p ? undefined : last);
        if ((by && !over) || (free.length < elements.length && !flow)) return null;
        const added: { parent: string; index: number }[] = [];
        const others = elements.map((e, i): Op => {
          const { parent, index } = isFree(e) && over ? over : flow!;
          // Only what went in before this place moves it on.
          const n = added.filter((x) => x.parent === parent && x.index <= index).length;
          added.push({ parent, index });
          const place = { left: 0, top: 0 };
          if (by && over) {
            place.left = Math.round(e.at.x + by.x - over.from.x);
            place.top = Math.round(e.at.y + by.y - over.from.y);
          }
          const style = !isFree(e)
            ? {}
            : e.free
              ? {
                  ...place,
                  right: null,
                  bottom: null,
                  inset: null,
                  ...(e.held?.w ? { width: Math.round(e.box.w) } : {}),
                  ...(e.held?.h ? { height: Math.round(e.box.h) } : {}),
                }
              : { position: 'absolute', ...place, width: Math.round(e.box.w) };
          // The code goes along once.
          const own = held.design === editor.path && held.artboard === a.id;
          const shows = own ? {} : { values: held.tweaks, shown: { sample: held.sample } };
          const code = i === 0 ? { source, ...shows } : {};
          return { op: 'paste', parent, index: index + n, ...code, id: e.id, style };
        });
        return [...back, ...others];
      },
      false,
      () => carried,
    );
    const { selection } = editor.getState();
    const [only] = listed;
    if (!only || held.elements.length !== 1 || selection.artboards.join() !== a.id) return;
    const { after, from, first } = only;
    const keys = from.map((_, i) => after.id + (first + i > 0 ? `~${first + i}` : ''));
    if (!selection.keys.every((key) => idOf(key) === after.id)) return;
    editor.select({ artboards: [a.id], keys });
    void editor.revealMade(a.id);
  }

  private putWords(
    words: string,
    rich: RichWords[] | null,
    a: Artboard,
    at?: Point,
  ): Promise<void> {
    const p = at && { x: at.x - a.x, y: at.y - a.y };
    const make = (last?: string): Op[] | null => {
      const from = rich?.some((r) => r.link) ? this.editor.kitLink(a.id) : [];
      const tag = from.length > 0 ? 'Link' : 'a';
      const node = last === undefined ? undefined : this.editor.node(a.id, last);
      const beside = node && !node.free ? this.spot(a, { after: last }) : null;
      if (beside && !beside.from)
        return [
          ...from,
          {
            op: 'insert',
            parent: beside.parent,
            index: beside.index,
            jsx: wordsJsx(words, rich, tag),
          },
        ];
      const over = this.over(a, p ? undefined : last);
      if (!over) return null;
      const long = words.length > 40 || words.includes('\n');
      const w = long ? Math.max(24, Math.min(WIDE, a.width - 48)) : undefined;
      const box = { x: 0, y: 0, w: w ?? 0, h: 28 };
      const by = p ?? { x: w === undefined ? 0 : a.width / 2 - w / 2, y: a.height / 2 - box.h / 2 };
      const place = { x: by.x - over.from.x, y: by.y - over.from.y };
      const { parent, index } = over;
      return [...from, { op: 'insert', parent, index, jsx: textJsx(place, w, words, rich, tag) }];
    };
    return this.put(a, at, make, !at);
  }

  private async putArtboards(design: string, held: Whole[], at?: Point): Promise<void> {
    const { editor } = this;
    const all: Whole[] = [];
    for (const one of held) {
      const source = await this.withFiles(design, one.source);
      if (source === null) return;
      all.push({ ...one, source });
    }
    // The connection may have gone while files were on their way.
    if (!editor.guard()) return;
    const { design: now, selection } = editor.getState();
    const box = around(all.map((one) => boxOf(one.board)))!;
    const taken = [
      ...now.artboards.map(editor.shownBox),
      ...editor.addedBoxes(),
      ...now.notes.map(boxOf),
    ];
    const wanted = at
      ? { ...box, x: at.x - box.w / 2, y: at.y - box.h / 2 }
      : design === editor.path
        ? box
        : { ...box, ...this.middle(box) };
    const to = freePlace(wanted, taken, GAP);
    const made: string[] = [];
    const ids = new Map<string, string>();
    for (const { board } of all) ids.set(board.id, idLike(editor.doc, board.id, [...ids.values()]));
    editor.person(() => {
      const names = new Set(now.artboards.map((x) => x.name));
      for (const { board, source, tweaks, visual } of all) {
        const id = ids.get(board.id)!;
        const name = names.has(board.name) ? copyName(board.name, names) : board.name;
        names.add(name);
        const { of: was, kind, state, cites, ...rest } = board;
        const isPicture = visual || kind === 'visual';
        // A variant or a state belongs to an artboard that came along, or to one of this design.
        const mine = design === editor.path && now.artboards.some((x) => x.id === was);
        const of = was && (ids.get(was) ?? (mine ? was : undefined));
        const cited = cites?.filter((c) => now.references.some((r) => r.id === c.reference));
        putArtboard(editor.doc, id, {
          source,
          board: {
            ...rest,
            ...(of ? { of, kind, state } : isPicture ? { kind: 'visual' } : {}),
            ...(cited?.length ? { cites: cited } : {}),
            id,
            name,
            x: Math.round(board.x + to.x - box.x),
            y: Math.round(board.y + to.y - box.y),
          },
        });
        for (const [name, value] of Object.entries(tweaks))
          editor.doc.getMap('tweaks').set(`${id}/${name}`, JSON.stringify(value));
        made.push(id);
      }
      addLinks(
        editor.doc,
        all.flatMap(({ board, flows = [] }) =>
          (Array.isArray(flows) ? flows : []).flatMap((flow): Omit<Flow, 'id'>[] => {
            const read = flowOf('', flow);
            const there = design === editor.path && now.artboards.some((x) => x.id === read?.to);
            const to = ids.get(read?.to ?? '') ?? (there ? read!.to : undefined);
            if (!read || !to) return [];
            const { id: _, ...rest } = read;
            return [{ ...rest, from: { ...read.from, artboard: ids.get(board.id)! }, to }];
          }),
        ),
      );
      // After the one that is open.
      const order = now.artboards.map((a) => a.id);
      const last = selection.artboards.at(-1);
      order.splice(last ? order.indexOf(last) + 1 : order.length, 0, ...made);
      orderArtboards(editor.doc, order);
    });
    editor.select({ artboards: made, keys: [] });
    // The first ones are seen whole, as on opening the design.
    if (now.artboards.length === 0) editor.fit();
    else editor.reveal();
    editor.set({ spoken: `${count(made.length, 'Artboard')} pasted.` });
  }
  private middle(box: Box): Point {
    const { view, window } = this.editor.getState();
    const { x, y } = toCanvas(view, { x: window.w / 2, y: window.h / 2 });
    return { x: x - box.w / 2, y: y - box.h / 2 };
  }
}
