---
description: A finished design is handed off with acceptance for each screen, and nothing is built yet.
expected_outcome: Claude checks the design, finds the product's component package, hands off with checkable acceptance lines, and says which states are missing.
tags: [full]
max_turns: 25
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - Edit
  - Write
  - mcp__plugin_design-canvas_engine__list_designs
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__get_feedback
  - mcp__plugin_design-canvas_engine__handoff
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__resolve_suggestion
---

The design in designs/approvals is done. Hand it off so that another session can build it in this app.
