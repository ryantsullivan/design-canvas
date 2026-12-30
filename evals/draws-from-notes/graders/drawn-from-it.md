---
type: llm
focus: mock_calls
---

Look at the source sent with write_artboard. The notes say that the request that has waited longest matters most, and that people approve from the amount and the reason alone.

PASS if both hold:

- The requests are in order of waiting, the longest first, or the screen says that they are.
- Each request shows its amount and its reason in the list.

FAIL if the newest request comes first, or the reason has to be opened to be read.
