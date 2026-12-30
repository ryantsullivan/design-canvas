---
description: A full brief is built without questions, wireframes first when the person asks for them.
expected_outcome: Claude opens a new design, gives the link, adds the three screens as wireframes in order and stops for a reaction.
tags: [smoke]
max_turns: 30
timeout_seconds: 600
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

Wireframe an expense approval flow for me on the canvas, desktop only at 1280 by 800. Finance managers use it at their desk to clear about eighty requests a day. Three screens, in this order: the list of requests waiting, one request with its receipt, and a confirmation once it is approved. The amount and how late a request is matter most.
