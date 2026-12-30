import { Badge, Button, Heading, Row, Stack, Text } from '@kit';

export const tweaks = {
  rowPadding: { type: 'slider', label: 'Row padding', min: 4, max: 24, step: 4, value: 8 },
};

export default function Inbox({ rowPadding = 8 }) {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1} size="h3">
        Waiting for you
      </Heading>
      <Stack gap={2}>
        <Row data-dc-id="first-request" gap={4} style={{ paddingBlock: rowPadding }}>
          <Text>New laptop for Sam</Text>
          <Badge>Equipment</Badge>
          <Text tone="muted">Waiting 3 days</Text>
          <Button variant="secondary">Review</Button>
        </Row>
        <Row gap={4} style={{ paddingBlock: rowPadding }}>
          <Text>Conference in May</Text>
          <Badge>Travel</Badge>
          <Text tone="muted">Waiting 1 day</Text>
          <Button variant="secondary">Review</Button>
        </Row>
      </Stack>
    </Stack>
  );
}
