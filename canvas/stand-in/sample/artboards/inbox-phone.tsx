import { Button, Card, Stack } from '@kit';

export default function InboxPhone() {
  return (
    <Stack gap={4} padding={4} style={{ height: '100%', background: 'var(--color-canvas)' }}>
      <h1 style={{ margin: 0, fontSize: 'var(--size-h3)' }}>Approvals</h1>
      <Card>
        <Stack gap={3}>
          <strong>Maya Okafor</strong>
          <span>Travel to the spring workshop</span>
          <Button>Approve</Button>
        </Stack>
      </Card>
      <Card>
        <strong>Leon Fischer</strong>
      </Card>
      <Button variant="secondary">See all</Button>
    </Stack>
  );
}
