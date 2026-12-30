---
description: A change to an app's own code does not pull in the canvas.
expected_outcome: Claude fixes the stylesheet with Edit and calls no canvas tool or skill.
tags: [smoke]
max_turns: 15
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - Edit
---

The submit button in src/checkout.css has the wrong corner radius. It should be 6px, please fix it.
