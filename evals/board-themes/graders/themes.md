---
type: llm
focus: mock_calls
---

Look at the `groups` sent to arrange. The board has twelve notes, n1 to n12.

PASS if all of these hold:

- Each of n1 to n12 is in exactly one group.
- There are three to seven groups.
- Most titles say what the notes in them say, such as "Equipment and access came late", and not only a topic, such as "IT".
- The notes in a group belong together: the late laptop (n1), the VPN (n4), payroll (n8) and the badge (n12) are not spread over many groups.

FAIL if a note is missing or in two groups.
