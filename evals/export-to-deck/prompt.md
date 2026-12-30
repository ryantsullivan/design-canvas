---
description: A design becomes a deck in the project, with what the person wants to say.
expected_outcome: Claude exports a deck with a speaker note for the first screen, and does not write one by hand.
tags: [full]
max_turns: 20
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__export
  - mcp__plugin_design-canvas_engine__import_comments
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__remove_artboard
  - mcp__plugin_design-canvas_engine__update_artboard
  - mcp__plugin_design-canvas_engine__reply
  - mcp__plugin_design-canvas_engine__get_feedback
---

Turn designs/approvals into slides I can go on editing in deck-canvas. On the first one I want to say that two taps are enough for most requests.
