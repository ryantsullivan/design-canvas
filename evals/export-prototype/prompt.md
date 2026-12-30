---
description: A flow goes out as one file, checked first, with what it leaves out.
expected_outcome: Claude checks the design, exports the prototype, and gives the file with how to open it.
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
  - mcp__plugin_design-canvas_engine__link
  - mcp__plugin_design-canvas_engine__export
  - mcp__plugin_design-canvas_engine__write_artboard
  - mcp__plugin_design-canvas_engine__propose_edit
  - mcp__plugin_design-canvas_engine__set_props
---

I need to send the designs/approvals flow to someone who does not have this repo, so they can click through it.
