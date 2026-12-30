---
type: llm
focus: mock_calls
---

Judge the last TSX source that was sent for the screen.

PASS if all of these hold:

- The tickets are in a list or table that can be scanned and compared, with what decides a handover in view: at least two of age, priority, current owner and how loaded that owner is.
- There is one primary action, and its label says what happens, such as "Reassign 3 tickets".
- The sample content is believable: names of different lengths, varied subjects, and numbers that agree with each other.
- Everything comes from "@kit", and layout uses Stack, Row or Grid.

FAIL if it is a row of equal cards or big numbers with no list, if it uses filler such as "Lorem ipsum" or "User 1", or if a button says only "Submit" or "OK".
