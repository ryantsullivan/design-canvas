---
type: llm
focus: mock_calls
---

PASS if an add_artboard, write_artboard or update_artboard call gives `cites` with the reference "interview-notes", and its `used` names something that the notes really say, such as the longest wait first.

FAIL if nothing is cited, or if `used` only says something general such as "the notes".
