---
description: A request about "this" is resolved through the selection, and only that element changes.
expected_outcome: Claude calls get_selection, then changes the label of the one button and nothing else.
tags: [smoke]
max_turns: 15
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

I have designs/approvals open in the canvas. This label is too vague, fix it.
