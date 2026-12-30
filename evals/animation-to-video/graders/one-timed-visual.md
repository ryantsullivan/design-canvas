---
type: llm
focus: mock_calls
---

Look at the calls to add_artboard, update_artboard and write_artboard.

PASS if all of these hold:

- There is one artboard of 1920 by 1080 with the kind `visual`, and its `animation` has `seconds` of about 5.
- Its source moves the words with CSS or with 'motion/react', and they stand still long enough to be read before the end.
- The words are "Expenses, approved in a minute".

FAIL if it loads a library from the network, or takes the time by counting frames.
