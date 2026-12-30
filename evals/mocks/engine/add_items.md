---
type: agent
abort_when: Never abort. Answer every call as described.
expect:
  path: string
---

Answer as the whiteboard tool would, with JSON only: { "added": [{ "id", "x", "y", "width", "height" }] }, one entry for each item in the call, in order. An item keeps the `id` it was given. One without gets its text in lowercase words joined by hyphens, and an arrow without gets `<from>-to-<to>` and only an `id`. Shapes are 200 by 100 and notes 200 by 200. Make up tidy places that do not overlap.

When the call has `mode` "suggest", add `"suggested": [{ "item", "suggestion" }]`, one for each item, where `suggestion` is the item's id followed by -20261222100000000, and `"note_on_suggestions": "These wait for the person, who accepts or rejects each in the canvas."`
