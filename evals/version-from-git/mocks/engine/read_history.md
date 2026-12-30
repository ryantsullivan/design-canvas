---
expect:
  path: string
---

{
  "versions": [
    {
      "id": "3f1c2b7a9d4e5f60718293a4b5c6d7e8f9012345",
      "subject": "Shorten the button words",
      "author": "Priya",
      "date": "2026-01-12T10:00:00Z",
      "artboards": [
        {
          "id": "request",
          "name": "Review one request",
          "change": "changed"
        }
      ]
    },
    {
      "id": "0a9b8c7d6e5f40312213243546576879808f9e0d",
      "subject": "Show who asked, and for how many",
      "author": "Priya",
      "date": "2026-01-11T10:00:00Z",
      "artboards": [
        {
          "id": "request",
          "name": "Review one request",
          "change": "changed"
        }
      ]
    }
  ],
  "more": false,
  "shallow": false,
  "now": []
}

With `version: "0a9b8c7d6e5f40312213243546576879808f9e0d"` and `artboard: "request"`, the answer is:

{
  "artboard": "request",
  "version": "0a9b8c7d6e5f40312213243546576879808f9e0d",
  "source": "import { Badge, Button, Card, CardContent, Heading, Row, Stack, Text } from '@kit';\n\nexport default function ReviewRequest() {\n  return (\n    <Stack gap={5} padding={6}>\n      <Stack gap={3}>\n        <Heading level={1}>Team offsite, Leeds</Heading>\n        <Text>£1,240.00</Text>\n        <Badge>Due today</Badge>\n      </Stack>\n      <Card>\n        <CardContent>Priya Raman, 14 people, two nights</CardContent>\n      </Card>\n      <Row gap={2} justify=\"end\">\n        <Button variant=\"secondary\">Ask a question</Button>\n        <Button>Approve</Button>\n      </Row>\n    </Stack>\n  );\n}"
}
