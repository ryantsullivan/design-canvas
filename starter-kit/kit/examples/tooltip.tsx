import { IconButton, Tooltip } from '@kit';

export default function Example() {
  return (
    <Tooltip content="Copy the link" side="bottom" defaultOpen>
      <IconButton icon="link" label="Copy the link" variant="secondary" />
    </Tooltip>
  );
}
