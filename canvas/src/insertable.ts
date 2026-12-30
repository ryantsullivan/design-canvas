// The components of a kit that can be put on an artboard by hand: what they are called, which go
// together, and the artboards that their pictures are taken of.
import { componentName } from './names.ts';
import { alsoCalled } from './pieceWords.ts';
import type { KitInfo } from './studio.ts';

export interface Piece {
  /** Its name in the code, such as `AlertDialog`. */
  name: string;
  /** What people call it: `Alert dialog`. */
  label: string;
  group: string;
  /** What it is for, for people. */
  description: string;
  /** How wide it is by itself, in pixels, or `full` for all the room there is. */
  width: number | 'full' | null;
  /** The code of one, which stands for itself. */
  code: string;
  /** Shows over the page, so its picture is taken by itself. */
  over: boolean;
  /** The setting that says which icon it draws, when that is all it needs. */
  icon?: string;
}

/** As in `crates/design-canvas/src/pieces.rs`, which has the same rules. */
export function piecesOf(kit: KitInfo | null): Piece[] {
  return Object.entries(kit?.components ?? {}).flatMap(([name, c]) => {
    const alone =
      !c.partOf && c.element !== false && !Object.values(c.props ?? {}).some((p) => p.required);
    if (c.insert === false || (!c.insert && !alone)) return [];
    const needs = Object.entries(c.props ?? {}).filter(([, p]) => p.required);
    const [only] = needs;
    return {
      name,
      label: componentName(name),
      group: c.group ?? 'Components',
      description: (c.insert && c.insert.says) || c.description || '',
      width: (c.insert && c.insert.width) || null,
      code: (c.insert && c.insert.code) || `<${name} />`,
      over: !!(c.insert && c.insert.over),
      ...(needs.length === 1 && only![1].type === 'icon' ? { icon: only![0] } : {}),
    };
  });
}

/** 0 for a piece that is called what `words` say, 1 for one with those words among its names, or else 2. */
export function callsFor({ name: code, label }: Piece, words: string): 0 | 1 | 2 {
  const wanted = words.toLowerCase().trim();
  const name = label.toLowerCase();
  if (!wanted) return 2;
  if (name.startsWith(wanted)) return 0;
  // "Charts" are called that when they are each a chart.
  const one = wanted.length > 3 ? wanted.replace(/s$/, '') : wanted;
  return ` ${name} ${alsoCalled(code)}`.includes(` ${one}`) ? 1 : 2;
}

/** What people look for first comes first. A kit's own groups follow in their order. */
const FIRST = ['Actions', 'Text', 'Forms', 'Content', 'Layout', 'Navigation', 'Over the page'];

/** The pieces by group, with only those that `words` are about. */
export function grouped(pieces: Piece[], words = ''): { name: string; pieces: Piece[] }[] {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  // "Buttons" finds what is called a button.
  const says = (p: Piece, word: string) =>
    [p.label, p.name, p.group, p.description, alsoCalled(p.name)].some((text) =>
      text.toLowerCase().includes(word.length > 3 ? word.replace(/s$/, '') : word),
    );
  const called = (p: Piece) => callsFor(p, words);
  const all = pieces.filter((p) => wanted.every((word) => says(p, word)));
  const place = (group: string) => (FIRST.indexOf(group) + 1 || FIRST.length + 1) - 1;
  const groups = [...new Set(all.map((p) => p.group))].sort((a, b) => place(a) - place(b));
  const out = groups.map((name) => ({
    name,
    pieces: all.filter((p) => p.group === name).sort((a, b) => called(a) - called(b)),
  }));
  // What goes by the words comes before what only speaks of them.
  const best = (g: { pieces: Piece[] }) => Math.min(...g.pieces.map(called));
  return wanted.length > 0 ? out.sort((a, b) => best(a) - best(b)) : out;
}

/** The room each has in a sheet, in the proportions of its tile. */
export const CELL = { width: 320, height: 200 };
export const COLUMNS = 6;
/** The space around one in its cell. */
const ROOM = 20;
/** A small one is drawn larger, so that it can be told what it is, but still smaller than a large one. */
const LARGEST = 1.6;
/** The size of the page that one which shows over it is drawn on. */
export const PAGE = { width: 512, height: 320 };

/** The components in the code of some pieces. */
const partsOf = (pieces: Piece[]) =>
  [
    ...new Set(pieces.flatMap((p) => [...p.code.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]!))),
  ].sort();

/** An artboard with every one of some pieces in rows. One that cannot be drawn leaves its place empty. */
export function sheetOf(pieces: Piece[]): string {
  const cells = pieces.map((p) => {
    const width = p.width === 'full' ? 640 : p.width;
    return `      <Cell_ ${width ? `width={${width}} ` : ''}><Try_>${p.code}</Try_></Cell_>`;
  });
  // The names around them are ones that no component has.
  return `import { Component as Parent_, useLayoutEffect as useLaidOut_, useRef as useRef_ } from 'react';
import { ${partsOf(pieces).join(', ')} } from '@kit';

class Try_ extends Parent_ {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Cell_({ width, children }) {
  const own = useRef_(null);
  useLaidOut_(() => {
    const { offsetWidth: w, offsetHeight: h } = own.current;
    const by = Math.min(${LARGEST}, ${CELL.width - 2 * ROOM} / Math.max(w, 1), ${CELL.height - 2 * ROOM} / Math.max(h, 1));
    own.current.style.transform = 'scale(' + by + ')';
  }, []);
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: ${CELL.width}, height: ${CELL.height}, overflow: 'hidden' }}>
      <div ref={own} style={{ flex: 'none', width }}>{children}</div>
    </div>
  );
}

export default function Sheet_() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', background: 'var(--color-surface)' }}>
${cells.join('\n')}
    </div>
  );
}
`;
}

/** An artboard with one piece that shows over the page. */
export const aloneOf = (
  piece: Piece,
): string => `import { ${partsOf([piece]).join(', ')} } from '@kit';

export default function Alone_() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', height: '100%', boxSizing: 'border-box', paddingTop: 110, background: 'var(--color-surface)' }}>
${piece.code}
    </div>
  );
}
`;
