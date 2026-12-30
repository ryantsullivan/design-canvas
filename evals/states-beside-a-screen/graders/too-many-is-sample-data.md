---
type: llm
focus: mock_calls
---

Look at the source that is sent for the artboard `inbox`.

PASS if it exports `samples` with at least two named sets, the everyday one first, one of them much longer, and the component takes the chosen set as the prop `sample` with the first set as its default.

FAIL if the long list is an artboard of its own, or if the original two requests are gone.
