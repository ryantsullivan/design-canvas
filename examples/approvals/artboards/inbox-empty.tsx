import { Heading, Stack, Text } from '@kit';

export default function InboxEmpty() {
  return (
    <Stack gap={2} padding={7} align="center">
      <Heading level={1} size="h3">
        Nothing is waiting for you
      </Heading>
      <Text tone="muted">New requests show up here as they come in.</Text>
    </Stack>
  );
}
