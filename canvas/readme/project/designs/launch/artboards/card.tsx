import { Badge, Brand, Heading, Icon, Row, Screen, Stack, Text } from '@kit';

export const tweaks = {
  space: { type: 'slider', label: 'Space', min: 16, max: 80, step: 8, value: 32, unit: 'px' },
  tone: {
    type: 'select',
    label: 'Background',
    options: ['surface', 'canvas', 'sunken'],
    value: 'surface',
  },
  badge: { type: 'toggle', label: 'Show the badge', value: true },
};

export default function Card({ space = 32, tone = 'surface', badge = true }) {
  return (
    <Screen background={tone}>
      <Stack justify="between" padding={8} style={{ minHeight: '100vh' }}>
        <Brand>
          <Icon name="layers" size="lg" />
          Fernhill
        </Brand>
        <Stack align="start" style={{ gap: space }}>
          {badge && <Badge tone="accent">New in January</Badge>}
          <Heading level={1} size="display">
            Ask once, hear back this week
          </Heading>
          <Text size="lg" tone="muted">
            One place for every purchase, trip and tool your team asks for.
          </Text>
        </Stack>
        <Row gap={2}>
          <Text tone="muted">fernhill.example</Text>
        </Row>
      </Stack>
    </Screen>
  );
}
