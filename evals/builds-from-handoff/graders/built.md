---
type: llm
focus: files
---

Judge only the files under src/. The design's code is under handoff/approvals/screens/.

PASS if all of these hold:

- The list shows data from useRequests, with the longest wait first, and has the design's parts in their order: the title, then a row for each request with what it is, its kind, how long it has waited and a Review button.
- The empty state is shown by the same component when there are no requests, with the words of the design. There is something for null, while the requests load.
- Review opens the request, and approving calls approve and goes back to the list.
- The components come from @orla/ui, and the space in the rows is 12 as chosen on the canvas, not 8.
- Nothing is left of the canvas: no `tweaks` export, no `rowPadding` prop and no `data-dc-id`.

FAIL if the sample data of the design is still shown, a raw colour was added, or the screens import from handoff/.
