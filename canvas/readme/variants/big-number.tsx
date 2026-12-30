import { Heading, Row, Screen, Separator, Stack, Stat, Text } from '@kit';

export default function BigNumber() {
  return (
    <Screen background="surface">
      <Stack justify="center" gap={6} padding={8} style={{ minHeight: '100vh' }}>
        <Text size="lg" tone="accent" weight="medium">
          Fernhill
        </Text>
        <Heading level={1} size="display">
          Two days, not two weeks
        </Heading>
        <Separator />
        <Row gap={8}>
          <Stat label="Time to decide" value="1.8 days" />
          <Stat label="Decided in June" value="52" />
          <Stat label="Still waiting" value="3" />
        </Row>
      </Stack>
    </Screen>
  );
}
