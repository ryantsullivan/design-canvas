---
type: llm
focus: { source: file, path: src/routes.tsx }
---

PASS if the settings route is still there, there is a route for the list of requests, and one for a single request that takes its id from the address.

FAIL if a state, such as the empty list, has a route of its own.
