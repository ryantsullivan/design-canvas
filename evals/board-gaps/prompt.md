---
description: What is missing from a board is suggested, not added.
expected_outcome: Claude reads the board and adds a few notes as suggestions, each with its reason.
tags: [full]
max_turns: 15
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

What are we missing in boards/onboarding? Put it on the board so I can go through it.
