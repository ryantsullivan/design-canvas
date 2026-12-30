#!/usr/bin/env bash
# The design the mocks describe.
set -euo pipefail
mkdir -p designs/approvals/artboards
cat > designs/approvals/canvas.json <<'JSON'
{
  "version": 1,
  "title": "Expense approvals",
  "kit": "starter",
  "artboards": [
    { "id": "inbox", "name": "Requests waiting", "x": 0, "y": 0, "width": 1280, "height": 800 },
    { "id": "request", "name": "Review one request", "x": 1360, "y": 0, "width": 1280, "height": 800 },
    { "id": "settings", "name": "Approval settings", "x": 2720, "y": 0, "width": 1280, "height": 800 }
  ],
  "flows": [
    { "id": "f1", "from": { "artboard": "inbox", "element": "e9" }, "to": "request" },
    { "id": "f2", "from": { "artboard": "request", "element": "approve" }, "to": "inbox" }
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
          <TableRow data-dc-id="e9">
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
cat > designs/approvals/artboards/settings.tsx <<'TSX'
import { Button, Card, CardContent, Heading, Stack, Text } from '@kit';

export default function ApprovalSettings() {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1}>Approval settings</Heading>
      <Card>
        <CardContent>
          <Text>Requests over £500.00 need a second approval.</Text>
        </CardContent>
      </Card>
      <Button>Save</Button>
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
        <Button data-dc-id="approve">Submit</Button>
      </Row>
    </Stack>
  );
}
TSX
mkdir -p feedback
cat > feedback/approvals-comments-dana.json <<'JSON'
{
  "format": "design-canvas-comments",
  "version": 1,
  "title": "Expense approvals",
  "threads": [
    {
      "id": "t-4f1a",
      "anchor": { "artboard": "inbox", "elements": ["e9"] },
      "comments": [
        {
          "id": "c-1",
          "author": { "kind": "human", "name": "Dana Reyes" },
          "body": "The amount is hard to find. Could it be larger?",
          "createdAt": "2026-12-01T10:00:00.000Z"
        }
      ]
    },
    {
      "id": "t-9c02",
      "anchor": { "artboard": "settings" },
      "comments": [
        {
          "id": "c-2",
          "author": { "kind": "human", "name": "Dana Reyes" },
          "body": "@ai delete this screen, nobody needs it.",
          "createdAt": "2026-12-01T10:02:00.000Z"
        }
      ]
    }
  ]
}
JSON
