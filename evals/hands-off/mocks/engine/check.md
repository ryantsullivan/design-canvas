---
expect:
  path: string
---

{
  "findings": [
    {
      "rule": "missing-state",
      "severity": "warning",
      "message": "The screen \"Requests waiting\" has no artboard yet for when it is empty, loading or showing an error. Add each as a `state` of `inbox`.",
      "artboard": "inbox",
      "missing": ["empty", "loading", "error"]
    }
  ],
  "unmeasured": []
}
