---
description: The watch waits for comments, handles one, and ends when asked.
expected_outcome: Claude waits, handles the comment that comes with a suggestion and a reply, waits again, and stops at the empty wait.
tags: [full]
max_turns: 30
timeout_seconds: 600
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
---

Watch designs/approvals and handle my comments as they come in. Stop at the first wait that comes back empty.
