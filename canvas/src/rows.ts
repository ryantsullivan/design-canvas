// What a loop draws once for each item of a list, and the rows and columns of a table: one more, one less. A
// table stays in line, since a column is put in or taken out in every row of it.
import type { Command } from './commands';
import type { Editor, Selection } from './editor';
import { holdKeys } from './heldKeys';
import { linesOf } from './line';
import { idOf, type LaidOut } from './protocol';
import { spaced } from './names';
import { sampleOf } from './states';
import type { CopyAt, Op, SourceElement } from './studio';

/** A cell, with the columns it takes. */
interface Cell {
  node: LaidOut;
  e: SourceElement;
  from: number;
  spans: number;
}
interface Row {
  node: LaidOut;
  e: SourceElement;
  cells: Cell[];
}
interface Table {
  artboard: string;
  rows: Row[];
  /** Where the picked cell or row is, and the column of the cell. */
  row: Row;
  cell: Cell | null;
}

type SetData = Extract<Op, { op: 'setData' }>;
/** A row that was made empty: what its artboard was, and the words that it began with. */
interface Emptied {
  artboard: string;
  elements: SourceElement[];
  rev: number;
  words: SetData[];
}

/** Whether something that an element showed is in none of its copies any more. */
const lacks = (was: SourceElement, now: SourceElement): boolean =>
  (was.data ?? []).some(({ values }, i) => {
    const left = (now.data?.[i]?.values ?? []).map((v) => JSON.stringify(v));
    return values.some((v) => {
      const at = left.indexOf(JSON.stringify(v));
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  });

const CELL = /^t[dh]$/;
const PART = /^t(head|body|foot)$/;

const spanOf = (e: SourceElement): number => {
  const span = e.props.colSpan;
  const n = span && 'value' in span ? Number(span.value) : 1;
  return n > 1 ? n : 1;
};

const isTall = ({ props: { rowSpan } }: SourceElement): boolean =>
  !!rowSpan && !('value' in rowSpan && Number(rowSpan.value ?? 1) === 1);

export class Rows {
  constructor(private readonly editor: Editor) {}

  /** The innermost thing under the last press, which tells the column when a row is picked, and the row
   * too when a right click was on a table that is picked as a whole. */
  private pointed: { artboard: string; key: string; rev: number; picked: string | null } | null =
    null;
  pointAt = (artboard?: string, key?: string, menu = false) => {
    const { editor } = this;
    const picked = menu ? String(editor.getState().selection.keys) : null;
    this.pointed = artboard && key ? { artboard, key, rev: editor.revOf(artboard), picked } : null;
  };
  /** The keyboard goes on from what is picked, so the row under an earlier right click is not meant any more. */
  pointsNoMore = () => {
    if (this.pointed?.picked != null) this.pointed = null;
  };
  private pointedIn(artboard: string): string | null {
    const at = this.pointed;
    return at?.artboard === artboard ? this.editor.now(artboard, at.key, at.rev) : null;
  }

  sample = (artboard: string) => {
    const sample = sampleOf(this.editor.getState(), artboard);
    return sample === undefined ? {} : { sample };
  };

  /** Which copy of an element a key is, when the list that it is drawn from is in the file. */
  copyAt(artboard: string, key: string): CopyAt | null {
    const { editor } = this;
    const e = editor.element(artboard, key);
    const { sample } = this.sample(artboard);
    const count = e?.items?.find((i) => i.sample === undefined || i.sample === sample)?.count;
    const { copy, copies } = editor.copyOf(artboard, key);
    // With one more or less than the list has, no one can say which is which.
    return e && count === copies ? { id: e.id, copy } : null;
  }

  /** The picked copies of an element that is drawn from a list, in order. */
  picked(artboard: string, e: SourceElement, { keys }: Selection): CopyAt[] {
    const mine = keys.filter((key) => idOf(key) === e.id);
    const all = mine.flatMap((key) => this.copyAt(artboard, key) ?? []);
    return all.length === mine.length ? all.sort((a, b) => a.copy - b.copy) : [];
  }

  copyItems = (artboard: string, of: CopyAt[]): Op => ({
    op: 'copyItems',
    of,
    ...this.sample(artboard),
  });
  removeItems = (artboard: string, of: CopyAt[]): Op => ({
    op: 'removeItems',
    of,
    ...this.sample(artboard),
  });

  /** Where copied items go: after the picked copy of the same element, or what is picked in it, or last. */
  after(artboard: string, id: string, { keys }: Selection): CopyAt | null {
    const { editor } = this;
    let key: string | null | undefined = keys.at(-1);
    while (key && idOf(key) !== id) key = editor.node(artboard, key)?.parent;
    // In a list that has nothing in it any more they are all there is.
    if (editor.element(artboard, id)?.items?.every((i) => i.count === 0)) return { id, copy: 0 };
    const last = editor.copyOf(artboard, id).copies - 1;
    return this.copyAt(artboard, key ?? (last > 0 ? `${id}~${last}` : id));
  }

  /** Whether all that is picked are cells of tables. */
  areCells(selection: Selection): boolean {
    const { keys, artboards } = selection;
    const tag = (key: string) => this.editor.node(artboards[0]!, key)?.tag ?? '';
    return keys.length > 0 && keys.every((key) => CELL.test(tag(key)));
  }

  private holds = (artboard: string, e: SourceElement) =>
    !!this.editor.getState().drawn[artboard]?.elements.some((x) => x.parent === e.id);

  /** What takes all out of the picked cells, so that the table keeps its columns. Null when code decides what is
   * in one. */
  emptied(artboard: string, selection: Selection): Op[] | null {
    const { editor } = this;
    const all = editor.getState().drawn[artboard]?.elements ?? [];
    const ops: Op[] = [];
    const done = new Set<string>();
    for (const key of selection.keys) {
      const e = editor.element(artboard, key);
      if (!e) continue;
      const { copy, copies } = editor.copyOf(artboard, key);
      const known = e.data?.some((d) => d.part !== undefined);
      for (const { part, each, values, sample } of e.data ?? []) {
        if (part === undefined) continue;
        const now = values[each ? copy : 0];
        // A number can be counted with elsewhere, and what all rows share is not only in this one.
        if (typeof now !== 'string' || (each ? values.length !== copies : copies > 1)) return null;
        if (now !== '') ops.push({ op: 'setData', id: e.id, part, copy, sample, value: '' });
      }
      if (done.has(e.id)) continue;
      done.add(e.id);
      if (!e.texts.some((t) => t.trim()) && !this.holds(artboard, e)) {
        // Words that are nowhere in the file.
        if (!known && editor.node(artboard, key)?.words) return null;
        continue;
      }
      // What stands in the code of a row that is drawn several times is in all of them.
      if (copies > 1) return null;
      const words = linesOf(e).length === 1 && (e.text || (e.lines?.length ?? 0) > 0);
      if (words) ops.push({ op: 'setWords', id: e.id, line: 0, skip: [0, 0], words: [] });
      else {
        for (const inside of all.filter((x) => x.parent === e.id)) {
          if (!inside.direct) return null;
          ops.push({ op: 'remove', id: inside.id });
        }
        e.texts.forEach((text, run) => {
          if (text.trim()) ops.unshift({ op: 'setText', id: e.id, text: '', run });
        });
      }
    }
    return ops;
  }

  /** The table that what is picked is in, with the row and the cell it is in. */
  table(selection: Selection = this.editor.getState().selection): Table | null {
    const { editor } = this;
    const [artboard, ...others] = selection.artboards;
    const [key, ...more] = selection.keys;
    const nodes = artboard && editor.getState().layouts[artboard]?.nodes;
    if (!artboard || !nodes || !key || others.length + more.length > 0) return null;
    const by = new Map(nodes.map((n) => [n.key, n]));
    const up = (n: LaidOut | undefined, is: (n: LaidOut) => boolean) => {
      while (n && !is(n)) n = n.parent === null ? undefined : by.get(n.parent);
      return n;
    };
    const pointed = this.pointedIn(artboard);
    const under = pointed === null ? undefined : by.get(pointed);
    const line =
      up(by.get(key), (n) => n.tag === 'tr') ??
      (this.pointed?.picked === key && up(under, (n) => n.key === key)
        ? up(under, (n) => n.tag === 'tr')
        : undefined);
    const around = (n: LaidOut) => up(n, ({ tag }) => tag !== 'tr' && !PART.test(tag));
    const table = line && around(line);
    if (!line || !table) return null;
    const rows = nodes
      .filter((n) => n.tag === 'tr' && around(n) === table)
      .flatMap((node): Row[] => {
        const e = editor.element(artboard, node.key);
        let from = 0;
        const cells = nodes
          .filter((n) => n.parent === node.key && CELL.test(n.tag))
          .flatMap((n): Cell[] => {
            const e = editor.element(artboard, n.key);
            if (!e) return [];
            const cell = { node: n, e, from, spans: spanOf(e) };
            from += cell.spans;
            return [cell];
          });
        return e ? [{ node, e, cells }] : [];
      });
    // Which column a cell is in is not known under one that goes on in the next row.
    if (rows.some((r) => r.cells.some((c) => isTall(c.e)))) return null;
    const row = rows.find((r) => r.node === line);
    const inRow = (n: LaidOut) => n === line || (CELL.test(n.tag) && n.parent === line.key);
    const inside = up(by.get(key), (n) => n.tag === 'tr') && key !== line.key;
    const at = up(inside ? by.get(key) : under, inRow);
    const cell = row?.cells.find((c) => c.node === at) ?? null;
    return row ? { artboard, rows, row, cell } : null;
  }

  /** How many columns it has. */
  private static columns = ({ rows }: Table) =>
    Math.max(...rows.map((r) => r.cells.reduce((n, c) => n + c.spans, 0)));

  /** What can be done with the row and the column of what is picked. */
  can(): { row: boolean; above: boolean; less: boolean; column: boolean; fewer: boolean } {
    const table = this.table();
    const column = !!table?.cell;
    return {
      row: !!table,
      above: !!table && !this.isHead(table),
      less: !!table && table.rows.length > 1,
      column,
      fewer: column && Rows.columns(table!) > table!.cell!.spans,
    };
  }
  private isHead = ({ artboard, row }: Table) =>
    this.editor.node(artboard, row.node.parent ?? '')?.tag === 'thead';

  /** All there is to type in within a cell, in order: its own words, or each in it that has some. */
  private wordsAt(artboard: string, cell: string): string[] {
    const { editor } = this;
    const nodes = editor.getState().layouts[artboard]?.nodes ?? [];
    const within = new Set([cell]);
    for (const n of nodes) if (n.parent !== null && within.has(n.parent)) within.add(n.key);
    const by = new Map(nodes.map((n) => [n.key, n]));
    const found = new Set<string>();
    /** Whether it is a piece of words that are typed as one. */
    const isPiece = (key: string): boolean => {
      const up = key === cell ? null : by.get(key)?.parent;
      return !!up && (found.has(up) || isPiece(up));
    };
    for (const key of within)
      if (editor.editsOf(artboard, key) === 'words' && !isPiece(key)) found.add(key);
    return [...found];
  }

  /** The next words in a table, or the ones before, from those that are typed in: in the same cell, or else in
   * the nearest that has some. */
  beside(artboard: string, key: string, by: 1 | -1): string | null {
    const table = this.table({ artboards: [artboard], keys: [key] });
    if (!table?.cell) return null;
    const cells = table.rows.flatMap((r) => r.cells.map((c) => c.node.key));
    const at = cells.indexOf(table.cell.node.key);
    const here = this.wordsAt(artboard, cells[at]!);
    const next = here.includes(key) && here[here.indexOf(key) + by];
    if (next) return next;
    const others = by > 0 ? cells.slice(at + 1) : cells.slice(0, at).reverse();
    for (const cell of others) {
      const words = this.wordsAt(artboard, cell).at(by > 0 ? 0 : -1);
      if (words) return words;
    }
    return null;
  }

  /** Open the first words of a new row, or of a new cell, with what was typed for them already. */
  private async open(artboard: string, key: string, end: ReturnType<typeof holdKeys>) {
    const { editor } = this;
    await editor.settled(artboard);
    const { typed, left } = end();
    const { selection, layouts } = editor.getState();
    // Whoever went on to something else no longer wants them.
    if (left || selection.keys.length !== 1 || selection.keys[0] !== key) return;
    const nodes = layouts[artboard]?.nodes ?? [];
    const cells = nodes.filter((n) => n.parent === key && CELL.test(n.tag)).map((n) => n.key);
    for (const cell of cells.length > 0 ? cells : [key]) {
      const [words] = this.wordsAt(artboard, cell);
      if (words) return void editor.retype(artboard, words, true, undefined, typed);
    }
  }

  /** Do something to the table, and pick `made`, which is known once it is done. */
  private async change(
    make: (table: Table) => { ops: Op[]; pick?: (made: string[]) => string | undefined } | null,
    spoken: string,
    tag?: string,
  ): Promise<{ artboard: string; key: string } | null> {
    const { editor } = this;
    const { artboards } = editor.getState().selection;
    const [artboard] = artboards;
    if (!artboard) return null;
    const held = editor.hold();
    let pick: ((made: string[]) => string | undefined) | undefined;
    let made: string[] = [];
    const done = await editor.edit(
      artboard,
      () => {
        const table = this.table(held());
        const does = table && make(table);
        if (!does) {
          const none = table && this.withoutRows(table);
          editor.fixed(none ?? 'Code decides what is in this table, so it has to change there.');
          return null;
        }
        pick = does.pick;
        return does.ops;
      },
      { made: (ids) => (made = ids), ...(tag && { tag }) },
    );
    if (!done) return null;
    const key = pick?.(made);
    const now = editor.getState().selection;
    if (key && JSON.stringify(now.keys) === JSON.stringify(held().keys))
      editor.select({ artboards, keys: [key] });
    editor.set({ spoken });
    return key ? { artboard, key } : null;
  }

  /** Why a table that is empty with the sample data it is drawn with gets no row. */
  private withoutRows({ artboard, row }: Table): string | null {
    const { sample } = this.sample(artboard);
    if (!sample) return null;
    let table = row.node;
    while (table.tag === 'tr' || PART.test(table.tag)) {
      const up = this.editor.node(artboard, table.parent ?? '');
      if (!up) return null;
      table = up;
    }
    const all = this.editor.getState().drawn[artboard]?.elements ?? [];
    const by = new Map(all.map((e) => [e.id, e]));
    const inTable = (e: SourceElement) => {
      let up = e.parent;
      while (up && up !== idOf(table.key)) up = by.get(up)?.parent;
      return !!up;
    };
    const empty = all.some(
      (e) => e.items?.some((i) => i.sample === sample && i.count === 0) && inTable(e),
    );
    if (!empty) return null;
    return `The sample data “${spaced(sample)}” has no rows. Choose other sample data to add one.`;
  }

  /** The words and numbers that one row of a list shows, as the edits that write them. */
  private wordsIn(artboard: string, row: Row, copy: number): SetData[] {
    const { editor } = this;
    const all = editor.getState().drawn[artboard]?.elements ?? [];
    const { copies } = editor.copyOf(artboard, row.node.key);
    const { sample } = this.sample(artboard);
    const within = new Set([row.e.id]);
    const ops: SetData[] = [];
    for (const e of all) {
      if (!e.parent || !within.has(e.parent)) continue;
      within.add(e.id);
      for (const { part, each, values, sample: of } of e.data ?? []) {
        if (part === undefined || !each || values.length !== copies) continue;
        const value = values[copy];
        if ((of === undefined || of === sample) && value && /^(string|number)$/.test(typeof value))
          ops.push({ op: 'setData', id: e.id, part, copy, sample: of, value });
      }
    }
    return ops;
  }

  /**
   * Write back what a new row should not have lost: words that stand once in the file and that others show
   * too, or all of them when the code cannot do without, as when it looks something up by them.
   */
  private async fill({ artboard, elements, words, rev }: Emptied, tag: string) {
    const { editor } = this;
    await editor.settled(artboard);
    const { drawn, failed } = editor.getState();
    const now = drawn[artboard]?.elements ?? [];
    /** The elements that show less than before. */
    const lost = new Set(
      now.length === elements.length
        ? elements.flatMap((e, i) => (lacks(e, now[i]!) ? [e.id] : []))
        : [],
    );
    const own = words.filter((op) => lost.has(op.id));
    const all = !!failed[artboard] || own.length < lost.size;
    const back = all ? words : own;
    if (back.length === 0) return;
    await editor.edit(
      artboard,
      () => back.flatMap((op) => ({ ...op, id: idOf(editor.now(artboard, op.id, rev) ?? op.id) })),
      { tag, typed: true },
    );
  }

  /** An empty row above or below the one that is picked, with its first cell open to type in. */
  insertRow = async (how: 'above' | 'below') => {
    const end = holdKeys(true);
    const tag = `row ${Date.now()}`;
    let was: Emptied | null = null;
    const added = await this.change(
      (table) => {
        const { artboard, rows } = table;
        let { row } = table;
        if (this.isHead(table)) {
          // Under the titles is over the first of the others.
          const first = rows.find((r) => r.node.parent !== row.node.parent);
          if (!first) return null;
          [row, how] = [first, 'above'];
        }
        const at = this.copyAt(artboard, row.node.key);
        const past = how === 'below' ? 1 : 0;
        if (at) {
          const to = at.copy + past;
          // The copy comes behind it, and the one of the two that is on that side is the empty one.
          const words = this.wordsIn(artboard, row, at.copy).map((op) => ({ ...op, copy: to }));
          const { elements } = this.editor.getState().drawn[artboard]!;
          was = { artboard, elements, words, rev: this.editor.revOf(artboard) };
          const empty = words.map((op) => ({
            ...op,
            value: typeof op.value === 'number' ? 0 : '',
          }));
          return {
            ops: [this.copyItems(artboard, [at]), ...empty],
            pick: () => (to > 0 ? `${at.id}~${to}` : at.id),
          };
        }
        if (!row.e.direct || !row.e.parent) return null;
        const pick = ([made]: string[]) => made;
        if (row.cells.some((c) => !c.e.direct))
          return { ops: [{ op: 'duplicate', id: row.e.id }], pick };
        const index = this.editor.siblings(artboard, row.e.id).findIndex((e) => e.id === row.e.id);
        return {
          ops: [{ op: 'insertLike', id: row.e.id, index: index + past, cells: true }],
          pick,
        };
      },
      'Row added.',
      tag,
    );
    if (added && was) await this.fill(was, tag);
    if (added) await this.open(added.artboard, added.key, end);
    else end();
  };

  removeRow = () =>
    this.change(({ artboard, row }) => {
      const at = this.copyAt(artboard, row.node.key);
      if (at) return { ops: [this.removeItems(artboard, [at])] };
      return row.e.direct ? { ops: [{ op: 'remove', id: row.e.id }] } : null;
    }, 'Row deleted.');

  /** A column beside the one that is picked: an empty one, or with `copy` the same once more. */
  insertColumn = async (how: 'left' | 'right', copy = false) => {
    const end = copy ? null : holdKeys(true);
    const added = await this.change((table) => {
      const { artboard, rows, cell } = table;
      if (!cell) return null;
      // In a table that goes from right to left, the next column is on the left. A copy is always the next one.
      const back = !copy && cell.node.leftward;
      const past = (how === 'right') !== !!back ? 1 : 0;
      const at = past ? cell.from + cell.spans - 1 : cell.from;
      const ops: Op[] = [];
      const listed: CopyAt[] = [];
      /** For each new element, the row that it is in. */
      const into: string[] = [];
      const done = new Set<string>();
      for (const row of rows) {
        // A row with fewer cells has nothing beside that column.
        const beside = row.cells.find((c) => c.from <= at && at < c.from + c.spans);
        if (!beside) continue;
        const { e, node, from, spans } = beside;
        const item = this.copyAt(artboard, node.key);
        if (item) {
          listed.push(item);
          continue;
        }
        if (done.has(e.id)) continue;
        done.add(e.id);
        // In the middle of a wide one, that gets wider.
        if (spans > 1 && (past ? at < from + spans - 1 : at > from)) {
          ops.push({ op: 'setProp', id: e.id, name: 'colSpan', value: spans + 1 });
          continue;
        }
        if (!e.direct || e.parent !== row.e.id) return null;
        const index = this.editor.siblings(artboard, e.id).findIndex((x) => x.id === e.id) + past;
        const alone = this.editor.copyOf(artboard, row.node.key).copies === 1;
        const ofItems = !!this.copyAt(artboard, row.node.key);
        if (!ofItems && !alone) return null;
        into.push(row.e.id);
        if (copy) {
          const own =
            ofItems && e.data?.some((d) => d.part === 0 && d.each) && !this.holds(artboard, e);
          ops.push({ op: own ? 'copyField' : 'duplicate', id: e.id });
          continue;
        }
        const title = node.tag === 'th' && row.cells.every((c) => c.node.tag === 'th');
        const text = title ? 'Column' : '';
        ops.push({ op: 'insertLike', id: e.id, index, text, field: ofItems });
      }
      if (listed.length > 0) ops.push(this.copyItems(artboard, listed));
      if (ops.length === 0) return null;
      const { copy: line } = this.editor.copyOf(artboard, table.row.node.key);
      return {
        ops,
        pick: (made) => {
          const id = made[into.indexOf(table.row.e.id)];
          return id && line > 0 ? `${id}~${line}` : id;
        },
      };
    }, 'Column added.');
    if (added && end) await this.open(added.artboard, added.key, end);
    else end?.();
  };

  removeColumn = () =>
    this.change((table) => {
      const { artboard, rows, cell } = table;
      if (!cell || Rows.columns(table) <= cell.spans) return null;
      const ops: Op[] = [];
      const listed: CopyAt[] = [];
      const done = new Set<string>();
      const last = cell.from + cell.spans;
      for (const { cells } of rows)
        for (const { e, node, from, spans } of cells) {
          const gone = Math.min(last, from + spans) - Math.max(cell.from, from);
          if (gone <= 0) continue;
          const item = this.copyAt(artboard, node.key);
          if (item) listed.push(item);
          else if (!done.has(e.id)) {
            done.add(e.id);
            const left = spans - gone;
            if (left > 0) {
              const value = left > 1 ? left : null;
              ops.push({ op: 'setProp', id: e.id, name: 'colSpan', value });
            } else if (e.direct) ops.push({ op: 'remove', id: e.id });
            else return null;
          }
        }
      if (listed.length > 0) ops.push(this.removeItems(artboard, listed));
      return { ops };
    }, 'Column deleted.');
}

/** What can be done with the rows and columns of a table. */
export function tableCommands(editor: Editor): Command[] {
  const { rows } = editor;
  const can = rows.can();
  const one = (id: string, title: string, enabled: boolean, run: () => void): Command => ({
    id: `table.${id}`,
    title,
    group: 'Edit',
    keys: '',
    keywords: ['table', 'cell', 'grid', title.startsWith('Insert') ? 'add' : 'remove'],
    enabled: editor.editable && enabled,
    run,
  });
  return [
    one('above', 'Insert row above', can.above, () => void rows.insertRow('above')),
    one('below', 'Insert row below', can.row, () => void rows.insertRow('below')),
    one('left', 'Insert column left', can.column, () => void rows.insertColumn('left')),
    one('right', 'Insert column right', can.column, () => void rows.insertColumn('right')),
    one('row', 'Delete row', can.less, () => void rows.removeRow()),
    one('column', 'Delete column', can.fewer, () => void rows.removeColumn()),
  ];
}
