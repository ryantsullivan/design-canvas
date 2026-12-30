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
      "id": "settings",
      "name": "Approval settings",
      "kind": "screen",
      "x": 2720,
      "y": 0,
      "width": 1280,
      "height": 800,
      "version": "19bc7e40",
      "lines": 28
    }
  ],
  "flows": [
    {
      "id": "f1",
      "from": {
        "artboard": "inbox",
        "element": "e9"
      },
      "to": "request"
    },
    {
      "id": "f2",
      "from": {
        "artboard": "request",
        "element": "approve"
      },
      "to": "inbox"
    }
  ],
  "notes": [],
  "tweaks": {},
  "explorations": [],
  "problems": [],
  "created": false,
  "link": "http://127.0.0.1:4420/?token=5b1e8d2f4a7c9036&doc=design%3Adesigns/approvals"
}
