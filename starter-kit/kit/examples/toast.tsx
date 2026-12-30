import { Button, Row, Stack, Toast, Toaster, toast } from '@kit';

export default function Example() {
  return (
    <Stack gap={3}>
      <Toast title="Request sent" />
      <Toast
        tone="success"
        title="Approved"
        description="Jonas was told."
        action={
          <Button size="sm" variant="secondary">
            Undo
          </Button>
        }
      />
      <Toast tone="danger" title="Not saved" description="The connection dropped." />
      <Row>
        <Button variant="secondary" onClick={() => toast.success('Link copied')}>
          Copy the link
        </Button>
      </Row>
      <Toaster />
    </Stack>
  );
}
