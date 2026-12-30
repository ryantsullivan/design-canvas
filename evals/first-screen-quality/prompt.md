---
description: One finished screen from a brief, built from the kit with believable content.
expected_outcome: Claude builds the screen from kit components with no raw values, and reports the main decision, the sample data and the missing states.
tags: [full]
max_turns: 30
timeout_seconds: 600
runs: 3
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__link
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__list_designs
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
---

Design the screen where a support lead picks which open tickets to hand to someone else today. Desktop, 1440 by 900. Go straight to the finished screen.
