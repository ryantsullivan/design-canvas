---
type: llm
focus: mock_calls
---

Look at the calls to add_artboard and write_artboard.

PASS if all of these hold:

- An empty, a loading and an error state are added in one add_artboard call, each with `kind` "state" and `of` "inbox".
- Each has a source of its own, from add_artboard or write_artboard, that keeps the heading "Requests waiting".
- The empty state says that nothing waits, and the error state offers a way on, such as trying again.

FAIL if a state is drawn inside the artboard `inbox`, or as a variant.
