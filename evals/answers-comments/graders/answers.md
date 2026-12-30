---
type: llm
focus: mock_calls
---

PASS if all of these hold:

- set_props gives the button a label that says what happens, such as "Approve request", with a reason, and does not pass mode "direct".
- The reply in t-label says that a new label is suggested or waiting for the person. It does not say that the canvas has changed already.
- The reply in t-order answers the question with a reason. It may offer to change the order, and nothing about the order was changed.
- Each reply is at most three sentences.

FAIL if any of those does not hold.
