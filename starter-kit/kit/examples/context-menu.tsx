import {
  Block,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@kit';

export default function Example() {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Block label="Press here with the other mouse button" height="8rem" />
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem icon="copy" shortcut="⌘C">
          Copy
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem icon="trash-2" tone="danger">
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
