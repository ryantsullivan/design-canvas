import { Button, ButtonGroup, Icon, IconButton, Row, Stack } from '@kit';

export default function Example() {
  return (
    <Stack gap={4}>
      <Row wrap>
        <Button>Save changes</Button>
        <Button variant="secondary">Preview</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="danger">Delete</Button>
        <Button variant="link">Learn more</Button>
      </Row>
      <Row wrap>
        <Button size="sm">Small</Button>
        <Button>Medium</Button>
        <Button size="lg">Large</Button>
        <Button variant="secondary">
          <Icon name="download" />
          Export
        </Button>
        <Button loading>Saving</Button>
        <Button disabled>Not yet</Button>
      </Row>
      <Row wrap>
        <IconButton icon="pencil" label="Edit" />
        <IconButton icon="ellipsis" label="More" variant="secondary" />
        <IconButton icon="plus" label="Add" variant="primary" />
        <ButtonGroup label="Publish">
          <Button>Publish</Button>
          <IconButton icon="chevron-down" label="More ways to publish" variant="primary" />
        </ButtonGroup>
      </Row>
    </Stack>
  );
}
