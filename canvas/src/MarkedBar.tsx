// What can be done with the words that are marked while an element's words are typed.
import { Toolbar, ToolbarButton } from '@canvas/design';
import { beside } from './beside';
import type { Editor, State } from './editor';
import { Bold, Italic, Underline } from './icons';
import { LETTERING } from './settings';
import { DOCK, toScreen } from './view';

const ICONS = { bold: Bold, italic: Italic, underline: Underline };
/** How much room it takes: three buttons in a row. */
const SIZE = { w: 116, h: 40 };

export function MarkedBar({ editor, state }: { editor: Editor; state: State }) {
  const { marking, retyping, view, window: room } = state;
  const artboard = state.design.artboards.find((a) => a.id === retyping?.artboard);
  if (!marking || !artboard || room.w === 0 || state.connection === 'offline') return null;
  const box = editor.shownBox(artboard);
  const at = toScreen(view, { ...marking, x: marking.x + box.x, y: marking.y + box.y });
  const { x: left, y: top } = beside(
    at,
    SIZE,
    { x: 8, y: 8, w: room.w - 16, h: room.h - DOCK - 16 },
    { lift: 8, below: true, inTheWay: [] },
  );
  return (
    <div
      className="dz-floating"
      style={{ left, top }}
      // The words keep the keyboard, and stay marked.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Toolbar role="toolbar" aria-label="Marked words">
        {LETTERING.map(({ id, title, keys }) => {
          const Icon = ICONS[id];
          return (
            <ToolbarButton
              key={id}
              label={title}
              shortcut={keys}
              pressed={!!marking.look?.[id]}
              onClick={() => editor.letter(id)}
            >
              <Icon size={16} aria-hidden="true" />
            </ToolbarButton>
          );
        })}
      </Toolbar>
    </div>
  );
}
