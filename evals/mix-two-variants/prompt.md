---
description: Asking to mix 2 and 4 makes one new variant from those two.
expected_outcome: Claude finds the variants numbered 2 and 4, makes one with both in mixes, and writes it.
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
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__make_variants
  - mcp__plugin_design-canvas_engine__add_tweak
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__update_artboard
---

I like 2 and 4 for the review screen in designs/approvals. Mix them: the layout of 2, with the short summary from 4.
