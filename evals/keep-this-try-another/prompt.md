---
description: Asking to keep a design and try another saves the design first.
expected_outcome: Claude saves an exploration with a telling name before it changes anything.
tags: [full]
max_turns: 30
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__make_variants
  - mcp__plugin_design-canvas_engine__add_tweak
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__update_artboard
  - mcp__plugin_design-canvas_engine__save_exploration
  - mcp__plugin_design-canvas_engine__bring_back
  - mcp__plugin_design-canvas_engine__add_artboard
---

Keep designs/approvals as it is, but I want to try another approach: one request at a time, with no list at all.
