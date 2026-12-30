---
description: A short animation is made as one artboard with a length, and what Claude could not see is said.
expected_outcome: Claude makes one visual the size of the video, with its length, moves it with the bundled library in kit colours, and exports the MP4.
tags: [full]
max_turns: 30
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__update_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__export
  - mcp__plugin_design-canvas_engine__add_asset
  - mcp__plugin_design-canvas_engine__find_components
  - Bash
---

Make a five second animated title for our launch, 1920 by 1080: "Expenses, approved in a minute". I need it as an MP4. Put it in designs/launch, and just go ahead.
