---
type: llm
focus: mock_calls
---

PASS if every arrange or update_items call has `within` set to "c-7f3a", names no item other than n1, n2 and n3, and puts those three in one column: a grid with one column, or places with the same x.

FAIL if another item is named, `within` is missing from one of these calls, or nothing was changed.
