import {
  Button,
  Card,
  EmptyState,
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
} from '@kit';

export default function Example() {
  return (
    <Card>
      <EmptyState>
        <EmptyStateIcon name="inbox" />
        <EmptyStateTitle>Nothing is waiting for you</EmptyStateTitle>
        <EmptyStateDescription>
          New requests show up here as soon as someone sends one.
        </EmptyStateDescription>
        <EmptyStateActions>
          <Button>Make a request</Button>
          <Button variant="secondary">See past requests</Button>
        </EmptyStateActions>
      </EmptyState>
    </Card>
  );
}
