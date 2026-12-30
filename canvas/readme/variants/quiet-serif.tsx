import { Heading, Screen, Stack, Text } from '@kit';

export default function QuietSerif() {
  return (
    <Screen background="sunken">
      <Stack align="center" justify="center" gap={5} padding={8} style={{ minHeight: '100vh' }}>
        <Heading level={1} size="display" font="serif" style={{ textAlign: 'center' }}>
          Ask once. Hear back this week.
        </Heading>
        <Text size="lg" tone="muted">
          Fernhill, for every purchase, trip and tool
        </Text>
      </Stack>
    </Screen>
  );
}
