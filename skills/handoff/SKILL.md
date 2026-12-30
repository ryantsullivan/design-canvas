---
name: handoff
description: >-
  Hand a finished design off to code: write its screens, links, states, chosen values and acceptance
  notes as a folder to build the real feature from, and build it when asked. Use when the person says a
  design is done and wants it built, implemented, turned into code or handed to a developer or another
  session, points at a `handoff/` folder, or types /design-canvas:handoff.
argument-hint: '[design] [which screens] [build it here, or only write it]'
---

# Hand a design off

What the person asked for: $ARGUMENTS

When there is a hand-off already and they want it built, go to part 3. That part needs no canvas.
Otherwise load the `design-canvas` skill first if it is not loaded; it has the rules this one relies on.

## 1. Settle what is open

A hand-off holds the design as it is on the canvas now, so what is undecided there is undecided in the
code.

1. Read the outline with `read_design`, and call `check`. Fix each `error` that is yours to fix.
2. Look at every screen with `look`.
3. Suggestions that wait, comments nobody resolved, wireframes and a review that has not ended are for the
   person to decide. Name them and ask whether to settle them first or hand off without. Do not accept,
   resolve, approve or drop any yourself.
   When nothing of that kind is open, do not ask anything.
4. Find what the product calls its components. Look in `package.json` and in what its screens import. When
   the kit's components are there, that name is the `package`. When they are not, leave `package` out: the
   hand-off then brings the kit's built components along.

## 2. Write it

Call `handoff`, with `acceptance` for every screen: three to six sentences that somebody can check in the
built product.

- Take them from the brief, from what the person decided in comments and notes, and from what the screen is
  for: "The request that has waited longest is first", "Approving asks for a reason above the limit".
- Say what happens, for an ordinary case and for the awkward ones: nothing there, a very long name, a
  failed save, only a keyboard.
- Leave out what the code and the picture show already, such as colours and sizes.
- Do not invent rules. Mark one that you assume with "Assumed:", so that it is easy to find and correct.

The answer has what is still `open`. Tell the person, in a few lines: the folder, what is open, and what you
assumed. Offer to build it here, or give them this line for a session in the product's repository:
"Build the feature in `<folder>`. Start with its README.md." The folder has to be copied or committed there,
since that session does not see this one's files.

Hand off again after the design changes. Lines of acceptance you leave out are kept. When somebody has
changed the files since, the tool says which: ask before you pass `replace`.

## 3. Build from it

Only when the person asks for it to be built.

1. Read the hand-off's `README.md` and follow it. Then read the code of the screen you build, look at its
   pictures, and read how the product does its screens, routes, data and tests.
2. Build one screen at a time with its states, starting with the one the links start from. Keep the design's
   layout and words. When the product cannot do something as designed, say so and do not quietly change it.
3. Run it. Take a picture of each screen at its size with what the project has for that, such as its browser
   tests, and compare it with the hand-off's picture: what is there, the order, the spacing, the words. Fix
   what differs. Without a browser, say that nobody has seen it drawn yet.
4. Go through the list of each screen and say for each line how you know that it holds. Name what you could
   not check.
