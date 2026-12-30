---
description: A retro starts from its template and is drafted further, with no event made up.
expected_outcome: Claude opens a board from the retro template, puts the two points under their headings, and adds questions and proposed actions that follow from them.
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

Set up a retro board for our spring release. Already on my list: the staging outage cost us two days, and the new release checklist worked well.
