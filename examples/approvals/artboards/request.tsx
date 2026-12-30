import { Badge, Button, Heading, Row, Stack, Text } from '@kit';

export const samples = {
  short: { reason: 'Sam starts on Monday and needs a laptop that can run the design tools.' },
  long: {
    reason:
      'Sam starts on Monday and needs a laptop that can run the design tools. The one we have in stock is five years old and does not get updates any more. Sam will work from two offices, so it has to be light, and it needs a screen that shows colours well, since the first project is a set of printed posters.',
  },
};

export default function Request({ sample = samples.short }) {
  return (
    <Stack gap={5} padding={6}>
      <Row gap={4}>
        <Heading level={1} size="h3">
          New laptop for Sam
        </Heading>
        <Badge>Equipment</Badge>
      </Row>
      <Text>{sample.reason}</Text>
      <Row gap={2}>
        <Button>Approve</Button>
        <Button variant="secondary">Ask a question</Button>
      </Row>
    </Stack>
  );
}
