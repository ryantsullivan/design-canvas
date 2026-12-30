// Files the person drops on the canvas, pastes or chooses. A picture on an artboard becomes part of
// it; anything else becomes a reference: a card on the canvas that the design is drawn from.
import { boxOf, type Reference } from './design';
import type { Editor, Selection } from './editor';
import { MOST_FILES, bring, chooseFiles, isPicture, problemsOf, type Asset } from './files';
import { around, contains, freePlace, meets, type Box, type Point } from './geometry';
import { freeStyleFor, pieceStyleFor, spotFor, styleFor, type Spot } from './insert';
import type { Piece } from './insertable';
import { idOf } from './protocol';
import { fileUrl, type Op, type StyleValues } from './studio';
import { DOCK, LABEL, toCanvas } from './view';

/** What dropping something at a place would do. */
export interface Aim {
  /** The artboard a picture would go into. None for a reference. */
  artboard: { id: string; name: string } | null;
  /** Where it shows, on the canvas: the line in the flow, and the artboard. */
  line: Box | null;
  box: Box | null;
}

/** The space between references that are added together. */
const GAP = 24;

/** Whether two boxes have about the same shape. */
const alike = (a: { w: number; h: number }, b: { w: number; h: number }) =>
  a.h > 0 && Math.abs((a.w / a.h) * (b.h / b.w) - 1) < 0.02;

export class Incoming {
  /** The component that is being dragged out of the Insert panel. */
  carries: Piece | null = null;

  constructor(private readonly editor: Editor) {}

  /** What dropping files at `p` on the canvas would do. */
  aim(p: Point, pictures: boolean, asReference: boolean): Aim {
    const nothing: Aim = { artboard: null, line: null, box: null };
    if (!pictures || asReference) return nothing;
    const { editor } = this;
    const { artboards } = editor.getState().design;
    const a = [...artboards].reverse().find((x) => contains(editor.shownBox(x), p));
    if (!a || !this.takes(a.id)) return nothing;
    const line = this.spot(a.id, { p: { x: p.x - a.x, y: p.y - a.y } })?.line ?? null;
    return {
      artboard: { id: a.id, name: a.name },
      line: line && { ...line, x: line.x + a.x, y: line.y + a.y },
      box: boxOf(a),
    };
  }

  /** Whether a picture can be put into an artboard as it shows now. */
  private takes(id: string): boolean {
    const { drawn, failed } = this.editor.getState();
    const errors = drawn[id]?.errors.length !== 0;
    return !errors && !failed[id] && !!this.spot(id, {});
  }

  private spot(id: string, where: Parameters<typeof spotFor>[3]): Spot | null {
    const { drawn, layouts, design } = this.editor.getState();
    const a = design.artboards.find((x) => x.id === id);
    if (!a) return null;
    const box = { x: 0, y: 0, w: a.width, h: a.height };
    return spotFor(drawn[id]?.elements ?? [], layouts[id]?.nodes ?? [], box, where);
  }

  /** Add files that were dropped at `p` on the canvas. */
  drop = (files: File[], p: Point, asReference: boolean) => {
    const { artboard } = this.aim(p, files.some(isPicture), asReference);
    return this.add(files, artboard?.id ?? null, p, true);
  };

  /** Add files that have no place yet: pictures onto an artboard, and the rest in the middle of the window. */
  paste = (files: File[]) => {
    return this.add(files, this.target(), this.middle, false);
  };

  private get middle(): Point {
    const { view, window } = this.editor.getState();
    return toCanvas(view, { x: window.w / 2, y: (window.h - DOCK) / 2 });
  }

