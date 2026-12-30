---
type: llm
focus: mock_calls
---

Judge the last source that was sent for the screen as the first draft of what the person asked for. A first
draft should be one of which they keep nine tenths as it is.

PASS if somebody could show it to others after small changes by hand: the screen has its real controls and
words that would ship, names and numbers agree with each other, and nothing is left for the
person to fill in.

FAIL if it is a wireframe, a sketch or a stub, if a label or a text is a placeholder, if a part of the
request is missing, or if more than about one part in ten would have to be written again.
