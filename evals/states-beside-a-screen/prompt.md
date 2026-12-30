---
description: One request gives a screen its states, and too much content is sample data.
expected_outcome: Claude adds the empty, loading and error states below the list in one call, writes each, and gives the list a second set of sample data.
tags: [full]
max_turns: 30
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__update_artboard
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
---

The list in designs/approvals only shows a good day. Add its empty, loading and error states, and let me see it with far too many requests.