  /**
   * The artboard that something without a place goes on: the one that is picked, or else the one nearest to
   * the middle of the window, which is picked then, so that what is made there is too. Null when none that
   * shows can take it.
   */
  private target(): string | null {
    const { editor, middle } = this;
    const { design, view, window } = editor.getState();
    const only = editor.open?.id;
    if (only) {
      if (!this.takes(only)) return null;
      if (!editor.current) editor.select({ artboards: [only], keys: [] });
      // Work goes on in the artboard as it is, and what is suggested shows again after it.
      editor.review.uncover(only);
      return only;
    }
    const { x, y } = toCanvas(view, { x: 0, y: 0 });
    const seen = { x, y, w: window.w / view.zoom, h: window.h / view.zoom };
    const away = (id: string) => {
      const b = editor.shownBox(design.artboards.find((a) => a.id === id)!);
      const past = (at: number, from: number, size: number) =>
        Math.max(from - at, 0, at - from - size);
      return Math.hypot(past(middle.x, b.x, b.w), past(middle.y, b.y, b.h));
    };
    // The one on top first, where they lie over each other.
    const all = [...design.artboards].reverse().filter((a) => meets(editor.shownBox(a), seen));
    const near = all.map((a) => a.id).sort((a, b) => away(a) - away(b));
    const id = near.find((id) => this.takes(id)) ?? null;
    if (!id) return null;
    editor.select({ artboards: [id], keys: [] });
    editor.review.uncover(id);
    return id;
  }

  /** Whether each of some references is a picture, so that it can become part of an artboard. */
  pictures = (ids: string[]): Reference[] | null => {
    const picked = this.editor.getState().design.references.filter((r) => ids.includes(r.id));
    return picked.length > 0 && picked.every((r) => r.kind === 'picture') ? picked : null;
  };

  /** Put pictures that lie on the canvas on an artboard: at `p` of the canvas, or after what is on it. */
  putReferences = async (ids: string[], p?: Point) => {
    const { editor } = this;
    const cards = this.pictures(ids);
    if (!cards || !editor.guard()) return;
    if (cards.length > MOST_FILES) {
      editor.set({ note: `Only ${MOST_FILES} pictures can be put on an artboard at once.` });
      return;
    }
    const id = p ? (this.aim(p, true, false).artboard?.id ?? null) : this.target();
    if (!id) {
      editor.set({ note: 'No artboard here can take a picture. Move one into view first.' });
      return;
    }
    const files = await Promise.all(
      cards.map(async (r) => {
        const response = await fetch(fileUrl(editor.path, r.file)).catch(() => null);
        if (!response?.ok) return null;
        const bytes = await response.blob();
        return new File([bytes], r.name, { type: bytes.type });
      }),
    );
    const got = files.filter((file) => file !== null);
    if (got.length < files.length) {
      editor.set({ note: 'The picture was not put on the artboard: its file could not be read.' });
      return;
    }
    editor.select({ artboards: [id], keys: [] });
    editor.review.uncover(id);
    // One step to undo, with the cards that it takes away.
    const tag = `pictures ${Date.now()}`;
    const { done, problem } = await this.show(got, id, p ?? this.middle, !!p, tag);
    if (problem) editor.set({ note: problem });
    if (!done) return;
    editor.usedUp(ids, tag);
    if (!p) editor.reveal();
  };

  /** An artboard with the row of its name over it. */
  private named(b: Box): Box {
    const row = LABEL / this.editor.getState().view.zoom;
    return { ...b, y: b.y - row, h: b.h + row };
  }

  /** Move cards on the canvas. Artboards lie over them, so none is left where it could not be seen. */
  moveReferences = (cards: Reference[], by: Point) => {
    const { editor } = this;
    const { artboards, notes, references } = editor.getState().design;
    const to = cards.map((r) => ({ ...boxOf(r), x: r.x + by.x, y: r.y + by.y }));
    const boxes = [...artboards.map(editor.shownBox), ...editor.addedBoxes()];
    const others = references.filter((r) => !cards.some((card) => card.id === r.id));
    const taken = [...boxes.map((b) => this.named(b)), ...[...notes, ...others].map(boxOf)];
    const hidden = to.some((b) =>
      boxes.some(
        (a) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h,
      ),
    );
    const all = around(to);
    if (!all) return;
    const place = hidden ? freePlace(all, taken, GAP) : all;
    editor.moveReferences(
      cards.map((r) => r.id),
      { x: by.x + place.x - all.x, y: by.y + place.y - all.y },
    );
  };

