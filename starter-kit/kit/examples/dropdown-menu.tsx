import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@kit';

export default function Example() {
  return (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger asChild>
        <IconButton icon="ellipsis" label="More" variant="secondary" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>New laptop for Sam</DropdownMenuLabel>
        <DropdownMenuItem icon="pencil" shortcut="E">
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem icon="copy" shortcut="⌘D">
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuCheckboxItem checked>Tell me about changes</DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon="trash-2" tone="danger">
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
