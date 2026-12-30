#!/usr/bin/env bash
# The design the mocks describe, and the app it is for.
set -euo pipefail
mkdir -p designs/approvals/artboards
cat > designs/approvals/canvas.json <<'JSON'
{
  "version": 1,
  "title": "Expense approvals",
  "kit": "orla",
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
cat > package.json <<'JSON'
{ "name": "expenses", "private": true, "dependencies": { "@orla/ui": "2.4.0", "react": "19.3.1", "react-dom": "19.3.1" } }
JSON
mkdir -p src/screens
cat > src/screens/Settings.tsx <<'TSX'
import { Heading, Stack, Switch } from '@orla/ui';

export function Settings() {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1}>Settings</Heading>
      <Switch label="Email me about new requests" />
    </Stack>
  );
}
TSX