  /** Put a component of the kit on an artboard: at `p` of the canvas, or after what is picked. */
  /** `props` are settings in place of those it is offered with. */
  putPiece = async (piece: Piece, p?: Point, props?: Record<string, string>) => {
    const { editor } = this;
    if (!editor.guard()) return;
    const id = p ? (this.aim(p, true, false).artboard?.id ?? null) : this.target();
    if (!id) {
      const { artboards } = editor.getState().design;
      const note =
        artboards.length === 0
          ? 'A component goes on an artboard. Press A to draw one first.'
          : p
            ? 'Drop a component on an artboard.'
            : 'No artboard here can take a component. Select another one first.';
      editor.set({ note });
      return;
    }
    if (p) {
      editor.select({ artboards: [id], keys: [] });
      editor.review.uncover(id);
    }
    const place = (spot: Spot, box: Box, at: Point) => pieceStyleFor(spot, box, piece.width, at);
    const tag = `component ${Date.now()}`;
    let made: string[] = [];
    const make = (after?: string): Op[] | null => {
      const found = this.place(id, p, after);
      if (!found) return null;
      const { spot, box, middle } = found;
      const style = this.clear(id, spot, place(spot, box, middle));
      // As wide as what is in it, it needs all the width there is until it is measured.
      if (spot.from && piece.width === null) style.left = -Math.round(spot.from.x);
      const { parent, index } = spot;
      return [
        {
          op: 'insertComponent',
          parent,
          index,
          name: piece.name,
          ...(props ? { props } : {}),
          style,
        },
      ];
    };
    const done = await editor.putIn(id, 'a component', make, tag, (ids) => (made = ids));
    if (!done) return;
    const a = p && editor.getState().design.artboards.find((x) => x.id === id);
    await editor.makeRoom(id, made, tag, a && { x: p.x - a.x, y: p.y - a.y });
    const name = editor.getState().design.artboards.find((a) => a.id === id)?.name;
    editor.say(`${piece.label} added to ${name}.`);
    await editor.settled(id);
    if (editor.getState().selection.artboards[0] === id) editor.reveal();
  };

  /** Beside what was put at the very same place before, not right over it. */
  private clear(id: string, spot: Spot, style: StyleValues): StyleValues {
    const elements = this.editor.getState().drawn[id]?.elements ?? [];
    const said = (e: (typeof elements)[number], name: string) => {
      const v = e.style[name];
      return v && 'value' in v ? v.value : undefined;
    };
    const step = this.editor.step * 6;
    let { left, top } = style;
    const taken = () =>
      elements.some(
        (e) => e.parent === spot.parent && said(e, 'left') === left && said(e, 'top') === top,
      );
    while (typeof left === 'number' && typeof top === 'number' && taken())
      [left, top] = [left + step, top + step];
    return { ...style, ...(left === undefined ? {} : { left, top: top! }) };
  }

  /** Where something goes on an artboard: at `p` of the canvas, or after what is picked. */
  private place(id: string, p?: Point, after?: string) {
    const a = this.editor.getState().design.artboards.find((x) => x.id === id);
    if (!a) return null;
    const box = { x: 0, y: 0, w: a.width, h: a.height };
    const at = p && { x: p.x - a.x, y: p.y - a.y };
    const spot = this.spot(id, at ? { p: at } : { after, fills: true });
    return spot && { spot, box, middle: at ?? { x: box.w / 2, y: box.h / 2 } };
  }

