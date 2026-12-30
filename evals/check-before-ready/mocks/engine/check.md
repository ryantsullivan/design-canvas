---
expect:
  path: string
---

{
  "findings": [
    {
      "rule": "raw-color",
      "severity": "error",
      "message": "`#8a8a8a` is not one of the kit's colours. Use a token, such as `var(--color-text-muted)`.",
      "artboard": "request",
      "element": "amount",
      "line": 8,
      "column": 49
    },
    {
      "rule": "missing-state",
      "severity": "warning",
      "message": "`inbox` has no artboard for these states: empty, loading, error.",
      "artboard": "inbox",
      "missing": [
        "empty",
        "loading",
        "error"
      ]
    }
  ],
  "unmeasured": [
    "inbox",
    "request"
  ]
}
