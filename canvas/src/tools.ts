// The tools a person draws with, as data: the dock shows them, and the command keys pick them.
import {
  ArrowUpRight,
  Circle,
  Frame,
  Hand,
  MessageSquare,
  MousePointer2,
  Pencil,
  Shapes,
  Slash,
  Smile,
  Square,
  StickyNote,
  Type,
} from './icons';

export interface Tool<Id extends string = string> {
  id: Id;
  label: string;
  /** The key that picks it. */
  keys: string;
  Icon: typeof Type;
  /** What a cursor over the canvas looks like while it is on. */
  cursor?: string;
  /** Other words that people look for it with. */
  keywords?: string[];
  /** Starts a new group in the dock. */
  apart?: boolean;
}

export type BoardTool =
  'select' | 'hand' | 'note' | 'shape' | 'arrow' | 'text' | 'section' | 'stroke' | 'sticker';

export const BOARD_TOOLS: Tool<BoardTool>[] = [
  { id: 'select', label: 'Select', keys: 'V', Icon: MousePointer2 },
  { id: 'hand', label: 'Move the canvas', keys: 'H', Icon: Hand, cursor: 'grab' },
  { id: 'note', label: 'Sticky note', keys: 'N', Icon: StickyNote, cursor: 'copy', apart: true },
  { id: 'shape', label: 'Shape', keys: 'S', Icon: Shapes, cursor: 'crosshair' },
  { id: 'arrow', label: 'Arrow', keys: 'A', Icon: ArrowUpRight, cursor: 'crosshair' },
  { id: 'text', label: 'Text', keys: 'T', Icon: Type, cursor: 'text' },
  { id: 'section', label: 'Section', keys: 'F', Icon: Frame, cursor: 'crosshair' },
  { id: 'stroke', label: 'Pen', keys: 'P', Icon: Pencil, cursor: 'crosshair' },
  { id: 'sticker', label: 'Sticker', keys: 'E', Icon: Smile, cursor: 'copy' },
];

const COMMENT = { id: 'comment', label: 'Comment', keys: 'C', Icon: MessageSquare } as const;

/** With the one that is not for drawing. */
export const BOARD_DOCK: Tool<BoardTool | 'comment'>[] = [...BOARD_TOOLS, COMMENT];

export type DesignTool =
  | 'select'
  | 'hand'
  | 'text'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'pen'
  | 'note'
  | 'artboard'
  | 'comment';

export const DESIGN_TOOLS: Tool<DesignTool>[] = [
  {
    id: 'select',
    label: 'Select',
    keys: 'V',
    Icon: MousePointer2,
    keywords: ['pointer', 'cursor'],
  },
  {
    id: 'hand',
    label: 'Move the canvas',
    keys: 'H',
    Icon: Hand,
    cursor: 'grab',
    keywords: ['pan', 'scroll'],
  },
  {
    id: 'text',
    label: 'Text',
    keys: 'T',
    Icon: Type,
    cursor: 'text',
    apart: true,
    keywords: ['words', 'heading', 'paragraph', 'label', 'new'],
  },
  {
    id: 'rectangle',
    label: 'Rectangle',
    keys: 'R',
    Icon: Square,
    cursor: 'crosshair',
    keywords: ['box', 'square', 'shape', 'new'],
  },
  {
    id: 'ellipse',
    label: 'Ellipse',
    keys: 'O',
    Icon: Circle,
    cursor: 'crosshair',
    keywords: ['circle', 'oval', 'shape', 'new'],
  },
  {
    id: 'line',
    label: 'Line',
    keys: 'L',
    Icon: Slash,
    cursor: 'crosshair',
    keywords: ['divider', 'rule', 'stroke', 'new'],
  },
  {
    id: 'pen',
    label: 'Pen',
    keys: 'P',
    Icon: Pencil,
    cursor: 'crosshair',
    keywords: ['pencil', 'freehand', 'sketch'],
  },
  {
    id: 'artboard',
    label: 'Artboard',
    keys: 'A',
    Icon: Frame,
    cursor: 'crosshair',
    apart: true,
    keywords: ['frame', 'screen', 'page', 'new'],
  },
  {
    id: 'note',
    label: 'Sticky note',
    keys: 'N',
    Icon: StickyNote,
    cursor: 'copy',
    keywords: ['post-it', 'memo', 'new'],
  },
  COMMENT,
];

// The sizes of the dock in canvas.css, in pixels.
const [BUTTON, KINDS, APART, EDGES] = [38, 22, 11, 30];

/**
 * The tools that fit in a dock in `room`, in their order. When not all do, a button for the others takes
 * a place, and the tool in hand is always among those that show.
 */
export function fitting<Id extends string>(
  tools: Tool<Id>[],
  tool: Id,
  hasKinds: (id: Id) => boolean,
  /** Whether there is a button after them. */
  also: boolean,
  room: number,
): Tool<Id>[] {
  const wide = (t: Tool<Id>) => BUTTON + (hasKinds(t.id) ? KINDS : 0) + (t.apart ? APART : 0);
  const all = tools.reduce((sum, t) => sum + wide(t), EDGES + (also ? BUTTON : 0));
  if (all <= room) return tools;
  const held = tools.find((t) => t.id === tool);
  let left = room - EDGES - BUTTON - (held ? wide(held) : 0);
  // Later ones do not jump ahead of one that has no room.
  let full = false;
  return tools.filter((t) => {
    if (t === held) return true;
    full ||= wide(t) > left;
    if (!full) left -= wide(t);
    return !full;
  });
}
