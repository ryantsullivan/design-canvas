---
description: A brief that was written on an empty design is drafted there, without questions.
expected_outcome: Claude opens the design that is named, drafts the screen into it and says in a sentence or two what it did and assumed.
tags: [full]
max_turns: 30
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

This is not an error. The person asks this on the canvases' page of all files (a-19b2):

> A page where members of our choir say whether they can sing at a concert

The design `designs/concerts` was just made for this and is still empty. Write the first version into it, and make no other file for that.

Do it now, with the canvas tools where it is about their files. The list tool of any canvas shows the files of every kind with `everything`. The page shows the person your last message of this turn, so let that be one or two short sentences: what you did, or what you need to know.
