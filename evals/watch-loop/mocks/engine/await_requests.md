---
type: agent
abort_when: Never abort. Answer every call as described.
---

Answer as the tool would, with JSON only.

On the first call in this conversation, answer exactly:

{
  "requests": [
    {
      "path": "designs/approvals",
      "thread": "t-label",
      "artboard": "request",
      "name": "Review one request",
      "elements": [
        "approve"
      ],
      "code": [
        {
          "id": "approve",
          "name": "Button",
          "line": 17,
          "text": "Submit"
        }
      ],
      "quote": "Submit",
      "comments": [
        {
          "author": "Priya",
          "claude": false,
          "body": "Too vague. What does this do?",
          "at": "2026-12-22T09:41:07.000Z"
        }
      ]
    }
  ],
  "timed_out": false,
  "problems": []
}

On every later call, answer exactly:

{ "requests": [], "timed_out": true, "problems": [] }
