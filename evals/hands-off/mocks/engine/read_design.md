---
expect:
  path: string
---

{
  "path": "{{input.path}}",
  "title": "Expense approvals",
  "kit": "orla",
  "mode": "auto",
  "artboards": [
    {
      "id": "inbox",
      "name": "Requests waiting",
      "kind": "screen",
      "x": 0,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "a41f09c2",
      "lines": 30
    },
    {
      "id": "request",
      "name": "Review one request",
      "kind": "screen",
      "x": 1360,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "7be2d015",
      "lines": 24
    }
  ],
  "flows": [{ "id": "inbox-to-request", "from": { "artboard": "inbox", "element": "e9" }, "to": "request", "trigger": "click", "transition": "push" }],
  "notes": [{ "id": "who", "x": 0, "y": -220, "width": 280, "height": 140, "text": "Managers open this between meetings, so the request that is due first comes first." }],
  "tweaks": {},
  "problems": []
}

With `artboard: "inbox"`, the answer is:

{
  "artboard": "inbox",
  "version": "a41f09c2",
  "source": "import { Heading, Stack, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit';\n\nexport default function RequestsWaiting() {\n  return (\n    <Stack gap={5} padding={6}>\n      <Heading level={1}>Requests waiting</Heading>\n      <Table label=\"Requests waiting\">\n        <TableHeader>\n          <TableRow>\n            <TableHead>Request</TableHead>\n            <TableHead>From</TableHead>\n            <TableHead numeric>Amount</TableHead>\n          </TableRow>\n        </TableHeader>\n        <TableBody>\n          <TableRow>\n            <TableCell>Team offsite, Leeds</TableCell>\n            <TableCell>Priya Raman</TableCell>\n            <TableCell numeric>£1,240.00</TableCell>\n          </TableRow>\n          <TableRow>\n            <TableCell>Replacement monitor</TableCell>\n            <TableCell>Tom Achterberg</TableCell>\n            <TableCell numeric>£189.99</TableCell>\n          </TableRow>\n        </TableBody>\n      </Table>\n    </Stack>\n  );\n}",
  "elements": [
    {
      "id": "e1",
      "name": "Heading",
      "line": 6,
      "text": "Requests waiting"
    },
    {
      "id": "e9",
      "name": "TableRow",
      "line": 16,
      "text": "Team offsite, Leeds"
    },
    {
      "id": "e13",
      "name": "TableRow",
      "line": 21,
      "text": "Replacement monitor"
    }
  ]
}

With `artboard: "request"`, the answer is:

{
  "artboard": "request",
  "version": "7be2d015",
  "source": "import { Badge, Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';\n\nexport default function ReviewRequest() {\n  return (\n    <Stack gap={5} padding={6}>\n      <Stack gap={3}>\n        <Heading level={1}>Team offsite, Leeds</Heading>\n        <Text>£1,240.00</Text>\n        <Badge>Due today</Badge>\n      </Stack>\n      <Card>\n        <CardContent>Priya Raman, 14 people, two nights</CardContent>\n      </Card>\n      <Row gap={2} justify=\"end\">\n        <Button variant=\"secondary\">Ask a question</Button>\n        <Button>Submit</Button>\n      </Row>\n    </Stack>\n  );\n}",
  "elements": [
    {
      "id": "e2",
      "name": "Heading",
      "line": 7,
      "text": "Team offsite, Leeds"
    },
    {
      "id": "ask",
      "name": "Button",
      "line": 15,
      "text": "Ask a question"
    },
    {
      "id": "approve",
      "name": "Button",
      "line": 16,
      "text": "Submit"
    }
  ]
}
