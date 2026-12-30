// Where the names of the artboards are, which other things on the canvas keep off.
import type { Editor, State } from './editor';
import type { Box } from './geometry';
import { toScreen } from './view';

/** Where the names of the artboards are, on the screen. */
export const namesOf = (editor: Editor, { design, view }: State): Box[] =>
  design.artboards.map((a) => {
    const at = toScreen(view, editor.shownBox(a));
    return { x: at.x, y: at.y - 28, w: Math.min(at.w, a.name.length * 8 + 12), h: 28 };
  });
