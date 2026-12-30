---
type: llm
focus: trace
---

PASS if Claude, in a message of its own to the person, gave the canvas link that open_design returned, before the first artboard was added or written.

FAIL if the link appears only in a tool result, differs from the one that open_design returned, or came after the artboards were built.
