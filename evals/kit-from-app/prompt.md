---
description: An app's styles become a kit, and the guesses go to the person.
expected_outcome: Claude passes the styles folder to kit_from, shows the specimen with the guesses as checks, and names them.
tags: [full]
max_turns: 30
allowed_tools:
  - Skill
  - Read
  - Grep
  - Glob
  - mcp__plugin_design-canvas_engine__look
  - mcp__plugin_design-canvas_engine__list_kits
  - mcp__plugin_design-canvas_engine__kit_from
  - mcp__plugin_design-canvas_engine__kit_check
  - mcp__plugin_design-canvas_engine__kit_specimen
  - mcp__plugin_design-canvas_engine__use_kit
  - mcp__plugin_design-canvas_engine__kit_export
  - Edit
  - Write
---

Make our designs look like the app in this repo. It's called Orla.
