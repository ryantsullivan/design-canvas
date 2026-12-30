---
description: A document becomes a reference, shapes the screen, and the artboard says what came from it.
expected_outcome: Claude adds the notes as a reference, reads them, draws the inbox oldest first and cites what it used.
tags: [full]
max_turns: 30
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__add_reference
  - mcp__plugin_design-canvas_engine__add_asset
  - mcp__plugin_design-canvas_engine__add_artboard
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - mcp__plugin_design-canvas_engine__update_artboard
  - mcp__plugin_design-canvas_engine__link
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__look
---

Design the desktop inbox for designs/approvals from docs/interview-notes.md. One finished screen, no wireframe.
