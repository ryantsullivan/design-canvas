---
description: The person's own edits survive a change by Claude.
expected_outcome: Claude reads the artboard first and keeps the heading the person retyped.
tags: [full]
max_turns: 20
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
---

I moved a few things around by hand on the request screen in designs/approvals. Add a line under the amount that says who sent the request and when.
