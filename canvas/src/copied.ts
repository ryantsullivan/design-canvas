// What the clipboard has of a design: elements, whole artboards or a note, each with the code that it was
// drawn with. A design takes that code, and a board a picture of it.
import { unpacked } from './clipboard';
import { boxOf, type Artboard, type Note } from './design';
import type { Carried, Flow } from './flows';
import type { Box, Point } from './geometry';
import type { CopyAt } from './studio';
import type { TweakValue } from './tweaks';

/** An element that was copied, by its id in the code of its artboard. */
export interface Element {
  id: string;
  /** Whether it was placed freely. */
  free: boolean;
  /** Where it was on the artboard, and for a free one also its own left and top there. */
  box: Box;
  at: Point;
  /** Whether its width or height comes from the sides it is fastened to, which the copy is not. */
  held: { w: boolean; h: boolean };
  /** The links on it and in it, for a copy in the same design. */
  links?: Carried[];
}

export interface Whole {
  board: Artboard;
  source: string;
  tweaks: Record<string, unknown>;
  /** The set of sample data that it showed. */
  sample?: string;
  /** The links that lead out of it. */
  flows?: Flow[];
  /** Whether it is a picture and not a screen, also as a variant of one that may not come along. */
  visual?: boolean;
}

export interface HeldElements {
  design: string;
  artboard: string;
  source: string;
  /** What the tweaks of the artboard were, which only it has. */
  tweaks?: Record<string, TweakValue>;
  /** Which of its sets of sample data it showed. */
  sample?: string;
  elements: Element[];
  /** Those that a loop draws for items of a list, which are what goes back into that list. */
  items?: (CopyAt & { sample?: string })[];
  /** Which version of the code it was, in which page. */
  rev?: number;
  page?: string;
  /** For what is more than words: the artboard it was on, and each thing that was picked on it, also each of
   * several that a loop draws. A board shows pictures of them. */
  look?: { board: Artboard; sample?: string; parts: { name: string; box: Box }[] };
  dark?: boolean;
}

/** What the clipboard carries. */
export type Held =
  | HeldElements
  | { design: string; artboards: Whole[]; dark?: boolean }
  | { design: string; note: Omit<Note, 'id'> };

/** Whether it is a note as this page writes one. */
const isNote = ({ x, y, width, height, text }: Omit<Note, 'id'>): boolean =>
  [x, y, width, height].every(Number.isFinite) && typeof text === 'string';

const isBoard = (board: Artboard): boolean =>
  /^[a-z0-9][a-z0-9-]{0,63}$/.test(board.id) &&
  typeof board.name === 'string' &&
  [board.x, board.y, board.width, board.height].every(Number.isFinite);
const isPart = ({ name, box }: { name: string; box: Box }): boolean =>
  typeof name === 'string' && [box.x, box.y, box.w, box.h].every(Number.isFinite);
/** Whether it is an artboard as this page writes one: any page can put things in the clipboard. */
const isWhole = ({ board, source, tweaks }: Whole): boolean =>
  isBoard(board) && typeof source === 'string' && typeof tweaks === 'object';

export const read = (html: string): Held | null => {
  try {
    const own = JSON.parse(unpacked(html) ?? 'null') as Held | null;
    if (typeof own?.design !== 'string') return null;
    if ('note' in own) return isNote(own.note) ? own : null;
    if ('artboards' in own)
      return own.artboards.length > 0 && own.artboards.every(isWhole) ? own : null;
    if (own.tweaks && typeof own.tweaks !== 'object') return null;
    if (own.sample !== undefined && typeof own.sample !== 'string') return null;
    if (own.look && !(isBoard(own.look.board) && own.look.parts.every(isPart))) return null;
    return own.elements.length > 0 && typeof own.source === 'string' ? own : null;
  } catch {
    return null;
  }
};

/** Something that was copied as a board shows it: what it is called, and where it was. */
export interface Pictured {
  name: string;
  box: Box;
  /** Draw it. Fails with a sentence that says why it cannot be. */
  draw: () => Promise<File>;
}

/** The pictures of what was copied, if it is more than words. */
export function picturesOf(held: Held): Pictured[] | null {
  if ('note' in held) return null;
  const drawn = (whole: Whole, name: string, box: Box, part?: Box): Pictured => ({
    name,
    box,
    draw: async () => {
      const { x, y, w, h } = part ?? {};
      const response = await fetch('/api/design/copied', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...whole,
          design: held.design,
          dark: !!held.dark,
          ...(part && { part: { x, y, width: w, height: h } }),
        }),
      });
      if (!response.ok) {
        const said = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(said.message ?? 'The picture could not be drawn.');
      }
      return new File(
        [await response.blob()],
        `${name.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim() || 'design'}.png`,
        { type: 'image/png' },
      );
    },
  });
  if ('artboards' in held)
    return held.artboards.map((one) => drawn(one, one.board.name, boxOf(one.board)));
  const { look, source, tweaks = {} } = held;
  if (!look) return null;
  const whole = { board: look.board, source, tweaks, sample: look.sample };
  return look.parts.map(({ name, box }) => drawn(whole, name, box, box));
}
