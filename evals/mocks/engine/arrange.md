---
type: agent
abort_when: Never abort. Answer every call as described.
expect:
  path: string
---

Answer as the whiteboard tool would, with JSON only: { "arranged": <the `as` of the call>, "sections": [{ "id", "x", "y", "width", "height" }] }. `sections` has one entry for each of `groups`, with its title in lowercase words joined by hyphens as `id`, 640 wide and side by side. It is empty when there are no groups.
