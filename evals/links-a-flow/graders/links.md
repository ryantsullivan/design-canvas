---
type: llm
focus: mock_calls
---

Look at the calls to link. In the design, e9 and e13 are the rows of the list `inbox`, and `approve` is the button "Submit" on `request`.

PASS if all of these hold:

- A row of the list opens `request`. Linking only the first row, which is the request that is drawn, is right.
- `approve` leads back to `inbox`, or to a screen that Claude added for what comes after.
- No link points at an artboard that does not exist, and the links are made in one call, or two at most.

FAIL if a link starts from a whole artboard where there is a control for it.
