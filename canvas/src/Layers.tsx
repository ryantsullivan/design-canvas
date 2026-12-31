import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { IconButton } from '@canvas/design';
import { By, by } from './Suggestions';
import { variantNumber, type Artboard, type Design } from './design';
import { byKeys } from './ContextMenu';
import type { Drop, Editor, State } from './editor';
import {
  ChartColumn,
  ChevronRight,
  Circle,
  CircleUser,
  Columns3,
  Component,
  Frame,
  Heading,
  Image,
  LayoutGrid,
  Link,
  List,
  MousePointerClick,
  PanelLeft,
  PanelTop,
  Plus,
  Rows3,
  Shapes,
  Slash,
  Square,
  Table,
  TextCursorInput,
  TriangleAlert,
  Type,
  Video,
} from './icons';
import {
  givenName,
  insideOf,
  outermostOf,
  kindOf,
  laidOutOf,
  wordsOf,
  type Kind,
  type Sort,
  componentName,
} from './names';
import { idOf } from './protocol';
import type { SourceElement } from './studio';
import { slack } from './view';

const ICONS: Record<Sort, typeof Square> = {
  box: Square,
  button: MousePointerClick,
  card: PanelTop,
  chart: ChartColumn,
  ellipse: Circle,
  field: TextCursorInput,
  grid: LayoutGrid,
  heading: Heading,
  icon: Shapes,
  line: Slash,
  link: Link,
  list: List,
  navigation: PanelLeft,
  part: Component,
  person: CircleUser,
  picture: Image,
  row: Columns3,
  stack: Rows3,
  table: Table,
  text: Type,
  video: Video,
};

interface Row {
  /** `artboard` for an artboard's own row, `artboard/id` for an element's. */
  key: string;
  artboard: Artboard;
  element: SourceElement | null;
  /** What the element is, and the words it is known by. */
  kind: Kind | null;
  words: string;
  depth: number;
  /** Whether it holds others, and whether they are shown. */
  holds: boolean;
  open: boolean;
  parent: string | null;
  /** Its place among the rows beside it, for screen readers. */
  at: number;
  of: number;
}

const rowKey = (artboard: string, id?: string) =>
  id === undefined ? artboard : `${artboard}/${id}`;

/** Every row on show, top to bottom, in the order of the code. */
function rowsOf({ artboards }: Design, drawn: State['drawn'], open: Set<string>): Row[] {
  const out: Row[] = [];
  artboards.forEach((artboard, i) => {
    const all = drawn[artboard.id]?.elements ?? [];
    const elements = laidOutOf(all);
    const inside = insideOf(elements);
    // With the parts of drawings, which tell a line from another drawing.
    const parts = insideOf(all);
    const outermost = outermostOf(all);
    const key = rowKey(artboard.id);
    const isOpen = open.has(key);
    out.push({
      key,
      artboard,
      element: null,
      kind: null,
      words: '',
      depth: 0,
      holds: elements.length > 0,
      open: isOpen,
      parent: null,
      at: i + 1,
      of: artboards.length,
    });
    const walk = (list: SourceElement[], depth: number, parent: string) =>
      list.forEach((element, n) => {
        const mine = rowKey(artboard.id, element.id);
        const kids = inside(element.id);
        // An artboard's elements start open; what is folded is remembered by its row.
        const shown = !open.has(`-${mine}`);
        out.push({
          key: mine,
          artboard,
          element,
          kind: kindOf(element, parts(element.id), element === outermost),
          words: wordsOf(element, inside),
          depth,
          holds: kids.length > 0,
          open: shown,
          parent,
          at: n + 1,
          of: list.length,
        });
        if (shown) walk(kids, depth + 1, mine);
      });
    // The insides of the parts that are written in it come after the artboard itself.
    const tops = inside(undefined);
    const sorted = [...tops.filter((e) => !e.component), ...tops.filter((e) => e.component)];
    if (isOpen) walk(sorted, 1, key);
  });
  return out;
}

