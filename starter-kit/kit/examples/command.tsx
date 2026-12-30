import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@kit';

export default function Example() {
  return (
    <Command style={{ maxWidth: 460 }}>
      <CommandInput placeholder="Type a command or search" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        <CommandGroup heading="Actions">
          <CommandItem icon="file-plus">
            New request
            <CommandShortcut>⌘N</CommandShortcut>
          </CommandItem>
          <CommandItem icon="user-plus">Invite someone</CommandItem>
        </CommandGroup>
        <CommandGroup heading="Go to">
          <CommandItem icon="inbox">Inbox</CommandItem>
          <CommandItem icon="settings">Settings</CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}
