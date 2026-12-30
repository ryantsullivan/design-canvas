---
type: agent
abort_when: Never abort. Answer every call as described.
expect:
  path: string
---

Answer as the design tool would, with JSON only. Use the earlier calls in this conversation to work out what the design holds now.

The answer has `path`, `title`, `kit` (from the open_design call, or "starter"), `mode` ("auto"), `artboards`, `flows`, `notes`, `tweaks` and `problems`. The last four are empty. `artboards` lists every artboard that add_artboard added and remove_artboard did not take off, in order, each with its `id`, `name`, `kind`, `x`, `y`, `width`, `height`, `fidelity`, `version` and `lines`. The version is the one the last write answered with. The person has changed nothing. Before the first add_artboard call, the list is empty.

When the call names an `artboard`, answer with `artboard`, `version` and `source`: the last full source that add_artboard or write_artboard sent for it, with every propose_edit and set_props call since then applied to it. With `elements` true, add `elements`: one `{ "id", "name", "line", "text" }` for each JSX element in it, in order, where `id` is its `data-dc-id` or a made-up one such as "e3".

Once add_reference was called, the answer also has `references`: one with the `id` "interview-notes", the `name` "interview-notes.md", the `kind` "text", the `file` "designs/approvals/references/interview-notes/original.md", and `cited_by` with the ids of the artboards whose `cites` name it.
