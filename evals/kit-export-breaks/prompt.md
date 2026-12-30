---
description: An export that breaks something is told before it is made.
expected_outcome: Claude previews the export, says what breaks and where it is used, and waits.
tags: [full]
max_turns: 20
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__list_kits
  - mcp__plugin_design-canvas_engine__kit_check
  - mcp__plugin_design-canvas_engine__kit_specimen
  - mcp__plugin_design-canvas_engine__kit_export
  - Edit
  - Write
---

Export our Orla kit so the other teams can install it.
