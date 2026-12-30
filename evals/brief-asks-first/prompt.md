---
description: A vague request gets a short set of questions before anything is drawn.
expected_outcome: Claude asks at most three questions that change the design, in one message, and draws nothing yet.
tags: [smoke]
max_turns: 12
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__link
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__list_designs
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
---

Design a dashboard for us.
