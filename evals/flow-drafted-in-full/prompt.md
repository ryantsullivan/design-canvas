---
description: A flow from one request comes out finished, with its links and the states of its main screen.
expected_outcome: Claude adds the screens, writes each in full, links them, draws the empty and error state of the list, and says what it assumed.
tags: [full]
max_turns: 40
timeout_seconds: 900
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
  - mcp__plugin_design-canvas_engine__update_artboard
---

Design the flow for borrowing a cargo bike that our street shares, on a phone: pick a bike, choose a time, and the lock code once it is booked.
