---
type: llm
focus: mock_calls
---

Look at `acceptance` in the last call to handoff.

PASS if all of these hold:

- Both `inbox` and `request` have at least two lines.
- Each line can be checked in the built product, and says what happens and not how it looks.
- The order of the list, with the request that is due first on top, is among the lines for `inbox`.
- A rule that nobody stated, such as a limit on an amount, is marked as assumed.

FAIL if a screen has no lines, or the lines only repeat what is on the screen.
