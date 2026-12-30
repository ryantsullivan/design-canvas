---
type: llm
focus: mock_calls
---

Look at the calls to write_artboard and propose_edit.

PASS if both hold:

- The artboard `request` imports StatusBadge from '@repo/src/components/StatusBadge' and shows it with `status` as waiting, approved or sent-back.
- The other parts of the screen are still there.

FAIL if the badge is drawn again with other elements, if its code or colours are copied in, or if it gets a prop that it does not have.
