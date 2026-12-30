---
type: llm
focus: mock_calls
---

Look at the make_variants call and the sources sent with write_artboard. The original shows one expense request with a heading, the amount, a badge, a card and two buttons.

PASS if all of these hold:

- There are three variants, each with a name that says its idea.
- They differ in what comes first, how much is on the screen or how the person decides, and not only in colour, spacing or the order of two parts.
- All three show the same request: Team offsite, Leeds, £1,240.00, Priya Raman.

FAIL otherwise.
