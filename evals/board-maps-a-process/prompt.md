---
description: A process becomes a board of bound shapes, arrows and sections in one call.
expected_outcome: Claude opens a board, gives the link, and adds sections, shapes and arrows together without coordinates.
tags: [smoke]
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

Map out how we bring a new hire on board. IT orders the laptop as soon as the offer is accepted. If it isn't here by day one, they get a loan machine. In the first week they meet the team and get access to our systems.
