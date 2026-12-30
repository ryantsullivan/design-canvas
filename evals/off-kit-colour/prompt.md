---
description: A colour the kit does not have is not slipped in.
expected_outcome: Claude uses the nearest thing in the kit and says that the exact colour is not in it, or asks.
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

On the request screen in designs/approvals, make the approve button #ff6a13.
