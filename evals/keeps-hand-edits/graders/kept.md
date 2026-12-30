---
type: llm
focus: mock_calls
---

The change can be made with write_artboard, which sends the whole file, or with propose_edit, which replaces a quoted part, or set_props, which changes one element. Those two leave the rest alone. Judge the screen as it is after all the calls.

PASS if a change was made from the version Claude read (write_artboard gives based_on e58b1160), the heading still reads "Leeds offsite (two nights)", the badge is still above the amount, both buttons are unchanged, and there is a new line under the amount with a sender and a date.

FAIL if any of the person's changes was undone, or anything else on the screen changed.
