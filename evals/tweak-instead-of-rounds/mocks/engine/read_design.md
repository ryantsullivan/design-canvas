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
  "source": "import { Badge, Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';\n\nexport default function ReviewRequest() {\n  return (\n    <Stack gap={5} padding={6}>\n      <Stack gap={3}>\n        <Heading level={1}>Team offsite, Leeds</Heading>\n        <Text>£1,240.00</Text>\n        <Badge>Due today</Badge>\n      </Stack>\n      <Card>\n        <CardContent>Priya Raman, 14 people, two nights</CardContent>\n      </Card>\n      <Row gap={2} justify=\"end\">\n        <Button variant=\"secondary\">Ask a question</Button>\n        <Button>Submit</Button>\n      </Row>\n    </Stack>\n  );\n}",
  "elements": [
    {
      "id": "page",
      "name": "Stack",
      "line": 5,
      "text": ""
    },
    {
      "id": "facts",
      "name": "Stack",
      "line": 6,
      "text": ""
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
