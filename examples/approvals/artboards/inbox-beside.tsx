import { Badge, Button, Heading, Row, Stack, Text } from '@kit';

export default function InboxBeside() {
  return (
    <Row gap={6} align="start" padding={6}>
      <Stack gap={2}>
        <Heading level={1} size="h3">
          Waiting for you
        </Heading>
        <Row gap={4}>
          <Text>New laptop for Sam</Text>
          <Badge>Equipment</Badge>
        </Row>
        <Row gap={4}>
          <Text>Conference in May</Text>
          <Badge>Travel</Badge>
        </Row>
      </Stack>
      <Stack gap={4}>
        <Heading level={2} size="h4">
          New laptop for Sam
        </Heading>
        <Text>Sam starts on Monday and needs a laptop that can run the design tools.</Text>
        <Row gap={2}>
          <Button>Approve</Button>
          <Button variant="secondary">Ask a question</Button>
        </Row>
      </Stack>
    </Row>
  );
}
