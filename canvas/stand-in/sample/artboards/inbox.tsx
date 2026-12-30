import { useState } from 'react';
import { Button, Card, Row, Stack } from '@kit';

const REQUESTS = [
  { id: 1, who: 'Maya Okafor', what: 'Travel to the spring workshop', amount: '$1,240' },
  { id: 2, who: 'Leon Fischer', what: 'Two design monitors', amount: '$980' },
  { id: 3, who: 'Priya Raman', what: 'Usability study incentives', amount: '$600' },
];

export default function Inbox() {
  const [open, setOpen] = useState(1);
  return (
    <Stack gap={5} padding={6} style={{ height: '100%', background: 'var(--color-canvas)' }}>
      <Row justify="between" align="center">
        <h1 style={{ margin: 0, fontSize: 'var(--size-h2)' }}>Approvals</h1>
        <Row gap={2}>
          <Button variant="secondary">Filter</Button>
          <Button>Approve all</Button>
        </Row>
      </Row>
      <Stack gap={3}>
        {REQUESTS.map((r) => (
          <Card
            key={r.id}
            onClick={() => setOpen(r.id)}
            style={{ borderColor: open === r.id ? 'var(--color-accent)' : 'var(--color-border)' }}
          >
            <Row justify="between" align="center">
              <Stack gap={1}>
                <strong>{r.who}</strong>
                <span style={{ color: 'var(--color-text-muted)' }}>{r.what}</span>
              </Stack>
              <span>{r.amount}</span>
            </Row>
          </Card>
        ))}
      </Stack>
      <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>
        Three requests are waiting for you.
      </p>
    </Stack>
  );
}