/** The number of a variant, as people say it: "mix 2 and 4". */
export const VariantNumber = ({ n }: { n: number }) => (
  <>
    <span className="dc-sr-only">Variant </span>
    <span className="dz-variant">{n}</span>{' '}
  </>
);

/** Whether something can be put into a row's element. */
const takes = ({ element, holds }: Row) =>
  !!element && !element.repeated && (holds || (element.name === 'div' && !element.texts.length));

/** What is pressed as one thing. Nothing else that is pressed can be in it. */
const PRESSED =
  /^(a|button|input|select|textarea)$|(Button|Link|Toggle|Input|Textarea|Select|Checkbox|Switch|Slider|NavItem|GroupItem)$/;

/** Rows that are dragged, and the row they would go to. */
interface Dragged {
  rows: Row[];
  to: { row: Row; how: 'before' | 'after' | 'inside' | 'first' } | null;
}

/** The nested tree of every artboard: pick, find, fold, and see what is where. */
export function Layers({ editor, state }: { editor: Editor; state: State }) {
  const { selection, design, drawn, hovered, naming } = state;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const tree = useRef<HTMLUListElement>(null);
  const rows = useMemo(() => rowsOf(design, drawn, open), [design, drawn, open]);

  /** Type a name for an element where its name is. */
  const name = (row: Row) => {
    if (!editor.guard()) return;
    editor.set({ naming: { artboard: row.artboard.id, id: row.element?.id ?? '' } });
  };

  const picked = useMemo(
    () =>
      new Set(
        selection.keys.length > 0
          ? selection.keys.map((k) => rowKey(selection.artboards[0]!, idOf(k)))
          : selection.artboards.map((id) => rowKey(id)),
      ),
    [selection],
  );
  const lead = [...picked].at(-1);

  // Something picked on the canvas shows here: its artboard and everything around it unfold.
  useEffect(() => {
    const id = selection.artboards[0];
    if (!id || selection.keys.length === 0) return;
    setOpen((now) => {
      const next = new Set(now).add(rowKey(id));
      for (const key of selection.keys) {
        let e = editor.element(id, key);
        while (e?.parent) {
          next.delete(`-${rowKey(id, e.parent)}`);
          e = editor.element(id, e.parent);
        }
      }
      return next.size === now.size && [...next].every((k) => now.has(k)) ? now : next;
    });
  }, [selection, editor]);
  useEffect(() => {
    if (lead)
      tree.current
        ?.querySelector(`[data-row="${CSS.escape(lead)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
  }, [lead, rows]);

  const fold = (row: Row, to: boolean) =>
    setOpen((now) => {
      const next = new Set(now);
      const mark = row.element ? `-${row.key}` : row.key;
      // An artboard's mark says it is open; an element's says it is folded.
      if (row.element ? !to : to) next.add(mark);
      else next.delete(mark);
      return next;
    });

  const pick = (row: Row, add: boolean) => {
    // A press on the canvas no longer says which column is meant.
    editor.rows.pointAt();
    const { id } = row.artboard;
    if (!row.element) {
      const all = add && selection.keys.length === 0 ? selection.artboards : [];
      const again = all.includes(id);
      editor.select({ artboards: again ? all.filter((x) => x !== id) : [...all, id], keys: [] });
    } else {
      const own = row.element.id;
      const all = add && selection.artboards[0] === id ? selection.keys : [];
      const again = all.some((k) => idOf(k) === own);
      // One that a loop draws several times is meant where the person is.
      const next = editor.nearestCopy(id, own);
      const keys = again ? all.filter((k) => idOf(k) !== own) : [...all, next];
      editor.select({ artboards: [id], keys });
    }
    editor.reveal();
  };

  const focusRow = (key: string) =>
    tree.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`)?.focus();

  // Another place in the order, by dragging or with Alt and the arrows.

  const press = useRef<{ row: Row; x: number; y: number; rev: number } | null>(null);
  const [dragged, drawDragged] = useState<Dragged | null>(null);
  /** The pointer can move and let go before the tree is drawn again, so its handlers read this. */
  const live = useRef<Dragged | null>(null);
  const setDragged = (next: Dragged | null) => {
    live.current = next;
    drawDragged(next);
  };
  /** A drag ends in a click, which picks nothing. */
  const slid = useRef(false);

  /** Whether a row is one of others, or in one of them. */
  const isIn = (row: Row | undefined, others: Row[]): boolean =>
    !!row &&
    (others.includes(row) ||
      isIn(
        rows.find((r) => r.key === row.parent),
        others,
      ));

  /** The outermost thing around an element, or the element itself, that cannot hold the rows, since it is
   * pressed and so is something in them. */
  const shutTo = (artboard: string, id: string | undefined, moving: Row[]) => {
    const elements = drawn[artboard]?.elements ?? [];
    const around = (from: string | undefined) => {
      const all = [];
      for (let e = elements.find((x) => x.id === from); e;) {
        all.push(e);
        const { parent } = e;
        e = elements.find((x) => x.id === parent);
      }
      return all;
    };
    const ids = moving.map((r) => r.element?.id);
    const isMoved = elements.some(
      (e) => PRESSED.test(e.name) && around(e.id).some((x) => ids.includes(x.id)),
    );
    return isMoved ? around(id).findLast((e) => PRESSED.test(e.name)) : undefined;
  };

  /** Where the rows that are dragged would go when they are let go at a height of the page. */
  const dropAt = (y: number, moving: Row[]): Dragged['to'] => {
    const all = [...(tree.current?.querySelectorAll('[data-row]') ?? [])];
    const boxes = all.map((el) => el.getBoundingClientRect());
    const found = boxes.findIndex((b) => y < b.bottom);
    const at = found < 0 ? boxes.length - 1 : found;
    const [row, box] = [rows[at], boxes[at]];
    if (!row || !box) return null;
    const part = Math.min(1, Math.max(0, (y - box.top) / box.height));
    if (!moving[0]!.element) {
      // An artboard goes between artboards, whatever is unfolded in them.
      if (moving.some((r) => r.artboard.id === row.artboard.id)) return null;
      if (!row.element && part < 0.5) return { row, how: 'before' };
      const last = rows.findLast((r) => r.artboard.id === row.artboard.id)!;
      return { row: last, how: 'after' };
    }
    if (row.artboard.id !== moving[0]!.artboard.id || !row.element || isIn(row, moving))
      return null;
    const shut = shutTo(row.artboard.id, row.element.id, moving);
    if (shut) {
      const whole = rows.find((r) => r.key === rowKey(row.artboard.id, shut.id));
      if (!shut.parent || !whole) return null;
      return { row: whole, how: whole === row && part < 0.5 ? 'before' : 'after' };
    }
    const beside = !!row.element.parent;
    if (takes(row) && (!beside || (part > 0.25 && part < 0.75))) return { row, how: 'inside' };
    if (!beside) return null;
    if (part < 0.5) return { row, how: 'before' };
    // Just under a row that shows what it holds is its first place inside.
    return { row, how: row.open && row.holds ? 'first' : 'after' };
  };

  const giveUp = () => {
    press.current = null;
    setDragged(null);
  };
  const drag = (e: PointerEvent) => {
    const from = press.current;
    if (!from) return;
    // It was let go of where no row could hear it.
    if (!(e.buttons & 1)) return giveUp();
    if (!live.current) {
      if (
        e.pointerType === 'touch' ||
        Math.hypot(e.clientX - from.x, e.clientY - from.y) < slack(e)
      )
        return;
      if (!editor.guard()) return void (press.current = null);
      const { row } = from;
      const others = rows.filter(
        (r) => picked.has(r.key) && !r.element === !row.element && r.artboard === row.artboard,
      );
      const all = !picked.has(row.key)
        ? [row]
        : row.element
          ? others
          : rows.filter((r) => picked.has(r.key));
      const moving = all.filter((r) => !all.some((o) => o !== r && isIn(r, [o])));
      if (moving.some((r) => r.element && !r.element.direct)) {
        press.current = null;
        slid.current = true;
        editor.set({
          note: row.element?.parent
            ? 'Code decides where this element goes, so it cannot be dragged.'
            : 'This element holds the whole artboard, so it stays where it is.',
        });
        return;
      }
      slid.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      editor.set({ hovered: null });
      setDragged({ rows: moving, to: null });
    }
    // On past the edge of what is in view.
    const list = tree.current!.closest('nav')!;
    const view = list.getBoundingClientRect();
    if (e.clientY < view.top + 40) list.scrollBy(0, -8);
    else if (e.clientY > view.bottom - 24) list.scrollBy(0, 8);
    const { rows: moving } = live.current!;
    setDragged({ rows: moving, to: dropAt(e.clientY, moving) });
  };
  const letGo = () => {
    const [from, now] = [press.current, live.current];
    press.current = null;
    setDragged(null);
    if (!from || !now?.to) return;
    const { row: to, how } = now.to;
    if (!now.rows[0]!.element || !to.element) {
      const ids = now.rows.map((r) => r.artboard.id);
      const still = design.artboards.map((a) => a.id).filter((id) => !ids.includes(id));
      editor.orderArtboards(ids, still.indexOf(to.artboard.id) + (how === 'after' ? 1 : 0));
      return;
    }
    const key = to.element.id;
    const drop: Drop = how === 'first' ? { key, how: 'inside', first: true } : { key, how };
    void editor.put(
      to.artboard.id,
      now.rows.map((r) => r.element!.id),
      drop,
      from.rev,
    );
  };
  // Escape gives a drag up, wherever the keyboard is.
  const dragging = !!dragged;
  useEffect(() => {
    if (!dragging) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      press.current = null;
      setDragged(null);
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [dragging]);

  /** Alt and an arrow: up and down among the ones beside it, right into the one above, left out. */
  const shift = async (row: Row, way: string) => {
    if (!editor.guard()) return;
    const beside = rows.filter((r) => r.parent === row.parent);
    const i = beside.indexOf(row);
    const [above, below] = [beside[i - 1], beside[i + 1]];
    const said = (n: number) => editor.say(`Moved to place ${n} of ${beside.length}.`);
    if (!row.element) {
      const to = way === 'ArrowUp' ? i - 1 : way === 'ArrowDown' ? i + 1 : -1;
      if (!beside[to]) return editor.say('It is as far as it goes.');
      editor.orderArtboards([row.artboard.id], to);
      return said(to + 1);
    }
    if (!row.element.direct)
      return editor.set({ note: 'Code decides where this element goes, so it stays there.' });
    const around = rows.find((r) => r.key === row.parent);
    const to: Drop | null =
      way === 'ArrowUp' && above
        ? { key: above.element!.id, how: 'before' }
        : way === 'ArrowDown' && below
          ? { key: below.element!.id, how: 'after' }
          : way === 'ArrowRight' &&
              above &&
              takes(above) &&
              !shutTo(row.artboard.id, above.element!.id, [row])
            ? { key: above.element!.id, how: 'inside' }
            : way === 'ArrowLeft' && around?.element?.parent
              ? { key: around.element.id, how: 'after' }
              : null;
    if (!to) return editor.say('It is as far as it goes.');
    const { id } = row.artboard;
    const rev = editor.revOf(id);
    if (!(await editor.put(id, [row.element.id], to, rev))) return;
    if (way === 'ArrowUp') said(i);
    else if (way === 'ArrowDown') said(i + 2);
    else editor.say(way === 'ArrowRight' ? `Moved into ${above!.kind!.name}.` : 'Moved out.');
    // The keyboard goes with it.
    const now = editor.now(id, row.element.id, rev);
    if (!now) return;
    if (to.how === 'inside')
      fold({ ...above!, key: rowKey(id, editor.element(id, now)?.parent) }, true);
    requestAnimationFrame(() => focusRow(rowKey(id, now)));
  };

  const keys = (e: KeyboardEvent, row: Row) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key.startsWith('Arrow')) {
      e.preventDefault();
      e.stopPropagation();
      void shift(row, e.key);
      return;
    }
    if (e.key === 'F2' && !e.shiftKey && !editor.copy) {
      e.preventDefault();
      e.stopPropagation();
      name(row);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const i = rows.indexOf(row);
    let to: Row | undefined;
    if (e.key === 'ArrowDown') to = rows[i + 1];
    else if (e.key === 'ArrowUp') to = rows[i - 1];
    else if (e.key === 'Home') to = rows[0];
    else if (e.key === 'End') to = rows.at(-1);
    else if (e.key === 'ArrowRight') {
      if (row.holds && !row.open) fold(row, true);
      else if (row.holds) to = rows[i + 1];
    } else if (e.key === 'ArrowLeft') {
      if (row.holds && row.open) fold(row, false);
      else to = rows.find((r) => r.key === row.parent);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (
        e.key === 'Enter' &&
        picked.has(row.key) &&
        row.element &&
        editor.editsOf(row.artboard.id, row.element.id)
      )
        editor.retype(row.artboard.id, editor.nearestCopy(row.artboard.id, row.element.id));
      else pick(row, e.shiftKey);
    } else if (e.key === 'Escape') editor.focusCanvas();
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (to) focusRow(to.key);
  };

  const openMenu = (e: MouseEvent, row: Row) => {
    if (editor.copy || state.playing) return;
    e.preventDefault();
    if (!picked.has(row.key)) pick(row, false);
    focusRow(row.key);
    const r = e.currentTarget.getBoundingClientRect();
    const [x, y] = byKeys(e) ? [r.left + 24, r.bottom] : [e.clientX, e.clientY];
    editor.set({ menu: { x, y, to: { x: 0, y: 0 }, aside: true, on: 'selection' } });
  };

  const [last, setLast] = useState<string | null>(null);
  const entry = rows.find((r) => r.key === last) ?? rows.find((r) => r.key === lead) ?? rows[0];

  return (
    <nav className="dz-layers" aria-label="Layers" data-region tabIndex={-1}>
      <div className="dz-layers-head">
        <h2>Layers</h2>
        {!editor.copy && (
          <IconButton
            label="Add an artboard"
            size="sm"
            disabled={!editor.editable}
            onClick={() => editor.drawing.addNext()}
          >
            <Plus size={16} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {rows.length === 0 && state.synced && <p className="dz-quiet">No artboards yet.</p>}
      <ul
        role="tree"
        aria-label="Layers"
        aria-multiselectable="true"
        ref={tree}
        data-dragging={dragged ? (dragged.rows[0]!.element ? 'elements' : 'artboards') : undefined}
      >
        {rows.map((row) => {
          const { element: e, kind, words, artboard } = row;
          const Icon = kind ? ICONS[kind.sort] : Frame;
          const named = naming?.artboard === artboard.id && naming.id === (e?.id ?? '');
          const own = e ? givenName(e) : artboard.name;
          const broken = !e && editor.errorsOf(artboard.id).length > 0;
          const suggestion = !e && editor.review.on(artboard.id);
          return (
            <li
              key={row.key}
              role="treeitem"
              data-row={row.key}
              data-hovered={
                (e && hovered?.artboard === artboard.id && idOf(hovered.key) === e.id) || undefined
              }
              aria-level={row.depth + 1}
              aria-posinset={row.at}
              aria-setsize={row.of}
              aria-selected={picked.has(row.key)}
              aria-expanded={row.holds ? row.open : undefined}
              data-moving={(dragged && isIn(row, dragged.rows)) || undefined}
              data-drop={dragged?.to?.row === row ? dragged.to.how : undefined}
              tabIndex={row === entry ? 0 : -1}
              style={{ '--dz-in': `${4 + row.depth * 12}px` } as CSSProperties}
              onFocus={() => setLast(row.key)}
              onBlur={() => setLast(null)}
              onKeyDown={(ev) => keys(ev, row)}
              onPointerDown={(ev) => {
                slid.current = false;
                if (ev.button !== 0 || editor.copy) return;
                const rev = editor.revOf(artboard.id);
                press.current = { row, x: ev.clientX, y: ev.clientY, rev };
              }}
              onPointerMove={drag}
              onPointerUp={letGo}
              onPointerCancel={giveUp}
              onLostPointerCapture={giveUp}
              onClick={(ev) => {
                if (slid.current) return;
                pick(row, ev.shiftKey || ev.ctrlKey || ev.metaKey);
              }}
              onContextMenu={(ev) => openMenu(ev, row)}
              onDoubleClick={(ev) => {
                const onName = (ev.target as Element).closest('.dz-layer-name');
                if (!e && (editor.copy || !onName)) editor.fitSelection();
                else if (!e) name(row);
                else if (editor.editsOf(artboard.id, e.id))
                  editor.retype(artboard.id, editor.nearestCopy(artboard.id, e.id));
                else if (!editor.copy) name(row);
              }}
              onPointerEnter={() => {
                const key = e?.id;
                if (key && !live.current) editor.set({ hovered: { artboard: artboard.id, key } });
              }}
              onPointerLeave={() => editor.set({ hovered: null })}
            >
              <span
                className="dz-fold"
                data-open={row.open || undefined}
                aria-hidden="true"
                onClick={(ev) => {
                  if (!row.holds) return;
                  ev.stopPropagation();
                  fold(row, !row.open);
                }}
              >
                {row.holds && <ChevronRight size={12} />}
              </span>
              <Icon size={14} aria-hidden="true" />
              {!e && variantNumber(design, artboard) && (
                <VariantNumber n={variantNumber(design, artboard)!} />
              )}
              <span className="dz-layer-said">
                {' '}
                {named ? (
                  <input
                    className="dz-rename"
                    dir="auto"
                    aria-label={e ? 'Layer name' : 'Artboard name'}
                    defaultValue={naming.typed ?? own}
                    placeholder={words || (kind?.name ?? artboard.name)}
                    autoFocus
                    onFocus={(ev) => naming.typed === undefined && ev.currentTarget.select()}
                    onChange={(ev) =>
                      editor.set({ naming: { ...naming, typed: ev.currentTarget.value } })
                    }
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => ev.stopPropagation()}
                    onDoubleClick={(ev) => ev.stopPropagation()}
                    onContextMenu={(ev) => ev.stopPropagation()}
                    onBlur={(ev) => {
                      const typed = ev.currentTarget.value.trim();
                      if (naming.typed === undefined || typed === own || (!e && !typed))
                        editor.set({ naming: null });
                      else if (!e) editor.nameArtboard(artboard.id, typed);
                      else editor.nameLayer(artboard.id, e.id, typed);
                    }}
                    onKeyDown={(ev) => {
                      ev.stopPropagation();
                      if (ev.nativeEvent.isComposing) return;
                      if (ev.key === 'Escape') ev.currentTarget.value = own;
                      if (ev.key === 'Escape' || ev.key === 'Enter') {
                        ev.preventDefault();
                        focusRow(row.key);
                      }
                    }}
                  />
                ) : (
                  <span className="dz-layer-name" dir="auto">
                    {words || (kind?.name ?? artboard.name)}
                  </span>
                )}
                {/* Its icon says it for text. */}
                {words && !named && words !== kind!.name && (
                  <span className={kind!.sort === 'text' ? 'dc-sr-only' : 'dz-layer-kind'}>
                    {kind!.name}
                  </span>
                )}
                {e?.component && !e.parent && (
                  <span className="dz-layer-kind">
                    in every {componentName(e.component).toLowerCase()}
                  </span>
                )}
                {e?.repeated && !editor.element(artboard.id, e.parent ?? '')?.repeated && (
                  <span className="dz-layer-kind">repeats</span>
                )}
              </span>
              {suggestion && (
                <>
                  <By author={by(suggestion)} className="dz-suggested" />
                  <span className="dc-sr-only">has a suggestion</span>
                </>
              )}
              {broken && (
                <>
                  <TriangleAlert size={12} aria-hidden="true" className="dz-warn" />
                  <span className="dc-sr-only">cannot be drawn</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
