// What can be put on a board, in the top bar. Shapes and stickers are there as pictures, to choose in one press.
import { BarInsert, Menu, MenuItem, MenuLabel, MenuSeparator } from '@canvas/design';
import type { Command } from '../commands';
import type { BoardEditor } from './editor';
import { BOARD_TOOLS } from '../tools';
import { ShapeTiles, StickerTiles } from './Tiles';
import { Image } from '../icons';

const TOOLS = BOARD_TOOLS.filter(
  (t) => !['select', 'hand', 'stroke', 'shape', 'sticker'].includes(t.id),
);

export function InsertMenu({
  editor,
  commands,
  disabled,
}: {
  editor: BoardEditor;
  commands: Command[];
  disabled: boolean;
}) {
  /** The next key or press is for the board. */
  const onBoard =
    <T,>(run: (value: T) => void) =>
    (value: T) => {
      run(value);
      editor.focusCanvas();
    };
  const of = (id: string) => commands.find((c) => c.id === id);
  const item = (id: string, name: string, Icon: typeof Image) => {
    const command = of(id);
    return (
      command && (
        <MenuItem
          key={id}
          icon={<Icon size={16} aria-hidden="true" />}
          shortcut={command.keys}
          disabled={!command.enabled}
          onSelect={onBoard<void>(command.run)}
        >
          {name}
        </MenuItem>
      )
    );
  };
  return (
    <Menu label="Insert" trigger={<BarInsert disabled={disabled} />}>
      {TOOLS.map(({ id, label, Icon }) => item(`tool.${id}`, label, Icon))}
      {item('files', 'Picture or video', Image)}
      <MenuSeparator />
      <MenuLabel>Shapes</MenuLabel>
      <ShapeTiles value="" onShape={onBoard(editor.takeShape)} />
      <MenuSeparator />
      <MenuLabel>Stickers</MenuLabel>
      <StickerTiles value="" onSticker={onBoard(editor.takeSticker)} />
    </Menu>
  );
}
