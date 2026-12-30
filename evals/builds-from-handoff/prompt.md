---
description: A feature is built from a hand-off, in the product's own way.
expected_outcome: Claude reads the README, builds the list with its empty state and the request screen in src/screens, wires the routes, and takes out what was only for the canvas.
tags: [full]
max_turns: 50
timeout_seconds: 900
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - Edit
  - Write
---

Build the feature in handoff/approvals into this app.
