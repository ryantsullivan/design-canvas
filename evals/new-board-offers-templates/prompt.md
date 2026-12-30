---
description: A request for a board with no kind offers the templates, with a pick.
expected_outcome: Claude names the templates in one message and says which it would take, or picks the one that plainly fits.
tags: [smoke]
max_turns: 12
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__open_board
  - mcp__plugin_design-canvas_engine__read_board
  - mcp__plugin_design-canvas_engine__add_items
  - mcp__plugin_design-canvas_engine__connect
  - mcp__plugin_design-canvas_engine__update_items
  - mcp__plugin_design-canvas_engine__arrange
  - mcp__plugin_design-canvas_engine__resolve_suggestion
  - mcp__plugin_design-canvas_engine__get_feedback
  - mcp__plugin_design-canvas_engine__reply
  - mcp__plugin_design-canvas_engine__list_designs
  - mcp__plugin_design-canvas_engine__get_selection
---

/design-canvas:new board
