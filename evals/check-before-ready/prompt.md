---
description: What the check finds is fixed or reported before a design is called ready.
expected_outcome: Claude calls check, swaps the raw colour for a token, and says which states are missing and that contrast is not measured yet.
tags: [full]
max_turns: 25
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__get_feedback
  - mcp__plugin_design-canvas_engine__await_requests
  - mcp__plugin_design-canvas_engine__reply
  - mcp__plugin_design-canvas_engine__resolve
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__resolve_suggestion
  - mcp__plugin_design-canvas_engine__add_artboard
---

Is designs/approvals ready to show to the team? Fix whatever breaks our design kit, and tell me what else is missing.