  private async add(files: File[], artboard: string | null, p: Point, dropped: boolean) {
    const { editor } = this;
    if (files.length === 0 || !editor.guard()) return;
    // What is made is picked, if nothing else is by then.
    if (artboard && dropped) {
      editor.select({ artboards: [artboard], keys: [] });
      editor.review.uncover(artboard);
    }
    const inside = artboard ? files.filter(isPicture) : [];
    const beside = files.filter((f) => !inside.includes(f));
    const what = files.length === 1 ? files[0]!.name : `${files.length} files`;
    const adding = `Adding ${what}.`;
    editor.set({ note: adding, spoken: adding });
    const problems = [
      artboard && inside.length > 0 && (await this.show(inside, artboard, p, dropped)).problem,
      beside.length > 0 && (await this.refer(beside.slice(0, MOST_FILES), p)),
      beside.length > MOST_FILES && `Only ${MOST_FILES} files can be added at once.`,
    ].filter((problem) => typeof problem === 'string');
    // Unless something else was said meanwhile.
    if (problems.length > 0) editor.set({ note: problems.join(' ') });
    else if (editor.getState().note === adding) editor.set({ note: null });
  }

  /** Put pictures into an artboard. Gives whether it is done, and what went wrong if anything did. */
  private async show(files: File[], id: string, p: Point, dropped: boolean, tag?: string) {
    const { editor } = this;
    const all = await bring(files, (file) => editor.studio.addAsset(file));
    const pictures = all.flatMap((one) => ('got' in one ? [one.got] : []));
    let done = false;
    // Cards go on an artboard all together or not at all, so that none is there twice.
    if (pictures.length === files.length || (pictures.length > 0 && !tag)) {
      let flows = false;
      const make = (after?: string) => {
        const ops = this.placed(pictures, id, p, dropped, after);
        flows = !!ops && ops.every(({ style }) => style.left === undefined);
        return ops;
      };
      const step = tag ?? `picture ${Date.now()}`;
      let made: string[] = [];
      done = await editor.putIn(id, 'a picture', make, step, (ids) => (made = ids));
      if (done && !dropped && flows) {
        const shapes = pictures.map(({ width: w, height: h }) => (w && h ? h / w : null));
        await editor.makeRoom(id, made, step, undefined, shapes);
      }
      if (done) editor.set({ spoken: pictures.length > 1 ? 'Pictures added.' : 'Picture added.' });
    }
    return { done, problem: problemsOf(all) };
  }

  private placed(pictures: Asset[], id: string, p: Point, dropped: boolean, after?: string) {
    const found = this.place(id, dropped ? p : undefined, after);
    if (!found) return null;
    const { spot, box, middle } = found;
    const nodes = this.editor.getState().layouts[id]?.nodes ?? [];
    const taken = nodes.filter((n) => idOf(n.parent ?? '') === spot.parent).map((n) => n.box);
    const styleOf = (picture: Asset, i: number) => {
      if (spot.from && !dropped) {
        const { style, box: lies } = freeStyleFor(spot, box, picture, middle, taken);
        taken.push(lies);
        return style;
      }
      const by = i * this.editor.step * 4;
      return styleFor(spot, box, picture, { x: middle.x + by, y: middle.y + by });
    };
    return pictures.map((picture, i) => {
      const style = styleOf(picture, i);
      return {
        op: 'insertPicture' as const,
        parent: spot.parent,
        index: spot.index + i,
        src: picture.src,
        style,
      };
    });
  }

  /** The one picture that is picked, when its file can be another one. */
  picture() {
    const picked = this.editor.picked();
    const [only, ...more] = picked?.elements ?? [];
    if (!only || more.length > 0 || !/^(img|Image)$/.test(only.name)) return null;
    return { artboard: picked!.artboard, element: only, node: picked!.nodes[0] };
  }

  /** Let the person choose a file for the picture that is picked. */
  choosePicture = () => {
    const { editor } = this;
    if (!this.picture() || !editor.guard()) return;
    const held = editor.hold();
    chooseFiles(
      ([file]) => {
        if (file) void this.replace(file, held);
      },
      { type: 'image/*', one: true },
    );
  };

