import { Badge, Icon, Row, Stack } from '@kit';

export default function Example() {
  return (
    <Stack gap={3}>
      <Row wrap gap={2}>
        <Badge>Draft</Badge>
        <Badge tone="accent">In review</Badge>
        <Badge tone="success" dot>
          Approved
        </Badge>
        <Badge tone="warning" dot>
          Waiting
        </Badge>
        <Badge tone="danger">Declined</Badge>
      </Row>
      <Row wrap gap={2}>
        <Badge variant="outline">Equipment</Badge>
        <Badge variant="outline">
          <Icon name="lock" />
          Private
        </Badge>
        <Badge variant="solid" tone="accent">
          New
        </Badge>
        <Badge variant="solid" tone="danger">
          3
        </Badge>
      </Row>
    </Stack>
  );
}
