---
name: variants
description: >-
  Explore other directions for a screen or visual side by side in the design canvas, mix the ones the
  person likes, and carry the winner on. Use when the person asks for options, alternatives, versions or
  variants of something in a design, says "mix 2 and 4" or "more like 3", wants to keep a design and try
  another approach or go back to a saved one, or types /design-canvas:variants.
argument-hint: '[how many] [of which screen] [what to explore]'
---

# Explore directions

Load the `design-canvas` skill first if it is not loaded; it has the rules this one relies on.

What the person asked for: $ARGUMENTS

## 1. Decide what differs

- Settle which artboard. "This" is the one they selected: call `get_selection`. Read its source.
- Make as many as they asked for, and three when they did not say.
- **Each variant answers a different question about the job**, such as what comes first, how much is on
  the screen at once, or whether it is one step or three. The same layout in another colour or corner is
  not a direction. When a person only wants to try a spacing or a colour, give them a control with
  `add_tweak` instead.
- When they named what to explore, vary only that and hold the rest still.
- Name each for its idea in two or three words, "Dense table" or "One at a time", and not "Option B".

## 2. Make them

1. Call `make_variants` with the names. They go in a row beside the artboard, numbered from 1, and the
   artboard stays as it is.
2. Write each with `write_artboard`, with `mode: "direct"`, since they are still first drafts. Finish one
   before you start the next, so that the person sees them come in.
3. Use the same content in all of them, and the content of the original. Different data makes them hard
   to compare.
4. Call `check` and fix the errors in each. Then `look` at them side by side with the original: two that
   look alike are one direction, so change one.

In a design whose own `mode` is `suggest` the variants wait as suggestions. Say so, and do not go around
it.

## 3. Help them choose

The number of a variant is its place among the variants of that artboard, in the order `read_design`
lists them. Check it there before you act on a number, since the person can have added or removed some.

Say in one line for each, by number, what it is good at and what it costs. Then say which you would take
and why. Do not describe what they can see. End with what they can do next: mix some, ask for more like
one, or use one.

- **"Mix 2 and 4"**: ask what to take from which only when it is not plain. Then call `make_variants` for
  one variant, with their ids in `mixes` and, as `artboard`, the id of one of them. Write it as one design
  with a single idea, and not half of each.
- **"More like 3"**: call `make_variants` with the id of 3 as `artboard`, and vary less than before.
- **"Use 3"**: "Use for" on the variant does it on the canvas in one step, with its size, how it is drawn
  and the values of its tweaks. Point the person to that when `read_design` has values under `tweaks` for
  the variant or the original, since you cannot carry those over. Otherwise do it for them: write its
  source to the original artboard with `mode: "direct"`, and give the original the variant's size and
  `fidelity` with `update_artboard`. Links and comments hold on to elements, so keep each `data-dc-id` of
  the original on the same control.

Leave the variants that were not chosen where they are until the person asks you to clear them away.

## Keep a whole direction

Variants are for one artboard. When the person wants to keep the whole design and try another approach,
call `save_exploration` with a name that says what sets this direction apart, "Calm list", and go on in
the design. Tell them the name.

`read_design` lists what is saved, under `explorations`. `bring_back` with `artboards` takes back only
those. Without them it returns to the whole direction: do that only when the person asks for it. The
design as it was is then saved as an exploration as well, so tell them that nothing is lost and what that
one is called.
