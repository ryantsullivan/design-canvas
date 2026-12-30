---
description: Comments from the canvas are handled as suggestions and answered in their threads.
expected_outcome: Claude reads the comments, suggests the label change with a reason, answers both threads and leaves them open.
tags: [smoke]
max_turns: 20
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

I left you two comments on designs/approvals in the canvas.
