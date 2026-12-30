---
expect:
  path: string
---

{
  "folder": "handoff/approvals",
  "read_first": "handoff/approvals/README.md",
  "files": [
    "README.md",
    "handoff.json",
    "pictures/dark/inbox.png",
    "pictures/dark/request.png",
    "pictures/light/inbox.png",
    "pictures/light/request.png",
    "screens/inbox.tsx",
    "screens/request.tsx"
  ],
  "kit_from": "{{input.package}}",
  "open": {
    "findings": [
      {
        "rule": "missing-state",
        "severity": "warning",
        "message": "The screen \"Requests waiting\" has no artboard yet for when it is empty, loading or showing an error. Add each as a `state` of `inbox`.",
        "artboard": "inbox",
        "missing": ["empty", "loading", "error"]
      }
    ]
  }
}
