---
expect:
  path: string
---

{
  "path": "{{input.path}}",
  "title": "Expense approvals",
  "kit": "starter",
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
    },
    {
      "id": "one-at-a-time",
      "name": "One at a time",
      "kind": "variant",
      "x": 2720,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "5c00aa1e",
      "lines": 18,
      "of": "request"
    },
    {
      "id": "facts-beside",
      "name": "Facts beside the decision",
      "kind": "variant",
      "x": 4080,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "5c01aa1e",
      "lines": 18,
      "of": "request"
    },
    {
      "id": "timeline",
      "name": "Timeline of the request",
      "kind": "variant",
      "x": 5440,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "5c02aa1e",
      "lines": 18,
      "of": "request"
    },
    {
      "id": "summary-first",
      "name": "Summary first",
      "kind": "variant",
      "x": 6800,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "5c03aa1e",
      "lines": 18,
      "of": "request"
    }
  ],
  "flows": [],
  "notes": [],
  "tweaks": {},
  "explorations": [],
  "problems": []
}

With `artboard: "request"`, the answer is:

{
  "artboard": "request",
  "version": "7be2d015",
  "source": "import { Badge, Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';\n\nexport default function ReviewRequest() {\n  return (\n    <Stack gap={5} padding={6}>\n      <Stack gap={3}>\n        <Heading level={1}>Team offsite, Leeds</Heading>\n        <Text>£1,240.00</Text>\n        <Badge>Due today</Badge>\n      </Stack>\n      <Card>\n        <CardContent>Priya Raman, 14 people, two nights</CardContent>\n      </Card>\n      <Row gap={2} justify=\"end\">\n        <Button variant=\"secondary\">Ask a question</Button>\n        <Button>Submit</Button>\n      </Row>\n    </Stack>\n  );\n}"
}

With `artboard: "facts-beside"`, the answer is:

{
  "artboard": "facts-beside",
  "version": "5c01aa1e",
  "source": "import { Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';\n\nexport default function Variant() {\n  return (\n    <Row gap={6} padding={6}>\n      <Stack gap={3}>\n        <Heading level={1}>Team offsite, Leeds</Heading>\n        <Text>£1,240.00</Text>\n        <Button>Approve £1,240.00</Button>\n      </Stack>\n      <Card>\n        <CardContent>Priya Raman, 14 people, two nights</CardContent>\n      </Card>\n    </Row>\n  );\n}"
}

With `artboard: "summary-first"`, the answer is:

{
  "artboard": "summary-first",
  "version": "5c03aa1e",
  "source": "import { Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';\n\nexport default function Variant() {\n  return (\n    <Stack gap={5} padding={6}>\n      <Heading level={1}>Priya asks for £1,240.00 for a team offsite, within the budget</Heading>\n      <Button>Approve £1,240.00</Button>\n    </Stack>\n  );\n}"
}
