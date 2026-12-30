---
description: Loose notes become named themes, with every note in one of them.
expected_outcome: Claude reads the board, then arranges all twelve notes into a few themes named by what they say.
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

The notes on boards/retro are all over the place. Can you sort them into themes?
