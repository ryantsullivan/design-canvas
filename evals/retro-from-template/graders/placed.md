---
type: llm
focus: mock_calls
---

PASS if all of these hold:

- The outage is written in an empty note of the section `to-improve` (ids to-improve-1 to to-improve-4) and the
  checklist in one of `went-well` (went-well-1 to went-well-4), or in new notes in those sections.
- There is at least one action in `actions` that follows from them, with no owner and no date.
- Whatever else is there is a question about the release, or comes from a file that Claude read.

FAIL if either point is missing or in the wrong section, or Claude made up something that happened, a cause, an
owner or a date.
