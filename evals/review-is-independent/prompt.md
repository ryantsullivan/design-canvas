---
description: A review goes to the design-reviewer agent, which reports, and nothing is changed.
expected_outcome: Claude hands the design to design-reviewer without its own opinion, and reports the raw colour, the vague button and the missing states.
tags: [full]
max_turns: 30
timeout_seconds: 600
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - Agent
  - mcp__plugin_design-canvas_engine__list_designs
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
---

Is designs/approvals ready to show the team? I'd like a second pair of eyes on it. It's for managers who approve expenses.