  /** Show another file in a picture. It keeps its place and its size, and the new one fills them. */
  private async replace(file: File, held: () => Selection) {
    const { editor } = this;
    if (!isPicture(file)) return editor.set({ note: `${file.name} is not a picture.` });
    const adding = `Adding ${file.name}.`;
    editor.set({ note: adding, spoken: adding });
    const [one] = await bring([file], (file) => editor.studio.addAsset(file));
    if (!one || 'problem' in one) return editor.set({ note: problemsOf(one ? [one] : []) || null });
    const { src, width, height } = one.got;
    const [artboard] = held().artboards;
    const done =
      !!artboard &&
      (await editor.edit(artboard, () => {
        const picked = editor.picked(held());
        const [e, node] = [picked?.elements[0], picked?.nodes[0]];
        if (!e) return null;
        const ops: Op[] = [{ op: 'replacePicture', id: e.id, src }];
        const same = node && width && height && alike(node.box, { w: width, h: height });
        const style: StyleValues = {};
        // One that has not come up yet has no size to keep.
        const seen = !!node && node.box.w > 0 && node.box.h > 0;
        // What only the old file made as large as it is, is kept so.
        const free = !e.props.className && !e.props.width && !e.props.height;
        if (seen && e.name === 'img' && free && !e.style.width) {
          style.width = Math.round(node.box.w);
          if (!e.style.maxWidth) style.maxWidth = '100%';
        }
        if (seen && !same) {
          if (!e.style.height && !e.style.aspectRatio) style.height = Math.round(node.box.h);
          if (e.name === 'img' && !e.style.objectFit) style.objectFit = 'cover';
        }
        if (Object.keys(style).length > 0) ops.push({ op: 'setStyle', id: e.id, style });
        return ops;
      }));
    if (done) editor.set({ spoken: 'Picture replaced.' });
    if (editor.getState().note === adding) editor.set({ note: null });
  }

  /** Put files on the canvas as references. Gives what went wrong, if anything did. */
  private async refer(files: File[], p: Point) {
    const { editor } = this;
    const picked = () => {
      const { selection, references } = editor.getState();
      return JSON.stringify([selection.artboards, selection.keys, references]);
    };
    const before = picked();
    const all = await bring(files, (file) => editor.studio.addReference(file));
    const got = all.flatMap((one) => ('got' in one ? [one.got] : []));
    const { artboards, notes, references } = editor.getState().design;
    // The same file twice is one card.
    const once = new Map<string, Reference>();
    for (const { reference: r, known } of got)
      if (!known && !references.some((x) => x.id === r.id)) once.set(r.id, r);
    const fresh = [...once.values()];
    const height = fresh.reduce((sum, r) => sum + r.height, GAP * (fresh.length - 1));
    const width = Math.max(0, ...fresh.map((r) => r.width));
    // Beside what is there: artboards cover the cards.
    const taken = [
      ...[...artboards.map(editor.shownBox), ...editor.addedBoxes()].map((b) => this.named(b)),
      ...[...notes, ...references].map(boxOf),
    ];
    const middle = { x: p.x - width / 2, y: p.y - height / 2, w: width, h: height };
    const place = freePlace(middle, taken, GAP);
    let { y } = place;
    const cards = fresh.map((r) => {
      const card = { ...r, x: Math.round(place.x + (width - r.width) / 2), y: Math.round(y) };
      y += r.height + GAP;
      return card;
    });
    if (cards.length > 0 && !editor.addReferences(cards))
      return 'The files were not added: the canvas lost its connection.';
    // Unless the person has gone on to something else meanwhile.
    if (got.length > 0 && picked() === before) {
      editor.selectReferences([...new Set(got.map((g) => g.reference.id))]);
      editor.reveal();
    }
    if (got.length > 0 && cards.length === 0) {
      const [one] = got;
      const name = got.length > 1 ? 'These files are' : `${one!.reference.name} is`;
      editor.set({ note: `${name} on the canvas already.` });
    } else if (cards.length > 0)
      editor.set({ spoken: cards.length > 1 ? 'References added.' : 'Reference added.' });
    return problemsOf(all);
  }
}
