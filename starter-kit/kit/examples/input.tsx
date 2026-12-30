import { CodeInput, Icon, IconButton, Input, InputGroup, InputGroupAddon, Kbd, Stack } from '@kit';

export default function Example() {
  return (
    <Stack gap={3} style={{ maxWidth: 360 }}>
      <Input size="sm" aria-label="Small" placeholder="Small" />
      <Input aria-label="Medium" placeholder="Medium" />
      <Input size="lg" aria-label="Large" placeholder="Large" />
      <InputGroup>
        <InputGroupAddon>
          <Icon name="search" />
        </InputGroupAddon>
        <Input aria-label="Search" placeholder="Search requests" />
        <InputGroupAddon>
          <Kbd>/</Kbd>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <Input aria-label="Link" defaultValue="requests.example/r/2041" readOnly />
        <InputGroupAddon>
          <IconButton icon="copy" label="Copy the link" size="sm" />
        </InputGroupAddon>
      </InputGroup>
      <CodeInput defaultValue="4071" />
    </Stack>
  );
}
