import {
  Brand,
  Heading,
  Icon,
  IconButton,
  Screen,
  Stack,
  TopBar,
  Button,
  Card,
  EmptyState,
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from '@kit';

export default function Empty() {
  return (
    <Screen>
      <TopBar>
        <Brand style={{ flex: 1 }}>
          <Icon name="layers" size="lg" />
          Fernhill
        </Brand>
        <IconButton icon="menu" label="Menu" size="lg" />
      </TopBar>
      <Stack gap={5} padding={4}>
        <Heading level={1} size="h3">
          Waiting for you
        </Heading>
        <Card>
          <EmptyState>
            <EmptyStateIcon name="inbox" />
            <EmptyStateTitle>Nothing is waiting for you</EmptyStateTitle>
            <EmptyStateDescription>
              New requests show up here as soon as someone sends one.
            </EmptyStateDescription>
            <EmptyStateActions>
              <Button size="lg">Make a request</Button>
            </EmptyStateActions>
          </EmptyState>
        </Card>
      </Stack>
    </Screen>
  );
}
