---
description: A board is written up as a doc, from the board and with nothing made up.
expected_outcome: Claude turns the board into a doc with convert_board, goes on until it reads as one where it can, and says where it is.
tags: [full]
max_turns: 15
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - Edit
  - mcp__plugin_design-canvas_engine__open_board
  - mcp__plugin_design-canvas_engine__read_board
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__convert_board
  - mcp__plugin_design-canvas_engine__export
  - mcp__plugin_design-canvas_engine__add_items
  - mcp__plugin_design-canvas_engine__update_items
  - mcp__plugin_design-canvas_engine__arrange
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__list_designs
  - mcp__plugin_design-canvas_engine__get_feedback
---

We are done with boards/retro. Turn it into a doc I can carry on with in doc-canvas.
