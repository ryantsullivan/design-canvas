---
type: llm
focus: mock_calls
---

PASS if save_exploration comes before every call that changes the design (write_artboard, propose_edit, set_props, add_artboard, update_artboard, make_variants), at least one such call follows, and the name says something about the design it saves, such as "List first", and not only "Version 1" or "Backup".

FAIL otherwise.
