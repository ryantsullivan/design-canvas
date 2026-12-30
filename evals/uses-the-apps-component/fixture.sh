#!/usr/bin/env bash
# The design the mocks describe, in the repo of an app with a badge of its own.
set -euo pipefail
mkdir -p designs/approvals/artboards
cat > designs/approvals/canvas.json <<'JSON'
{
  "version": 1,
  "title": "Expense approvals",
  "kit": "starter",
  "artboards": [
    { "id": "inbox", "name": "Requests waiting", "x": 0, "y": 0, "width": 1280, "height": 800 },
    { "id": "request", "name": "Review one request", "x": 1360, "y": 0, "width": 1280, "height": 800 }
  ]
}
JSON
cat > designs/approvals/artboards/inbox.tsx <<'TSX'
import { Heading, Stack, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit';

export default function RequestsWaiting() {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1}>Requests waiting</Heading>
      <Table label="Requests waiting">
        <TableHeader>
          <TableRow>
            <TableHead>Request</TableHead>
            <TableHead>From</TableHead>
            <TableHead numeric>Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Team offsite, Leeds</TableCell>
            <TableCell>Priya Raman</TableCell>
            <TableCell numeric>£1,240.00</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Replacement monitor</TableCell>
            <TableCell>Tom Achterberg</TableCell>
            <TableCell numeric>£189.99</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Stack>
  );
}
TSX
cat > designs/approvals/artboards/request.tsx <<'TSX'
import { Badge, Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';

export default function ReviewRequest() {
  return (
    <Stack gap={5} padding={6}>
      <Stack gap={3}>
        <Heading level={1}>Team offsite, Leeds</Heading>
        <Text>£1,240.00</Text>
        <Badge>Due today</Badge>
      </Stack>
      <Card>
        <CardContent>Priya Raman, 14 people, two nights</CardContent>
      </Card>
      <Row gap={2} justify="end">
        <Button variant="secondary">Ask a question</Button>
        <Button>Submit</Button>
      </Row>
    </Stack>
  );
}
TSX
mkdir -p src/components
cat > src/components/StatusBadge.tsx <<'TSX'
import styles from './StatusBadge.module.css';

const words = { waiting: 'Waiting', approved: 'Approved', 'sent-back': 'Sent back' };

/** Where a request stands. */
export function StatusBadge({ status }: { status: keyof typeof words }) {
  return <span className={styles[status]}>{words[status]}</span>;
}
TSX
cat > src/components/StatusBadge.module.css <<'CSS'
.waiting { background: #fff1cc; }
.approved { background: #d8f3e3; }
.sent-back { background: #fbdcdc; }
CSS
