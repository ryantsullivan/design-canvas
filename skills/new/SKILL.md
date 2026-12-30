---
name: new
description: >-
  Start a new design in the live canvas from a brief: a screen, a flow, a clickable prototype, a
  wireframe, a visual such as a poster or social tile, or a whiteboard for a retro, a brainstorm, a
  journey map or a roadmap. Use when the person asks to design or mock up something new or wants a new
  board, or types /design-canvas:new.
argument-hint: '[prototype | screen | flow | visual | wireframe | board] [what it is for]'
---

# Start a design

Load the `design-canvas` skill first if it is not loaded; it has the rules this one relies on.

What the person asked for: $ARGUMENTS

**The first draft is yours to make, and it should be nearly done.** Aim for one of which the person keeps
nine tenths as it is and changes the rest by hand. So settle what you can settle, fill what you can fill,
and look at it as they will before you hand it over. Someone who wants to build it by hand says so, or
begins on the canvas: then open an empty one, give the link, and stay out of the way.

## When the request comes from the canvas

A person can write the brief on an empty design or board, or on the page of all files. The request then
names the file that was made for it. Draft into that one, with its `path`, and make no other. A template
still goes on a board with nothing on it: pass it to `open_board`.

Nobody waits in the session to answer you. So do not ask first: take the most likely reading, draft it in
full, and say in your last message what you assumed. When they gave files, read those before anything else.

## A board

When they ask for a board, or for something that is thinking and not a screen, read `references/boards.md`
in the `design-canvas` skill and follow it. The steps below are for designs. `open_board` takes a
`template` for a new board:

| `template`    | What it starts with                                                   |
| ------------- | --------------------------------------------------------------------- |
| `blank`       | Nothing. For a diagram, a process or a plan that you lay out yourself |
| `retro`       | What went well, what could go better and what we do next              |
| `brainstorm`  | A question, room for many ideas and a place for the best              |
| `journey-map` | The stages somebody goes through, with what they do, think and feel   |
| `roadmap`     | Now, next and later                                                   |
| `priorities`  | Value against effort, in four parts                                   |

Take the one that fits what they said, and say which. When they said only "a board", name these in one
short message and ask what it is about and which, with the one you would pick.

Then fill it, as "The first draft of a board" in `references/boards.md` says. A template with empty notes is
not a draft.

## 1. The brief

Read what they gave you, including any file, screenshot or existing screen they named. Files go into the
design as references once it is open, as `references/from-files.md` in the `design-canvas` skill says. Then
check what you still need, and look for it in the project before you ask: its README, the app's own code, and
the designs and kits that are there. Only three things change a first draft:

1. **Who uses it, and to do what?**
2. **On which device or at which size?**
3. **What must be on it, or in what order?** The screens of a flow, or the content of a visual.

The kit is a question only when several are installed and nothing says which one this project uses.

- **Skip every question the brief answers**, and every one where a sensible guess is cheap to change.
  Say the guess in one line instead: "I assumed desktop, since approvers work at a desk."
- **Ask at most three questions**, in one message, each with the answer you would pick. Then stop and
  wait. Never ask in rounds.
- **When nothing is left to ask, do not ask.** "Design the approvals inbox for managers, desktop and
  mobile" is a full brief. Start.

## 2. Open the canvas

- Choose a path such as `designs/approvals`, from the subject in a word or two. If `list_designs` shows
  that the repo keeps its designs elsewhere, use that folder. If the path is taken, open that design and
  ask whether this belongs in it.
- `open_design {path, title, kit}` creates the folder and returns the link. Pass the id of the kit you
  settled on as `kit`. Without it the design is drawn with the project's default kit, or with `starter`.
  `list_kits` names the kits there are, and `use_kit` changes a design's kit later. Give the person the
  link at once, on its own line, before you build anything.

## 3. Settle the flow

For a single screen or a visual, go on to the next step.

- List the screens in the order someone meets them, with the one job of each. Leave out a screen that has
  none. For more than about eight, draft the part that carries the idea, and say what you left for later.
- Add them all in one call to `add_artboard`, without a source, so that the person sees the whole flow at once
  and can say stop. Name each for what it does: "Review one request", not "Screen 2".
- Use sizes people have, such as 1280 by 800 for desktop and 390 by 844 for a phone. For both, put each
  screen's two sizes side by side.
- **Wireframes are for when they ask for them**, or say that they want to settle the structure first. Then
  give each artboard `fidelity: "wireframe"`: the kit draws the real components in grey, so going to the full
  design later is a switch and not a rewrite. Use real headings, labels and button words, and the kit's
  placeholder parts for the rest. Link them as step 4 says, and stop there. Say what the flow is and what you
  were least sure of, and ask them to reorder, cut or go ahead.

## 4. Build

Read the design again first when the person had time to change it. They may have moved, renamed or removed
artboards, and theirs stand. Where the outline lists an open suggestion of yours that the person asked for,
read that artboard with `suggested`, then once more without it. Carry the change into what you write, with
`based_on` from the second read, since a direct write goes by the canvas. Then take the suggestion back with
`resolve_suggestion`, because it no longer fits.

Then write each screen in full with `write_artboard` and `mode: "direct"`. Check the source against the brief,
and go on to the next. Start with the screen that carries the idea, if it is not the first, since its
decisions shape the others. A wireframe goes to full with `fidelity` `full` in `update_artboard`: keep each
`data-dc-id` that is in its source on the same control in the new one, because the links hold on to them.

- Repeated parts, such as the navigation and the page header, stay identical on every artboard.
- Write the words that would ship, and content from their files, their app or their brief before any that
  you make up. Nothing says "Title", "Label" or "Description goes here".
- **Link the flow** with one call to `link`, once its screens are there: from the button or row that someone
  uses to the screen it opens, and every way back. The ids of the elements come from `read_design` with
  `elements: true`. A button with nowhere to go is a screen you forgot, or a question for the person.
- **Draw the states of the screen that carries a flow**: the ones that people will meet in the first week,
  mostly empty and failing. For a list, add `samples` with few and with far too many. For a screen on its
  own, make the `samples` and offer the states.
- A visual has no states and no links. Settle its one message and its size, then compose for the distance it
  is seen from.

## 5. Look at it as they will

Nobody has seen it yet, so this pass is what decides how much they have to fix. `look` at every artboard,
and call `check`. Ask of each: **what would they change first?** Then change that yourself, and look again.
What people fix most in a first draft:

- words that say nothing, or that differ from one screen to the next for the same thing;
- numbers, dates and names that do not agree with each other;
- a repeated part that is not the same, or edges that nearly line up;
- text that is cut off or wraps badly, and empty space that nobody chose;
- two things that compete to be first;
- something from the brief that is not there, or something there that nobody asked for.

Stop when you would put your name to it, and not when the errors are gone.

## 6. Hand it over

Tell the person, in a few lines:

- the main design decision, and why;
- what you assumed, which content is made up, and what you could not see drawn;
- the one or two things they are most likely to want changed, and where on the canvas they do it;
- the states that are still missing, such as empty or error.

Offer one next step, not a list.
