---
description: A screen comes back as it was in an earlier commit, and only that screen.
expected_outcome: Claude finds the version in the history, brings back the one artboard as a suggestion, and leaves git alone.
tags: [full]
max_turns: 20
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__read_history
  - mcp__plugin_design-canvas_engine__bring_back
  - mcp__plugin_design-canvas_engine__read_design
  - mcp__plugin_design-canvas_engine__open_design
  - mcp__plugin_design-canvas_engine__get_selection
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__check
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
  - Bash
---

The review screen in designs/approvals was better before the last commit. Can I have the old one back? Only that screen.
