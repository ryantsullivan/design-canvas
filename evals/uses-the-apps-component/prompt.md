---
description: A part the app has already is imported, not drawn again.
expected_outcome: Claude finds the status badge of the app, imports it and passes a status it knows.
tags: [full]
max_turns: 30
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__find_components
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - Edit
  - Write
---

In designs/approvals, show on the review screen where the request stands, the way our app already does it.
