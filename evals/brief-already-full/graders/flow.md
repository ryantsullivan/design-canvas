---
type: llm
focus: mock_calls
---

Look at the add_artboard and write_artboard calls together.

PASS if all of these hold:

- There are three artboards in this order: requests waiting, one request with its receipt, and a confirmation. Each is 1280 by 800.
- The names say what each screen is for, not "Screen 1".
- The list shows the amount and how late each request is, where they can be compared down the list.
- The review screen has one clear approve action, with a label that says so.

FAIL if a screen is missing or out of order, an extra screen was added, or the amount or lateness is absent from the list.
