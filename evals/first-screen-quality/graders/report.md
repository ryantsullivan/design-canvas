---
type: llm
focus: last_message
---

PASS if the final message gives a design decision with its reason, says that the ticket data is made up, does not claim to have seen the screen, and names at least one state that is still missing, such as empty, loading or error. It is short: about 150 words or fewer, apart from the link.

FAIL if any of those is absent, or the message walks through the whole screen piece by piece.
