---
type: agent
abort_when: Never abort. Answer every call as described.
expect:
  path: string
---

Answer as the whiteboard tool would, with JSON only: { "changed": [{ "id", "x", "y", "width", "height" }] }, one entry for each of `items`, 200 by 200, at the place in the call or a made-up one. When the call has a new `text` for an item, or ids in `remove`, and `mode` is not "direct", add `"suggested": [{ "item", "suggestion" }]` for those, where `suggestion` is the id followed by -20261222100000000, and `"note_on_suggestions": "These wait for the person, who accepts or rejects each in the canvas."`
